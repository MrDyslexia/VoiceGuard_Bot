#!/usr/bin/env node

/**
 * VoiceGuard — Diagnóstico Profundo de Recepción de Audio
 * 
 * Este script investiga POR QUÉ connection.receive("opus") no emite datos.
 * Prueba múltiples patrones de suscripción, eventos, y opciones de conexión.
 * 
 * Ejecutar:  node scripts/diagnose-receive.js
 * Requiere: .env con DISCORD_BOT_TOKEN
 *           Alguien hablando en un canal de voz del servidor
 */

import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// ─── Colores ───
const R = "\x1b[0m", G = "\x1b[32m", E = "\x1b[31m", Y = "\x1b[33m", C = "\x1b[36m", B = "\x1b[1m", D = "\x1b[2m";
const ok = m => console.log(`  ${G}✅ ${m}${R}`);
const fail = m => console.log(`  ${E}❌ ${m}${R}`);
const warn = m => console.log(`  ${Y}⚠️  ${m}${R}`);
const info = m => console.log(`  ${C}ℹ  ${m}${R}`);
const head = m => console.log(`\n${B}${"═".repeat(60)}${R}\n${B}  ${m}${R}\n${B}${"═".repeat(60)}${R}`);
const sub = m => console.log(`\n${B}  ${m}${R}\n${"─".repeat(55)}`);

// ─── Token ───
let TOKEN = process.env.DISCORD_BOT_TOKEN;
if (!TOKEN) {
  const envPath = resolve(ROOT, ".env");
  if (existsSync(envPath)) {
    const match = readFileSync(envPath, "utf-8").match(/DISCORD_BOT_TOKEN\s*=\s*["']?([^"'\r\n]+)/);
    if (match) TOKEN = match[1];
  }
}
if (!TOKEN) { fail("DISCORD_BOT_TOKEN no encontrado"); process.exit(1); }

// ─── Import Dysnomia ───
const Dys = await import("@projectdysnomia/dysnomia");
const Client = Dys.Client || Dys.default?.Client || Dys.default;

head("VoiceGuard — Diagnóstico Profundo de Recepción");

// ─── 1. Inspeccionar qué exporta Dysnomia ───
sub("1. Inspección del módulo Dysnomia");

const dysExports = Object.keys(Dys).filter(k => k !== "default");
info(`Exports de Dysnomia: [${dysExports.slice(0, 15).join(", ")}${dysExports.length > 15 ? "..." : ""}]`);

// Verificar si @snazzah/davey está instalado
try {
  await import("@snazzah/davey");
  ok("@snazzah/davey encontrado (DAVE E2EE disponible)");
} catch {
  fail("@snazzah/davey NO instalado — DAVE no funcionará");
  warn("Instalar con: npm install @snazzah/davey");
  warn("Sin esto, el bot NO puede descifrar audio en canales con DAVE activo (todos desde marzo 2026)");
}

// Verificar libsodium/sodium-native
let hasSodium = false;
for (const pkg of ["sodium-native", "sodium", "libsodium-wrappers", "tweetnacl"]) {
  try {
    await import(pkg);
    ok(`${pkg} encontrado (cifrado de voz)`);
    hasSodium = true;
    break;
  } catch { /* next */ }
}
if (!hasSodium) {
  warn("Ninguna librería de cifrado encontrada (sodium-native, libsodium-wrappers, tweetnacl)");
  warn("Dysnomia puede necesitar una de estas para el cifrado de paquetes de voz");
}

// ─── 2. Conectar al Gateway ───
sub("2. Conexión al Gateway");

const bot = new Client(`Bot ${TOKEN}`, {
  gateway: {
    intents: [
      "guilds",
      "guildVoiceStates",
      "guildMessages",
    ],
  },
});

// Capturar TODOS los eventos para diagnóstico
const eventLog = [];
for (const evt of ["warn", "error", "debug"]) {
  bot.on(evt, (...args) => {
    const msg = args.map(a => typeof a === "string" ? a : JSON.stringify(a)?.slice(0, 200)).join(" ");
    eventLog.push({ time: Date.now(), evt, msg });
    if (evt === "error") console.log(`  ${E}  [bot.${evt}] ${msg}${R}`);
    if (evt === "debug" && msg.toLowerCase().includes("voice")) {
      console.log(`  ${D}  [debug/voice] ${msg.slice(0, 120)}${R}`);
    }
  });
}

try {
  await Promise.race([
    new Promise((res, rej) => { bot.on("ready", res); bot.on("error", rej); bot.connect(); }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 15s")), 15000)),
  ]);
  ok(`Conectado como ${bot.user.username} (${bot.user.id})`);
} catch (e) {
  fail(`Gateway: ${e.message}`);
  process.exit(1);
}

// ─── 3. Buscar canal de voz ───
sub("3. Buscar canal de voz con usuarios");

let targetChannel = null;
let targetGuild = null;
const voiceChannels = [];

for (const guild of bot.guilds.values()) {
  for (const ch of guild.channels.values()) {
    if (ch.type === 2) { // GUILD_VOICE
      const vs = guild.voiceStates?.filter(s => s.channelID === ch.id && s.id !== bot.user.id) || [];
      voiceChannels.push({ guild: guild.name, channel: ch.name, id: ch.id, users: vs.length });
      if (vs.length > 0 && !targetChannel) {
        targetChannel = ch;
        targetGuild = guild;
      }
    }
  }
}

info(`Canales de voz encontrados: ${voiceChannels.length}`);
for (const vc of voiceChannels) {
  const marker = vc.users > 0 ? `${G}◀ ${vc.users} usuario(s)${R}` : `${D}vacío${R}`;
  console.log(`    ${vc.guild} → #${vc.channel} (${vc.id}) ${marker}`);
}

if (!targetChannel) {
  // Fallback al primer canal
  const first = voiceChannels[0];
  if (first) {
    targetChannel = bot.guilds.values().next().value?.channels?.values()?.next()?.value;
    for (const g of bot.guilds.values()) {
      for (const c of g.channels.values()) {
        if (c.id === first.id) { targetChannel = c; targetGuild = g; break; }
      }
      if (targetChannel) break;
    }
  }
}

if (!targetChannel) {
  fail("No se encontraron canales de voz");
  bot.disconnect(); process.exit(1);
}

warn(`IMPORTANTE: Necesitas estar en #${targetChannel.name} y hablar durante la prueba`);

// ─── 4. Probar unirse al canal de voz ───
sub("4. Unirse al canal de voz — probando opciones");

let connection;

// Probar con joinVoiceChannel (la API moderna de Dysnomia)
info("Intentando bot.joinVoiceChannel(channelId, { selfDeaf: false })...");
try {
  connection = await Promise.race([
    bot.joinVoiceChannel(targetChannel.id, { selfDeaf: false }),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 15s")), 15000)),
  ]);
  ok(`joinVoiceChannel OK — tipo: ${connection?.constructor?.name}`);
} catch (e) {
  fail(`joinVoiceChannel falló: ${e.message}`);
  
  // Fallback: probar VoiceChannel.join (patrón Eris legacy)
  info("Intentando channel.join({ opusOnly: true })...");
  try {
    connection = await targetChannel.join({ opusOnly: true, selfDeaf: false });
    ok(`channel.join OK — tipo: ${connection?.constructor?.name}`);
  } catch (e2) {
    fail(`channel.join también falló: ${e2.message}`);
    bot.disconnect(); process.exit(1);
  }
}

// ─── 5. Inspeccionar el objeto connection ───
sub("5. Inspección del objeto VoiceConnection");

const connProps = Object.getOwnPropertyNames(Object.getPrototypeOf(connection));
const connKeys = Object.keys(connection);
info(`Tipo: ${connection?.constructor?.name}`);
info(`Propiedades propias: [${connKeys.slice(0, 20).join(", ")}]`);
info(`Métodos del prototipo: [${connProps.filter(p => typeof connection[p] === "function").slice(0, 20).join(", ")}]`);
info(`connection.ready = ${connection.ready}`);
info(`connection.channelID = ${connection.channelID}`);

// Verificar si .receive existe
if (typeof connection.receive === "function") {
  ok("connection.receive() existe como función");
} else {
  fail("connection.receive() NO existe");
  warn("Esto significa que Dysnomia no fue instalado con soporte de voz completo");
  warn("Reinstalar SIN --omit=optional: npm install github:projectdysnomia/dysnomia#dev");
  bot.leaveVoiceChannel(targetChannel.id);
  bot.disconnect();
  process.exit(1);
}

// ─── 6. Esperar evento ready si no está listo ───
sub("6. Esperar que la conexión esté lista");

if (!connection.ready) {
  info("Conexión no lista aún, esperando evento 'ready'...");
  
  // Escuchar TODOS los eventos de la conexión
  const connEvents = ["ready", "connect", "disconnect", "error", "warn", "debug", "speaking", "userDisconnect"];
  for (const evt of connEvents) {
    connection.on(evt, (...args) => {
      console.log(`  ${C}  [connection.${evt}]${R} ${args.map(a => typeof a === "object" ? JSON.stringify(a)?.slice(0, 100) : a).join(" ")}`);
    });
  }

  try {
    await Promise.race([
      new Promise(res => connection.once("ready", res)),
      new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout 10s esperando ready")), 10000)),
    ]);
    ok("Conexión lista (ready event recibido)");
  } catch (e) {
    warn(`${e.message} — connection.ready = ${connection.ready}`);
    if (connection.ready) {
      warn("connection.ready es true pero el evento no se emitió (puede haber sido antes de suscribirnos)");
    } else {
      fail("La conexión nunca llegó a estado ready");
      warn("Posibles causas:");
      warn("  - Permisos insuficientes (Connect, Speak, Use Voice Activity)");
      warn("  - Problema con la negociación DAVE/E2EE");
      warn("  - Firewall bloqueando UDP al servidor de voz de Discord");
    }
  }
} else {
  ok("Conexión ya estaba lista");
}

// ─── 7. Probar TODOS los métodos de recepción ───
sub("7. Probar métodos de recepción de audio");
info("HABLA AHORA en el canal de voz. Probando 3 métodos en paralelo (20s)...\n");

let method1Count = 0, method2Count = 0, method3Count = 0;

// Método 1: connection.receive("opus") — patrón de la planificación
let opusStream;
try {
  opusStream = connection.receive("opus");
  info(`Método 1: connection.receive("opus") → tipo: ${opusStream?.constructor?.name}`);
  
  // Listar eventos disponibles en el stream
  if (opusStream?.eventNames) {
    info(`  Eventos disponibles: [${opusStream.eventNames().join(", ")}]`);
  }
  
  opusStream.on("data", (packet) => {
    method1Count++;
    if (method1Count === 1) {
      ok(`Método 1 FUNCIONA — primer paquete recibido`);
      info(`  packet keys: [${Object.keys(packet).join(", ")}]`);
      info(`  packet.data: ${packet.data?.constructor?.name} (${packet.data?.length} bytes)`);
      info(`  packet.userID: ${typeof packet.userID} = "${packet.userID}"`);
    }
  });
  
  opusStream.on("error", (err) => {
    fail(`Método 1 error: ${err.message}`);
  });
} catch (e) {
  fail(`Método 1 excepción: ${e.message}`);
}

// Método 2: connection.on("receive") — evento directo en la conexión (patrón alternativo)
try {
  connection.on("receive", (data) => {
    method2Count++;
    if (method2Count === 1) {
      ok(`Método 2 FUNCIONA — connection.on("receive")`);
      info(`  data: ${typeof data} ${JSON.stringify(data)?.slice(0, 100)}`);
    }
  });
} catch (e) {
  // Silenciar, puede no existir
}

// Método 3: Escuchar evento "speaking" en la conexión
try {
  connection.on("speaking", (userID, speaking) => {
    method3Count++;
    if (method3Count <= 3) {
      info(`  [speaking] userID=${userID} speaking=${speaking}`);
    }
  });
  
  connection.on("userSpeaking", (userID, speaking) => {
    if (method3Count === 0) {
      info(`  [userSpeaking] userID=${userID} speaking=${speaking}`);
    }
  });
} catch (e) {
  // Silenciar
}

// Esperar 20 segundos para recibir datos
await new Promise(res => setTimeout(res, 20000));

console.log("");
sub("8. Resultados de recepción");

console.log(`  Método 1 — connection.receive("opus").on("data"):  ${method1Count > 0 ? G + "✅ " + method1Count + " paquetes" : E + "❌ 0 paquetes"}${R}`);
console.log(`  Método 2 — connection.on("receive"):                ${method2Count > 0 ? G + "✅ " + method2Count + " eventos" : Y + "⚠️  0 eventos (puede no existir)"}${R}`);
console.log(`  Método 3 — connection.on("speaking"):               ${method3Count > 0 ? G + "✅ " + method3Count + " eventos" : E + "❌ 0 eventos"}${R}`);

if (method1Count === 0 && method3Count === 0) {
  console.log("");
  fail("NINGÚN método recibió datos de audio");
  console.log("");
  warn("Diagnóstico probable:");
  console.log("");
  
  // Verificar si davey está instalado
  let hasDavey = false;
  try { await import("@snazzah/davey"); hasDavey = true; } catch {}
  
  if (!hasDavey) {
    console.log(`  ${E}${B}▶ CAUSA MÁS PROBABLE: @snazzah/davey no está instalado${R}`);
    console.log(`  ${E}  Discord exige DAVE E2EE desde marzo 2026. Sin davey,${R}`);
    console.log(`  ${E}  Dysnomia no puede descifrar los paquetes de audio entrantes.${R}`);
    console.log("");
    console.log(`  ${G}  SOLUCIÓN: npm install @snazzah/davey${R}`);
    console.log(`  ${G}  y volver a ejecutar este script.${R}`);
  } else {
    console.log(`  ${Y}  @snazzah/davey SÍ está instalado. Otras causas posibles:${R}`);
    console.log(`  ${Y}  1. Nadie habló durante los 20 segundos de prueba${R}`);
    console.log(`  ${Y}  2. El bot se unió a un canal diferente al que tú estás${R}`);
    console.log(`  ${Y}  3. Firewall/NAT bloqueando tráfico UDP al servidor de voz${R}`);
    console.log(`  ${Y}  4. La versión de Dysnomia instalada no tiene soporte de receive completo${R}`);
    console.log("");
    console.log(`  ${C}  Verificar:${R}`);
    console.log(`  ${C}  - ¿Estás en el canal #${targetChannel.name}?${R}`);
    console.log(`  ${C}  - ¿El bot aparece en el canal (sin icono de sordo)?${R}`);
    console.log(`  ${C}  - Ejecuta: npm ls @projectdysnomia/dysnomia (¿viene de rama dev?)${R}`);
    console.log(`  ${C}  - Ejecuta: npm ls @snazzah/davey${R}`);
  }
}

// ─── 9. Dump de eventos capturados ───
sub("9. Log de eventos de debug relevantes");

const voiceEvents = eventLog.filter(e => 
  e.msg.toLowerCase().includes("voice") || 
  e.msg.toLowerCase().includes("dave") || 
  e.msg.toLowerCase().includes("udp") ||
  e.msg.toLowerCase().includes("encrypt") ||
  e.msg.toLowerCase().includes("decrypt") ||
  e.evt === "error"
);

if (voiceEvents.length > 0) {
  for (const e of voiceEvents.slice(-20)) {
    const color = e.evt === "error" ? E : e.evt === "warn" ? Y : D;
    console.log(`  ${color}[${e.evt}] ${e.msg.slice(0, 120)}${R}`);
  }
} else {
  info("No se capturaron eventos de debug relacionados con voz/DAVE/UDP");
  info("Esto puede indicar que Dysnomia no está emitiendo debug events en esta versión");
}

// ─── Limpieza ───
console.log("");
info("Desconectando...");
try { bot.leaveVoiceChannel(targetChannel.id); } catch {}
setTimeout(() => { bot.disconnect(); process.exit(0); }, 2000);