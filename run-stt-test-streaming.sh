#!/bin/bash

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║       Test de STT Streaming - Escucha de 20 Segundos          ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""
echo "📋 Configuración:"
echo "   Guild ID:     $(grep GUILD_ID .env | cut -d= -f2)"
echo "   Channel ID:   $(grep CHANNEL_ID .env | cut -d= -f2)"
echo "   STT Provider: $(grep 'provider' config.toml | head -1 | cut -d= -f2 | xargs)"
echo "   Duración:     20 segundos"
echo ""
echo "🔍 Verificando Whisper.cpp server..."
if curl -s http://localhost:8000/inference -X POST -F file=@/dev/null 2>&1 | grep -q ""; then
  echo "✓ Whisper.cpp server respondiendo"
else
  echo "✗ Whisper.cpp server no responde en http://localhost:8000"
  echo "  Inicia con: /opt/whisper-cpp/start-server.sh"
  exit 1
fi

echo ""
echo "Asegúrate de que:"
echo "  1. El bot está conectado a Discord"
echo "  2. Hay usuarios en el canal de voz $(grep CHANNEL_ID .env | cut -d= -f2)"
echo "  3. Los usuarios hablan en el canal durante los próximos 20 segundos"
echo ""
echo "Iniciando test..."
echo ""

node --env-file=.env test-stt-streaming.js
