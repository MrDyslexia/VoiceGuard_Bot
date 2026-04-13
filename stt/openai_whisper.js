import OpenAI from "openai";
import { STTProvider } from "./base.js";
import { pcmToWav } from "../voice/buffer.js";

export class OpenAIWhisperSTT extends STTProvider {
  constructor(config) {
    super();
    this.model = config.model ?? "whisper-1";

    this._client = new OpenAI({
      apiKey: config.api_key || process.env.OPENAI_API_KEY,
    });
  }

  async transcribe(pcmBuffer, userID) {
    const wavBuffer = pcmToWav(pcmBuffer, 16000);

    const blob = new Blob([wavBuffer], { type: "audio/wav" });
    const file = new File([blob], "audio.wav", { type: "audio/wav" });

    const response = await this._client.audio.transcriptions.create({
      model: this.model,
      file,
      language: "es",
      response_format: "text",
    });

    const text = typeof response === "string" ? response : response.text;
    console.log(`[STT/openai-whisper] userID=${userID} → "${text}"`);
    return text?.trim() ?? "";
  }
}
