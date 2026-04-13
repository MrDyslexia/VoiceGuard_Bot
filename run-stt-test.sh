#!/bin/bash

#
# Script de Prueba: STT Whisper.cpp
#
# Prueba la integración de Whisper.cpp con Discord
# Conecta al canal de voz y transcribe lo que hablan los usuarios
#
# Uso:
#   ./run-stt-test.sh [segundos] [verbose]
#   ./run-stt-test.sh          # 10 segundos, sin verbose
#   ./run-stt-test.sh 20       # 20 segundos
#   ./run-stt-test.sh 15 true  # 15 segundos con verbose (debug)
#

set -e

SEGUNDOS="${1:-10}"
VERBOSE="${2:-false}"

echo ""
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║                  Test de STT Whisper.cpp                       ║"
echo "║                   Duración: $SEGUNDOS segundos                          ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# Verificar que .env existe
if [ ! -f .env ]; then
    echo "❌ .env no encontrado"
    echo ""
    echo "Crea .env con:"
    echo "  DISCORD_BOT_TOKEN=tu_token_aqui"
    echo "  GUILD_ID=tu_guild_id"
    echo "  CHANNEL_ID=tu_channel_id"
    exit 1
fi

# Verificar que node_modules existe
if [ ! -d node_modules ]; then
    echo "⚠️  node_modules no encontrado, instalando dependencias..."
    npm install
fi

# Verificar que Whisper.cpp está corriendo
echo "🔍 Verificando Whisper.cpp server..."
if ! curl -s http://localhost:8000/health > /dev/null 2>&1; then
    echo ""
    echo "❌ Whisper.cpp server no está respondiendo en puerto 8000"
    echo ""
    echo "Asegúrate de ejecutar en otra terminal:"
    echo "  /opt/whisper-cpp/start-server.sh"
    echo ""
    exit 1
fi
echo "✓ Whisper.cpp server respondiendo"
echo ""

# Ejecutar test
node test-stt.js "$SEGUNDOS" "$VERBOSE"
