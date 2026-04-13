import OpenAI from "openai";
import { buildSystemPrompt } from "./prompts.js";

/**
 * LLMClient — cliente OpenAI-compatible con historial limitado por conversación.
 *
 * Historial: ventana deslizante de max_turns mensajes por (guildId, channelId).
 * TTL: si no hay actividad en ttl_minutes → se limpia el historial.
 * Sweep: cada 60 segundos, se limpian conversaciones expiradas.
 */
export class LLMClient {
  constructor(config) {
    this.model = config.model ?? "qwen2.5:7b-instruct";
    this.maxTokens = config.max_tokens ?? 300;
    this.systemPrompt = buildSystemPrompt(config.system_prompt);
    this.maxTurns = config.history?.max_turns ?? 20;
    this.ttlMs = (config.history?.ttl_minutes ?? 15) * 60 * 1000;

    this._client = new OpenAI({
      baseURL: config.base_url,
      apiKey: config.api_key ?? "ollama",
    });

    // Map<key, { messages: [], lastActivity: timestamp }>
    this._histories = new Map();

    // Sweep de conversaciones expiradas cada 60 segundos
    this._sweepInterval = setInterval(() => this._sweep(), 60_000);
  }

  _key(guildId, channelId) {
    return `${guildId}:${channelId}`;
  }

  _getHistory(guildId, channelId) {
    const key = this._key(guildId, channelId);
    if (!this._histories.has(key)) {
      this._histories.set(key, { messages: [], lastActivity: Date.now() });
    }
    const hist = this._histories.get(key);
    hist.lastActivity = Date.now();
    return hist;
  }

  _sweep() {
    const now = Date.now();
    let swept = 0;
    for (const [key, hist] of this._histories) {
      if (now - hist.lastActivity > this.ttlMs) {
        this._histories.delete(key);
        swept++;
      }
    }
    if (swept > 0) {
      console.log(`[LLM] Sweep: ${swept} conversación(es) expiradas eliminadas`);
    }
  }

  clearHistory(guildId, channelId) {
    this._histories.delete(this._key(guildId, channelId));
  }

  /**
   * Genera una respuesta del LLM.
   *
   * @param {string} guildId
   * @param {string} channelId
   * @param {string} userText - Mensaje del usuario
   * @param {string} [customSystemPrompt] - Sobreescribe el system prompt
   * @returns {Promise<string>} Respuesta del LLM
   */
  async chat(guildId, channelId, userText, customSystemPrompt) {
    const hist = this._getHistory(guildId, channelId);

    hist.messages.push({ role: "user", content: userText });

    // Ventana deslizante: máx maxTurns mensajes (sin contar system)
    if (hist.messages.length > this.maxTurns * 2) {
      hist.messages = hist.messages.slice(-this.maxTurns * 2);
    }

    const messages = [
      { role: "system", content: customSystemPrompt ?? this.systemPrompt },
      ...hist.messages,
    ];

    const completion = await this._client.chat.completions.create({
      model: this.model,
      messages,
      max_tokens: this.maxTokens,
      stream: false,
    });

    const reply = completion.choices[0]?.message?.content?.trim() ?? "";

    hist.messages.push({ role: "assistant", content: reply });
    hist.lastActivity = Date.now();

    return reply;
  }

  destroy() {
    clearInterval(this._sweepInterval);
  }
}
