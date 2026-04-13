/**
 * Test STT Streaming - Acumulación cada 0.5 segundos (streaming true)
 * 
 * En lugar de esperar a que VAD detecte silencio, simplemente:
 * - Acumula audio cada 0.5 segundos
 * - Transcriba inmediatamente
 * - Latencia: ~0.5-1s (muy cercano a streaming real)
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
import { resample48to16mono } from "./voice/resample.js";
import { pcmToWav } from "./voice/buffer.js";

const config = loadConfig("./config.toml");
const GUILD_ID = process.env.GUILD_ID;
const CHANNEL_ID = process.env.CHANNEL_ID;
const TEST_DURATION_MS = 20000;
const STREAM_CHUNK_MS = 500; // Acumula cada 0.5 segundos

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

console.log("[INFO] Iniciando test STT streaming (acumulación cada 0.5s)");
console.log(`[INFO] Guild: ${GUILD_ID}, Channel: ${CHANNEL_ID}`);

// Inicializar
initDB(config.database.path);
const sttProvider = getSTTProvider(config.stt);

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
    
    const vadManager = new VADManager(config.voice);
    const dummyPipeline = {
      process: async () => {}
    };
    
    const connection = await joinChannel(GUILD_ID, CHANNEL_ID, vadManager, dummyPipeline);
    
    // Esperar 2 segundos antes de empezar
    await new Promise(r => setTimeout(r, 2000));
    
    console.log("[INFO] ═════════════════════════════════════════════");
    console.log(`[INFO] ESCUCHANDO 20 SEGUNDOS (Streaming cada ${STREAM_CHUNK_MS}ms)`);
    console.log("[INFO] ═════════════════════════════════════════════");
    
    testActive = true;
    
    const opusStream = connection.receive("opus");
    let audioChunks = new Map(); // Map<userID, opusData[]>
    
    // Contar frames para diagnóstico
    let frameCount = 0;
    const diagInterval = setInterval(() => {
      if (testActive) {
        const userCount = audioChunks.size;
        console.log(`[DEBUG] ${frameCount} frames recibidos, ${userCount} usuarios activos`);
      }
    }, 5000);
    
    // Acumular audio en tiempo real
    opusStream.on("data", (opusData, userID) => {
      if (!testActive || !opusData || !userID) return;
      
      frameCount++;
      
      if (!audioChunks.has(userID)) {
        audioChunks.set(userID, []);
        console.log(`[INFO] Usuario ${userID} detectado`);
      }
      audioChunks.get(userID).push(opusData);
    });
    
    opusStream.on("error", (err) => {
      console.log(`[WARN] OpusStream error: ${err.message}`);
    });
    
    // ========== STREAMING: Transcriba cada 0.5 segundos ==========
    const transcribeInterval = setInterval(async () => {
      if (!testActive) return;
      
      const t0 = Date.now();
      
      for (const [userID, opusChunks] of audioChunks) {
        if (opusChunks.length === 0) continue;
        
        // Decodificar chunks y resamplear
        let pcm48Combined = Buffer.alloc(0);
        for (const opusData of opusChunks) {
          try {
            const pcm48 = decodeOpus(opusData, userID);
            pcm48Combined = Buffer.concat([pcm48Combined, pcm48]);
          } catch (e) {
            console.log(`[WARN] Error decodificando: ${e.message}`);
          }
        }
        
        if (pcm48Combined.length > 0) {
          try {
            // Resamplear de 48kHz a 16kHz mono
            const pcm16 = resample48to16mono(pcm48Combined);
            
            // Mostrar info del stream
            const durationMs = (pcm16.length / 2) / 16;
            console.log(`[STREAM] Usuario ${userID}: ${pcm16.length}B (${durationMs.toFixed(0)}ms)`);
            
            const t1 = Date.now();
            const transcript = await sttProvider.transcribe(pcm16, userID);
            const elapsed = Date.now() - t1;
            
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
            const wav = pcmToWav(pcm16, 16000);
            const path = resolve(OUT_DIR, `${ts}_${shortId}_16k_mono.wav`);
            writeFileSync(path, wav);
            
          } catch (err) {
            console.log(`[ERROR] STT: ${err.message}`);
          }
        }
        
        // Limpiar chunks
        audioChunks.set(userID, []);
      }
    }, STREAM_CHUNK_MS);
    
    // Detener después de 20 segundos
    setTimeout(async () => {
      console.log("[INFO] ═════════════════════════════════════════════");
      console.log("[INFO] TIEMPO FINALIZADO");
      console.log("[INFO] ═════════════════════════════════════════════");
      
      clearInterval(transcribeInterval);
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
