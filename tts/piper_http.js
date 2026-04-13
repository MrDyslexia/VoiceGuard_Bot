import { TTSProvider } from "./base.js";

/**
 * PiperHTTP — TTS vía un servidor Piper HTTP.
 * Piper expone POST / con body { text, voice } y retorna audio WAV.
 */
export class PiperHTTP extends TTSProvider {
  constructor(config) {
    super();
    this.url = config.url ?? "http://localhost:5000";
    this.voice = config.voice ?? "es_ES-davefx-medium";
  }

  async synthesize(text) {
    const response = await fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice: this.voice }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Piper TTS HTTP ${response.status}: ${errText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}
