/**
 * Clase base para proveedores STT.
 * Todos los proveedores deben implementar el método `transcribe`.
 */
export class STTProvider {
  /**
   * Transcribe audio PCM a texto.
   *
   * @param {Buffer} pcmBuffer - PCM s16le 16kHz mono
   * @param {string} userID - Discord user ID (para logging)
   * @returns {Promise<string>} Texto transcrito
   */
  async transcribe(pcmBuffer, userID) {
    throw new Error("STTProvider.transcribe() debe ser implementado por la subclase");
  }
}
