import { insertModLog } from "../database/queries.js";

// Cola para rate limiting de acciones de moderación (máx 1 cada 1100ms)
const _queue = [];
let _processing = false;

async function _processQueue() {
  if (_processing || _queue.length === 0) return;
  _processing = true;

  while (_queue.length > 0) {
    const fn = _queue.shift();
    try {
      await fn();
    } catch (err) {
      console.error(`[Mod/Queue] Error ejecutando acción: ${err.message}`);
    }
    if (_queue.length > 0) {
      await new Promise((r) => setTimeout(r, 1100));
    }
  }

  _processing = false;
}

function enqueue(fn) {
  _queue.push(fn);
  _processQueue();
}

/**
 * Silencia a un usuario en el servidor de voz.
 * @param {object} guild - Guild de Dysnomia
 * @param {string} userID
 * @param {number} durationMs - duración del mute (0 = indefinido)
 */
export async function serverMute(guild, userID, durationMs = 0) {
  enqueue(async () => {
    await guild.editMember(userID, { mute: true });
    console.log(`[Mod] Muted ${userID} en guild ${guild.id}`);

    if (durationMs > 0) {
      setTimeout(async () => {
        try {
          await guild.editMember(userID, { mute: false });
          console.log(`[Mod] Unmuted ${userID} (auto) en guild ${guild.id}`);
        } catch (_) {}
      }, durationMs);
    }
  });
}

export async function serverUnmute(guild, userID) {
  enqueue(async () => {
    await guild.editMember(userID, { mute: false });
    console.log(`[Mod] Unmuted ${userID} en guild ${guild.id}`);
  });
}

/**
 * Expulsa al usuario del canal de voz (moverlo a null).
 */
export async function kickFromVoice(guild, userID) {
  enqueue(async () => {
    await guild.editMember(userID, { channelID: null });
    console.log(`[Mod] Kicked from voice ${userID} en guild ${guild.id}`);
  });
}

/**
 * Envía una advertencia al canal de log configurado.
 */
export async function sendWarning(bot, logChannelId, userID, reason) {
  if (!logChannelId) return;
  enqueue(async () => {
    await bot.createMessage(logChannelId, {
      content: `⚠️ <@${userID}> — Advertencia: ${reason}`,
    });
  });
}

/**
 * Registra una infracción en la base de datos y envía mensaje de log.
 */
export function logInfraction(data) {
  try {
    insertModLog(data);
  } catch (err) {
    console.error(`[Mod] Error guardando log: ${err.message}`);
  }
}
