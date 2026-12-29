// The building side: stages, stock, BOQ, contractors, bills, defects and change requests,
// and what each event starts next. Anything that costs money or changes a contract is only drafted here.
import { all, get, today, addDays, daysBetween, day, inr, settings } from './db.js';
import { AppError, SYSTEM, access, find, hooks, insert, log, raw, titleOf, update } from './engine.js';
import { STAGES } from './meta.js';
import { managersOf, notify, ticks, usersWith } from './automation.js';
import { blockedReason, queueWhatsApp, tell } from './messaging.js';

const bad = (m, field) => { throw new AppError(400, m, field); };
const round = (n, d = 2) => Math.round((n || 0) * 10 ** d) / 10 ** d;
const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
export const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
/** Adds a step after a rule that another module already has. */
function also(dt, name, fn) { const h = (hooks[dt] ||= {}); const first = h[name]; h[name] = (...a) => { first?.(...a); fn(...a); }; }
const portalUsers = (customer) => (customer ? find('User', 'enabled=1 AND customer=?', customer).map((u) => u.id) : []);
export const tellBuyer = (customer, title, dt, id) => notify(portalUsers(customer), title, dt, id);
export const engineersOf = (projectId) => (raw('Project', projectId)?.team || []).map((m) => raw('Employee', m.employee)?.user).filter((u) => u && raw('User', u)?.enabled && raw('User', u).roles.includes('Site Engineer'));
export const OPEN_BOOKING = "status IN ('Reserved','Confirmed')";
/** Bookings of a project, or of one tower in it. */
export const bookingsIn = (project, tower) => find('Booking', `project=? AND ${OPEN_BOOKING}`, project).filter((b) => !tower || same(raw('Unit', b.unit)?.tower, tower));

// ── Vendors are told through WhatsApp when automatic messages are on. `vendorLink` is filled in by vendors.js.
export const outside = { link: () => '' };
export function tellVendor(supplier, text) {
  const s = raw('Supplier', supplier); if (!s?.phone || !settings().auto_messages) return false; const url = outside.link(s.id);
  return tell(s.phone, 'Vendor Message', `Hello ${s.contact_person || s.supplier_name}, ${text}${url ? `\n\nOpen your page: ${url}` : ''}`, { name: s.supplier_name })?.status === 'Queued';
}

// ── Units: holds, stages and handover
export function holdUnit(id, user, { lead, days = 3 } = {}) {
  if (!access(user, 'Booking').c) throw new AppError(403, "You can't hold units"); const u = raw('Unit', id); if (u.status !== 'Available') bad(`Unit ${u.unit_no} is ${u.status.toLowerCase()}`);
  if (lead && !raw('Lead', lead)) bad('Choose a lead', 'lead'); const until = addDays(today(), Math.max(1, Math.min(14, Number(days) || 3)));
  update('Unit', id, { status: 'Held', held_for: lead || null, held_until: until }, SYSTEM, { quiet: true }); log('Unit', id, 'edit', `held this until ${day(until)}${lead ? ` for ${titleOf('Lead', lead)}` : ''}`, user); return { message: `Held until ${day(until)}` };
}
export function releaseUnit(id, user) { const u = raw('Unit', id); if (u.status !== 'Held') bad('This unit is not on hold'); update('Unit', id, { status: 'Available', held_for: null, held_until: null }, SYSTEM, { quiet: true }); log('Unit', id, 'edit', 'released the hold', user); return { message: 'Unit is available again' }; }
hooks.Unit = { before(doc, old) { if (doc.tower) doc.tower = doc.tower.trim(); if (old && ['unit_no', 'project', 'tower'].every((k) => same(old[k], doc[k]))) return; const x = get("SELECT id FROM t_unit WHERE project=? AND lower(unit_no)=lower(?) AND lower(IFNULL(tower,''))=lower(IFNULL(?,'')) AND id<>?", doc.project, doc.unit_no, doc.tower, doc.id || ''); if (x) bad(`${doc.unit_no} already exists in this project`, 'unit_no'); } };
also('Booking', 'after', (doc, old) => {
  const unit = raw('Unit', doc.unit); const patch = { held_for: null, held_until: null };
  if (doc.status === 'Handed Over' && old?.status !== 'Handed Over') { const t = today(); Object.assign(patch, { work_stage: 'Handed Over', handed_over_on: t, warranty_till: addDays(t, Math.round(settings().defect_months * 30.4)) }); }
  if (Object.entries(patch).some(([k, v]) => (unit[k] ?? null) !== v)) update('Unit', unit.id, patch, SYSTEM, { quiet: true });
});
/** Adds the homes of a new tower in one go. */
export function addTower({ project, tower, floors, per_floor, first_floor = 1, types = [], prefix }, user) {
  if (!access(user, 'Unit').c) throw new AppError(403, "You can't add units"); if (!raw('Project', project)) bad('Choose a project', 'project');
  const name = String(tower || '').trim(); const F = Math.round(Number(floors)); const N = Math.round(Number(per_floor)); const start = Math.round(Number(first_floor)); if (!name || name.length > 40) bad('Name the tower', 'tower'); if (!(F >= 1 && F <= 80)) bad('Enter 1 to 80 floors', 'floors'); if (!(N >= 1 && N <= 30)) bad('Enter 1 to 30 homes on each floor', 'per_floor'); if (F * N > 600) bad('Add at most 600 homes at a time', 'floors');
  if (!Array.isArray(types) || !types.length) bad('Say what kind of homes these are', 'types'); const p = String(prefix ?? name).trim(); let n = 0;
  for (let i = 0; i < F; i++) for (let k = 1; k <= N; k++) { const x = types[(k - 1) % types.length] || {}; insert('Unit', { unit_no: `${p}-${start + i}${String(k).padStart(2, '0')}`, project, tower: name, floor: start + i, unit_type: x.unit_type, area: x.area, price: x.price }, user); n++; }
  return { message: `${n} homes added to ${name}` };
}

// ── Stage complete → units move on, payment requests and a buyer update are drafted
export function reportStage(id, { photo, note }, user) {
  const m = raw('Milestone', id); if (!m) bad('Choose a stage', 'milestone'); if (m.status === 'Achieved') bad('This stage is already confirmed', 'milestone'); if (!photo) bad('Add a photo of the finished stage', 'photo');
  const open = get("SELECT COUNT(*) n FROM t_task WHERE milestone=? AND status NOT IN ('Completed','Cancelled')", id).n;
  update('Milestone', id, { photo, reported_by: user.system ? null : user.id, reported_on: today(), photo_note: open ? `${open} task${open > 1 ? 's' : ''} for this stage still open` : null }, SYSTEM, { quiet: true }); log('Milestone', id, 'workflow', `complete at site, waiting for confirmation${note ? `: ${note}` : ''}`, user);
  notify(managersOf(m.project).filter((u) => u !== user.id), `Confirm this stage: ${m.title}, ${titleOf('Project', m.project)}`, 'Milestone', id, { tone: 'warning' });
}
also('Milestone', 'before', (doc) => { if (doc.tower && !get('SELECT 1 ok FROM t_unit WHERE project=? AND lower(tower)=lower(?)', doc.project, doc.tower)) bad(`No units are in "${doc.tower}"`, 'tower'); });
also('Milestone', 'after', (doc, old) => {
  if (doc.status !== 'Achieved' || old?.status === 'Achieved') return;
  if (doc.stage) for (const u of find('Unit', 'project=?', doc.project)) if ((!doc.tower || same(u.tower, doc.tower)) && STAGES.indexOf(u.work_stage || STAGES[0]) < STAGES.indexOf(doc.stage)) update('Unit', u.id, { work_stage: doc.stage }, SYSTEM, { quiet: true });
  if (old) draftDemand(doc);
});
export function draftDemand(m) {
  if (get("SELECT 1 ok FROM t_stage_demand WHERE milestone=? AND status<>'Cancelled'", m.id)) return null; const buyers = bookingsIn(m.project, m.tower); if (!buyers.length) return null;
  const p = raw('Project', m.project); const next = find('Milestone', "project=? AND status='Pending' ORDER BY due_date", p.id).find((x) => !x.tower || !m.tower || same(x.tower, m.tower));
  const upd = insert('Project Update', { title: `${m.title}${m.tower ? `, ${m.tower}` : ''}`, project: p.id, tower: m.tower, published: 0, image: m.photo, content: `${m.title} is finished${m.tower ? ` in ${m.tower}` : ''} at ${p.project_name}. ${p.progress ? `The project is now ${Math.round(p.progress)}% complete.` : ''}${next ? ` Next: ${next.title.toLowerCase()}.` : ''}`.trim() }, SYSTEM);
  const due = m.demand_percent > 0 ? buyers.filter((b) => !get('SELECT 1 ok FROM t_payment WHERE booking=? AND milestone=?', b.id, m.id)).map((b) => ({ booking: b.id, customer: b.customer, unit: b.unit, sum: round((b.value * m.demand_percent) / 100, 0) })) : [];
  if (!due.length) { notify(managersOf(p.id), `Check this buyer update: ${upd.title}`, 'Project Update', upd.id); return null; }
  const d = insert('Stage Demand', { title: `${m.title}, ${m.demand_percent}%`, project: p.id, tower: m.tower, milestone: m.id, due_date: addDays(today(), settings().demand_days), buyers: due, project_update: upd.id }, SYSTEM);
  notify(usersWith('Sales Manager'), `Payment requests ready: ${due.length} buyer${due.length > 1 ? 's' : ''}, ${inr(d.total)} for ${m.title}`, 'Stage Demand', d.id, { tone: 'warning' }); return d;
}
hooks['Stage Demand'] = {
  before(doc) { doc.total = sum(doc.buyers, (b) => b.sum); for (const b of doc.buyers) { const k = raw('Booking', b.booking); if (k.project !== doc.project) bad(`${b.booking} belongs to another project`, 'buyers'); b.customer = k.customer; b.unit = k.unit; } if (new Set(doc.buyers.map((b) => b.booking)).size !== doc.buyers.length) bad('Each booking can appear only once', 'buyers'); },
  moved(doc, action, user) {
    if (action !== 'Approve and send') return; const m = raw('Milestone', doc.milestone); const p = titleOf('Project', doc.project); let sent = 0;
    if (doc.due_date < today()) bad('Choose a payment date that has not passed', 'due_date');
    if (doc.project_update) update('Project Update', doc.project_update, { published: 1 }, SYSTEM);
    for (const b of doc.buyers) {
      const k = raw('Booking', b.booking); if (k.status === 'Cancelled' || get('SELECT 1 ok FROM t_payment WHERE booking=? AND milestone=?', k.id, m.id)) continue;
      const pay = insert('Payment', { description: m.title, booking: k.id, milestone: m.id, due_date: doc.due_date, amount: b.sum }, SYSTEM); const c = raw('Customer', k.customer); const unit = titleOf('Unit', k.unit);
      tellBuyer(c.id, `${m.title} is finished. Payment of ${inr(b.sum)} is due ${day(doc.due_date)}`, 'Payment', pay.id);
      if (c.phone && !blockedReason(c.phone, 'Stage Payment', c.language)) { queueWhatsApp(c.phone, m.title, `Hello ${c.customer_name}, ${m.title.toLowerCase()} is finished for your home ${unit} at ${p}. As agreed, ${inr(b.sum)} is due by ${day(doc.due_date)}. You can see the photo and your payment plan in the customer app.`, { purpose: 'Stage Payment', language: c.language, params: { name: c.customer_name, project: p, amount: inr(b.sum), date: day(doc.due_date) } }); sent++; }
    }
    log('Stage Demand', doc.id, 'edit', sent ? `queued ${sent} WhatsApp message${sent > 1 ? 's' : ''}` : 'added the payments to the customer app. WhatsApp messages could not be sent', user);
  },
};

// ── Stock at each site
const IN = ['Received', 'Count: More Found']; const SIGN = `CASE WHEN type IN ('${IN.join("','")}') THEN quantity ELSE -quantity END`;
export const stockOf = (project, item) => round(get(`SELECT IFNULL(SUM(${SIGN}),0) n FROM t_stock_entry WHERE project=? AND item=?`, project, item).n);
export const usedQty = (project, item, since = '') => get("SELECT IFNULL(SUM(quantity),0) n FROM t_stock_entry WHERE project=? AND item=? AND type='Used' AND date>=?", project, item, since).n;
export const stockAt = (project) => all(`SELECT item, SUM(${SIGN}) qty, MAX(date) last FROM t_stock_entry WHERE project=? GROUP BY item`, project).map((r) => { const i = raw('Item', r.item); const daily = usedQty(project, r.item, addDays(today(), -14)) / 14; return { item: r.item, name: i.item_name, unit: i.unit, qty: round(r.qty), last: r.last, days_left: daily > 0 ? Math.max(0, Math.floor(r.qty / daily)) : null, low: i.reorder_level > 0 ? r.qty < i.reorder_level : daily > 0 && r.qty / daily < 5 }; }).sort((a, b) => b.low - a.low || a.name.localeCompare(b.name));
hooks['Stock Entry'] = { before(doc) { if (!doc.quantity) bad('Enter a quantity', 'quantity'); }, after(doc, old, user) { const left = stockOf(doc.project, doc.item); if (left < 0 && !old) notify(managersOf(doc.project), `Stock is below zero: ${titleOf('Item', doc.item)} at ${titleOf('Project', doc.project)}. Check the entries`, 'Stock Entry', doc.id, { tone: 'warning', dedupe: `neg:${doc.project}:${doc.item}:${today()}` }); if (!old && doc.type === 'Used' && left >= 0) { const lvl = raw('Item', doc.item).reorder_level; if (lvl > 0 && left < lvl) reportLow({ project: doc.project, item: doc.item }, user); } } };

const waitingFor = (project, item) => all("SELECT m.id FROM t_material_request m, json_each(m.items) j WHERE m.project=? AND m.status IN ('Draft','Pending Approval','Approved','Ordered') AND json_extract(j.value,'$.item')=? LIMIT 1", project, item)[0]?.id;
/** The vendor most likely to do well for this material, from what really happened before. */
export function suggestVendor(item) {
  const i = raw('Item', item); const rows = all("SELECT q.supplier s, json_extract(j.value,'$.rate') rate, q.delivery_days days, q.date d FROM t_supplier_quotation q, json_each(q.items) j WHERE json_extract(j.value,'$.item')=? UNION ALL SELECT p.supplier, json_extract(j.value,'$.rate'), NULL, substr(p.created,1,10) FROM t_purchase_order p, json_each(p.items) j WHERE json_extract(j.value,'$.item')=? AND p.status<>'Cancelled' ORDER BY 4 DESC", item, item);
  const by = new Map(); for (const r of rows) if (!by.has(r.s)) by.set(r.s, r); const low = Math.min(...[...by.values()].map((r) => r.rate));
  const out = [...by.values()].map((r) => { const s = raw('Supplier', r.s); return s.status === 'Active' ? { id: s.id, name: s.supplier_name, rate: r.rate, points: (s.score ?? 60) - ((r.rate - low) / (low || 1)) * 200, why: [`last rate ${inr(r.rate)}`, s.score !== null && `score ${s.score}`, r.days && `${r.days} days`].filter(Boolean).join(', ') } : null; }).filter(Boolean).sort((a, b) => b.points - a.points);
  if (out[0]) return out[0]; const s = find('Supplier', "status='Active' ORDER BY IFNULL(score,0) DESC").find((x) => x.category && i.item_name.toLowerCase().includes(x.category.toLowerCase())); return s ? { id: s.id, name: s.supplier_name, why: `supplies ${s.category.toLowerCase()}` } : null;
}
/** Material is low: check stock, work out a quantity, draft the request and suggest a vendor. */
export function reportLow({ project, item, quantity }, user) {
  const i = raw('Item', item); if (!i) bad('Choose the material', 'item'); const left = stockOf(project, item); const open = waitingFor(project, item); const u = i.unit || '';
  if (open) { notify(usersWith('Purchase Manager'), `${i.item_name} is low at ${titleOf('Project', project)}: ${left} ${u} left. Hurry ${open}`, 'Material Request', open, { tone: 'warning', dedupe: `low:${open}:${today()}` }); return { request: open, message: `${left} ${u} left. ${open} is already open, so purchasing was asked to hurry` }; }
  const daily = usedQty(project, item, addDays(today(), -14)) / 14; const boq = get("SELECT IFNULL(SUM(quantity),0) n FROM t_boq_item WHERE project=? AND item=?", project, item).n; const rest = boq ? Math.max(0, boq - usedQty(project, item) - Math.max(0, left)) : Infinity;
  let qty = quantity > 0 ? quantity : Math.ceil(Math.max(daily * 14, (i.reorder_level || 0) * 2)) || 1; if (!(quantity > 0) && rest > 0 && rest < qty) qty = Math.ceil(rest); const v = suggestVendor(item);
  const mr = insert('Material Request', { title: `${i.item_name} is low`, project, priority: 'High', required_by: addDays(today(), daily > 0 ? Math.max(2, Math.min(10, Math.floor(Math.max(0, left) / daily))) : 5), items: [{ item, qty, unit: i.unit }], status: 'Pending Approval', suggested_supplier: v?.id, suggestion: v?.why, notes: `${left} ${u} left at the site.${daily ? ` About ${round(daily, 1)} ${u} are used a day.` : ''}${boq && rest <= 0 ? ' The BOQ quantity is already used up. Check why before approving.' : ''}`, owner: user.id }, SYSTEM);
  return { request: mr.id, message: `${left} ${u} left. ${mr.id} for ${qty} ${u} is waiting for approval${v ? `, suggested vendor ${v.name}` : ''}` };
}

// ── Deliveries: stock and the vendor's payment follow. A site count wins over the order.
export const termDays = (s) => { const m = String(s || '').match(/(\d{1,3})\s*days?/i); return m ? +m[1] : 30; };
also('Purchase Order', 'moved', (doc, action) => {
  if (action !== 'Confirm delivery') return;
  if (doc.project) for (const l of doc.items) { const got = get("SELECT SUM(quantity) n FROM t_stock_entry WHERE purchase_order=? AND item=? AND type='Received'", doc.id, l.item).n; if (got === null) insert('Stock Entry', { item: l.item, project: doc.project, type: 'Received', quantity: l.qty, purchase_order: doc.id }, SYSTEM); else if (got < l.qty) notify([...usersWith('Purchase Manager'), ...managersOf(doc.project)], `Short delivery on ${doc.id}: ${round(got)} of ${l.qty} ${titleOf('Item', l.item)} received`, 'Purchase Order', doc.id, { tone: 'danger' }); }
  if (!get("SELECT 1 ok FROM t_vendor_payment WHERE purchase_order=? AND status<>'Cancelled'", doc.id)) insert('Vendor Payment', { title: `Material on ${doc.id}`, supplier: doc.supplier, project: doc.project, type: 'Material', amount: doc.grand_total, due_date: addDays(today(), termDays(raw('Supplier', doc.supplier).payment_terms)), purchase_order: doc.id }, SYSTEM);
  scoreVendor(doc.supplier);
});
also('Purchase Order', 'after', (doc, old) => { if (old && doc.status === 'Ordered' && doc.vendor_date && doc.vendor_date !== old.vendor_date && doc.vendor_date > doc.expected_delivery) proposeDelay(doc); });

// ── Contractors: work orders, measured bills, retention
hooks['Work Order'] = {
  before(doc) { if (raw('Supplier', doc.supplier).status === 'Blocked' && doc.status !== 'Cancelled') bad('This contractor is blocked', 'supplier'); if (doc.start_date && doc.end_date < doc.start_date) bad('Must be after the start date', 'end_date'); if (new Set(doc.lines.map((l) => l.work.toLowerCase())).size !== doc.lines.length) bad('Give each line a different name', 'lines'); for (const l of doc.lines) if (l.boq_item && raw('BOQ Item', l.boq_item).project !== doc.project) bad('That BOQ line belongs to another project', 'lines'); },
  moved(doc, action, user, reason) {
    if (action === 'Submit for approval') notify(usersWith('Management'), `Approval needed: ${doc.title}, ${inr(doc.total)} with ${titleOf('Supplier', doc.supplier)}`, 'Work Order', doc.id);
    if (action === 'Return') notify(doc.owner, `Returned: ${doc.title}. ${reason}`, 'Work Order', doc.id, { tone: 'warning' });
    if (action === 'Approve') { notify([doc.owner, ...engineersOf(doc.project)], `Work order active: ${doc.title}`, 'Work Order', doc.id, { tone: 'success' }); tellVendor(doc.supplier, `your work order "${doc.title}" at ${titleOf('Project', doc.project)} is approved. Finish by ${day(doc.end_date)}.`); }
    if (action === 'Mark as completed') { const held = sum(find('RA Bill', "work_order=? AND status IN ('Approved','Paid')", doc.id), (b) => b.retention); if (held > 0) insert('Vendor Payment', { title: `Retention on ${doc.title}`, supplier: doc.supplier, project: doc.project, type: 'Retention', amount: held, due_date: addDays(today(), doc.retention_days ?? 180), work_order: doc.id }, SYSTEM); }
  },
};
/** Quantity already billed on each line of a work order. */
export const billed = (wo, except = '') => { const by = {}; for (const b of find('RA Bill', "work_order=? AND status<>'Cancelled' AND id<>?", wo, except)) for (const l of b.lines) by[l.work.toLowerCase()] = (by[l.work.toLowerCase()] || 0) + l.qty; return by; };
hooks['RA Bill'] = {
  before(doc, old) {
    const wo = raw('Work Order', doc.work_order); if (!old && wo.status !== 'Active') bad(`The work order is ${wo.status.toLowerCase()}. Bills need an active work order.`, 'work_order'); if (old && old.work_order !== doc.work_order) bad("The work order can't be changed", 'work_order');
    doc.supplier = wo.supplier; doc.project = wo.project; const done = billed(wo.id, doc.id || ''); const left = (l) => round(l.qty - (done[l.work.toLowerCase()] || 0), 3);
    doc.title ||= `RA ${get("SELECT COUNT(*) n FROM t_ra_bill WHERE work_order=? AND status<>'Cancelled'", wo.id).n + 1}, ${wo.title}`;
    if (!old && !doc.lines.length) doc.lines = wo.lines.filter((l) => left(l) > 0).map((l) => ({ work: l.work, boq_item: l.boq_item, claimed: null, qty: left(l), unit: l.unit, rate: l.rate }));
    if (!doc.lines.length) bad('Everything on this work order is already billed', 'lines'); const seen = new Set();
    if (doc.status !== 'Cancelled') for (const l of doc.lines) { const w = wo.lines.find((x) => same(x.work, l.work)); if (!w) bad(`"${l.work}" is not on the work order`, 'lines'); if (seen.has(w.work)) bad(`"${l.work}" appears twice`, 'lines'); seen.add(w.work); if (l.qty > left(w) + 0.001) bad(`${l.work}: only ${left(w)} ${w.unit || ''} are left on the work order`, 'lines'); if (l.rate !== w.rate) bad(`${l.work}: the agreed rate is ${inr(w.rate)}`, 'lines'); l.boq_item = w.boq_item; l.unit = w.unit; }
    for (const l of doc.lines) l.amount = round(l.qty * l.rate); doc.total = round(sum(doc.lines, (l) => l.amount)); doc.retention = round((doc.total * (wo.retention_percent || 0)) / 100); doc.grand_total = round(doc.total * (1 + (doc.gst_percent || 0) / 100)); doc.net_payable = round(doc.grand_total - doc.retention - (doc.deduction || 0)); if (doc.net_payable < 0) bad("Can't be more than the bill", 'deduction');
  },
  after(doc, old, user) { if (!old) notify([...engineersOf(doc.project), ...(engineersOf(doc.project).length ? [] : managersOf(doc.project))].filter((u) => u !== user.id), `Measure this work: ${doc.title}`, 'RA Bill', doc.id); },
  moved(doc, action, user, reason) {
    if (action === 'Submit measurement') { update('RA Bill', doc.id, { measured_by: user.id }, SYSTEM, { quiet: true }); notify(managersOf(doc.project), `Approval needed: ${doc.title}, ${inr(doc.net_payable)}`, 'RA Bill', doc.id); }
    if (action === 'Return') notify(doc.measured_by || doc.owner, `Measure again: ${doc.title}. ${reason}`, 'RA Bill', doc.id, { tone: 'warning' });
    if (action === 'Approve') { insert('Vendor Payment', { title: doc.title, supplier: doc.supplier, project: doc.project, type: 'Contractor', amount: doc.net_payable, due_date: addDays(today(), settings().bill_days), ra_bill: doc.id, work_order: doc.work_order }, SYSTEM); tellVendor(doc.supplier, `your bill "${doc.title}" is approved. ${inr(doc.net_payable)} will be paid, after ${inr(doc.retention)} retention.`); }
  },
};
hooks['Vendor Payment'] = {
  after(doc, old) { if (!old && doc.status === 'Due') notify(usersWith('Management'), `Payment to approve: ${inr(doc.amount)} to ${titleOf('Supplier', doc.supplier)}, due ${day(doc.due_date)}`, 'Vendor Payment', doc.id); },
  moved(doc, action) { if (action === 'Approve payment') notify(usersWith('Purchase Manager'), `Ready to pay: ${inr(doc.amount)} to ${titleOf('Supplier', doc.supplier)}`, 'Vendor Payment', doc.id, { tone: 'success' }); if (action === 'Mark as paid') { update('Vendor Payment', doc.id, { paid_on: today() }, SYSTEM, { quiet: true }); if (doc.ra_bill && raw('RA Bill', doc.ra_bill).status === 'Approved') update('RA Bill', doc.ra_bill, { status: 'Paid' }, SYSTEM); tellVendor(doc.supplier, `${inr(doc.amount)} has been paid for "${doc.title}".`); } },
};
hooks['BOQ Item'] = { before(doc) { if (doc.kind === 'Material' && !doc.item) bad('Choose the material, so purchases can be compared', 'item'); doc.budget = round(doc.quantity * doc.rate); } };

// ── Defects: the right contractor, a deadline and proof of the repair
const FIX_DAYS = { Urgent: 1, High: 3, Medium: 7, Low: 14 };
export const contractorFor = (project, tower, trade) => find('Work Order', "project=? AND trade=? AND status IN ('Active','Completed') ORDER BY created DESC", project, trade).sort((a, b) => same(b.tower, tower) - same(a.tower, tower)).find((w) => !w.tower || !tower || same(w.tower, tower))?.supplier || null;
const TRADE = [['Waterproofing', /leak(?!.*(tap|pipe|sink))|damp|seep|terrace water|ceiling water/i], ['Plumbing', /tap|pipe|sink|drain|flush|toilet|water pressure|geyser|bathroom|plumb/i], ['Electrical', /switch|light|socket|power|wire|wiring|electric|fan|mcb/i], ['Flooring and Tiles', /tile|floor|marble|granite|skirting/i], ['Doors and Windows', /door|window|lock|hinge|handle|glass|grill/i], ['Painting', /paint|stain|colou?r|putty/i], ['Kitchen', /kitchen|cabinet|counter|chimney/i], ['Civil', /crack|plaster|wall|beam|column|slab|concrete/i]];
export const tradeOf = (text) => TRADE.find(([, re]) => re.test(text))?.[0] || 'Other';
export const urgent = (text) => (/shock|spark|short.?circuit|gas|flood|burst|collapse|fire|stuck inside/i.test(text) ? 'Urgent' : /leak|no water|no power|not lock|can.?t lock|crack/i.test(text) ? 'High' : 'Medium');
hooks.Snag = {
  before(doc, old) {
    const u = raw('Unit', doc.unit); if (u) { doc.project = u.project; doc.tower = u.tower; doc.in_warranty = !u.warranty_till || u.warranty_till >= (doc.created || today()).slice(0, 10) ? 1 : 0; }
    if (!doc.project) bad('Choose a project or a unit', 'project'); const words = `${doc.title} ${doc.details || ''}`; if (!old && doc.trade === 'Other') doc.trade = tradeOf(words);
    if (!doc.supplier && (!old || old.trade !== doc.trade)) doc.supplier = contractorFor(doc.project, doc.tower, doc.trade); if (doc.status === 'Open' && doc.supplier && !old) doc.status = 'Assigned';
    if (!doc.due_date) doc.due_date = addDays(today(), FIX_DAYS[doc.severity || 'Medium']); doc.assigned_to ||= engineersOf(doc.project)[0] || managersOf(doc.project)[0] || null;
    if (old && ['Fixed', 'Closed'].includes(old.status) && ['Open', 'Assigned'].includes(doc.status)) { doc.reopened = (old.reopened || 0) + 1; doc.fixed_on = null; doc.fixed_photo = null; doc.due_date = addDays(today(), 3); }
    if (doc.status === 'Fixed') { if (!doc.fixed_photo) bad('Add a photo of the repair', 'fixed_photo'); doc.fixed_on ||= today(); } if (doc.status === 'Closed' && !doc.fixed_photo) bad('Add a photo of the repair', 'fixed_photo');
  },
  after(doc, old, user) {
    const where = [titleOf('Unit', doc.unit), titleOf('Project', doc.project)].filter(Boolean).join(', ');
    if (!old) notify([doc.assigned_to, ...managersOf(doc.project)].filter((u) => u !== user.id), `Defect: ${doc.title}, ${where}`, 'Snag', doc.id, { tone: ['High', 'Urgent'].includes(doc.severity) ? 'danger' : 'warning' });
    if (doc.supplier && ['Open', 'Assigned'].includes(doc.status) && (doc.supplier !== old?.supplier || doc.reopened !== (old?.reopened ?? 0))) tellVendor(doc.supplier, `please fix "${doc.title}" at ${where} by ${day(doc.due_date)}, and send a photo of the repair.`);
    if (old && doc.status !== old.status) {
      if (doc.status === 'Fixed') notify([doc.assigned_to].filter((u) => u !== user.id), `Check this repair: ${doc.title}, ${where}`, 'Snag', doc.id);
      if (doc.customer && ['Fixed', 'Closed', 'Not a Defect'].includes(doc.status)) tellBuyer(doc.customer, { Fixed: `"${doc.title}" was repaired. We are checking it`, Closed: `"${doc.title}" is fixed`, 'Not a Defect': `We looked at "${doc.title}". Please read our note` }[doc.status], 'Snag', doc.id);
      if (doc.supplier && doc.status === 'Closed') scoreVendor(doc.supplier);
    }
  },
};

// ── Change requests: price, approval, the buyer's yes, then the site and purchasing are told
const TOO_LATE = { 'Flooring and Tiles': 'Finishing', Civil: 'Plastering', Electrical: 'Plastering', Plumbing: 'Plastering', Kitchen: 'Finishing', 'Doors and Windows': 'Finishing', Painting: 'Ready' };
hooks['Change Request'] = {
  before(doc) {
    const b = raw('Booking', doc.booking); Object.assign(doc, { customer: b.customer, unit: b.unit, project: b.project, salesperson: b.salesperson }); const u = raw('Unit', b.unit); const stage = u.work_stage || STAGES[0]; const limit = TOO_LATE[doc.category];
    if (doc.category === 'Other') doc.category = tradeOf(`${doc.title} ${doc.details}`);
    if (['Requested', 'Price Check'].includes(doc.status)) doc.warning = limit && STAGES.indexOf(stage) >= STAGES.indexOf(limit) ? `${u.unit_no} is already at ${stage}. This change may mean removing finished work` : null;
    if (doc.status === 'Price Check' && doc.price === null) bad('Enter the price to the buyer. Use 0 if it is free.', 'price');
  },
  after(doc, old, user) {
    if (!old) return notify([...managersOf(doc.project), doc.salesperson].filter((u) => u !== user.id), `Change request: ${doc.title}, ${titleOf('Unit', doc.unit)}`, 'Change Request', doc.id); if (doc.status === old.status) return;
    const unit = titleOf('Unit', doc.unit); const c = raw('Customer', doc.customer);
    if (doc.status === 'Price Check') notify(usersWith('Sales Manager'), `Check this price: ${doc.title}, ${inr(doc.price)} for ${unit}`, 'Change Request', doc.id);
    if (doc.status === 'With Buyer') { tellBuyer(c.id, `Price ready for "${doc.title}": ${inr(doc.price)}. Please accept or decline`, 'Change Request', doc.id); if (c.phone && settings().auto_messages) tell(c.phone, 'Change Request', `Hello ${c.customer_name}, the price for "${doc.title}" in ${unit} is ${inr(doc.price)}${doc.extra_days ? `, and handover may take ${doc.extra_days} more days` : ''}. Please accept or decline it in the customer app, or reply here.`, { name: c.customer_name, amount: inr(doc.price), project: titleOf('Project', doc.project) }, c.language); }
    if (doc.status === 'Declined') notify([doc.owner, doc.salesperson, ...managersOf(doc.project)].filter((u) => u && u !== user.id && raw('User', u)), `Declined: ${doc.title}, ${unit}`, 'Change Request', doc.id);
    if (doc.status !== 'Accepted') return; const patch = {}; const boss = managersOf(doc.project)[0];
    patch.task = insert('Task', { title: `Change in ${unit}: ${doc.title}`, project: doc.project, unit: doc.unit, assigned_to: engineersOf(doc.project)[0] || boss, priority: 'High', start_date: today(), due_date: addDays(today(), Math.max(7, doc.extra_days || 0)), description: doc.details }, SYSTEM).id;
    if (doc.items.length) patch.material_request = insert('Material Request', { title: `Change in ${unit}: ${doc.title}`, project: doc.project, required_by: addDays(today(), 7), items: doc.items, task: patch.task, status: 'Pending Approval' }, SYSTEM).id;
    if (doc.price > 0) patch.payment = insert('Payment', { description: `Change: ${doc.title}`.slice(0, 200), booking: doc.booking, due_date: addDays(today(), 14), amount: doc.price }, SYSTEM).id;
    update('Change Request', doc.id, patch, SYSTEM, { quiet: true }); notify([...managersOf(doc.project), ...engineersOf(doc.project), ...usersWith('Sales Manager')].filter((u) => u !== user.id), `Buyer accepted: ${doc.title}, ${unit}`, 'Change Request', doc.id, { tone: 'success' });
  },
};

// ── What a site log starts
export const photoSeen = (hash, id) => hash && get('SELECT id, date FROM t_site_log WHERE photo_hash=? AND id<>? ORDER BY created LIMIT 1', hash, id || '');
hooks['Site Log'] = {
  before(doc, old) {
    const u = raw('Unit', doc.unit); if (u) { if (u.project !== doc.project) bad('That unit belongs to another project', 'unit'); doc.tower ||= u.tower; } if (old) return;
    if (/^Material/.test(doc.kind) && !doc.item) bad('Choose the material', 'item'); if (['Material Received', 'Material Used', 'Workers'].includes(doc.kind) && !(doc.quantity > 0)) bad('Enter how many', 'quantity');
    if (doc.kind === 'Stage Complete') { if (!doc.milestone) bad('Choose the stage', 'milestone'); if (!doc.photo) bad('Add a photo of the finished stage', 'photo'); if (raw('Milestone', doc.milestone).project !== doc.project) bad('That stage belongs to another project', 'milestone'); }
    if (doc.purchase_order && raw('Purchase Order', doc.purchase_order).project !== doc.project) bad('That order is for another project', 'purchase_order');
    const twice = photoSeen(doc.photo_hash); if (twice) { doc.photo_check = 'Does Not Match'; doc.photo_note = `The same photo was already used on ${day(twice.date)}`; }
  },
  after(doc, old, user) {
    if (old) return; const p = titleOf('Project', doc.project); const done = (result) => update('Site Log', doc.id, { result }, SYSTEM, { quiet: true });
    if (doc.kind === 'Material Received') { insert('Stock Entry', { item: doc.item, project: doc.project, type: 'Received', quantity: doc.quantity, date: doc.date, purchase_order: doc.purchase_order, site_log: doc.id, owner: user.id }, SYSTEM); if (doc.purchase_order) notify(usersWith('Purchase Manager'), `Arrived at ${p}: ${doc.quantity} ${titleOf('Item', doc.item)}. Confirm ${doc.purchase_order}`, 'Purchase Order', doc.purchase_order); done(`Added to stock. ${stockOf(doc.project, doc.item)} at the site now`); }
    if (doc.kind === 'Material Used') { insert('Stock Entry', { item: doc.item, project: doc.project, type: 'Used', quantity: doc.quantity, date: doc.date, site_log: doc.id, owner: user.id }, SYSTEM); const left = stockOf(doc.project, doc.item); done(left < 0 ? 'More was used than was recorded as received. Please count the stock' : `${left} left at the site`); }
    if (doc.kind === 'Material Low') done(reportLow({ project: doc.project, item: doc.item, quantity: doc.quantity }, user).message);
    if (doc.kind === 'Stage Complete') { reportStage(doc.milestone, { photo: doc.photo, note: doc.text }, raw('User', doc.owner) || user); done('Sent to the project manager to confirm'); }
    if (doc.kind === 'Problem') {
      if (doc.unit) { const s = insert('Snag', { title: doc.text.slice(0, 120), unit: doc.unit, details: doc.text, photo: doc.photo, severity: urgent(doc.text), source: 'Site', owner: user.id }, SYSTEM); done(`${s.id} opened${s.supplier ? ` for ${titleOf('Supplier', s.supplier)}` : ''}`); }
      else { const t = insert('Task', { title: `Solve: ${doc.text.slice(0, 110)}`, project: doc.project, assigned_to: managersOf(doc.project)[0], priority: urgent(doc.text) === 'Medium' ? 'High' : 'Urgent', due_date: addDays(today(), 1), description: doc.text, weight: 0, owner: user.id }, SYSTEM); done(`${t.id} sent to the project manager`); }
    }
  },
};

// ── Plan: what moves when something is late
const OPEN_TASK = "status NOT IN ('Completed','Cancelled')";
/** Moves dates through dependencies and stages. `late` maps a task to extra days. Changes nothing. */
export function simulate(projectId, late = {}, { asIs = false } = {}) {
  const p = raw('Project', projectId); const t = today(); const tasks = find('Task', `project=? AND ${OPEN_TASK}`, projectId); const T = new Map(tasks.map((x) => [x.id, x])); const ms = find('Milestone', "project=? AND status='Pending' ORDER BY due_date", projectId);
  const seed = (x) => (late[x.id] || 0) + (asIs && x.due_date && x.due_date < t ? daysBetween(x.due_date, t) : 0); const shift = new Map(); const walking = new Set(); const msShift = new Map();
  const before = (m) => m && ms.filter((x) => x.due_date < m.due_date && (!x.tower || !m.tower || same(x.tower, m.tower))).at(-1);
  // Only the part a delay adds is passed on; gaps in the plan absorb the rest.
  const push = (due, moved, start) => { if (!due || !moved) return 0; if (!start) return moved; const gap = daysBetween(due, start) - 1; return Math.max(0, moved - Math.max(0, gap)); };
  function ofTask(id) {
    if (shift.has(id)) return shift.get(id); const x = T.get(id); if (!x || walking.has(id)) return 0; walking.add(id); let s = 0; const dep = T.get(x.depends_on);
    if (dep) s = push(dep.due_date, ofTask(dep.id), x.start_date); else if (x.milestone) { const m = ms.find((k) => k.id === x.milestone); const b = before(m); if (b) s = push(b.due_date, ofStage(b.id), x.start_date); }
    s += seed(x); walking.delete(id); shift.set(id, s); return s;
  }
  function ofStage(id) {
    if (msShift.has(id)) return msShift.get(id); if (walking.has(id)) return 0; walking.add(id); const m = ms.find((k) => k.id === id); const mine = tasks.filter((x) => x.milestone === id && x.due_date); let s = 0;
    for (const x of mine) { const d = ofTask(x.id); if (d) s = Math.max(s, daysBetween(m.due_date, addDays(x.due_date, d))); }
    if (!mine.length) { const b = before(m); if (b) s = Math.max(s, push(b.due_date, ofStage(b.id), addDays(b.due_date, 1))); } if (asIs && !mine.length && m.due_date < t) s = Math.max(s, daysBetween(m.due_date, t));
    walking.delete(id); msShift.set(id, Math.max(0, s)); return Math.max(0, s);
  }
  const moves = tasks.filter((x) => x.due_date && ofTask(x.id) > 0).map((x) => ({ task: x.id, title: x.title, days: ofTask(x.id), old_due: x.due_date, new_start: x.start_date && addDays(x.start_date, x.status === 'Open' ? ofTask(x.id) : 0), new_due: addDays(x.due_date, ofTask(x.id)) }));
  const stages = ms.filter((m) => ofStage(m.id) > 0).map((m) => ({ milestone: m.id, title: m.title, tower: m.tower, days: ofStage(m.id), old_due: m.due_date, new_due: addDays(m.due_date, ofStage(m.id)), percent: m.demand_percent || 0 }));
  const lastTask = moves.reduce((d, x) => (x.new_due > d ? x.new_due : d), ''); const lastStage = stages.reduce((d, x) => (x.new_due > d ? x.new_due : d), ''); const end = [lastTask, lastStage].sort().at(-1); const handover = p.end_date && end > p.end_date ? end : null;
  const seen = new Map(); let collection = 0; const held = new Set();
  for (const b of bookingsIn(projectId)) { const tower = raw('Unit', b.unit)?.tower; const mine = stages.filter((s) => !s.tower || same(s.tower, tower)); if (!mine.length && !handover) continue; const amount = sum(mine, (s) => { const pay = find('Payment', "booking=? AND milestone=? AND status<>'Paid'", b.id, s.milestone)[0]; return pay ? 0 : (b.value * s.percent) / 100; }); collection += amount; held.add(b.id); seen.set(b.id, { booking: b.id, customer: b.customer, name: titleOf('Customer', b.customer), unit: titleOf('Unit', b.unit), amount }); }
  const promises = handover ? find('Commitment', "project=? AND status='Open' AND category='Handover Date' AND promised_date<>'' AND promised_date<?", projectId, handover).map((c) => ({ id: c.id, title: c.title, customer: titleOf('Customer', c.customer), date: c.promised_date })) : [];
  return { project: p.id, project_name: p.project_name, tasks: moves, milestones: stages, end_date: p.end_date, handover, buyers: [...seen.values()], collection, promises };
}
/** Tasks that can't go on without this order's material. */
export function tasksWaiting(project, request) {
  const named = request && raw('Material Request', request)?.task; if (named && !['Completed', 'Cancelled'].includes(raw('Task', named)?.status)) return [named];
  const open = find('Task', `project=? AND ${OPEN_TASK} AND weight>0 AND due_date<>'' ORDER BY due_date`, project); return [open.find((x) => x.status === 'Working') || open[0]].filter(Boolean).map((x) => x.id);
}
export const lateBy = (po, t = today()) => Math.max(0, daysBetween(po.expected_delivery, po.vendor_date > po.expected_delivery ? (po.vendor_date > t ? po.vendor_date : t) : t));
export function proposeDelay(po) {
  if (!po.project) return null; const known = sum(find('Schedule Change', "purchase_order=? AND status IN ('Applied','Dismissed')", po.id), (x) => x.days); const days = lateBy(po) - known; if (days <= 0) return null;
  const s = simulate(po.project, Object.fromEntries(tasksWaiting(po.project, po.material_request).map((id) => [id, days]))); if (!s.tasks.length) return null;
  const values = { title: `${titleOf('Item', po.items[0]?.item)} from ${titleOf('Supplier', po.supplier)} is ${days} day${days > 1 ? 's' : ''} late`, days, handover: s.handover, buyers: s.buyers.length, collection: s.collection, tasks: s.tasks.map(({ task, old_due, new_start, new_due }) => ({ task, old_due, new_start, new_due })), milestones: s.milestones.map(({ milestone, old_due, new_due }) => ({ milestone, old_due, new_due })) };
  const open = find('Schedule Change', "purchase_order=? AND status='Proposed'", po.id)[0]; if (open) return open.days === days ? open : update('Schedule Change', open.id, values, SYSTEM, { quiet: true });
  const c = insert('Schedule Change', { ...values, project: po.project, purchase_order: po.id }, SYSTEM); notify(managersOf(po.project), `Late material moves ${s.tasks.length} task${s.tasks.length > 1 ? 's' : ''}${s.handover ? ` and handover to ${day(s.handover)}` : ''}`, 'Schedule Change', c.id, { tone: 'danger' }); return c;
}
hooks['Schedule Change'] = {
  moved(doc, action) {
    if (action !== 'Move these dates') return;
    for (const x of doc.tasks) if (raw('Task', x.task) && !['Completed', 'Cancelled'].includes(raw('Task', x.task).status)) update('Task', x.task, { due_date: x.new_due, ...(x.new_start && { start_date: x.new_start }) }, SYSTEM);
    for (const x of doc.milestones) if (raw('Milestone', x.milestone)?.status === 'Pending') update('Milestone', x.milestone, { due_date: x.new_due }, SYSTEM);
    if (doc.handover) { update('Project', doc.project, { end_date: doc.handover }, SYSTEM); notify(usersWith('Sales Manager'), `Handover of ${titleOf('Project', doc.project)} moves to ${day(doc.handover)}. ${doc.buyers} buyer${doc.buyers === 1 ? '' : 's'} may need a call`, 'Schedule Change', doc.id, { tone: 'warning' }); }
  },
};

// ── Cost watch: the BOQ against what was ordered, used and billed
export function costs(projectId) {
  const p = raw('Project', projectId); const share = (p.progress || 0) / 100; const orders = find('Purchase Order', "project=? AND status IN ('Approved','Ordered','Delivered')", projectId); const bills = find('RA Bill', "project=? AND status IN ('Approved','Paid')", projectId); const works = find('Work Order', "project=? AND status IN ('Active','Completed')", projectId);
  const seen = new Set(); const lines = find('BOQ Item', 'project=? ORDER BY section, id', projectId).map((b) => {
    let spent = 0; let expect = b.budget; let why = null; let done = 0;
    if (b.kind === 'Material' && !seen.has(b.item)) {
      seen.add(b.item); const rows = orders.flatMap((o) => o.items.filter((i) => i.item === b.item)); const qty = sum(rows, (i) => i.qty); spent = sum(rows, (i) => i.amount); const rate = qty ? spent / qty : b.rate; const used = usedQty(projectId, b.item); done = used; const byUse = used > 0 && share >= 0.15 ? used / share : 0; const need = Math.max(b.quantity, qty, byUse); expect = need * rate;
      why = need > b.quantity * 1.02 ? (byUse > qty && byUse > b.quantity ? `At this pace ${round(byUse, 0)} ${b.unit || ''} will be used, against ${b.quantity} planned` : `${round(qty, 0)} ${b.unit || ''} ordered, against ${b.quantity} planned`) : rate > b.rate * 1.02 ? `Bought at ${inr(rate)}, planned at ${inr(b.rate)}` : null;
    } else if (b.kind === 'Work') {
      const w = works.flatMap((o) => o.lines.filter((l) => l.boq_item === b.id)); const r = bills.flatMap((o) => o.lines.filter((l) => l.boq_item === b.id)); done = sum(r, (l) => l.qty); spent = sum(r, (l) => l.amount); const wq = sum(w, (l) => l.qty); const rate = wq ? sum(w, (l) => l.amount) / wq : b.rate; expect = Math.max(b.quantity, wq) * rate;
      why = wq > b.quantity * 1.02 ? `${round(wq, 0)} ${b.unit || ''} given out, against ${b.quantity} planned` : rate > b.rate * 1.02 ? `Given out at ${inr(rate)}, planned at ${inr(b.rate)}` : null;
    }
    const over = round(expect - b.budget, 0); return { id: b.id, title: b.title, kind: b.kind, section: b.section, unit: b.unit, quantity: b.quantity, done: round(done), budget: b.budget, spent: round(spent, 0), expected: round(expect, 0), over, percent: b.budget ? Math.round((over / b.budget) * 100) : 0, why, warn: over > b.budget * 0.05 && over > 5000 };
  });
  const planned = new Set(lines.length ? find('BOQ Item', "project=? AND kind='Material'", projectId).map((b) => b.item) : []); const extra = lines.length ? orders.flatMap((o) => o.items).filter((i) => !planned.has(i.item)) : [];
  return { lines, budget: sum(lines, (l) => l.budget), spent: sum(orders, (o) => o.total) + sum(bills, (b) => b.total), expected: sum(lines, (l) => l.expected) + sum(extra, (i) => i.amount), unplanned: Object.entries(Object.groupBy(extra, (i) => i.item)).map(([item, r]) => ({ item: titleOf('Item', item), amount: sum(r, (i) => i.amount) })), warnings: lines.filter((l) => l.warn).sort((a, b) => b.over - a.over) };
}

// ── Cash for the next 90 days, week by week
export function cashForecast(projectId) {
  const t = today(); const end = addDays(t, 91); const inside = []; const put = (date, amount, label, kind, sure = true) => { const d = date < t ? t : date; if (amount && d < end) inside.push({ date: d, amount, label, kind, sure }); }; const mine = (p) => !projectId || p === projectId; const projectOf = (booking) => raw('Booking', booking)?.project;
  for (const p of find('Payment', "status<>'Paid'")) { if (!mine(projectOf(p.booking))) continue; const wait = { High: 30, Medium: 14 }[p.risk] || 0; put(addDays(p.due_date < t ? t : p.due_date, wait), p.amount - (p.paid_amount || 0), `${p.description}, ${titleOf('Customer', p.customer)}`, 'Buyers'); }
  for (const p of find('Project', "status NOT IN ('Completed','On Hold')")) {
    if (!mine(p.id)) continue; const slip = new Map(simulate(p.id, {}, { asIs: true }).milestones.map((m) => [m.milestone, m.new_due]));
    for (const m of find('Milestone', "project=? AND status='Pending' AND demand_percent>0", p.id)) put(addDays(slip.get(m.id) || m.due_date, settings().demand_days), sum(bookingsIn(p.id, m.tower).filter((b) => !get('SELECT 1 ok FROM t_payment WHERE booking=? AND milestone=?', b.id, m.id)), (b) => (b.value * m.demand_percent) / 100), `${m.title}, ${p.project_name}`, 'Stage payments', false);
    for (const d of find('Stage Demand', "project=? AND status='Draft'", p.id)) put(d.due_date, d.total, `${d.title}, waiting for approval`, 'Stage payments', false);
    for (let i = 1; i <= 3; i++) put(addDays(t, i * 30), -(p.monthly_costs || 0), `Own labour and site costs, ${p.project_name}`, 'Labour', false);
    for (const w of find('Work Order', "project=? AND status='Active'", p.id)) { const left = w.total - sum(find('RA Bill', "work_order=? AND status IN ('Approved','Paid')", w.id), (b) => b.total); const days = Math.max(14, daysBetween(t, w.end_date)); const parts = Math.max(1, Math.ceil(days / 14)); for (let i = 1; i <= parts; i++) put(addDays(t, i * 14), -(left / parts), `${w.title}, ${titleOf('Supplier', w.supplier)}`, 'Contractors', false); }
  }
  for (const v of find('Vendor Payment', "status IN ('Due','Approved')")) if (mine(v.project)) put(v.due_date, -v.amount, `${v.title}, ${titleOf('Supplier', v.supplier)}`, v.type === 'Material' ? 'Vendors' : 'Contractors');
  for (const o of find('Purchase Order', "status IN ('Approved','Ordered')")) if (mine(o.project)) put(addDays(o.expected_delivery < t ? t : o.expected_delivery, termDays(raw('Supplier', o.supplier).payment_terms)), -o.grand_total, `${o.id}, ${titleOf('Supplier', o.supplier)}`, 'Vendors', false);
  let balance = projectId ? 0 : settings().bank_balance; const start = balance; const weeks = Array.from({ length: 13 }, (_, i) => { const a = addDays(t, i * 7); const rows = inside.filter((x) => x.date >= a && x.date < addDays(a, 7)); const into = sum(rows.filter((x) => x.amount > 0), (x) => x.amount); const out = -sum(rows.filter((x) => x.amount < 0), (x) => x.amount); balance += into - out; return { from: a, in: round(into, 0), out: round(out, 0), balance: round(balance, 0), items: rows.sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount)).slice(0, 5).map((x) => ({ ...x, amount: round(x.amount, 0) })) }; });
  const low = weeks.reduce((a, b) => (b.balance < a.balance ? b : a)); const kinds = {}; for (const x of inside) kinds[x.kind] = round((kinds[x.kind] || 0) + x.amount, 0);
  return { start, weeks, in: sum(weeks, (w) => w.in), out: sum(weeks, (w) => w.out), low: { from: low.from, balance: low.balance }, short: low.balance < 0, kinds };
}

// ── Vendor and contractor scores, only from what really happened
export function vendorScore(id) {
  const parts = []; const add = (weight, value, note) => parts.push({ weight, value: Math.max(0, Math.min(1, value)), note });
  const d = get("SELECT COUNT(*) n, IFNULL(SUM(delivered_on<=expected_delivery),0) ok FROM t_purchase_order WHERE supplier=? AND status='Delivered'", id); const overdue = get("SELECT COUNT(*) n FROM t_purchase_order WHERE supplier=? AND status='Ordered' AND expected_delivery<?", id, today()).n; if (d.n + overdue) add(40, (d.ok + 1) / (d.n + overdue + 1), /* one late delivery alone should not mean zero */ `${d.ok} of ${d.n + overdue} deliveries on time`);
  const w = find('Work Order', "supplier=? AND status IN ('Active','Completed')", id); if (w.length) { const late = w.filter((x) => x.status === 'Active' && x.end_date < today()).length; add(30, 1 - late / w.length, late ? `${late} of ${w.length} work orders late` : `${w.length} work order${w.length > 1 ? 's' : ''}, none late`); }
  const q = all("SELECT json_extract(j.value,'$.item') item, json_extract(j.value,'$.rate') rate, q.material_request mr FROM t_supplier_quotation q, json_each(q.items) j WHERE q.supplier=?", id); const gaps = q.map((x) => { const best = get("SELECT MIN(json_extract(j.value,'$.rate')) r, COUNT(DISTINCT q.supplier) n FROM t_supplier_quotation q, json_each(q.items) j WHERE q.material_request=? AND json_extract(j.value,'$.item')=?", x.mr, x.item); return best.n > 1 ? x.rate / best.r - 1 : null; }).filter((x) => x !== null);
  if (gaps.length) { const g = sum(gaps, (x) => x) / gaps.length; add(25, 1 - g * 4, g < 0.005 ? 'Lowest price when compared' : `${Math.round(g * 100) || '<1'}% above the lowest price`); }
  const s = get("SELECT COUNT(*) n, IFNULL(SUM(reopened),0) r, IFNULL(SUM(CASE WHEN IFNULL(fixed_on,?)>due_date THEN 1 ELSE 0 END),0) late FROM t_snag WHERE supplier=? AND status<>'Not a Defect'", today(), id); if (s.n) add(25, 1 - (s.n * 0.05 + s.r * 0.2 + s.late * 0.15), `${s.n} defect${s.n > 1 ? 's' : ''}${s.r ? `, ${s.r} reopened` : ''}${s.late ? `, ${s.late} fixed late` : ''}`);
  const i = get("SELECT COUNT(*) n, IFNULL(SUM(status='Quoted'),0) ok FROM t_quote_invite WHERE supplier=? AND (status<>'Waiting' OR reply_by<?)", id, today()); if (i.n) add(10, i.ok / i.n, `answered ${i.ok} of ${i.n} price requests`);
  const total = sum(parts, (p) => p.weight); return { score: total ? Math.round((sum(parts, (p) => p.weight * p.value) / total) * 100) : null, note: parts.map((p) => p.note).join('. ') || null, parts };
}
export function scoreVendor(id) { const r = vendorScore(id); const s = raw('Supplier', id); if (s && (s.score !== r.score || s.score_note !== r.note)) update('Supplier', id, { score: r.score, score_note: r.note }, SYSTEM, { quiet: true }); return r; }

/** Checks that look at whole projects. They run once an hour, not every minute. */
export function hourly(d = today()) {
  for (const s of find('Supplier')) scoreVendor(s.id);
  for (const po of find('Purchase Order', "status='Ordered' AND (expected_delivery<? OR vendor_date>expected_delivery)", d)) proposeDelay(po);
  for (const p of find('Project', "status NOT IN ('Completed','On Hold')")) {
    const c = costs(p.id); const week = daysBetween('2024-01-01', d); for (const l of c.warnings.slice(0, 5)) notify([...managersOf(p.id), ...usersWith('Management')], `Over budget soon: ${l.title}, ${p.project_name}, by ${inr(l.over)}`, 'BOQ Item', l.id, { tone: 'danger', dedupe: `cost:${l.id}:${Math.floor(week / 7)}` });
    for (const x of stockAt(p.id)) if (x.low && !waitingFor(p.id, x.item)) notify([...engineersOf(p.id), ...managersOf(p.id)], `Low at ${p.project_name}: ${x.name}, ${x.qty} ${x.unit || ''} left`, 'Project', p.id, { tone: 'warning', dedupe: `stock:${p.id}:${x.item}:${d}` });
  }
}
let ran = '';
ticks.push(({ d, t }) => {
  for (const u of find('Unit', "status='Held' AND held_until<?", d)) { update('Unit', u.id, { status: 'Available', held_for: null, held_until: null }, SYSTEM, { quiet: true }); const l = raw('Lead', u.held_for); notify(l?.assigned_to || usersWith('Sales Manager'), `Hold ended: ${u.unit_no}, ${titleOf('Project', u.project)}`, 'Unit', u.id); }
  const hour = t.slice(0, 13); if (ran === hour) return; ran = hour; hourly(d);
});

