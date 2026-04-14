# 🚀 EMPEZAR AQUÍ - Prueba Vosk STT

## Versión Corta (Haz esto primero)

```bash
# 1. Verificar que todo está listo (1 minuto)
node test-guide.js

# 2. Test del provider STT (3 minutos)
node test-vosk.js --verbose

# Resultado esperado: 3 PASS tests
```

Si ambos comandos pasan ✅, el proveedor está funcionando correctamente.

---

## Versión Completa (Prueba en Discord)

### Prerequisitos
- Bot de Discord invitado al servidor
- `.env` con DISCORD_BOT_TOKEN
- Ollama corriendo (para LLM)
- Vosk descargado (ya existe en `models/vosk-model-es-0.42/`)

### Pasos

#### 1. Iniciar el Bot
```bash
npm run dev
```

Espera a ver:
```
[VoskSTT] Servidor Python listo
✓ Bot listo
```

#### 2. En Discord
```
/join #voz
```
(reemplaza `#voz` con tu canal de voz)

#### 3. Hablar
```
"Hola bot, ¿qué hora es?"
```

#### 4. Ver Logs
Deberías ver en la terminal:
```
[VAD] speechEnd userID=123456 duration=2500ms
[VoskServer] Final result: "hola bot qué hora es"
[Pipeline] Latencia STT+LLM: 850ms
[Pipeline] Latencia total (utterance→audio): 1200ms
```

**¡El bot responde en voz en <2 segundos!** ✅

---

## Archivos de Prueba

| Archivo | Propósito | Tiempo |
|---------|-----------|--------|
| `test-guide.js` | Validar ambiente | 1 min |
| `test-vosk.js` | Test del provider | 3 min |
| `TESTING_VOSK.md` | Guía completa | Referencia |
| `PRUEBAS_RAPIDAS.txt` | Quick reference | Referencia |

---

## Qué Esperar

### Latencias
- **STT (Vosk)**: 200-400ms ✅ (antes: 3-10s)
- **Total (speech→audio)**: 1200-1800ms ✅

### Logs Clave
- `[VoskSTT] Servidor Python listo` = ✅ Vosk cargado
- `[Pipeline] Latencia STT+LLM: Xms` = ✅ Tiempo de procesamiento
- `[Pipeline] Latencia total: Xms` = ✅ Tiempo total

### Problemas Comunes

**"VoskSTT server no está listo"**
```bash
ls -lh models/vosk-model-es-0.42/
# Debe mostrar ~2.3GB
```

**Latencia >2 segundos**
```
En config.toml: cambiar enable_rescoring = false
(si es true, estás usando rescoring de 800ms)
```

**Sin transcripción**
```bash
npm run dev 2>&1 | grep VAD
# Verifica que VAD detecta voz
```

---

## Cambios Realizados

- ✅ Nuevo proveedor STT: `stt/vosk.js`
- ✅ Servidor Python: `stt/vosk_server.py`
- ✅ Configuración: `config.toml` (provider = "vosk")
- ✅ Tests: `test-vosk.js`, `test-guide.js`
- ✅ Documentación: `TESTING_VOSK.md`, `PRUEBAS_RAPIDAS.txt`

---

## Próximos Pasos

1. ✅ Ejecuta: `node test-vosk.js --verbose`
2. ✅ Verifica los tests pasen
3. ✅ Prueba en Discord: `npm run dev`
4. ✅ Monitorea latencias en logs

---

## Soporte

Documentación completa: Ver `TESTING_VOSK.md`

Quick reference: Ver `PRUEBAS_RAPIDAS.txt`

Implementación: Ver `stt/vosk.js` y `stt/vosk_server.py`
