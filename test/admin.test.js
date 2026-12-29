// Creating the first administrator from the environment, including from values that were wrong at first.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import { fake } from './setup.js';
const { firstAdmin } = await import('../server/jobs.js'); const { verify } = await import('../server/auth.js'); const { raw, insert, SYSTEM } = await import('../server/engine.js'); after(() => fake.close());
const start = (email, password) => { Object.assign(process.env, { ADMIN_EMAIL: email, ADMIN_PASSWORD: password }); firstAdmin(); };
test('a short password or bad email neither stops the app nor leaves a half-made account', () => {
  start('boss@example.com', 'short123'); assert.equal(raw('User', 'boss@example.com'), undefined);
  start('not an email', 'long-enough-1'); assert.equal(raw('User', 'not an email'), undefined);
});
test('a corrected password repairs an account left without one, and later values change nothing', () => {
  insert('User', { email: 'boss@example.com', full_name: 'Administrator', roles: ['Administrator'] }, SYSTEM);
  start(' Boss@Example.com ', 'long-enough-1'); assert.ok(verify('boss@example.com', 'long-enough-1'));
  start('other@example.com', 'long-enough-2'); assert.equal(raw('User', 'other@example.com'), undefined); assert.ok(verify('boss@example.com', 'long-enough-1'));
});
