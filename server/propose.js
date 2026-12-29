// Turns what the AI suggests into changes a person can confirm. Nothing here writes:
// the browser sends a confirmed change through the normal record API, as that person.
import { z } from 'zod';
import { all, TZ } from './db.js';
import { access, canRead, coerce, getDoc, isLocked, titleOf } from './engine.js';
import { byName, DOCTYPES } from './meta.js';

export const Action = z.object({
  kind: z.enum(['create', 'update', 'open']),
  doctype: z.string(),
  id: z.string().nullable().describe('Existing record ID for update and open, otherwise null'),
  reason: z.string().describe('A few words on why'),
  fields: z.array(z.object({ field: z.string(), value: z.string() })).describe('Values to set, empty for open'),
});

const PLAIN = new Set(['Data', 'Long Text', 'Phone', 'Email', 'Select', 'Link', 'Date', 'Datetime', 'Time', 'Int', 'Float', 'Currency', 'Percent', 'Check', 'Tags']);
const settable = (d) => d.data.filter((f) => PLAIN.has(f.type) && !f.ro && !f.secret && !f.hidden && !(d.workflow && f.name === 'status'));
const usable = (d) => d && d.module !== 'Setup' && !d.readonly;

/** The record types this person can add to or change, for the AI's instructions. */
export const guide = (user) => DOCTYPES.filter((d) => usable(d) && (access(user, d.name).c || access(user, d.name).w)).map((d) => {
  const a = access(user, d.name);
  return `${d.name} (${[a.c && 'create', a.w && 'update'].filter(Boolean).join(', ')}): ${settable(d).map((f) => `${f.name}${f.reqd ? '*' : ''}:${f.type === 'Select' ? f.options.join('|') : f.type === 'Link' ? `Link to ${f.options}` : f.type}`).join('; ')}`;
}).join('\n');

/** A record as the AI may see it. Applicants are never sent. */
export function contextRecord(dt, id, user) {
  const d = byName[dt]; if (!d || !id || !access(user, dt).r || !canRead(user, dt, id) || ['Job Applicant', 'User'].includes(dt)) return null;
  const doc = getDoc(dt, id, user);
  return { type: dt, id, ...Object.fromEntries(d.data.filter((f) => (PLAIN.has(f.type) || f.type === 'Table') && !f.secret && !f.hidden && doc[f.name] !== null && doc[f.name] !== '').map((f) => [f.name, doc[f.name]])) };
}

const offset = () => new Intl.DateTimeFormat('en', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName').value.slice(3) || 'Z';
/** Accept a record's ID, or its exact name when only one record has it. */
function resolveLink(dt, value, user) {
  const d = byName[dt]; const see = (id) => d.linkable || (access(user, dt).r && canRead(user, dt, id));
  const rows = all(`SELECT id FROM ${d.table} WHERE id=? OR lower("${d.title}")=lower(?) LIMIT 3`, value, value).map((r) => r.id).filter(see);
  return rows.includes(value) ? value : rows.length === 1 ? rows[0] : null;
}

/** Check one suggestion against the person's access and the field rules. Returns null when it can't be offered. */
export function prepare(a, user) {
  const d = byName[a.doctype]; if (!d || d.module === 'Setup') return null; const rights = access(user, d.name);
  const base = { kind: a.kind, doctype: d.name, slug: d.slug, reason: a.reason };
  if (a.kind !== 'create' && !(a.id && rights.r && canRead(user, d.name, a.id))) return null;
  if (a.kind === 'open') return { ...base, id: a.id, title: titleOf(d.name, a.id) };
  if (!usable(d) || !(a.kind === 'create' ? rights.c : rights.w)) return null;
  const doc = a.kind === 'update' ? getDoc(d.name, a.id, user) : null; if (doc && isLocked(d, doc)) return null;
  const values = {}; const show = []; const problems = [];
  for (const { field, value } of a.fields) {
    const f = settable(d).find((x) => x.name === field); if (!f || value === '' || (doc && d.idField === field)) continue;
    let v = value;
    if (f.type === 'Link') { v = f.options === 'User' && /^me$/i.test(value) ? user.id : resolveLink(f.options, value, user); if (!v) { problems.push(`${f.label}: no single match for "${value}"`); continue; } }
    if (f.type === 'Datetime' && /T\d\d:\d\d(:\d\d)?$/.test(v)) v += offset();
    if (f.type === 'Check') v = /^(1|true|yes)$/i.test(v) ? 1 : 0;
    try { v = coerce(f, v, { fileAllowed: () => false }); } catch (e) { problems.push(e.message); continue; }
    if (doc && JSON.stringify(doc[field] ?? null) === JSON.stringify(v)) continue;
    const label = (x) => (f.type === 'Link' && x ? titleOf(f.options, x) : f.type === 'Check' ? (x ? 'Yes' : 'No') : x);
    values[field] = v; show.push({ field, label: f.label, type: f.type, value: label(v), was: doc ? label(doc[field]) : undefined });
  }
  if (!show.length && a.kind === 'update') return null;
  if (!doc) for (const f of d.data) if (f.reqd && f.default === undefined && !(f.name in values)) problems.push(`${f.label} is needed`);
  return { ...base, id: doc ? a.id : null, title: doc ? titleOf(d.name, a.id) : null, values, show, problems, modified: doc?.modified };
}
