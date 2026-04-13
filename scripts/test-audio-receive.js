#!/usr/bin/env node
/**
 * VoiceGuard — Test de Recepción de Audio
 *
 * Verifica el pipeline completo:
 *   Opus RTP → opusData+userID correctos → decode → resample → VAD
 *
 * Fases:
 *   1. Silero VAD
 *   2. Gateway + unirse al canal
 *   3. Esperar handshake DAVE (hasta 30s)
 *   4. Escuchar audio 20s — necesita alguien hablando
 *   5. Resultados
 *
 * Ejecutar:
 *   node --env-file=.env scripts/test-audio-receive.js
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// ── Colores ───────────────────────────────────────────────────────────────────
const R  = "\x1b[0m", G = "\x1b[32m", E = "\x1b[31m";
const Y  = "\x1b[33m", C = "\x1b[36m", B = "\x1b[1m", D = "\x1b[2m";
const ok   = m => console.log(`  ${G}✅ ${m}${R}`);
const fail = m => console.log(`  ${E}❌ ${m}${R}`);
const warn = m => console.log(`  ${Y}⚠️  ${m}${R}`);
const info = m => console.log(`  ${C}ℹ  ${m}${R}`);
const head = m => { console.log(`\n${B}${"═".repeat(60)}${R}\n${B}  ${m}${R}\n${B}${"═".repeat(60)}${R}`); };
const sub  = m => { console.log(`\n${B}  ${m}${R}\n${"─".repeat(55)}`); };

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
const { decodeOpus }         = await import("../voice/opus.js");
const { resample48to16mono, pcm16ToFloat32 } = await import("../voice/resample.js");
const { initSilero, createInitialState, processSileroFrame } = await import("../voice/silero.js");
const { FrameAligner } = await import("../voice/frame-aligner.js");
const { pcmToWav } = await import("../voice/buffer.js");

// ── Directorio de salida de audio ─────────────────────────────────────────────
const OUT_DIR = resolve(ROOT, "scripts", "audio-test-output");
mkdirSync(OUT_DIR, { recursive: true });

head("VoiceGuard — Test Recepción de Audio");

// ─────────────────────────────────────────────────────────────────────────────
sub("1. Cargar Silero VAD");
try {
  await initSilero();
  ok("Silero VAD v5 cargado");
} catch (e) {
  fail(`Silero: ${e.message}`);
  process.exit(1);
}

// ─────────────────────────────────────────────────────────────────────────────
sub("2. Gateway + unirse al canal");

const bot = new Dysnomia.Client(`Bot ${TOKEN}`, {
  gateway: { intents: ["guilds", "guildVoiceStates"] },
});

// Capturar warns del bot (incluyen drops de DAVE)
const daveDrops   = { notReady: 0, fail: 0, unseal: 0 };
const daveDebug   = [];
bot.on("warn",  m => {
  if (m.includes("DAVE session not being ready")) daveDrops.notReady++;
  else if (m.includes("Failed to decrypt"))       daveDrops.fail++;
  else if (m.includes("Failed to unseal"))        daveDrops.unseal++;
  // mostrar warns relevantes (no los de heartbeat)
  if (m.includes("DAVE") || m.includes("decrypt") || m.includes("seal")) {
    console.log(`  ${Y}[warn] ${m.slice(0, 100)}${R}`);
  }
});
bot.on("debug", m => {
  if (m.includes("DAVE") || m.includes("MLS") || m.includes("transition")) {
    daveDebug.push(m.slice(0, 100));
  }
});
bot.on("error", e => console.log(`  ${E}[error] ${e.message}${R}`));

await Promise.race([
  new Promise((res, rej) => { bot.on("ready", res); bot.on("error", rej); bot.connect(); }),
  new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 15s gateway")), 15000)),
]);
ok(`Conectado como ${bot.user.username} (${bot.user.id})`);

const connection = await Promise.race([
  bot.joinVoiceChannel(CHANNEL_ID, { selfDeaf: false, selfMute: false }),
  new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 15s joinVoice")), 15000)),
]);
ok(`joinVoiceChannel OK`);

if (!connection.ready) {
  await Promise.race([
    new Promise(res => connection.once("ready", res)),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 10s connection ready")), 10000)),
  ]);
}
ok(`VoiceConnection ready`);

// Eventos de habla
connection.on("speakingStart", uid => console.log(`  ${G}[speakingStart] ${uid}${R}`));
connection.on("speakingStop",  uid => console.log(`  ${D}[speakingStop]  ${uid}${R}`));
connection.on("warn",          m   => {
  if (m.includes("DAVE") || m.includes("decrypt")) {
    console.log(`  ${Y}[conn/warn] ${m.slice(0, 120)}${R}`);
  }
});

// Usuarios en el canal
const guild = bot.guilds.find(g => g.channels.has(CHANNEL_ID));
const usersInCh = guild
  ? [...(guild.voiceStates?.values() ?? [])].filter(s => s.channelID === CHANNEL_ID && s.id !== bot.user.id)
  : [];

if (usersInCh.length > 0) {
  ok(`Usuarios en el canal: ${usersInCh.length}  (${usersInCh.map(s => s.id).join(", ")})`);
} else {
  fail("Canal vacío — entra al canal y vuelve a ejecutar el test");
  try { bot.leaveVoiceChannel(CHANNEL_ID); } catch {}
  await new Promise(r => setTimeout(r, 1500));
  bot.disconnect();
  process.exit(1);
}

// ─────────────────────────────────────────────────────────────────────────────
sub("3. Esperar handshake DAVE (máx 30s)");

info(`daveProtocolVersion = ${connection.daveProtocolVersion}`);
info(`daveSession         = ${connection.daveSession ? "inicializada" : "null"}`);
info(`daveSession.ready   = ${connection.daveSession?.ready ?? "n/a"}`);
info(`ssrcUserMap         = ${JSON.stringify(connection.ssrcUserMap)}`);

let daveReady = connection.daveSession?.ready ?? false;

if (!daveReady) {
  info("Esperando que DAVE complete el handshake MLS...");

  const DAVE_TIMEOUT = 30000;
  const t0 = Date.now();

  await new Promise(res => {
    const ticker = setInterval(() => {
      daveReady = connection.daveSession?.ready ?? false;
      const elapsed = Date.now() - t0;
      process.stdout.write(
        `\r  ${D}[${Math.round(elapsed/1000)}s] DAVE ready=${daveReady}  drops(notReady)=${daveDrops.notReady}  debug_events=${daveDebug.length}   ${R}`
      );
      if (daveReady || elapsed >= DAVE_TIMEOUT) {
        clearInterval(ticker);
        console.log("");
        res();
      }
    }, 500);
  });
}

if (daveReady) {
  ok("DAVE session ready — E2EE establecido");
} else {
  warn("DAVE session no completó el handshake en 30s");
  info(`daveProtocolVersion = ${connection.daveProtocolVersion}`);
  info(`Drops por DAVE no listo = ${daveDrops.notReady}`);
  info("Eventos DAVE/MLS capturados:");
  for (const d of daveDebug.slice(-10)) info(`  ${d}`);

  if (connection.daveProtocolVersion === 0) {
    info("daveProtocolVersion=0 → sin DAVE, solo transport encryption — los paquetes sí fluyen");
    daveReady = true; // no se necesita para recibir
  } else {
    warn("Los paquetes seguirán siendo descartados por Dysnomia hasta que DAVE esté listo");
    warn("El test continuará igualmente para medir drops vs paquetes recibidos");
  }
}

// ─────────────────────────────────────────────────────────────────────────────
sub("4. Recepción de audio — 20 segundos  (habla ahora)");
console.log(`\n  ${Y}${B}HABLA en el canal de voz${R}\n`);

const stats = {
  opus:   { total: 0, badData: 0, badUser: 0 },
  decode: { ok: 0, fail: 0 },
  resamp: { ok: 0 },
  vad:    { frames: 0, speechStart: 0, speechEnd: 0 },
};
// Map<userID, { state, aligner, speaking }>
const vadStates  = new Map();
const speakUsers = new Set();

// Map<userID, { pcm48: Buffer[], pcm16: Buffer[] }> — grabación por usuario
const recordings = new Map();

const opusStream = connection.receive("opus");

opusStream.on("data", async (opusData, userID) => {
  stats.opus.total++;

  // — Verificar el fix —
  if (!opusData || !userID) {
    if (!opusData) stats.opus.badData++;
    if (!userID)   stats.opus.badUser++;
    if (stats.opus.total <= 3)
      fail(`Paquete malformado — opusData=${opusData?.length ?? "undefined"} userID=${userID ?? "undefined"}`);
    return;
  }

  // Indicador en tiempo real: un punto por paquete (no esperar el tick de 5s)
  if (stats.opus.total === 1) {
    ok(`Primer paquete  opusData=${opusData.length}B  userID="${userID}"`);
    process.stdout.write(`  ${G}paquetes: ${R}`);
  }
  process.stdout.write(`${G}.${R}`);

  // — Decode — decoder dedicado por userID para no corromper estado LSTM
  let pcm48;
  try {
    pcm48 = decodeOpus(opusData, userID);
    stats.decode.ok++;
    if (stats.decode.ok === 1) {
      console.log("");
      info(`  decode → ${pcm48.length}B PCM 48kHz stereo`);
    }
  } catch (e) {
    stats.decode.fail++;
    return;
  }

  // — Resample —
  const pcm16  = resample48to16mono(pcm48);
  stats.resamp.ok++;
  if (stats.resamp.ok === 1) info(`  resample → ${pcm16.length}B PCM 16kHz mono`);

  // — Grabar ambas versiones del audio por usuario —
  if (!recordings.has(userID)) recordings.set(userID, { pcm48: [], pcm16: [] });
  const rec = recordings.get(userID);
  rec.pcm48.push(pcm48);
  rec.pcm16.push(pcm16);

  // — VAD Silero (igual que producción: FrameAligner 512 muestras) —
  const f32 = pcm16ToFloat32(pcm16);
  if (!vadStates.has(userID)) {
    vadStates.set(userID, {
      state:    createInitialState(),
      aligner:  new FrameAligner(512),
      speaking: false,
    });
  }
  const vs = vadStates.get(userID);

  // FrameAligner acumula 320-sample packets hasta tener 512 (igual que VADManager)
  const frames512 = vs.aligner.feed(f32);

  for (const frame of frames512) {
    try {
      const { probability, newState } = await processSileroFrame(frame, vs.state);
      vs.state = newState;
      stats.vad.frames++;

      if (probability >= 0.5 && !vs.speaking) {
        vs.speaking = true;
        stats.vad.speechStart++;
        console.log(`\n  ${G}${B}[VAD] speechStart #${stats.vad.speechStart}  userID=${userID}  p=${probability.toFixed(3)}${R}`);
        speakUsers.add(userID);
      } else if (probability < 0.5 && vs.speaking) {
        vs.speaking = false;
        stats.vad.speechEnd++;
        console.log(`  ${C}[VAD] speechEnd   #${stats.vad.speechEnd}  userID=${userID}  p=${probability.toFixed(3)}${R}`);
      }
    } catch { /* ignorar errores individuales de frame */ }
  }
});

opusStream.on("error", e => fail(`OpusStream error: ${e.message}`));

let elapsed = 0;
const tick = setInterval(() => {
  elapsed += 5;
  process.stdout.write(
    `\r  ${D}[${elapsed}s/20s]  opus=${stats.opus.total}  dave_drops=${daveDrops.notReady}  decode=${stats.decode.ok}  vad=${stats.vad.frames}  speech=${stats.vad.speechStart}  ${" ".repeat(8)}${R}`
  );
}, 5000);

await new Promise(res => setTimeout(res, 20000));
clearInterval(tick);
console.log("");

// ─────────────────────────────────────────────────────────────────────────────
sub("5. Guardar audio grabado");

const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const savedFiles = [];

for (const [uid, rec] of recordings) {
  const shortId = uid.slice(-6);

  if (rec.pcm48.length > 0) {
    const raw48  = Buffer.concat(rec.pcm48);
    const wav48s = buildStereoWav(raw48, 48000);
    const path48 = resolve(OUT_DIR, `${ts}_${shortId}_48k_stereo.wav`);
    writeFileSync(path48, wav48s);
    savedFiles.push({ path: path48, label: `48kHz stereo`, uid, frames: rec.pcm48.length, sizeBytes: wav48s.length });
  }

  if (rec.pcm16.length > 0) {
    const raw16  = Buffer.concat(rec.pcm16);
    const wav16  = pcmToWav(raw16, 16000);
    const path16 = resolve(OUT_DIR, `${ts}_${shortId}_16k_mono.wav`);
    writeFileSync(path16, wav16);
    savedFiles.push({ path: path16, label: `16kHz mono (entrada VAD)`, uid, frames: rec.pcm16.length, sizeBytes: wav16.length });
  }
}

if (savedFiles.length > 0) {
  ok(`${savedFiles.length} archivo(s) guardados en scripts/audio-test-output/`);
  for (const f of savedFiles) {
    const durationMs = f.frames * 20;
    const sizeKb = (f.sizeBytes / 1024).toFixed(1);
    const dur = durationMs >= 1000
      ? `${(durationMs / 1000).toFixed(2)}s`
      : `${durationMs}ms`;
    info(`  [${f.label}]  ${dur}  (${f.frames} frames, ${sizeKb} KB)  userID=...${f.uid.slice(-6)}`);
    info(`    → ${f.path}`);
  }
  if (savedFiles.some(f => f.frames < 25)) {
    warn("Algunos archivos tienen menos de 0.5s — habla continuamente durante los 20s del test");
  }
} else {
  warn("No se grabó audio — nadie habló durante el test");
}

// Helper: WAV header para PCM s16le estéreo
function buildStereoWav(pcmBuffer, sampleRate) {
  const numChannels  = 2;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * bitsPerSample / 8;
  const blockAlign = numChannels * bitsPerSample / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.allocUnsafe(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

// ─────────────────────────────────────────────────────────────────────────────
sub("6. Resultados");

const fixOk    = stats.opus.badData === 0 && stats.opus.badUser === 0;   // fix de argumentos
const streamOk = stats.opus.total > 0;                                    // flujo de paquetes
const decodeOk = stats.decode.ok > 0;                                     // opus → PCM
const vadOk    = stats.vad.frames > 0;                                    // FrameAligner → Silero
const speechOk = stats.vad.speechStart > 0;                               // voz detectada

const P = (v, l) => v ? ok(l) : fail(l);
const S = (v, l) => v ? ok(l) : warn(`${l}  ← necesita voz continua`);

P(fixOk,    `Fix de argumentos (opusData/userID):  ${fixOk ? "CORRECTO" : "ROTO"}`);
P(streamOk, `Paquetes Opus recibidos:              ${stats.opus.total}${streamOk ? "" : "  ← nadie habló / DAVE dropping"}`);
(decodeOk || !streamOk)
  ? (decodeOk ? ok : warn)(`Decode Opus→PCM:                      ${stats.decode.ok} OK  ${stats.decode.fail ? "("+stats.decode.fail+" errores)" : ""}`)
  : fail(`Decode Opus→PCM:                      0 OK  ${stats.decode.fail} errores`);
S(vadOk,    `Frames VAD (512 samples):             ${stats.vad.frames}`);
S(speechOk, `speechStart detectados:               ${stats.vad.speechStart}`);

if (daveDrops.notReady > 0 || daveDrops.fail > 0) {
  warn(`Paquetes descartados por DAVE:  notReady=${daveDrops.notReady}  decrypt_fail=${daveDrops.fail}`);
}
if (speakUsers.size > 0) {
  info(`Usuarios que hablaron: ${[...speakUsers].join(", ")}`);
}

console.log("");

// — Veredicto —
if (!fixOk) {
  console.log(`  ${E}${B}FIX ROTO — opusData o userID siguen siendo undefined${R}`);
} else if (!streamOk && daveDrops.notReady > 0) {
  console.log(`  ${E}${B}DAVE NO LISTO — Dysnomia descarta todos los paquetes${R}`);
  info("El handshake MLS no completó. Revisar: @snazzah/davey, red, permisos.");
} else if (!streamOk) {
  console.log(`  ${Y}${B}PIPELINE LISTO — sin voz durante el test${R}`);
  info("Fix correcto. Ejecutar de nuevo con alguien hablando continuamente.");
} else if (!vadOk) {
  console.log(`  ${Y}${B}PIPELINE LISTO — voz insuficiente para VAD${R}`);
  info(`Se necesitan ≥2 paquetes seguidos por usuario (512 muestras = 32ms).`);
  info("Ejecutar de nuevo hablando sin pausas durante los 20 segundos.");
} else {
  console.log(`  ${G}${B}PIPELINE COMPLETAMENTE OPERATIVO${R}`);
}

console.log("");
info("Desconectando...");
try { bot.leaveVoiceChannel(CHANNEL_ID); } catch {}
await new Promise(r => setTimeout(r, 1500));
bot.disconnect();
// Exit 0 si el fix es correcto y no hay drops de DAVE con paquetes presentes
process.exit(fixOk && daveDrops.notReady === 0 ? 0 : 1);
