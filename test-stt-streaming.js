/**
 * Test STT Streaming - Transcripción en tiempo real con VAD
 * 
 * Flujo:
 * 1. Conecta a Discord
 * 2. Recibe audio Opus de usuarios
 * 3. VADManager detecta cuándo empieza/termina la voz
 * 4. Apenas termina un utterance → transcriba inmediatamente
 * 5. Muestra resultados en tiempo real
 */

import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Dysnomia = require("@projectdysnomia/dysnomia");
import { writeFileSync, mkdirSync } from "fs";
import { resolve } from "path";

import { loadConfig } from "./config/settings.js";
import { initDB } from "./database/db.js";
import { initConnectionManager, joinChannel } from "./voice/connection.js";
import { getSTTProvider } from "./stt/factory.js";
import { VADManager } from "./voice/vad.js";
import { decodeOpus } from "./voice/opus.js";
import { pcmToWav } from "./voice/buffer.js";
import { initSilero } from "./voice/silero.js";

const config = loadConfig("./config.toml");
const GUILD_ID = process.env.GUILD_ID;
const CHANNEL_ID = process.env.CHANNEL_ID;
const TEST_DURATION_MS = 20000;

// Directory for audio output
const OUT_DIR = resolve("test-audio-output-streaming");
mkdirSync(OUT_DIR, { recursive: true });

const transcriptions = new Map();
let testActive = false;
let bot = null;

async function exit(code = 0) {
  testActive = false;
  if (bot) {
    try {
      bot.disconnect?.();
    } catch (e) {}
  }
  await new Promise(r => setTimeout(r, 500));
  process.exit(code);
}

// Timeout global
const globalTimeout = setTimeout(() => {
  console.log("[ERROR] Timeout global (60s)");
  exit(1);
}, 60000);

console.log("[INFO] Iniciando test STT streaming (VAD-based)");
console.log(`[INFO] Guild: ${GUILD_ID}, Channel: ${CHANNEL_ID}`);

// Inicializar
initDB(config.database.path);
const sttProvider = getSTTProvider(config.stt);

// ¡IMPORTANTE! Inicializar Silero VAD
console.log("[INFO] Inicializando Silero VAD...");
try {
  await initSilero();
  console.log("[INFO] Silero VAD inicializado");
} catch (err) {
  console.log(`[ERROR] No se pudo inicializar Silero: ${err.message}`);
  process.exit(1);
}

const INTENTS = 1 | 128 | 512;
bot = new Dysnomia.Client(config.discord.token, { intents: INTENTS });

initConnectionManager(bot, config);

bot.on("ready", async () => {
  console.log(`[INFO] Bot listo: ${bot.user.username}`);
  
  try {
    const guild = bot.guilds.get(GUILD_ID);
    if (!guild) throw new Error(`Guild ${GUILD_ID} no encontrado`);
    
    const channel = guild.channels.get(CHANNEL_ID);
    if (!channel) throw new Error(`Canal ${CHANNEL_ID} no encontrado`);
    
    console.log("[INFO] Conectando a canal de voz...");
    
    // Crear VADManager
    const vadManager = new VADManager(config.voice);
    const dummyPipeline = {
      process: async () => {}
    };
    
    const connection = await joinChannel(GUILD_ID, CHANNEL_ID, vadManager, dummyPipeline);
    
    // Esperar 2 segundos antes de empezar
    await new Promise(r => setTimeout(r, 2000));
    
    console.log("[INFO] ═════════════════════════════════════════════");
    console.log("[INFO] ESCUCHANDO 20 SEGUNDOS (Streaming VAD)");
    console.log("[INFO] ═════════════════════════════════════════════");
    
    testActive = true;
    
    const opusStream = connection.receive("opus");
    
    // Contar frames para diagnóstico
    let frameCount = 0;
    const diagInterval = setInterval(() => {
      if (testActive) {
        console.log(`[DEBUG] ${frameCount} frames recibidos`);
      }
    }, 5000);
    
    // Procesar audio frame a frame
    opusStream.on("data", async (opusData, userID) => {
      if (!testActive || !opusData || !userID) return;
      
      frameCount++;
      
      if (frameCount === 1) {
        console.log(`[INFO] Primer paquete recibido de usuario ${userID}`);
      }
      
      try {
        const pcm48 = decodeOpus(opusData, userID);
        await vadManager.processFrame(userID, pcm48);
      } catch (e) {
        console.log(`[WARN] Error procesando frame: ${e.message}`);
      }
    });
    
    opusStream.on("error", (err) => {
      console.log(`[WARN] OpusStream error: ${err.message}`);
    });
    
    // ========== STREAMING: Escuchar eventos VAD ==========
    vadManager.on("speechStart", (userID) => {
      console.log(`[VAD] 🎤 speechStart userID=${userID}`);
    });
    
    vadManager.on("speechEnd", async (userID, pcm16Buffer) => {
      if (!testActive) return;
      
      const durationMs = (pcm16Buffer.length / 2) / 16; // 16kHz mono = 2 bytes por sample
      console.log(`[VAD] ⏹️  speechEnd userID=${userID} duration=${durationMs.toFixed(0)}ms`);
      
      try {
        // Transcriba inmediatamente
        const t0 = Date.now();
        const transcript = await sttProvider.transcribe(pcm16Buffer, userID);
        const elapsed = Date.now() - t0;
        
        if (transcript && transcript.trim()) {
          console.log(`\n✓ [${userID}] (${elapsed}ms): "${transcript}"\n`);
          
          if (!transcriptions.has(userID)) {
            transcriptions.set(userID, []);
          }
          transcriptions.get(userID).push(transcript);
        }
        
        // Guardar audio para debug
        const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const shortId = userID.slice(-6);
        const wav = pcmToWav(pcm16Buffer, 16000);
        const path = resolve(OUT_DIR, `${ts}_${shortId}_16k_mono.wav`);
        writeFileSync(path, wav);
        
      } catch (err) {
        console.log(`[ERROR] STT: ${err.message}`);
      }
    });
    
    // Detener después de 20 segundos
    setTimeout(async () => {
      console.log("[INFO] ═════════════════════════════════════════════");
      console.log("[INFO] TIEMPO FINALIZADO");
      console.log("[INFO] ═════════════════════════════════════════════");
      
      clearInterval(diagInterval);
      testActive = false;
      
      // Resultados
      console.log("");
      console.log("RESULTADOS:");
      if (transcriptions.size === 0) {
        console.log("  ❌ Sin transcripciones");
      } else {
        for (const [userID, texts] of transcriptions) {
          console.log(`  Usuario ${userID}:`);
          texts.forEach((t, i) => {
            console.log(`    ${i+1}. "${t}"`);
          });
        }
      }
      console.log("");
      
      clearTimeout(globalTimeout);
      await exit(0);
    }, TEST_DURATION_MS);
  } catch (err) {
    console.log(`[ERROR] ${err.message}`);
    clearTimeout(globalTimeout);
    await exit(1);
  }
});

bot.on("error", (err) => {
  console.log(`[ERROR] Bot: ${err.message}`);
  clearTimeout(globalTimeout);
  exit(1);
});

console.log("[INFO] Conectando a Discord...");
await bot.connect();
