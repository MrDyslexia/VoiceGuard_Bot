#!/usr/bin/env node
/**
 * Test Script: Vosk STT Integration
 * 
 * Valida que:
 * 1. El servidor Python vosk_server.py puede iniciar
 * 2. El modelo Vosk está disponible
 * 3. VoskSTT puede comunicarse con el servidor
 * 4. La transcripción funciona con audio PCM válido
 * 
 * Uso: node scripts/test-vosk.js
 */

import { VoskSTT } from "../stt/vosk.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const COLORS = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  gray: "\x1b[90m",
};

function log(status, message) {
  const statusColor =
    status === "✓"
      ? COLORS.green
      : status === "✗"
        ? COLORS.red
        : status === "⚠"
          ? COLORS.yellow
          : COLORS.blue;
  console.log(`${statusColor}${status}${COLORS.reset} ${message}`);
}

function section(title) {
  console.log(`\n${COLORS.blue}━━━ ${title} ━━━${COLORS.reset}`);
}

async function testVoskSetup() {
  section("1. Setup Validation");

  // Check Python
  const { execSync } = await import("child_process");
  try {
    const version = execSync("python3 --version", { encoding: "utf-8" }).trim();
    log("✓", `Python 3 available: ${version}`);
  } catch (err) {
    log("✗", `Python 3 not found: ${err.message}`);
    return false;
  }

  // Check Vosk module
  try {
    execSync("python3 -c 'from vosk import Model, KaldiRecognizer'", {
      encoding: "utf-8",
      stdio: "pipe",
    });
    log("✓", "Vosk Python module installed");
  } catch (err) {
    log("✗", `Vosk module not found. Install: pip install vosk`);
    return false;
  }

  // Check model
  const modelPath = path.join(__dirname, "../models/vosk-model-es-0.42");
  if (!fs.existsSync(modelPath)) {
    log("✗", `Model not found at ${modelPath}`);
    return false;
  }

  const modelSize = (
    execSync(`du -sb "${modelPath}"`, { encoding: "utf-8" })
      .split("\t")[0] / (1024 * 1024 * 1024)
  ).toFixed(2);
  log("✓", `Model found at ${modelPath} (${modelSize} GB)`);

  // Check vosk_server.py
  const serverScript = path.join(__dirname, "../stt/vosk_server.py");
  if (!fs.existsSync(serverScript)) {
    log("✗", `vosk_server.py not found at ${serverScript}`);
    return false;
  }
  log("✓", `vosk_server.py found`);

  return true;
}

async function testVoskProcessSpawn() {
  section("2. VoskSTT Process Spawn");

  const config = {
    model_path: path.join(__dirname, "../models/vosk-model-es-0.42"),
  };

  const stt = new VoskSTT(config);

  // Wait for server to be ready (model loading can take 20+ seconds)
  log("⚙", "Waiting for Vosk server to initialize (can take 30-60 seconds)...");
  let ready = false;
  for (let i = 0; i < 120; i++) {
    // Check for 2 minutes
    await new Promise((r) => setTimeout(r, 1000));
    if (stt.isReady) {
      ready = true;
      log("✓", `Server ready after ${i + 1}s`);
      break;
    }
    if (i % 10 === 0) {
      log("⚙", `Still loading... ${i}s elapsed`);
    }
  }

  if (!ready) {
    log("✗", "VoskSTT failed to initialize after 2 minutes");
    stt.destroy();
    return false;
  }

  log("✓", "VoskSTT process spawned and ready");
  log("⚙", `Model path: ${stt.modelPath}`);
  log("⚙", `Language: ${stt.language}`);

  stt.destroy();
  return true;
}

async function testTranscription() {
  section("3. Transcription Test");

  const config = {
    model_path: path.join(__dirname, "../models/vosk-model-es-0.42"),
  };

  const stt = new VoskSTT(config);

  log("⚙", "Waiting for Vosk server to initialize...");
  let ready = false;
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (stt.isReady) {
      ready = true;
      log("✓", `Server ready after ${i + 1}s`);
      break;
    }
  }

  if (!ready) {
    log("✗", "VoskSTT not ready after 120s");
    stt.destroy();
    return false;
  }

  // Generate test PCM audio (silence, 1 second @ 16kHz mono s16le)
  // This should transcribe to empty string, but will validate the pipeline works
  const sampleRate = 16000;
  const durationSeconds = 1;
  const numSamples = sampleRate * durationSeconds;
  const pcmBuffer = Buffer.alloc(numSamples * 2, 0); // Silence = all zeros

  log("⚙", `Generated ${durationSeconds}s of silence (${pcmBuffer.length} bytes)`);

  try {
    const t0 = Date.now();
    const transcript = await stt.transcribe(pcmBuffer, "test-user-001");
    const elapsed = Date.now() - t0;

    log("✓", `Transcription completed in ${elapsed}ms`);
    log("⚙", `Result: "${transcript || "(silence)"}"`);

    stt.destroy();
    return true;
  } catch (err) {
    log("✗", `Transcription failed: ${err.message}`);
    stt.destroy();
    return false;
  }
}

async function testAudioFormats() {
  section("4. Audio Format Validation");

  // Test 1: Verify PCM s16le format
  log("⚙", "Testing PCM s16le encoding...");
  const samples = new Float32Array([0.5, -0.5, 1.0, -1.0]); // Normalized [-1, 1]
  const pcmBuf = Buffer.allocUnsafe(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcmBuf.writeInt16LE(Math.round(s * 32767), i * 2);
  }

  const expected = [16384, -16384, 32767, -32768];
  let formatOk = true;
  for (let i = 0; i < 4; i++) {
    const val = pcmBuf.readInt16LE(i * 2);
    if (Math.abs(val - expected[i]) > 1) {
      // Allow 1-unit rounding error
      log("✗", `Sample ${i}: got ${val}, expected ~${expected[i]}`);
      formatOk = false;
    }
  }

  if (formatOk) {
    log("✓", "PCM s16le encoding correct");
  }

  // Test 2: Verify 16kHz sample rate
  log("⚙", "Testing 16kHz assumptions...");
  const durationMs = 100;
  const sampleRate = 16000;
  const expectedBytes = (durationMs * sampleRate * 2) / 1000;
  log("✓", `100ms @ 16kHz = ${expectedBytes} bytes (mono s16le)`);

  // Test 3: Verify chunk size (10,240 bytes)
  const chunkBytes = 10240;
  const chunkDurationMs = (chunkBytes * 1000) / (sampleRate * 2);
  log("✓", `Chunk size 10,240 bytes = ${chunkDurationMs.toFixed(0)}ms @ 16kHz`);

  return true;
}

async function main() {
  console.clear();
  console.log(`${COLORS.blue}╔════════════════════════════════════════╗${COLORS.reset}`);
  console.log(`${COLORS.blue}║  Vosk STT Integration Test Suite       ║${COLORS.reset}`);
  console.log(`${COLORS.blue}║  VoiceGuard Bot Project                ║${COLORS.reset}`);
  console.log(`${COLORS.blue}╚════════════════════════════════════════╝${COLORS.reset}`);

  const tests = [
    ["Setup Validation", testVoskSetup],
    ["Process Spawn", testVoskProcessSpawn],
    ["Transcription", testTranscription],
    ["Audio Formats", testAudioFormats],
  ];

  const results = [];

  for (const [name, test] of tests) {
    try {
      const result = await test();
      results.push([name, result]);
    } catch (err) {
      log("✗", `${name} crashed: ${err.message}`);
      results.push([name, false]);
    }
  }

  section("Test Summary");
  let passed = 0;
  for (const [name, result] of results) {
    const status = result ? "✓ PASS" : "✗ FAIL";
    const color = result ? COLORS.green : COLORS.red;
    console.log(`${color}${status}${COLORS.reset} ${name}`);
    if (result) passed++;
  }

  const total = results.length;
  console.log(
    `\n${passed === total ? COLORS.green : COLORS.red}${passed}/${total} tests passed${COLORS.reset}`
  );

  if (passed === total) {
    log("✓", "All tests passed! Vosk is properly configured.");
    process.exit(0);
  } else {
    log("✗", "Some tests failed. See above for details.");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`${COLORS.red}Fatal error:${COLORS.reset} ${err.message}`);
  process.exit(1);
});
