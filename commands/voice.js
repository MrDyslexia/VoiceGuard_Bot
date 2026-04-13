import { joinChannel, leaveChannel, getConnection } from "../voice/connection.js";
import { VADManager } from "../voice/vad.js";

/**
 * Registra los slash commands /vc en Dysnomia.
 */
export function registerVoiceCommands(bot, config, pipeline) {
  // Los slash commands se registran vía REST al iniciar
  return [
    {
      name: "vc",
      description: "Control del canal de voz",
      options: [
        {
          type: 1, // SUB_COMMAND
          name: "join",
          description: "Une el bot al canal de voz",
          options: [
            {
              type: 7, // CHANNEL
              name: "canal",
              description: "Canal al que unirse (opcional)",
              required: false,
            },
          ],
        },
        {
          type: 1,
          name: "leave",
          description: "Desconecta el bot del canal de voz",
        },
        {
          type: 1,
          name: "status",
          description: "Muestra el estado actual del bot de voz",
        },
      ],
    },
  ];
}

/**
 * Maneja interacciones de /vc
 */
export async function handleVoiceCommand(interaction, bot, config, pipeline, reconnectManager) {
  const sub = interaction.data.options?.[0];
  if (!sub) return;

  const guildId = interaction.guildID;
  const member = interaction.member;

  await interaction.acknowledge();

  switch (sub.name) {
    case "join": {
      // Buscar canal: opción explícita → canal de voz del usuario → error
      let channelId = sub.options?.[0]?.value;

      if (!channelId) {
        // Buscar canal de voz del usuario en el guild
        const guild = bot.guilds.get(guildId);
        const voiceState = guild?.voiceStates?.get(member.id);
        channelId = voiceState?.channelID;
      }

      if (!channelId) {
        return interaction.createFollowup(
          "Debes estar en un canal de voz o especificar uno."
        );
      }

      try {
        const vadManager = new VADManager(config.voice);
        await joinChannel(guildId, channelId, vadManager, pipeline);
        await interaction.createFollowup(
          `Conectado al canal <#${channelId}>. Modo: \`${config.voice.listen_mode}\``
        );
      } catch (err) {
        console.error(`[Cmd/vc join] ${err.message}`);
        await interaction.createFollowup(`Error al conectar: ${err.message}`);
      }
      break;
    }

    case "leave": {
      const state = getConnection(guildId);
      if (!state) {
        return interaction.createFollowup("El bot no está en ningún canal de voz.");
      }
      await leaveChannel(guildId);
      await interaction.createFollowup("Desconectado del canal de voz.");
      break;
    }

    case "status": {
      const state = getConnection(guildId);
      if (!state) {
        return interaction.createFollowup("El bot no está conectado a ningún canal de voz.");
      }

      const uptime = process.uptime();
      const h = Math.floor(uptime / 3600);
      const m = Math.floor((uptime % 3600) / 60);
      const s = Math.floor(uptime % 60);

      const lines = [
        `**Estado VoiceGuard**`,
        `Canal: <#${state.channelId}>`,
        `Modo: \`${config.voice.listen_mode}\``,
        `STT: \`${config.stt.provider}\``,
        `TTS: \`${config.tts.provider}\``,
        `LLM: \`${config.llm.model}\``,
        `Uptime: \`${h}h ${m}m ${s}s\``,
        `Reconexión: un solo canal por servidor`,
      ];

      await interaction.createFollowup(lines.join("\n"));
      break;
    }
  }
}
