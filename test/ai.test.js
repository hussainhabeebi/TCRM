// The request sent to Claude and how its answers are handled, against a local stand-in.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import { seen, reply, fakeUrl, fake } from './setup.js';
Object.assign(process.env, { ANTHROPIC_BASE_URL: fakeUrl, ANTHROPIC_API_KEY: 'test', AI_MODEL: '' });
await import('../server/seed.js'); const ai = await import('../server/ai.js'); const { get } = await import('../server/db.js'); const { raw, insert, SYSTEM } = await import('../server/engine.js'); after(() => fake.close());
const admin = raw('User', 'admin@demo.example'); const none = { name: null, phone: null, email: null, vertical: null, project: null, budget: null, location: null, requirement: null };
test('assist sends structured request without applicant identity and stores the result', async () => {
  reply.ai = { headline: 'h', summary: 's', score: 140, rating: null, points: [], next_actions: [], draft: null }; const a = get('SELECT * FROM t_job_applicant'); const r = await ai.assist('Job Applicant', a.id, 'screen', admin); const { body, headers } = seen.ai[0];
  assert.equal(r.mode, 'ai'); assert.equal(raw('Job Applicant', a.id).ai_score, 100); assert.equal(body.model, 'claude-haiku-5-5'); assert.equal(body.fallbacks, undefined); assert.doesNotMatch(headers['anthropic-beta'] || '', /server-side-fallback/); assert.equal(body.output_config.format.type, 'json_schema'); assert.ok(!JSON.stringify(body).includes(a.applicant_name) && !JSON.stringify(body).includes(a.email));
});
test('enquiry: forced handover wins over the model and internal articles stay private', async () => {
  reply.ai = { reply: 'Sure, 10% off!', handover: false, handover_reason: null, collected: { ...none, phone: '9847055555', vertical: 'Real Estate' } }; const c = insert('Conversation', { channel: 'Website', token: 't' }, SYSTEM); await ai.receive(c.id, 'Give me a discount'); const x = raw('Conversation', c.id);
  assert.equal(x.status, 'Human'); assert.ok(x.lead); assert.ok(!ai.transcript(c.id).some((m) => m.text.includes('10% off'))); const sys = seen.ai.at(-1).body.system[0].text; assert.ok(sys.includes('Kozhikode') && !sys.includes('18 days of paid leave'));
});
test('a refusal hands the customer to a person and tells staff to retry', async () => {
  reply.ai = { stop: 'refusal' }; const c = insert('Conversation', { channel: 'Website', token: 't2' }, SYSTEM); await ai.receive(c.id, 'hello'); assert.equal(raw('Conversation', c.id).status, 'Human'); await assert.rejects(ai.brief('Sales', admin), /usable answer/);
});
