import { all, columns, exec, get, run, transaction } from './store.js';
import { DOCTYPES } from './meta.js';

const SQL_TYPE = { Int: 'INTEGER', Check: 'INTEGER', Float: 'REAL', Currency: 'REAL', Percent: 'REAL' };

exec(`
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
CREATE TABLE IF NOT EXISTS _score_log(id INTEGER PRIMARY KEY, lead TEXT, at TEXT, score INTEGER, rating TEXT, stage TEXT);
CREATE INDEX IF NOT EXISTS i_score_log ON _score_log(lead);
CREATE TABLE IF NOT EXISTS _drafts(lead TEXT, date TEXT, text TEXT, PRIMARY KEY(lead, date));
CREATE TABLE IF NOT EXISTS _plans(project TEXT, date TEXT, data TEXT, PRIMARY KEY(project, date));
CREATE TABLE IF NOT EXISTS _ai_usage(id INTEGER PRIMARY KEY, at TEXT, user TEXT, feature TEXT, model TEXT, input_tokens INTEGER, output_tokens INTEGER);
`);

// Create tables from metadata, and add columns when a definition gains a field.
for (const d of DOCTYPES) {
  exec(`CREATE TABLE IF NOT EXISTS ${d.table}(id TEXT PRIMARY KEY, owner TEXT, created TEXT, modified TEXT, modified_by TEXT)`);
  const have = new Set(columns(d.table));
  for (const fl of d.data) if (!have.has(fl.name)) exec(`ALTER TABLE ${d.table} ADD COLUMN "${fl.name}" ${SQL_TYPE[fl.type] || 'TEXT'}`);
}
exec('CREATE UNIQUE INDEX IF NOT EXISTS u_att ON t_attendance(employee, date)');

export { all, get, run };
/** Text search without LIKE, whose patterns Cloudflare limits to 50 bytes. Bind the plain text. */
export const contains = (column) => `instr(lower(${column}), lower(?)) > 0`;
let depth = 0;
export function tx(fn) {
  if (depth) return fn();
  depth++; try { return transaction(fn); } finally { depth--; }
}

export const DEFAULTS = {
  company: 'Talenmark Developers', phone: '', email: '', whatsapp: '', address: '',
  escalate_after_hours: 4, unprocessed_after_hours: 2, late_after: '09:30', first_follow_up_hours: 2,
  acknowledge_leads: 1, agent_name: 'Tara', agent_languages: 'English, Malayalam, Hindi',
  auto_messages: 1, visit_start: '10:00', visit_end: '17:00', visit_minutes: 60, visits_per_slot: 2, agent_books_visits: 1,
  guest_request_minutes: 30, maintenance_minutes: 60,
  site_url: '', bank_balance: 0, demand_days: 15, bill_days: 7, defect_months: 12, chase_vendors: 1, morning_brief: 1,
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
/** The moment a local date and time happens, in the company's time zone. */
export const atLocal = (date, time) => { const guess = Date.parse(`${date}T${time}:00Z`); const d = new Date(guess); return new Date(guess - (Date.parse(`${today(d)}T${clock(d)}:00Z`) - guess)).toISOString(); };
export const when = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const day = (date) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
export const inr = (n) => (n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(2)} lakh` : `₹${Math.round(n || 0).toLocaleString('en-IN')}`);
