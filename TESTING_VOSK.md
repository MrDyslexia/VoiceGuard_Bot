# Guía de Prueba: Vosk STT Provider

## 🎯 Resumen

Has implementado exitosamente **Vosk STT** como proveedor de reconocimiento de voz para VoiceGuard Bot. Esta es una mejora **crítica** en latencia:

- **Antes (whisper-cpp)**: 3-10 segundos
- **Ahora (Vosk)**: ~200ms (post-speech-end)

## ✅ Tests Rápidos (sin Discord)

### Test 1: Verificación Básica (2 minutos)

```bash
# Ejecutar suite de tests completa
node test-vosk.js --verbose
```

**Esperado:**
```
✓ PASS  Startup del servidor Vosk
✓ PASS  Transcribir silence
✓ PASS  Múltiples usuarios (concurrente)
```

Esto verifica que:
- El servidor Python inicia correctamente
- Carga el modelo Vosk (2.3GB)
- Maneja múltiples usuarios concurrentes
- Devuelve resultados en <400ms

### Test 2: Test Unitario Rápido (30 segundos)

```bash
# Quick test sin el test de recuperación (más rápido)
node -e "
import { VoskSTT } from './stt/vosk.js';
const vosk = new VoskSTT({model_path: './models/vosk-model-es-0.42'});
await new Promise(r => setTimeout(r, 10000)); // Esperar carga
const result = await vosk.transcribe(Buffer.alloc(32000), 'user1');
console.log('✓ Result:', JSON.stringify(result));
console.log('✓ Vosk funciona correctamente');
vosk.destroy();
"
```

## 🤖 Test Completo (con Discord Bot)

### Prerequisitos

1. **Discord Bot Token** en `.env`:
   ```bash
   cat .env  # Debe contener DISCORD_BOT_TOKEN=...
   ```

2. **Servicios requeridos**:
   - Ollama corriendo: `curl http://localhost:11434/api/tags`
   - EdgeTTS o Piper para TTS
   - (Vosk se inicia automáticamente)

3. **Bot invitado al servidor** con permisos en canales de voz:
   - CONNECT
   - SPEAK
   - VIEW_CHANNEL

### Paso 1: Iniciar el Bot

```bash
# Desarrollo (con auto-reload)
npm run dev

# Producción
npm start
```

**Logs esperados iniciales:**
```
[INFO] VoiceGuard iniciando...
[VoskSTT] Iniciando servidor Python: ./stt/vosk_server.py ...
[VoskServer] Cargando modelo Vosk desde: ./models/vosk-model-es-0.42
... (10-15 segundos cargando modelo)
[VoskServer] Modelo Vosk cargado exitosamente
[VoskSTT] Servidor Python listo
✓ Bot listo
```

Si ves `[VoskSTT] Servidor Python listo` → ✅ Todo bien

### Paso 2: Conectar al Bot en Discord

1. Ve a un servidor donde tengas el bot invitado
2. Ejecuta: `/join #voz` (reemplaza #voz con tu canal de voz)
3. El bot se debería conectar y mostrar:
   ```
   [Voice] Conectando a guild=... channel=...
   [Voice] Ready en guild=...
   ```

### Paso 3: Prueba de Conversación

Habla en el canal de voz:

```
"Hola bot, ¿qué hora es?"
```

**Timeline esperada de logs:**
```
[VAD] speechStart userID=123456 p=0.95
[VAD] speechEnd userID=123456 duration=2500ms samples=40000
[VoskSTT] Enviando chunks de PCM...
[VoskServer] Explicit final result userID=123456: "hola bot qué hora es"
[Pipeline] transcript="hola bot qué hora es"
[Pipeline] Latencia STT+LLM: 850ms reply="Son las 14:30"
[Pipeline] Latencia total (utterance→audio): 1200ms
✓ Bot responde en voz
```

**Desglose de latencia:**
- Audio capture + VAD: ~200ms
- **Vosk STT: ~300ms** ← El cambio importante
- LLM inference: ~500-800ms
- TTS síntesis: ~300-500ms
- **TOTAL: ~1200-1800ms**

Si ves latencias >2s → Revisar si `enable_rescoring = true` en config.toml

## 🧪 Casos de Prueba

### Test: Wake Word
```
Hablar: "Hola amigo"
Esperado: Bot ignora (sin "bot")

Hablar: "Oye bot, ¿cuál es tu nombre?"
Esperado: Bot responde
```

### Test: Barge-in (interrumpir)
```
1. Bot empieza a hablar
2. Tú hablas durante su respuesta
3. Bot debería detenerse y procesar tu comando
```

### Test: Múltiples Usuarios
```
1. Usuario A habla
2. Usuario B habla simultáneamente
3. Ambos deberían reconocerse correctamente
```
(Vosk mantiene estado per-user automáticamente)

### Test: Español Natural
Probar frases españolas variadas:
- "Buenos días, ¿cómo estás?"
- "El rápido zorro marrón"
- "Quiero una paella con azafrán"
- "La niña pequeña juega en el parque"

## 🔍 Debugging

### "VoskSTT server no está listo"
```bash
# Verificar que el modelo está descargado
ls -lh models/vosk-model-es-0.42/
# Debe ser ~2.3GB

# Verificar que Vosk Python está instalado
python3 -c "from vosk import Model; print('✓ OK')"

# Revisar logs del servidor Python
npm run dev 2>&1 | grep VoskServer
```

### Latencia muy alta (>2s)
```
# 1. Revisar config.toml
cat config.toml | grep -A 3 "stt.vosk"

# 2. Si enable_rescoring = true, cambiar a false
# Rescoring = 800ms extra de latencia
```

### Transcripciones vacías o incorrectas
```bash
# 1. Verificar que VAD detecta voz
npm run dev 2>&1 | grep VAD

# 2. Revisar audio quality (debe ser 16kHz 16bit mono)

# 3. Test directo del server
timeout 20 python3 stt/vosk_server.py ./models/vosk-model-es-0.42
# Debe emitir: {"status": "ready"}
```

## 📊 Métricas Esperadas

| Métrica | Esperado | Nota |
|---------|----------|------|
| Startup Vosk | 10-15s | Carga modelo (primera vez) |
| Latencia STT | 200-400ms | Sin rescoring |
| Latencia STT | 800-1000ms | Con rescoring |
| Latencia total (speech→audio) | 1200-1800ms | Incluye LLM + TTS |
| Memoria Vosk | 3-4GB | Modelo + runtime |

## 📁 Archivos Modificados

```
stt/vosk.js              ← Nuevo: Node.js provider
stt/vosk_server.py       ← Nuevo: Python server
stt/factory.js           ← Modificado: registro provider
config/defaults.js       ← Modificado: defaults de Vosk
config.toml              ← Modificado: provider = "vosk"
test-vosk.js             ← Nuevo: test suite
test-guide.js            ← Nuevo: esta guía
```

## 🚀 Próximos Pasos

1. ✅ Test unit (`node test-vosk.js`) - ~3 minutos
2. ✅ Test bot Discord - ~5 minutos de prueba
3. ✅ Monitorear latencias en logs
4. (Opcional) Cambiar `enable_rescoring` si necesitas mejor accuracy

## ❓ FAQ

**P: ¿Por qué Vosk es mejor que whisper-cpp?**
R: Vosk es stateful y streaming. Procesa audio mientras llega. Whisper necesita todo el audio para empezar.

**P: ¿Puedo cambiar el idioma?**
R: Sí, descargando otro modelo Vosk. Actualmente es español (es-0.42).

**P: ¿Qué pasa si el servidor Python crashea?**
R: Se reinicia automáticamente en 3 segundos.

**P: ¿Puedo usar rescoring para mejor accuracy?**
R: Sí, cambiar `enable_rescoring = true` en config.toml. Pero aumenta latencia a ~800ms.

**P: ¿Cuánta RAM necesita?**
R: ~3-4GB para el modelo Vosk + base del OS.

---

**¡Listo para probar!** Comienza con `node test-vosk.js --verbose` 🎉
