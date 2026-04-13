# 🧪 Script de Prueba: STT Whisper.cpp

## Descripción

Este script prueba la integración de **Whisper.cpp STT** con Discord.

**Funcionamiento:**
1. Se conecta al canal de voz especificado en `.env`
2. Escucha a los usuarios durante X segundos (por defecto 10s)
3. Captura el audio de cada usuario
4. Transcribe usando Whisper.cpp
5. Muestra el resultado en consola

---

## Uso

### Opción 1: Script Shell (Recomendado)

```bash
# Duración por defecto (10 segundos)
./run-stt-test.sh

# Especificar duración (en segundos)
./run-stt-test.sh 20

# Con modo verbose (debug)
./run-stt-test.sh 15 true
```

### Opción 2: Node.js Directo

```bash
# 10 segundos
node test-stt.js

# 20 segundos
node test-stt.js 20

# 15 segundos con debug
node test-stt.js 15 true
```

---

## Requisitos Previos

### 1. Variables de Entorno (.env)

Crea o verifica archivo `.env`:

```bash
# .env
DISCORD_BOT_TOKEN=tu_token_aqui
GUILD_ID=tu_guild_id
CHANNEL_ID=tu_canal_voz_id
```

**Cómo obtener los IDs:**

1. **DISCORD_BOT_TOKEN**: Crear bot en Discord Developer Portal
   - https://discord.com/developers/applications
   - Copiar token de Bot

2. **GUILD_ID**: ID del servidor Discord
   - Haz clic derecho en el servidor → "Copiar ID del servidor"
   - O mira la URL: `discord.com/channels/[GUILD_ID]/`

3. **CHANNEL_ID**: ID del canal de voz
   - Haz clic derecho en el canal → "Copiar ID del canal"

### 2. Whisper.cpp Server Ejecutándose

**En otra terminal:**

```bash
/opt/whisper-cpp/start-server.sh

# Salida esperada:
# whisper server listening at http://127.0.0.1:8000
```

Si no está instalado aún:

```bash
cd /home/services/voiceguard_bot
./install-whisper-cpp.sh
```

### 3. Dependencias Node.js

```bash
npm install
```

---

## Ejecución Paso a Paso

### Preparación

```bash
# 1. Terminal 1: Iniciar Whisper.cpp server
/opt/whisper-cpp/start-server.sh

# Esperar a que muestre:
# whisper server listening at http://127.0.0.1:8000
```

```bash
# 2. Terminal 2: Ir al directorio del bot
cd /home/services/voiceguard_bot

# Verificar .env está configurado
cat .env | grep -E "DISCORD_BOT_TOKEN|GUILD_ID|CHANNEL_ID"
```

### Ejecutar Test

```bash
# 3. Terminal 2: Ejecutar test
./run-stt-test.sh 10

# Salida esperada:
# ╔════════════════════════════════════════════════════════════════╗
# ║                  Test de STT Whisper.cpp                       ║
# ║                   Duración: 10 segundos                        ║
# ╚════════════════════════════════════════════════════════════════╝
```

```bash
# 4. Conectarte a Discord y habla en el canal
# El bot está escuchando durante 10 segundos
```

```bash
# 5. El script mostrará las transcripciones
# ✓ Transcripción de Usuario:
#   "Hola bot, ¿cómo estás?"
```

---

## Ejemplo de Sesión Completa

### Terminal 1: Whisper.cpp Server

```bash
$ /opt/whisper-cpp/start-server.sh
🎙️  Iniciando Whisper.cpp Server
   Host: 127.0.0.1
   Puerto: 8000
   Modelo: /opt/whisper-cpp/models/ggml-base.bin
   Threads: 4
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
whisper model load: loading model
...
whisper server listening at http://127.0.0.1:8000
```

### Terminal 2: Test STT

```bash
$ ./run-stt-test.sh 10

╔════════════════════════════════════════════════════════════════╗
║                  Test de STT Whisper.cpp                       ║
║                   Duración: 10 segundos                        ║
╚════════════════════════════════════════════════════════════════╝

🔍 Verificando Whisper.cpp server...
✓ Whisper.cpp server respondiendo

[12:34:56] [INFO] 🎙️  Test de STT Whisper.cpp
[12:34:56] [INFO] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
[12:34:56] [INFO] Duración de captura: 10 segundos
[12:34:56] [INFO] GUILD_ID: 1485444094481404067
[12:34:56] [INFO] CHANNEL_ID: 1485831348403830995
[12:34:56] [INFO]
[12:34:56] [INFO] Proveedor STT: whisper-cpp
[12:34:56] [SUCCESS] ✓ Bot conectado a Discord
[12:34:57] [SUCCESS] ✓ Canal de voz encontrado: general
[12:34:57] [INFO]
[12:34:57] [INFO] Uniéndose al canal...
[12:34:58] [SUCCESS] ✓ Unido al canal de voz
[12:34:58] [INFO]
[12:34:58] [INFO] 🎤 Escuchando...
[12:34:58] [INFO] Duración: 10 segundos
[12:34:58] [INFO] Habla en el canal de voz ahora:
[12:34:58] [INFO] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
[12:34:58] [INFO]
[12:34:59] [INFO] usuario123 empezó a hablar
[12:35:05] [INFO]
[12:35:08] [INFO] ⏱️  Captura completada (10.0s)
[12:35:08] [INFO]
[12:35:08] [SUCCESS] ✓ Audio capturado de 1 usuario(s)
[12:35:08] [INFO]
[12:35:08] [INFO] 🔄 Transcribiendo audio...
[12:35:10] [STT/whisper-cpp] elapsed=1523ms → "Hola bot cómo estás"
[12:35:10] [INFO]
[12:35:10] [SUCCESS] ✓ Transcripción de usuario123:
[12:35:10] [INFO]   "Hola bot cómo estás"
[12:35:10] [INFO]
[12:35:10] [SUCCESS] ✓ Test completado exitosamente
[12:35:10] [INFO]
[12:35:10] [INFO] Desconectando...
```

---

## Troubleshooting

### "ECONNREFUSED: Connection refused"

```
❌ No se puede conectar a Whisper.cpp server
Asegúrate de ejecutar:
  /opt/whisper-cpp/start-server.sh
```

**Solución:**
```bash
# Terminal 1:
/opt/whisper-cpp/start-server.sh

# Verificar que está escuchando:
curl http://localhost:8000/health
# Debe responder algo
```

### "Servidor [GUILD_ID] no encontrado"

```
❌ Error en el test: Servidor 1234567890 no encontrado
```

**Solución:**
- Verifica que el GUILD_ID en `.env` es correcto
- Obtén el ID: haz clic derecho en servidor → "Copiar ID del servidor"
- Asegúrate de que el bot está en ese servidor

### "Canal [CHANNEL_ID] no encontrado"

```
❌ Error en el test: Canal 9876543210 no encontrado
```

**Solución:**
- Verifica CHANNEL_ID en `.env`
- Obtén el ID: haz clic derecho en canal → "Copiar ID del canal"
- Asegúrate de que es un **canal de voz**, no de texto

### "El canal no es un canal de voz"

**Solución:**
- Verifica que CHANNEL_ID apunta a un **canal de voz**
- Los canales de voz tienen un icono de micrófono 🎤
- Los canales de texto tienen un icono de # 

### "No se capturó audio de usuarios"

```
⚠️  No se capturó audio de usuarios
```

**Soluciones:**
1. Verifica que estás hablando en el canal de voz
2. El micrófono debe estar **activo** durante la captura
3. El bot necesita permisos:
   - "Conectar" en el canal de voz
   - "Escuchar" en el servidor
4. Aumenta la duración: `./run-stt-test.sh 20`

### "Timeout" en Whisper.cpp

```
⏱️ Timeout (30000ms) transcribiendo audio
```

**Soluciones:**
1. Aumentar timeout en `config.toml`:
   ```toml
   [stt.whisper_cpp]
   timeout = 60000   # 60 segundos
   ```

2. Verificar que Whisper.cpp no está sobrecargado
3. Usar modelo más rápido: cambiar `ggml-base.bin` a `ggml-tiny.bin`

---

## Modos de Ejecución

### Modo Normal (Recomendado)

```bash
./run-stt-test.sh 10
```

- Salida concisa y limpia
- Solo muestra información importante
- Ideal para testing rápido

### Modo Verbose (Debug)

```bash
./run-stt-test.sh 10 true
```

- Salida detallada con timestamps
- Incluye información de debug (DEBUG)
- Ideal para diagnóstico de problemas

---

## Archivo: test-stt.js

### Estructura

```javascript
// 1. Configuración inicial
// - Parsear argumentos
// - Validar variables de entorno

// 2. Cargar proveedor STT
// - Inicializar Whisper.cpp

// 3. Conectarse a Discord
// - Crear cliente Dysnomia
// - Esperar ready

// 4. Unirse a canal de voz
// - Obtener referencia al canal
// - Conectar al canal

// 5. Capturar audio
// - Escuchar a usuarios
// - Acumular buffers de audio

// 6. Transcribir
// - Procesar cada usuario
// - Mostrar resultados

// 7. Limpiar y salir
// - Desconectar del canal
// - Cerrar conexión bot
```

### Flujo de Eventos

```
bot.ready
    ↓
Obtener canal de voz
    ↓
Conectar a canal
    ↓
captureAudio()
    ├─ Escuchar userSpeaking por X segundos
    ├─ Acumular audio por usuario
    └─ Transcribir cada usuario
        ↓
    Mostrar resultados
        ↓
    Desconectar y salir
```

---

## Configuración Avanzada

### Cambiar Proveedor STT

Para probar con diferente proveedor, edita `config.toml`:

```toml
# Whisper.cpp (recomendado)
[stt]
provider = "whisper-cpp"

[stt.whisper_cpp]
url = "http://localhost:8000"
language = "es"
timeout = 30000
```

```toml
# OpenAI Whisper
[stt]
provider = "openai-whisper"

[stt.openai_whisper]
api_key = "sk-..."
model = "whisper-1"
```

### Cambiar Idioma

```toml
[stt.whisper_cpp]
language = "es"   # Español (por defecto)
language = "en"   # Inglés
language = "fr"   # Francés
# ... 99+ idiomas soportados
```

### Aumentar Timeout

```toml
[stt.whisper_cpp]
timeout = 60000   # 60 segundos en lugar de 30
```

---

## Integración Continua

### Test Automático

Para ejecutar test automáticamente:

```bash
# En CI/CD pipeline
./run-stt-test.sh 5

# Exitoso si devuelve exit code 0
echo $?  # 0 = éxito
```

### Monitoreo

Para probar regularmente:

```bash
# Ejecutar cada 5 minutos
*/5 * * * * cd /home/services/voiceguard_bot && ./run-stt-test.sh 10 >> logs/stt-test.log 2>&1
```

---

## Referencia Rápida

```bash
# Verificar Whisper.cpp
curl http://localhost:8000/health

# Ver logs del servidor
sudo journalctl -u whisper-cpp -f

# Ejecutar con 20 segundos
./run-stt-test.sh 20

# Ejecutar con debug
./run-stt-test.sh 10 true

# Ver archivos generados
ls -la test-stt.js run-stt-test.sh
```

---

## FAQ

**P: ¿Puedo cambiar la duración de captura?**

R: Sí, el primer argumento:
```bash
./run-stt-test.sh 30    # 30 segundos
```

**P: ¿Qué pasa si no hablo durante la captura?**

R: El script mostrará:
```
⚠️  No se capturó audio de usuarios
```
Y sugerirá verificar micrófono y permisos.

**P: ¿Puedo usar otro servidor Whisper.cpp?**

R: Sí, edita `config.toml`:
```toml
[stt.whisper_cpp]
url = "http://otro-host:8000"
```

**P: ¿Cómo veo más información de debug?**

R: Usa modo verbose:
```bash
./run-stt-test.sh 10 true
```

---

**Versión:** 1.0  
**Última actualización:** Abril 2026  
**Status:** Production-ready ✅
