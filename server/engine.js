// Generic document engine: permissions, validation, workflow, activity trail.
import { all, contains, get, run, tx, now, today } from './db.js';
import { byName, DOCTYPES } from './meta.js';

export class AppError extends Error { constructor(status, message, field) { super(message); this.status = status; this.field = field; } }
const fail = (s, m, field) => { throw new AppError(s, m, field); };
export const SYSTEM = { id: 'system', full_name: 'System', roles: ['Administrator'], system: true };
export const hooks = {}; // doctype -> { before(doc, old, user), after(doc, old, user) }
export const listeners = []; // called after every save, e.g. ERPNext sync

export const def = (dt) => byName[dt] || fail(404, 'Unknown document type');
export const has = (user, ...roles) => user.roles.some((r) => r === 'Administrator' || roles.includes(r));
const isAdmin = (u) => u.roles.includes('Administrator');
export const isDesk = (u) => u.roles.some((r) => r !== 'Customer');

export function employeeOf(user) { return get('SELECT * FROM t_employee WHERE user=? AND status<>?', user.id, 'Left'); }

/** What a user may do on a doctype: { r, w, c, d } each false | 'own' | 'all'. */
export function access(user, dt) {
  const out = { r: false, w: false, c: false, d: false };
  if (isAdmin(user)) return { r: 'all', w: 'all', c: 'all', d: 'all' };
  if (user.roles.includes('Management') && !['User', 'ERPNext Sync Log'].includes(dt)) out.r = 'all';
  const perms = def(dt).perms;
  // Every internal role is also an employee, for self-service leave and attendance.
  const roles = isDesk(user) ? [...user.roles, 'Employee'] : user.roles;
  for (const role of roles) {
    if (role === 'Customer' || !perms[role]) continue;
    const [ops, scope] = perms[role].split(':');
    for (const op of ops) if (out[op] !== 'all') out[op] = scope || 'all';
  }
  return out;
}

function ownClause(user, dt, write) {
  const d = def(dt);
  if (d.ownEmployee) {
    const me = employeeOf(user)?.id || '';
    return write ? [`"${d.ownEmployee}"=?`, [me]] : [`"${d.ownEmployee}" IN (SELECT id FROM t_employee WHERE id=? OR (reports_to=? AND ?<>''))`, [me, me, me]];
  }
  return [`(${d.own.map((c) => `"${c}"=?`).join(' OR ')})`, d.own.map(() => user.id)];
}
function rowAllowed(user, dt, id, op) {
  const a = access(user, dt)[op];
  if (!a) return false;
  if (a === 'all') return true;
  const [sql, p] = ownClause(user, dt, op !== 'r');
  return !!get(`SELECT 1 ok FROM ${def(dt).table} WHERE id=? AND ${sql}`, id, ...p);
}
export const canRead = (user, dt, id) => rowAllowed(user, dt, id, 'r');

const JSONT = new Set(['Table', 'MultiSelect', 'Json']);
export function hydrate(d, row, { secrets } = {}) {
  if (!row) return row;
  const doc = { ...row };
  for (const fl of d.data) {
    if (JSONT.has(fl.type)) doc[fl.name] = doc[fl.name] ? JSON.parse(doc[fl.name]) : fl.type === 'Json' ? {} : [];
    if (fl.secret && !secrets) delete doc[fl.name];
  }
  return doc;
}
export const raw = (dt, id) => hydrate(def(dt), id ? get(`SELECT * FROM ${def(dt).table} WHERE id=?`, id) : undefined, { secrets: true });
export const find = (dt, where = '1=1', ...p) => all(`SELECT * FROM ${def(dt).table} WHERE ${where}`, ...p).map((r) => hydrate(def(dt), r, { secrets: true }));

export function getDoc(dt, id, user) {
  const d = def(dt);
  const row = get(`SELECT * FROM ${d.table} WHERE id=?`, id);
  if (!row || !canRead(user, dt, id)) fail(404, `${dt} ${id} was not found, or you don't have access to it`);
  return hydrate(d, row);
}

const STD = ['id', 'owner', 'created', 'modified'];
const OPS = { '=': '=', '!=': '<>', '>': '>', '<': '<', '>=': '>=', '<=': '<=' };
export function whereFor(dt, user, { filters = [], q } = {}) {
  const d = def(dt); const a = access(user, dt).r;
  if (!a) fail(403, `You don't have access to ${dt}`);
  const w = ['1=1']; const p = [];
  if (a === 'own') { const [s, v] = ownClause(user, dt); w.push(s); p.push(...v); }
  if (!Array.isArray(filters)) fail(400, 'Filters must be a list');
  for (const flt of filters) {
    if (!Array.isArray(flt)) fail(400, 'Each filter must be a list');
    const [field, op, value] = flt;
    const fl = d.data.find((x) => x.name === field);
    if ((!fl && !STD.includes(field)) || fl?.secret) fail(400, `Unknown field ${field}`);
    const datetime = fl?.type === 'Datetime' || ['created', 'modified'].includes(field);
    if (op === 'like') { w.push(contains(`"${field}"`)); p.push(String(value)); }
    else if (op === 'in' && Array.isArray(value)) { w.push(`"${field}" IN (${value.map(() => '?').join(',') || 'NULL'})`); p.push(...value.map(String)); }
    else if (op === 'empty') w.push(`("${field}" IS NULL OR "${field}"='')`);
    else if (OPS[op]) { w.push(datetime && String(value).length === 10 ? `substr("${field}",1,10) ${OPS[op]} ?` : `IFNULL("${field}",'') ${OPS[op]} ?`); p.push(['Int', 'Check', 'Float', 'Currency', 'Percent'].includes(fl?.type) ? Number(value) : String(value)); }
    else fail(400, 'Unknown filter operator');
  }
  if (q) {
    const cols = ['id', ...d.data.filter((x) => ['Data', 'Phone', 'Email', 'Tags'].includes(x.type) && !x.secret && !x.hidden).map((x) => x.name)];
    const parts = cols.map((c) => contains(`"${c}"`)); const text = String(q); p.push(...cols.map(() => text));
    const tl = d.data.find((x) => x.name === d.title && x.type === 'Link');
    if (tl) { const td = def(tl.options); parts.push(`"${tl.name}" IN (SELECT id FROM ${td.table} WHERE ${contains(`"${td.title}"`)})`); p.push(text); }
    w.push(`(${parts.join(' OR ')})`);
  }
  return [w.join(' AND '), p];
}

export function getList(dt, user, { filters, q, sort = 'modified desc', limit = 50, offset = 0 } = {}) {
  const d = def(dt); const [w, p] = whereFor(dt, user, { filters, q });
  const [sf, dir] = String(sort).split(' ');
  if (!STD.includes(sf) && !d.data.some((x) => x.name === sf && !x.secret)) fail(400, 'Unknown sort field');
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 5000);
  const rows = all(`SELECT * FROM ${d.table} WHERE ${w} ORDER BY "${sf}" ${dir === 'asc' ? 'ASC' : 'DESC'}, id DESC LIMIT ? OFFSET ?`, ...p, lim, Math.max(Number(offset) || 0, 0)).map((r) => hydrate(d, r));
  return { rows, total: get(`SELECT COUNT(*) n FROM ${d.table} WHERE ${w}`, ...p).n, titles: titlesFor(d, rows) };
}

export function titleOf(dt, id) {
  if (!id) return '';
  const d = def(dt); const row = get(`SELECT "${d.title}" t FROM ${d.table} WHERE id=?`, id);
  if (!row) return id;
  const tf = d.data.find((x) => x.name === d.title);
  return tf?.type === 'Link' && tf.options !== dt ? titleOf(tf.options, row.t) : row.t || id;
}
export function titlesFor(d, rows) {
  const out = {};
  const add = (dt, id) => { if (id && !out[`${dt}:${id}`]) out[`${dt}:${id}`] = titleOf(dt, id); };
  for (const r of rows) {
    add('User', r.owner);
    for (const fl of d.data) {
      if (fl.type === 'Link') add(fl.options, r[fl.name]);
      if (fl.type === 'Table') for (const line of r[fl.name] || []) for (const c of fl.fields) if (c.type === 'Link') add(c.options, line[c.name]);
    }
  }
  return out;
}

const PHONE = /^\+?[\d\s()-]{7,20}$/; const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizePhone = (v) => { const s = String(v || '').replace(/[^\d+]/g, ''); return /^[6-9]\d{9}$/.test(s) ? `+91${s}` : /^91[6-9]\d{9}$/.test(s) ? `+${s}` : s; };

export function coerce(fl, v, ctx) {
  if (v === undefined || v === null || v === '') return fl.type === 'Check' ? 0 : fl.type === 'Table' || fl.type === 'MultiSelect' ? [] : null;
  const bad = (m) => fail(400, `${fl.label}: ${m}`, fl.name);
  switch (fl.type) {
    case 'Int': case 'Float': case 'Currency': case 'Percent': {
      const n = Number(v); if (!Number.isFinite(n)) bad('enter a number');
      const min = fl.min ?? (fl.type === 'Currency' || fl.type === 'Percent' || fl.name === 'qty' ? 0 : undefined);
      if (min !== undefined && n < min) bad(`must be ${min} or more`);
      if (fl.max !== undefined && n > fl.max) bad(`must be ${fl.max} or less`);
      if (fl.name === 'qty' && n === 0) bad('must be more than 0');
      return fl.type === 'Int' ? Math.round(n) : Math.round(n * 100) / 100;
    }
    case 'Check': return v && v !== '0' ? 1 : 0;
    case 'Date': if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v))) bad('enter a valid date'); return v;
    case 'Datetime': { const d = new Date(v); if (Number.isNaN(+d)) bad('enter a valid date and time'); return d.toISOString(); }
    case 'Time': if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) bad('enter a valid time'); return v;
    case 'Select': if (!fl.options.includes(v)) bad(`"${v}" is not one of the options`); return v;
    case 'MultiSelect': if (!Array.isArray(v) || v.some((x) => !fl.options.includes(x))) bad('contains an unknown option'); return v;
    case 'Link': if (!get(`SELECT 1 ok FROM ${def(fl.options).table} WHERE id=?`, String(v))) bad(`${fl.options} "${v}" does not exist`); return String(v);
    case 'Phone': if (!PHONE.test(v)) bad('enter a valid phone number'); return normalizePhone(v);
    case 'Email': { const e = String(v).trim().toLowerCase(); if (!EMAIL.test(e)) bad('enter a valid email address'); return e; }
    case 'Attach': if (!ctx.fileAllowed(String(v))) bad('that file is not available'); return String(v);
    case 'Table': {
      if (!Array.isArray(v) || v.length > 500) bad('must be a list of rows');
      return v.map((line, i) => Object.fromEntries(fl.fields.map((c) => {
        const val = coerce(c, line?.[c.name], ctx);
        if (c.reqd && (val === null || val === '')) fail(400, `${fl.label}, row ${i + 1}: ${c.label} is required`, fl.name);
        return [c.name, val];
      })));
    }
    case 'Json': return v;
    default: {
      const s = String(v).trim(); if (s.length > (fl.type === 'Long Text' ? 50000 : 500)) bad('is too long');
      if (fl.pattern && !new RegExp(fl.pattern).test(s)) bad('is not in the expected format');
      return s;
    }
  }
}

export const fileGuard = { check: () => false };
const pack = (fl, v) => (JSONT.has(fl.type) ? JSON.stringify(v ?? (fl.type === 'Json' ? {} : [])) : v ?? null);
const blank = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

function nextId(d, doc) {
  if (d.idField) return doc[d.idField];
  const key = `${d.prefix}-${today().slice(0, 4)}`;
  run('INSERT INTO _counters VALUES(?,1) ON CONFLICT(key) DO UPDATE SET value=value+1', key);
  return `${key}-${String(get('SELECT value FROM _counters WHERE key=?', key).value).padStart(4, '0')}`;
}

export function log(dt, id, kind, text, user) { run('INSERT INTO _activity(doctype,docname,kind,text,user,at) VALUES(?,?,?,?,?,?)', dt, id, kind, text, user.id, now()); }

const editableStates = (d) => new Set(['Draft', 'Returned', d.workflow.states[0]]);
export const isLocked = (d, doc) => !!d.workflow && !editableStates(d).has(doc.status);

function apply(d, doc, data, user, isNew) {
  const ctx = { fileAllowed: (id) => user.system || fileGuard.check(user, id) };
  const locked = !isNew && isLocked(d, doc);
  for (const fl of d.data) {
    if (!(fl.name in data)) continue;
    const protectedField = fl.ro || fl.secret || (d.workflow && fl.name === 'status');
    if (!user.system && protectedField) continue;
    const same = JSON.stringify(data[fl.name] ?? null) === JSON.stringify(doc[fl.name] ?? null);
    if (same && !isNew) continue;
    if (locked && !user.system && !fl.always) {
      if (blank(data[fl.name]) && blank(doc[fl.name])) continue;
      fail(409, `This ${d.name} is ${doc.status} and can no longer be edited`);
    }
    if (!isNew && d.idField === fl.name && doc[fl.name]) { if (data[fl.name] !== doc[fl.name]) fail(400, `${fl.label} can't be changed`, fl.name); continue; }
    doc[fl.name] = coerce(fl, data[fl.name], ctx);
  }
}
function check(d, doc) {
  for (const fl of d.data) if (fl.reqd && blank(doc[fl.name])) fail(400, `${fl.label} is required`, fl.name);
  for (const fl of d.data.filter((x) => x.type === 'Table' && x.fields.some((c) => c.name === 'amount'))) {
    for (const line of doc[fl.name]) line.amount = Math.round(line.qty * line.rate * 100) / 100;
    doc.total = Math.round(doc[fl.name].reduce((s, l) => s + l.amount, 0) * 100) / 100;
    if ('grand_total' in doc) doc.grand_total = Math.round(doc.total * (1 + (doc.gst_percent || 0) / 100) * 100) / 100;
  }
}
function refs(d, doc) {
  run('DELETE FROM _file_refs WHERE doctype=? AND docname=?', d.name, doc.id);
  const put = (v) => v && run('INSERT OR IGNORE INTO _file_refs VALUES(?,?,?)', v, d.name, doc.id);
  for (const fl of d.data) {
    if (fl.type === 'Attach') put(doc[fl.name]);
    if (fl.type === 'Table') for (const c of fl.fields) if (c.type === 'Attach') for (const l of doc[fl.name]) put(l[c.name]);
  }
}

export function insert(dt, data, user = SYSTEM) {
  const d = def(dt);
  const a = access(user, dt).c;
  if (!a || (d.readonly && !user.system)) fail(403, `You can't create a ${dt}`);
  return tx(() => {
    const doc = Object.fromEntries(d.data.map((fl) => [fl.name, fl.default === 'today' ? today() : fl.default ?? (fl.type === 'Check' ? 0 : ['Table', 'MultiSelect'].includes(fl.type) ? [] : fl.type === 'Json' ? {} : null)]));
    apply(d, doc, data, user, true);
    if (a === 'own' && d.ownEmployee) { doc[d.ownEmployee] = employeeOf(user)?.id || fail(400, 'Your login is not linked to an employee record. Ask HR to link it.'); }
    doc.owner = data.owner && user.system ? data.owner : user.id;
    doc.created = data.created && user.system ? data.created : now(); doc.modified = doc.created; doc.modified_by = user.id;
    check(d, doc); hooks[dt]?.before?.(doc, null, user); check(d, doc);
    doc.id = nextId(d, doc);
    if (get(`SELECT 1 ok FROM ${d.table} WHERE id=?`, doc.id)) fail(409, `${dt} "${doc.id}" already exists`);
    const cols = ['id', 'owner', 'created', 'modified', 'modified_by', ...d.data.map((x) => x.name)];
    run(`INSERT INTO ${d.table}(${cols.map((c) => `"${c}"`).join(',')}) VALUES(${cols.map(() => '?').join(',')})`, doc.id, doc.owner, doc.created, doc.modified, doc.modified_by, ...d.data.map((x) => pack(x, doc[x.name])));
    refs(d, doc); log(dt, doc.id, 'created', 'created this', user);
    hooks[dt]?.after?.(doc, null, user); listeners.forEach((l) => l(dt, doc, user));
    return raw(dt, doc.id);
  });
}

export function update(dt, id, data, user = SYSTEM, { quiet } = {}) {
  const d = def(dt);
  return tx(() => {
    const old = raw(dt, id);
    if (!old || !canRead(user, dt, id)) fail(404, `${dt} ${id} was not found`);
    if (!rowAllowed(user, dt, id, 'w') || (d.readonly && !user.system)) fail(403, `You can't edit this ${dt}`);
    if (data.modified && !user.system && data.modified !== old.modified) fail(409, 'Someone else changed this record while you were editing. Reload to see the latest version.');
    const doc = structuredClone(old);
    apply(d, doc, data, user, false); check(d, doc); hooks[dt]?.before?.(doc, old, user); check(d, doc);
    if (access(user, dt).w === 'own' && d.ownEmployee && doc[d.ownEmployee] !== old[d.ownEmployee]) fail(403, 'You can only change your own records');
    const changed = d.data.filter((x) => JSON.stringify(doc[x.name] ?? null) !== JSON.stringify(old[x.name] ?? null));
    if (!changed.length) return old;
    // Keep `modified` strictly increasing so stale edits are always detected.
    const stamp = now(); doc.modified = stamp > old.modified ? stamp : new Date(Date.parse(old.modified) + 1).toISOString(); doc.modified_by = user.id;
    run(`UPDATE ${d.table} SET modified=?, modified_by=?, ${changed.map((x) => `"${x.name}"=?`).join(',')} WHERE id=?`, doc.modified, user.id, ...changed.map((x) => pack(x, doc[x.name])), id);
    refs(d, doc);
    if (!quiet) {
      const show = (x, v) => (blank(v) ? 'empty' : x.type === 'Link' ? titleOf(x.options, v) : JSONT.has(x.type) ? 'updated list' : x.type === 'Check' ? (v ? 'yes' : 'no') : String(v).slice(0, 60));
      const visible = changed.filter((x) => !x.hidden && !x.secret);
      if (visible.length) log(dt, id, 'edit', visible.slice(0, 4).map((x) => (JSONT.has(x.type) || x.type === 'Long Text' ? `updated ${x.label}` : `changed ${x.label} from ${show(x, old[x.name])} to ${show(x, doc[x.name])}`)).join('; '), user);
    }
    hooks[dt]?.after?.(doc, old, user); listeners.forEach((l) => l(dt, doc, user));
    return raw(dt, id);
  });
}

export function remove(dt, id, user) {
  const d = def(dt);
  return tx(() => {
    const doc = raw(dt, id);
    if (!doc || !canRead(user, dt, id)) fail(404, `${dt} ${id} was not found`);
    if (!rowAllowed(user, dt, id, 'd')) fail(403, `You can't delete this ${dt}`);
    if (d.workflow && isLocked(d, doc)) fail(409, `A ${dt} that is ${doc.status} can't be deleted`);
    if (dt === 'User') fail(409, 'Disable the user instead, so their history is kept');
    for (const o of DOCTYPES) for (const fl of o.data) {
      if (fl.type === 'Link' && fl.options === dt) { const r = get(`SELECT id FROM ${o.table} WHERE "${fl.name}"=? AND NOT (? = ? AND id=?)`, id, o.name, dt, id); if (r) fail(409, `This is used in ${o.name} ${r.id}. Remove that link first.`); }
      if (fl.type === 'Table') for (const c of fl.fields) if (c.type === 'Link' && c.options === dt) { const r = get(`SELECT t.id FROM ${o.table} t, json_each(t."${fl.name}") j WHERE json_extract(j.value, ?)=?`, `$.${c.name}`, id); if (r) fail(409, `This is used in ${o.name} ${r.id}. Remove that link first.`); }
    }
    hooks[dt]?.remove?.(doc, user);
    run(`DELETE FROM ${d.table} WHERE id=?`, id); run('DELETE FROM _file_refs WHERE doctype=? AND docname=?', dt, id); run('DELETE FROM _notifications WHERE doctype=? AND docname=?', dt, id);
    log(dt, id, 'deleted', 'deleted this', user);
  });
}

/** Workflow actions this user can take on this document right now. */
export function actionsFor(dt, doc, user) {
  const d = def(dt); if (!d.workflow) return [];
  const admin = isAdmin(user);
  const ownerUser = d.ownEmployee ? raw('Employee', doc[d.ownEmployee])?.user : doc.owner;
  const self = [doc.owner, ownerUser].includes(user.id);
  return d.workflow.transitions.filter((x) => {
    if (![].concat(x.from).includes(doc.status)) return false;
    if (x.noSelf && self && !admin) return false;
    return x.roles.some((r) => {
      if (r === '@owner') return self;
      if (r === '@manager') { const boss = raw('Employee', raw('Employee', doc[d.ownEmployee])?.reports_to); return !!boss && boss.user === user.id; }
      return has(user, r);
    });
  }).map(({ action, to, reason }) => ({ action, to, reason: !!reason }));
}

export function transition(dt, id, action, user, reason) {
  return tx(() => {
    const doc = raw(dt, id);
    if (!doc || !canRead(user, dt, id)) fail(404, `${dt} ${id} was not found`);
    const step = actionsFor(dt, doc, user).find((x) => x.action === action);
    if (!step) fail(403, `You can't ${action.toLowerCase()} this ${dt} right now`);
    if (step.reason && !String(reason || '').trim()) fail(400, 'Add a reason so the requester knows what to fix');
    log(dt, id, 'workflow', `${step.to}${reason ? `: ${String(reason).trim().slice(0, 500)}` : ''}`, user);
    const out = update(dt, id, { status: step.to }, { ...SYSTEM, id: user.id }, { quiet: true });
    hooks[dt]?.moved?.(out, action, user, reason);
    return raw(dt, id);
  });
}

export function report(dt, user, { group, measure, filters, q }) {
  const d = def(dt);
  if (!d.groupBy?.includes(group)) fail(400, 'This report grouping is not available');
  if (measure && !d.measures?.includes(measure)) fail(400, 'This measure is not available');
  const [w, p] = whereFor(dt, user, { filters, q }); const fl = d.data.find((x) => x.name === group);
  const agg = measure === 'progress' ? 'AVG' : 'SUM';
  return all(`SELECT IFNULL("${group}",'') k, COUNT(*) n ${measure ? `, ${agg}("${measure}") v` : ''} FROM ${d.table} WHERE ${w} GROUP BY k ORDER BY n DESC LIMIT 200`, ...p)
    .map((r) => ({ key: r.k, label: r.k ? (fl.type === 'Link' ? titleOf(fl.options, r.k) : r.k) : 'Not set', count: r.n, value: measure ? r.v || 0 : r.n }));
}
