import { AudioProcessor } from "./audio-processor.js";
import { Readable } from "stream";

// Map<guildId, { connection, channelId, audioProcessor }>
const _connections = new Map();
let _bot = null;
let _config = null;
let _voskModel = null;

export function initConnectionManager(bot, config, voskModel) {
  _bot = bot;
  _config = config;
  _voskModel = voskModel;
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
 * @param {import('./pipeline.js').VoicePipeline} pipeline
 * @returns {Promise<object>} VoiceConnection
 */
export async function joinChannel(guildId, channelId, pipeline) {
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

  // Crear AudioProcessor para este guild
  const audioProcessor = new AudioProcessor(_config.voice);
  
  // Pasar modelo Vosk al AudioProcessor
  if (_voskModel) {
    audioProcessor.setVoskModel(_voskModel);
  } else {
    console.warn(`[Voice] Modelo Vosk no disponible. AudioProcessor operará sin STT.`);
  }

  _connections.set(guildId, { connection, channelId, audioProcessor });

  // Esperar a que la conexión esté lista antes de suscribir
  let readyFired = false;

  const readyTimeout = setTimeout(() => {
    if (!readyFired) {
      console.warn(`[Voice] Ready no se disparó dentro de 5s para guild=${guildId}, procediendo igual`);
      _subscribeAudio(guildId, connection, audioProcessor, pipeline);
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

    _subscribeAudio(guildId, connection, audioProcessor, pipeline);
  });

  connection.on("error", (err) => {
    console.error(`[Voice] Error en guild=${guildId}: ${err.message}`);
  });

  connection.on("disconnect", () => {
    console.warn(`[Voice] Desconectado de guild=${guildId}`);
    const state = _connections.get(guildId);
    if (state) {
      state.audioProcessor.cleanup();
    }
    _connections.delete(guildId);
  });

  return connection;
}

function _subscribeAudio(guildId, connection, audioProcessor, pipeline) {
  console.log(`[Voice] Suscribiendo a audio opus en guild=${guildId}`);
  const opusStream = connection.receive("opus");

  // Configurar listeners de AudioProcessor
  audioProcessor.on("transcription", async (userID, text) => {
    console.log(`[Voice] Transcripción recibida de ${userID.slice(-6)}: "${text}"`);
    try {
      await pipeline.process(guildId, userID, text);
    } catch (err) {
      console.error(`[Voice] Error procesando transcripción: ${err.message}`);
    }
  });

  audioProcessor.on("partial", (userID, partial) => {
    // Log de resultado parcial (opcional, descomenta para ver en tiempo real)
    // console.log(`\r[Voice] Parcial [${userID.slice(-6)}]: ${partial.padEnd(50)}`);
  });

  audioProcessor.on("error", (err) => {
    console.error(`[Voice] Error en AudioProcessor: ${err.message}`);
  });

  opusStream.on("data", (opusData, userID) => {
    if (!opusData || !userID) {
      console.warn(`[Voice] Packet malformado guild=${guildId}`);
      return;
    }

    try {
      audioProcessor.processOpusPacket(opusData, userID);
    } catch (err) {
      console.error(`[Voice] Error procesando paquete: ${err.message}`);
    }
  });

  opusStream.on("error", (err) => {
    console.error(`[Voice] OpusStream error: ${err.message}`);
  });

  opusStream.on("end", () => {
    console.warn(`[Voice] OpusStream terminado para guild=${guildId}`);
    audioProcessor.cleanup();
  });
}

/**
 * Desconecta el bot de un canal de voz.
 */
export async function leaveChannel(guildId) {
  const state = _connections.get(guildId);
  if (!state) return;

  try {
    state.connection.disconnect();
  } catch (_) {}

  state.audioProcessor.cleanup();

  _connections.delete(guildId);
  console.log(`[Voice] Desconectado de guild=${guildId}`);
}
