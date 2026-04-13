/**
 * Convierte PCM s16le 48kHz stereo → 16kHz mono s16le.
 * Ratio de decimación: 3 (48000 / 16000).
 * Usa filtro triangular (0.25 prev + 0.5 current + 0.25 next) para reducir aliasing.
 *
 * @param {Buffer} buffer - PCM s16le 48kHz stereo
 * @returns {Buffer} PCM s16le 16kHz mono
 */
export function resample48to16mono(buffer) {
  const input = new Int16Array(buffer.buffer, buffer.byteOffset, buffer.length / 2);
  const outLen = Math.floor(input.length / 6); // /2 canales /3 ratio
  const output = new Int16Array(outLen);

  for (let i = 0; i < outLen; i++) {
    const base = i * 6;
    // Mezcla stereo → mono para 3 pares de samples adyacentes
    const s0 = base >= 2
      ? (input[base - 2] + input[base - 1]) / 2
      : 0;
    const s1 = (input[base] + input[base + 1]) / 2;
    const s2 = base + 3 < input.length
      ? (input[base + 2] + input[base + 3]) / 2
      : s1;
    // Filtro triangular: 0.25 * prev + 0.5 * current + 0.25 * next
    output[i] = Math.round(0.25 * s0 + 0.5 * s1 + 0.25 * s2);
  }

  return Buffer.from(output.buffer);
}

/**
 * Convierte un Buffer de PCM s16le a Float32Array normalizado [-1, 1].
 */
export function pcm16ToFloat32(pcmBuffer) {
  const int16 = new Int16Array(pcmBuffer.buffer, pcmBuffer.byteOffset, pcmBuffer.length / 2);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768.0;
  }
  return float32;
}
