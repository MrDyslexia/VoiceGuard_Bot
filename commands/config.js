import { getGuild, upsertGuild, updateGuildField } from "../database/queries.js";

export function registerConfigCommands() {
  return [
    {
      name: "config",
      description: "Configuración del bot por servidor",
      options: [
        {
          type: 1,
          name: "listen_mode",
          description: "Cambia el modo de escucha (passive | wake_word)",
          options: [
            {
              type: 3, // STRING
              name: "modo",
              description: "passive o wake_word",
              required: true,
              choices: [
                { name: "passive", value: "passive" },
                { name: "wake_word", value: "wake_word" },
              ],
            },
          ],
        },
        {
          type: 1,
          name: "wake_word",
          description: "Define la palabra de activación",
          options: [
            {
              type: 3,
              name: "palabra",
              description: "Palabra clave",
              required: true,
            },
          ],
        },
        {
          type: 1,
          name: "stt",
          description: "Cambia el proveedor STT",
          options: [
            {
              type: 3,
              name: "provider",
              description: "speaches o openai-whisper",
              required: true,
              choices: [
                { name: "speaches (local)", value: "speaches" },
                { name: "OpenAI Whisper (pago)", value: "openai-whisper" },
              ],
            },
          ],
        },
        {
          type: 1,
          name: "tts",
          description: "Cambia el proveedor TTS",
          options: [
            {
              type: 3,
              name: "provider",
              description: "edge-tts o piper-http",
              required: true,
              choices: [
                { name: "edge-tts (cloud)", value: "edge-tts" },
                { name: "piper-http (local)", value: "piper-http" },
              ],
            },
          ],
        },
        {
          type: 1,
          name: "llm",
          description: "Cambia el modelo LLM",
          options: [
            {
              type: 3,
              name: "model",
              description: "Nombre del modelo (ej. qwen2.5:7b-instruct)",
              required: true,
            },
            {
              type: 3,
              name: "url",
              description: "Base URL de la API (opcional)",
              required: false,
            },
          ],
        },
        {
          type: 1,
          name: "show",
          description: "Muestra la configuración actual del servidor",
        },
      ],
    },
  ];
}

// En Dysnomia, interaction.member.permissions es un objeto Permission con .has(flag)
function isAdmin(member) {
  if (!member) return false;
  return member.permissions?.has("administrator") ?? false;
}

function isMod(member) {
  if (!member) return false;
  return isAdmin(member) || (member.permissions?.has("manageGuild") ?? false);
}

export async function handleConfigCommand(interaction, config) {
  const sub = interaction.data.options?.[0];
  if (!sub) return;

  const guildId = interaction.guildID;
  const member = interaction.member;

  await interaction.acknowledge();

  // Asegurar que el guild existe en la BD
  upsertGuild(guildId);

  const adminOnly = ["listen_mode", "wake_word", "stt", "tts", "llm"];
  const modOnly = ["show"];

  if (adminOnly.includes(sub.name) && !isAdmin(member)) {
    return interaction.createFollowup("❌ Necesitas permisos de Administrador.");
  }

  if (modOnly.includes(sub.name) && !isMod(member)) {
    return interaction.createFollowup("❌ Necesitas permisos de Moderador.");
  }

  switch (sub.name) {
    case "listen_mode": {
      const modo = sub.options[0].value;
      updateGuildField(guildId, "listen_mode", modo);
      await interaction.createFollowup(`✅ Modo de escucha cambiado a \`${modo}\``);
      break;
    }

    case "wake_word": {
      const palabra = sub.options[0].value;
      updateGuildField(guildId, "wake_word", palabra);
      await interaction.createFollowup(`✅ Wake word cambiado a \`${palabra}\``);
      break;
    }

    case "stt": {
      const provider = sub.options[0].value;
      updateGuildField(guildId, "stt_provider", provider);
      await interaction.createFollowup(`✅ STT cambiado a \`${provider}\``);
      break;
    }

    case "tts": {
      const provider = sub.options[0].value;
      updateGuildField(guildId, "tts_provider", provider);
      await interaction.createFollowup(`✅ TTS cambiado a \`${provider}\``);
      break;
    }

    case "llm": {
      const model = sub.options[0].value;
      const url = sub.options[1]?.value;
      updateGuildField(guildId, "llm_model", model);
      if (url) updateGuildField(guildId, "llm_base_url", url);
      await interaction.createFollowup(
        `✅ LLM cambiado a \`${model}\`${url ? ` (URL: ${url})` : ""}`
      );
      break;
    }

    case "show": {
      const g = getGuild(guildId);
      const lines = [
        `**Configuración de este servidor:**`,
        `Modo: \`${g?.listen_mode ?? config.voice.listen_mode}\``,
        `Wake word: \`${g?.wake_word ?? config.voice.wake_word}\``,
        `STT: \`${g?.stt_provider ?? config.stt.provider}\``,
        `TTS: \`${g?.tts_provider ?? config.tts.provider}\``,
        `LLM: \`${g?.llm_model ?? config.llm.model}\``,
        `LLM URL: \`${g?.llm_base_url ?? config.llm.base_url}\``,
        `Moderación: \`${g?.mod_enabled ? "activada" : "desactivada"}\``,
        `Canal de logs: ${g?.log_channel_id ? `<#${g.log_channel_id}>` : "no configurado"}`,
        `*(Los valores de SQLite sobreescriben config.toml)*`,
      ];
      await interaction.createFollowup(lines.join("\n"));
      break;
    }
  }
}
