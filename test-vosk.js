#!/usr/bin/env node
/**
 * Test Script para Vosk STT Provider
 * 
 * Prueba la integración de Vosk sin necesidad de Discord bot
 * Simula: VAD → PCM buffer → Vosk.js → vosk_server.py → transcripción
 * 
 * Uso:
 *   node test-vosk.js                    # Test básico con audio de prueba sintético
 *   node test-vosk.js --file audio.wav   # Test con archivo WAV real
 *   node test-vosk.js --verbose          # Con logging detallado
 */

import fs from "fs";
import { VoskSTT } from "./stt/vosk.js";
import path from "path";

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const fileArg = args.find(arg => arg === "--file" || args[args.indexOf(arg) - 1] === "--file");
const filePath = fileArg ? args[args.indexOf(fileArg) + 1] : null;

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function log(label, msg) {
  console.log(`[${label}] ${msg}`);
}

function logVerbose(msg) {
  if (verbose) console.log(`  → ${msg}`);
}

// Generar PCM sintético (silence de 16kHz 16bit mono)
function generateSilentPCM(durationMs = 1000) {
  const sampleRate = 16000;
  const samples = (sampleRate * durationMs) / 1000;
  const buffer = Buffer.alloc(samples * 2); // 16bit = 2 bytes
  buffer.fill(0);
  return buffer;
}

// Leer WAV y extraer PCM raw
function readWavFile(filePath) {
  const data = fs.readFileSync(filePath);
  
  // Muy simple: buscar "data" chunk (asume formato WAV estándar)
  const dataPos = data.indexOf("data");
  if (dataPos === -1) {
    throw new Error("Archivo WAV inválido: no encontré chunk 'data'");
  }
  
  const dataSize = data.readUInt32LE(dataPos + 4);
  const pcmStart = dataPos + 8;
  
  return data.slice(pcmStart, pcmStart + dataSize);
}

// ─────────────────────────────────────────────────────────────────────────────
// TEST SCENARIOS
// ─────────────────────────────────────────────────────────────────────────────

async function testVoskStartup() {
  log("TEST", "Iniciando Vosk STT Provider...");
  
  const config = {
    model_path: "./models/vosk-model-es-0.42",
    language: "es",
    enable_rescoring: false,
  };
  
  const vosk = new VoskSTT(config);
  
  // Esperar a que esté listo
  let attempts = 0;
  while (!vosk.isReady && attempts < 60) {
    await new Promise(r => setTimeout(r, 500));
    attempts++;
    if (verbose) process.stdout.write(".");
  }
  
  if (!vosk.isReady) {
    throw new Error("Vosk no se inicializó en 30 segundos");
  }
  
  log("✓", "Vosk iniciado correctamente");
  const info = vosk.getInfo();
  logVerbose(`Modelo: ${info.modelPath}`);
  logVerbose(`Idioma: ${info.language}`);
  logVerbose(`Rescoring: ${info.enableRescoring ? "Sí" : "No"}`);
  
  return vosk;
}

async function testTranscribeEmpty(vosk) {
  log("TEST", "Transcribiendo silence (1s)...");
  
  const pcm = generateSilentPCM(1000);
  const t0 = Date.now();
  
  try {
    const result = await vosk.transcribe(pcm, "test-user-1");
    const elapsed = Date.now() - t0;
    
    log("✓", `Resultado: "${result}" (${elapsed}ms)`);
    logVerbose(`Esperado: texto vacío (silence)`);
    
    if (result === "") {
      log("✓", "Correcto: silence → texto vacío");
      return true;
    } else {
      log("⚠", `Vosk devolvió: "${result}" (esperado vacío)`);
      return false;
    }
  } catch (err) {
    log("✗", `Error: ${err.message}`);
    return false;
  }
}

async function testTranscribeFile(vosk, filePath) {
  log("TEST", `Transcribiendo archivo: ${filePath}`);
  
  if (!fs.existsSync(filePath)) {
    throw new Error(`Archivo no existe: ${filePath}`);
  }
  
  const pcm = readWavFile(filePath);
  logVerbose(`PCM bytes: ${pcm.length}`);
  
  const t0 = Date.now();
  
  try {
    const result = await vosk.transcribe(pcm, "test-user-file");
    const elapsed = Date.now() - t0;
    
    log("✓", `Resultado: "${result}"`);
    log("✓", `Latencia: ${elapsed}ms`);
    
    return true;
  } catch (err) {
    log("✗", `Error: ${err.message}`);
    return false;
  }
}

async function testMultipleUsers(vosk) {
  log("TEST", "Transcribiendo desde múltiples usuarios (concurrente)...");
  
  const users = ["user-1", "user-2", "user-3"];
  const pcm = generateSilentPCM(500);
  
  const promises = users.map(userId => {
    logVerbose(`Enviando de ${userId}...`);
    return vosk
      .transcribe(pcm, userId)
      .then(result => {
        logVerbose(`${userId} → "${result}"`);
        return { userId, success: true };
      })
      .catch(err => {
        logVerbose(`${userId} → Error: ${err.message}`);
        return { userId, success: false };
      });
  });
  
  const results = await Promise.all(promises);
  const allSuccess = results.every(r => r.success);
  
  if (allSuccess) {
    log("✓", `Todos los usuarios transcribieron correctamente`);
  } else {
    log("✗", `Algunos usuarios fallaron`);
  }
  
  return allSuccess;
}

async function testServerRecovery(vosk) {
  log("TEST", "Verificar recuperación del servidor tras crash...");
  
  // Matar el proceso Python
  if (vosk.process) {
    logVerbose("Matando proceso Python...");
    vosk.process.kill();
    
    // Esperar a que se reinicie (timeout de inicialización es 30s)
    await new Promise(r => setTimeout(r, 15000)); // Esperar 15 segundos
    
    if (vosk.isReady) {
      log("✓", "Servidor se recuperó automáticamente");
      return true;
    } else {
      log("⚠", "Servidor aún se está reiniciando (esperaba <15s)");
      // Esperar un poco más
      await new Promise(r => setTimeout(r, 10000));
      if (vosk.isReady) {
        log("✓", "Servidor se recuperó (tardó ~25s)");
        return true;
      }
      return false;
    }
  }
  
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\n╔═══════════════════════════════════════════════════════════╗");
  console.log("║         VOSK STT PROVIDER - TEST SUITE                    ║");
  console.log("╚═══════════════════════════════════════════════════════════╝\n");
  
  const results = {};
  
  try {
    // Test 1: Startup
    const vosk = await testVoskStartup();
    results.startup = true;
    console.log();
    
    // Test 2: Transcribe empty audio
    results.transcribeEmpty = await testTranscribeEmpty(vosk);
    console.log();
    
    // Test 3: Transcribe file (si se proporciona)
    if (filePath) {
      results.transcribeFile = await testTranscribeFile(vosk, filePath);
      console.log();
    }
    
    // Test 4: Multiple users
    results.multipleUsers = await testMultipleUsers(vosk);
    console.log();
    
    // Test 5: Server recovery
    results.serverRecovery = await testServerRecovery(vosk);
    console.log();
    
    // Cleanup
    vosk.destroy();
    
  } catch (err) {
    log("✗", `Error fatal: ${err.message}`);
    process.exit(1);
  }
  
  // ──────────────────────────────────────────────────────────────────────────
  // RESUMEN
  // ──────────────────────────────────────────────────────────────────────────
  
  console.log("╔═══════════════════════════════════════════════════════════╗");
  console.log("║                      RESULTADOS                           ║");
  console.log("╚═══════════════════════════════════════════════════════════╝\n");
  
  const testNames = {
    startup: "Startup del servidor Vosk",
    transcribeEmpty: "Transcribir silence",
    transcribeFile: "Transcribir archivo WAV",
    multipleUsers: "Múltiples usuarios (concurrente)",
    serverRecovery: "Recuperación del servidor",
  };
  
  let passed = 0;
  for (const [key, name] of Object.entries(testNames)) {
    if (key in results) {
      const status = results[key] ? "✓ PASS" : "✗ FAIL";
      console.log(`${status}  ${name}`);
      if (results[key]) passed++;
    }
  }
  
  const total = Object.keys(results).length;
  console.log(`\n${passed}/${total} tests pasaron\n`);
  
  if (passed === total) {
    log("✓", "¡Todo funcionando correctamente!");
    process.exit(0);
  } else {
    log("✗", "Algunos tests fallaron");
    process.exit(1);
  }
}

main().catch(err => {
  log("✗", `Fatal error: ${err.message}`);
  process.exit(1);
});
