import { EventEmitter } from "events";
import { processSileroFrame, createInitialState } from "./silero.js";
import { FrameAligner } from "./frame-aligner.js";
import { resample48to16mono, pcm16ToFloat32 } from "./resample.js";

/**
 * VADManager — gestiona la detección de actividad de voz por usuario.
 *
 * Emite:
 *   speechStart(userID)
 *   speechEnd(userID, pcm16kMonoBuffer)
 */
export class VADManager extends EventEmitter {
  constructor(config) {
    super();
    this.threshold = config?.vad_threshold ?? 0.5;
    this.silenceMs = config?.silence_ms ?? 1200;
    this.maxMs = config?.max_ms ?? 30000;

    // Map<userID, { state, aligner, speaking, frames, silenceStart, speechStart }>
    this._users = new Map();
  }

  _getUser(userID) {
    if (!this._users.has(userID)) {
      this._users.set(userID, {
        state: createInitialState(),  // ort.Tensor [2, 1, 128]
        aligner: new FrameAligner(512),
        speaking: false,
        frames: [],          // Float32Array frames acumulados mientras habla
        silenceStart: null,
        speechStart: null,
      });
    }
    return this._users.get(userID);
  }

  /**
   * Procesa un frame PCM s16le 48kHz stereo (Buffer de 3840 bytes).
   * @param {string} userID
   * @param {Buffer} pcm48kStereo
   */
  async processFrame(userID, pcm48kStereo) {
    const pcm16k = resample48to16mono(pcm48kStereo);
    const float32 = pcm16ToFloat32(pcm16k);
    const user = this._getUser(userID);

    if (pcm48kStereo.length < 100) {
      console.log(`[VAD] Frame pequeño de ${pcm48kStereo.length} bytes → ${pcm16k.length} bytes → ${float32.length} samples`);
    }

    const frames512 = user.aligner.feed(float32);

    if (frames512.length === 0 && float32.length > 0) {
      console.log(`[VAD] Frame recibido pero no hay 512-frame alineado aún (buffer acumulado: ${user.aligner.buffer.length} samples)`);
    }

    for (const frame of frames512) {
      const t0 = performance.now();
      const { probability, newState } = await processSileroFrame(frame, user.state);
      const elapsed = performance.now() - t0;

      if (elapsed > 5) {
        console.warn(`[VAD] Frame tardó ${elapsed.toFixed(1)}ms para ${userID}`);
      }

      user.state = newState;

      const now = Date.now();

      if (probability >= this.threshold) {
        // Hay voz
        user.silenceStart = null;

        if (!user.speaking) {
          user.speaking = true;
          user.speechStart = now;
          user.frames = [];
          this.emit("speechStart", userID);
          console.log(`[VAD] speechStart userID=${userID} p=${probability.toFixed(3)}`);
        }

        user.frames.push(frame);

        // Cortar si supera max_ms
        const elapsed_speech = now - user.speechStart;
        if (elapsed_speech >= this.maxMs) {
          this._endSpeech(userID, user, now);
        }
      } else if (user.speaking) {
        // Silencio mientras hablaba
        if (!user.silenceStart) user.silenceStart = now;

        user.frames.push(frame); // incluir frames de silencio hasta el corte

        if (now - user.silenceStart >= this.silenceMs) {
          this._endSpeech(userID, user, now);
        }
      }
    }
  }

  _endSpeech(userID, user, now) {
    user.speaking = false;
    const duration = now - user.speechStart;
    user.silenceStart = null;

    // Convertir Float32 frames acumulados → PCM s16le 16kHz mono Buffer
    const totalSamples = user.frames.reduce((sum, f) => sum + f.length, 0);
    const combined = new Float32Array(totalSamples);
    let offset = 0;
    for (const f of user.frames) {
      combined.set(f, offset);
      offset += f.length;
    }
    const pcmBuf = float32ToPcm16(combined);

    console.log(`[VAD] speechEnd userID=${userID} duration=${duration}ms samples=${totalSamples}`);
    this.emit("speechEnd", userID, pcmBuf);

    user.frames = [];
    user.aligner.reset();
  }

  resetUser(userID) {
    this._users.delete(userID);
  }

  reset() {
    this._users.clear();
  }
}

function float32ToPcm16(float32) {
  const buf = Buffer.allocUnsafe(float32.length * 2);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    buf.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  return buf;
}
