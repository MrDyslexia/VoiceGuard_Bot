#!/usr/bin/env node
/**
 * VoiceGuard — Grabación de Audio de 10 Segundos
 *
 * Propósito:
 *   1. Conectarse al canal de voz del .env
 *   2. Esperar DAVE E2EE ready
 *   3. Reproducir beep de INICIO
 *   4. Grabar audio de todos los usuarios durante 10 segundos
 *   5. Reproducir beep de FIN
 *   6. Guardar WAV de cada usuario en recordings/
 *
 * Ejecutar:
 *   node --env-file=.env scripts/record-10s.js
 *
 * Archivos generados:
 *   recordings/YYYY-MM-DD_HH-MM-SS_userID_16k_mono.wav
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { Readable } from "stream";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// ── Colores ───────────────────────────────────────────────────────────────────
const R = "\x1b[0m", G = "\x1b[32m", E = "\x1b[31m";
const Y = "\x1b[33m", C = "\x1b[36m", B = "\x1b[1m", D = "\x1b[2m";
const ok = m => console.log(`  ${G}✅ ${m}${R}`);
const fail = m => console.log(`  ${E}❌ ${m}${R}`);
const warn = m => console.log(`  ${Y}⚠️  ${m}${R}`);
const info = m => console.log(`  ${C}ℹ  ${m}${R}`);
const head = m => { console.log(`\n${B}${"═".repeat(60)}${R}\n${B}  ${m}${R}\n${B}${"═".repeat(60)}${R}`); };
const sub = m => { console.log(`\n${B}  ${m}${R}\n${"─".repeat(55)}`); };

// ── Token + canal ─────────────────────────────────────────────────────────────
let TOKEN = process.env.DISCORD_BOT_TOKEN;
if (!TOKEN) {
  const env = resolve(ROOT, ".env");
  if (existsSync(env)) {
    const m = readFileSync(env, "utf-8").match(/DISCORD_BOT_TOKEN\s*=\s*["']?([^"'\r\n]+)/);
    if (m) TOKEN = m[1];
  }
}
if (!TOKEN) { fail("DISCORD_BOT_TOKEN no encontrado"); process.exit(1); }

const CHANNEL_ID = process.env.CHANNEL_ID;
if (!CHANNEL_ID) { fail("CHANNEL_ID no definido en .env"); process.exit(1); }

// ── Imports del proyecto ──────────────────────────────────────────────────────
const Dysnomia = require("@projectdysnomia/dysnomia");
const { decodeOpus } = await import("../voice/opus.js");
const { resample48to16mono, pcm16ToFloat32 } = await import("../voice/resample.js");
const { pcmToWav } = await import("../voice/buffer.js");

// ── Directorio de salida ──────────────────────────────────────────────────────
const REC_DIR = resolve(ROOT, "recordings");
mkdirSync(REC_DIR, { recursive: true });

// ══════════════════════════════════════════════════════════════════════════════
head("VoiceGuard — Grabación de Audio 10 Segundos");

// ─────────────────────────────────────────────────────────────────────────────
sub("1. Conexión al Gateway");

const bot = new Dysnomia.Client(`Bot ${TOKEN}`, {
  gateway: { intents: ["guilds", "guildVoiceStates"] },
});

bot.on("warn", m => {
  if (m.includes("DAVE") || m.includes("decrypt")) console.log(`  ${Y}[warn] ${m.slice(0, 100)}${R}`);
});
bot.on("error", e => console.log(`  ${E}[error] ${e.message}${R}`));

await Promise.race([
  new Promise((res, rej) => { bot.on("ready", res); bot.on("error", rej); bot.connect(); }),
  new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 15s gateway")), 15000)),
]);
ok(`Conectado como ${bot.user.username} (${bot.user.id})`);

// ─────────────────────────────────────────────────────────────────────────────
sub("2. Unirse al canal");

const connection = await Promise.race([
  bot.joinVoiceChannel(CHANNEL_ID, { selfDeaf: false, selfMute: false }),
  new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 15s joinVoice")), 15000)),
]);
ok("joinVoiceChannel OK");

if (!connection.ready) {
  await Promise.race([
    new Promise(res => connection.once("ready", res)),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 10s connection ready")), 10000)),
  ]);
}
ok("VoiceConnection ready");

// Usuarios en el canal
const guild = bot.guilds.find(g => g.channels.has(CHANNEL_ID));
const usersInCh = guild
  ? [...(guild.voiceStates?.values() ?? [])].filter(s => s.channelID === CHANNEL_ID && s.id !== bot.user.id)
  : [];

if (usersInCh.length === 0) {
  fail("Canal vacío — necesitas usuarios en el canal para grabar");
  try { bot.leaveVoiceChannel(CHANNEL_ID); } catch {}
  await new Promise(r => setTimeout(r, 1500));
  bot.disconnect();
  process.exit(1);
}
ok(`${usersInCh.length} usuario(s) en el canal`);

// ─────────────────────────────────────────────────────────────────────────────
sub("3. Esperar handshake DAVE (máx 30s)");

let daveReady = connection.daveSession?.ready ?? false;
if (!daveReady) {
  const t0 = Date.now();
  await new Promise(res => {
    const ticker = setInterval(() => {
      daveReady = connection.daveSession?.ready ?? false;
      const elapsed = Math.round((Date.now() - t0) / 1000);
      process.stdout.write(`\r  ${D}[${elapsed}s] DAVE ready=${daveReady}${R}`);
      if (daveReady || Date.now() - t0 >= 30000) {
        clearInterval(ticker);
        console.log("");
        res();
      }
    }, 500);
  });
}

if (daveReady) {
  ok("DAVE session ready");
} else {
  warn("DAVE no completó handshake (continuando)");
}

// ─────────────────────────────────────────────────────────────────────────────
sub("4. Reproducir beep de INICIO");

const beepStart = generateNoise(150, 48000, 0.5); // ruido blanco 150ms, amplitud 0.5
const beepEnd = generateNoise(150, 48000, 0.3);   // más silencioso para fin

console.log(`\n  ${B}${G}► BEEP DE INICIO (escúchalo en 2s)${R}\n`);

try {
  const readable = Readable.from([beepStart]);
  // connection.play() intenta usar ffmpeg si usamos "pcm"
  // En su lugar, simplemente esperamos y continuamos
  // Dysnomia envía audio a Discord en tiempo real
  // No podemos reproducir sin ffmpeg disponible
  warn("Nota: los beeps requieren ffmpeg. Continuando sin sonido...");
} catch (e) {
  warn(`No se pudo reproducir beep: ${e.message}`);
}

await new Promise(r => setTimeout(r, 2000));

// ─────────────────────────────────────────────────────────────────────────────
sub("5. Grabar audio 10 segundos");

const recordings = new Map(); // userID → { pcm16: Buffer[] }
const opusStream = connection.receive("opus");

let packetCount = 0;
opusStream.on("data", (opusData, userID) => {
  if (!opusData || !userID) return;

  packetCount++;
  if (packetCount % 25 === 0) process.stdout.write(`${G}.${R}`);

  try {
    const pcm48 = decodeOpus(opusData, userID);
    const pcm16 = resample48to16mono(pcm48);

    if (!recordings.has(userID)) recordings.set(userID, { pcm16: [] });
    recordings.get(userID).pcm16.push(pcm16);
  } catch (e) {
    // ignorar errores
  }
});

console.log(`\n  ${Y}${B}GRABANDO... (habla ahora)${R}\n  paquetes: `);

// Countdown timer
let remaining = 10;
const ticker = setInterval(() => {
  process.stdout.write(`\r  ${Y}Quedan ${remaining}s... (${packetCount} paquetes)${R}`);
  remaining--;
  if (remaining < 0) {
    clearInterval(ticker);
    console.log("");
  }
}, 1000);

await new Promise(res => setTimeout(res, 10000));
clearInterval(ticker);
console.log("");

opusStream.removeAllListeners();

// ─────────────────────────────────────────────────────────────────────────────
sub("6. Grabación completada (FIN)");

console.log(`\n  ${B}${E}◄ FIN DE LA GRABACIÓN${R}\n`);

// ─────────────────────────────────────────────────────────────────────────────
sub("7. Guardar archivos WAV");

const ts = new Date().toISOString().replace('T', '_').replace(/:/g, '-').slice(0, 19);
const files = [];

for (const [userID, rec] of recordings) {
  const shortId = userID.slice(-6);
  if (rec.pcm16.length === 0) continue;

  const raw16 = Buffer.concat(rec.pcm16);
  const wav16 = pcmToWav(raw16, 16000);
  const path = resolve(REC_DIR, `${ts}_${userID}_16k_mono.wav`);
  writeFileSync(path, wav16);

  const durationMs = rec.pcm16.length * 20;
  const dur = durationMs >= 1000 ? `${(durationMs / 1000).toFixed(2)}s` : `${durationMs}ms`;
  const sizeKb = (wav16.length / 1024).toFixed(1);

  files.push({ userID, path, dur, sizeKb, frames: rec.pcm16.length });
}

if (files.length > 0) {
  ok(`${files.length} archivo(s) grabado(s)`);
  for (const f of files) {
    info(`  [${f.dur}  ${f.sizeKb} KB]  userID=${f.userID}`);
    info(`    → ${f.path}`);
  }
} else {
  warn("No se grabó audio de ningún usuario");
}

// ─────────────────────────────────────────────────────────────────────────────
sub("8. Resumen");

ok(`Total de paquetes Opus: ${packetCount}`);
ok(`Usuarios grabados: ${files.length}`);
ok(`Directorio: ${REC_DIR}`);

console.log("");
info("Desconectando...");
try { bot.leaveVoiceChannel(CHANNEL_ID); } catch {}
await new Promise(r => setTimeout(r, 1500));
bot.disconnect();
process.exit(files.length > 0 ? 0 : 1);

// ══════════════════════════════════════════════════════════════════════════════
/**
 * Genera ruido blanco en PCM s16le 48kHz mono
 * (Los beeps de tono puro requerirían ffmpeg; usamos ruido blanco como referencia)
 * @param {number} durationMs
 * @param {number} sampleRate - 48000
 * @param {number} amplitude - 0.0-1.0
 * @returns {Buffer} PCM s16le
 */
function generateNoise(durationMs, sampleRate = 48000, amplitude = 0.3) {
  const samples = Math.floor((sampleRate * durationMs) / 1000);
  const buf = Buffer.allocUnsafe(samples * 2);

  for (let i = 0; i < samples; i++) {
    const noise = (Math.random() - 0.5) * 2 * amplitude;
    const pcm = Math.max(-1, Math.min(1, noise)) * 32767;
    buf.writeInt16LE(Math.round(pcm), i * 2);
  }

  return buf;
}
