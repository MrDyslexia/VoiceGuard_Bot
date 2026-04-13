#!/bin/bash
#
# Script de instalación automática de Whisper.cpp para VoiceGuard Bot
#
# Uso:
#   chmod +x install-whisper-cpp.sh
#   ./install-whisper-cpp.sh
#
# Este script:
# 1. Verifica requisitos previos
# 2. Clona y compila whisper.cpp
# 3. Descarga modelo base
# 4. Instala en /opt/whisper-cpp
# 5. Crea servicio systemd (opcional)
#

set -e

# Colores
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Funciones
print_header() {
    echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${GREEN}🎙️  $1${NC}"
    echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
}

print_step() {
    echo -e "${YELLOW}▶ $1${NC}"
}

print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

# Verificar requisitos
print_header "Verificando Requisitos"

# git
if ! command -v git &> /dev/null; then
    print_error "git no instalado"
    exit 1
fi
print_success "git encontrado"

# cmake
if ! command -v cmake &> /dev/null; then
    print_error "cmake no instalado"
    exit 1
fi
print_success "cmake encontrado ($(cmake --version | head -1))"

# make
if ! command -v make &> /dev/null; then
    print_error "make no instalado"
    exit 1
fi
print_success "make encontrado"

# gcc
if ! command -v gcc &> /dev/null; then
    print_error "gcc no instalado"
    exit 1
fi
print_success "gcc encontrado ($(gcc --version | head -1))"

# Verificar espacio en disco
print_step "Verificando espacio en disco..."
TEMP_USAGE=$(du -sh /tmp 2>/dev/null | cut -f1 || echo "desconocido")
echo "  Uso de /tmp: $TEMP_USAGE"

# Clonar y compilar
print_header "Compilando Whisper.cpp"

WORK_DIR=$(mktemp -d)
echo "  Directorio de trabajo: $WORK_DIR"

print_step "Clonando repositorio..."
cd "$WORK_DIR"
git clone https://github.com/ggml-org/whisper.cpp.git -q
cd whisper.cpp
print_success "Repositorio clonado"

print_step "Compilando (esto puede tomar 5-15 minutos)..."
cmake -B build -DCMAKE_BUILD_TYPE=Release -q
cmake --build build -j$(nproc) --config Release -q
print_success "Compilación completada"

# Descargar modelo
print_header "Descargando Modelo"

print_step "Descargando modelo base (142 MB)..."
bash models/download-ggml-model.sh base -q 2>&1 | grep -i "saved\|error" || true
print_success "Modelo descargado"

# Instalar
print_header "Instalando en /opt/whisper-cpp"

print_step "Creando directorios..."
sudo mkdir -p /opt/whisper-cpp/{bin,models}
print_success "Directorios creados"

print_step "Copiando binarios..."
sudo cp "$WORK_DIR/whisper.cpp/build/bin/whisper-server" /opt/whisper-cpp/bin/
sudo cp "$WORK_DIR/whisper.cpp/build/bin/whisper-cli" /opt/whisper-cpp/bin/
sudo chmod +x /opt/whisper-cpp/bin/*
print_success "Binarios instalados"

print_step "Copiando modelo..."
sudo cp "$WORK_DIR/whisper.cpp/models/ggml-base.bin" /opt/whisper-cpp/models/
print_success "Modelo instalado"

# Crear script de inicio
print_header "Creando Script de Inicio"

print_step "Creando /opt/whisper-cpp/start-server.sh..."
sudo tee /opt/whisper-cpp/start-server.sh > /dev/null << 'SCRIPT'
#!/bin/bash

MODEL_PATH="${1:-/opt/whisper-cpp/models/ggml-base.bin}"
HOST="${2:-127.0.0.1}"
PORT="${3:-8000}"
THREADS="${4:-4}"

if [ ! -f "$MODEL_PATH" ]; then
    echo "❌ Modelo no encontrado en: $MODEL_PATH"
    exit 1
fi

echo "🎙️  Iniciando Whisper.cpp Server"
echo "   Host: $HOST"
echo "   Puerto: $PORT"
echo "   Modelo: $MODEL_PATH"
echo "   Threads: $THREADS"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

exec /opt/whisper-cpp/bin/whisper-server \
    -m "$MODEL_PATH" \
    --host "$HOST" \
    --port "$PORT" \
    -t "$THREADS"
SCRIPT
sudo chmod +x /opt/whisper-cpp/start-server.sh
print_success "Script creado"

# Systemd service (opcional)
print_header "Setup Systemd (Opcional)"

read -p "¿Deseas crear un servicio systemd para inicio automático? (s/n) " -n 1 -r
echo
if [[ $REPLY =~ ^[Ss]$ ]]; then
    print_step "Creando /etc/systemd/system/whisper-cpp.service..."
    sudo tee /etc/systemd/system/whisper-cpp.service > /dev/null << 'SERVICE'
[Unit]
Description=Whisper.cpp STT Server
After=network.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=root
ExecStart=/opt/whisper-cpp/bin/whisper-server -m /opt/whisper-cpp/models/ggml-base.bin --host 127.0.0.1 --port 8000 -t 4
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
SERVICE
    
    sudo systemctl daemon-reload
    print_success "Servicio creado"
    
    read -p "¿Iniciar servidor ahora? (s/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Ss]$ ]]; then
        sudo systemctl enable whisper-cpp
        sudo systemctl start whisper-cpp
        print_success "Servidor iniciado"
        
        echo -e "\nVerificando estado..."
        sleep 2
        sudo systemctl status whisper-cpp --no-pager || true
    fi
else
    echo "Servicio systemd omitido"
    echo "Para iniciar el servidor manualmente ejecuta:"
    echo "  /opt/whisper-cpp/start-server.sh"
fi

# Limpiar
print_header "Limpieza"
print_step "Eliminando directorio de compilación..."
rm -rf "$WORK_DIR"
print_success "Limpiezacompletada"

# Resumen
print_header "✓ Instalación Completada"

echo -e "${GREEN}
Whisper.cpp está instalado en: /opt/whisper-cpp

${YELLOW}Próximos pasos:${NC}

1. Iniciar el servidor:
   /opt/whisper-cpp/start-server.sh
   
   O si creaste servicio systemd:
   sudo systemctl start whisper-cpp
   sudo systemctl status whisper-cpp

2. Configurar VoiceGuard Bot:
   Edita config.toml en tu bot:
   
   [stt]
   provider = \"whisper-cpp\"
   
   [stt.whisper_cpp]
   url = \"http://localhost:8000\"
   language = \"es\"

3. Iniciar VoiceGuard Bot:
   npm start

${BLUE}Para más información:${NC}
   Ver WHISPER_CPP_SETUP.md en la raíz del proyecto
   
${BLUE}Soporte:${NC}
   GitHub: https://github.com/ggml-org/whisper.cpp
"
