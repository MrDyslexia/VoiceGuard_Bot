#!/usr/bin/env python3
"""
Vosk STT Server — Streaming speech recognition with stateful Vosk model.

Loads a Vosk model at startup and maintains per-user KaldiRecognizer instances.
Reads PCM frames from stdin as JSON, emits transcriptions as JSON to stdout.

Protocol:
  Input:  {"user_id": "12345", "pcm": "<base64-encoded PCM frames>"}
  Output: {"user_id": "12345", "partial": "texto...", "final": false}  (partial results)
          {"user_id": "12345", "text": "resultado final", "final": true}  (final result)
          {"error": "mensaje de error"}  (errors)
"""

import sys
import json
import os
import base64
import logging
from pathlib import Path

try:
    from vosk import Model, KaldiRecognizer
except ImportError:
    print(json.dumps({"error": "Vosk no está instalado. Ejecuta: pip install vosk"}), flush=True)
    sys.exit(1)

# Configuración de logging
logging.basicConfig(
    level=logging.INFO,
    format="[VoskServer] %(asctime)s - %(levelname)s - %(message)s",
    stream=sys.stderr
)
logger = logging.getLogger(__name__)

# Global state
model = None
recognizers = {}  # Map<user_id, KaldiRecognizer>


def emit_json(data):
    """Emitir JSON a stdout (protocolo con Node.js)."""
    print(json.dumps(data), flush=True)


def load_model(model_path):
    """Cargar modelo Vosk desde la ruta especificada."""
    global model
    
    if not os.path.isdir(model_path):
        raise ValueError(f"Ruta de modelo inválida: {model_path}")
    
    logger.info(f"Cargando modelo Vosk desde: {model_path}")
    model = Model(model_path)
    logger.info("Modelo Vosk cargado exitosamente")


def process_pcm_chunk(user_id, pcm_bytes):
    """
    Procesa un chunk de PCM (16-bit, 16kHz mono) para un usuario.
    Mantiene el estado del reconocedor y emite resultados parciales/finales.
    """
    global recognizers
    
    if not model:
        emit_json({"error": "Modelo no cargado"})
        return
    
    if not pcm_bytes or len(pcm_bytes) == 0:
        return
    
    # Crear o reutilizar KaldiRecognizer para este usuario
    if user_id not in recognizers:
        recognizers[user_id] = KaldiRecognizer(model, 16000)
        recognizers[user_id].SetWords(None)
        logger.debug(f"Nuevo reconocedor para user_id={user_id}")
    
    recognizer = recognizers[user_id]
    
    try:
        # Procesar el chunk de PCM
        if recognizer.AcceptWaveform(pcm_bytes):
            # speechEnd detectado — resultado final
            result_json = recognizer.Result()
            try:
                result = json.loads(result_json)
                final_text_list = result.get("result", [])
                
                # Extraer solo los campos de texto
                final_text_str = " ".join([
                    item.get("result", "") 
                    for item in final_text_list 
                    if isinstance(item, dict) and item.get("result")
                ])
            except:
                final_text_str = ""
            
            # Emitir resultado (incluso si está vacío)
            emit_json({
                "user_id": user_id,
                "text": final_text_str.strip(),
                "final": True,
                "confidence": 1.0
            })
            logger.info(f"Final result user_id={user_id}: {final_text_str.strip()}")
            
            # Reiniciar reconocedor para próximo utterance
            recognizers[user_id] = KaldiRecognizer(model, 16000)
        else:
            # Resultado parcial (no hay speechEnd aún)
            partial_json = recognizer.PartialResult()
            try:
                partial = json.loads(partial_json)
                partial_text = partial.get("partial", "")
                
                if partial_text:
                    emit_json({
                        "user_id": user_id,
                        "partial": partial_text,
                        "final": False
                    })
            except:
                pass
    except Exception as e:
        logger.error(f"Error procesando PCM para user_id={user_id}: {e}")
        emit_json({"user_id": user_id, "error": str(e)})


def handle_command(cmd):
    """
    Procesa un comando JSON del cliente Node.js.
    Soporta:
      - {"user_id": "...", "pcm": "<base64>"} — Procesar chunk PCM
      - {"user_id": "...", "reset": true} — Reiniciar reconocedor del usuario
      - {"user_id": "...", "final": true} — Obtener resultado final sin nuevo PCM
    """
    try:
        if "pcm" in cmd:
            user_id = cmd.get("user_id")
            pcm_b64 = cmd.get("pcm")
            
            if not user_id or not pcm_b64:
                emit_json({"error": "Comando PCM inválido: falta user_id o pcm"})
                return
            
            # Decodificar base64 a bytes PCM
            try:
                pcm_bytes = base64.b64decode(pcm_b64)
            except Exception as e:
                emit_json({"error": f"Error decodificando base64: {e}"})
                return
            
            process_pcm_chunk(user_id, pcm_bytes)
        
        elif cmd.get("reset"):
            user_id = cmd.get("user_id")
            if user_id and user_id in recognizers:
                del recognizers[user_id]
                logger.debug(f"Reconocedor resetteado para user_id={user_id}")
                emit_json({"user_id": user_id, "reset": True})
        
        elif cmd.get("final"):
            user_id = cmd.get("user_id")
            if user_id and user_id in recognizers:
                recognizer = recognizers[user_id]
                # Obtener resultado final del reconocedor
                final_json = recognizer.FinalResult()
                result = json.loads(final_json)
                final_text_list = result.get("result", [])
                
                # Extraer texto
                final_text_str = " ".join([
                    item.get("result", "") 
                    for item in final_text_list 
                    if isinstance(item, dict) and item.get("result")
                ])
                
                # Emitir resultado (incluso si está vacío)
                emit_json({
                    "user_id": user_id,
                    "text": final_text_str.strip(),
                    "final": True
                })
                logger.info(f"Explicit final result user_id={user_id}: {final_text_str.strip()}")
                
                # Reiniciar reconocedor
                recognizers[user_id] = KaldiRecognizer(model, 16000)
    
    except Exception as e:
        logger.error(f"Error procesando comando: {e}")
        emit_json({"error": str(e)})


def main():
    """
    Loop principal: carga el modelo y procesa comandos JSON desde stdin.
    """
    global model
    
    # Obtener ruta del modelo desde variable de entorno o argumento
    model_path = os.getenv("VOSK_MODEL_PATH")
    if not model_path and len(sys.argv) > 1:
        model_path = sys.argv[1]
    
    if not model_path:
        emit_json({"error": "VOSK_MODEL_PATH no configurado. Uso: python vosk_server.py <model_path>"})
        sys.exit(1)
    
    # Cargar modelo
    try:
        load_model(model_path)
    except Exception as e:
        emit_json({"error": f"Error cargando modelo: {e}"})
        sys.exit(1)
    
    logger.info("VoskServer iniciado. Esperando comandos por stdin...")
    emit_json({"status": "ready"})
    
    # Loop: leer líneas JSON de stdin
    try:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            
            try:
                cmd = json.loads(line)
                handle_command(cmd)
            except json.JSONDecodeError as e:
                emit_json({"error": f"JSON inválido: {e}"})
    
    except KeyboardInterrupt:
        logger.info("VoskServer terminado por SIGINT")
        sys.exit(0)
    except Exception as e:
        logger.error(f"Error en main loop: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
