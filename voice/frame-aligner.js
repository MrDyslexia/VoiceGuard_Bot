/**
 * FrameAligner — Adapta frames de tamaño variable a frames de tamaño fijo.
 *
 * Discord emite frames de 20ms = 320 samples a 16kHz mono.
 * Silero VAD v5 espera frames de 512 samples (32ms a 16kHz).
 * 512 no es múltiplo de 320, por lo que se necesita un buffer intermedio.
 */
export class FrameAligner {
  constructor(targetSize = 512) {
    this.targetSize = targetSize;
    this.buffer = new Float32Array(0);
  }

  /**
   * Agrega samples y retorna array de frames completos de targetSize.
   * @param {Float32Array} samples
   * @returns {Float32Array[]}
   */
  feed(samples) {
    const combined = new Float32Array(this.buffer.length + samples.length);
    combined.set(this.buffer);
    combined.set(samples, this.buffer.length);

    const frames = [];
    let offset = 0;
    while (offset + this.targetSize <= combined.length) {
      frames.push(combined.slice(offset, offset + this.targetSize));
      offset += this.targetSize;
    }

    // Guardar residuo para el siguiente feed
    this.buffer = combined.slice(offset);
    return frames;
  }

  reset() {
    this.buffer = new Float32Array(0);
  }
}
