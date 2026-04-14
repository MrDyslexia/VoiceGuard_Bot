import { decodeOpus } from "./opus.js";
import { ReconnectionManager } from "./reconnect.js";
import { Readable } from "stream";

// Map<guildId, { connection, channelId, vadManager, pipeline }>
const _connections = new Map();
let _reconnectManager = null;
let _bot = null;
let _config = null;

export function initConnectionManager(bot, config) {
  _bot = bot;
  _config = config;
  _reconnectManager = new ReconnectionManager(config.voice.reconnect);
}

export function getConnection(guildId) {
  return _connections.get(guildId) ?? null;
}

export function getAllConnections() {
  return _connections;
}

/**
 * Une el bot a un canal de voz.
 * @param {string} guildId
 * @param {string} channelId
 * @param {import('./vad.js').VADManager} vadManager
 * @param {import('./pipeline.js').VoicePipeline} pipeline
 * @returns {Promise<object>} VoiceConnection
 */
export async function joinChannel(guildId, channelId, vadManager, pipeline) {
  // Salir del canal anterior si existe
  if (_connections.has(guildId)) {
    await leaveChannel(guildId);
  }

  console.log(`[Voice] Conectando a guild=${guildId} channel=${channelId}`);

  // Verificar que el canal esté en el cache del guild antes de llamar joinVoiceChannel.
  // bot.joinVoiceChannel usa bot.channelGuildMap internamente — si el guild no se
  // cacheó correctamente (ej. intents privilegiados rechazados), lanza "Channel not found".
  const guild = _bot.guilds.get(guildId);
  if (!guild) {
    throw new Error(`Guild ${guildId} no está en el cache del bot. Verifica que el bot tenga permisos en el servidor.`);
  }
  const channel = guild.channels.get(channelId);
  if (!channel) {
    const channelIds = [...guild.channels.keys()].slice(0, 5).join(", ");
    throw new Error(
      `Canal ${channelId} no encontrado en el cache del guild.\n` +
      `Canales cacheados (muestra): ${channelIds || "(ninguno)"}\n` +
      `Esto indica un problema con los intents del bot.`
    );
  }
  if (channel.type !== 2 && channel.type !== 13) { // 2=GUILD_VOICE, 13=GUILD_STAGE_VOICE
    throw new Error(`El canal seleccionado no es un canal de voz (tipo: ${channel.type})`);
  }

  const connection = await _bot.joinVoiceChannel(channelId, {
    selfDeaf: false,
    selfMute: false,
    opusOnly: false,
  });

  _connections.set(guildId, { connection, channelId, vadManager, pipeline });

  // Esperar a que la conexión esté lista antes de suscribir
  let readyFired = false;
  
  const readyTimeout = setTimeout(() => {
    if (!readyFired) {
      console.warn(`[Voice] Ready no se disparó dentro de 5s para guild=${guildId}, procediendo igual`);
      _subscribeAudio(guildId, connection, vadManager, pipeline);
    }
  }, 5000);

  connection.on("ready", () => {
    readyFired = true;
    clearTimeout(readyTimeout);
    console.log(`[Voice] Ready en guild=${guildId} channel=${channelId}`);
    
    // Enviar silence frame para que Discord comience a enviar audio
    try {
      const silenceFrame = Buffer.alloc(3840, 0); // 3840 bytes de silencio (20ms @ 48kHz stereo)
      connection.play(Readable.from([silenceFrame]), { format: "pcm", duration: 0.02 });
      console.log(`[Voice] Silence frame enviado para guild=${guildId}`);
    } catch (err) {
      console.warn(`[Voice] Error enviando silence frame: ${err.message}`);
    }
    
    _subscribeAudio(guildId, connection, vadManager, pipeline);
  });

  connection.on("error", (err) => {
    console.error(`[Voice] Error en guild=${guildId}: ${err.message}`);
  });

  connection.on("disconnect", () => {
    console.warn(`[Voice] Desconectado de guild=${guildId}`);
    const state = _connections.get(guildId);
    if (state) {
      state.vadManager.reset();
    }

    if (!_reconnectManager.isReconnecting(guildId)) {
      _reconnectManager.start(
        guildId,
        () => joinChannel(guildId, channelId, vadManager, pipeline),
        () => {
          console.error(`[Voice] Reconexión fallida permanentemente para guild=${guildId}`);
          _connections.delete(guildId);
        }
      );
    }
  });

  return connection;
}

function _subscribeAudio(guildId, connection, vadManager, pipeline) {
  console.log(`[Voice] Suscribiendo a audio opus en guild=${guildId}`);
  const opusStream = connection.receive("opus");

  opusStream.on("data", async (opusData, userID) => {
    if (!opusData || !userID) {
      console.warn(`[Voice] Packet malformado guild=${guildId} dataLen=${opusData?.length} userID=${userID}`);
      return;
    }

    console.log(`[Voice] Frame recibido de userID=${userID} dataLen=${opusData.length}`);

    try {
      const pcm = decodeOpus(opusData, userID);
      await vadManager.processFrame(userID, pcm);
    } catch (err) {
      console.error(`[Voice] Error procesando frame userID=${userID}: ${err.message}`);
    }
  });

  opusStream.on("error", (err) => {
    console.error(`[Voice] OpusStream error guild=${guildId}: ${err.message}`);
  });

  opusStream.on("end", () => {
    console.warn(`[Voice] OpusStream terminado para guild=${guildId}`);
  });

  // Conectar VAD eventos → pipeline
  vadManager.on("speechEnd", async (userID, pcmBuffer) => {
    try {
      await pipeline.process(guildId, userID, pcmBuffer, connection);
    } catch (err) {
      console.error(`[Voice] Pipeline error userID=${userID}: ${err.message}`);
    }
  });
}

/**
 * Desconecta el bot de un canal de voz.
 */
export async function leaveChannel(guildId) {
  const state = _connections.get(guildId);
  if (!state) return;

  _reconnectManager.cancel(guildId);

  try {
    state.connection.disconnect();
  } catch (_) {}

  state.vadManager.reset();
  state.vadManager.removeAllListeners();

  _connections.delete(guildId);
  console.log(`[Voice] Desconectado de guild=${guildId}`);
}
