# 🚀 Quick Start: Whisper.cpp STT

## ⚡ En 5 minutos

### 1. Instalar Whisper.cpp (automatizado)

```bash
cd /home/services/voiceguard_bot
chmod +x install-whisper-cpp.sh
./install-whisper-cpp.sh

# El script:
# ✓ Verifica requisitos (git, cmake, gcc)
# ✓ Clona y compila whisper.cpp
# ✓ Descarga modelo base
# ✓ Instala en /opt/whisper-cpp
# ✓ Crea servicio systemd (opcional)
```

### 2. Iniciar Servidor

**Opción A: Manual (testing)**
```bash
/opt/whisper-cpp/start-server.sh

# Salida esperada:
# whisper server listening at http://127.0.0.1:8000
```

**Opción B: Systemd (producción)**
```bash
sudo systemctl start whisper-cpp
sudo systemctl status whisper-cpp
```

### 3. Iniciar VoiceGuard Bot

```bash
cd /home/services/voiceguard_bot
npm start

# Verificar logs:
# [STT/whisper-cpp] Iniciado
#   - URL: http://localhost:8000
#   - Idioma: es
```

### 4. Probar en Discord

```
/vc join [canal-de-voz]
Habla algo: "Hola bot"
El bot responderá por voz
```

---

## 📁 Cambios Implementados

```
stt/
├── base.js                  # Clase base (sin cambios)
├── factory.js               # ✨ Agregado: case "whisper-cpp"
├── speaches.js              # (sin cambios)
├── openai_whisper.js        # (sin cambios)
└── whisper_cpp.js           # ✨ NUEVO: Proveedor Whisper.cpp

config.toml
└── [stt] provider = "whisper-cpp"  # ✨ Cambiado a whisper-cpp
└── [stt.whisper_cpp]               # ✨ NUEVA sección

Instalación
├── /opt/whisper-cpp/bin/whisper-server    # Binario compilado
├── /opt/whisper-cpp/models/ggml-base.bin  # Modelo
└── /opt/whisper-cpp/start-server.sh       # Script de inicio
```

---

## 🔧 Configuración

**config.toml:**
```toml
[stt]
provider = "whisper-cpp"

[stt.whisper_cpp]
url = "http://localhost:8000"
language = "es"
timeout = 30000
```

**Soportados:**
- `language`: es, en, fr, de, it, pt, ru, zh, ... (99+ idiomas)
- `timeout`: Millisegundos (30000 = 30 segundos)

---

## ✅ Ventajas vs Speaches/OpenAI

| Aspecto | Whisper.cpp | Speaches | OpenAI |
|---------|-------------|----------|--------|
| Local | ✅ | ❓ | ❌ |
| Sin costo | ✅ | ✅ | ❌ |
| Offline | ✅ | ❓ | ❌ |
| Rápido | ⚡⚡⚡ | ⚡⚡ | ⚡ |
| Memoria | 388MB | 600MB | Cloud |
| Setup | Fácil | Requiere servidor Python | API key |

---

## 📚 Documentación Completa

Ver: [`WHISPER_CPP_SETUP.md`](./WHISPER_CPP_SETUP.md)

- Troubleshooting
- Configuraciones avanzadas
- Cambiar modelos (tiny/base/small)
- GPU acceleration
- FAQ

---

## 🐛 Troubleshooting Rápido

**"Connection refused"**
```bash
# Verificar que el servidor está ejecutando
curl http://localhost:8000/health

# Si no está, iniciarlo
/opt/whisper-cpp/start-server.sh
```

**"Timeout"**
- Aumentar `timeout` en config.toml a 60000
- O usar modelo más rápido: `tiny` en lugar de `base`

**"Comando no encontrado: install-whisper-cpp.sh"**
```bash
chmod +x install-whisper-cpp.sh
./install-whisper-cpp.sh
```

---

## 📊 Performance

**Modelo Base (142MB):**
- Latencia: 3-8 segundos por utterance
- Memoria: ~388 MB
- Precisión: ⭐⭐⭐⭐ (muy buena)
- CPU: 4 threads

**Esperado en Discord:**
- Usuario habla
- Bot transcribe (3-8s)
- Bot procesa con LLM (1-5s)
- Bot responde por voz (2-3s)
- Total: ~10-15 segundos

---

## 🔗 Recursos

- 📖 [WHISPER_CPP_SETUP.md](./WHISPER_CPP_SETUP.md) - Guía completa
- 🔧 [install-whisper-cpp.sh](./install-whisper-cpp.sh) - Script automático
- 📝 [stt/whisper_cpp.js](./stt/whisper_cpp.js) - Código fuente
- 🌐 [Whisper.cpp GitHub](https://github.com/ggml-org/whisper.cpp)

---

**¿Necesitas ayuda?**
- Ver WHISPER_CPP_SETUP.md para troubleshooting detallado
- Verificar logs: `sudo journalctl -u whisper-cpp -f`
- Probar API directamente: `curl -X POST -F "audio=@test.wav" http://localhost:8000/inference?language=es`
