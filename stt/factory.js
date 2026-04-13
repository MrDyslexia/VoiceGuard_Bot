import { SpeachesSTT } from "./speaches.js";
import { OpenAIWhisperSTT } from "./openai_whisper.js";

/**
 * @param {object} config - config.stt completo
 * @returns {import('./base.js').STTProvider}
 */
export function getSTTProvider(config) {
  switch (config.provider) {
    case "speaches":
      return new SpeachesSTT(config.speaches);
    case "openai-whisper":
      return new OpenAIWhisperSTT(config.openai_whisper);
    default:
      throw new Error(`STT provider desconocido: "${config.provider}"`);
  }
}
