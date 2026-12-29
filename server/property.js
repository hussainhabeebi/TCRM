// Real estate rules: matching units, site visits, promises, late payment risk,
// updates to buyers, and what past results say about new leads.
import { z } from 'zod';
import { all, get, run, settings, now, today, addDays, daysBetween, hoursFromNow, atLocal, when, day, inr } from './db.js';
import { AppError, SYSTEM, access, find, getDoc, hooks, insert, log, raw, titleOf, update } from './engine.js';
import { LANGUAGES, PROMISES } from './meta.js';
import { managersOf, notify, ticks, usersWith } from './automation.js';
import { blockedReason, queueWhatsApp, tell } from './messaging.js';
import { BASE, aiReady, ask } from './llm.js';
import { deadlineIn } from './text.js';

const bad = (m, field) => { throw new AppError(400, m, field); };

// ── Units
export const unitLine = (u) => [u.unit_type && !u.unit_no.toLowerCase().startsWith(u.unit_type.toLowerCase()) ? `${u.unit_type} ${u.unit_no}` : u.unit_no, titleOf('Project', u.project), u.floor !== null && `floor ${u.floor}`, u.facing && `${u.facing.toLowerCase()} facing`, u.view, u.features, u.area && `${u.area} sq.ft`, u.price && inr(u.price)].filter(Boolean).join(', ');
export function availableUnits({ published } = {}) { return find('Unit', `status='Available' AND unit_type IS NOT 'Room' ${published ? 'AND project IN (SELECT id FROM t_project WHERE published=1)' : ''} ORDER BY price`); }

/** Real, available units ranked against what the customer asked for, each with its reasons. */
export function matchUnits({ project, unit_type, budget, location, preferences }, { limit = 3, published } = {}) {
  const wish = String(preferences || '').toLowerCase(); const high = /high|upper|top/.test(wish); const low = /\blow|ground/.test(wish); const face = wish.match(/\b(north|south|east|west)(?:[\s-](east|west))?\b/)?.[0].replace(' ', '-');
  const words = wish.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !/^(high|higher|upper|lower|floor|facing|east|west|north|south|with|view|near|prefer|prefers)$/.test(w));
  return availableUnits({ published }).map((u) => {
    let s = 0; const good = []; const but = []; const p = raw('Project', u.project);
    if (project) { if (u.project === project) s += 30; else s -= 25; }
    if (unit_type) { if (u.unit_type !== unit_type) return null; s += 30; good.push(unit_type); }
    if (budget && u.price) { const over = u.price - budget; if (over > budget * 0.1) return null; if (over <= 0) { s += 25 - Math.min(15, (-over / budget) * 30); good.push(-over < 1e5 ? 'Fits the budget' : `${inr(-over)} under budget`); } else { s += 5; but.push(`${inr(over)} over budget`); } }
    if (location && p.location && p.location.toLowerCase().includes(location.toLowerCase())) { s += 10; good.push(`In ${p.location}`); }
    if (u.floor !== null) { if (high) { s += Math.min(12, u.floor * 2); if (u.floor >= 3) good.push(`Floor ${u.floor}`); } if (low) { s += Math.max(0, 8 - u.floor * 2); if (u.floor <= 2) good.push(`Floor ${u.floor}`); } }
    if (face && u.facing) { if (u.facing.toLowerCase() === face) { s += 12; good.push(`${u.facing} facing`); } else but.push(`${u.facing} facing`); }
    const text = `${u.view || ''} ${u.features || ''} ${p.amenities || ''}`.toLowerCase(); for (const w of words) if (text.includes(w)) { s += 6; good.push(w[0].toUpperCase() + w.slice(1)); }
    return { ...u, project_name: p.project_name, match: s, reasons: [...new Set(good)], concerns: but };
  }).filter(Boolean).sort((a, b) => b.match - a.match || (a.price || 0) - (b.price || 0)).slice(0, limit);
}

// ── Site visits
const pad = (n) => String(n).padStart(2, '0');
/** Free visit times at a project over the coming days, at most three a day. */
export function openSlots(project, { days = 7, limit = 8, perDay = 3 } = {}) {
  const s = settings(); const out = []; const [h1, m1] = s.visit_start.split(':').map(Number); const [h2, m2] = s.visit_end.split(':').map(Number); const step = Math.max(15, s.visit_minutes); const soon = hoursFromNow(3);
  const taken = Object.fromEntries(all("SELECT scheduled_at t, COUNT(*) n FROM t_site_visit WHERE project=? AND status IN ('Requested','Confirmed') AND scheduled_at>? GROUP BY scheduled_at", project, now()).map((r) => [r.t, r.n]));
  for (let i = 0; i < days && out.length < limit; i++) {
    const free = []; for (let m = h1 * 60 + m1; m + step <= h2 * 60 + m2; m += step) { const t = atLocal(addDays(today(), i), `${pad(Math.floor(m / 60))}:${pad(m % 60)}`); if (t > soon && (taken[t] || 0) < Math.max(1, s.visits_per_slot)) free.push(t); }
    const every = Math.max(1, Math.ceil(free.length / perDay)); out.push(...free.filter((_, k) => k % every === 0).slice(0, perDay));
  }
  return out.slice(0, limit);
}
export const slotOpen = (project, iso) => openSlots(project, { days: 31, limit: 2000, perDay: 200 }).includes(iso);
export const visitText = (v) => `${titleOf('Project', v.project)} on ${when(v.scheduled_at)}`;

/** Books a visit asked for by a customer or the AI. A second request for the same project moves the first. */
export function bookVisit({ lead, project, slot, by, visitors, confirm = true }) {
  const at = new Date(slot); if (Number.isNaN(+at)) bad('Choose a visit time'); const iso = at.toISOString();
  const open = find('Site Visit', "lead=? AND project=? AND status IN ('Requested','Confirmed') AND scheduled_at>?", lead, project, now())[0];
  if (open?.scheduled_at === iso) return open;
  if (!slotOpen(project, iso)) throw new AppError(409, 'That time is no longer free. Choose another one.');
  const status = confirm ? 'Confirmed' : 'Requested';
  return open ? update('Site Visit', open.id, { scheduled_at: iso, status }, SYSTEM) : insert('Site Visit', { lead, project, scheduled_at: iso, status, booked_by: by, visitors: visitors || 2 }, SYSTEM);
}
hooks['Site Visit'] = {
  before(doc, old) {
    const l = raw('Lead', doc.lead); doc.project ||= l.project_interest; if (!doc.project) bad('Choose the project to visit', 'project'); doc.assigned_to ||= l.assigned_to;
    if (!old && doc.scheduled_at < now() && doc.status !== 'Completed') bad('Choose a time in the future', 'scheduled_at');
    if (doc.status === 'Completed' && doc.scheduled_at > hoursFromNow(1)) bad('This visit has not happened yet', 'status');
    if (old && old.scheduled_at !== doc.scheduled_at) doc.reminded = 0;
  },
  after(doc, old, user) {
    const l = raw('Lead', doc.lead); const open = !['Won', 'Lost'].includes(l.status); const moved = !old || old.scheduled_at !== doc.scheduled_at; const became = (s) => doc.status === s && old?.status !== s; const patch = {};
    const params = { name: l.lead_name, project: titleOf('Project', doc.project), date: when(doc.scheduled_at) };
    if (['Requested', 'Confirmed'].includes(doc.status) && moved) {
      if (doc.assigned_to !== user.id) notify(doc.assigned_to || usersWith('Sales Manager'), `${old ? 'Visit moved' : doc.status === 'Requested' ? 'Visit requested' : 'Visit booked'}: ${l.lead_name}, ${when(doc.scheduled_at)}`, 'Site Visit', doc.id, { tone: 'success' });
      if (['New', 'Contacted', 'Qualified'].includes(l.status)) patch.status = 'Site Visit'; if (open) patch.next_follow_up = doc.scheduled_at;
    }
    if (doc.status === 'Confirmed' && (moved || became('Confirmed'))) tell(l.phone, 'Visit Confirmation', `Hello ${l.lead_name}, your visit to ${visitText(doc)} is confirmed.${doc.assigned_to ? ` ${titleOf('User', doc.assigned_to)} will meet you there.` : ''} Reply here if you need another time.`, params, l.language);
    if (became('Completed')) {
      Object.assign(patch, { last_contacted: now(), escalated: 0 }); if (open) patch.next_follow_up = hoursFromNow(24);
      if (!doc.feedback && tell(l.phone, 'Visit Feedback', `Thank you for visiting ${params.project}, ${l.lead_name}. How was it, from 1 to 5? Tell us anything you liked or want changed.`, params, l.language)) update('Site Visit', doc.id, { feedback_asked: now() }, SYSTEM, { quiet: true });
    }
    if (became('No Show') && open) { patch.next_follow_up = hoursFromNow(2); notify(doc.assigned_to, `${l.lead_name} missed the visit. Offer a new time`, 'Lead', l.id, { tone: 'warning' }); }
    if (doc.feedback && doc.feedback !== old?.feedback && user.system) notify(doc.assigned_to, `${l.lead_name} gave feedback${doc.rating ? ` (${doc.rating} of 5)` : ''} on the visit`, 'Site Visit', doc.id, { tone: doc.rating && doc.rating <= 2 ? 'warning' : 'success' });
    if (Object.keys(patch).length) update('Lead', l.id, patch, SYSTEM);
  },
};
/** The first WhatsApp reply after asking for feedback is kept on the visit. */
export function catchFeedback(phone, text) {
  const v = phone && get("SELECT v.id FROM t_site_visit v JOIN t_lead l ON l.id=v.lead WHERE l.phone=? AND v.status='Completed' AND v.feedback_asked>? AND IFNULL(v.feedback,'')='' ORDER BY v.feedback_asked DESC LIMIT 1", phone, hoursFromNow(-72));
  if (!v) return false; const n = text.match(/^\D{0,20}([1-5])(?![\d.]|\s*(?:bhk|bed|room|pm|am|lakh))/i); update('Site Visit', v.id, { feedback: text, rating: n ? +n[1] : null }, SYSTEM); return true;
}

// ── Promises made to customers
const PROMISE = /\b(we will|we'll|i will|i'll|will be|guarantee\w*|promis\w+|assur\w+|includ\w+|free|complimentary|no extra|at no cost|waive\w*)\b/i;
const kind = (s) => (/hand\s?over|possession|complet|ready|move in|keys?\b/i.test(s) ? 'Handover Date' : /free|complimentary|includ|no extra|at no cost/i.test(s) ? 'Inclusion' : /discount|price|rate|waive/i.test(s) ? 'Price' : /instal|pay|emi/i.test(s) ? 'Payment Terms' : /tile|fitting|brand|floor|kitchen|finish/i.test(s) ? 'Specification' : 'Other');
const Promises = z.object({ promises: z.array(z.object({ title: z.string().describe('What was promised, under 12 words'), category: z.enum(PROMISES), promised_date: z.string().nullable().describe('YYYY-MM-DD, or null when no date was given'), quote: z.string().describe('The exact words of the staff member, copied without changes') })) });
const flat = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

/** Finds promises in what our side wrote. Each one must quote the message, and waits for a person to confirm it. */
export async function findPromises(convId, user) {
  const c = raw('Conversation', convId); const rows = all("SELECT id, sender, author, text, at FROM _messages WHERE conversation=? ORDER BY id", convId); const last = rows.at(-1)?.id || 0;
  const ours = rows.filter((m) => m.sender === 'staff' || (m.sender === 'ai' && aiReady())); let found = [];
  if (ours.length) {
    if (aiReady()) found = (await ask({ feature: 'promises', user, system: BASE, schema: Promises, messages: [{ role: 'user', content: `<conversation>\n${JSON.stringify(rows.slice(-80).map((m) => ({ from: m.sender === 'customer' ? 'customer' : 'company', at: m.at, text: m.text })))}\n</conversation>\n\nToday is ${today()}. List every commitment the company made to this customer: dates, prices, free or included items, specifications and payment terms. Leave out greetings, general facts about a project, visit times and "we will call you". Return an empty list if there are none.` }] })).promises;
    else found = ours.flatMap((m) => m.text.split(/(?<=[.!?])\s+|\n/).filter((x) => PROMISE.test(x) && (deadlineIn(x) || kind(x) !== 'Other') && !/\bvisit\b|call you|contact you/i.test(x)).map((x) => ({ title: x.trim().slice(0, 140), category: kind(x), promised_date: deadlineIn(x), quote: x.trim() })));
  }
  const lead = raw('Lead', c.lead); const known = new Set(find('Commitment', 'conversation=?', convId).map((x) => flat(x.quote))); let added = 0;
  for (const p of found.slice(0, 20)) {
    const from = p.quote.trim().length > 5 && ours.find((m) => flat(m.text).includes(flat(p.quote))); if (!from || known.has(flat(p.quote))) continue; // never keep words nobody wrote
    known.add(flat(p.quote)); added++;
    insert('Commitment', { title: p.title.slice(0, 200), category: p.category, promised_date: /^\d{4}-\d\d-\d\d$/.test(p.promised_date || '') && !Number.isNaN(Date.parse(p.promised_date)) ? p.promised_date : null, quote: p.quote, made_by: from.author ? titleOf('User', from.author) : 'AI assistant', status: 'Suggested', lead: c.lead, customer: lead?.customer, project: lead?.project_interest, assigned_to: c.assigned_to || lead?.assigned_to, conversation: convId }, SYSTEM);
  }
  update('Conversation', convId, { scanned: last }, SYSTEM, { quiet: true }); return added;
}
const failed = new Map();
/** Background: read conversations that went quiet with new messages from staff. */
export async function scanPromises() {
  for (const c of all("SELECT c.id FROM t_conversation c WHERE c.channel<>'Test' AND EXISTS(SELECT 1 FROM _messages m WHERE m.conversation=c.id AND m.sender='staff' AND m.id>IFNULL(c.scanned,0)) AND NOT EXISTS(SELECT 1 FROM _messages m WHERE m.conversation=c.id AND m.at>?) LIMIT 5", new Date(Date.now() - 15 * 6e4).toISOString())) {
    if (failed.get(c.id) > Date.now()) continue;
    try { await findPromises(c.id, SYSTEM); failed.delete(c.id); } catch (e) { failed.set(c.id, Date.now() + 36e5); console.error('Promise check failed:', e.message); }
  }
}
/** When a project is likely to finish: its plan, or its pace so far when that is slower. */
export function forecast(p) {
  if (!p) return null; if (p.status === 'Completed') return { date: today(), why: 'the project is complete' }; let out = p.end_date ? { date: p.end_date, why: `the plan says ${day(p.end_date)}` } : null;
  if (p.start_date && p.progress >= 10 && p.progress < 100) { const d = addDays(p.start_date, Math.round((daysBetween(p.start_date, today()) / p.progress) * 100)); if (daysBetween(p.start_date, today()) > 30 && (!out || d > out.date)) out = { date: d, why: `at the current pace it finishes around ${day(d)}` }; }
  return out;
}
export function judge(c) {
  if (!c.promised_date || c.status !== 'Open') return { risk: null, risk_reason: null }; const t = today();
  if (c.promised_date < t) return { risk: 'Overdue', risk_reason: `Promised by ${day(c.promised_date)}` };
  const m = c.milestone && raw('Milestone', c.milestone);
  if (m?.status === 'Achieved') return { risk: 'On Track', risk_reason: `${m.title} is complete` };
  if (m) return m.due_date > c.promised_date ? { risk: 'At Risk', risk_reason: `${m.title} is planned for ${day(m.due_date)}` } : m.due_date < t ? { risk: 'At Risk', risk_reason: `${m.title} is already late` } : { risk: 'On Track', risk_reason: `${m.title} is planned for ${day(m.due_date)}` };
  if (c.category === 'Handover Date') { const f = forecast(raw('Project', c.project)); if (f) return f.date > c.promised_date ? { risk: 'At Risk', risk_reason: f.why[0].toUpperCase() + f.why.slice(1) } : { risk: 'On Track', risk_reason: f.why[0].toUpperCase() + f.why.slice(1) }; }
  return daysBetween(t, c.promised_date) <= 3 ? { risk: 'At Risk', risk_reason: 'Due within 3 days' } : { risk: 'On Track', risk_reason: null };
}
hooks.Commitment = {
  before(doc) { const l = raw('Lead', doc.lead); if (l) { doc.customer ||= l.customer; doc.project ||= l.project_interest; doc.assigned_to ||= l.assigned_to; } if (doc.milestone && raw('Milestone', doc.milestone).project !== doc.project) bad('That milestone belongs to another project', 'milestone'); Object.assign(doc, judge(doc)); },
  after(doc, old) {
    if (!old && doc.status === 'Suggested') notify(doc.assigned_to || usersWith('Sales Manager'), `Check this promise: ${doc.title}`, 'Commitment', doc.id);
    if (['At Risk', 'Overdue'].includes(doc.risk) && doc.risk !== old?.risk) notify([doc.assigned_to, ...usersWith('Sales Manager'), ...(doc.project ? managersOf(doc.project) : [])], `Promise ${doc.risk === 'Overdue' ? 'overdue' : 'at risk'}: ${doc.title}`, 'Commitment', doc.id, { tone: 'danger' });
  },
};

// ── Late payment risk, from this customer's own record
export function paymentRisk(p) {
  if (p.status === 'Paid') return { risk: null, risk_reason: null };
  const others = find('Payment', 'customer=? AND id<>?', p.customer, p.id); const overdue = others.filter((x) => x.status !== 'Paid' && x.due_date < today()).length; const late = others.filter((x) => x.paid_on && x.paid_on > x.due_date).length;
  const request = get("SELECT 1 ok FROM t_support_request WHERE customer=? AND status<>'Resolved'", p.customer);
  if (p.due_date < today()) return { risk: 'High', risk_reason: `${daysBetween(p.due_date, today())} days overdue` };
  if (overdue) return { risk: 'High', risk_reason: `${overdue} other payment${overdue > 1 ? 's are' : ' is'} overdue` };
  if (late >= 2) return { risk: 'High', risk_reason: `Paid late ${late} times before` };
  if (late || request) return { risk: 'Medium', risk_reason: late ? 'Paid late once before' : 'Has an open support request' };
  return { risk: 'Low', risk_reason: others.some((x) => x.status === 'Paid') ? 'Has paid on time so far' : 'No earlier payments to compare' };
}

ticks.push(({ at, d, key }) => {
  const tomorrow = new Date(+at + 26 * 36e5).toISOString();
  for (const v of find('Site Visit', "status='Confirmed' AND IFNULL(reminded,0)=0 AND scheduled_at>? AND scheduled_at<?", at.toISOString(), tomorrow)) { const l = raw('Lead', v.lead); if (Date.parse(v.scheduled_at) - Date.parse(v.created) > 12 * 36e5) tell(l.phone, 'Visit Reminder', `Hello ${l.lead_name}, a reminder of your visit to ${visitText(v)}. Reply here if you need another time.`, { name: l.lead_name, project: titleOf('Project', v.project), date: when(v.scheduled_at) }, l.language); update('Site Visit', v.id, { reminded: 1 }, SYSTEM, { quiet: true }); }
  for (const v of find('Site Visit', "status='Confirmed' AND scheduled_at<?", new Date(+at - 2 * 36e5).toISOString())) notify(v.assigned_to, `Did ${titleOf('Lead', v.lead)} visit? Update the visit`, 'Site Visit', v.id, { tone: 'warning', dedupe: key(`vis:${v.id}`) });
  for (const c of find('Commitment', "status='Open' AND promised_date<>''")) { const r = judge(c); if (r.risk !== c.risk || r.risk_reason !== c.risk_reason) update('Commitment', c.id, r, SYSTEM, { quiet: true }); }
  for (const p of find('Payment', "status<>'Paid' OR risk IS NOT NULL")) { const r = paymentRisk(p); if (r.risk !== p.risk || r.risk_reason !== p.risk_reason) update('Payment', p.id, r, SYSTEM, { quiet: true }); if (r.risk === 'High' && p.due_date >= d && p.due_date <= addDays(d, 14)) notify(usersWith('Sales Manager'), `Likely late: ${titleOf('Customer', p.customer)}, ${inr(p.amount)} due ${day(p.due_date)}`, 'Payment', p.id, { tone: 'warning', dedupe: `risk:${p.id}` }); }
});

// ── Learning from closed leads
const CLOSED = "status IN ('Won','Lost')";
/** How leads like this one ended before. Small groups are pulled towards the overall rate. */
export function history(l) {
  const base = get(`SELECT COUNT(*) n, IFNULL(SUM(status='Won'),0) won FROM t_lead WHERE ${CLOSED} AND id<>?`, l.id); if (base.n < 10) return { closed: base.n, overall: null, similar: [], adjust: 0 };
  const overall = base.won / base.n; const similar = [];
  for (const [field, label] of [['source', l.source], ['project_interest', titleOf('Project', l.project_interest)], ['unit_type', l.unit_type]]) {
    if (!l[field]) continue; const r = get(`SELECT COUNT(*) n, IFNULL(SUM(status='Won'),0) won FROM t_lead WHERE ${CLOSED} AND id<>? AND "${field}"=?`, l.id, l[field]);
    if (r.n >= 5) similar.push({ group: label, closed: r.n, won: r.won, rate: Math.round((r.won / r.n) * 100), lift: (r.won + overall * 5) / (r.n + 5) - overall });
  }
  return { closed: base.n, overall: Math.round(overall * 100), similar, adjust: Math.max(-12, Math.min(12, Math.round(similar.reduce((s, x) => s + x.lift, 0) * 40))) };
}
/** Did Hot leads really buy more often? Uses the last score given while the lead was still open. */
export function scoreAccuracy() {
  const rows = all(`SELECT s.rating, COUNT(*) closed, SUM(l.status='Won') won FROM t_lead l JOIN _score_log s ON s.id=(SELECT MAX(id) FROM _score_log WHERE lead=l.id AND stage NOT IN ('Won','Lost')) WHERE l.${CLOSED} GROUP BY s.rating`);
  return ['Hot', 'Warm', 'Cold'].map((r) => rows.find((x) => x.rating === r)).filter(Boolean).map((r) => ({ label: `${r.rating} (${r.closed} closed)`, value: Math.round((r.won / r.closed) * 100) }));
}

// ── Updates to buyers
const Update = z.object({ title: z.string(), content: z.string(), translations: z.array(z.object({ language: z.enum(LANGUAGES), title: z.string(), content: z.string() })) });
/** Everyone who bought in a project, or only in one tower of it. */
export const buyersOf = (project, tower) => all("SELECT DISTINCT b.customer FROM t_booking b JOIN t_unit u ON u.id=b.unit WHERE b.project=? AND b.status<>'Cancelled' AND (?='' OR lower(IFNULL(u.tower,''))=lower(?))", project, tower || '', tower || '').map((r) => raw('Customer', r.customer));
export async function draftBuyerUpdate(projectId, user) {
  if (!access(user, 'Project Update').c) throw new AppError(403, "You can't create project updates");
  const p = raw('Project', projectId); const since = get('SELECT MAX(date) d FROM t_project_update WHERE project=?', p.id).d || addDays(today(), -60);
  const reports = find('Site Report', "project=? AND status='Reviewed' AND date>? ORDER BY date LIMIT 60", p.id, since); if (!reports.length) bad(`No site reports have been accepted since ${day(since)}. Accept a report first.`);
  const langs = [...new Set(buyersOf(p.id).map((c) => c.language).filter((l) => l && l !== 'English'))]; const next = find('Milestone', "project=? AND status='Pending' ORDER BY due_date LIMIT 1", p.id)[0]; const done = find('Milestone', "project=? AND status='Achieved' AND achieved_on>?", p.id, since);
  const u = aiReady() ? await ask({ feature: 'buyer update', user, effort: 'medium', system: BASE, schema: Update, messages: [{ role: 'user', content: `<data>\n${JSON.stringify({ project: p.project_name, stage: p.status, progress: p.progress, milestones_reached: done.map((m) => m.title), next_milestone: next?.title, reports: reports.map((r) => ({ date: r.date, work_done: r.work_done, delay_reason: r.delay_reason })) })}\n</data>\n\nWrite a warm, factual construction update of 60 to 120 words for people who bought a home here. Say what was finished and what comes next. If work was delayed, say so honestly in one sentence. Leave out vendor names, workers, internal problems and costs, and promise no dates. Translate it naturally into: ${langs.join(', ') || 'no other language, so return an empty list'}.` }] })
    : { title: `${p.project_name}: progress update`, content: `${reports.slice(-5).map((r) => r.work_done).join(' ')}\n\n${p.progress ? `The project is ${Math.round(p.progress)}% complete.` : ''}${next ? ` Next: ${next.title.toLowerCase()}.` : ''}`.trim(), translations: [] };
  const doc = insert('Project Update', { title: u.title.slice(0, 200), project: p.id, published: 0, image: reports.filter((r) => r.photo).at(-1)?.photo, content: u.content, translations: u.translations.filter((x) => langs.includes(x.language)), owner: user.id }, SYSTEM);
  log('Project Update', doc.id, 'ai', `was drafted from ${reports.length} accepted site report${reports.length > 1 ? 's' : ''}`, user); return doc;
}
export const inLanguage = (u, language) => ({ ...u, ...(u.translations?.find((t) => t.language === language) || {}) });
export function sendUpdate(id, user) {
  const u = getDoc('Project Update', id, user); if (!access(user, 'Project Update').w) throw new AppError(403, "You can't send updates"); if (!u.published) bad('Read the update, then tick "Visible in customer app" before sending it'); if (u.sent_on) bad('This update was already sent');
  const project = titleOf('Project', u.project); let sent = 0; let blocked = 0;
  for (const c of buyersOf(u.project, u.tower)) {
    if (!c.phone) continue; const x = inLanguage(u, c.language);
    const due = x.language ? null : find('Payment', "customer=? AND status<>'Paid' AND booking IN (SELECT id FROM t_booking WHERE project=?) ORDER BY due_date LIMIT 1", c.id, u.project)[0];
    const text = `${x.title}\n\n${x.content}${due ? `\n\nYour next payment: ${due.description}, ${inr(due.amount - (due.paid_amount || 0))}, due ${day(due.due_date)}.` : ''}`;
    if (blockedReason(c.phone, 'Project Update', c.language)) { blocked++; continue; }
    queueWhatsApp(c.phone, u.title, text, { purpose: 'Project Update', language: c.language, params: { name: c.customer_name, project } }); sent++;
  }
  if (!sent) throw new AppError(409, blocked ? 'No buyer could be messaged. Connect WhatsApp and add an approved "Project Update" template. The update is already visible in the customer app.' : 'No buyers with a phone number were found for this project.');
  update('Project Update', id, { sent_on: now() }, SYSTEM); log('Project Update', id, 'workflow', `sent to ${sent} buyer${sent > 1 ? 's' : ''}`, user); return { sent, blocked };
}

/** Everything we know about one person across property, stays and investments. */
export function profile(customer, user) {
  const c = raw('Customer', customer); const may = (dt) => access(user, dt).r === 'all'; const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0); const out = [];
  if (may('Booking')) { const b = find('Booking', "customer=? AND status<>'Cancelled'", c.id); if (b.length) out.push({ label: 'Buyer', detail: `${b.length} unit${b.length > 1 ? 's' : ''}, ${inr(sum(b, 'value'))}` }); }
  if (may('Stay')) { const s = find('Stay', "customer=? AND status IN ('Reserved','Checked In','Checked Out')", c.id); if (s.length) out.push({ label: 'Guest', detail: `${s.length} stay${s.length > 1 ? 's' : ''}, ${sum(s, 'nights')} nights, ${inr(sum(s, 'amount'))}` }); if (s.some((x) => x.property_interest)) out.push({ label: 'Interest', detail: 'Asked about buying or investing during a stay' }); }
  if (may('Investment')) { const i = find('Investment', "customer=? AND status='Active'", c.id); if (i.length) out.push({ label: 'Investor', detail: `${inr(sum(i, 'amount'))} in ${[...new Set(i.map((x) => titleOf('Project', x.project)))].join(', ')}` }); }
  if (may('Payment')) { const p = find('Payment', "customer=? AND status='Overdue'", c.id); if (p.length) out.push({ label: 'Overdue', detail: `${p.length} payment${p.length > 1 ? 's' : ''}, ${inr(sum(p, 'amount') - sum(p, 'paid_amount'))}`, tone: 'bad' }); }
  if (may('Commitment')) { const o = find('Commitment', "customer=? AND status='Open'", c.id); if (o.length) out.push({ label: 'Promises', detail: `${o.length} open${o.some((x) => ['At Risk', 'Overdue'].includes(x.risk)) ? ', some at risk' : ''}`, tone: o.some((x) => ['At Risk', 'Overdue'].includes(x.risk)) ? 'bad' : undefined }); }
  return out;
}
