import { spawn } from "child_process";
import { STTProvider } from "./base.js";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Proveedor STT basado en Vosk (streaming speech recognition).
 * Spawna un proceso Python (vosk_server.py) y comunica mediante JSON por stdin/stdout.
 *
 * Características:
 *  - Streaming stateful: mantiene un reconocedor por usuario
 *  - Latencia muy baja (<200ms post-speechEnd)
 *  - Español nativo con modelos de alta calidad
 *  - CPU-only (sin GPU requerida)
 */
export class VoskSTT extends STTProvider {
  constructor(config) {
    super();

    this.config = config || {};
    this.modelPath = this.config.model_path || "./models/vosk-model-es-0.42";
    this.language = this.config.language || "es";
    this.enableRescoring = this.config.enable_rescoring ?? false;

    // Instancia del proceso Python
    this.process = null;
    this.isReady = false;

    // Callbacks para respuestas del servidor
    this._handlers = new Map(); // Map<requestId, callback>
    this._requestCounter = 0;

    // Inicializar el servidor Python
    this._initialize();
  }

  _initialize() {
    const pythonScript = path.join(__dirname, "vosk_server.py");

    console.log(`[VoskSTT] Iniciando servidor Python: ${pythonScript} ${this.modelPath}`);

    this.process = spawn("python3", [pythonScript, this.modelPath], {
      stdio: ["pipe", "pipe", "pipe"],
      encoding: "utf8",
    });

    // Capturar stdout
    let buffer = "";
    this.process.stdout.on("data", (data) => {
      buffer += data.toString();

      // Procesar líneas JSON completas
      const lines = buffer.split("\n");
      buffer = lines.pop() || ""; // Guardar línea incompleta

      for (const line of lines) {
        if (!line.trim()) continue;

        try {
          const msg = JSON.parse(line);

          if (msg.status === "ready") {
            console.log("[VoskSTT] Servidor Python listo");
            this.isReady = true;
          } else if (msg.error) {
            console.error(`[VoskSTT] Error del servidor: ${msg.error}`);
          } else if (msg.user_id) {
            // Respuesta para un usuario específico (parcial o final)
            // Guardar en cache para que transcribe() la procese
            const cacheKey = `result_${msg.user_id}`;
            if (!this[cacheKey]) {
              this[cacheKey] = [];
            }
            this[cacheKey].push(msg);
          }
        } catch (e) {
          console.error(`[VoskSTT] Error parseando JSON: ${line}`);
        }
      }
    });

    // Capturar stderr (logging del servidor Python)
    this.process.stderr.on("data", (data) => {
      console.log(`[VoskSTT-Server] ${data.toString().trim()}`);
    });

    // Manejar terminación del proceso
    this.process.on("exit", (code, signal) => {
      console.error(`[VoskSTT] Proceso Python terminó: code=${code} signal=${signal}`);
      this.isReady = false;
      this.process = null;

      // Reintentar inicialización después de 3 segundos
      setTimeout(() => {
        if (!this.process) {
          this._initialize();
        }
      }, 3000);
    });

    this.process.on("error", (err) => {
      console.error(`[VoskSTT] Error spawneando proceso Python: ${err.message}`);
      this.isReady = false;
    });

    // Esperar a que el servidor esté listo (timeout 120s para cargar modelo grande)
    // Nota: Cargar un modelo de 2+ GB puede tomar 20-40 segundos
    const startTime = Date.now();
    const checkReady = setInterval(() => {
      if (this.isReady) {
        clearInterval(checkReady);
        console.log(`[VoskSTT] Servidor listo después de ${Date.now() - startTime}ms`);
      } else if (Date.now() - startTime > 120000) {
        clearInterval(checkReady);
        console.error("[VoskSTT] Timeout esperando que servidor Python esté listo (120s)");
      }
    }, 100);
  }

  /**
   * Transcribe un buffer PCM a texto usando Vosk.
   *
   * @param {Buffer} pcmBuffer - PCM s16le 16kHz mono (buffer completo del utterance)
   * @param {string} userID - Discord user ID
   * @returns {Promise<string>} Texto transcrito
   */
  async transcribe(pcmBuffer, userID) {
    if (!this.process || !this.isReady) {
      throw new Error("VoskSTT server no está listo");
    }

    return new Promise((resolve, reject) => {
      const cacheKey = `result_${userID}`;
      const startTime = Date.now();
      let allChunksSent = false;

      const timeout = setTimeout(() => {
        delete this[cacheKey];
        reject(new Error(`VoskSTT timeout para user ${userID}`));
      }, 15000); // 15 segundos timeout máximo

      // Dividir el buffer en chunks de ~640ms para streaming
      const chunkSize = 10240; // bytes
      let offset = 0;

      const sendNextChunk = () => {
        if (offset >= pcmBuffer.length) {
          allChunksSent = true;
          
          // Todos los chunks enviados - solicitar resultado final
          const finalCmd = { user_id: userID, final: true };
          
          this.process.stdin.write(JSON.stringify(finalCmd) + "\n", (err) => {
            if (err) {
              clearTimeout(timeout);
              reject(new Error(`Error enviando comando final: ${err.message}`));
              return;
            }
            
            // Ahora esperar el resultado final
            waitForFinalResult();
          });
          return;
        }

        // Enviar siguiente chunk
        const chunk = pcmBuffer.slice(
          offset,
          Math.min(offset + chunkSize, pcmBuffer.length)
        );
        offset += chunkSize;

        const pcmB64 = chunk.toString("base64");
        const cmd = { user_id: userID, pcm: pcmB64 };

        this.process.stdin.write(JSON.stringify(cmd) + "\n", (err) => {
          if (err) {
            clearTimeout(timeout);
            reject(new Error(`Error enviando chunk PCM: ${err.message}`));
            return;
          }

          // Pequeño delay antes del siguiente chunk para que Vosk procese
          setTimeout(sendNextChunk, 10);
        });
      };

      const waitForFinalResult = () => {
        const checkInterval = setInterval(() => {
          const results = this[cacheKey] || [];
          // Buscar CUALQUIER resultado final (no necesariamente el primero, puede haber múltiples)
          // Preferir el que tenga texto no vacío
          const finalResults = results.filter((r) => r.final === true);
          let finalResult = finalResults.find((r) => (r.text || "").trim().length > 0);
          
          // Si no hay resultado final con texto, usar el primero disponible
          if (!finalResult && finalResults.length > 0) {
            finalResult = finalResults[0];
          }

          if (finalResult) {
            clearTimeout(timeout);
            clearInterval(checkInterval);
            delete this[cacheKey];
            resolve(finalResult.text || "");
            return;
          }

          // Timeout esperando resultado final (después de enviar chunks)
          if (Date.now() - startTime > 14000) {
            clearTimeout(timeout);
            clearInterval(checkInterval);
            delete this[cacheKey];
            reject(new Error("No se recibió resultado final del servidor Vosk"));
          }
        }, 50);
      };

      // Iniciar envío de chunks
      sendNextChunk();
    });
  }

  /**
   * Obtener información del proveedor.
   */
  getInfo() {
    return {
      name: "Vosk",
      version: "0.3.45",
      modelPath: this.modelPath,
      language: this.language,
      enableRescoring: this.enableRescoring,
      isReady: this.isReady,
    };
  }

  /**
   * Destruir el proveedor (cleanup).
   */
  destroy() {
    if (this.process) {
      this.process.kill();
      this.process = null;
    }
    this.isReady = false;
  }
}
