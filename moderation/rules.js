/**
 * Reglas de moderación.
 *
 * Cada regla implementa: evaluate(text, userID, guildId) → { action, rule } | null
 */

export class KeywordBanRule {
  constructor(keywords = []) {
    this.keywords = keywords.map((k) => k.toLowerCase());
    this.name = "keyword_ban";
  }

  evaluate(text) {
    const lower = text.toLowerCase();
    const matched = this.keywords.find((kw) => lower.includes(kw));
    if (matched) {
      return { action: "mute", rule: this.name, matched };
    }
    return null;
  }
}

export class KeywordWarnRule {
  constructor(keywords = []) {
    this.keywords = keywords.map((k) => k.toLowerCase());
    this.name = "keyword_warn";
  }

  evaluate(text) {
    const lower = text.toLowerCase();
    const matched = this.keywords.find((kw) => lower.includes(kw));
    if (matched) {
      return { action: "warn", rule: this.name, matched };
    }
    return null;
  }
}

/**
 * SpamRule — detecta si un usuario habla demasiado en poco tiempo.
 * Umbral: más de `maxUtterances` utterances en `windowMs` ms.
 */
export class SpamRule {
  constructor({ maxUtterances = 5, windowMs = 10000 } = {}) {
    this.maxUtterances = maxUtterances;
    this.windowMs = windowMs;
    this.name = "spam";
    // Map<userID, number[]> — timestamps de utterances recientes
    this._history = new Map();
  }

  evaluate(text, userID) {
    const now = Date.now();
    const timestamps = (this._history.get(userID) ?? []).filter(
      (t) => now - t < this.windowMs
    );
    timestamps.push(now);
    this._history.set(userID, timestamps);

    if (timestamps.length > this.maxUtterances) {
      return { action: "warn", rule: this.name, matched: "spam_detected" };
    }
    return null;
  }
}
