/**
 * Clase base para proveedores TTS.
 */
export class TTSProvider {
  /**
   * Sintetiza texto a audio.
   *
   * @param {string} text - Texto a sintetizar
   * @returns {Promise<Buffer>} Audio en formato OGG Opus o MP3
   */
  async synthesize(text) {
    throw new Error("TTSProvider.synthesize() debe ser implementado por la subclase");
  }

  async destroy() {
    // Opcional: liberar recursos (ej. matar daemon)
  }
}
