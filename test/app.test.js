import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
import { seen, reply, fakeUrl, fake } from './setup.js';
await import('../server/seed.js');
const { app } = await import('../server/app.js'); const { all, get, today, addDays, run } = await import('../server/db.js'); const { tick } = await import('../server/automation.js'); const { insert, SYSTEM, raw } = await import('../server/engine.js');
let base, srv; const jar = {};
before(async () => { srv = app.listen(0); await new Promise((r) => srv.on('listening', r)); base = `http://127.0.0.1:${srv.address().port}`; for (const u of ['admin', 'management', 'sales.manager', 'arjun', 'meera', 'marketing', 'hr', 'projects', 'site', 'purchase', 'resort', 'frontdesk', 'customer']) { const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${u}@demo.example`, password: 'talenmark-demo' }) }); assert.equal(r.status, 200, u); jar[u] = r.headers.get('set-cookie').split(';')[0]; } });
after(() => { srv.close(); fake.close(); });
async function call(user, method, path, body, headers = {}) { const r = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(user ? { Cookie: jar[user] } : {}), ...headers }, body: body && JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, b: j }; }
const ok = async (...a) => { const r = await call(...a); assert.equal(r.s, 200, `${a.slice(0, 3).join(' ')} → ${JSON.stringify(r.b)}`); return r.b; };
const no = async (status, ...a) => { const r = await call(...a); assert.equal(r.s, status, `${a.slice(0, 3).join(' ')} → ${r.s} ${JSON.stringify(r.b).slice(0, 200)}`); return r.b; };

test('every module dashboard, briefing and list opens for every role', async () => {
  for (const u of ['admin', 'management', 'sales.manager', 'arjun', 'marketing', 'hr', 'projects', 'site', 'purchase', 'resort', 'frontdesk']) {
    const m = await ok(u, 'GET', '/meta');
    for (const mod of [...m.modules.map((x) => x.name).filter((x) => x !== 'Setup'), 'Management']) { await ok(u, 'GET', `/dashboard/${mod}?from=2026-01-01&vertical=Real%20Estate`); if (mod !== 'Website') await ok(u, 'GET', `/dashboard/${mod}/brief`); }
    for (const d of Object.values(m.doctypes)) { const l = await ok(u, 'GET', `/doc/${d.slug}?q=a`); const f = await ok(u, 'GET', `/doc/${d.slug}`); if (f.rows[0]) await ok(u, 'GET', `/doc/${d.slug}/${encodeURIComponent(f.rows[0].id)}`); for (const g of d.groupBy || []) await ok(u, 'GET', `/report/${d.slug}?group=${g}`); await ok(u, 'GET', `/export/${d.slug}`); assert.ok(l.rows); }
  }
});
test('permissions: rows, writes and private areas', async () => {
  await no(401, null, 'GET', '/doc/lead'); await no(403, 'customer', 'GET', '/doc/lead'); await no(403, 'hr', 'GET', '/doc/lead'); await no(403, 'site', 'GET', '/doc/supplier-quotation'); await no(403, 'arjun', 'GET', '/admin/settings');
  const mine = await ok('arjun', 'GET', '/doc/lead?limit=200'); assert.ok(mine.total && mine.rows.every((r) => [r.assigned_to, r.owner].includes('arjun@demo.example')));
  const other = (await ok('meera', 'GET', '/doc/lead?limit=200')).rows.find((r) => r.assigned_to === 'meera@demo.example'); await no(404, 'arjun', 'GET', `/doc/lead/${other.id}`); await no(404, 'arjun', 'PUT', `/doc/lead/${other.id}`, { lead_name: 'x' });
  await no(403, 'marketing', 'PUT', `/doc/lead/${other.id}`, { lead_name: 'x' }); await no(403, 'arjun', 'GET', '/doc/user');
  const emp = await ok('site', 'GET', '/doc/employee'); assert.equal(emp.total, 1);
  const conv = await ok('sales.manager', 'GET', '/doc/conversation'); assert.ok(!('token' in conv.rows[0])); await no(400, 'sales.manager', 'GET', '/doc/conversation?filters=[["token","like","a"]]'); await no(400, 'admin', 'GET', '/doc/lead?sort=1;drop');
  const l = await ok('arjun', 'GET', '/dashboard/Sales'); assert.equal(l.cards[0].value, mine.total);
  await no(403, 'admin', 'POST', '/doc/lead', {}, { Origin: 'https://evil.example' });
});
test('lead: validation, assignment, duplicates, conversion, handover', async () => {
  assert.equal((await no(400, 'sales.manager', 'POST', '/doc/lead', { lead_name: 'A', vertical: 'Real Estate' })).field, 'phone');
  const mk = (phone) => ok('sales.manager', 'POST', '/doc/lead', { lead_name: 'Test Lead', vertical: 'Real Estate', phone, ai_score: 99 });
  const a = (await ok('sales.manager', 'GET', `/doc/lead/${(await mk('98470 12345')).id}`)).doc; const b = (await ok('sales.manager', 'GET', `/doc/lead/${(await mk('98470 54321')).id}`)).doc;
  assert.equal(a.phone, '+919847012345'); assert.equal(a.ai_score, null); assert.notEqual(a.assigned_to, b.assigned_to);
  const c = (await ok('sales.manager', 'GET', `/doc/lead/${(await mk('+91 9847012345')).id}`)).doc; assert.equal(c.duplicate_of, a.id); assert.equal(c.assigned_to, a.assigned_to);
  await no(400, 'sales.manager', 'PUT', `/doc/lead/${a.id}`, { status: 'Lost' }); await no(400, 'sales.manager', 'POST', `/doc/lead/${a.id}/do/to_project`, {});
  const w = await ok('sales.manager', 'PUT', `/doc/lead/${a.id}`, { status: 'Won' }); assert.ok(w.doc.customer); assert.equal(w.buttons[0].key, 'to_project');
  await ok('sales.manager', 'POST', `/doc/lead/${a.id}/do/to_project`, {}); await no(400, 'sales.manager', 'POST', `/doc/lead/${a.id}/do/to_project`, {});
  await no(409, 'sales.manager', 'PUT', `/doc/lead/${a.id}`, { lead_name: 'Z', modified: '2020-01-01' }); await no(409, 'sales.manager', 'DELETE', `/doc/customer/${w.doc.customer}`);
});
test('a unit cannot be booked twice, and cancelling frees it', async () => {
  const unit = (await ok('sales.manager', 'GET', '/doc/unit?filters=[["status","=","Available"]]')).rows[0].id; const customer = (await ok('sales.manager', 'GET', '/doc/customer')).rows[0].id; const B = { unit, customer, value: 100 };
  const { id } = await ok('sales.manager', 'POST', '/doc/booking', B); await no(400, 'sales.manager', 'POST', '/doc/booking', B); assert.equal(raw('Unit', unit).status, 'Reserved');
  await ok('sales.manager', 'PUT', `/doc/booking/${id}`, { status: 'Cancelled' }); assert.equal(raw('Unit', unit).status, 'Available'); await ok('sales.manager', 'POST', '/doc/booking', B);
});
test('leave: balance, overlap, no self-approval, attendance marked', async () => {
  let from = addDays(today(), 30); while (new Date(`${from}T00:00Z`).getUTCDay() !== 1) from = addDays(from, 1); const y = from.slice(0, 4);
  const { id } = await ok('arjun', 'POST', '/doc/leave-application', { employee: get("SELECT id FROM t_employee WHERE user LIKE 'hr@%'").id, leave_type: 'Casual', from_date: from, to_date: addDays(from, 6), reason: 'x' });
  const d = raw('Leave Application', id); assert.equal(raw('Employee', d.employee).user, 'arjun@demo.example'); assert.equal(d.days, 6);
  await no(400, 'arjun', 'POST', '/doc/leave-application', { leave_type: 'Casual', from_date: from, to_date: from, reason: 'x' }); await no(400, 'arjun', 'POST', '/doc/leave-application', { leave_type: 'Casual', from_date: `${+y + 1}-02-01`, to_date: `${+y + 1}-04-01`, reason: 'x' });
  await no(403, 'arjun', 'POST', `/doc/leave-application/${id}/transition`, { action: 'Approve' }); await no(404, 'site', 'POST', `/doc/leave-application/${id}/transition`, { action: 'Approve' }); await no(400, 'sales.manager', 'POST', `/doc/leave-application/${id}/transition`, { action: 'Reject' });
  await ok('sales.manager', 'POST', `/doc/leave-application/${id}/transition`, { action: 'Approve' }); assert.equal(get("SELECT COUNT(*) n FROM t_attendance WHERE employee=? AND status='On Leave' AND date>=?", d.employee, from).n, 6); await no(409, 'arjun', 'PUT', `/doc/leave-application/${id}`, { reason: 'y' });
});
test('attendance check in and out', async () => { await ok('meera', 'POST', '/attendance/punch', {}); const r = await ok('meera', 'POST', '/attendance/punch', {}); assert.ok(r.check_out); await no(409, 'meera', 'POST', '/attendance/punch', {}); });
test('hiring creates an employee and a checklist', async () => { const a = (await ok('hr', 'GET', '/doc/job-applicant')).rows[0]; const r = await ok('hr', 'PUT', `/doc/job-applicant/${a.id}`, { status: 'Hired' }); assert.ok(r.doc.employee); const o = (await ok('hr', 'GET', `/doc/onboarding?filters=[["employee","=","${r.doc.employee}"]]`)).rows[0]; const u = await ok('hr', 'PUT', `/doc/onboarding/${o.id}`, { checklist: o.checklist.map((x) => ({ ...x, done: 1, verified: 1 })) }); assert.equal(u.doc.status, 'Completed'); });
test('tasks: dependency, progress and milestone', async () => {
  const p = (await ok('projects', 'POST', '/doc/project', { project_name: 'T', category: 'Builders' })).id; const milestone = (await ok('projects', 'POST', '/doc/milestone', { title: 'M', project: p, due_date: today() })).id;
  const a = (await ok('projects', 'POST', '/doc/task', { title: 'A', project: p, milestone })).id; const b = (await ok('projects', 'POST', '/doc/task', { title: 'B', project: p, milestone, depends_on: a, weight: 3 })).id;
  await no(400, 'projects', 'PUT', `/doc/task/${b}`, { status: 'Working' }); await no(400, 'projects', 'PUT', `/doc/task/${a}`, { depends_on: b }); await ok('projects', 'PUT', `/doc/task/${a}`, { status: 'Completed' }); assert.equal(raw('Project', p).progress, 25);
  await ok('projects', 'PUT', `/doc/task/${b}`, { status: 'Completed' }); assert.equal(raw('Project', p).progress, 100); assert.equal(raw('Milestone', milestone).status, 'Achieved');
});
test('site need → request → quotation → order → delivery', async () => {
  const project = get("SELECT id FROM t_project WHERE project_name LIKE 'Palm%'").id; const item = get('SELECT id FROM t_item').id; const sup = get('SELECT id FROM t_supplier').id;
  const s = (await ok('site', 'POST', '/doc/site-report', { project, work_done: 'x', materials: [{ item, qty: 5 }], materials_by: addDays(today(), 5) })).id; const r = await ok('site', 'POST', `/doc/site-report/${s}/transition`, { action: 'Submit' }); const mr = r.doc.material_request; assert.equal(raw('Material Request', mr).status, 'Pending Approval');
  await no(403, 'site', 'POST', `/doc/material-request/${mr}/transition`, { action: 'Approve' }); const q = (await ok('purchase', 'POST', '/doc/supplier-quotation', { supplier: sup, material_request: mr, delivery_days: 3, items: [{ item, qty: 5, rate: 100.5 }] })).id;
  await no(400, 'purchase', 'POST', `/doc/supplier-quotation/${q}/do/select`, {}); await ok('projects', 'POST', `/doc/material-request/${mr}/transition`, { action: 'Approve' }); const po = (await ok('purchase', 'POST', `/doc/supplier-quotation/${q}/do/select`, {})).open[1]; assert.equal(raw('Purchase Order', po).grand_total, 592.95);
  const go = (u, action) => ok(u, 'POST', `/doc/purchase-order/${po}/transition`, { action }); await go('purchase', 'Submit for approval'); await no(403, 'purchase', 'POST', `/doc/purchase-order/${po}/transition`, { action: 'Approve' }); await no(409, 'purchase', 'PUT', `/doc/purchase-order/${po}`, { gst_percent: 0 }); await go('management', 'Approve'); await go('purchase', 'Mark as ordered'); await ok('purchase', 'PUT', `/doc/purchase-order/${po}`, { invoice_no: 'INV-1' }); await go('projects', 'Confirm delivery'); assert.equal(raw('Material Request', mr).status, 'Received');
});
test('AI assistance works in rules mode for every action and saves its result', async () => {
  const m = await ok('admin', 'GET', '/meta'); for (const d of Object.values(m.doctypes)) for (const a of d.ai || []) { const row = (await ok('admin', 'GET', `/doc/${d.slug}`)).rows[0]; const r = await ok('admin', 'POST', `/doc/${d.slug}/${row.id}/ai/${a.key}`, {}); assert.equal(r.mode, 'rules'); assert.ok(r.headline, d.name); }
  const l = (await ok('admin', 'GET', '/doc/lead')).rows[0]; assert.ok(l.ai_score !== null); assert.match((await ok('arjun', 'POST', '/ask', { question: 'How many days of leave do I have left?' })).answer, /days of leave/); assert.ok((await ok('sales.manager', 'POST', '/ask', { question: 'leads by source' })).table.rows.length);
  assert.ok(!JSON.stringify(await ok('hr', 'POST', '/ask', { question: 'Show leads for Rahul' })).includes('LEAD-'));
});
test('website chat answers, collects a lead and hands over', async () => {
  let t; const say = async (message) => { const r = await ok(null, 'POST', '/public/chat', { token: t, message }); t = r.token; return { ...r, last: (await ok(null, 'GET', `/public/chat/${t}`)).messages.at(-1) }; };
  assert.match((await say('Where is Palm Grove Residences?')).last.text, /Kozhikode.*budget/s); await say('around 80 lakhs'); await say('Kozhikode'); await say('Hari Test'); assert.match((await say('9847099887')).last.text, /details/);
  const l = get("SELECT * FROM t_lead WHERE phone='+919847099887'"); assert.equal(l.lead_name, 'Hari Test'); assert.equal(l.budget, 8000000); assert.equal(l.source, 'Website'); assert.ok(l.project_interest);
  assert.equal((await say('Can I get a discount?')).status, 'Human'); const c = get('SELECT id FROM t_conversation WHERE token=?', t).id; await ok('sales.manager', 'POST', `/conversation/${c}/reply`, { text: 'Hello from staff' }); assert.equal((await say('ok')).last.sender, 'customer');
  for (const x of all('SELECT id FROM t_ai_test_case')) assert.match((await ok('admin', 'POST', `/doc/ai-test-case/${x.id}/do/run_test`, {})).message, /passed/, x.id);
  await no(404, null, 'GET', '/public/chat/nope');
});
test('website enquiry and application; customer app is isolated', async () => {
  await ok(null, 'POST', '/public/enquiry', { name: 'Web', phone: '9847000001', vertical: 'Hospitality', utm: { campaign: 'PALM-launch' } }); assert.ok(get("SELECT campaign FROM t_lead WHERE phone='+919847000001'").campaign); await no(400, null, 'POST', '/public/enquiry', { name: 'Web' });
  const p = await ok('customer', 'GET', '/portal'); assert.equal(p.customer.customer_name, 'Ravi Shankar'); assert.equal(p.bookings.length, 1); assert.ok(!JSON.stringify(p).includes('budget')); await ok('customer', 'POST', '/portal/request', { subject: 'Hi', message: 'Hello' }); await no(403, 'arjun', 'GET', '/portal'); await no(403, 'customer', 'POST', '/ask', { question: 'x' });
  await ok(null, 'POST', '/register', { email: 'new@demo.example', full_name: 'N', password: 'long-password' }); await no(401, null, 'POST', '/login', { email: 'new@demo.example', password: 'long-password' });
});
test('files follow the permissions of their record', async () => {
  const up = await (await fetch(`${base}/api/files?name=a.html`, { method: 'POST', headers: { Cookie: jar.marketing, 'Content-Type': 'text/html' }, body: '<script>1</script>' })).json(); const f = (u) => fetch(`${base}/api/files/${up.id}`, { headers: u ? { Cookie: jar[u] } : {} });
  assert.equal((await f('site')).status, 404); await no(400, 'site', 'POST', '/doc/site-report', { project: get('SELECT id FROM t_project').id, work_done: 'x', photo: up.id });
  const cust = get("SELECT id FROM t_customer WHERE customer_name LIKE 'Zainab%'").id; const { id } = await ok('marketing', 'POST', '/doc/shared-document', { title: 'D', visibility: 'Customer', customer: cust, file: up.id }); assert.equal((await f('customer')).status, 404);
  await ok('marketing', 'PUT', `/doc/shared-document/${id}`, { visibility: 'Public', customer: null }); const r = await f(); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /^attachment/); assert.equal(r.headers.get('content-type'), 'application/octet-stream');
});
test('reminders fire once a day and escalate', () => { run('DELETE FROM _notifications'); run("UPDATE t_lead SET escalated=0, next_follow_up='2026-01-01T00:00:00.000Z' WHERE status='Contacted'"); tick(); const n = get('SELECT COUNT(*) n FROM _notifications').n; assert.ok(n > 3); assert.ok(get("SELECT 1 ok FROM _notifications WHERE title LIKE 'Escalated%'")); tick(); assert.equal(get('SELECT COUNT(*) n FROM _notifications').n, n); });
test('Meta webhook needs a valid signature and ignores repeats', async () => {
  process.env.META_APP_SECRET = 's3'; const body = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { contacts: [{ profile: { name: 'Wa' } }], messages: [{ id: 'wamid.1', from: '919847011122', type: 'text', text: { body: 'I want a villa' } }] } }] }] }); const sig = `sha256=${crypto.createHmac('sha256', 's3').update(body).digest('hex')}`; const post = (s) => fetch(`${base}/api/webhooks/meta`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': s }, body });
  assert.equal((await post('sha256=00')).status, 403); await post(sig); await post(sig); await new Promise((r) => setTimeout(r, 200)); const c = all("SELECT * FROM t_conversation WHERE phone='+919847011122'"); assert.equal(c.length, 1); assert.equal(get("SELECT COUNT(*) n FROM _messages WHERE conversation=? AND sender='customer'", c[0].id).n, 1); assert.ok(c[0].lead);
});
test('ERPNext: push, dependency retry, failure, pull without echo', async () => {
  Object.assign(process.env, { ERPNEXT_URL: fakeUrl, ERPNEXT_API_KEY: 'k', ERPNEXT_API_SECRET: 's' }); const { pushPending, pull } = await import('../server/erpnext.js');
  const s = insert('Supplier', { supplier_name: 'New Vendor', phone: '9847033333' }, SYSTEM); await pushPending(); assert.deepEqual([seen.erp[0].method, seen.erp[0].url, seen.erp[0].auth, seen.erp[0].body.supplier_name], ['POST', '/api/resource/Supplier', 'token k:s', 'New Vendor']);
  await ok('purchase', 'PUT', `/doc/supplier/${s.id}`, { gstin: 'G' }); await pushPending(); assert.equal(seen.erp.at(-1).method, 'PUT');
  const p = get('SELECT id FROM t_project').id; insert('Task', { title: 'X', project: p }, SYSTEM); run("DELETE FROM t_erpnext_sync_log WHERE doctype='Project'"); await pushPending(); assert.match(get("SELECT error FROM t_erpnext_sync_log WHERE doctype='Task' ORDER BY id DESC").error, /not in ERPNext yet/);
  run("DELETE FROM t_erpnext_sync_log WHERE status='Pending'"); reply.erpFail = true; insert('Department', { title: 'Zed' }, SYSTEM); await pushPending(); assert.equal(get("SELECT status FROM t_erpnext_sync_log WHERE doctype='Department'").status, 'Failed'); reply.erpFail = false;
  const r = await pull(); assert.equal(r.Supplier, 1); assert.equal(get("SELECT gstin FROM t_supplier WHERE supplier_name='From ERPNext'").gstin, 'GST1'); assert.equal(get("SELECT COUNT(*) n FROM t_erpnext_sync_log WHERE status='Pending'").n, 0); delete process.env.ERPNEXT_URL;
});

test('search works with long and non-Latin text, and never binds a LIKE pattern (Cloudflare limits them to 50 bytes)', async () => {
  const { getList, raw } = await import('../server/engine.js'); const fs = await import('node:fs'); const admin = raw('User', 'admin@demo.example');
  assert.equal(getList('Lead', admin, { q: 'പാം ഗ്രോവ് '.repeat(20) }).total, 0); assert.equal(getList('Project', admin, { q: 'pALM gro' }).total, 1); assert.equal(getList('Lead', admin, { q: '%' }).total, 0);
  for (const f of fs.readdirSync('server')) assert.doesNotMatch(fs.readFileSync(`server/${f}`, 'utf8'), /LIKE \?/, f);
});
