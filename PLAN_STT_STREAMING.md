# Plan de STT Streaming en Tiempo Real para VoiceGuard

## Estado Actual (Checkpoint)
- ✅ Bot conecta y recibe audio de Discord correctamente
- ✅ Audio se decodifica (Opus → PCM 48kHz stereo)
- ✅ Audio se resamplea (PCM 48kHz stereo → 16kHz mono)
- ✅ Whisper-cpp API funciona correctamente
- ✅ 3 enfoques probados y documentados

## Objetivo
Implementar STT con **latencia mínima** (~1-2s máximo) y **calidad de transcripción** óptima para un chatbot de Discord.

---

## Tecnologías Disponibles para STT Streaming

### 1. **Whisper-cpp (Actual)**
**Estado:** ✅ Funcional | **Costo:** 💚 Gratis (Local) | **Latencia:** 🟡 3-10s

**Características:**
- STT local sin dependencias cloud
- Soporta múltiples idiomas (99+)
- Modelos: tiny/base/small/medium/large
- NO soporta streaming nativo (acumula audio completo)

**Ventajas:**
- Privacidad total
- Sin rate limits
- Modelo reutilizable entre sesiones

**Desventajas:**
- Latencia inherente de 3-10s por solicitud
- Requiere acumular audio antes de transcribir
- Consume ~388MB RAM (modelo base)

**Para Streaming:**
- Usar ventanas deslizantes (0.5-1s chunks)
- Permite latencia ~3-5s total con ajustes

---

### 2. **OpenAI Whisper API (Cloud)**
**Estado:** ⚠️ Disponible | **Costo:** 💛 $0.02 / minuto | **Latencia:** 🟢 1-3s

**Características:**
- API cloud de OpenAI
- Requiere API key y conexión HTTP
- Streaming completo: WebSocket/gRPC

**Ventajas:**
- Latencia muy baja (~1-2s)
- Mejor precisión que whisper-cpp
- Soporte streaming nativo

**Desventajas:**
- Costo por uso ($0.02/min = $1.2/hora)
- Requiere conexión a internet
- Rate limits: 3 requests/min (free tier)

**Para Streaming:**
- Usar Whisper API con streaming enabled
- Latencia: ~1-2s (ideal)

---

### 3. **DeepSpeech (Mozilla)**
**Estado:** ⚠️ Descontinuado | **Costo:** 💚 Gratis | **Latencia:** 🟢 <1s

**Características:**
- Modelo TensorFlow descontinuado (2020)
- Solo inglés
- Muy rápido pero baja precisión

**Ventajas:**
- Latencia ultra-baja (<1s)
- Local, sin internet
- Pequeño footprint

**Desventajas:**
- Descontinuado (sin soporte)
- Solo inglés (incompatible con español)
- Baja precisión

**Decisión:** ❌ No viable (español no soportado)

---

### 4. **Silero STT (ONNX)**
**Estado:** ✅ Activo | **Costo:** 💚 Gratis | **Latencia:** 🟢 <1s

**Características:**
- Modelo ONNX pequeño y rápido
- Soporta múltiples idiomas
- Streaming nativo con stateful API

**Ventajas:**
- Latencia muy baja (<1s)
- Modelo pequeño (~50MB)
- Español soportado perfectamente
- Streaming real (procesa frames incrementales)

**Desventajas:**
- Precisión media (mejor para comandos que transcripción continua)
- Requiere mantener estado entre frames
- Menos popular que Whisper

**Para Streaming:**
- Ideal para streaming verdadero
- Procesa frame a frame sin acumulación
- Latencia: <1s real

---

### 5. **Vosk STT (Kaldi-based)**
**Estado:** ✅ Activo | **Costo:** 💚 Gratis | **Latencia:** 🟢 <500ms

**Características:**
- Basado en Kaldi speech recognition
- Modelos pequeños/ligeros
- C++ backend con Python/Node bindings

**Ventajas:**
- Ultra-rápido (<500ms)
- Streaming nativo
- Soporte para español

**Desventajas:**
- Precisión media
- Menos flexible que Whisper
- Comunidad pequeña

**Para Streaming:**
- Excelente para comandos de voz
- No ideal para transcripción continua
- Latencia: <500ms real

---

### 6. **NVIDIA Jarvis / NeMo**
**Estado:** ✅ Activo | **Costo:** 💛 Freemium | **Latencia:** 🟢 <1s

**Características:**
- Plataforma profesional de STT/TTS
- Streaming con GPU acceleration
- Modelos pre-entrenados

**Ventajas:**
- Excelente precisión
- Streaming real
- Soporte profesional

**Desventajas:**
- Requiere GPU (RTX/A100)
- Licencia comercial para producción
- Overhead inicial alto

**Decisión:** ⚠️ Overkill para chatbot Discord

---

### 7. **Google Cloud Speech-to-Text**
**Estado:** ✅ Activo | **Costo:** 💛 $0.006 / minuto | **Latencia:** 🟢 1-2s

**Características:**
- API cloud de Google
- Streaming real con gRPC
- 125+ idiomas

**Ventajas:**
- Muy buena precisión
- Streaming nativo
- Latencia: 1-2s
- Más barato que OpenAI ($0.006 vs $0.02/min)

**Desventajas:**
- Requiere internet
- Costo por uso
- Más lento que OpenAI (pero más barato)

**Para Streaming:**
- Usar gRPC streaming API
- Latencia: ~1-2s

---

## Matriz Comparativa

| Tecnología | Latencia | Precisión | Costo | Streaming | Idiomas | Producción |
|-----------|----------|-----------|-------|-----------|---------|-----------|
| Whisper-cpp (actual) | 3-10s | ⭐⭐⭐⭐ | Gratis | Parcial | 99+ | ✅ |
| Silero STT | <1s | ⭐⭐⭐ | Gratis | ✅ Nativo | 90+ | ⚠️ |
| Vosk | <500ms | ⭐⭐⭐ | Gratis | ✅ Nativo | 20+ | ⚠️ |
| OpenAI Whisper | 1-2s | ⭐⭐⭐⭐⭐ | $0.02/min | ✅ Nativo | 99+ | ✅ |
| Google Cloud STT | 1-2s | ⭐⭐⭐⭐ | $0.006/min | ✅ Nativo | 125+ | ✅ |
| DeepSpeech | <1s | ⭐⭐ | Gratis | ✅ Nativo | 1 (EN) | ❌ |
| NVIDIA Jarvis | <1s | ⭐⭐⭐⭐⭐ | Freemium | ✅ Nativo | 10+ | ❌ |

---

## Recomendaciones por Caso de Uso

### **Opción A: Local + Máxima Privacidad** ✅ Recomendada
- **Primary:** Silero STT
- **Fallback:** Whisper-cpp (actual)
- **Ventajas:** Gratis, privado, streaming real (<1s)
- **Desventajas:** Precisión media, menos flexible

### **Opción B: Cloud + Máxima Precisión** 💰 Premium
- **Primary:** OpenAI Whisper API
- **Fallback:** Google Cloud STT
- **Ventajas:** Mejor precisión, streaming real, latencia baja
- **Desventajas:** Costo ($0.02 o $0.006/min)

### **Opción C: Híbrida** ⚖️ Balanceada
- **Rápida:** Silero STT para comandos
- **Completa:** Whisper-cpp para transcripción larga
- **Premium:** OpenAI si precisión crítica
- **Ventajas:** Flexibilidad, optimización por tipo
- **Desventajas:** Más complejidad

### **Opción D: Solo Local Mejorado** 🚀 Alternativa
- Reemplazar Whisper-cpp por Silero STT
- Streaming verdadero (<1s)
- Cero costo
- Precisión suficiente para chatbot

---

## Plan de Pruebas Propuesto

### Fase 1: Evaluar Silero STT (Gratis, Local)
```
Objetivo: Probar streaming nativo con latencia <1s
Tiempo: 2-3 horas
Entregable: test-silero-stt.js + benchmark
```

### Fase 2: Evaluar OpenAI Whisper API (Cloud, Premium)
```
Objetivo: Comparar precision vs latencia vs costo
Tiempo: 1-2 horas
Entregable: test-openai-stt.js + cost calculator
```

### Fase 3: Evaluar Vosk STT (Ultra-rápido)
```
Objetivo: Probar alternativa ultra-baja latencia
Tiempo: 1-2 horas
Entregable: test-vosk-stt.js + comparison
```

### Fase 4: Comparar y Decidir
```
Objetivo: Benchmark completo de las 3 opciones
Métricas: Latencia, precisión, CPU/RAM, costo
Entregable: Decisión final y plan de integración
```

---

## Decisión Propuesta

**Recomendación:** Implementar **Silero STT** como solución principal

**Razones:**
1. ✅ Streaming verdadero (<1s latencia)
2. ✅ Local y gratuito (sin costos)
3. ✅ Español bien soportado
4. ✅ Bajo consumo de recursos (~50MB)
5. ✅ Precision suficiente para chatbot
6. ⚠️ Fallback a Whisper-cpp si precisión insuficiente

**Próximos pasos:**
1. Implementar provider Silero STT
2. Benchmarkear vs Whisper-cpp actual
3. Decidir si vale la pena cambiar o mantener ambos
4. Considerar OpenAI como opción premium futura

---

## Notas Técnicas

### Integración de Silero STT
- Ya tenemos Silero VAD en producción (en `voice/silero.js`)
- Reutilizar infraestructura existente
- Agregar provider en `stt/factory.js`
- Actualizar `config.toml` con opciones Silero

### Integración de OpenAI Whisper API
- Requiere API key
- Usar SDK oficial de OpenAI
- Implementar fallback a whisper-cpp local

### Consideraciones de Producción
- Rate limiting: Implementar queue si muchos usuarios
- Caching: Cachear transcripciones idénticas
- Fallback: Múltiples proveedores con failover automático
- Monitoreo: Registrar latencia y precisión por usuario

---

## Votación / Decisión

**¿Cuál es tu preferencia?**

- [ ] A. Local + Máxima Privacidad (Silero STT)
- [ ] B. Cloud + Máxima Precisión (OpenAI Whisper)
- [ ] C. Híbrida (Silero + Whisper-cpp + OpenAI)
- [ ] D. Solo Local Mejorado (Silero STT)
- [ ] E. Mantener Whisper-cpp actual + Evaluar otros después

**Selecciona una opción y continuamos con la implementación.**
