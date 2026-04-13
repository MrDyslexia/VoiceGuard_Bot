import { KeywordBanRule, KeywordWarnRule, SpamRule } from "./rules.js";
import { serverMute, sendWarning, logInfraction } from "./actions.js";

export class ModerationEngine {
  constructor(bot, config) {
    this._bot = bot;
    this._enabled = config?.enabled ?? true;

    // Reglas predeterminadas — en producción se cargarían desde la BD
    this._rules = [
      new KeywordBanRule([]),  // populado desde /mod rule_add
      new KeywordWarnRule([]),
      new SpamRule({ maxUtterances: 8, windowMs: 15000 }),
    ];
  }

  addRule(rule) {
    this._rules.push(rule);
  }

  setRules(rules) {
    this._rules = rules;
  }

  /**
   * Evalúa el texto y ejecuta la acción correspondiente si hay infracción.
   *
   * @param {string} text - Transcripción del usuario
   * @param {string} userID
   * @param {string} guildId
   * @param {string} channelId
   * @param {object} guild - Guild Dysnomia (para acciones)
   * @param {string|null} logChannelId
   * @returns {Promise<{ action: string, rule: string } | null>} null si sin infracción
   */
  async evaluate(text, userID, guildId, channelId, guild, logChannelId) {
    if (!this._enabled) return null;

    for (const rule of this._rules) {
      const result = rule.evaluate(text, userID, guildId);
      if (!result) continue;

      const { action, rule: ruleName, matched } = result;

      console.log(
        `[Mod] Infracción: rule=${ruleName} action=${action} userID=${userID} matched="${matched}"`
      );

      logInfraction({
        guild_id: guildId,
        channel_id: channelId,
        user_id: userID,
        trigger_text: text.slice(0, 500),
        rule_matched: ruleName,
        action_taken: action,
      });

      if (action === "mute" && guild) {
        await serverMute(guild, userID, 60_000); // 60s
        await sendWarning(this._bot, logChannelId, userID,
          `Contenido prohibido detectado (regla: ${ruleName})`);
      } else if (action === "warn") {
        await sendWarning(this._bot, logChannelId, userID,
          `Advertencia por ${ruleName}`);
      }

      return result;
    }

    return null;
  }
}
