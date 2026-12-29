import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, contains, get, run, tx, DEFAULTS, now, saveSetting, settings, today, addDays } from './db.js';
import { readFile, saveFile } from './store.js';
import { AppError, SYSTEM, access, actionsFor, def, employeeOf, find, getDoc, getList, has, insert, isDesk, isLocked, log, raw, remove, report, titleOf, titlesFor, transition, update } from './engine.js';
import { DOCTYPES, LANGUAGES, MODULES, VERTICALS, byName, bySlug } from './meta.js';
import { handToProjects, leaveBalance, notify, punch, selectQuotation, usersWith } from './automation.js';
import { addMessage, aiReady, askAnything, assist, brief, homeBrief, homeData, receive, runTest } from './ai.js';
import { dashboard } from './dashboards.js';
import { erpReady, pull, pushAll, pushPending, syncStatus } from './erpnext.js';
import { blockedReason, deliveryFailed, fetchMedia, fetchMetaLead, queueWhatsApp, whatsappReady } from './messaging.js';
import { speechReady, transcribe } from './speech.js';
import { inLanguage, bookVisit, openSlots, profile } from './property.js';
import { calendar, investorView, stayOffers, upsertStay } from './hospitality.js';
import { send, todayList, writeDrafts } from './today.js';
import { build, buyer } from './routes.js';
import { vendorPortal } from './vendors.js';
import { buttonsFor, promises, reportFromNote, runAction } from './actions.js';
import { canSeeFile, cookie, customerProjects, customerSeesDoc, customerSeesUpdate, endSession, limit, newSession, setPassword, userFor, verify } from './auth.js';

export const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" });
  next();
});
const wrap = (fn) => async (req, res) => { const out = await fn(req, res); if (!res.headersSent) res.json(out ?? { ok: true }); };
const bad = (m, field) => { throw new AppError(400, m, field); };

// ── Provider webhooks. Bodies are verified against Meta's signature before use.
const api = express.Router();
api.get('/webhooks/meta', (req, res) => (process.env.META_VERIFY_TOKEN && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === process.env.META_VERIFY_TOKEN ? res.type('text').send(String(req.query['hub.challenge'])) : res.sendStatus(403)));
api.post('/webhooks/meta', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const secret = process.env.META_APP_SECRET; const sig = String(req.headers['x-hub-signature-256'] || '');
  const want = secret && `sha256=${crypto.createHmac('sha256', secret).update(req.body).digest('hex')}`;
  if (!want || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return res.sendStatus(403);
  let body; try { body = JSON.parse(req.body); } catch { return res.sendStatus(400); }
  res.sendStatus(200);
  for (const ch of (body.entry || []).flatMap((e) => e.changes || [])) {
    if (ch.field === 'messages') for (const m of ch.value?.messages || []) {
      const phone = `+${m.from}`; const text = (m.text?.body || m.button?.text || `[${m.type} received]`).slice(0, 2000);
      const conv = find('Conversation', "channel='WhatsApp' AND phone=? ORDER BY created DESC LIMIT 1", phone)[0] || insert('Conversation', { channel: 'WhatsApp', phone, visitor_name: ch.value.contacts?.[0]?.profile?.name?.slice(0, 100) || 'WhatsApp customer', external_id: m.from }, SYSTEM);
      (m.audio?.id && speechReady() ? hear(m, text) : Promise.resolve(text)).then((t) => t && receive(conv.id, t, m.id)).catch((e) => console.error('WhatsApp message failed:', e.message));
    }
    if (ch.field === 'messages') for (const x of ch.value?.statuses || []) if (x.status === 'failed') deliveryFailed(x.id, x.errors?.[0]?.error_data?.details || x.errors?.[0]?.title);
    if (ch.field === 'leadgen' && process.env.META_PAGE_TOKEN) importMetaLead(ch.value).catch((e) => { console.error('Meta lead failed:', e.message); notify(usersWith('Marketing Manager', 'Administrator'), `A Meta lead could not be imported: ${e.message}`, 'Lead', null, { tone: 'danger' }); });
  }
});
/** A WhatsApp voice note as text, or the placeholder when it can't be read. Null when this delivery was seen before. */
async function hear(m, placeholder) {
  if (get('SELECT 1 ok FROM _messages WHERE external_id=?', m.id)) return null;
  try { const f = await fetchMedia(m.audio.id); return (await transcribe(f.data, f.mime)).slice(0, 2000); } catch (e) { console.error('Voice note failed:', e.message); return placeholder; }
}
async function importMetaLead({ leadgen_id }) {
  const tag = `meta:${leadgen_id}`; if (get('SELECT 1 ok FROM t_lead WHERE tags=?', tag)) return;
  const l = await fetchMetaLead(leadgen_id); const v = Object.fromEntries((l.field_data || []).map((x) => [x.name, x.values?.[0]]));
  const camp = find('Campaign', "meta_form_id<>'' AND meta_form_id=?", String(l.form_id))[0];
  if (get('SELECT 1 ok FROM t_lead WHERE tags=?', tag)) return;
  insert('Lead', { lead_name: v.full_name || 'Meta lead', phone: v.phone_number, email: v.email, vertical: camp?.vertical || VERTICALS[0], project_interest: camp?.project, campaign: camp?.id, source: 'Meta Lead Form', location: v.city, tags: tag }, SYSTEM);
}

// Browsers can't send cross-site JSON without a preflight, which this server never allows.
api.use((req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    const o = req.headers.origin; if (o) { let host; try { host = new URL(o).host; } catch { /* opaque origin */ } if (host !== req.headers.host) return res.status(403).json({ error: 'Cross-site request blocked' }); }
    if (req.method !== 'DELETE' && !req.path.startsWith('/files') && !/^\/(voice|portal\/file|vendor\/\w+\/file)$/.test(req.path) && !req.is('application/json')) return res.status(415).json({ error: 'Send JSON' });
  }
  next();
});
api.use(express.json({ limit: '2mb' }));
api.use((req, res, next) => { req.user = userFor(req); next(); });

// ── Session
api.post('/login', wrap((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(); limit(`login:${req.ip}`, 30, 600); limit(`login:${email}`, 10, 600);
  const ok = verify(email, req.body.password); const u = raw('User', email);
  if (!ok && !get('SELECT 1 ok FROM _auth LIMIT 1')) throw new AppError(503, 'No administrator has been set up yet. Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 10 characters), then restart.');
  if (!ok || !u?.enabled) throw new AppError(401, 'That email and password do not match an active account');
  res.cookie('sid', newSession(email), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 7 * 864e5, path: '/' }); return { home: isDesk(u) ? '/app' : '/portal' };
}));
api.post('/logout', wrap((req, res) => { const t = cookie(req, 'sid'); if (t) endSession(t); res.clearCookie('sid', { path: '/' }); }));
api.post('/register', wrap((req) => {
  limit(`reg:${req.ip}`, 5, 3600); const email = String(req.body.email || '').trim().toLowerCase();
  // Registration never links itself to a customer record: staff confirm who the person is first.
  if (!raw('User', email)) tx(() => { const u = insert('User', { email, full_name: req.body.full_name, enabled: 0, roles: ['Customer'] }, SYSTEM); setPassword(u.id, req.body.password); notify(usersWith('Administrator'), `App access requested by ${u.full_name}`, 'User', u.id); });
  return { message: 'Thank you. Our team will confirm your details and activate your access.' };
}));

// ── Public website
const pub = (o, ...k) => Object.fromEntries(k.map((x) => [x, o[x]]));
const projCard = (p) => ({ ...pub(p, 'id', 'project_name', 'category', 'status', 'location', 'tagline', 'price_from', 'amenities', 'image'), progress: p.progress });
api.get('/public/site', wrap(() => {
  const s = settings(); return { ...pub(s, 'company', 'phone', 'email', 'whatsapp', 'address', 'agent_name'), banners: find('Banner', 'active=1 ORDER BY id').map((b) => pub(b, 'id', 'title', 'subtitle', 'image')), verticals: find('Business Vertical').map((v) => pub(v, 'id', 'title', 'summary', 'content')), projects: find('Project', 'published=1 ORDER BY created DESC').map(projCard), news: find('News Post', 'published=1 ORDER BY date DESC LIMIT 12').map((n) => pub(n, 'id', 'title', 'date', 'image', 'content')), jobs: find('Job Opening', "published=1 AND status='Open'").map((j) => pub(j, 'id', 'title', 'location', 'min_experience', 'skills', 'description', 'vacancies')) };
}));
api.get('/public/project/:id', wrap((req) => { const p = raw('Project', req.params.id); if (!p?.published) throw new AppError(404, 'Project not found'); return { ...projCard(p), description: p.description, documents: find('Shared Document', "visibility='Public' AND project=? AND customer IS NULL", p.id).map((d) => pub(d, 'id', 'title', 'type', 'file')), units: all("SELECT unit_type, COUNT(*) n, MIN(price) price, MIN(area) area FROM t_unit WHERE project=? AND status='Available' AND unit_type IS NOT 'Room' GROUP BY unit_type", p.id), visits: p.category === 'Real Estate' && p.status !== 'Completed' ? openSlots(p.id, { days: 10, limit: 15 }) : [], rooms: stayOffers({ project: p.id }) }; }));
const phoneOf = (b) => { const phone = String(b.phone || '').trim(); if (!phone) bad('Enter your phone number', 'phone'); return phone; };
// The phone number is not verified here, so visits and stays from the website wait for a person to confirm them.
api.post('/public/visit', wrap((req) => {
  limit(`visit:${req.ip}`, 6, 3600); const b = req.body; const sent = { message: 'Thank you. Your request is with our team, who will confirm the visit with you.' }; if (b.website) return sent;
  const p = raw('Project', String(b.project || '')); if (!p?.published || p.category !== 'Real Estate') throw new AppError(404, 'Project not found'); const phone = phoneOf(b);
  tx(() => { const l = insert('Lead', { lead_name: b.name, phone, email: b.email, vertical: p.category, project_interest: p.id, requirement: b.message, source: 'Website' }, SYSTEM); bookVisit({ lead: l.id, project: p.id, slot: b.slot, by: 'Customer', visitors: Number(b.visitors) || 2, confirm: false }); }); return sent;
}));
api.get('/public/rooms', wrap((req) => { limit(`rooms:${req.ip}`, 120, 600); const q = req.query; return stayOffers({ project: q.project ? String(q.project) : undefined, check_in: String(q.check_in || ''), check_out: String(q.check_out || ''), guests: Number(q.guests) || 1 }); }));
api.post('/public/stay', wrap((req) => {
  limit(`stay:${req.ip}`, 6, 3600); const b = req.body; const sent = { message: 'Thank you. We have your request and will confirm the room and payment with you.' }; if (b.website) return sent;
  const t = raw('Room Type', String(b.room_type || '')); if (!t?.published || !raw('Project', t.project)?.published) throw new AppError(404, 'Room not found'); const phone = phoneOf(b);
  tx(() => { const l = insert('Lead', { lead_name: b.name, phone, email: b.email, vertical: 'Hospitality', project_interest: t.project, requirement: b.message || `${t.title}, ${b.check_in} to ${b.check_out}`, source: 'Website' }, SYSTEM); upsertStay(l.id, { room_type: t.id, check_in: String(b.check_in || ''), check_out: String(b.check_out || ''), guests: Number(b.guests) || 1, source: 'Website' }); }); return sent;
}));
api.post('/public/enquiry', wrap((req) => {
  limit(`enq:${req.ip}`, 10, 3600); const b = req.body; if (b.website) return { ok: true }; // honeypot
  const p = b.project && raw('Project', b.project); const u = b.utm || {};
  insert('Lead', { lead_name: b.name, phone: b.phone, email: b.email, vertical: p?.published ? p.category : VERTICALS.includes(b.vertical) ? b.vertical : VERTICALS[0], project_interest: p?.published ? p.id : null, budget: b.budget, location: b.location, requirement: [b.investor && 'Interested as an investor.', b.message].filter(Boolean).join(' '), source: 'Website', utm_source: u.source, utm_medium: u.medium, utm_campaign: u.campaign }, SYSTEM);
  return { message: 'Thank you. Our team will contact you soon.' };
}));
api.post('/public/apply', wrap((req) => { limit(`apply:${req.ip}`, 5, 3600); const b = req.body; const j = raw('Job Opening', b.job); if (!j?.published || j.status !== 'Open') bad('This position is no longer open'); insert('Job Applicant', { applicant_name: b.name, email: b.email, phone: b.phone, job_opening: j.id, experience_years: b.experience, skills: b.skills, resume_text: b.resume }, SYSTEM); return { message: 'Application received. Our HR team will contact you if there is a match.' }; }));
const convByToken = (t) => { const c = find('Conversation', "token=? AND channel='Website'", String(t || ''))[0]; if (!c) throw new AppError(404, 'This chat has ended. Start a new one.'); return c; };
const msgs = (id, after = 0) => all('SELECT id, sender, author, text, at FROM _messages WHERE conversation=? AND id>? ORDER BY id', id, Number(after) || 0);
api.post('/public/chat', wrap(async (req) => {
  limit(`chat:${req.ip}`, 40, 600); const text = String(req.body.message || '').trim(); if (!text || text.length > 1500) bad('Write a message of up to 1,500 characters');
  const conv = req.body.token ? convByToken(req.body.token) : insert('Conversation', { channel: 'Website', token: crypto.randomBytes(24).toString('hex') }, SYSTEM);
  if (get('SELECT COUNT(*) n FROM _messages WHERE conversation=?', conv.id).n > 200) bad('This chat is very long. Please call us to continue.');
  await receive(conv.id, text); return { token: conv.token, status: raw('Conversation', conv.id).status };
}));
api.get('/public/chat/:token', wrap((req) => { const c = convByToken(req.params.token); return { status: c.status, messages: msgs(c.id, req.query.after).map(({ author, ...m }) => ({ ...m, name: m.sender === 'staff' ? titleOf('User', author) : undefined })) }; }));

// ── Vendors and contractors, through their private link
api.use('/vendor', vendorPortal);

// ── Files
const INLINE = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1, 'image/gif': 1, 'application/pdf': 1 };
api.get('/files/:id', (req, res) => {
  const f = get('SELECT * FROM _files WHERE id=?', req.params.id); if (!f || !canSeeFile(req.user, f.id)) return res.status(404).json({ error: 'File not found' });
  const name = encodeURIComponent(f.name); res.set({ 'Content-Type': INLINE[f.mime] ? f.mime : 'application/octet-stream', 'Content-Disposition': `${INLINE[f.mime] && !req.query.download ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`, 'Cache-Control': 'private, max-age=300' });
  res.end(readFile(f.id));
});

api.use((req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Sign in to continue' })));
api.post('/files', express.raw({ type: '*/*', limit: '15mb' }), wrap((req) => {
  if (!isDesk(req.user)) throw new AppError(403, 'Only staff can upload files');
  if (!Buffer.isBuffer(req.body) || !req.body.length) bad('The file is empty'); limit(`file:${req.user.id}`, 100, 600);
  const f = { id: crypto.randomUUID(), name: String(req.query.name || 'file').replace(/[\\/\r\n"]/g, '_').slice(0, 150), mime: String(req.headers['content-type']).split(';')[0], size: req.body.length };
  saveFile(f.id, req.body); run('INSERT INTO _files VALUES(?,?,?,?,?,?)', f.id, f.name, f.mime, f.size, req.user.id, now()); return f;
}));
api.get('/me', wrap((req) => { const u = req.user; const e = employeeOf(u); const a = e && get('SELECT check_in, check_out FROM t_attendance WHERE employee=? AND date=?', e.id, today()); return { id: u.id, full_name: u.full_name, roles: u.roles, desk: isDesk(u), employee: e && { id: e.id, name: e.employee_name, today: a || null }, ai: aiReady(), speech: speechReady(), company: settings().company }; }));
api.post('/me/password', wrap((req) => { limit(`pw:${req.user.id}`, 10, 600); if (!verify(req.user.id, req.body.current)) bad('Your current password is not correct', 'current'); setPassword(req.user.id, req.body.password); const t = cookie(req, 'sid'); run('DELETE FROM _sessions WHERE user=? AND token<>?', req.user.id, crypto.createHash('sha256').update(t).digest('hex')); }));

// ── Customer and investor app
const portal = express.Router();
portal.use((req, res, next) => { if (!req.user.roles.includes('Customer') || !req.user.customer) return res.status(403).json({ error: 'Your login is not linked to a customer record yet. Contact our team.' }); next(); });
portal.get('/', wrap((req) => {
  const c = raw('Customer', req.user.customer); const projects = customerProjects(c.id).map((id) => raw('Project', id)).filter(Boolean);
  const bookings = find('Booking', 'customer=? ORDER BY created DESC', c.id).map((b) => { const u = raw('Unit', b.unit); return { ...pub(b, 'id', 'status', 'booking_date', 'value'), unit: u.unit_no, unit_type: u.unit_type, area: u.area, project: titleOf('Project', b.project) }; });
  const payments = find('Payment', 'customer=? ORDER BY due_date', c.id).map((p) => pub(p, 'id', 'description', 'booking', 'due_date', 'amount', 'paid_amount', 'paid_on', 'reference', 'status'));
  return { customer: pub(c, 'customer_name', 'category', 'phone', 'email', 'language'), languages: LANGUAGES, investments: investorView(c.id), stays: find('Stay', 'customer=? ORDER BY check_in DESC LIMIT 20', c.id).map((x) => ({ ...pub(x, 'id', 'status', 'check_in', 'check_out', 'nights', 'rooms', 'amount'), property: titleOf('Project', x.project), room_type: titleOf('Room Type', x.room_type) })), projects: projects.map((p) => ({ ...projCard(p), milestones: find('Milestone', 'project=? ORDER BY due_date', p.id).map((m) => pub(m, 'title', 'due_date', 'status', 'achieved_on')), updates: find('Project Update', 'project=? AND published=1 ORDER BY date DESC LIMIT 40', p.id).filter((u) => customerSeesUpdate(c.id, u)).slice(0, 20).map((u) => pub(inLanguage(u, c.language), 'id', 'title', 'date', 'content', 'image')) })), bookings, payments, documents: find('Shared Document', "visibility<>'Internal'").filter((d) => customerSeesDoc(req.user, d)).map((d) => pub(d, 'id', 'title', 'type', 'file', 'created')), requests: find('Support Request', 'customer=? ORDER BY created DESC', c.id).map((r) => pub(r, 'id', 'subject', 'status', 'message', 'reply', 'created')), notifications: all('SELECT id, title, at, read FROM _notifications WHERE user=? ORDER BY id DESC LIMIT 20', req.user.id) };
}));
portal.post('/request', wrap((req) => { limit(`sup:${req.user.id}`, 20, 3600); const r = insert('Support Request', { customer: req.user.customer, subject: req.body.subject, message: req.body.message, owner: req.user.id }, SYSTEM); return { id: r.id }; }));
portal.put('/language', wrap((req) => { if (!LANGUAGES.includes(req.body.language)) bad('Choose a language'); update('Customer', req.user.customer, { language: req.body.language }, SYSTEM); }));
portal.use(buyer);
api.use('/portal', portal);

// ── Staff workspace
api.use((req, res, next) => (isDesk(req.user) ? next() : res.status(403).json({ error: 'This area is for Talenmark staff' })));
const dt = (req) => bySlug[req.params.slug]?.name || (() => { throw new AppError(404, 'Unknown page'); })();
const jq = (v) => { if (!v) return undefined; try { return JSON.parse(v); } catch { bad('Invalid filters'); } };

api.get('/meta', wrap((req) => ({ modules: MODULES.filter((m) => DOCTYPES.some((d) => d.module === m.name && access(req.user, d.name).r)), doctypes: Object.fromEntries(DOCTYPES.filter((d) => access(req.user, d.name).r).map(({ table, data, perms, own, ownEmployee, workflow, ...d }) => [d.name, { ...d, fields: d.fields.filter((x) => !x.hidden && !x.secret), workflow: workflow?.states, can: access(req.user, d.name) }])), today: today() })));
// ── Today, voice notes and room availability
api.get('/today', wrap((req) => todayList(req.user)));
api.post('/today/drafts', wrap((req) => { limit(`ai:${req.user.id}`, 60, 600); return writeDrafts(req.user); }));
api.get('/availability', wrap((req) => calendar(req.user, req.query.from ? String(req.query.from) : undefined)));
api.post('/voice', express.raw({ type: 'audio/*', limit: '15mb' }), wrap(async (req) => { limit(`voice:${req.user.id}`, 30, 600); if (!Buffer.isBuffer(req.body) || !req.body.length) bad('The recording is empty'); return { text: await transcribe(req.body, String(req.headers['content-type']).split(';')[0]) }; }));
api.post('/site-note', wrap((req) => { limit(`ai:${req.user.id}`, 60, 600); return reportFromNote(req.body.text, req.user); }));

api.use(build);

api.get('/dashboard/:module', wrap((req) => dashboard(req.params.module, req.user, req.query)));
api.get('/dashboard/:module/brief', wrap((req) => { limit(`ai:${req.user.id}`, 60, 600); return brief(req.params.module, req.user); }));
api.post('/ask', wrap((req) => { limit(`ai:${req.user.id}`, 60, 600); return askAnything(req.body.question, req.body.history, req.user, req.body.on); }));
api.get('/home', wrap((req) => homeData(req.user)));
api.get('/home/brief', wrap((req) => { limit(`ai:${req.user.id}`, 60, 600); return homeBrief(req.user, req.query.fresh === '1'); }));
api.get('/search', wrap((req) => { const q = String(req.query.q || '').trim(); if (q.length < 2) return []; const out = []; for (const d of DOCTYPES) { if (!access(req.user, d.name).r) continue; for (const r of getList(d.name, req.user, { q, limit: 4 }).rows) out.push({ doctype: d.name, slug: d.slug, id: r.id, title: titleOf(d.name, r.id) }); if (out.length > 24) break; } return out; }));
api.get('/link/:slug', wrap((req) => { const d = def(dt(req)); if (!d.linkable && !access(req.user, d.name).r) throw new AppError(403, "You can't search these records"); const q = String(req.query.q || ''); const extra = req.query.project && d.data.some((x) => x.name === 'project') ? 'AND project=?' : ''; const guard = d.linkable ? '' : null; if (guard === null) return getList(d.name, req.user, { q: req.query.q, limit: 15 }).rows.map((r) => ({ id: r.id, title: titleOf(d.name, r.id) })); return all(`SELECT id FROM ${d.table} WHERE (${contains('id')} OR ${contains(`"${d.title}"`)}) ${d.name === 'User' ? "AND enabled=1 AND roles NOT LIKE '%\"Customer\"%'" : ''} ${extra} ORDER BY "${d.title}" LIMIT 15`, ...[q, q, ...(extra ? [String(req.query.project)] : [])]).map((r) => ({ id: r.id, title: titleOf(d.name, r.id) })); }));

api.get('/notifications', wrap((req) => ({ unread: get('SELECT COUNT(*) n FROM _notifications WHERE user=? AND read=0', req.user.id).n, items: all('SELECT * FROM _notifications WHERE user=? ORDER BY id DESC LIMIT 40', req.user.id).map((n) => ({ ...n, slug: byName[n.doctype]?.slug })) })));
api.post('/notifications/read', wrap((req) => { req.body.id ? run('UPDATE _notifications SET read=1 WHERE user=? AND id=?', req.user.id, Number(req.body.id)) : run('UPDATE _notifications SET read=1 WHERE user=?', req.user.id); }));
api.post('/attendance/punch', wrap((req) => { const e = employeeOf(req.user); if (!e) bad('Your login is not linked to an employee record. Ask HR to link it.'); const a = punch(e); return pub(a, 'check_in', 'check_out', 'status'); }));

// Empty lists that make no sense for this kind of project stay off its page.
const HOTEL = ['Stay', 'Guest Request', 'Event Enquiry', 'Guest Review', 'Investment', 'Room', 'Room Type', 'Venue', 'Event Package'];
const WRONG = { Hospitality: ['Unit', 'Site Visit', 'Commitment', 'Change Request'], Property: HOTEL };
const full = (name, id, user) => {
  const d = def(name); const doc = getDoc(name, id, user); const a = access(user, name);
  const files = {}; const addFile = (v) => { if (v && !files[v]) files[v] = get('SELECT name, mime, size FROM _files WHERE id=?', v); };
  for (const f of d.data) { if (f.type === 'Attach') addFile(doc[f.name]); if (f.type === 'Table') for (const c of f.fields) if (c.type === 'Attach') doc[f.name].forEach((l) => addFile(l[c.name])); }
  const links = DOCTYPES.filter((o) => access(user, o.name).r).flatMap((o) => o.data.filter((f) => f.type === 'Link' && f.options === name).map((f) => ({ doctype: o.name, slug: o.slug, field: f.name, label: f.label, count: getList(o.name, user, { filters: [[f.name, '=', id]], limit: 1 }).total, canCreate: !!access(user, o.name).c && !f.ro && !o.readonly }))).filter((l) => l.count || (l.canCreate && ['Follow Up', 'Quotation', 'Booking', 'Payment', 'Interview', 'Task', 'Milestone', 'Site Report', 'Material Request', 'Supplier Quotation', 'Shared Document', 'Project Update', 'Marketing Activity', 'Unit', 'Site Visit', 'Commitment', 'Stay', 'Guest Request', 'Event Enquiry', 'Guest Review', 'Investment', 'Room', 'Room Type', 'Venue', 'Event Package', 'Work Order', 'RA Bill', 'Snag', 'Change Request', 'BOQ Item', 'Stock Entry', 'Site Log'].includes(l.doctype) && !(name === 'Project' && WRONG[doc.category === 'Hospitality' ? 'Hospitality' : 'Property'].includes(l.doctype))));
  const buttons = buttonsFor(name, doc, user); const person = name === 'Customer' ? id : doc.customer || (doc.stay && raw('Stay', doc.stay)?.customer);
  if (name === 'Lead' && doc.status === 'Won' && access(user, name).w && !get('SELECT 1 ok FROM t_project WHERE customer=? AND instr(description, ?) > 0', doc.customer, doc.id)) buttons.push({ key: 'to_project', label: 'Hand to project team' });
  if (name === 'Supplier Quotation' && has(user, 'Purchase Manager') && raw('Material Request', doc.material_request).status === 'Approved') buttons.push({ key: 'select', label: 'Select and create order' });
  if (name === 'AI Test Case') buttons.push({ key: 'run_test', label: 'Run test' });
  return { doc, titles: titlesFor(d, [doc]), files, links, buttons, actions: actionsFor(name, doc, user), locked: isLocked(d, doc), can: { w: !!a.w && !d.readonly, d: !!a.d && !d.readonly && name !== 'User' }, profile: person && access(user, 'Customer').r === 'all' && raw('Customer', person) ? { id: person, name: titleOf('Customer', person), rows: profile(person, user) } : undefined, balance: name === 'Employee' ? leaveBalance(id) : undefined, activity: all('SELECT * FROM _activity WHERE doctype=? AND docname=? ORDER BY id DESC LIMIT 60', name, id).map((x) => ({ ...x, user_name: x.user === 'system' ? 'System' : titleOf('User', x.user) })) };
};
api.get('/doc/:slug', wrap((req) => getList(dt(req), req.user, { ...req.query, filters: jq(req.query.filters) })));
api.post('/doc/:slug', wrap((req) => ({ id: insert(dt(req), req.body, req.user).id })));
api.get('/doc/:slug/:id', wrap((req) => full(dt(req), req.params.id, req.user)));
api.put('/doc/:slug/:id', wrap((req) => { update(dt(req), req.params.id, req.body, req.user); return full(dt(req), req.params.id, req.user); }));
api.delete('/doc/:slug/:id', wrap((req) => { remove(dt(req), req.params.id, req.user); }));
api.post('/doc/:slug/:id/transition', wrap((req) => { transition(dt(req), req.params.id, String(req.body.action || ''), req.user, req.body.reason); return full(dt(req), req.params.id, req.user); }));
api.post('/doc/:slug/:id/comment', wrap((req) => { const n = dt(req); getDoc(n, req.params.id, req.user); const text = String(req.body.text || '').trim(); if (!text || text.length > 5000) bad('Write a comment first'); log(n, req.params.id, 'comment', text, req.user); const doc = raw(n, req.params.id); notify([doc.assigned_to, doc.owner, doc.manager].filter((u) => u && u !== req.user.id && raw('User', u)), `${req.user.full_name} commented on ${titleOf(n, doc.id)}`, n, doc.id); return full(n, doc.id, req.user); }));
api.post('/doc/:slug/:id/ai/:key', wrap((req) => { limit(`ai:${req.user.id}`, 60, 600); return assist(dt(req), req.params.id, req.params.key, req.user); }));
api.post('/doc/:slug/:id/do/:key', wrap(async (req) => {
  const n = dt(req); const { id, key } = req.params; getDoc(n, id, req.user);
  if (n === 'Lead' && key === 'to_project') { if (!access(req.user, 'Lead').w) throw new AppError(403, "You can't do this"); const p = tx(() => handToProjects(id, req.user)); return { message: `Project ${p.id} created and the project team was notified` }; }
  if (n === 'Supplier Quotation' && key === 'select') { if (!has(req.user, 'Purchase Manager')) throw new AppError(403, 'Only a purchase manager can select a vendor'); return { open: ['purchase-order', selectQuotation(id, req.user).id] }; }
  if (n === 'AI Test Case' && key === 'run_test') { limit(`ai:${req.user.id}`, 60, 600); const r = await runTest(id, req.user); return { message: `Test ${r.last_result === 'Pass' ? 'passed' : 'failed'}` }; }
  limit(`do:${req.user.id}`, 120, 600); const done = await runAction(n, id, key, req.user); if (done) return done;
  throw new AppError(404, 'Unknown action');
}));
api.post('/doc/:slug/:id/send', wrap((req) => { limit(`send:${req.user.id}`, 60, 600); return tx(() => send(dt(req), req.params.id, req.body.text, req.user)); }));
api.get('/report/:slug', wrap((req) => report(dt(req), req.user, { ...req.query, filters: jq(req.query.filters) })));
const csv = (v) => { let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); if (/^[=+\-@\t]/.test(s) && !/^[+-]?[\d\s]+(\.\d+)?$/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
api.get('/export/:slug', wrap((req, res) => { const d = def(dt(req)); const { rows, titles } = getList(d.name, req.user, { ...req.query, filters: jq(req.query.filters), limit: 5000 }); const cols = d.data.filter((f) => !f.hidden && !f.secret); const text = [['ID', ...cols.map((c) => c.label), 'Created'], ...rows.map((r) => [r.id, ...cols.map((c) => (c.type === 'Link' ? titles[`${c.options}:${r[c.name]}`] || r[c.name] : r[c.name])), r.created])].map((l) => l.map(csv).join(',')).join('\r\n'); res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${d.slug}-${today()}.csv"` }).send(`\ufeff${text}`); }));

// ── Conversations
const conv = (req) => { getDoc('Conversation', req.params.id, req.user); return raw('Conversation', req.params.id); };
const canTalk = (req) => { if (!access(req.user, 'Conversation').w) throw new AppError(403, 'You can view conversations but not reply'); };
api.get('/conversation/:id', wrap((req) => { const { token, ...c } = conv(req); return { ...c, assigned_name: titleOf('User', c.assigned_to), messages: msgs(c.id).map((m) => ({ ...m, author: titleOf('User', m.author) })), can_reply: !!access(req.user, 'Conversation').w }; }));
api.post('/conversation/:id/reply', wrap((req) => { canTalk(req); const c = conv(req); const text = String(req.body.text || '').trim(); if (!text || text.length > 4000) bad('Write a reply first'); tx(() => { addMessage(c.id, 'staff', text, req.user.id); update('Conversation', c.id, { status: 'Human', assigned_to: c.assigned_to || req.user.id }, SYSTEM, { quiet: true }); if (c.lead) update('Lead', c.lead, { last_contacted: now(), escalated: 0 }, SYSTEM, { quiet: true }); if (c.channel === 'WhatsApp') queueWhatsApp(c.phone, 'Staff reply', text, { language: c.lead ? raw('Lead', c.lead).language : undefined }); }); const why = c.channel === 'WhatsApp' && whatsappReady() && blockedReason(c.phone, 'Team Message', c.lead && raw('Lead', c.lead).language); return { warning: why || undefined }; }));
api.post('/conversation/:id/promises', wrap((req) => { canTalk(req); limit(`ai:${req.user.id}`, 60, 600); return promises(conv(req).id, req.user); }));
api.post('/conversation/:id/status', wrap((req) => { canTalk(req); const c = conv(req); if (!['AI', 'Human', 'Closed'].includes(req.body.status)) bad('Unknown status'); update('Conversation', c.id, { status: req.body.status, ...(req.body.status === 'Human' && !c.assigned_to ? { assigned_to: req.user.id } : {}) }, SYSTEM); }));
api.post('/playground', wrap(async (req) => { if (!access(req.user, 'AI Test Case').c) throw new AppError(403, 'You can’t test the AI agent'); limit(`ai:${req.user.id}`, 60, 600); const text = String(req.body.message || '').trim().slice(0, 1500); if (!text) bad('Write a message first'); const c = req.body.id ? raw('Conversation', req.body.id) : insert('Conversation', { channel: 'Test', visitor_name: `Test by ${req.user.full_name}` }, SYSTEM); if (c?.channel !== 'Test') bad('Unknown test chat'); await receive(c.id, text); const x = raw('Conversation', c.id); return { id: c.id, status: x.status, handover_reason: x.handover_reason, collected: x.collected, messages: msgs(c.id) }; }));

// ── Administration
api.use('/admin', (req, res, next) => (has(req.user) ? next() : res.status(403).json({ error: 'Only an administrator can open this page' })));
api.get('/admin/settings', wrap(() => { const s = settings(); return { values: Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k]])), erpnext: syncStatus(), connections: { ai: { ready: aiReady(), needs: ['ANTHROPIC_API_KEY'].filter((k) => !process.env[k]) }, whatsapp: { ready: whatsappReady() && !!process.env.META_APP_SECRET, needs: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'META_APP_SECRET', 'META_VERIFY_TOKEN'].filter((k) => !process.env[k]) }, meta: { ready: !!(process.env.META_PAGE_TOKEN && process.env.META_APP_SECRET), needs: ['META_PAGE_TOKEN', 'META_APP_SECRET', 'META_VERIFY_TOKEN'].filter((k) => !process.env[k]) }, speech: { ready: speechReady(), needs: ['SPEECH_URL', 'SPEECH_MODEL'].filter((k) => !process.env[k]) }, erpnext: { ready: erpReady(), needs: ['ERPNEXT_URL', 'ERPNEXT_API_KEY', 'ERPNEXT_API_SECRET'].filter((k) => !process.env[k]) } }, usage: all('SELECT feature, COUNT(*) calls, SUM(input_tokens) input, SUM(output_tokens) output FROM _ai_usage WHERE at>=? GROUP BY feature ORDER BY output DESC', addDays(today(), -30)) }; }));
api.put('/admin/settings', wrap((req) => tx(() => { for (const [k, v] of Object.entries(req.body)) { if (!(k in DEFAULTS)) bad(`Unknown setting ${k}`); const num = typeof DEFAULTS[k] === 'number'; const max = k === 'bank_balance' ? 1e12 : 720; if (num && !(Number(v) >= 0 && Number(v) <= max)) bad(max === 720 ? 'Enter a number between 0 and 720' : 'Enter an amount of 0 or more', k); if (k === 'site_url' && v && !/^https?:\/\/[^\s/]+$/.test(String(v).replace(/\/+$/, ''))) bad('Enter an address such as https://example.com', k); if (['late_after', 'visit_start', 'visit_end'].includes(k) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) bad('Enter a time such as 09:30', k); saveSetting(k, num ? Number(v) : String(v).slice(0, 4000)); } const z = settings(); if (z.visit_end <= z.visit_start) bad('Must be after the first visit', 'visit_end'); })));
api.post('/admin/password', wrap((req) => { const u = raw('User', String(req.body.user)); if (!u) bad('User not found'); setPassword(u.id, req.body.password); run('DELETE FROM _sessions WHERE user=?', u.id); log('User', u.id, 'edit', 'set a new password', req.user); }));
api.post('/admin/erpnext/:action', wrap(async (req) => { if (!erpReady()) bad('Add the ERPNext address and API keys to the server settings first'); try { if (req.params.action === 'pull') { const r = await pull(); return { message: `Updated from ERPNext: ${Object.entries(r).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ')}` }; } if (req.params.action === 'push') { const n = pushAll(); await pushPending(); return { message: `${n} records queued for ERPNext` }; } if (req.params.action === 'retry') { const n = run("UPDATE t_erpnext_sync_log SET status='Pending', attempts=0 WHERE status='Failed' AND direction='Push'").changes; await pushPending(); return { message: `Retried ${n} records` }; } } catch (e) { throw e instanceof AppError ? e : new AppError(502, `ERPNext could not be reached: ${e.message}`); } throw new AppError(404, 'Unknown action'); }));

api.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

// On Cloudflare the static pages are served before a request reaches this app.
if (import.meta.dirname) {
  const dist = path.resolve(import.meta.dirname, '../web/dist');
  app.use(express.static(dist, { index: false, setHeaders: (res, p) => { if (p.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable'); } }));
  app.get(/.*/, (req, res) => (fs.existsSync(path.join(dist, 'index.html')) ? res.sendFile(path.join(dist, 'index.html')) : res.status(503).type('text').send('Run "npm run build" first')));
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (res.headersSent) return res.destroy();
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message, field: err.field });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That is too large. Files can be up to 15 MB.' });
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'The request could not be read' });
  console.error(err); res.status(500).json({ error: 'Something went wrong on our side. Try again.' });
});
