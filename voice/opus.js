import { createRequire } from "module";
const require = createRequire(import.meta.url);

// @discordjs/opus es un módulo CJS — importar con createRequire
const { OpusEncoder } = require("@discordjs/opus");

// 48kHz stereo — parámetros estándar de Discord
const SAMPLE_RATE = 48000;
const CHANNELS = 2;

// Un decoder por userID — el OpusEncoder mantiene estado LSTM interno
// entre frames del mismo stream. Compartir un único decoder entre usuarios
// corrompe ese estado cuando los frames se intercalan.
const _decoders = new Map();

export function getOpusDecoder(userID = "_global") {
  if (!_decoders.has(userID)) {
    _decoders.set(userID, new OpusEncoder(SAMPLE_RATE, CHANNELS));
  }
  return _decoders.get(userID);
}

/**
 * Decodifica un frame Opus (Buffer) a PCM s16le 48kHz stereo.
 * Retorna un Buffer de 3840 bytes por frame de 20ms.
 * @param {Buffer} opusBuffer
 * @param {string} [userID] - ID del usuario; usar un decoder dedicado por stream
 */
export function decodeOpus(opusBuffer, userID = "_global") {
  return getOpusDecoder(userID).decode(opusBuffer);
}
