import crypto from 'node:crypto';
import { get, run, now } from './db.js';
import { AppError, fileGuard, canRead, raw } from './engine.js';
import { all } from './db.js';

const scrypt = (pw, salt) => crypto.scryptSync(pw, salt, 64);
export function setPassword(user, pw) {
  if (typeof pw !== 'string' || pw.length < 10) throw new AppError(400, 'Use a password of at least 10 characters', 'password');
  const salt = crypto.randomBytes(16); run('INSERT INTO _auth VALUES(?,?) ON CONFLICT(user) DO UPDATE SET hash=excluded.hash', user, `${salt.toString('hex')}:${scrypt(pw, salt).toString('hex')}`);
}
export function verify(user, pw) {
  const [salt, hash] = (get('SELECT hash FROM _auth WHERE user=?', user)?.hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  return crypto.timingSafeEqual(scrypt(String(pw || ''), Buffer.from(salt, 'hex')), Buffer.from(hash, 'hex'));
}
const digest = (t) => crypto.createHash('sha256').update(t).digest('hex');
export function newSession(user) { const token = crypto.randomBytes(32).toString('hex'); run('DELETE FROM _sessions WHERE expires<?', now()); run('INSERT INTO _sessions VALUES(?,?,?)', digest(token), user, new Date(Date.now() + 7 * 864e5).toISOString()); return token; }
export const endSession = (token) => run('DELETE FROM _sessions WHERE token=?', digest(token));
export const cookie = (req, name) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === name)?.[1];
export function userFor(req) { const t = cookie(req, 'sid'); const s = t && get('SELECT user FROM _sessions WHERE token=? AND expires>?', digest(t), now()); const u = s && raw('User', s.user); return u?.enabled ? u : null; }

/** Fixed-window limiter, kept in memory. */
const hits = new Map();
export function limit(key, max, seconds) {
  const t = Date.now(); const h = hits.get(key);
  if (!h || h.until < t) { if (hits.size > 20000) for (const [k, v] of hits) if (v.until < t) hits.delete(k); hits.set(key, { n: 1, until: t + seconds * 1000 }); return; }
  if (++h.n > max) throw new AppError(429, 'Too many attempts. Wait a few minutes and try again.');
}

/** Files on published records are public; everything else follows the record's own permissions. */
export function isPublicRef({ doctype, docname }) {
  const d = raw(doctype, docname); if (!d) return false;
  return (['Project', 'News Post'].includes(doctype) && !!d.published) || (doctype === 'Banner' && !!d.active) || (doctype === 'Shared Document' && d.visibility === 'Public');
}
export function customerProjects(customer) { return all("SELECT DISTINCT project FROM t_booking WHERE customer=? AND status<>'Cancelled' AND project IS NOT NULL UNION SELECT id FROM t_project WHERE customer=?", customer, customer).map((r) => r.project); }
/** Updates for one tower are only for the buyers in that tower. */
export function customerSeesUpdate(customer, u) { return !u.tower || !!get("SELECT 1 ok FROM t_booking b JOIN t_unit x ON x.id=b.unit WHERE b.customer=? AND b.project=? AND b.status<>'Cancelled' AND lower(IFNULL(x.tower,''))=lower(?)", customer, u.project, u.tower); }
/** A site photo that staff shared, of this customer's own home, tower or project. */
const ownHome = (customer, l) => !!l.share && (l.unit ? !!get("SELECT 1 ok FROM t_booking WHERE customer=? AND unit=? AND status<>'Cancelled'", customer, l.unit) : customerProjects(customer).includes(l.project) && customerSeesUpdate(customer, l));
export function customerSeesDoc(user, d) { return !!user.customer && d.visibility !== 'Internal' && (d.customer ? d.customer === user.customer : d.visibility === 'Public' || (!!d.project && customerProjects(user.customer).includes(d.project))); }
export function canSeeFile(user, id) {
  const refs = all('SELECT doctype, docname FROM _file_refs WHERE file=?', id);
  if (refs.some(isPublicRef)) return true; if (!user) return false;
  if (get('SELECT 1 ok FROM _files WHERE id=? AND owner=?', id, user.id)) return true;
  if (user.roles.includes('Customer')) return refs.some((r) => { const d = raw(r.doctype, r.docname); return !!d && !!user.customer && ((r.doctype === 'Shared Document' && customerSeesDoc(user, d)) || (r.doctype === 'Project Update' && !!d.published && customerProjects(user.customer).includes(d.project) && customerSeesUpdate(user.customer, d)) || (r.doctype === 'Site Log' && ownHome(user.customer, d)) || (['Snag', 'Change Request'].includes(r.doctype) && d.customer === user.customer)); });
  return refs.some((r) => canRead(user, r.doctype, r.docname));
}
fileGuard.check = canSeeFile;
