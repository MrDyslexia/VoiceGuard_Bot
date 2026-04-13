import * as ort from "onnxruntime-node";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { existsSync } from "fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODEL_PATH = join(__dirname, "../models/silero_vad_v5.onnx");

// Silero VAD v5 state shape: [2, 1, 128]
const STATE_SIZE = 2 * 1 * 128;

let _session = null;

/**
 * Inicializa la sesión ONNX de Silero VAD v5.
 * Se carga una sola vez y se comparte entre todos los usuarios.
 */
export async function initSilero() {
  if (!existsSync(MODEL_PATH)) {
    throw new Error(
      `Modelo Silero VAD no encontrado en ${MODEL_PATH}.\n` +
      `Descargarlo con:\n` +
      `  curl -L -o models/silero_vad_v5.onnx \\\n` +
      `    https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx`
    );
  }

  _session = await ort.InferenceSession.create(MODEL_PATH, {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "all",
  });

  console.log("[Silero] Modelo VAD v5 cargado");
  console.log("[Silero] Inputs:", _session.inputNames);
  console.log("[Silero] Outputs:", _session.outputNames);
  return _session;
}

/**
 * Crea un estado inicial para un usuario nuevo.
 * state shape: [2, 1, 128] — LSTM state del modelo Silero v5.
 */
export function createInitialState() {
  return new ort.Tensor("float32", new Float32Array(STATE_SIZE), [2, 1, 128]);
}

/**
 * Procesa un frame de 512 samples (Float32Array) con el modelo Silero VAD v5.
 *
 * @param {Float32Array} frame512 - Frame de exactamente 512 samples Float32 [-1, 1]
 * @param {ort.Tensor} state - Estado LSTM del usuario [2, 1, 128]
 * @returns {Promise<{ probability: number, newState: ort.Tensor }>}
 */
export async function processSileroFrame(frame512, state) {
  if (!_session) throw new Error("Silero no inicializado. Llamar initSilero() primero.");

  const inputTensor = new ort.Tensor("float32", frame512, [1, frame512.length]);
  const srTensor = new ort.Tensor("int64", BigInt64Array.from([16000n]), [1]);

  const feeds = {
    input: inputTensor,
    state: state,
    sr: srTensor,
  };

  const results = await _session.run(feeds);

  const probability = results.output.data[0];
  const newState = results.stateN;

  return { probability, newState };
}
