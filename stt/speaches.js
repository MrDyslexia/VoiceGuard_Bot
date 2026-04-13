import OpenAI from "openai";
import { STTProvider } from "./base.js";
import { pcmToWav } from "../voice/buffer.js";

export class SpeachesSTT extends STTProvider {
  constructor(config) {
    super();
    this.language = config.language ?? "es";
    this.model = config.model ?? "base";

    this._client = new OpenAI({
      baseURL: `${config.url}/v1`,
      apiKey: "speaches", // no usada, pero requerida por el SDK
    });
  }

  async transcribe(pcmBuffer, userID) {
    const wavBuffer = pcmToWav(pcmBuffer, 16000);

    // El SDK de OpenAI acepta un File-like object o un ReadStream.
    // Construimos un Blob con el WAV.
    const blob = new Blob([wavBuffer], { type: "audio/wav" });
    const file = new File([blob], "audio.wav", { type: "audio/wav" });

    const response = await this._client.audio.transcriptions.create({
      model: this.model,
      file,
      language: this.language,
      response_format: "text",
    });

    const text = typeof response === "string" ? response : response.text;
    console.log(`[STT/speaches] userID=${userID} → "${text}"`);
    return text?.trim() ?? "";
  }
}
