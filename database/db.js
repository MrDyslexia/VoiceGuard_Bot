import Database from "better-sqlite3";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

let _db = null;

export function getDB() {
  if (!_db) throw new Error("DB not initialized. Call initDB() first.");
  return _db;
}

export function initDB(dbPath) {
  _db = new Database(dbPath);
  _db.pragma("journal_mode = WAL");
  _db.pragma("foreign_keys = ON");

  const schema = readFileSync(join(__dirname, "schema.sql"), "utf8");
  _db.exec(schema);

  console.log(`[DB] SQLite initialized at ${dbPath}`);
  return _db;
}
