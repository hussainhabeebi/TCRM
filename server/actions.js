// Extra buttons on records. Each says when it shows and what it does.
import { z } from 'zod';
import { addDays, today } from './db.js';
import { AppError, access, find, getDoc, insert, raw, titleOf, update } from './engine.js';
import { BASE, aiReady, ask } from './llm.js';
import { draftProposal, propertyLead } from './hospitality.js';
import { draftBuyerUpdate, findPromises, sendUpdate } from './property.js';
import { releaseUnit } from './construction.js';
import { contacted } from './today.js';
import { deadlineIn } from './text.js';

const may = (user, dt) => !!access(user, dt).w;
const move = (dt, status, message) => (d, user) => { update(dt, d.id, { status }, user); return { message }; };
export const ACTIONS = {
  'Lead.contacted': { label: 'Mark as contacted', show: (d, u) => may(u, 'Lead') && !['Won', 'Lost'].includes(d.status), run: (d, u) => { contacted(d.id, u, 'marked this lead as contacted'); return { message: 'Marked as contacted' }; } },
  'Lead.promises': { label: 'Find promises in chat', show: (d, u) => may(u, 'Lead') && !!d.conversation, ai: true, run: (d, u) => promises(d.conversation, u) },
  'Commitment.confirm': { label: 'Yes, we promised this', show: (d, u) => may(u, 'Commitment') && d.status === 'Suggested', run: move('Commitment', 'Open', 'Promise is now tracked') },
  'Commitment.dismiss': { label: 'Not a promise', show: (d, u) => may(u, 'Commitment') && d.status === 'Suggested', run: move('Commitment', 'Dismissed', 'Dismissed') },
  'Commitment.kept': { label: 'Promise kept', show: (d, u) => may(u, 'Commitment') && d.status === 'Open', run: move('Commitment', 'Kept', 'Marked as kept') },
  'Site Visit.complete': { label: 'Customer visited', show: (d, u) => may(u, 'Site Visit') && d.status === 'Confirmed', run: move('Site Visit', 'Completed', 'Visit completed') },
  'Site Visit.no_show': { label: 'Did not come', show: (d, u) => may(u, 'Site Visit') && d.status === 'Confirmed', run: move('Site Visit', 'No Show', 'Marked as no show') },
  'Site Visit.confirm': { label: 'Confirm visit', show: (d, u) => may(u, 'Site Visit') && d.status === 'Requested', run: move('Site Visit', 'Confirmed', 'Visit confirmed') },
  'Project.buyer_update': { label: 'Draft buyer update', show: (d, u) => d.category === 'Real Estate' && !!access(u, 'Project Update').c, ai: true, run: async (d, u) => ({ open: ['project-update', (await draftBuyerUpdate(d.id, u)).id] }) },
  'Project Update.send': { label: 'Send to buyers', show: (d, u) => may(u, 'Project Update') && !!d.published && !d.sent_on, run: (d, u) => { const r = sendUpdate(d.id, u); return { message: `Queued for ${r.sent} buyer${r.sent === 1 ? '' : 's'}${r.blocked ? `. ${r.blocked} could not be messaged` : ''}` }; } },
  'Event Enquiry.propose': { label: 'Read message and draft proposal', show: (d, u) => may(u, 'Event Enquiry') && !!access(u, 'Quotation').c && ['New', 'Proposal', 'Negotiation'].includes(d.status), ai: true, run: async (d, u) => { const r = await draftProposal(d.id, u); return { message: `Proposal ${r.quotation} drafted${r.warnings.length ? `. Check this: ${r.warnings.join('; ')}` : ''}` }; } },
  'Stay.reserve': { label: 'Confirm stay', show: (d, u) => may(u, 'Stay') && d.status === 'Requested', run: move('Stay', 'Reserved', 'Stay reserved') },
  'Stay.check_in': { label: 'Check in', show: (d, u) => may(u, 'Stay') && d.status === 'Reserved', run: move('Stay', 'Checked In', 'Guest checked in') },
  'Stay.check_out': { label: 'Check out', show: (d, u) => may(u, 'Stay') && d.status === 'Checked In', run: move('Stay', 'Checked Out', 'Guest checked out. Cleaning was requested') },
  'Stay.property_lead': { label: 'Interested in property', show: (d, u) => may(u, 'Stay') && !d.property_interest, run: (d, u) => { update('Stay', d.id, { property_interest: 1 }, u); return { message: `Property lead ${propertyLead(d, u)} is ready for the sales team` }; } },
  'Guest Request.start': { label: 'Start', show: (d, u) => may(u, 'Guest Request') && d.status === 'Open', run: (d, u) => { update('Guest Request', d.id, { status: 'In Progress', assigned_to: d.assigned_to || u.id }, u); return { message: 'Started' }; } },
  'Guest Request.done': { label: 'Mark done', show: (d, u) => may(u, 'Guest Request') && ['Open', 'In Progress'].includes(d.status), run: move('Guest Request', 'Done', 'Done') },
  'Unit.release': { label: 'Release hold', show: (d, u) => d.status === 'Held' && !!access(u, 'Booking').c, run: (d, u) => releaseUnit(d.id, u) },
  'Milestone.confirm': { label: 'Confirm this stage', show: (d, u) => may(u, 'Milestone') && d.status === 'Pending' && !!d.reported_on, run: (d, u) => { update('Milestone', d.id, { status: 'Achieved' }, u); const x = find('Stage Demand', "milestone=? AND status='Draft'", d.id)[0]; return { message: x ? `Stage confirmed. Payment requests for ${x.buyers.length} buyer${x.buyers.length > 1 ? 's' : ''} are ready for the sales manager` : 'Stage confirmed' }; } },
  'Task.start': { label: 'Start', show: (d, u) => may(u, 'Task') && d.status === 'Open', run: move('Task', 'Working', 'Task started') },
  'Task.done': { label: 'Mark as done', show: (d, u) => may(u, 'Task') && ['Working', 'Review'].includes(d.status), run: move('Task', 'Completed', 'Task completed') },
  'Snag.good': { label: 'Repair is good', show: (d, u) => may(u, 'Snag') && d.status === 'Fixed', run: move('Snag', 'Closed', 'Defect closed') },
  'Snag.again': { label: 'Not fixed yet', show: (d, u) => may(u, 'Snag') && d.status === 'Fixed', run: move('Snag', 'Assigned', 'Sent back to the contractor') },
  'Work Order.bill': { label: 'Start a bill', show: (d, u) => d.status === 'Active' && !!access(u, 'RA Bill').c, run: (d, u) => ({ open: ['ra-bill', insert('RA Bill', { work_order: d.id }, u).id] }) },
  'Material Request.order': {
    label: 'Order from suggested vendor', show: (d, u) => d.status === 'Approved' && !!d.suggested_supplier && !!access(u, 'Purchase Order').c && !find('Purchase Order', "material_request=? AND status<>'Cancelled'", d.id).length && !find('Supplier Quotation', "material_request=? AND status='Received'", d.id).length,
    run: (d, u) => { const rate = (item) => find('Purchase Order', "supplier=? AND status<>'Cancelled' ORDER BY created DESC", d.suggested_supplier).flatMap((o) => o.items).find((i) => i.item === item)?.rate ?? find('Supplier Quotation', 'supplier=? ORDER BY created DESC', d.suggested_supplier).flatMap((o) => o.items).find((i) => i.item === item)?.rate ?? raw('Item', item).standard_rate ?? 0; return { open: ['purchase-order', insert('Purchase Order', { supplier: d.suggested_supplier, project: d.project, material_request: d.id, expected_delivery: d.required_by < today() ? addDays(today(), 3) : d.required_by, items: d.items.map((i) => ({ item: i.item, qty: i.qty, unit: i.unit, rate: rate(i.item) })) }, u).id] }; },
  },
  'Investor Payout.paid': { label: 'Mark as paid', show: (d, u) => may(u, 'Investor Payout') && d.status === 'Due', run: move('Investor Payout', 'Paid', 'Payout marked as paid') },
};
export const promises = async (conversation, user) => { const n = await findPromises(conversation, user); return { message: n ? `${n} possible promise${n > 1 ? 's' : ''} found. Check them under Commitment` : 'No new promises were found in this chat' }; };
export const buttonsFor = (dt, doc, user) => Object.entries(ACTIONS).filter(([k, a]) => k.startsWith(`${dt}.`) && a.show(doc, user)).map(([k, a]) => ({ key: k.slice(dt.length + 1), label: a.label }));
export async function runAction(dt, id, key, user) { const a = ACTIONS[`${dt}.${key}`]; if (!a) return null; const doc = getDoc(dt, id, user); if (!a.show(doc, user)) throw new AppError(403, "You can't do this right now"); return a.run(doc, user); }

// ── A site report from a spoken or typed note
const Report = z.object({ work_done: z.string().describe('What was done, in clear English sentences'), manpower: z.number().int().nullable(), issues: z.string().nullable(), delay_reason: z.string().nullable(), materials: z.array(z.object({ item: z.string().describe('Exact item name from the list'), qty: z.number() })), materials_by: z.string().nullable().describe('YYYY-MM-DD'), project: z.string().nullable().describe('Exact project name from the list') });
/** Turns a note in any language into the fields of a site report. Nothing is saved: the engineer checks the form first. */
export async function reportFromNote(note, user) {
  if (!access(user, 'Site Report').c) throw new AppError(403, "You can't add site reports"); const text = String(note || '').trim(); if (text.length < 5 || text.length > 8000) throw new AppError(400, 'Say or type a little more about the work');
  const items = find('Item'); const projects = find('Project', "status NOT IN ('Completed','On Hold')"); let r;
  if (aiReady()) r = await ask({ feature: 'site note', user, system: BASE, schema: Report, messages: [{ role: 'user', content: `<note>\n${text}\n</note>\n<projects>${JSON.stringify(projects.map((p) => p.project_name))}</projects>\n<items>${JSON.stringify(items.map((i) => ({ name: i.item_name, unit: i.unit })))}</items>\n\nToday is ${today()}. The note is a site engineer's spoken report and may be in Malayalam, Hindi, Tamil or English, with speech-to-text mistakes. Fill the report in English. Add nothing that was not said. List a material only when it matches an item and a quantity was given.` }] });
  else {
    const parts = text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean); const trouble = parts.filter((x) => /\b(not|no|delay\w*|broken|break\s?down|unavailable|problem|issue|late|stopped|shortage|rain\w*)\b/i.test(x)); const men = text.match(/\b(\d{1,4})\s*(?:workers|men|labou?r\w*|people|masons)\b/i);
    r = { work_done: parts.filter((x) => !trouble.includes(x) && !/^\s*(we|i)?\s*(need|require|send)\b/i.test(x)).join(' ') || text, manpower: men ? +men[1] : null, issues: trouble.join(' ') || null, delay_reason: null, materials: [], materials_by: deadlineIn(parts.find((x) => /\b(need|require|send)\b/i.test(x))), project: projects.find((p) => text.toLowerCase().includes(p.project_name.toLowerCase().split(' ').slice(0, 2).join(' ')))?.project_name || null };
    for (const i of items) { const word = i.item_name.toLowerCase().split(' ')[0]; const q = text.toLowerCase().match(new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*(?:bags?|kg|tonnes?|loads?|nos|units?|metres?|sq\\.?\\s?ft)?\\s*(?:of\\s+)?${word.replace(/[^a-z0-9]/g, '.')}\\b`)); if (q) r.materials.push({ item: i.item_name, qty: +q[1] }); }
  }
  const materials = r.materials.map((m) => { const i = items.find((x) => x.item_name.toLowerCase() === m.item.toLowerCase()); return i && m.qty > 0 ? { item: i.id, qty: m.qty, unit: i.unit } : null; }).filter(Boolean); const project = projects.find((p) => p.project_name === r.project);
  return { fields: { work_done: r.work_done, manpower: r.manpower > 0 ? r.manpower : null, issues: r.issues, delay_reason: r.delay_reason?.slice(0, 400) || null, materials, materials_by: materials.length && /^\d{4}-\d\d-\d\d$/.test(r.materials_by || '') ? r.materials_by : null, ...(project && { project: project.id }) }, titles: Object.fromEntries([...materials.map((m) => [`Item:${m.item}`, titleOf('Item', m.item)]), ...(project ? [[`Project:${project.id}`, project.project_name]] : [])]), mode: aiReady() ? 'ai' : 'rules' };
}
