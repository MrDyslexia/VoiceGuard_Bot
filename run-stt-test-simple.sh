#!/bin/bash

#
# Script de Prueba: Test STT Simple
#
# Conecta el bot al canal de voz y transcribe durante 20 segundos
# todo lo que digan los usuarios conectados.
#
# Uso:
#   ./run-stt-test-simple.sh
#

set -e

echo ""
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║              Test de STT - Escucha de 20 Segundos             ║"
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

# Cargar variables del .env
export $(cat .env | grep -v '^#' | xargs)

if [ -z "$DISCORD_BOT_TOKEN" ]; then
    echo "❌ DISCORD_BOT_TOKEN no configurado en .env"
    exit 1
fi

if [ -z "$GUILD_ID" ]; then
    echo "❌ GUILD_ID no configurado en .env"
    exit 1
fi

if [ -z "$CHANNEL_ID" ]; then
    echo "❌ CHANNEL_ID no configurado en .env"
    exit 1
fi

# Verificar que node_modules existe
if [ ! -d node_modules ]; then
    echo "⚠️  node_modules no encontrado, instalando dependencias..."
    npm install
fi

# Detectar STT provider
STT_PROVIDER=$(grep -oP '(?<=provider = ")[^"]*' config.toml | head -1)

echo "📋 Configuración:"
echo "   Guild ID:     $GUILD_ID"
echo "   Channel ID:   $CHANNEL_ID"
echo "   STT Provider: $STT_PROVIDER"
echo "   Duración:     20 segundos"
echo ""

# Verificar disponibilidad del STT provider
case "$STT_PROVIDER" in
    "whisper-cpp")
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
        ;;
    "speaches")
        echo "🔍 Verificando Speaches server..."
        if ! curl -s http://localhost:8000/health > /dev/null 2>&1; then
            echo ""
            echo "❌ Speaches server no está respondiendo en puerto 8000"
            exit 1
        fi
        echo "✓ Speaches server respondiendo"
        ;;
    "openai-whisper")
        echo "✓ OpenAI Whisper (API)"
        ;;
esac

echo ""
echo "Asegúrate de que:"
echo "  1. El bot está conectado a Discord"
echo "  2. Hay usuarios en el canal de voz $CHANNEL_ID"
echo "  3. Los usuarios hablan en el canal durante los próximos 20 segundos"
echo ""
echo "Iniciando test..."
echo ""

# Ejecutar test
node --env-file=.env test-stt-simple.js
