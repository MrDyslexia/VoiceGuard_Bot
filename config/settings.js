import { readFileSync, existsSync } from "fs";
import { parse } from "smol-toml";
import { DEFAULTS } from "./defaults.js";

function deepMerge(base, override) {
  const result = { ...base };
  for (const key of Object.keys(override ?? {})) {
    if (
      override[key] !== null &&
      typeof override[key] === "object" &&
      !Array.isArray(override[key]) &&
      typeof base[key] === "object"
    ) {
      result[key] = deepMerge(base[key], override[key]);
    } else {
      result[key] = override[key];
    }
  }
  return result;
}

function loadEnv(config) {
  if (process.env.DISCORD_BOT_TOKEN) {
    config.discord.token = process.env.DISCORD_BOT_TOKEN;
  }
  if (process.env.OPENAI_API_KEY) {
    config.stt.openai_whisper.api_key = process.env.OPENAI_API_KEY;
  }
  if (process.env.LOG_LEVEL) {
    config.logging.level = process.env.LOG_LEVEL;
  }
  return config;
}

export function loadConfig(tomlPath = "./config.toml") {
  let fileConfig = {};
  if (existsSync(tomlPath)) {
    const raw = readFileSync(tomlPath, "utf8");
    fileConfig = parse(raw);
  } else {
    console.warn(`[Config] ${tomlPath} not found — using defaults`);
  }

  let config = deepMerge(DEFAULTS, fileConfig);
  config = loadEnv(config);

  if (!config.discord.token) {
    throw new Error(
      "DISCORD_BOT_TOKEN no configurado. Setearlo en .env o config.toml."
    );
  }

  return config;
}
