// The request sent to Claude and how its answers are handled, against a local stand-in.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import { seen, reply, fakeUrl, fake } from './setup.js';
Object.assign(process.env, { ANTHROPIC_BASE_URL: fakeUrl, ANTHROPIC_API_KEY: 'test', AI_MODEL: '' });
await import('../server/seed.js'); const ai = await import('../server/ai.js'); const { get } = await import('../server/db.js'); const { raw, insert, SYSTEM } = await import('../server/engine.js'); after(() => fake.close());
const admin = raw('User', 'admin@demo.example'); const none = { name: null, phone: null, email: null, vertical: null, project: null, budget: null, location: null, requirement: null, unit_type: '', preferences: '', language: 'English', check_in: '', check_out: '', guests: 0, rooms: 0, room_type: '', event_type: '', event_date: '' }; const turn = { handover: false, handover_reason: null, action: 'none', visit_time: null };
test('assist sends structured request without applicant identity and stores the result', async () => {
  reply.ai = { headline: 'h', summary: 's', score: 140, rating: null, points: [], next_actions: [], draft: null }; const a = get('SELECT * FROM t_job_applicant'); const r = await ai.assist('Job Applicant', a.id, 'screen', admin); const { body, headers } = seen.ai[0];
  assert.equal(r.mode, 'ai'); assert.equal(raw('Job Applicant', a.id).ai_score, 100); assert.equal(body.model, 'claude-haiku-5-5'); assert.equal(body.fallbacks, undefined); assert.doesNotMatch(headers['anthropic-beta'] || '', /server-side-fallback/); assert.equal(body.output_config.format.type, 'json_schema'); assert.ok(!JSON.stringify(body).includes(a.applicant_name) && !JSON.stringify(body).includes(a.email));
});
test('enquiry: forced handover wins over the model and internal articles stay private', async () => {
  reply.ai = { ...turn, reply: 'Sure, 10% off!', collected: { ...none, phone: '9847055555', vertical: 'Real Estate' } }; const c = insert('Conversation', { channel: 'Website', token: 't' }, SYSTEM); await ai.receive(c.id, 'Give me a discount'); const x = raw('Conversation', c.id);
  assert.equal(x.status, 'Human'); assert.ok(x.lead); assert.ok(!ai.transcript(c.id).some((m) => m.text.includes('10% off'))); const sys = seen.ai.at(-1).body.system[0].text; assert.ok(sys.includes('Kozhikode') && !sys.includes('18 days of paid leave'));
});
test('a refusal hands the customer to a person and tells staff to retry', async () => {
  reply.ai = { stop: 'refusal' }; const c = insert('Conversation', { channel: 'Website', token: 't2' }, SYSTEM); await ai.receive(c.id, 'hello'); assert.equal(raw('Conversation', c.id).status, 'Human'); await assert.rejects(ai.brief('Sales', admin), /usable answer/);
});
test('enquiry: a visit is booked only for a time that is really free', async () => {
  const { openSlots } = await import('../server/property.js'); const palm = get("SELECT id FROM t_project WHERE project_name='Palm Grove Residences'").id; const collected = { ...none, name: 'Slot Test', phone: '9847055501', vertical: 'Real Estate', project: 'Palm Grove Residences', unit_type: '3 BHK', language: 'Malayalam' };
  const c = insert('Conversation', { channel: 'Website', token: 't3' }, SYSTEM); reply.ai = { ...turn, reply: 'Booked for midnight.', action: 'book_visit', visit_time: '2030-01-01T00:00:00.000Z', collected }; await ai.receive(c.id, 'Book me'); const visits = () => get('SELECT COUNT(*) n FROM t_site_visit WHERE lead=?', raw('Conversation', c.id).lead).n;
  assert.equal(visits(), 0); assert.match(ai.transcript(c.id).at(-1).text, /These are free/); const facts = seen.ai.at(-1).body.messages[0].content; assert.match(JSON.stringify(facts), /3 BHK A-3/); assert.doesNotMatch(JSON.stringify(facts), /_offers/);
  const slot = openSlots(palm)[0]; reply.ai = { ...reply.ai, reply: 'Booked.', visit_time: slot }; await ai.receive(c.id, 'The first one'); assert.equal(visits(), 1); const l = raw('Lead', raw('Conversation', c.id).lead); assert.equal(l.status, 'Site Visit'); assert.equal(l.language, 'Malayalam'); assert.equal(get('SELECT booked_by FROM t_site_visit WHERE lead=?', l.id).booked_by, 'AI');
  const t = insert('Conversation', { channel: 'Test' }, SYSTEM); const before = get('SELECT COUNT(*) n FROM t_site_visit').n; await ai.receive(t.id, 'Book'); assert.equal(get('SELECT COUNT(*) n FROM t_site_visit').n, before);
});
test('promises: only words staff really wrote are kept, and a person confirms them', async () => {
  const { findPromises } = await import('../server/property.js'); const c = insert('Conversation', { channel: 'WhatsApp', phone: '9847055502' }, SYSTEM); ai.addMessage(c.id, 'customer', 'Will you give a free car?'); ai.addMessage(c.id, 'staff', 'We will hand over your flat by June 2027.', admin.id);
  reply.ai = { promises: [{ title: 'Handover by June', category: 'Handover Date', promised_date: '2027-06-30', quote: 'We will hand over your flat by June 2027.' }, { title: 'Free car', category: 'Inclusion', promised_date: null, quote: 'Will you give a free car?' }] };
  assert.equal(await findPromises(c.id, admin), 1); assert.equal(await findPromises(c.id, admin), 0); const p = get('SELECT * FROM t_commitment WHERE conversation=?', c.id); assert.equal(p.status, 'Suggested'); assert.equal(p.promised_date, '2027-06-30');
});
test('concierge: an emergency reaches staff without waiting for the AI', async () => {
  const phone = get("SELECT c.phone FROM t_customer c JOIN t_stay s ON s.customer=c.id WHERE s.status='Checked In'").phone; const c = insert('Conversation', { channel: 'WhatsApp', phone }, SYSTEM); const calls = seen.ai.length; await ai.receive(c.id, 'There is smoke in my room'); assert.equal(seen.ai.length, calls); assert.equal(raw('Conversation', c.id).status, 'Human'); assert.equal(get("SELECT priority FROM t_guest_request WHERE subject LIKE 'Emergency%'").priority, 'Urgent');
});
test('Ask AI prepares changes for a person to confirm and never saves them', async () => {
  const lead = get('SELECT * FROM t_lead'); const n = get('SELECT COUNT(*) n FROM t_lead').n; const project = get('SELECT * FROM t_project');
  const f = (o) => Object.entries(o).map(([field, value]) => ({ field, value }));
  reply.ai = { answer: 'Prepared', table: null, sources: [], actions: [
    { kind: 'create', doctype: 'Lead', id: null, reason: 'new', fields: f({ lead_name: 'Rahul', vertical: 'Real Estate', project_interest: project.project_name, next_follow_up: '2027-01-05T10:00', ai_score: '99', campaign: 'No such campaign' }) },
    { kind: 'update', doctype: 'Lead', id: lead.id, reason: 'x', fields: f({ location: 'Somewhere new' }) },
    { kind: 'create', doctype: 'User', id: null, reason: 'x', fields: f({ email: 'evil@example.com', full_name: 'E' }) },
  ] };
  const r = await ai.askAnything('add Rahul', [], admin, { doctype: 'Lead', id: lead.id }); const [make, change] = r.actions; const sent = seen.ai.at(-1).body;
  assert.equal(r.actions.length, 2); // creating a login is not offered
  assert.equal(make.values.project_interest, project.id); assert.equal(make.values.next_follow_up, '2027-01-05T04:30:00.000Z'); assert.ok(!('ai_score' in make.values)); assert.match(make.problems.join(), /Campaign/);
  assert.equal(change.modified, lead.modified); assert.equal(change.show[0].was, lead.location); assert.ok(sent.messages.at(-1).content.includes('open_record')); assert.ok(sent.system[0].text.includes('Follow Up (create, update)'));
  assert.equal(get('SELECT COUNT(*) n FROM t_lead').n, n); assert.equal(raw('Lead', lead.id).location, lead.location);
});
test('Ask AI offers only what the person may do, and keeps applicants out', async () => {
  const site = raw('User', 'site@demo.example'); const lead = get('SELECT * FROM t_lead'); const app = get('SELECT * FROM t_job_applicant');
  reply.ai = { answer: 'x', table: null, sources: [], actions: [{ kind: 'open', doctype: 'Lead', id: lead.id, reason: 'x', fields: [] }, { kind: 'create', doctype: 'Lead', id: null, reason: 'x', fields: [{ field: 'lead_name', value: 'A' }] }] };
  const r = await ai.askAnything('hello', [], site, { doctype: 'Lead', id: lead.id }); assert.deepEqual(r.actions, []); assert.ok(seen.ai.at(-1).body.messages.at(-1).content.includes('"open_record":null'));
  await ai.askAnything('hello', [], admin, { doctype: 'Job Applicant', id: app.id }); assert.ok(!JSON.stringify(seen.ai.at(-1).body).includes(app.applicant_name));
  assert.ok(!ai.homeData(site).waiting.some((x) => x.slug === 'lead')); assert.ok(ai.homeData(admin).waiting.length);
});
