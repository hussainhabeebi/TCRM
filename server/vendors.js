// Vendors and contractors work from a private link, without a login. A link shows one vendor's
// own records only, stops on its date, and nothing sent through it is final until staff accept it.
import crypto from 'node:crypto';
import express from 'express';
import { all, get, run, now, today, addDays, day, inr, settings, tx } from './db.js';
import { AppError, SYSTEM, access, find, insert, log, raw, titleOf, update } from './engine.js';
import { limit } from './auth.js';
import { managersOf, notify, ticks, usersWith } from './automation.js';
import { readFile, saveFile } from './store.js';
import { blockedReason, queueWhatsApp } from './messaging.js';
import { billed, lateBy, outside, tellVendor } from './construction.js';

const bad = (m, field) => { throw new AppError(400, m, field); };
const pub = (o, ...k) => Object.fromEntries(k.map((x) => [x, o[x]]));

// ── Uploads from people outside the staff: pictures and PDF only, judged by their first bytes
const KINDS = [['image/jpeg', [0xff, 0xd8, 0xff]], ['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/webp', [0x52, 0x49, 0x46, 0x46]], ['application/pdf', [0x25, 0x50, 0x44, 0x46]]];
export function keepUpload(req, owner) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) bad('The file is empty'); const mime = KINDS.find(([, b]) => b.every((x, i) => req.body[i] === x))?.[0]; if (!mime) bad('Send a photo (JPG, PNG, WebP) or a PDF');
  const f = { id: crypto.randomUUID(), name: String(req.query.name || 'photo').replace(/[\\/\r\n"]/g, '_').slice(0, 150), mime, size: req.body.length }; saveFile(f.id, req.body); run('INSERT INTO _files VALUES(?,?,?,?,?,?)', f.id, f.name, f.mime, f.size, owner, now()); return f;
}

// ── Links
let seenAt = process.env.PUBLIC_URL || ''; // where staff opened the app, used until an address is saved in Settings
export const rememberSite = (origin) => { if (!process.env.PUBLIC_URL) seenAt = origin; };
export const siteUrl = () => (settings().site_url || seenAt).replace(/\/+$/, '');
export function linkFor(supplier, user = SYSTEM, { fresh } = {}) {
  if (!user.system && !access(user, 'Vendor Link').c) throw new AppError(403, "You can't share vendor links"); const s = raw('Supplier', supplier); if (!s) bad('Choose a vendor'); if (s.status === 'Blocked') bad('This vendor is blocked');
  let l = find('Vendor Link', "supplier=? AND active=1 AND expires>=? ORDER BY expires DESC", supplier, addDays(today(), 3))[0];
  if (l && fresh) { update('Vendor Link', l.id, { active: 0 }, SYSTEM); l = null; }
  l ||= insert('Vendor Link', { supplier, expires: addDays(today(), 90), token: crypto.randomBytes(24).toString('hex'), owner: user.id }, SYSTEM); return { id: l.id, path: `/v/${l.token}`, expires: l.expires };
}
outside.link = (supplier) => { const s = siteUrl(); return s ? s + linkFor(supplier).path : ''; };

/** Asks vendors for prices on a material request. */
export function inviteVendors(request, suppliers, user) {
  if (!access(user, 'Quote Invite').c) throw new AppError(403, "You can't ask vendors for prices"); const m = raw('Material Request', request); if (!['Pending Approval', 'Approved'].includes(m?.status)) bad('Submit this request for approval first');
  const list = [...new Set(suppliers || [])].map((id) => raw('Supplier', id)).filter((s) => s?.status === 'Active'); if (!list.length) bad('Choose at least one active vendor'); let n = 0; const links = [];
  for (const s of list) {
    if (!get('SELECT 1 ok FROM t_quote_invite WHERE material_request=? AND supplier=?', m.id, s.id)) { insert('Quote Invite', { supplier: s.id, material_request: m.id, reply_by: addDays(today(), 2), owner: user.id }, SYSTEM); n++; }
    const url = siteUrl() + linkFor(s.id, user).path; const text = `Hello ${s.contact_person || s.supplier_name}, please send your price for: ${m.items.map((i) => `${i.qty} ${i.unit || ''} ${titleOf('Item', i.item)}`).join(', ')}. Needed by ${day(m.required_by)}. Enter your price here: ${url}`;
    let sent = false; if (s.phone && !blockedReason(s.phone, 'Vendor Message')) { queueWhatsApp(s.phone, 'Price request', text, { purpose: 'Vendor Message', params: { name: s.supplier_name } }); sent = true; } links.push({ id: s.id, name: s.supplier_name, phone: s.phone, text, sent });
  }
  log('Material Request', m.id, 'edit', `asked ${list.map((s) => s.supplier_name).join(', ')} for prices`, user); return { message: n ? `${n} vendor${n > 1 ? 's' : ''} asked for a price` : 'These vendors were already asked', links };
}

// ── The page behind a link
export const vendorPortal = express.Router();
const wrap = (fn) => async (req, res) => { const out = await fn(req, res); if (!res.headersSent) res.json(out ?? { ok: true }); };
vendorPortal.use('/:token', (req, res, next) => {
  limit(`vendor:${req.ip}`, 300, 600); const t = String(req.params.token); const l = /^[0-9a-f]{48}$/.test(t) && find('Vendor Link', 'token=? AND active=1', t)[0]; const s = l && raw('Supplier', l.supplier);
  if (!l || l.expires < today() || !s || s.status === 'Blocked') { limit(`vendorbad:${req.ip}`, 30, 600); throw new AppError(404, 'This link has stopped working. Ask us for a new one.'); }
  req.link = l; req.vendor = s; next();
});
const mine = (dt, id, s) => { const d = raw(dt, String(id)); if (!d || d.supplier !== s.id) throw new AppError(404, 'This record was not found'); return d; };
const ownFile = (id, s) => { if (!id) return null; if (!get('SELECT 1 ok FROM _files WHERE id=? AND owner=?', String(id), `vendor:${s.id}`)) bad('Upload the file again'); return String(id); };
const by = (s) => ({ ...SYSTEM, id: 'system', full_name: s.supplier_name });
export function vendorView(s) {
  const c = settings(); const names = (rows) => rows.map((i) => ({ ...i, name: titleOf('Item', i.item) }));
  return {
    company: c.company, phone: c.phone, vendor: s.supplier_name, contact: s.contact_person,
    quotes: find('Quote Invite', "supplier=? AND status<>'Declined' ORDER BY created DESC LIMIT 20", s.id).map((q) => { const m = raw('Material Request', q.material_request); const mineQ = raw('Supplier Quotation', q.quotation); const open = ['Pending Approval', 'Approved'].includes(m.status) && (!mineQ || mineQ.status === 'Received'); return open || mineQ ? { id: q.id, open, status: mineQ && !open ? mineQ.status : q.status, project: titleOf('Project', m.project), required_by: m.required_by, reply_by: q.reply_by, items: names(m.items), mine: mineQ && { rates: Object.fromEntries(mineQ.items.map((i) => [i.item, i.rate])), delivery_days: mineQ.delivery_days, payment_terms: mineQ.payment_terms, total: mineQ.total } } : null; }).filter(Boolean),
    orders: find('Purchase Order', "supplier=? AND status IN ('Ordered','Delivered') ORDER BY status DESC, expected_delivery DESC LIMIT 20", s.id).map((o) => ({ ...pub(o, 'id', 'status', 'expected_delivery', 'vendor_date', 'vendor_note', 'delivered_on', 'grand_total', 'invoice_no'), has_invoice: !!o.invoice, project: titleOf('Project', o.project), items: names(o.items) })),
    works: find('Work Order', "supplier=? AND status IN ('Active','Completed') ORDER BY status, end_date LIMIT 20", s.id).map((w) => { const done = billed(w.id); return { ...pub(w, 'id', 'title', 'status', 'tower', 'end_date', 'total', 'retention_percent'), project: titleOf('Project', w.project), lines: w.lines.map((l) => ({ ...pub(l, 'work', 'qty', 'unit', 'rate'), billed: done[l.work.toLowerCase()] || 0 })), bills: find('RA Bill', "work_order=? AND status<>'Cancelled' ORDER BY id", w.id).map((b) => ({ ...pub(b, 'id', 'title', 'status', 'total', 'retention', 'net_payable') })) }; }),
    snags: find('Snag', "supplier=? AND status IN ('Open','Assigned','Fixed') ORDER BY due_date LIMIT 40", s.id).map((x) => ({ ...pub(x, 'id', 'title', 'status', 'due_date', 'details', 'photo', 'severity'), unit: titleOf('Unit', x.unit), project: titleOf('Project', x.project) })),
    payments: find('Vendor Payment', "supplier=? AND status<>'Cancelled' ORDER BY due_date DESC LIMIT 30", s.id).map((p) => ({ ...pub(p, 'id', 'title', 'status', 'amount', 'due_date', 'paid_on', 'reference') })),
  };
}
vendorPortal.get('/:token', wrap((req) => { const l = req.link; if (!l.last_opened || Date.parse(now()) - Date.parse(l.last_opened) > 36e5) update('Vendor Link', l.id, { last_opened: now() }, SYSTEM, { quiet: true }); return vendorView(req.vendor); }));
vendorPortal.post('/:token/file', express.raw({ type: '*/*', limit: '12mb' }), wrap((req) => { limit(`vfile:${req.vendor.id}`, 40, 3600); return pub(keepUpload(req, `vendor:${req.vendor.id}`), 'id', 'name'); }));
vendorPortal.get('/:token/file/:id', (req, res) => {
  const f = get('SELECT * FROM _files WHERE id=?', req.params.id); const ok = f && (f.owner === `vendor:${req.vendor.id}` || get('SELECT 1 ok FROM t_snag WHERE supplier=? AND (photo=? OR fixed_photo=?)', req.vendor.id, f.id, f.id)); if (!ok) return res.status(404).json({ error: 'File not found' });
  res.set({ 'Content-Type': KINDS.some(([m]) => m === f.mime) ? f.mime : 'application/octet-stream', 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=300' }); res.end(readFile(f.id));
});
const send = (path, fn) => vendorPortal.post(`/:token/${path}`, wrap((req) => { limit(`vsend:${req.vendor.id}`, 60, 3600); tx(() => fn(req.vendor, req.body, req.params.id)); return vendorView(raw('Supplier', req.vendor.id)); }));
send('quote/:id', (s, b, id) => {
  const q = mine('Quote Invite', id, s); const m = raw('Material Request', q.material_request); if (!['Pending Approval', 'Approved'].includes(m.status)) bad('This request is closed');
  if (b.decline) { update('Quote Invite', q.id, { status: 'Declined', note: String(b.note || '').slice(0, 300) || null }, by(s)); return notify(usersWith('Purchase Manager'), `${s.supplier_name} can't quote for ${m.title}`, 'Material Request', m.id, { tone: 'warning' }); }
  const items = m.items.filter((i) => Number(b.rates?.[i.item]) > 0).map((i) => ({ item: i.item, qty: i.qty, unit: i.unit, rate: Number(b.rates[i.item]) })); if (!items.length) bad('Enter at least one rate'); const days = Number(b.delivery_days); if (!(days >= 0 && days <= 365)) bad('Enter the delivery time in days', 'delivery_days');
  const v = { items, delivery_days: days, payment_terms: String(b.payment_terms || '').slice(0, 200) || s.payment_terms, valid_till: addDays(today(), 15), date: today() }; const have = raw('Supplier Quotation', q.quotation); if (have && have.status !== 'Received') bad('This price was already decided');
  const sq = have ? update('Supplier Quotation', have.id, v, by(s)) : insert('Supplier Quotation', { ...v, supplier: s.id, material_request: m.id }, SYSTEM); update('Quote Invite', q.id, { status: 'Quoted', quotation: sq.id }, by(s)); notify(usersWith('Purchase Manager'), `${s.supplier_name} quoted ${inr(sq.total)} for ${m.title}`, 'Supplier Quotation', sq.id, { tone: 'success' });
});
send('order/:id', (s, b, id) => {
  const o = mine('Purchase Order', id, s); const patch = {};
  if (b.vendor_date) { if (o.status !== 'Ordered') bad('This order is already delivered'); if (!/^\d{4}-\d\d-\d\d$/.test(b.vendor_date) || b.vendor_date < today() || b.vendor_date > addDays(today(), 365)) bad('Choose a coming date', 'vendor_date'); patch.vendor_date = b.vendor_date; } if (b.note !== undefined) patch.vendor_note = String(b.note).slice(0, 300) || null;
  if (b.invoice) { patch.invoice = ownFile(b.invoice, s); patch.invoice_no = String(b.invoice_no || '').slice(0, 60) || o.invoice_no; } if (!Object.keys(patch).length) bad('Choose a date or add your invoice'); update('Purchase Order', o.id, patch, by(s));
  if (patch.vendor_date) { const late = patch.vendor_date > o.expected_delivery; notify([...usersWith('Purchase Manager'), ...(late ? managersOf(o.project) : [])], `${s.supplier_name}: ${o.id} arrives ${day(patch.vendor_date)}${late ? `, ${lateBy({ ...o, ...patch })} days late` : ''}`, 'Purchase Order', o.id, { tone: late ? 'danger' : 'success' }); } if (patch.invoice) notify(usersWith('Purchase Manager'), `Invoice from ${s.supplier_name} for ${o.id}`, 'Purchase Order', o.id);
});
send('bill/:id', (s, b, id) => {
  const w = mine('Work Order', id, s); if (w.status !== 'Active') bad('This work order is closed'); if (get("SELECT 1 ok FROM t_ra_bill WHERE work_order=? AND status IN ('To Measure','Pending Approval')", w.id)) bad('Your last bill is still being checked'); const done = billed(w.id);
  const lines = w.lines.map((l) => { const n = Number(b.claims?.[l.work]) || 0; const left = l.qty - (done[l.work.toLowerCase()] || 0); if (n < 0 || n > left + 0.001) bad(`${l.work}: up to ${Math.round(left * 100) / 100} ${l.unit || ''} can be billed`); return n > 0 ? { work: l.work, boq_item: l.boq_item, claimed: n, qty: n, unit: l.unit, rate: l.rate } : null; }).filter(Boolean); if (!lines.length) bad('Enter how much work is finished');
  insert('RA Bill', { work_order: w.id, lines, invoice: ownFile(b.invoice, s), photo: ownFile(b.photo, s), notes: String(b.note || '').slice(0, 1000) || null }, SYSTEM);
});
send('snag/:id', (s, b, id) => { const x = mine('Snag', id, s); if (!['Open', 'Assigned'].includes(x.status)) bad('This repair is already being checked'); const photo = ownFile(b.photo, s); if (!photo) bad('Add a photo of the repair'); update('Snag', x.id, { status: 'Fixed', fixed_photo: photo, fix_note: String(b.note || '').slice(0, 1000) || null }, by(s)); });

// ── Chasing: a reminder, a second one, then the manager. Each closes by itself once the work is done.
const STEPS = ['First Reminder', 'Second Reminder', 'Escalated'];
function waiting(d) {
  const out = []; const add = (o) => out.push(o); const vendor = (id) => titleOf('Supplier', id);
  if (settings().chase_vendors) {
    for (const q of find('Quote Invite', "status='Waiting' AND reply_by<?", d)) { const m = raw('Material Request', q.material_request); if (['Pending Approval', 'Approved'].includes(m.status)) add({ key: `qi:${q.id}`, dt: 'Quote Invite', id: q.id, title: `Price for ${m.title}`, supplier: q.supplier, text: `we are waiting for your price for "${m.title}".`, boss: usersWith('Purchase Manager') }); }
    for (const o of find('Purchase Order', "status='Ordered' AND expected_delivery<=?", addDays(d, 2))) { const late = o.expected_delivery < d && !(o.vendor_date >= d); if (late || !o.vendor_date) add({ key: `po:${o.id}:${late ? 'late' : 'soon'}`, dt: 'Purchase Order', id: o.id, title: late ? `Late delivery on ${o.id}` : `Delivery date for ${o.id}`, supplier: o.supplier, text: late ? `order ${o.id} was due on ${day(o.expected_delivery)}. When will it arrive?` : `please confirm that order ${o.id} arrives on ${day(o.expected_delivery)}.`, boss: [...usersWith('Purchase Manager'), ...managersOf(o.project)] }); }
    for (const x of find('Snag', "status='Assigned' AND supplier<>'' AND due_date<?", d)) add({ key: `sn:${x.id}:${x.reopened || 0}`, dt: 'Snag', id: x.id, title: `Repair: ${x.title}`, supplier: x.supplier, text: `the repair "${x.title}"${x.unit ? ` in ${titleOf('Unit', x.unit)}` : ''} was due on ${day(x.due_date)}. Please finish it and send a photo.`, boss: managersOf(x.project) });
  }
  const staff = (o) => add({ ...o, who: titleOf('User', o.user) });
  for (const x of find('Task', "status IN ('Open','Working') AND assigned_to<>'' AND due_date<?", d)) staff({ key: `ta:${x.id}:${x.due_date}`, dt: 'Task', id: x.id, title: x.title, user: x.assigned_to, boss: managersOf(x.project) });
  for (const x of find('Snag', "status='Fixed' AND assigned_to<>'' AND fixed_on<?", addDays(d, -1))) staff({ key: `sc:${x.id}:${x.reopened || 0}`, dt: 'Snag', id: x.id, title: `Check the repair: ${x.title}`, user: x.assigned_to, boss: managersOf(x.project) });
  for (const x of find('RA Bill', "status='To Measure' AND date<?", addDays(d, -1))) { const u = get("SELECT user FROM _notifications WHERE doctype='RA Bill' AND docname=? ORDER BY id LIMIT 1", x.id)?.user || managersOf(x.project)[0]; if (u) staff({ key: `rb:${x.id}`, dt: 'RA Bill', id: x.id, title: `Measure: ${x.title}`, user: u, boss: managersOf(x.project) }); }
  for (const x of find('Change Request', "status='Requested' AND created<?", new Date(Date.parse(`${d}T00:00:00Z`) - 2 * 864e5).toISOString())) staff({ key: `cr:${x.id}`, dt: 'Change Request', id: x.id, title: `Price the change: ${x.title}`, user: managersOf(x.project)[0], boss: usersWith('Management') });
  return out.map((o) => ({ ...o, who: o.who || vendor(o.supplier) }));
}
export function chase(at = new Date()) {
  const d = today(at); const t = at.toISOString(); const list = waiting(d); const keys = new Set(list.map((x) => x.key)); const open = new Map(find('Chase', "status='Open'").map((c) => [c.chase_key, c]));
  for (const c of open.values()) if (!keys.has(c.chase_key)) update('Chase', c.id, { status: 'Closed' }, SYSTEM, { quiet: true });
  for (const x of list) {
    const c = open.get(x.key); if (c && (c.level === 'Escalated' || c.next_at > t)) continue; const step = c ? STEPS.indexOf(c.level) + 1 : 0; let channel = 'App';
    if (step === 2) notify(x.boss, `No answer after two reminders: ${x.title} (${x.who})`, x.dt, x.id, { tone: 'danger', dedupe: `chase:${x.key}:3` });
    else if (x.supplier) { channel = tellVendor(x.supplier, x.text) ? 'WhatsApp' : 'Not sent'; if (channel === 'Not sent') notify(usersWith('Purchase Manager'), `Call ${x.who}: ${x.title}`, x.dt, x.id, { tone: 'warning', dedupe: `chase:${x.key}:${step}` }); }
    else notify(x.user, `${step ? 'Second reminder' : 'Reminder'}: ${x.title}`, x.dt, x.id, { tone: 'warning', dedupe: `chase:${x.key}:${step}` });
    const v = { level: STEPS[step], channel: step === 2 ? 'Manager told' : channel, next_at: new Date(+at + 864e5).toISOString() }; if (c) update('Chase', c.id, v, SYSTEM, { quiet: true }); else insert('Chase', { ...v, title: x.title, who: x.who, about: x.dt, about_id: x.id, chase_key: x.key }, SYSTEM);
  }
  run("DELETE FROM t_chase WHERE status='Closed' AND modified<?", new Date(+at - 60 * 864e5).toISOString()); return all("SELECT level, COUNT(*) n FROM t_chase WHERE status='Open' GROUP BY level");
}
let ran = ''; ticks.push(({ at, t }) => { const hour = t.slice(0, 13); if (ran !== hour) { ran = hour; chase(at); } });
