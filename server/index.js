import { app } from './app.js';
import { get } from './db.js';
import { insert, SYSTEM } from './engine.js';
import { setPassword } from './auth.js';
import { tick } from './automation.js';
import { deliver } from './messaging.js';
import { pull, pushPending, erpReady } from './erpnext.js';

// First start without demo data: create the administrator from the environment.
if (!get('SELECT 1 ok FROM t_user LIMIT 1')) {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) { const u = insert('User', { email: ADMIN_EMAIL, full_name: 'Administrator', roles: ['Administrator'] }, SYSTEM); setPassword(u.id, ADMIN_PASSWORD); console.log(`Created administrator ${u.id}`); }
  else console.warn('No users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart, or run "npm run seed" for demo data.');
}
const safely = (name, fn) => async () => { try { await fn(); } catch (e) { console.error(`${name} failed:`, e.message); } };
const every = (ms, name, fn) => { const f = safely(name, fn); f(); setInterval(f, ms).unref(); };
every(60_000, 'Reminders', tick); every(5_000, 'Message delivery', deliver); every(15_000, 'ERPNext push', pushPending);
if (erpReady()) every(15 * 60_000, 'ERPNext pull', pull);

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Talenmark One is running on http://localhost:${port}`));
