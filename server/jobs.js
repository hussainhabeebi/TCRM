// Start-up and background work shared by the Node server and the Cloudflare version.
import { get, tx } from './db.js';
import { insert, raw, SYSTEM } from './engine.js';
import { setPassword } from './auth.js';
import { tick } from './automation.js';
import { deliver } from './messaging.js';
import { scanPromises } from './property.js';
import { checkPhotos, morning } from './pm.js';
import { pull, pushPending, erpReady } from './erpnext.js';

const safely = async (name, fn) => { try { await fn(); } catch (e) { console.error(`${name} failed:`, e.message); } };
const empty = () => !get('SELECT 1 ok FROM t_user LIMIT 1');

/**
 * Create the administrator from the environment while nobody has a password yet.
 * A mistake in the values is logged, never thrown: on Cloudflare that would take the whole site down.
 */
export function firstAdmin() {
  if (get('SELECT 1 ok FROM _auth LIMIT 1')) return;
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase(); const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return console.warn('No administrator yet. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart, or load the demo data.');
  try {
    tx(() => { if (!raw('User', email)) insert('User', { email, full_name: 'Administrator', roles: ['Administrator'] }, SYSTEM); setPassword(email, password); });
    console.log('Created the first administrator');
  } catch (e) { console.error('Could not create the first administrator:', e.message); }
}
export async function demo() { if (empty()) await import('./seed.js'); }
export const reminders = () => safely('Reminders', tick);
export const outbox = async () => { await safely('Message delivery', deliver); await safely('ERPNext push', pushPending); };
export const erpPull = () => (erpReady() ? safely('ERPNext pull', pull) : undefined);
let thinking = false;
/** Slow work that asks the AI. Only one round runs at a time. */
export async function think() { if (thinking) return; thinking = true; try { await safely('Promise check', scanPromises); await safely('Photo check', checkPhotos); await safely('Morning plan', morning); } finally { thinking = false; } }
let pulled = 0;
export async function minute() { await reminders(); await outbox(); await think(); if (Date.now() - pulled > 15 * 60_000) { pulled = Date.now(); await erpPull(); } }
