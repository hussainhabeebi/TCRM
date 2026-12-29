// Start-up and background work shared by the Node server and the Cloudflare version.
import { get } from './db.js';
import { insert, SYSTEM } from './engine.js';
import { setPassword } from './auth.js';
import { tick } from './automation.js';
import { deliver } from './messaging.js';
import { scanPromises } from './property.js';
import { pull, pushPending, erpReady } from './erpnext.js';

const safely = async (name, fn) => { try { await fn(); } catch (e) { console.error(`${name} failed:`, e.message); } };
const empty = () => !get('SELECT 1 ok FROM t_user LIMIT 1');

/** First start without demo data: create the administrator from the environment. */
export function firstAdmin() {
  if (!empty()) return;
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) { const u = insert('User', { email: ADMIN_EMAIL, full_name: 'Administrator', roles: ['Administrator'] }, SYSTEM); setPassword(u.id, ADMIN_PASSWORD); console.log('Created the first administrator'); }
  else console.warn('No users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart, or load the demo data.');
}
export async function demo() { if (empty()) await import('./seed.js'); }
export const reminders = () => safely('Reminders', tick);
export const outbox = async () => { await safely('Message delivery', deliver); await safely('ERPNext push', pushPending); };
export const erpPull = () => (erpReady() ? safely('ERPNext pull', pull) : undefined);
let pulled = 0;
export async function minute() { await reminders(); await safely('Promise check', scanPromises); await outbox(); if (Date.now() - pulled > 15 * 60_000) { pulled = Date.now(); await erpPull(); } }
