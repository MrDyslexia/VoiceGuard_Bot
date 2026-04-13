#!/usr/bin/env node

/**
 * Script de Prueba: STT Whisper.cpp
 * 
 * Propósito:
 * - Conectarse a un canal de Discord
 * - Escuchar a los usuarios durante X segundos
 * - Transcribir el audio capturado usando Whisper.cpp
 * - Mostrar resultados en consola
 * 
 * Uso:
 *   node test-stt.js [segundos] [verbose]
 *   node test-stt.js 10        # Por defecto 10 segundos
 *   node test-stt.js 20 true   # 20 segundos con verbose=true
 * 
 * Variables de entorno requeridas (.env):
 *   DISCORD_BOT_TOKEN  - Token del bot de Discord
 *   GUILD_ID           - ID del servidor Discord
 *   CHANNEL_ID         - ID del canal de voz donde escuchar
 */

import "dotenv/config.js";
import Dysnomia from "@projectdysnomia/dysnomia";
import { getSTTProvider } from "./stt/factory.js";
import { loadConfig } from "./config/settings.js";
import { pcmToWav } from "./voice/buffer.js";

// ────────────────────────────────────────────────────────────────────────────
// CONFIGURACIÓN
// ────────────────────────────────────────────────────────────────────────────

const RECORD_DURATION_MS = parseInt(process.argv[2]) * 1000 || 10000; // Por defecto 10s
const VERBOSE = process.argv[3] === "true" || process.argv[3] === "1";

const log = (level, msg, data = "") => {
  const timestamp = new Date().toISOString().slice(11, 19);
  const color = {
    INFO: "\x1b[36m",     // Cyan
    SUCCESS: "\x1b[32m",  // Green
    WARN: "\x1b[33m",     // Yellow
    ERROR: "\x1b[31m",    // Red
    DEBUG: "\x1b[90m",    // Gray
    RESET: "\x1b[0m"
  };
  
  const c = color[level] || color.INFO;
  const reset = color.RESET;
  
  if (level === "DEBUG" && !VERBOSE) return;
  
  console.log(`${c}[${timestamp}] [${level}]${reset} ${msg}${data ? " " + data : ""}`);
};

// ────────────────────────────────────────────────────────────────────────────
// VALIDAR CONFIGURACIÓN
// ────────────────────────────────────────────────────────────────────────────

log("INFO", "🎙️  Test de STT Whisper.cpp");
log("INFO", "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

if (!process.env.DISCORD_BOT_TOKEN) {
  log("ERROR", "DISCORD_BOT_TOKEN no encontrado en .env");
  process.exit(1);
}

if (!process.env.GUILD_ID || !process.env.CHANNEL_ID) {
  log("ERROR", "GUILD_ID o CHANNEL_ID no encontrado en .env");
  process.exit(1);
}

log("INFO", `Duración de captura: ${RECORD_DURATION_MS / 1000} segundos`);
log("INFO", `GUILD_ID: ${process.env.GUILD_ID}`);
log("INFO", `CHANNEL_ID: ${process.env.CHANNEL_ID}`);
log("INFO", "");

// ────────────────────────────────────────────────────────────────────────────
// CARGAR CONFIGURACIÓN Y PROVEEDOR STT
// ────────────────────────────────────────────────────────────────────────────

let config;
try {
  config = loadConfig();
} catch (err) {
  log("ERROR", "Error cargando config.toml:", err.message);
  process.exit(1);
}

let sttProvider;
try {
  log("INFO", `Proveedor STT: ${config.stt.provider}`);
  sttProvider = getSTTProvider(config.stt);
} catch (err) {
  log("ERROR", "Error inicializando proveedor STT:", err.message);
  process.exit(1);
}

// ────────────────────────────────────────────────────────────────────────────
// CREAR CLIENTE DISCORD
// ────────────────────────────────────────────────────────────────────────────

const INTENTS = 1 | 128 | 512; // guilds + guildVoiceStates + guildMessages

const bot = new Dysnomia.Client(process.env.DISCORD_BOT_TOKEN, {
  intents: INTENTS,
});

// ────────────────────────────────────────────────────────────────────────────
// MANEJO DE EVENTOS
// ────────────────────────────────────────────────────────────────────────────

bot.on("error", (err) => {
  log("ERROR", "Bot error:", err.message);
});

bot.on("warn", (msg) => {
  log("WARN", msg);
});

bot.on("ready", async () => {
  log("SUCCESS", "✓ Bot conectado a Discord");
  
  try {
    const guild = bot.guilds.get(process.env.GUILD_ID);
    if (!guild) {
      log("ERROR", `Servidor ${process.env.GUILD_ID} no encontrado`);
      process.exit(1);
    }
    
    const channel = guild.channels.get(process.env.CHANNEL_ID);
    if (!channel) {
      log("ERROR", `Canal ${process.env.CHANNEL_ID} no encontrado`);
      process.exit(1);
    }
    
    if (channel.type !== 2) {
      log("ERROR", "El canal no es un canal de voz");
      process.exit(1);
    }
    
    log("SUCCESS", `✓ Canal de voz encontrado: ${channel.name}`);
    log("INFO", "");
    
    // Unirse al canal de voz
    log("INFO", `Uniéndose al canal...`);
    const connection = await channel.join();
    log("SUCCESS", "✓ Unido al canal de voz");
    log("INFO", "");
    
    // Iniciar captura de audio
    await captureAudio(connection);
    
  } catch (err) {
    log("ERROR", "Error en el test:", err.message);
    if (VERBOSE) console.error(err);
    process.exit(1);
  }
});

// ────────────────────────────────────────────────────────────────────────────
// FUNCIÓN: CAPTURAR AUDIO
// ────────────────────────────────────────────────────────────────────────────

async function captureAudio(connection) {
  log("INFO", "🎤 Escuchando...");
  log("INFO", `Duración: ${RECORD_DURATION_MS / 1000} segundos`);
  log("INFO", "Habla en el canal de voz ahora:");
  log("INFO", "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  log("INFO", "");
  
  const audioChunks = [];
  const startTime = Date.now();
  let userCount = 0;
  const userAudioMap = new Map(); // userId → Buffer[]

  // Escuchar a usuarios
  const onUserAudio = (user, pcmBuffer) => {
    if (!userAudioMap.has(user.id)) {
      userAudioMap.set(user.id, []);
      userCount++;
      log("INFO", `${user.username} empezó a hablar`);
    }
    userAudioMap.get(user.id).push(Buffer.from(pcmBuffer));
  };

  connection.on("userSpeaking", onUserAudio);

  // Esperar a que termine el tiempo o que haya audio
  await new Promise((resolve) => {
    setTimeout(() => {
      connection.removeListener("userSpeaking", onUserAudio);
      resolve();
    }, RECORD_DURATION_MS);
  });

  const elapsedSeconds = (Date.now() - startTime) / 1000;
  
  log("INFO", "");
  log("INFO", `⏱️  Captura completada (${elapsedSeconds.toFixed(1)}s)`);
  log("INFO", "");

  if (userAudioMap.size === 0) {
    log("WARN", "⚠️  No se capturó audio de usuarios");
    log("INFO", "");
    log("INFO", "Asegúrate de:");
    log("INFO", "  1. Estar hablando en el canal de voz");
    log("INFO", "  2. El bot tiene permisos de conectar y escuchar");
    log("INFO", "  3. El micrófono está activo");
    log("INFO", "");
    
    // Salir del canal
    connection.disconnect();
    setTimeout(() => process.exit(0), 1000);
    return;
  }

  log("SUCCESS", `✓ Audio capturado de ${userCount} usuario(s)`);
  log("INFO", "");

  // ────────────────────────────────────────────────────────────────────────
  // TRANSCRIBIR AUDIO
  // ────────────────────────────────────────────────────────────────────────

  log("INFO", "🔄 Transcribiendo audio...");

  for (const [userId, buffers] of userAudioMap) {
    const user = bot.users.get(userId);
    const username = user?.username || `User ${userId}`;

    try {
      // Concatenar buffers
      const totalLength = buffers.reduce((sum, buf) => sum + buf.length, 0);
      const pcmBuffer = Buffer.concat(buffers, totalLength);

      log("DEBUG", `Transcribiendo ${username}: ${pcmBuffer.length} bytes`);

      // Transcribir
      const text = await sttProvider.transcribe(pcmBuffer, userId);

      log("INFO", "");
      log("SUCCESS", `✓ Transcripción de ${username}:`);
      if (text.trim()) {
        log("INFO", `  "${text}"`);
      } else {
        log("WARN", "  (silencio o no detectado)");
      }
      log("INFO", "");

    } catch (err) {
      log("ERROR", `Error transcribiendo a ${username}:`, err.message);
      log("INFO", "");
      
      if (err.message.includes("ECONNREFUSED")) {
        log("ERROR", "❌ No se puede conectar a Whisper.cpp server");
        log("INFO", "Asegúrate de ejecutar:");
        log("INFO", "  /opt/whisper-cpp/start-server.sh");
        log("INFO", "");
        process.exit(1);
      }
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // FINALIZAR
  // ────────────────────────────────────────────────────────────────────────

  log("SUCCESS", "✓ Test completado exitosamente");
  log("INFO", "");
  
  // Salir del canal
  connection.disconnect();
  
  // Esperar un poco antes de cerrar
  setTimeout(() => {
    log("INFO", "Desconectando...");
    process.exit(0);
  }, 1000);
}

// ────────────────────────────────────────────────────────────────────────────
// MANEJO DE CIERRE
// ────────────────────────────────────────────────────────────────────────────

process.on("SIGINT", () => {
  log("WARN", "\n⚠️  Interrupción detectada");
  process.exit(0);
});

process.on("uncaughtException", (err) => {
  log("ERROR", "Excepción no capturada:", err.message);
  if (VERBOSE) console.error(err);
  process.exit(1);
});
