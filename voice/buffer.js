/**
 * AudioBuffer — acumula frames PCM por usuario durante un utterance.
 * La lógica de acumulación real está dentro de VADManager.
 * Este módulo exporta utilidades de buffer auxiliares.
 */

/**
 * Construye un header WAV para PCM s16le mono.
 * @param {number} numSamples - número de samples
 * @param {number} sampleRate - Hz (por defecto 16000)
 * @returns {Buffer} header WAV de 44 bytes
 */
export function buildWavHeader(numSamples, sampleRate = 16000) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = numSamples * blockAlign;
  const fileSize = 36 + dataSize;

  const header = Buffer.allocUnsafe(44);
  // RIFF chunk
  header.write("RIFF", 0);
  header.writeUInt32LE(fileSize, 4);
  header.write("WAVE", 8);
  // fmt sub-chunk
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);           // sub-chunk size
  header.writeUInt16LE(1, 20);            // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  // data sub-chunk
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);
  return header;
}

/**
 * Envuelve un Buffer de PCM s16le 16kHz mono en un WAV completo.
 * @param {Buffer} pcmBuffer
 * @param {number} sampleRate
 * @returns {Buffer}
 */
export function pcmToWav(pcmBuffer, sampleRate = 16000) {
  const numSamples = pcmBuffer.length / 2;
  const header = buildWavHeader(numSamples, sampleRate);
  return Buffer.concat([header, pcmBuffer]);
}
