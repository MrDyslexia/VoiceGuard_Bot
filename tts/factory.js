import { EdgeTTS } from "./edge_tts.js";
import { PiperHTTP } from "./piper_http.js";

/**
 * @param {object} config - config.tts completo
 * @returns {import('./base.js').TTSProvider}
 */
export function getTTSProvider(config) {
  switch (config.provider) {
    case "edge-tts":
      return new EdgeTTS(config.edge_tts);
    case "piper-http":
      return new PiperHTTP(config.piper_http);
    default:
      throw new Error(`TTS provider desconocido: "${config.provider}"`);
  }
}
