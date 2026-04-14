# Recepción de Audio en Discord — Arquitectura e Implementación

## Visión General

VoiceGuard implementa un sistema completo de recepción y procesamiento de audio desde usuarios en canales de voz de Discord. El bot escucha múltiples usuarios simultáneamente, decodifica sus paquetes Opus, resamplea el audio y aplica detección de actividad de voz (VAD) en tiempo real usando Silero VAD v5.

El flujo es:
```
[Discord User Audio] → [Opus RTP Packets] → [Dysnomia OpusStream] 
    → [Decode Opus] → [Resample 48→16kHz] → [VAD] → [Pipeline STT]
```

---

## 1. Por Qué Esta Arquitectura

### 1.1 Recepción por Usuario Individual

El proyecto usa **Dysnomia** (fork de Eris para Discord.js) que expone un stream de audio Opus:

```javascript
const opusStream = connection.receive("opus");
opusStream.on("data", (opusData, userID) => { ... });
```

**Razones:**
- **Escalabilidad**: Procesa múltiples usuarios sin colisiones de estado
- **Identificación**: Cada paquete incluye el `userID` del remitente
- **Control granular**: El bot recibe paquetes en bruto, sin procesamiento previo de Discord

### 1.2 Decodificación Opus por Stream

```javascript
// voice/opus.js
const _decoders = new Map();  // Map<userID, OpusEncoder>

export function decodeOpus(opusBuffer, userID = "_global") {
  return getOpusDecoder(userID).decode(opusBuffer);
}
```

**Razones:**
- **Estado LSTM independiente**: OpusEncoder mantiene un estado LSTM interno entre frames
- **Si se comparte un decoder** entre usuarios cuyos paquetes llegan intercalados, el estado se corrompe
- **Solución**: Un decoder dedicado por cada `userID` evita este problema

**Ejemplo del problema:**
```
Usuario A: paquete 1 → [LSTM state→S1]
Usuario B: paquete 2 → [LSTM state (corrupto: S1 + B's data)] ❌
Usuario A: paquete 3 → [decode fallido]
```

### 1.3 Resampling 48kHz → 16kHz Mono

Discord transmite audio a **48kHz stereo** (estándar). Sin embargo:
- **Silero VAD** espera 16kHz mono
- **STT (Speech-to-Text)** típicamente requiere 16kHz mono
- **Almacenamiento**: Reduce el tamaño en 6× (48kHz stereo → 16kHz mono)

```javascript
// voice/resample.js
export function resample48to16mono(buffer) {
  // Decimación 3:1 con filtro triangular anti-aliasing
  // Mezcla stereo a mono, downsampling preservando la información
}
```

**Razones del filtro triangular (0.25 prev + 0.5 current + 0.25 next):**
- Reduce aliasing (artefactos por reducción de muestreo)
- Mantiene claridad de la voz
- Costo computacional mínimo vs. filtros más sofisticados

### 1.4 Detección de Voz (VAD) con Silero

```javascript
// voice/silero.js
export async function processSileroFrame(frame512, state) {
  // frame512: 512 samples Float32 [-1, 1] a 16kHz
  // Retorna: probability (0-1) de que sea voz
}
```

**Razones para usar Silero VAD:**
- **Preciso en múltiples idiomas**: No requiere entrenamiento específico
- **Lightweight**: ~2ms por frame en CPU
- **Mantiene estado**: Contexto LSTM mejora detección
- **Open-source**: Comunidad activa

**Por qué frames de 512 samples?**
- Discord emite 320-sample frames (20ms a 16kHz)
- Silero espera 512 samples (32ms)
- `FrameAligner` acumula frames hasta tener 512 samples

```javascript
// voice/frame-aligner.js
export class FrameAligner {
  feed(samples) {
    // Acumula samples en un buffer
    // Retorna array de frames de 512 cuando hay suficientes
  }
}
```

---

## 2. Flujo de Implementación Detallado

### 2.1 Conexión Inicial (voice/connection.js:34-119)

```javascript
export async function joinChannel(guildId, channelId, vadManager, pipeline) {
  // 1. Validar que el canal existe en el cache
  const guild = _bot.guilds.get(guildId);
  const channel = guild.channels.get(channelId);
  
  // 2. Unir al canal de voz
  const connection = await _bot.joinVoiceChannel(channelId, {
    selfDeaf: false,    // Escuchar audio
    selfMute: false,    // Transmitir si es necesario
    opusOnly: false,    // Recibir todos los formatos
  });
  
  // 3. Enviar "silence frame" para que Discord comience a enviar audio
  connection.play(Readable.from([silenceFrame]), { format: "pcm" });
  
  // 4. Suscribirse al stream de audio
  _subscribeAudio(guildId, connection, vadManager, pipeline);
}
```

**Por qué el silence frame?**
- Discord optimiza: si el bot no emite audio, no envía audio de otros usuarios
- El silence frame le indica a Discord que estamos listos para recibir

### 2.2 Suscripción y Recepción (voice/connection.js:121-213)

```javascript
function _subscribeAudio(guildId, connection, vadManager, pipeline) {
  const opusStream = connection.receive("opus");
  const userAudioBuffers = new Map();  // Acumular audio por usuario
  
  opusStream.on("data", async (opusData, userID) => {
    if (!opusData || !userID) {
      console.warn("Paquete malformado");
      return;
    }
    
    // 1. Decodificar Opus → PCM 48kHz stereo
    const pcm48k = decodeOpus(opusData, userID);
    
    // 2. Acumular frames del usuario
    if (!userAudioBuffers.has(userID)) {
      userAudioBuffers.set(userID, {
        chunks: [],
        lastFrameTime: Date.now(),
        totalMs: 0,
      });
    }
    
    const buffer = userAudioBuffers.get(userID);
    buffer.chunks.push(pcm48k);
    buffer.totalMs += 20;  // 20ms por frame Discord
    buffer.lastFrameTime = Date.now();
    
    // 3. Si hay silencio prolongado (1s), procesar el utterance
    if (timeSinceLastFrame > 1000 && buffer.chunks.length > 0) {
      await _processAndSendAudio(userID, buffer, pipeline, guildId);
      buffer.chunks = [];
      buffer.totalMs = 0;
    }
    
    // 4. Si supera 30s, forzar procesamiento
    if (buffer.totalMs >= 30000) {
      await _processAndSendAudio(userID, buffer, pipeline, guildId);
      buffer.chunks = [];
      buffer.totalMs = 0;
    }
  });
}
```

**Lógica de segmentación:**
- **Silencio 1s**: Considera fin de utterance
- **Máximo 30s**: Evita procesar bloques demasiado grandes
- **Mínimo 200ms**: Descartar ruido

### 2.3 Procesamiento y Resampling (voice/connection.js:215-234)

```javascript
async function _processAndSendAudio(userID, userBuffer, pipeline, guildId) {
  // 1. Combinar todos los chunks PCM 48kHz
  const combined48k = Buffer.concat(userBuffer.chunks);
  
  // 2. Resamplear a 16kHz mono
  const pcm16k = resample48to16mono(combined48k);
  
  // 3. Enviar al pipeline (STT, LLM, etc.)
  await pipeline.process(guildId, userID, pcm16k, null);
}
```

### 2.4 Pipeline Principal (voice/pipeline.js)

```javascript
export class VoicePipeline {
  async process(guildId, userID, pcmBuffer, connection) {
    // 1. Transcribir con STT
    const transcript = await this.stt.transcribe(pcmBuffer, userID);
    
    // 2. Mostrar en consola
    console.log(`User: ${userID}\nText: "${transcript}"`);
    
    // 3. Guardar en base de datos
    await insertConversation({ guildId, userID, content: transcript });
  }
}
```

---

## 3. Detalle Técnico: VAD Manager

El `VADManager` (voice/vad.js) proporciona una alternativa más sofisticada:

```javascript
export class VADManager extends EventEmitter {
  async processFrame(userID, pcm48kStereo) {
    // 1. Resamplear a 16kHz mono
    const float32 = pcm16ToFloat32(resample48to16mono(pcm48kStereo));
    
    // 2. Alinear frames a 512 samples
    const frames512 = user.aligner.feed(float32);
    
    // 3. Procesar cada frame con Silero
    for (const frame of frames512) {
      const { probability, newState } = await processSileroFrame(frame, user.state);
      
      // 4. Detectar inicio/fin de voz
      if (probability >= 0.5 && !user.speaking) {
        user.speaking = true;
        this.emit("speechStart", userID);
      } else if (probability < 0.5 && user.speaking) {
        user.speaking = false;
        // Retornar el buffer de audio capturado
        this.emit("speechEnd", userID, pcmBuf);
      }
    }
  }
}
```

**Ventajas:**
- **Detección automática**: No requiere umbrales manuales de silencio
- **Precisión de tiempo**: Marca exactamente cuándo comienza/termina la voz
- **Flexible**: Emite eventos que pueden procesarse de diversas formas

---

## 4. Test de Recepción (scripts/test-audio-receive.js)

El test valida todo el pipeline:

```javascript
head("VoiceGuard — Test Recepción de Audio");

// 1. Cargar Silero
await initSilero();

// 2. Conectarse a Discord
const bot = new Dysnomia.Client(`Bot ${TOKEN}`);
const connection = await bot.joinVoiceChannel(CHANNEL_ID);

// 3. Esperar handshake DAVE (E2EE)
await waitForDaveReady();

// 4. Recibir y procesar 20 segundos de audio
const opusStream = connection.receive("opus");
opusStream.on("data", async (opusData, userID) => {
  const pcm48 = decodeOpus(opusData, userID);
  const pcm16 = resample48to16mono(pcm48);
  const f32 = pcm16ToFloat32(pcm16);
  
  // Procesar con VAD
  const frames512 = aligner.feed(f32);
  for (const frame of frames512) {
    const { probability } = await processSileroFrame(frame, state);
    if (probability >= 0.5) speechDetected = true;
  }
});

// 5. Guardar archivos WAV
writeFileSync(`${ts}_${userID}_16k_mono.wav`, pcmToWav(pcm16, 16000));
```

**Validaciones:**
- ✅ `opusData` y `userID` son correctos
- ✅ Decodificación Opus funciona
- ✅ Resampling a 16kHz mono
- ✅ VAD detecta voz
- ✅ Archivos WAV se graban correctamente
- ⚠️ DAVE handshake (E2EE) completado

**Ejecutar test:**
```bash
node --env-file=.env scripts/test-audio-receive.js
# Luego habla en el canal de voz durante 20 segundos
```

---

## 5. Configuración y Parámetros

### 5.1 Variables de Entorno

```bash
DISCORD_BOT_TOKEN=<token>
CHANNEL_ID=<canal_voz_id>
```

### 5.2 Config (config.toml)

```toml
[voice]
vad_threshold = 0.5          # Probabilidad mínima para considerar voz
silence_ms = 1200             # Silencio para marcar fin de utterance
max_ms = 30000                # Máximo de audio por utterance

[voice.reconnect]
max_retries = 5               # Reintentos de reconexión
backoff_ms = 2000             # Espera progresiva

[stt]
provider = "vosk"             # o "openai_whisper"

[tts]
provider = "gtts"             # o "elevenlabs"
```

---

## 6. Problemas Comunes y Soluciones

### 6.1 No se Recibe Audio

**Síntomas:**
```
opusStream.on("data") nunca se dispara
```

**Causas:**
1. **Bot no tiene permiso `Connect`/`Speak`**
   - Revisar permisos en el servidor Discord

2. **Silence frame no se envió**
   - Discord espera que el bot transmita para enviar audio
   - `connection.ready` debe dispararse antes de enviar

3. **DAVE handshake no completado**
   - E2EE (encriptación end-to-end) no está activo
   - Dysnomia descarta paquetes hasta que `daveSession.ready === true`
   - **Solución:** Esperar 30s o configurar `opusOnly: false`

### 6.2 Audio Corrupto

**Síntomas:**
```
PCM distorsionado, silbidos, ruido
```

**Causas:**
1. **Decoders compartidos entre usuarios**
   - LSTM state se corrompe
   - **Solución:** Usar `_decoders.has(userID)` para cada usuario

2. **Resampling incorrecto**
   - Factor de decimación 3 es crítico (48000/16000=3)
   - Filtro triangular debe ser: 0.25 prev + 0.5 curr + 0.25 next
   - **Solución:** Usar `resample48to16mono()` del proyecto

### 6.3 VAD No Detecta Voz

**Síntomas:**
```
probability siempre < 0.5
```

**Causas:**
1. **Audio muy silencioso**
   - Silero espera audio en rango [-1, 1] Float32
   - **Verificación:** `pcm16ToFloat32()` debe normalizar por 32768.0

2. **Frames mal alineados**
   - Si no llega a 512 samples, FrameAligner no devuelve frames
   - **Debug:** Verificar `aligner.buffer.length`

3. **Umbral de 0.5 demasiado alto**
   - Variar de 0.4 a 0.7 según idioma/ruido
   - **Recomendación:** 0.5 para inglés, 0.4 para idiomas con más aspirantes

---

## 7. Flujo Completo Paso a Paso

```
1. Bot se une al canal de voz
   ↓
2. Envía silence frame (Discord sabe que estamos escuchando)
   ↓
3. opusStream emite ("data", opusData, userID)
   ↓
4. decodeOpus(opusData, userID) → PCM 48kHz stereo
   ↓
5. Acumular en userAudioBuffers[userID]
   ↓
6. Detectar silencio 1s → procesar utterance
   ↓
7. resample48to16mono(pcm48) → PCM 16kHz mono
   ↓
8. pcm16ToFloat32() → Float32 [-1, 1]
   ↓
9. FrameAligner.feed() → frames de 512 samples
   ↓
10. processSileroFrame(frame, state) → probability
    ↓
    Si probability >= 0.5:
      → speechStart evento
      → Acumular frames
    Else si estaba hablando:
      → Acumular N frames más (contexto)
      → Detectar silencio 1.2s
      → speechEnd evento + Buffer
    ↓
11. pipeline.process(guildId, userID, pcm16, ...)
    ↓
12. STT.transcribe(pcm16) → "usuario dijo..."
    ↓
13. Guardar en BD, mostrar en console
```

---

## 8. Casos de Uso

### 8.1 Moderación de Voz
```javascript
// Detectar si un usuario está hablando
connection.on("speakingStart", userID => {
  console.log(`${userID} comenzó a hablar`);
});
```

### 8.2 Transcripción en Tiempo Real
```javascript
// Procesar cada utterance detectado
vadManager.on("speechEnd", async (userID, pcmBuffer) => {
  const transcript = await stt.transcribe(pcmBuffer);
  // Guardar, analizar, etc.
});
```

### 8.3 Grabación Selectiva
```javascript
// Guardar solo segmentos con voz
if (probability >= 0.5) {
  recordingBuffer.push(pcm16);
}
```

---

## 9. Referencias

- **Dysnomia**: https://github.com/abalabahaha/eris (fork para Discord API v10+)
- **Silero VAD**: https://github.com/snakers4/silero-vad
- **ONNX Runtime**: https://onnxruntime.ai/
- **Discord Voice Protocol**: https://discord.dev/topics/voice-connections
- **Opus Codec**: https://www.opus-codec.org/

---

## 10. Resumen

**VoiceGuard implementa recepción de audio mediante:**

1. **Dysnomia OpusStream** para recibir paquetes RTP Opus
2. **Decoders por usuario** para mantener integridad de estado LSTM
3. **Resampling controlado** con filtro anti-aliasing
4. **VAD en tiempo real** usando Silero v5 ONNX
5. **Segmentación automática** por silencio para detectar utterances
6. **Pipeline modular** que permite STT, LLM, moderación y almacenamiento

El diseño prioriza **precisión**, **escalabilidad** y **bajo overhead de CPU**, permitiendo que el bot maneje múltiples usuarios simultáneamente sin degradación significativa del rendimiento.
