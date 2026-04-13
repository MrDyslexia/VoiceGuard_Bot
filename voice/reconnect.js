/**
 * ReconnectionManager — gestiona reconexión automática a canales de voz
 * con backoff exponencial + jitter.
 *
 * Backoff: base * 2^attempt (± jitter 20%), capped a max_delay_ms.
 */
export class ReconnectionManager {
  constructor(config) {
    this.maxAttempts = config?.max_attempts ?? 5;
    this.baseDelayMs = config?.base_delay_ms ?? 1000;
    this.maxDelayMs = config?.max_delay_ms ?? 30000;

    // Map<guildId, { attempts, timer }>
    this._state = new Map();
  }

  /**
   * Inicia el proceso de reconexión para un guild.
   *
   * @param {string} guildId
   * @param {() => Promise<void>} connectFn - función que intenta reconectar
   * @param {() => void} onGiveUp - callback si se agotan los intentos
   */
  start(guildId, connectFn, onGiveUp) {
    if (this._state.has(guildId)) return; // ya en progreso

    this._state.set(guildId, { attempts: 0 });
    this._schedule(guildId, connectFn, onGiveUp);
  }

  _schedule(guildId, connectFn, onGiveUp) {
    const state = this._state.get(guildId);
    if (!state) return;

    if (state.attempts >= this.maxAttempts) {
      console.error(`[Reconnect] Guild ${guildId}: agotados ${this.maxAttempts} intentos.`);
      this._state.delete(guildId);
      onGiveUp?.();
      return;
    }

    const delay = this._calcDelay(state.attempts);
    state.attempts++;

    console.log(
      `[Reconnect] Guild ${guildId}: intento ${state.attempts}/${this.maxAttempts} en ${delay}ms`
    );

    const timer = setTimeout(async () => {
      try {
        await connectFn();
        console.log(`[Reconnect] Guild ${guildId}: reconectado OK`);
        this._state.delete(guildId);
      } catch (err) {
        console.error(`[Reconnect] Guild ${guildId}: fallo intento ${state.attempts}: ${err.message}`);
        this._schedule(guildId, connectFn, onGiveUp);
      }
    }, delay);

    state.timer = timer;
  }

  _calcDelay(attempt) {
    const base = Math.min(this.baseDelayMs * Math.pow(2, attempt), this.maxDelayMs);
    const jitter = base * 0.2 * (Math.random() * 2 - 1); // ±20%
    return Math.round(Math.max(0, base + jitter));
  }

  cancel(guildId) {
    const state = this._state.get(guildId);
    if (state?.timer) clearTimeout(state.timer);
    this._state.delete(guildId);
  }

  isReconnecting(guildId) {
    return this._state.has(guildId);
  }
}
