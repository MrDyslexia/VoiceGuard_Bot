import { spawn } from "child_process";
import { tmpdir } from "os";
import { join } from "path";
import { randomBytes } from "crypto";
import { readFile, unlink } from "fs/promises";
import { TTSProvider } from "./base.js";

/**
 * EdgeTTS — wrapper para edge-tts con soporte de modo daemon.
 *
 * Modo daemon: mantiene un proceso Python persistente que recibe texto
 * por stdin (JSON lines) y escribe audio en archivos temporales.
 * Notifica por stdout cuando están listos.
 *
 * Modo spawn (fallback): invoca edge-tts una vez por request.
 */
export class EdgeTTS extends TTSProvider {
  constructor(config) {
    super();
    this.voice = config.voice ?? "es-CL-CatalinaNeural";
    this.mode = config.mode ?? "daemon";
    this._daemon = null;
    this._pending = new Map(); // id → { resolve, reject }
    this._buffer = "";
  }

  async synthesize(text) {
    if (this.mode === "daemon") {
      return this._synthDaemon(text);
    }
    return this._synthSpawn(text);
  }

  // ─── Modo daemon ──────────────────────────────────────────────────────────

  async _ensureDaemon() {
    if (this._daemon && !this._daemon.killed) return;

    const daemonScript = `
import sys, json, asyncio, edge_tts, tempfile, os

async def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue
        req_id = req.get('id')
        text = req.get('text', '')
        voice = req.get('voice', 'es-CL-CatalinaNeural')
        try:
            tmp = tempfile.mktemp(suffix='.mp3')
            comm = edge_tts.Communicate(text, voice)
            await comm.save(tmp)
            print(json.dumps({'id': req_id, 'path': tmp}), flush=True)
        except Exception as e:
            print(json.dumps({'id': req_id, 'error': str(e)}), flush=True)

asyncio.run(main())
`;

    this._daemon = spawn("python3", ["-c", daemonScript], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    this._daemon.stderr.on("data", (d) =>
      console.warn("[EdgeTTS/daemon] stderr:", d.toString().trim())
    );

    this._daemon.stdout.on("data", (data) => {
      this._buffer += data.toString();
      const lines = this._buffer.split("\n");
      this._buffer = lines.pop(); // guardar línea incompleta

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed);
          const pending = this._pending.get(msg.id);
          if (!pending) continue;
          this._pending.delete(msg.id);
          if (msg.error) {
            pending.reject(new Error(msg.error));
          } else {
            pending.resolve(msg.path);
          }
        } catch (_) {}
      }
    });

    this._daemon.on("exit", (code) => {
      console.warn(`[EdgeTTS/daemon] Proceso terminado con código ${code}`);
      this._daemon = null;
      // Rechazar todas las pendientes
      for (const [id, p] of this._pending) {
        p.reject(new Error("Daemon EdgeTTS terminó inesperadamente"));
      }
      this._pending.clear();
    });

    console.log("[EdgeTTS/daemon] Proceso daemon iniciado");
  }

  async _synthDaemon(text) {
    try {
      await this._ensureDaemon();
    } catch (err) {
      console.warn(`[EdgeTTS] Daemon falló, usando spawn: ${err.message}`);
      return this._synthSpawn(text);
    }

    return new Promise((resolve, reject) => {
      const id = randomBytes(8).toString("hex");
      this._pending.set(id, {
        resolve: async (path) => {
          try {
            const buf = await readFile(path);
            await unlink(path).catch(() => {});
            resolve(buf);
          } catch (e) {
            reject(e);
          }
        },
        reject,
      });

      const req = JSON.stringify({ id, text, voice: this.voice }) + "\n";
      this._daemon.stdin.write(req);
    });
  }

  // ─── Modo spawn (fallback) ────────────────────────────────────────────────

  async _synthSpawn(text) {
    const outFile = join(tmpdir(), `vg_tts_${randomBytes(6).toString("hex")}.mp3`);

    await new Promise((resolve, reject) => {
      const proc = spawn("edge-tts", [
        "--voice", this.voice,
        "--text", text,
        "--write-media", outFile,
      ]);

      proc.stderr.on("data", (d) =>
        console.warn("[EdgeTTS/spawn] stderr:", d.toString().trim())
      );

      proc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`edge-tts salió con código ${code}`));
      });
    });

    const buf = await readFile(outFile);
    await unlink(outFile).catch(() => {});
    return buf;
  }

  async destroy() {
    if (this._daemon && !this._daemon.killed) {
      this._daemon.stdin.end();
      this._daemon.kill();
    }
  }
}
