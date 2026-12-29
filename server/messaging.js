// Outgoing messages. Everything is written to Message Log first; WhatsApp is
// delivered through the WhatsApp Cloud API when it is configured.
import { all, get, run, now, settings } from './db.js';
import { AppError, SYSTEM, find, hooks, insert, normalizePhone, update } from './engine.js';

export const whatsappReady = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);
const GRAPH = process.env.META_GRAPH_URL || 'https://graph.facebook.com/v23.0';
const DAY = 864e5;

export function addMessage(conv, sender, text, author = null, externalId = null) { run('INSERT INTO _messages(conversation,sender,author,text,at,external_id) VALUES(?,?,?,?,?,?)', conv, sender, author, text, now(), externalId); }

/** WhatsApp only delivers free text within 24 hours of the customer's last message. */
export function windowOpen(phone, at = Date.now()) {
  return !!get("SELECT 1 ok FROM _messages m JOIN t_conversation c ON c.id=m.conversation WHERE c.channel='WhatsApp' AND c.phone=? AND m.sender='customer' AND m.at>? LIMIT 1", normalizePhone(phone), new Date(at - DAY + 6e4).toISOString());
}
export function templateFor(purpose, language) {
  const list = find('Message Template', 'approved=1 AND purpose=? ORDER BY id', purpose || 'Team Message');
  return list.find((t) => t.language === (language || 'English')) || list.find((t) => t.language === 'English');
}
const NO_TEMPLATE = (purpose) => `The customer has not written in the last 24 hours, so WhatsApp needs an approved template. Add one for "${purpose || 'Team Message'}" in Message Template.`;
/** Why a message cannot be delivered right now, or null when it can. */
export function blockedReason(phone, purpose, language) {
  if (!whatsappReady()) return 'WhatsApp is not connected yet.';
  return windowOpen(phone) || templateFor(purpose, language) ? null : NO_TEMPLATE(purpose);
}

export function queueWhatsApp(phone, subject, body, { purpose = 'Team Message', params = {}, language } = {}) {
  if (!phone) return null;
  return insert('Message Log', { channel: 'WhatsApp', recipient: normalizePhone(phone), subject, body, purpose, language, params: { company: settings().company, message: body, ...params }, status: whatsappReady() ? 'Queued' : 'Not Configured' }, SYSTEM);
}
/** Automatic message to a customer, also shown in their WhatsApp conversation. Off when automatic messages are switched off. */
export function tell(phone, purpose, body, params = {}, language) {
  if (!phone || !settings().auto_messages) return null;
  const conv = get("SELECT id FROM t_conversation WHERE channel='WhatsApp' AND phone=? ORDER BY created DESC LIMIT 1", normalizePhone(phone));
  if (conv && whatsappReady()) addMessage(conv.id, 'ai', body);
  return queueWhatsApp(phone, purpose, body, { purpose, params, language });
}
/** A message a person has approved. Refuses when it could not reach the customer, so nobody believes it was sent. */
export function sendApproved(phone, purpose, text, user, params = {}, language) {
  const why = blockedReason(phone, purpose, language); if (why) throw new AppError(409, `${why} You can still open it in WhatsApp and send it yourself.`);
  const conv = get("SELECT id FROM t_conversation WHERE channel='WhatsApp' AND phone=? ORDER BY created DESC LIMIT 1", normalizePhone(phone)); if (conv) addMessage(conv.id, 'staff', text, user.id);
  return queueWhatsApp(phone, purpose, text, { purpose, params: { ...params, message: text }, language });
}

const oneLine = (v) => String(v ?? '-').replace(/\s+/g, ' ').trim().slice(0, 900) || '-'; // template values can't hold line breaks
function payload(m) {
  const to = m.recipient.replace('+', '');
  if (windowOpen(m.recipient)) return { messaging_product: 'whatsapp', to, type: 'text', text: { body: m.body } };
  const t = templateFor(m.purpose, m.language); if (!t) return null;
  const names = String(t.variables || '').split(',').map((x) => x.trim()).filter(Boolean);
  return { messaging_product: 'whatsapp', to, type: 'template', template: { name: t.template_name, language: { code: t.language_code }, ...(names.length && { components: [{ type: 'body', parameters: names.map((n) => ({ type: 'text', text: oneLine(m.params[n]) })) }] }) } };
}

let busy = false;
export async function deliver() {
  if (busy || !whatsappReady()) return;
  busy = true;
  try {
    for (const m of find('Message Log', "status='Queued' ORDER BY id LIMIT 20")) {
      let patch;
      try {
        const body = payload(m);
        if (!body) patch = { status: 'Needs Template', error: NO_TEMPLATE(m.purpose) };
        else {
          const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_ID}/messages`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const text = await res.text(); let id; try { id = JSON.parse(text).messages?.[0]?.id; } catch { /* not JSON */ }
          patch = res.ok ? { status: 'Sent', external_id: id, error: null } : { status: 'Failed', error: text.slice(0, 1000) };
        }
      } catch (e) { patch = { status: 'Failed', error: e.message }; }
      update('Message Log', m.id, patch, SYSTEM);
    }
  } finally { busy = false; }
}
/** WhatsApp reports later when an accepted message could not be delivered. */
export function deliveryFailed(externalId, reason) { const m = externalId && get('SELECT id FROM t_message_log WHERE external_id=?', externalId); if (m) update('Message Log', m.id, { status: 'Failed', error: String(reason || 'WhatsApp could not deliver this message').slice(0, 1000) }, SYSTEM); }

// Messages that were waiting for a template go out once it is approved, unless they are too old to make sense.
hooks['Message Template'] = {
  after(doc) {
    if (!doc.approved) return;
    for (const m of all("SELECT id FROM t_message_log WHERE status='Needs Template' AND purpose=? AND created>?", doc.purpose, new Date(Date.now() - DAY).toISOString())) update('Message Log', m.id, { status: 'Queued', error: null }, SYSTEM);
  },
};

const graph = async (url) => { const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, signal: AbortSignal.timeout(20000) }); if (!res.ok) throw new Error(`WhatsApp returned ${res.status} for a media file`); return res; };
export async function fetchMedia(id) { const { url, mime_type } = await (await graph(`${GRAPH}/${encodeURIComponent(id)}`)).json(); return { data: Buffer.from(await (await graph(url)).arrayBuffer()), mime: String(mime_type || '').split(';')[0] }; }

export async function fetchMetaLead(leadgenId) {
  const res = await fetch(`${GRAPH}/${encodeURIComponent(leadgenId)}?fields=field_data,form_id,campaign_name`, { headers: { Authorization: `Bearer ${process.env.META_PAGE_TOKEN}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Meta returned ${res.status}`);
  return res.json();
}
