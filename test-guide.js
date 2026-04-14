#!/usr/bin/env node
/**
 * Test Guide: Probar VoiceGuard Bot con Vosk STT
 * 
 * Esta guía te ayuda a probar el bot completo con las modificaciones de Vosk.
 * 
 * PREREQUISITOS:
 * 1. Discord Bot Token configurado en .env
 * 2. Bot debe estar invitado al servidor de prueba
 * 3. Bot debe tener permisos: CONNECT, SPEAK, VIEW_CHANNEL en canales de voz
 * 4. Ollama corriendo en http://localhost:11434 con modelo qwen2.5:7b-instruct
 * 5. Edge-TTS o Piper para síntesis de voz
 */

import fs from "fs";
import path from "path";

function printGuide() {
  console.log(`
╔═══════════════════════════════════════════════════════════════════════════╗
║                   VOSK STT - GUÍA DE PRUEBAS COMPLETA                     ║
╚═══════════════════════════════════════════════════════════════════════════╝

## PASO 1: Preparación del Ambiente

1.1 Verificar que el archivo .env existe y tiene configuración:
    cat .env
    
    Debe contener:
    - DISCORD_BOT_TOKEN=tu_token_aqui
    - (opcional) Variables de OpenAI, Ollama, etc.

1.2 Verificar que el modelo Vosk está descargado:
    ls -lh models/vosk-model-es-0.42/
    
    Esperado: directorio de ~2.3GB

1.3 Verificar que los servicios necesarios están corriendo:
    - Ollama: curl http://localhost:11434/api/tags
    - EdgeTTS o similar para TTS


## PASO 2: Test Rápido (sin Discord)

2.1 Ejecutar test unit del provider Vosk:
    node test-vosk.js --verbose
    
    Esto:
    - Inicia el servidor Python vosk_server.py
    - Carga el modelo (toma ~10-15s)
    - Transcribe audio silent (debe devolver vacío)
    - Prueba múltiples usuarios concurrentes
    - Verifica recuperación tras crash
    
    Tiempo esperado: 30-40 segundos
    Resultado: ✓ TODO PASS

2.2 (Opcional) Test con archivo WAV real:
    node test-vosk.js --file samples/spanish.wav --verbose


## PASO 3: Iniciar el Bot

3.1 Modo desarrollo (con auto-reload):
    npm run dev
    
    Esperado en logs:
    ├─ [INFO] VoiceGuard iniciando...
    ├─ [INFO] Silero VAD modelo cargado
    ├─ [VoskSTT] Iniciando servidor Python: ./stt/vosk_server.py ./models/vosk-model-es-0.42
    ├─ [VoskServer] Cargando modelo Vosk desde: ...
    ├─ [VoskSTT] Servidor Python listo
    └─ [INFO] Bot listo con intents: 1|128|512

3.2 Modo producción:
    npm start
    
    Nota: usa --watch para desarrollo

3.3 Si hay errores, revisar:
    - ¿Python3 está instalado? python3 --version
    - ¿Vosk está instalable? python3 -c "from vosk import Model"
    - ¿Modelo path correcto? ls ./models/vosk-model-es-0.42/
    - ¿Puerto del bot en uso? netstat -tulpn | grep 9090


## PASO 4: Conectar al Bot en Discord

4.1 Ir al servidor de prueba en Discord

4.2 Mencionar al bot en un canal:
    @VoiceGuard /join #voz
    
    (Reemplazar #voz con el canal de voz donde quieras probar)

4.3 Esperar a que se conecte. Logs esperados:
    [Voice] Conectando a guild=... channel=...
    [Voice] Ready en guild=... channel=...

4.4 Hablar en el canal de voz (si wake_word es "bot"):
    "Hola bot, ¿qué hora es?"
    
    Logs esperados (timeline aproximada):
    - [VAD] speechStart userID=... p=0.95
    - [VAD] speechEnd userID=... duration=2500ms samples=40000
    - [VoskSTT] Enviando 4 chunks de PCM...
    - [VoskServer] Final result userID=...: "hola bot qué hora es"
    - [Pipeline] transcript="hola bot qué hora es"
    - [Pipeline] Latencia STT+LLM: 850ms reply="..."
    - [Pipeline] Latencia total (utterance→audio): 1200ms
    - ✓ Bot responde en voz


## PASO 5: Medir Latencia Real

La métrica más importante es "Latencia total (utterance→audio)":

Desglose esperado (en ms):
- Audio captura + VAD: 100-200ms (según duración utterance)
- Vosk STT:            200-300ms
- LLM inference:       500-800ms  (depende modelo)
- TTS síntesis:        300-500ms  (depende engine)
- ──────────────────────────────
- TOTAL:               1200-1800ms

Si Vosk lleva >500ms, significa que rescoring está activado.
Para mejorar: set enable_rescoring = false en config.toml


## PASO 6: Casos de Prueba

6.1 Test 1: Wake Word Filter
    Hablar: "Hola amigo"
    Esperado: Bot ignora (no incluye "bot")
    
    Hablar: "Oye bot, ¿cuál es tu nombre?"
    Esperado: Bot responde

6.2 Test 2: Barge-in (interrumpir bot)
    - Bot empieza a responder
    - Hablar durante su respuesta
    - Bot debería detenerse y procesar nuevo comando
    Config: voice.barge_in = true

6.3 Test 3: Múltiples usuarios
    - Usuario A habla
    - Usuario B habla al mismo tiempo
    - Ambos deberían transcribirse correctamente
    (Vosk mantiene estado per-user)

6.4 Test 4: Reconocimiento de Español
    Probar frases:
    - "Buenos días, ¿cómo estás?"
    - "El rápido zorro marrón salta"
    - "Quiero una paella con azafrán"
    - "Ñandú corriendo por la montaña"
    
    Vosk debería reconocer correctamente con este modelo


## PASO 7: Debugging si hay problemas

Problema: "VoskSTT server no está listo"
  → El proceso Python no inició correctamente
  → Ver logs en stderr del servidor Python
  → Revisar que .../models/vosk-model-es-0.42 existe

Problema: Latencia >2 segundos
  → enable_rescoring probablemente está en true
  → Cambiar a false en config.toml
  → Reiniciar bot

Problema: Transcripciones vacías o incorrectas
  → Vosk puede tener dificultad con audio de baja calidad
  → Revisar que el audio está a 16kHz 16bit mono
  → Ver VAD logs para confirmar que detecta voz

Problema: Vosk se cuelga
  → Timeout después de 15s
  → Check: ¿Suficiente RAM? (modelo occupa ~3GB)
  → Logs de Python en stderr


## PASO 8: Monitoreo en Producción

Metricas clave a monitorear:
- [Pipeline] Latencia STT+LLM (esperado <1000ms)
- [Pipeline] Latencia total (esperado <2000ms)
- [VoskSTT-Server] logs de error
- Memoria: vosk_server.py debería usar ~3-4GB RAM

Logs recomendados a capturar:
  tail -f voiceguard.log | grep "Pipeline\\|VoskSTT\\|VAD"


## REFERENCIA RÁPIDA

Archivos nuevos/modificados:
  stt/vosk.js              (Node.js provider)
  stt/vosk_server.py       (Python server con Vosk)
  config.toml              (provider = "vosk")
  config/defaults.js       (defaults de Vosk)
  stt/factory.js           (registro de provider)

Config importante:
  [stt.vosk]
  model_path = "./models/vosk-model-es-0.42"
  enable_rescoring = false      # Cambiar a true para mejor accuracy


## SOPORTE

Si encuentras problemas:
1. Revisar logs: npm run dev (auto-reload)
2. Run unit tests: node test-vosk.js --verbose
3. Check modelo: ls -lh models/vosk-model-es-0.42/
4. Test Python directo: python3 stt/vosk_server.py ./models/vosk-model-es-0.42

`);
}

printGuide();

// Si se pasa --help, simplemente mostrar la guía
if (process.argv.includes("--help")) {
  process.exit(0);
}

// Bonus: validar que todo está listo
console.log("\n╔═══════════════════════════════════════════════════════════════════════════╗");
console.log("║                        VALIDACIÓN DEL AMBIENTE                           ║");
console.log("╚═══════════════════════════════════════════════════════════════════════════╝\n");

const checks = [];

// Check 1: .env
if (fs.existsSync(".env")) {
  const envContent = fs.readFileSync(".env", "utf8");
  if (envContent.includes("DISCORD_BOT_TOKEN")) {
    checks.push({ name: ".env contiene DISCORD_BOT_TOKEN", ok: true });
  } else {
    checks.push({ name: ".env falta DISCORD_BOT_TOKEN", ok: false });
  }
} else {
  checks.push({ name: ".env no existe", ok: false });
}

// Check 2: Vosk model
if (fs.existsSync("./models/vosk-model-es-0.42")) {
  const files = fs.readdirSync("./models/vosk-model-es-0.42");
  if (files.includes("graph") && files.includes("model")) {
    checks.push({ name: "Modelo Vosk descargado", ok: true });
  } else {
    checks.push({ name: "Modelo Vosk incompleto", ok: false });
  }
} else {
  checks.push({ name: "Modelo Vosk falta", ok: false });
}

// Check 3: Python Vosk
try {
  const { execSync } = await import("child_process");
  execSync("python3 -c \"from vosk import Model\"", { stdio: "pipe" });
  checks.push({ name: "Vosk Python module instalado", ok: true });
} catch {
  checks.push({ name: "Vosk Python module NO instalado", ok: false });
}

// Check 4: Node modules
if (fs.existsSync("./node_modules")) {
  checks.push({ name: "Node modules instalado", ok: true });
} else {
  checks.push({ name: "Node modules falta (run: npm install)", ok: false });
}

// Check 5: Provider file
if (fs.existsSync("./stt/vosk.js")) {
  checks.push({ name: "stt/vosk.js existe", ok: true });
} else {
  checks.push({ name: "stt/vosk.js falta", ok: false });
}

// Print checks
for (const check of checks) {
  const status = check.ok ? "✓" : "✗";
  console.log(`${status} ${check.name}`);
}

const allOk = checks.every(c => c.ok);
console.log(`\n${allOk ? "✓ Todo listo para empezar" : "✗ Soluciona los errores antes de continuar"}\n`);
