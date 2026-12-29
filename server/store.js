// Storage on a normal server: one SQLite file plus a folder of uploads.
// Cloudflare builds replace this module with cloudflare/store.js, which exports the same functions.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(path.join(DATA_DIR, 'files'), { recursive: true });
const db = new DatabaseSync(process.env.DB_PATH || path.join(DATA_DIR, 'talenmark.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');

const cache = new Map();
const prep = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, (s = db.prepare(sql))); return s; };
export const exec = (sql) => db.exec(sql);
export const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
export const all = (sql, ...p) => prep(sql).all(...p);
export const get = (sql, ...p) => prep(sql).get(...p);
export const run = (sql, ...p) => prep(sql).run(...p);
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export const saveFile = (id, data) => fs.writeFileSync(path.join(DATA_DIR, 'files', id), data);
export const readFile = (id) => fs.readFileSync(path.join(DATA_DIR, 'files', id));
