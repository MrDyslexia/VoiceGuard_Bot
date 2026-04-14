import { decodeOpus } from "./opus.js";
import { ReconnectionManager } from "./reconnect.js";
import { Readable } from "stream";
import { resample48to16mono } from "./resample.js";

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
  
  // Map para acumular audio por usuario
  const userAudioBuffers = new Map();
  const SILENCE_THRESHOLD_MS = 1000;
  const MIN_UTTERANCE_MS = 200;
  const MAX_UTTERANCE_MS = 30000;

  opusStream.on("data", async (opusData, userID) => {
    if (!opusData || !userID) {
      console.warn(`[Voice] Packet malformado guild=${guildId}`);
      return;
    }

    try {
      const pcm48k = decodeOpus(opusData, userID);
      
      if (!userAudioBuffers.has(userID)) {
        console.log(`[Voice] Nuevo usuario ${userID.slice(-6)} en guild=${guildId}`);
        userAudioBuffers.set(userID, {
          chunks: [],
          lastFrameTime: Date.now(),
          totalMs: 0,
          timeoutHandle: null,
        });
      }
      
      const userBuffer = userAudioBuffers.get(userID);
      const now = Date.now();
      const timeSinceLastFrame = now - userBuffer.lastFrameTime;
      const FRAME_DURATION_MS = 20;
      
      // Si hay silencio prolongado, procesar buffer anterior
      if (timeSinceLastFrame > SILENCE_THRESHOLD_MS && userBuffer.chunks.length > 0) {
        if (userBuffer.totalMs >= MIN_UTTERANCE_MS) {
          console.log(`[Voice] Silencio detectado para ${userID.slice(-6)}: ${userBuffer.totalMs}ms de audio`);
          await _processAndSendAudio(userID, userBuffer, pipeline, guildId);
        }
        userBuffer.chunks = [];
        userBuffer.totalMs = 0;
      }
      
      // Agregar frame
      userBuffer.chunks.push(pcm48k);
      userBuffer.totalMs += FRAME_DURATION_MS;
      userBuffer.lastFrameTime = now;
      
      if (userBuffer.timeoutHandle) {
        clearTimeout(userBuffer.timeoutHandle);
      }
      
      // Si se alcanzó máximo, procesar
      if (userBuffer.totalMs >= MAX_UTTERANCE_MS) {
        console.log(`[Voice] Máximo de utterance para ${userID.slice(-6)}`);
        await _processAndSendAudio(userID, userBuffer, pipeline, guildId);
        userBuffer.chunks = [];
        userBuffer.totalMs = 0;
      } else {
        // Timeout para procesar si no hay más audio
        userBuffer.timeoutHandle = setTimeout(async () => {
          if (userBuffer.chunks.length > 0 && userBuffer.totalMs >= MIN_UTTERANCE_MS) {
            console.log(`[Voice] Timeout de silencio para ${userID.slice(-6)}: ${userBuffer.totalMs}ms`);
            await _processAndSendAudio(userID, userBuffer, pipeline, guildId);
            userBuffer.chunks = [];
            userBuffer.totalMs = 0;
          }
        }, SILENCE_THRESHOLD_MS);
      }
      
    } catch (err) {
      console.error(`[Voice] Error procesando frame: ${err.message}`);
    }
  });

  opusStream.on("error", (err) => {
    console.error(`[Voice] OpusStream error: ${err.message}`);
  });

  opusStream.on("end", () => {
    console.warn(`[Voice] OpusStream terminado para guild=${guildId}`);
    for (const [userID, buffer] of userAudioBuffers) {
      if (buffer.timeoutHandle) clearTimeout(buffer.timeoutHandle);
      if (buffer.chunks.length > 0 && buffer.totalMs >= MIN_UTTERANCE_MS) {
        _processAndSendAudio(userID, buffer, pipeline, guildId).catch(err => {
          console.error(`[Voice] Error procesando buffer final: ${err.message}`);
        });
      }
    }
    userAudioBuffers.clear();
  });
}

async function _processAndSendAudio(userID, userBuffer, pipeline, guildId) {
  if (userBuffer.chunks.length === 0) return;
  
  try {
    const totalLength = userBuffer.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const combined48k = Buffer.allocUnsafe(totalLength);
    let offset = 0;
    for (const chunk of userBuffer.chunks) {
      chunk.copy(combined48k, offset);
      offset += chunk.length;
    }
    
    const pcm16k = resample48to16mono(combined48k);
    
    console.log(`[Voice] Procesando: ${pcm16k.length} bytes (16kHz mono), ${userBuffer.totalMs}ms`);
    await pipeline.process(guildId, userID, pcm16k, null);
  } catch (err) {
    console.error(`[Voice] Error procesando audio: ${err.message}`);
  }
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
