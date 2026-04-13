# 🎙️ Guía de Instalación: Whisper.cpp STT Server

## 📋 Descripción

Este documento explica cómo instalar, configurar y ejecutar **Whisper.cpp** como servidor STT local para VoiceGuard Bot.

**Whisper.cpp** es una implementación en C/C++ del modelo Whisper de OpenAI que ofrece:
- ✅ Transcripción **100% local** (sin cloud)
- ✅ **388MB de memoria** (modelo base)
- ✅ **Soporte multiidioma** (99+ idiomas)
- ✅ **Altamente eficiente** (CPU-optimizado, GPU-acelerado disponible)
- ✅ **Sin dependencias externas** (Python, Node.js, etc.)
- ✅ **Totalmente offline** (sin conexión a internet requerida)

---

## ⚙️ Requisitos Previos

### Sistema Operativo
- ✅ Linux (Fedora, Ubuntu, Debian, etc.)
- ✅ macOS (Intel/Apple Silicon)
- ✅ Windows (WSL2 o MSVC)

### Herramientas Necesarias
```bash
# En Fedora
sudo dnf install git cmake make gcc g++ openblas-devel

# En Ubuntu/Debian
sudo apt-get install git cmake make gcc g++ libopenblas-dev

# Verificar instalación
cmake --version && gcc --version && git --version
```

### Espacio en Disco
- **Modelo base**: 142 MB
- **Compilación**: ~500 MB (temporal)
- **Total recomendado**: 1 GB

---

## 📦 Instalación

### Paso 1: Clonar y Compilar Whisper.cpp

```bash
# Clonar repositorio
git clone https://github.com/ggml-org/whisper.cpp.git
cd whisper.cpp

# Compilar en modo Release (optimizado)
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j$(nproc) --config Release

# Esperar... (5-15 minutos según tu CPU)
```

### Paso 2: Descargar Modelo Base

```bash
# Descargar modelo "base" (142MB, multiidioma)
bash models/download-ggml-model.sh base

# El archivo se guarda en: models/ggml-base.bin
ls -lh models/ggml-base.bin
```

### Paso 3: Instalar en /opt/whisper-cpp

```bash
# Crear directorio de instalación
sudo mkdir -p /opt/whisper-cpp/{bin,models}

# Copiar binarios compilados
sudo cp build/bin/whisper-server /opt/whisper-cpp/bin/
sudo cp build/bin/whisper-cli /opt/whisper-cpp/bin/
sudo chmod +x /opt/whisper-cpp/bin/*

# Copiar modelo
sudo cp models/ggml-base.bin /opt/whisper-cpp/models/

# Verificar instalación
ls -lh /opt/whisper-cpp/{bin,models}/
```

### Paso 4: Crear Script de Inicio

**Opción A: Manual (recomendado para testing)**

```bash
# Crear script
cat > /opt/whisper-cpp/start-server.sh << 'EOF'
#!/bin/bash
/opt/whisper-cpp/bin/whisper-server \
    -m /opt/whisper-cpp/models/ggml-base.bin \
    --host 127.0.0.1 \
    --port 8000 \
    -t 4
EOF

chmod +x /opt/whisper-cpp/start-server.sh

# Ejecutar
/opt/whisper-cpp/start-server.sh
```

**Opción B: Systemd Service (recomendado para producción)**

```bash
# Crear archivo de servicio
sudo cat > /etc/systemd/system/whisper-cpp.service << 'EOF'
[Unit]
Description=Whisper.cpp STT Server
After=network.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=root
ExecStart=/opt/whisper-cpp/bin/whisper-server \
    -m /opt/whisper-cpp/models/ggml-base.bin \
    --host 127.0.0.1 \
    --port 8000 \
    -t 4
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

# Habilitar y iniciar
sudo systemctl daemon-reload
sudo systemctl enable whisper-cpp
sudo systemctl start whisper-cpp

# Verificar estado
sudo systemctl status whisper-cpp
sudo journalctl -u whisper-cpp -f
```

---

## 🚀 Uso

### Iniciar el Servidor

**Opción 1: Manual**
```bash
/opt/whisper-cpp/start-server.sh

# Salida esperada:
# whisper server listening at http://127.0.0.1:8000
```

**Opción 2: Via Systemd**
```bash
sudo systemctl start whisper-cpp
sudo systemctl status whisper-cpp
```

### Verificar que Funciona

```bash
# Test: crear archivo WAV de prueba
ffmpeg -f lavfi -i sine=f=440:d=2 -q:a 9 -acodec libmp3lame test.mp3
ffmpeg -i test.mp3 -ar 16000 -ac 1 -c:a pcm_s16le test.wav

# Transcribir (directo con CLI)
/opt/whisper-cpp/bin/whisper-cli -m /opt/whisper-cpp/models/ggml-base.bin -f test.wav

# Transcribir via API HTTP
curl -X POST -F "audio=@test.wav" \
  "http://localhost:8000/inference?language=es&translate=false"

# Respuesta esperada:
# {"result":"el contenido de audio..."}
```

### Configurar VoiceGuard Bot

**En config.toml:**
```toml
[stt]
provider = "whisper-cpp"

[stt.whisper_cpp]
url = "http://localhost:8000"
language = "es"
timeout = 30000   # 30 segundos
```

**Iniciar bot:**
```bash
cd /home/services/voiceguard_bot
npm start

# Verificar logs:
# [STT/whisper-cpp] Iniciado
#   - URL: http://localhost:8000
#   - Idioma: es
```

---

## 🎯 Configuraciones Recomendadas

### Para Laptop/PC Moderno (Recomendado)

```bash
# Script: /opt/whisper-cpp/start-server.sh
/opt/whisper-cpp/bin/whisper-server \
    -m /opt/whisper-cpp/models/ggml-base.bin \
    --host 127.0.0.1 \
    --port 8000 \
    -t 4
```

- **Modelo**: base (142 MB, multiidioma)
- **Threads**: 4 (ajustar según tu CPU: `nproc`)
- **Memoria**: ~388 MB
- **Latencia**: 3-8 segundos por utterance

### Para Producción / Servidor Poderoso

```bash
# Instalar modelo "small" (más preciso, más lento)
bash models/download-ggml-model.sh small
sudo cp models/ggml-small.bin /opt/whisper-cpp/models/

# Script mejorado
/opt/whisper-cpp/bin/whisper-server \
    -m /opt/whisper-cpp/models/ggml-small.bin \
    --host 0.0.0.0 \
    --port 8000 \
    -t 8 \
    --gpu device-0  # Si tienes GPU NVIDIA/AMD
```

### Para Raspberry Pi / Edge Device

```bash
# Instalar modelo "tiny" (más rápido, menos preciso)
bash models/download-ggml-model.sh tiny
sudo cp models/ggml-tiny.bin /opt/whisper-cpp/models/

# Script minimalista
/opt/whisper-cpp/bin/whisper-server \
    -m /opt/whisper-cpp/models/ggml-tiny.bin \
    --host 127.0.0.1 \
    --port 8000 \
    -t 2
```

---

## 📊 Comparativa de Modelos

| Modelo | Disk | Mem | Latencia | Precisión |
|--------|------|-----|----------|-----------|
| **tiny** | 75 MB | 273 MB | ⚡ 1-2s | ⭐⭐ |
| **base** | 142 MB | 388 MB | ⚡⚡ 3-8s | ⭐⭐⭐ |
| **small** | 466 MB | 852 MB | ⚡⚡ 8-20s | ⭐⭐⭐⭐ |
| **medium** | 1.5 GB | 2.1 GB | ⚡ 30-60s | ⭐⭐⭐⭐⭐ |
| **large** | 2.9 GB | 3.9 GB | 🐌 60-120s | ⭐⭐⭐⭐⭐ |

**Recomendación**: **base** (mejor balance latencia/precisión)

---

## 🔧 Troubleshooting

### Error: "Connection refused"

```
[STT/whisper-cpp] ❌ No se puede conectar a http://localhost:8000
```

**Solución:**
```bash
# 1. Verificar que el servidor está ejecutándose
sudo systemctl status whisper-cpp

# 2. Iniciar si no está ejecutándose
sudo systemctl start whisper-cpp

# 3. Ver logs
sudo journalctl -u whisper-cpp -n 50 -f

# 4. Probar manualmente
curl http://localhost:8000/health

# 5. Si el puerto está en uso
sudo lsof -i :8000
```

### Error: "Timeout"

```
[STT/whisper-cpp] ⏱️ Timeout (30000ms) transcribiendo audio
```

**Soluciones:**
1. Aumentar timeout en config.toml: `timeout = 60000`
2. Usar modelo más pequeño: `base` → `tiny`
3. Verificar CPU: `top`, `htop`
4. Aumentar threads en script: `-t 8`

### Memoria insuficiente

```bash
# Ver consumo actual
ps aux | grep whisper-server

# Soluciones:
# 1. Usar modelo pequeño (tiny/base en lugar de medium/large)
# 2. Aumentar swap
# 3. Usar cuantización (instrucciones en README de whisper.cpp)
```

### Bajo rendimiento

```bash
# Verificar que el server está usando múltiples threads
/opt/whisper-cpp/bin/whisper-server -m models/ggml-base.bin -t 8

# Ver logs de timings:
# whisper_print_timings: encode time = XXX ms
# Si es > 10000ms, considerar modelo más pequeño
```

---

## 📝 Cambiar Idioma

Para cambiar el idioma de transcripción:

**En config.toml:**
```toml
[stt.whisper_cpp]
url = "http://localhost:8000"
language = "es"  # Cambiar: "en", "fr", "de", etc.
```

**Códigos de idioma soportados:**
- `es` - Español
- `en` - Inglés
- `fr` - Francés
- `de` - Alemán
- `it` - Italiano
- `pt` - Portugués
- `ru` - Ruso
- `zh` - Chino
- [... 90+ idiomas más](https://github.com/ggml-org/whisper.cpp)

---

## 🔌 API HTTP (Referencia)

### Endpoint: `/inference`

**Request:**
```bash
curl -X POST -F "audio=@audio.wav" \
  "http://localhost:8000/inference?language=es&translate=false"
```

**Parámetros:**
- `language` - Código de idioma (es, en, fr, etc.)
- `translate` - Traducir a inglés (true/false)

**Response:**
```json
{
  "result": "texto transcrito aquí"
}
```

### Endpoint: `/health` (Opcional)

```bash
curl http://localhost:8000/health

# Respuesta:
# {"status":"ok"}
```

---

## 🚀 Próximos Pasos

1. **Compilar e instalar Whisper.cpp** (secciones 1-3)
2. **Crear script de inicio** (sección 4)
3. **Configurar VoiceGuard Bot** (config.toml)
4. **Iniciar servidor**: `sudo systemctl start whisper-cpp`
5. **Iniciar bot**: `npm start`
6. **Probar en Discord**: `/vc join` en canal de voz

---

## 📚 Referencias

- **Whisper.cpp GitHub**: https://github.com/ggml-org/whisper.cpp
- **OpenAI Whisper**: https://openai.com/research/whisper
- **VoiceGuard Bot**: `/home/services/voiceguard_bot`

---

## 💡 Preguntas Frecuentes

**P: ¿Puedo usar Whisper.cpp con GPU?**

R: Sí, pero requiere compilación especial:
```bash
# NVIDIA (CUDA)
cmake -B build -DGGML_CUDA=1
cmake --build build -j

# AMD (HIP)
cmake -B build -DGGML_HIP=1
cmake --build build -j
```

**P: ¿Es necesario Python?**

R: No. Whisper.cpp es C/C++ puro. No requiere Python, Node.js, o dependencias externas.

**P: ¿Cuál es el modelo recomendado?**

R: **base** es el balance óptimo entre latencia (3-8s) y precisión. Para casos especiales:
- Precisión máxima → **small/medium**
- Velocidad máxima → **tiny**
- Balance → **base** ✅

**P: ¿Puedo usar Speaches o OpenAI Whisper en lugar de Whisper.cpp?**

R: Sí, solo cambia en `config.toml`:
```toml
provider = "speaches"      # Faster-Whisper (requiere servidor Python)
provider = "openai-whisper" # API cloud (requiere key, pago)
```

---

**Última actualización**: Abril 2026
**Versión Whisper.cpp**: v1.8.1
**Versión VoiceGuard**: v0.2.0
