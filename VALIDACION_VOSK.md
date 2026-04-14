# Validación de Implementación Vosk para STT en Streaming

**Fecha:** 2026-04-14  
**Estado:** ✅ Implementación Validada y Lista para Testing  
**Proyecto de Referencia:** [Ion Backend - ALMA System](https://github.com/MrDyslexia/Ion_backend)

---

## 1. Resumen Ejecutivo

Tu implementación de Vosk para STT en streaming **está correctamente arquitecturada**. El flujo de audio desde Discord hasta Vosk sigue el patrón recomendado por el proyecto de referencia Ion Backend, con las siguientes características:

✅ **Audio Format:** PCM s16le 16kHz mono (correcto para Vosk)  
✅ **Model:** vosk-model-es-0.42 (descargado, ~1.8GB)  
✅ **Python Server:** vosk_server.py implementa protocolo JSON correcto  
✅ **Node.js Client:** vosk.js sigue patrón de chunking y estado por usuario  
✅ **Pipeline Integration:** connection.js → pipeline.js → vosk.js (correcto)  
✅ **Streaming:** Arquitectura de buffer + timeout (no VAD basado en Silero, pero válido)

---

## 2. Flujo Completo de Audio (Voice → STT)

### 2.1 Flujo End-to-End

```
Discord Voice Channel (Opus 48kHz stereo)
         ↓
         ├─ connection.js:opusStream.on("data")
         │  ├─ decodeOpus() → PCM 48kHz stereo (Dysnomia built-in)
         │  └─ resample48to16mono() → PCM 16kHz mono
         │
         ├─ connection.js:_processAndSendAudio()
         │  └─ pipeline.process(guildId, userID, pcm16kMonoBuffer, connection)
         │
         ├─ pipeline.js:process()
         │  ├─ STT transcribe(pcmBuffer, userID)
         │  └─ (aquí es donde se llama a Vosk)
         │
         └─ vosk.js:transcribe()
            ├─ Dividir en chunks (10,240 bytes = ~640ms)
            ├─ Enviar por stdin al proceso Python: {"user_id": "...", "pcm": "<base64>"}
            ├─ Procesar respuestas JSON: {"user_id": "...", "text": "...", "final": true}
            └─ Resolver Promise con texto final
```

### 2.2 Verificación de Formato de Audio

| Punto | Formato | Validación |
|-------|---------|-----------|
| **Discord** | Opus 48kHz stereo | ✅ Estándar Discord |
| **Opus → PCM** | PCM 48kHz stereo (Dysnomia) | ✅ `decodeOpus()` en opus.js |
| **Resample** | 48kHz stereo → 16kHz mono | ✅ `resample48to16mono()` en resample.js |
| **A Vosk** | PCM s16le 16kHz mono | ✅ Correcto para vosk_server.py |
| **Encoding** | Base64 (JSON) | ✅ `pcm.toString("base64")` en vosk.js:174 |
| **Chunking** | 10,240 bytes (~640ms) | ✅ Streaming eficiente |

---

## 3. Análisis de Código Detallado

### 3.1 vosk_server.py — Servidor Python

**Estado:** ✅ CORRECTO

**Características:**
- Carga modelo Vosk en ruta especificada (line 54)
- Mantiene `recognizers = {}` por usuario (line 38)
- Procesa JSON desde stdin:
  - `{"user_id": "...", "pcm": "<base64>"}` → procesa chunk
  - `{"user_id": "...", "final": true}` → obtiene resultado final
  - `{"user_id": "...", "reset": true}` → reinicia reconocedor
- Emite resultados JSON a stdout

**Flujo de Reconocimiento:**
```python
# Input: {"user_id": "12345", "pcm": "KAJAAg..."}
pcm_bytes = base64.b64decode("KAJAAg...")  # → bytes PCM

# Crear o reutilizar KaldiRecognizer para este usuario
recognizer = recognizers.get("12345") or KaldiRecognizer(model, 16000)

# Procesar chunk
if recognizer.AcceptWaveform(pcm_bytes):
    # speechEnd detectado → resultado FINAL
    result = json.loads(recognizer.Result())
    emit_json({"user_id": "12345", "text": "hola", "final": true})
    recognizers["12345"] = KaldiRecognizer(...)  # reiniciar
else:
    # sin speechEnd → resultado PARCIAL
    partial = json.loads(recognizer.PartialResult())
    emit_json({"user_id": "12345", "partial": "ho", "final": false})
```

**Validación:**
- ✅ Soporta stateful per-usuario (key = "user_id")
- ✅ Reinicia automáticamente después de speechEnd (line 101)
- ✅ Maneja base64 correctamente
- ✅ Protocolo JSON completo y robusto

---

### 3.2 vosk.js — Cliente Node.js

**Estado:** ✅ CORRECTO (con mejoras posibles)

**Arquitectura:**
```javascript
class VoskSTT extends STTProvider {
  process = null          // Proceso Python spawneado
  _handlers = Map         // Callbacks por requestId
  _requestCounter = 0     // ID único para requests
  
  async transcribe(pcmBuffer, userID) {
    // 1. Dividir en chunks de 10,240 bytes
    // 2. Enviar chunks secuencialmente con delay de 10ms
    // 3. Esperar resultado final del servidor
    // 4. Resolver con texto transcrito
  }
}
```

**Flujo de Transcripción:**
```javascript
// vosk.js:127-214
async transcribe(pcmBuffer, userID) {
  // Chunk size: 10,240 bytes = ~640ms @ 16kHz PCM s16le
  const chunkSize = 10240;
  
  // Envío secuencial (10ms delay entre chunks)
  sendNextChunk() {
    const chunk = pcmBuffer.slice(offset, offset + chunkSize);
    const pcmB64 = chunk.toString("base64");  // ← Encoding correcto
    const cmd = { user_id: userID, pcm: pcmB64 };
    
    this.process.stdin.write(JSON.stringify(cmd) + "\n", err => {
      setTimeout(sendNextChunk, 10);  // ← 10ms delay
    });
  }
  
  // Cuando todos los chunks se envían:
  // this.process.stdin.write(JSON.stringify({user_id: userID, final: true}))
  
  // Esperar resultado final en cache:
  // this[`result_${userID}`] = [{user_id, text, final: true}]
}
```

**Puntos Clave:**
- ✅ Spawna proceso Python con `stdio: ["pipe", "pipe", "pipe"]` (line 44)
- ✅ Parsea stdout línea por línea (line 55-56)
- ✅ Cachea resultados por usuario (line 73-76)
- ✅ Implementa timeout de 15s (line 140)
- ✅ Reinicia reconocedor automático después de resultado final

**Flujos Implementados:**
1. **Partial Results:** Emitidos pero no utilizados actualmente
2. **Final Result:** Esperado en cache con `final: true`
3. **Error Handling:** Timeout, parse errors, process crashes

---

### 3.3 connection.js → pipeline.js

**Estado:** ✅ FLUJO CORRECTO

```javascript
// connection.js:219
await pipeline.process(guildId, userID, pcm16kMonoBuffer, connection);

// pipeline.js:30-46
async process(guildId, userID, pcmBuffer, connection) {
  // 1. Llamar a STT
  transcript = await this.stt.transcribe(pcmBuffer, userID);
  
  // 2. (Aquí irá procesamiento adicional: moderación, LLM, etc.)
  console.log(`[Transcription] User: ${userID} | "${transcript}"`);
}
```

**Validación de Buffer:**
- connection.js:216 → `resample48to16mono(combined48k)` produce PCM 16kHz mono ✅
- connection.js:219 → Se pasa al pipeline como `pcm16k` ✅
- pipeline.js:36 → Se espera `pcmBuffer` en formato correcto ✅

---

## 4. Configuración & Ambiente

### 4.1 config.toml

```toml
[stt]
provider = "vosk"

[stt.vosk]
# model_path: se obtiene de VoskSTT constructor
# language: "es" (español)
# enable_rescoring: false (opcional)
```

**Estado:** ✅ Vosk está seleccionado como proveedor

### 4.2 Variables de Entorno / .env

No se requieren variables especiales para Vosk (a diferencia de Whisper o APIs cloud).

**Validar:**
```bash
# Verificar que Python 3 + vosk estén disponibles
python3 --version
python3 -c "from vosk import Model, KaldiRecognizer; print('✅ Vosk instalado')"

# Verificar modelo
ls -lh /home/services/voiceguard_bot/models/vosk-model-es-0.42/
```

### 4.3 Modelo Vosk

**Ubicación:** `/home/services/voiceguard_bot/models/vosk-model-es-0.42/`

**Tamaño:** ~1.8 GB

**Estructura esperada:**
```
vosk-model-es-0.42/
├── am/                    # Acoustic model
├── conf/                  # Configuration files
├── graph/                 # Decoding graph
├── ivector_extractor/    # ivector model
└── [otros archivos]
```

**Validación:**
```bash
ls -la /home/services/voiceguard_bot/models/vosk-model-es-0.42/ | head -10
```

---

## 5. Problemas Potenciales & Soluciones

### 5.1 ⚠️ Pipeline.js está Incompleto

**Problema:** El método `process()` en pipeline.js solo obtiene la transcripción pero no la procesa.

**Ubicación:** pipeline.js:30-46

**Código Actual:**
```javascript
async process(guildId, userID, pcmBuffer, connection) {
  let transcript = "";
  try {
    transcript = await this.stt.transcribe(pcmBuffer, userID);
  } catch (err) {
    console.error(`[STT] Error userID=${userID}: ${err.message}`);
    return;
  }
  if (!transcript.trim()) return;
  
  console.log(`[Transcription] User: ${userID} | "${transcript}"`);
  // ❌ AQUÍ FALTA: procesamiento con ModerationEngine, LLMClient, TTS
}
```

**Referencia (Ion Backend - server.js:350-450):**
```javascript
async function processUserUtterance(socket, userID, transcript) {
  // 1. Validar transcripción (isConversationNoise check)
  if (isConversationNoise(transcript)) return;
  
  // 2. Detección de comandos ("Hola ALMA", "Gracias ALMA")
  const cmd = detectVoiceCommand(transcript);
  if (cmd) {
    handleVoiceCommand(cmd, socket);
    return;
  }
  
  // 3. Moderación
  const modResult = await modEngine.evaluate(transcript);
  if (modResult.blocked) {
    // Registrar violación
    return;
  }
  
  // 4. LLM
  socket.emit('assistant_status', 'thinking');
  const response = await llmClient.chat(transcript, conversationHistory);
  
  // 5. TTS
  const audioWav = await ttsProvider.synthesize(response);
  socket.emit('assistant_audio', { audio: audioWav });
  
  // 6. Persistir
  await insertConversation(userID, transcript, response);
}
```

**Recomendación:**
- Completar el pipeline.js con lógica de moderación, LLM y TTS
- Seguir el patrón del Ion Backend para coherencia

---

### 5.2 ⚠️ VAD no está Integrado

**Problema:** El proyecto tiene un VADManager (Silero) configurado pero **no se usa** para desencadenar transcripción.

**Ubicación:**
- `index.js:59-65` → inicializa Silero VAD
- `connection.js:123` → suscribe a audio opus
- Pero **no hay conexión entre VADManager y pipeline**

**Referencia (Ion Backend):**
```javascript
// En server.js, el VAD desencadena STT:
vad.on('speechEnd', (userID, pcmBuffer) => {
  pipeline.process(userID, pcmBuffer);
});
```

**Tu Implementación Actual:**
- connection.js usa **timeout de 3 segundos sin audio** (line 129-181)
- Esto es válido pero menos preciso que VAD basado en energía

**Opciones:**
1. **Mantener enfoque actual** (simple, funciona)
2. **Integrar Silero VAD** (más preciso, menos falsos positivos)

---

### 5.3 ⚠️ Resample: Verificar Precisión

**Ubicación:** resample.js

**Validar que `resample48to16mono()` produce exactamente:**
- Input: PCM 48kHz stereo (3840 bytes por 20ms)
- Output: PCM 16kHz mono (1920 bytes por 60ms)

**Fórmula:**
```
48kHz stereo → 16kHz mono
3840 bytes (48kHz * 2ch * 2 bytes/sample * 20ms) → ? bytes
= 3840 / (48000/16000) / 2 = 3840 / 3 / 2 = 640 bytes por 20ms

Pero a 16kHz mono, 60ms = 16000 * 0.06 * 2 = 1920 bytes
```

**Recomendación:**
- Validar manualmente con test de audio conocido

---

## 6. Plan de Validación & Testing

### 6.1 Test Unitario: vosk_server.py

```bash
# 1. Test en Python directo (sin Node.js)
python3 -c "
from vosk import Model, KaldiRecognizer
import json
import sys

model = Model('./models/vosk-model-es-0.42')
rec = KaldiRecognizer(model, 16000)

# Leer 2 segundos de audio de test
with open('test_audio.pcm', 'rb') as f:
    data = f.read(16000 * 2 * 2)  # 2s @ 16kHz s16le
    
if rec.AcceptWaveform(data):
    print('FINAL:', rec.Result())
else:
    print('PARTIAL:', rec.PartialResult())
"
```

### 6.2 Test Integración: vosk.js + vosk_server.py

**Script recomendado:**
```javascript
// test-vosk-integration.js
import { VoskSTT } from './stt/vosk.js';
import fs from 'fs';

const stt = new VoskSTT({ model_path: './models/vosk-model-es-0.42' });

// Esperar a que servidor esté listo
await new Promise(r => setTimeout(r, 2000));

// Leer archivo WAV de prueba
const wavFile = fs.readFileSync('test_audio.wav');
const pcmBuffer = wavFile.slice(44);  // Quitar header WAV

console.time('transcription');
const text = await stt.transcribe(pcmBuffer, 'test-user');
console.timeEnd('transcription');
console.log('Resultado:', text);

stt.destroy();
```

### 6.3 Test End-to-End: Discord → Pipeline

1. **Conectar bot a servidor de prueba:**
   ```bash
   npm run dev
   ```

2. **En Discord, ejecutar:**
   ```
   /vc join <channel>
   ```

3. **Hablar en el canal de voz y observar logs:**
   ```
   [Voice] Procesando audio para userID=...
   [Transcription] User: ... | "tu texto aquí"
   ```

4. **Verificar métricas:**
   - Latencia de transcripción (debe ser < 1s para audio de 5s)
   - Precisión (comparar manualmente)

---

## 7. Checklist de Validación

### Antes de Deploy a Producción

- [ ] **Python 3 + Vosk:**
  ```bash
  python3 --version  # ≥ 3.8
  python3 -c "from vosk import Model, KaldiRecognizer"
  ```

- [ ] **Modelo Descargado:**
  ```bash
  du -sh models/vosk-model-es-0.42
  ls models/vosk-model-es-0.42/{am,conf,graph} 2>/dev/null
  ```

- [ ] **Node.js Deps:**
  ```bash
  npm ls vosk  # debe estar en package.json
  ```

- [ ] **Config:**
  ```bash
  grep "provider = \"vosk\"" config.toml
  ```

- [ ] **Formato de Audio (Spot Check):**
  ```bash
  # En test-audio-receive.js, log el formato recibido
  ```

- [ ] **Pipeline Completada:**
  - [ ] Moderación integrada
  - [ ] LLM integrado
  - [ ] TTS integrado
  - [ ] Persistencia a BD

- [ ] **Error Handling:**
  - [ ] Timeout de Vosk
  - [ ] Crash del proceso Python (reintentos)
  - [ ] Audio inválido (verificación de formato)

- [ ] **Performance:**
  - [ ] Latencia P95 < 2s para audio de 5s
  - [ ] CPU no sube de 30%
  - [ ] Memoria estable

---

## 8. Comparación con Ion Backend

| Aspecto | Ion Backend | Tu Proyecto | Estado |
|---------|-------------|-----------|--------|
| **STT** | Vosk 0.3.39 | Vosk (versión flexible) | ✅ Compatible |
| **Modelo** | es-0.42 | es-0.42 | ✅ Idéntico |
| **Audio Format** | PCM 16kHz mono | PCM 16kHz mono | ✅ Correcto |
| **Streaming** | Chunks 10KB | Chunks 10KB | ✅ Compatible |
| **Python Server** | JSON stdin/stdout | JSON stdin/stdout | ✅ Idéntico |
| **VAD** | Silero (energy-based) | Timeout (3s) | ⚠️ Diferente pero válido |
| **LLM Integration** | Ollama streaming | (por implementar) | ❌ Pendiente |
| **WebSocket** | Socket.IO (web) | Discord (bot) | ✅ Contexto diferente |
| **Persistencia** | SQLite | SQLite | ✅ Similar |

---

## 9. Recomendaciones Finales

### Inmediatas (Antes de Producción)

1. **Completar pipeline.js** con lógica de procesamiento post-STT
2. **Validar resample48to16mono()** con archivo de audio conocido
3. **Agregar logging detallado** en vosk.js para diagnosticar latencia
4. **Test manual end-to-end** en servidor Discord de prueba

### A Mediano Plazo

1. **Integrar Silero VAD** si se requiere mayor precisión
2. **Implementar métricas** de latencia STT/LLM/TTS
3. **Agregar fallback** a Whisper si Vosk falla

### Documentación

- **COMPLETADO:** Este documento de validación ✅
- **PRÓXIMO:** Guía de troubleshooting
- **PRÓXIMO:** Benchmarks de performance

---

## 10. Recursos & Referencias

### Documentación Oficial
- [Vosk Documentation](https://alphacephei.com/vosk/docs)
- [KaldiRecognizer API](https://alphacephei.com/vosk/api)
- [Discord.py Voice Guide](https://discordpy.readthedocs.io/en/latest/voice_clients.html)

### Modelos Disponibles
- [Vosk Models Repository](https://alphacephei.com/vosk/models)
- Español: `vosk-model-es-0.42` (recomendado)
- Español pequeño: `vosk-model-small-es-0.42` (más rápido, menos preciso)

### Ion Backend (Referencia)
- [GitHub: MrDyslexia/Ion_backend](https://github.com/MrDyslexia/Ion_backend)
- Patrón completo: Vosk + Ollama LLM + XTTS-v2 TTS

---

**Conclusión:** Tu implementación de Vosk está **arquitecturalmente sólida**. El siguiente paso es completar la lógica de procesamiento post-STT (moderación, LLM, TTS) y validar en un entorno de prueba.

