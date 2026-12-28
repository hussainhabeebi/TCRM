import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DOCTYPES } from './meta.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(path.join(DATA_DIR, 'files'), { recursive: true });
export const db = new DatabaseSync(process.env.DB_PATH || path.join(DATA_DIR, 'talenmark.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');

const SQL_TYPE = { Int: 'INTEGER', Check: 'INTEGER', Float: 'REAL', Currency: 'REAL', Percent: 'REAL' };

db.exec(`
CREATE TABLE IF NOT EXISTS _auth(user TEXT PRIMARY KEY, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS _sessions(token TEXT PRIMARY KEY, user TEXT NOT NULL, expires TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS _counters(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS _settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS _activity(id INTEGER PRIMARY KEY, doctype TEXT, docname TEXT, kind TEXT, text TEXT, user TEXT, at TEXT);
CREATE INDEX IF NOT EXISTS i_activity ON _activity(doctype, docname);
CREATE TABLE IF NOT EXISTS _notifications(id INTEGER PRIMARY KEY, user TEXT, title TEXT, doctype TEXT, docname TEXT, tone TEXT, dedupe TEXT, read INTEGER DEFAULT 0, at TEXT, UNIQUE(user, dedupe));
CREATE TABLE IF NOT EXISTS _files(id TEXT PRIMARY KEY, name TEXT, mime TEXT, size INTEGER, owner TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS _file_refs(file TEXT, doctype TEXT, docname TEXT, UNIQUE(file, doctype, docname));
CREATE TABLE IF NOT EXISTS _messages(id INTEGER PRIMARY KEY, conversation TEXT, sender TEXT, author TEXT, text TEXT, at TEXT, external_id TEXT UNIQUE);
CREATE INDEX IF NOT EXISTS i_messages ON _messages(conversation);
CREATE TABLE IF NOT EXISTS _erp_map(doctype TEXT, name TEXT, erp_name TEXT, PRIMARY KEY(doctype, name));
CREATE TABLE IF NOT EXISTS _ai_usage(id INTEGER PRIMARY KEY, at TEXT, user TEXT, feature TEXT, model TEXT, input_tokens INTEGER, output_tokens INTEGER);
`);

// Create tables from metadata, and add columns when a definition gains a field.
for (const d of DOCTYPES) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${d.table}(id TEXT PRIMARY KEY, owner TEXT, created TEXT, modified TEXT, modified_by TEXT)`);
  const have = new Set(db.prepare(`PRAGMA table_info(${d.table})`).all().map((c) => c.name));
  for (const fl of d.data) if (!have.has(fl.name)) db.exec(`ALTER TABLE ${d.table} ADD COLUMN "${fl.name}" ${SQL_TYPE[fl.type] || 'TEXT'}`);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS u_att ON t_attendance(employee, date)');

const cache = new Map();
const prep = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, (s = db.prepare(sql))); return s; };
export const all = (sql, ...p) => prep(sql).all(...p);
export const get = (sql, ...p) => prep(sql).get(...p);
export const run = (sql, ...p) => prep(sql).run(...p);

let depth = 0;
export function tx(fn) {
  if (depth) return fn();
  db.exec('BEGIN IMMEDIATE'); depth++;
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth--; }
}

export const DEFAULTS = {
  company: 'Talenmark Developers', phone: '', email: '', whatsapp: '', address: '',
  escalate_after_hours: 4, unprocessed_after_hours: 2, late_after: '09:30', first_follow_up_hours: 2,
  acknowledge_leads: 1, agent_name: 'Tara', agent_languages: 'English, Malayalam, Hindi',
  agent_instructions: 'Be warm and brief. Ask one question at a time.',
};
export const settings = () => ({ ...DEFAULTS, ...Object.fromEntries(all('SELECT key, value FROM _settings').map((r) => [r.key, JSON.parse(r.value)])) });
export const saveSetting = (k, v) => run('INSERT INTO _settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));

export const TZ = process.env.APP_TZ || 'Asia/Kolkata';
export const now = () => new Date().toISOString();
export const today = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
export const clock = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const hoursFromNow = (h) => new Date(Date.now() + h * 36e5).toISOString();
