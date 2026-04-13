import { getModLogs, upsertGuild } from "../database/queries.js";
import { serverMute, serverUnmute, kickFromVoice } from "../moderation/actions.js";
import { KeywordBanRule, KeywordWarnRule } from "../moderation/rules.js";

export function registerModCommands() {
  return [
    {
      name: "mod",
      description: "Comandos de moderación de voz",
      options: [
        {
          type: 1,
          name: "mute",
          description: "Silencia a un usuario en el canal de voz",
          options: [
            {
              type: 6, // USER
              name: "usuario",
              description: "Usuario a silenciar",
              required: true,
            },
            {
              type: 4, // INTEGER
              name: "segundos",
              description: "Duración del mute (0 = indefinido)",
              required: false,
            },
          ],
        },
        {
          type: 1,
          name: "unmute",
          description: "Quita el mute a un usuario",
          options: [
            {
              type: 6,
              name: "usuario",
              description: "Usuario",
              required: true,
            },
          ],
        },
        {
          type: 1,
          name: "logs",
          description: "Últimos logs de moderación",
          options: [
            {
              type: 6,
              name: "usuario",
              description: "Filtrar por usuario (opcional)",
              required: false,
            },
            {
              type: 4,
              name: "cantidad",
              description: "Cantidad de logs (max 20)",
              required: false,
            },
          ],
        },
        {
          type: 1,
          name: "rules",
          description: "Lista las reglas de moderación activas",
        },
        {
          type: 1,
          name: "rule_add",
          description: "Agrega una regla de moderación",
          options: [
            {
              type: 3, // STRING
              name: "tipo",
              description: "ban o warn",
              required: true,
              choices: [
                { name: "ban (mutear)", value: "ban" },
                { name: "warn (advertir)", value: "warn" },
              ],
            },
            {
              type: 3,
              name: "valor",
              description: "Palabra o frase a detectar",
              required: true,
            },
          ],
        },
      ],
    },
  ];
}

function isAdmin(member) {
  if (!member) return false;
  return member.permissions?.has("administrator") ?? false;
}

function isMod(member) {
  if (!member) return false;
  return isAdmin(member) || (member.permissions?.has("manageGuild") ?? false);
}

export async function handleModCommand(interaction, bot, modEngine) {
  const sub = interaction.data.options?.[0];
  if (!sub) return;

  const guildId = interaction.guildID;
  const member = interaction.member;
  const guild = bot.guilds.get(guildId);

  await interaction.acknowledge();
  upsertGuild(guildId);

  if (!isMod(member)) {
    return interaction.createFollowup("❌ Necesitas permisos de Moderador.");
  }

  switch (sub.name) {
    case "mute": {
      const targetId = sub.options[0].value;
      const seconds = sub.options[1]?.value ?? 0;
      await serverMute(guild, targetId, seconds * 1000);
      await interaction.createFollowup(
        `🔇 <@${targetId}> silenciado${seconds > 0 ? ` por ${seconds}s` : ""}.`
      );
      break;
    }

    case "unmute": {
      const targetId = sub.options[0].value;
      await serverUnmute(guild, targetId);
      await interaction.createFollowup(`🔊 Mute removido de <@${targetId}>.`);
      break;
    }

    case "logs": {
      const userId = sub.options.find((o) => o.name === "usuario")?.value ?? null;
      const cantidad = Math.min(sub.options.find((o) => o.name === "cantidad")?.value ?? 10, 20);

      const logs = getModLogs(guildId, userId, cantidad);

      if (logs.length === 0) {
        return interaction.createFollowup("No hay registros de moderación.");
      }

      const lines = logs.map((l) =>
        `\`${l.created_at.slice(0, 19)}\` <@${l.user_id}> — **${l.rule_matched}** → \`${l.action_taken}\``
      );

      await interaction.createFollowup(
        `**Últimos ${logs.length} registros:**\n${lines.join("\n")}`
      );
      break;
    }

    case "rules": {
      const rules = modEngine._rules;
      if (rules.length === 0) {
        return interaction.createFollowup("No hay reglas configuradas.");
      }
      const lines = rules.map((r) => {
        const kws = r.keywords?.join(", ") ?? "";
        return `• **${r.name}**${kws ? `: \`${kws}\`` : ""}`;
      });
      await interaction.createFollowup(
        `**Reglas activas:**\n${lines.join("\n")}`
      );
      break;
    }

    case "rule_add": {
      if (!isAdmin(member)) {
        return interaction.createFollowup("❌ Solo administradores pueden agregar reglas.");
      }
      const tipo = sub.options[0].value;
      const valor = sub.options[1].value.toLowerCase();

      if (tipo === "ban") {
        modEngine.addRule(new KeywordBanRule([valor]));
      } else {
        modEngine.addRule(new KeywordWarnRule([valor]));
      }

      await interaction.createFollowup(
        `✅ Regla **${tipo}** agregada para: \`${valor}\``
      );
      break;
    }
  }
}
