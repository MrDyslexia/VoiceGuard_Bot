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
    
    // Map<userID, { pending: Promise, state: "waiting" | "done" }>
    this._transcriptions = new Map();

    // Inicializar el servidor Python
    this._initialize();
  }

  _initialize() {
    const pythonScript = path.join(__dirname, "vosk_server.py");

    console.log(`[VoskSTT] Iniciando servidor Python: ${pythonScript} ${this.modelPath}`);

    this.process = spawn("python3", [pythonScript, this.modelPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    // Buffer para acumular datos incompletos de stdout
    let buffer = "";
    
    // Capturar stdout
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
            // Si hay un error para un usuario específico, resolver con error
            if (msg.user_id && this._transcriptions.has(msg.user_id)) {
              const entry = this._transcriptions.get(msg.user_id);
              if (entry.reject) {
                entry.reject(new Error(msg.error));
              }
            }
          } else if (msg.user_id) {
            // Respuesta para un usuario específico (parcial o final)
            const userID = msg.user_id;
            
            // Log de resultado
            if (msg.final) {
              console.log(`[VoskSTT] Final result for ${userID}: "${msg.text || ""}"`);
            } else if (msg.partial) {
              console.log(`[VoskSTT] Partial result for ${userID}: "${msg.partial}"`);
            }
            
            // Si es resultado final, resolver la promesa
            if (msg.final && this._transcriptions.has(userID)) {
              const entry = this._transcriptions.get(userID);
              if (entry.resolve) {
                entry.resolve(msg.text || "");
              }
              this._transcriptions.delete(userID);
            }
          }
        } catch (e) {
          console.error(`[VoskSTT] Error parseando JSON: ${line.substring(0, 100)}`);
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

      // Rechazar todos los transcriptions pendientes
      for (const [userID, entry] of this._transcriptions) {
        if (entry.reject) {
          entry.reject(new Error("Vosk server process died"));
        }
      }
      this._transcriptions.clear();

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
   * Envia el audio de forma streaming y espera el resultado final.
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
      // Registrar la promesa de transcripción
      this._transcriptions.set(userID, {
        resolve,
        reject,
        startTime: Date.now(),
      });

      const timeout = setTimeout(() => {
        if (this._transcriptions.has(userID)) {
          this._transcriptions.delete(userID);
          reject(new Error(`VoskSTT timeout para user ${userID} (15s)`));
        }
      }, 15000); // 15 segundos timeout máximo

      try {
        // Enviar el buffer completo como un único mensaje
        // Vosk hará la detección de silencio automáticamente
        const pcmB64 = pcmBuffer.toString("base64");
        const cmd = {
          user_id: userID,
          pcm: pcmB64,
        };

        this.process.stdin.write(JSON.stringify(cmd) + "\n", (err) => {
          if (err) {
            clearTimeout(timeout);
            if (this._transcriptions.has(userID)) {
              this._transcriptions.delete(userID);
            }
            reject(new Error(`Error enviando PCM a Vosk: ${err.message}`));
            return;
          }
        });

        // Después de enviar todo el audio, solicitar el resultado final
        setTimeout(() => {
          const finalCmd = {
            user_id: userID,
            final: true,
          };

          this.process.stdin.write(JSON.stringify(finalCmd) + "\n", (err) => {
            if (err) {
              clearTimeout(timeout);
              if (this._transcriptions.has(userID)) {
                this._transcriptions.delete(userID);
              }
              reject(new Error(`Error solicitando resultado final: ${err.message}`));
            }
          });
        }, 100); // Small delay después de enviar PCM

      } catch (err) {
        clearTimeout(timeout);
        if (this._transcriptions.has(userID)) {
          this._transcriptions.delete(userID);
        }
        reject(err);
      }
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
    
    // Rechazar todas las transcriptions pendientes
    for (const [userID, entry] of this._transcriptions) {
      if (entry.reject) {
        entry.reject(new Error("VoskSTT destroyed"));
      }
    }
    this._transcriptions.clear();
  }
}
