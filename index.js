/**
 * VoiceGuard Bot — Entry Point
 *
 * Orden de inicialización:
 * 1. Cargar config (TOML + env vars)
 * 2. Inicializar SQLite
 * 3. Cargar modelo Vosk STT
 * 4. Crear instancias de STT, TTS, LLM, Moderation
 * 5. Iniciar bot Dysnomia
 * 6. Registrar slash commands
 * 7. Iniciar health server
 */

import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Dysnomia = require("@projectdysnomia/dysnomia");

import { loadConfig } from "./config/settings.js";
import { initDB } from "./database/db.js";
import { initConnectionManager, getAllConnections } from "./voice/connection.js";
import { getSTTProvider } from "./stt/factory.js";
import { getTTSProvider } from "./tts/factory.js";
import { LLMClient } from "./llm/client.js";
import { ModerationEngine } from "./moderation/engine.js";
import { VoicePipeline } from "./voice/pipeline.js";
import { startHealthServer } from "./health/server.js";
import {
  registerVoiceCommands,
  handleVoiceCommand,
} from "./commands/voice.js";
import {
  registerConfigCommands,
  handleConfigCommand,
} from "./commands/config.js";
import {
  registerModCommands,
  handleModCommand,
} from "./commands/mod.js";

// ── 1. Config ─────────────────────────────────────────────────────────────────
const config = loadConfig("./config.toml");

const LOG_LEVEL = config.logging.level;
function log(level, ...args) {
  const levels = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
  if ((levels[level] ?? 1) >= (levels[LOG_LEVEL] ?? 1)) {
    console[level === "WARN" ? "warn" : level === "ERROR" ? "error" : "log"](
      `[${level}]`, ...args
    );
  }
}

log("INFO", "VoiceGuard iniciando...");

// ── 2. SQLite ─────────────────────────────────────────────────────────────────
initDB(config.database.path);

// ── 3. Providers ──────────────────────────────────────────────────────────────
// Nota: Vosk STT se carga ahora sin servidor Python externo
const sttProvider = getSTTProvider(config.stt);

// Obtener el modelo Vosk si está disponible
let voskModel = null;
if (sttProvider.getModel) {
  voskModel = sttProvider.getModel();
}

const ttsProvider = getTTSProvider(config.tts);
const llmClient = new LLMClient(config.llm);

// ── 4. Bot Dysnomia ───────────────────────────────────────────────────────────
// Solo intents no-privilegiados.
// GUILD_MEMBERS(2) y MESSAGE_CONTENT(32768) son privilegiados — requieren
// activación explícita en Discord Developer Portal → Bot → Privileged Gateway Intents.
// Si no están habilitados, Discord cierra el gateway con código 4014 y los
// canales no se cachean correctamente.
const INTENTS = 1 | 128 | 512; // guilds + guildVoiceStates + guildMessages

const bot = new Dysnomia.Client(config.discord.token, {
  intents: INTENTS,
  allowedMentions: { everyone: false },
});

// ── Moderation & Pipeline ────────────────────────────────────────────────────
const modEngine = new ModerationEngine(bot, config.moderation);

const pipeline = new VoicePipeline({
  sttProvider,
  ttsProvider,
  llmClient,
  modEngine,
  config,
  bot,
});

// ── Connection manager ────────────────────────────────────────────────────────
initConnectionManager(bot, config, voskModel);

// ── 5. Events ─────────────────────────────────────────────────────────────────
bot.on("ready", async () => {
  log("INFO", `Bot listo como ${bot.user.username}#${bot.user.discriminator}`);

  // Diagnóstico del cache de guilds y canales
  for (const [gid, guild] of bot.guilds) {
    const voiceChannels = [...guild.channels.values()].filter(c => c.type === 2 || c.type === 13);
    log("INFO", `Guild cacheado: ${guild.name} (${gid}) — ${guild.channels.size} canales, ${voiceChannels.length} de voz`);
  }

  // Registrar slash commands globalmente
  try {
    const commands = [
      ...registerVoiceCommands(bot, config, pipeline),
      ...registerConfigCommands(),
      ...registerModCommands(),
    ];

    await bot.bulkEditCommands(commands);
    log("INFO", `${commands.length} slash commands registrados`);
  } catch (err) {
    log("ERROR", `Error registrando commands: ${err.message}`);
  }
});

bot.on("interactionCreate", async (interaction) => {
  if (interaction.type !== 2) return; // Solo APPLICATION_COMMAND

  const name = interaction.data?.name ?? "unknown";

  try {
    // Los comandos requieren contexto de servidor
    if (!interaction.guildID) {
      await interaction.createMessage({
        content: "Este bot solo funciona dentro de un servidor.",
        flags: 64, // ephemeral
      });
      return;
    }

    if (name === "vc") {
      await handleVoiceCommand(interaction, bot, config, pipeline);
    } else if (name === "config") {
      await handleConfigCommand(interaction, config);
    } else if (name === "mod") {
      await handleModCommand(interaction, bot, modEngine);
    }
  } catch (err) {
    log("ERROR", `Error en interacción ${name}: ${err.message}`);
    try {
      await interaction.createFollowup(`Error interno: ${err.message}`);
    } catch (_) {}
  }
});

// ── Voice State Updates — Limpiar usuarios cuando salen del canal ────────────
bot.on("voiceStateUpdate", (member, oldState, newState) => {
  // Este event se dispara cuando un usuario cambia de estado de voz
  // oldState = estado anterior, newState = estado nuevo
  // No necesitamos hacer nada aquí por ahora, AudioProcessor se encarga
  // en el disconnect event de la conexión de voz
});

bot.on("error", (err) => {
  log("ERROR", `Bot error: ${err.message}`);
});

bot.on("warn", (msg) => {
  log("WARN", `Bot warn: ${msg}`);
});

// ── 7. Health server ──────────────────────────────────────────────────────────
startHealthServer(config.health, getAllConnections());

// ── Conectar ──────────────────────────────────────────────────────────────────
log("INFO", "Conectando a Discord...");
bot.connect();

// ── Shutdown limpio ───────────────────────────────────────────────────────────
async function shutdown(signal) {
  log("INFO", `Señal ${signal} recibida. Apagando...`);

  llmClient.destroy();
  await ttsProvider.destroy?.();

  for (const [guildId] of getAllConnections()) {
    const { leaveChannel } = await import("./voice/connection.js");
    await leaveChannel(guildId).catch(() => {});
  }

  bot.disconnect();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("unhandledRejection", (err) => {
  log("ERROR", `unhandledRejection: ${err?.message ?? err}`);
});

process.on("uncaughtException", (err) => {
  log("ERROR", `uncaughtException: ${err?.message ?? err}`);
});
