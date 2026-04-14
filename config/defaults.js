export const DEFAULTS = {
  discord: {
    token: "",
  },
  voice: {
    listen_mode: "wake_word",
    wake_word: "bot",
    silence_ms: 1200,
    max_ms: 30000,
    barge_in: true,
    vad_threshold: 0.5,
    reconnect: {
      max_attempts: 5,
      base_delay_ms: 1000,
      max_delay_ms: 30000,
    },
  },
  stt: {
    provider: "vosk",
    speaches: {
      url: "http://localhost:8000",
      language: "es",
      model: "base",
    },
    openai_whisper: {
      api_key: "",
      model: "whisper-1",
    },
    vosk: {
      model_path: "./models/vosk-model-es-0.42",
      language: "es",
      enable_rescoring: false,
    },
  },
  tts: {
    provider: "edge-tts",
    edge_tts: {
      voice: "es-CL-CatalinaNeural",
      mode: "daemon",
    },
    piper_http: {
      url: "http://localhost:5000",
      voice: "es_ES-davefx-medium",
    },
  },
  llm: {
    base_url: "http://localhost:11434/v1",
    api_key: "ollama",
    model: "qwen2.5:7b-instruct",
    max_tokens: 300,
    system_prompt: "",
    history: {
      max_turns: 20,
      ttl_minutes: 15,
    },
  },
  moderation: {
    enabled: true,
  },
  database: {
    path: "./voiceguard.db",
  },
  health: {
    enabled: true,
    port: 9090,
  },
  logging: {
    level: "INFO",
  },
};
