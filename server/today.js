// The morning action list: the few leads worth a salesperson's time today, why, and a message to approve.
import { z } from 'zod';
import { all, get, run, now, today, settings, hoursFromNow, addDays, day, inr, when } from './db.js';
import { AppError, SYSTEM, access, find, getDoc, getList, log, raw, titleOf, update } from './engine.js';
import { FEATURES, transcript } from './ai.js';
import { BASE, aiReady, ask } from './llm.js';
import { blockedReason, sendApproved } from './messaging.js';

const OPEN = ['New', 'Contacted', 'Qualified', 'Site Visit', 'Negotiation'];
/** Every reason to act on a lead today, strongest first. */
function reasons(l) {
  const out = []; const t = now(); const add = (weight, why, action, about) => out.push({ weight, why, action, about });
  const visit = find('Site Visit', "lead=? AND status<>'Cancelled' ORDER BY scheduled_at DESC LIMIT 1", l.id)[0]; const project = titleOf('Project', visit?.project || l.project_interest);
  if (l.conversation) { const m = get('SELECT sender, at, text FROM _messages WHERE conversation=? ORDER BY id DESC LIMIT 1', l.conversation); if (m?.sender === 'customer' && m.at > hoursFromNow(-24 * 7)) add(45, 'Waiting for your reply in chat', 'Reply', 'answer their last message'); }
  if (visit?.status === 'Confirmed' && visit.scheduled_at > t && visit.scheduled_at < hoursFromNow(30)) add(40, `Visits ${project} ${when(visit.scheduled_at)}`, 'Confirm the visit', `confirm the visit to ${project} on ${when(visit.scheduled_at)}`);
  if (visit?.status === 'Requested') add(42, `Asked to visit on ${when(visit.scheduled_at)}`, 'Confirm the visit', `confirm the visit to ${project}`);
  if (visit?.status === 'Completed' && visit.scheduled_at > hoursFromNow(-96)) add(35, `Visited ${project}${visit.rating ? ` and rated it ${visit.rating} of 5` : ''}`, 'Ask for a decision', `ask what they thought of ${project} after the visit`);
  if (visit?.status === 'No Show' && visit.scheduled_at > hoursFromNow(-96)) add(30, 'Missed the visit', 'Offer a new time', `offer a new time to visit ${project}`);
  const promise = get("SELECT title, risk FROM t_commitment WHERE lead=? AND status='Open' AND risk IN ('At Risk','Overdue') LIMIT 1", l.id); if (promise) add(32, `Promise ${promise.risk.toLowerCase()}: ${promise.title}`, 'Call before they ask', null);
  const q = get("SELECT subject, valid_till FROM t_quotation WHERE lead=? AND status='Sent' AND valid_till BETWEEN ? AND ? LIMIT 1", l.id, today(), addDays(today(), 5)); if (q) add(28, `Quotation expires ${day(q.valid_till)}`, 'Follow up on the quotation', 'ask whether they have questions about the quotation');
  if (!l.last_contacted && l.status === 'New') add(l.created > hoursFromNow(-48) ? 34 : 24, 'New and not contacted yet', 'Make first contact', 'introduce yourself and ask one question about what they need');
  if (l.next_follow_up && l.next_follow_up < t) { const d = Math.floor((Date.now() - Date.parse(l.next_follow_up)) / 864e5); add(20 + Math.min(10, d), d ? `Follow-up ${d} day${d > 1 ? 's' : ''} overdue` : 'Follow-up is due', 'Follow up', 'follow up on their enquiry'); }
  else if (l.next_follow_up && l.next_follow_up.slice(0, 10) <= today()) add(18, 'Follow-up planned today', 'Follow up', 'follow up on their enquiry');
  if (out.length && l.status === 'Negotiation') out.push({ weight: 15, why: 'In negotiation' });
  return out.sort((a, b) => b.weight - a.weight);
}
const template = (l, r, me) => { const about = l.project_interest ? titleOf('Project', l.project_interest) : `our ${l.vertical} projects`; const hello = `Hello ${l.lead_name}, this is ${me} from ${settings().company}.`; return { 'Confirm the visit': `${hello} I look forward to showing you ${about}. Does the time still suit you?`, 'Ask for a decision': `${hello} Thank you for visiting ${about}. What did you think, and is there anything you would like to see again?`, 'Offer a new time': `${hello} I'm sorry we missed each other. Would another day this week suit you to see ${about}?`, 'Follow up on the quotation': `${hello} Do you have any questions about the quotation I sent? I'm happy to go through it with you.`, 'Make first contact': `${hello} Thank you for your interest in ${about}. What matters most to you: the size, the location or the budget?`, 'Follow up': `${hello} I wanted to check whether you are still looking at ${about}. Would a short call today help?` }[r.action] || null; };

export function todayList(user, { limit = 5 } = {}) {
  if (!access(user, 'Lead').r) return { items: [], total: 0 }; const me = user.roles.includes('Sales Executive') || user.roles.includes('Sales Manager');
  const { rows } = getList('Lead', user, { filters: [['status', 'in', OPEN], ...(user.roles.includes('Sales Executive') ? [['assigned_to', '=', user.id]] : [])], sort: 'next_follow_up asc', limit: 400 });
  const day0 = today(); const items = [];
  for (const l of rows) {
    if (l.last_contacted && today(new Date(l.last_contacted)) === day0) continue; const why = reasons(l); if (!why.length) continue;
    items.push({ l, why, base: why[0].weight + why.slice(1).reduce((s, r) => s + r.weight / 4, 0) });
  }
  // Score the strongest candidates only, so a long list stays quick.
  const top = items.sort((a, b) => b.base - a.base).slice(0, 40).map((x) => { const score = x.l.ai_score ?? FEATURES['Lead.score'].rules(FEATURES['Lead.score'].data(x.l)).score; return { ...x, score, rank: x.base + score * 0.4 }; }).sort((a, b) => b.rank - a.rank).slice(0, limit);
  return { total: items.length, ai: aiReady(), can_send: !!access(user, 'Lead').w, items: top.map(({ l, why, score }) => { const saved = get('SELECT text FROM _drafts WHERE lead=? AND date=?', l.id, day0)?.text; return { id: l.id, name: l.lead_name, phone: l.phone, stage: l.status, score, project: titleOf('Project', l.project_interest) || l.vertical, owner: me && l.assigned_to === user.id ? null : titleOf('User', l.assigned_to) || null, reasons: why.map((r) => r.why).slice(0, 3), action: why[0].action, about: why[0].about, draft: saved || template(l, why[0], user.full_name), written: saved ? 'ai' : 'template', conversation: why[0].action === 'Reply' ? l.conversation : null, blocked: l.phone ? blockedReason(l.phone, 'Follow-up', l.language) : 'No phone number is recorded' }; }) };
}
const Drafts = z.object({ drafts: z.array(z.object({ id: z.string(), message: z.string() })) });
/** Writes all of today's messages in one request and keeps them for the day. */
export async function writeDrafts(user) {
  const list = todayList(user); const todo = list.items.filter((x) => x.written !== 'ai' && x.about); if (!aiReady() || !todo.length || !list.can_send) return list;
  const r = await ask({ feature: 'morning list', user, system: BASE, schema: Drafts, messages: [{ role: 'user', content: `<leads>\n${JSON.stringify(todo.map((x) => { const l = raw('Lead', x.id); return { id: x.id, name: x.name, purpose: x.about, stage: x.stage, project: x.project, requirement: l.requirement, unit_type: l.unit_type, language: l.language, last_messages: l.conversation ? transcript(l.conversation).slice(-6) : [], last_outcome: get("SELECT outcome FROM t_follow_up WHERE lead=? AND outcome<>'' ORDER BY modified DESC LIMIT 1", l.id)?.outcome }; }))}\n</leads>\n\nFor each lead, write one WhatsApp message of 25 to 60 words from ${user.full_name} at ${settings().company} for its purpose. Refer to something specific to the person. Use their preferred language when given. Promise no prices, discounts, dates or availability. End with one easy question.` }] });
  for (const d of r.drafts) if (todo.some((x) => x.id === d.id) && d.message.trim()) run('INSERT OR REPLACE INTO _drafts VALUES(?,?,?)', d.id, today(), d.message.trim().slice(0, 2000));
  run('DELETE FROM _drafts WHERE date<?', addDays(today(), -7)); return todayList(user);
}
export function contacted(leadId, user, note) {
  const l = getDoc('Lead', leadId, user); const patch = { last_contacted: now(), escalated: 0 }; if (l.status === 'New') patch.status = 'Contacted'; if (!l.next_follow_up || l.next_follow_up < now()) patch.next_follow_up = hoursFromNow(48);
  update('Lead', leadId, patch, SYSTEM, { quiet: true }); log('Lead', leadId, 'edit', note, user);
}

/** Sends a message a person has read and approved. */
const TARGET = {
  Lead: (d) => ({ phone: d.phone, name: d.lead_name, purpose: 'Follow-up', project: titleOf('Project', d.project_interest), language: d.language }),
  Payment: (d) => { const c = raw('Customer', d.customer); return { phone: c.phone, name: c.customer_name, purpose: 'Payment Reminder', project: titleOf('Project', raw('Booking', d.booking).project), date: day(d.due_date), amount: inr(d.amount - (d.paid_amount || 0)), language: c.language }; },
  'Event Enquiry': (d) => ({ phone: d.phone, name: d.contact_name || d.title, purpose: 'Follow-up', project: titleOf('Project', d.project), language: raw('Lead', d.lead)?.language }),
};
export function send(dt, id, text, user) {
  const make = TARGET[dt]; if (!make) throw new AppError(404, 'Messages can\'t be sent from here'); const doc = getDoc(dt, id, user); if (!access(user, dt).w) throw new AppError(403, "You can't send messages from this record");
  const body = String(text || '').trim(); if (!body || body.length > 3000) throw new AppError(400, 'Write a message of up to 3,000 characters'); const { phone, purpose, language, ...params } = make(doc); if (!phone) throw new AppError(400, 'No phone number is recorded');
  sendApproved(phone, purpose, body, user, params, language);
  if (dt === 'Lead') contacted(id, user, 'sent a WhatsApp message'); else log(dt, id, 'edit', 'sent a WhatsApp message', user);
  if (dt === 'Event Enquiry') { const q = raw('Quotation', doc.quotation); if (q?.status === 'Draft') update('Quotation', q.id, { status: 'Sent' }, SYSTEM); if (doc.lead) contacted(doc.lead, SYSTEM, 'was sent an event proposal'); }
  return { message: 'Message queued for WhatsApp' };
}

// ── Proof that the AI is worth having
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function impact(days = 30) {
  const from = `${addDays(today(), -days)}T00:00:00.000Z`; const ai = []; const staff = []; let handled = 0; let convs = 0;
  const rows = all("SELECT m.conversation c, m.sender, m.at FROM _messages m JOIN t_conversation c ON c.id=m.conversation WHERE c.channel<>'Test' AND c.created>=? ORDER BY m.conversation, m.id", from); const by = Map.groupBy(rows, (r) => r.c);
  for (const list of by.values()) {
    convs++; const person = list.some((m) => m.sender === 'staff'); if (!person && list.some((m) => m.sender === 'ai')) handled++;
    let asked = null; for (const m of list) { if (m.sender === 'customer') asked ||= Date.parse(m.at); else { if (asked) (m.sender === 'ai' ? ai : staff).push((Date.parse(m.at) - asked) / 6e4); if (m.sender === 'staff' || m.sender === 'ai') asked = null; } }
  }
  const value = get("SELECT IFNULL(SUM(b.value),0) v, COUNT(*) n FROM t_booking b WHERE b.status<>'Cancelled' AND b.booking_date>=? AND b.customer IN (SELECT customer FROM t_lead WHERE IFNULL(conversation,'')<>'' AND IFNULL(customer,'')<>'')", from.slice(0, 10));
  return { convs, handled, ai: median(ai), staff: median(staff), visits: get("SELECT COUNT(*) n FROM t_site_visit WHERE booked_by='AI' AND created>=?", from).n, value: value.v, bookings: value.n };
}
