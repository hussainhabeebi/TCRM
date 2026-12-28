// Two-way sync with an existing ERPNext site over its REST API.
import { all, get, run, settings, saveSetting, now } from './db.js';
import { SYSTEM, find, insert, listeners, raw, titleOf, update } from './engine.js';
import { byName } from './meta.js';

export const erpReady = () => !!(process.env.ERPNEXT_URL && process.env.ERPNEXT_API_KEY && process.env.ERPNEXT_API_SECRET);
const erpName = (dt, id) => get('SELECT erp_name FROM _erp_map WHERE doctype=? AND name=?', dt, id)?.erp_name;
const localName = (dt, erp) => get('SELECT name FROM _erp_map WHERE doctype=? AND erp_name=?', dt, erp)?.name;
const map = (dt, id, erp) => run('INSERT OR REPLACE INTO _erp_map VALUES(?,?,?)', dt, id, erp);
const one = (v, o) => o[v] ?? Object.values(o)[0];
const lines = (d) => d.items.map((i) => ({ item_code: ref('Item', i.item), qty: i.qty, rate: i.rate, schedule_date: d.required_by || d.expected_delivery }));
/** ERPNext name of a linked record; a missing link is reported, not guessed. */
const ref = (dt, id) => { if (!id) return undefined; const n = erpName(dt, id); if (!n) throw new Error(`${dt} ${titleOf(dt, id)} (${id}) is not in ERPNext yet`); return n; };

// push: our document → ERPNext fields. pull: ERPNext row → our fields.
export const MAPPING = {
  Department: { remote: 'Department', push: (d) => ({ department_name: d.title }) },
  Designation: { remote: 'Designation', push: (d) => ({ designation_name: d.title, description: d.description }) },
  Lead: { remote: 'Lead', push: (d) => ({ first_name: d.lead_name, mobile_no: d.phone, email_id: d.email, city: d.location, status: one(d.status, { New: 'Lead', Contacted: 'Open', Qualified: 'Interested', 'Site Visit': 'Interested', Negotiation: 'Opportunity', Won: 'Converted', Lost: 'Do Not Contact' }) }) },
  Customer: { remote: 'Customer', push: (d) => ({ customer_name: d.customer_name, customer_type: d.customer_type, mobile_no: d.phone, email_id: d.email }), fields: ['customer_name', 'customer_type', 'mobile_no', 'email_id'], pull: (r) => ({ customer_name: r.customer_name, customer_type: r.customer_type === 'Company' ? 'Company' : 'Individual', phone: r.mobile_no, email: r.email_id }) },
  Employee: { remote: 'Employee', push: (d) => ({ first_name: d.employee_name, department: ref('Department', d.department), designation: d.designation ? ref('Designation', d.designation) : undefined, date_of_joining: d.joining_date, status: d.status === 'Left' ? 'Left' : 'Active', cell_number: d.phone, personal_email: d.email }) },
  Project: { remote: 'Project', push: (d) => ({ project_name: d.project_name, expected_start_date: d.start_date, expected_end_date: d.end_date, status: d.status === 'Completed' ? 'Completed' : 'Open', estimated_costing: d.budget, customer: d.customer ? ref('Customer', d.customer) : undefined }) },
  Task: { remote: 'Task', push: (d) => ({ subject: d.title, project: ref('Project', d.project), status: one(d.status, { Open: 'Open', Working: 'Working', Review: 'Pending Review', Completed: 'Completed', Cancelled: 'Cancelled' }), priority: d.priority, exp_start_date: d.start_date, exp_end_date: d.due_date, description: d.description }) },
  Supplier: { remote: 'Supplier', push: (d) => ({ supplier_name: d.supplier_name, mobile_no: d.phone, email_id: d.email, tax_id: d.gstin, on_hold: d.status === 'Active' ? 0 : 1 }), fields: ['supplier_name', 'mobile_no', 'email_id', 'tax_id'], pull: (r) => ({ supplier_name: r.supplier_name, phone: r.mobile_no, email: r.email_id, gstin: r.tax_id }) },
  Item: { remote: 'Item', push: (d) => ({ item_code: d.item_name, item_name: d.item_name, item_group: d.item_group, stock_uom: d.unit, standard_rate: d.standard_rate, description: d.description }), fields: ['item_name', 'standard_rate'], pull: (r) => ({ item_name: r.item_name, standard_rate: r.standard_rate }) },
  'Material Request': { remote: 'Material Request', when: (d) => d.status === 'Approved', createOnly: true, push: (d) => ({ material_request_type: 'Purchase', schedule_date: d.required_by, items: lines(d).map(({ rate, ...i }) => i) }) },
  'Purchase Order': { remote: 'Purchase Order', when: (d) => ['Approved', 'Ordered'].includes(d.status), createOnly: true, push: (d) => ({ supplier: ref('Supplier', d.supplier), schedule_date: d.expected_delivery, project: d.project ? ref('Project', d.project) : undefined, items: lines(d) }) },
};

let pulling = false;
listeners.push((dt, doc) => {
  const m = MAPPING[dt]; if (!m || pulling || !erpReady()) return;
  if (m.when && !m.when(doc)) return; if (m.createOnly && erpName(dt, doc.id)) return;
  if (get("SELECT 1 ok FROM t_erpnext_sync_log WHERE status='Pending' AND doctype=? AND record=?", dt, doc.id)) return;
  insert('ERPNext Sync Log', { direction: 'Push', doctype: dt, record: doc.id }, SYSTEM);
});

async function call(method, path, body) {
  const res = await fetch(`${process.env.ERPNEXT_URL.replace(/\/$/, '')}/api/resource/${path}`, { method, signal: AbortSignal.timeout(20000), headers: { Authorization: `token ${process.env.ERPNEXT_API_KEY}:${process.env.ERPNEXT_API_SECRET}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = {}; }
  if (!res.ok) throw new Error(`ERPNext ${res.status}: ${(json.exception || json.message || text).toString().slice(0, 500)}`);
  return json.data;
}

let busy = false;
export async function pushPending() {
  if (busy || !erpReady()) return; busy = true;
  try {
    for (const job of find('ERPNext Sync Log', "status='Pending' ORDER BY created, id LIMIT 50")) {
      const m = MAPPING[job.doctype]; const attempts = job.attempts + 1; let patch;
      try {
        const doc = raw(job.doctype, job.record); if (!doc) throw new Error('The record was deleted before it could sync');
        const known = erpName(job.doctype, job.record); const body = m.push(doc);
        const data = known ? await call('PUT', `${encodeURIComponent(m.remote)}/${encodeURIComponent(known)}`, body) : await call('POST', encodeURIComponent(m.remote), body);
        map(job.doctype, job.record, data.name); patch = { status: 'Success', erpnext_name: data.name, attempts, error: null };
      } catch (e) { patch = { attempts, error: e.message, status: attempts >= 5 || /^ERPNext 4(?!29)/.test(e.message) ? 'Failed' : 'Pending' }; }
      update('ERPNext Sync Log', job.id, patch, SYSTEM, { quiet: true });
    }
  } finally { busy = false; }
}

/** Bring in customers, vendors and items changed in ERPNext since the last pull. */
export async function pull() {
  if (!erpReady()) throw new Error('ERPNext is not configured'); const result = {};
  for (const [dt, m] of Object.entries(MAPPING).filter(([, x]) => x.pull)) {
    const cursor = settings()[`erp_pull_${dt}`] || '2000-01-01 00:00:00'; let last = cursor; result[dt] = 0; const rows = [];
    for (let start = 0; ; start += 200) {
      const page = await call('GET', `${encodeURIComponent(m.remote)}?fields=${encodeURIComponent(JSON.stringify(['name', 'modified', ...m.fields]))}&filters=${encodeURIComponent(JSON.stringify([['modified', '>', cursor]]))}&order_by=${encodeURIComponent('modified asc')}&limit_start=${start}&limit_page_length=200`);
      rows.push(...page); if (page.length < 200) break;
    }
    for (const r of rows) {
      let id = localName(dt, r.name); const values = Object.fromEntries(Object.entries(m.pull(r)).filter(([, v]) => v)); let patch;
      try {
        pulling = true; // the save below must not be queued for push again
        if (id && raw(dt, id)) update(dt, id, values, SYSTEM); else { id = insert(dt, values, SYSTEM).id; map(dt, id, r.name); }
        result[dt]++; patch = { status: 'Success' };
      } catch (e) { patch = { status: 'Failed', error: e.message }; } finally { pulling = false; }
      insert('ERPNext Sync Log', { direction: 'Pull', doctype: dt, record: id, erpnext_name: r.name, attempts: 1, ...patch }, SYSTEM); last = r.modified;
    }
    if (last !== cursor) saveSetting(`erp_pull_${dt}`, last);
  }
  saveSetting('erp_last_pull', now()); return result;
}
export function syncStatus() { return { ready: erpReady(), url: process.env.ERPNEXT_URL || null, last_pull: settings().erp_last_pull || null, counts: Object.fromEntries(all('SELECT status, COUNT(*) n FROM t_erpnext_sync_log GROUP BY status').map((r) => [r.status, r.n])), mapping: Object.entries(MAPPING).map(([dt, m]) => ({ doctype: dt, remote: m.remote, pull: !!m.pull, note: m.when ? 'Sent once approved' : '', records: get(`SELECT COUNT(*) n FROM _erp_map WHERE doctype=?`, dt).n, total: get(`SELECT COUNT(*) n FROM ${byName[dt].table}`).n })) }; }
/** Queue every existing record once, for the first connection. */
export function pushAll() { let n = 0; for (const [dt, m] of Object.entries(MAPPING)) for (const d of find(dt)) if (!erpName(dt, d.id) && (!m.when || m.when(d))) { insert('ERPNext Sync Log', { direction: 'Push', doctype: dt, record: d.id }, SYSTEM); n++; } return n; }
