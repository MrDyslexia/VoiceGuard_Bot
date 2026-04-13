/**
 * validate-voice.js — Valida la estructura de paquetes de audio de Dysnomia.
 *
 * Ejecutar con: node scripts/validate-voice.js
 *
 * El script se conecta a un canal de voz, registra la estructura exacta
 * de los primeros paquetes recibidos y valida que tienen el formato esperado.
 * Útil para verificar compatibilidad antes de ejecutar el pipeline completo.
 *
 * Requiere: DISCORD_BOT_TOKEN, GUILD_ID y CHANNEL_ID en .env o como env vars.
 */

import { readFileSync } from "fs";
import { resolve } from "path";

// Cargar .env manualmente (sin dependencias)
function loadEnv(path) {
  try {
    const lines = readFileSync(path, "utf8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = value;
    }
  } catch (_) {}
}

loadEnv(resolve(process.cwd(), ".env"));

const token = process.env.DISCORD_BOT_TOKEN;
const guildId = process.env.GUILD_ID;
const channelId = process.env.CHANNEL_ID;

if (!token || !guildId || !channelId) {
  console.error(
    "Faltan variables de entorno: DISCORD_BOT_TOKEN, GUILD_ID, CHANNEL_ID"
  );
  process.exit(1);
}

import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Dysnomia = require("@projectdysnomia/dysnomia");

const bot = new Dysnomia.Client(token, {
  intents: [
    "guilds",
    "guildVoiceStates",
  ],
});

let packetsReceived = 0;
const MAX_PACKETS = 10;

bot.on("ready", async () => {
  console.log(`[Validate] Bot conectado como ${bot.user.username}`);
  console.log(`[Validate] Uniéndose a guild=${guildId} channel=${channelId}`);

  try {
    const connection = await bot.joinVoiceChannel(channelId, {
      selfDeaf: false,
      selfMute: false,
    });

    connection.on("ready", () => {
      console.log("[Validate] VoiceConnection lista. Esperando paquetes de audio...");
      const opusStream = connection.receive("opus");

      opusStream.on("data", (packet) => {
        packetsReceived++;

        // Validar estructura
        const keys = Object.keys(packet);
        const hasData = "data" in packet;
        const hasUserID = "userID" in packet;
        const dataIsBuffer = Buffer.isBuffer(packet.data);
        const userIDIsString = typeof packet.userID === "string";

        console.log(`\n[Packet #${packetsReceived}]`);
        console.log(`  keys: ${JSON.stringify(keys)}`);
        console.log(`  packet.userID: ${packet.userID} (type: ${typeof packet.userID})`);
        console.log(`  packet.data: Buffer=${dataIsBuffer} length=${packet.data?.length}`);
        console.log(`  ✓ hasData: ${hasData}`);
        console.log(`  ✓ hasUserID: ${hasUserID}`);
        console.log(`  ✓ data is Buffer: ${dataIsBuffer}`);
        console.log(`  ✓ userID is string: ${userIDIsString}`);

        const valid = hasData && hasUserID && dataIsBuffer && userIDIsString;
        console.log(`  → Estructura válida: ${valid ? "✅ SÍ" : "❌ NO"}`);

        if (packetsReceived >= MAX_PACKETS) {
          console.log(`\n[Validate] ${MAX_PACKETS} paquetes validados. Desconectando...`);
          connection.disconnect();
          bot.disconnect();
          process.exit(0);
        }
      });
    });

    connection.on("error", (err) => {
      console.error(`[Validate] Error de conexión: ${err.message}`);
      process.exit(1);
    });

  } catch (err) {
    console.error(`[Validate] Error al unirse al canal: ${err.message}`);
    process.exit(1);
  }
});

bot.on("error", (err) => {
  console.error(`[Validate] Bot error: ${err.message}`);
});

bot.connect();

// Timeout de seguridad
setTimeout(() => {
  console.warn(`[Validate] Timeout — no se recibieron paquetes en 60s`);
  console.warn("Asegúrate de hablar en el canal de voz después de conectarte.");
  bot.disconnect();
  process.exit(1);
}, 60_000);
