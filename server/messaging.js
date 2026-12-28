// Outgoing messages. Everything is written to Message Log first; WhatsApp is
// delivered through the WhatsApp Cloud API when it is configured.
import { insert, update, find, normalizePhone, SYSTEM } from './engine.js';

export const whatsappReady = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);
const GRAPH = process.env.META_GRAPH_URL || 'https://graph.facebook.com/v23.0';

export function queueWhatsApp(phone, subject, body) {
  if (!phone) return null;
  return insert('Message Log', { channel: 'WhatsApp', recipient: normalizePhone(phone), subject, body, status: whatsappReady() ? 'Queued' : 'Not Configured' }, SYSTEM);
}

let busy = false;
export async function deliver() {
  if (busy || !whatsappReady()) return;
  busy = true;
  try {
    for (const m of find('Message Log', "status='Queued' ORDER BY id LIMIT 20")) {
      let patch;
      try {
        const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_ID}/messages`, {
          method: 'POST', signal: AbortSignal.timeout(15000),
          headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', to: m.recipient.replace('+', ''), type: 'text', text: { body: m.body } }),
        });
        patch = res.ok ? { status: 'Sent' } : { status: 'Failed', error: (await res.text()).slice(0, 1000) };
      } catch (e) { patch = { status: 'Failed', error: e.message }; }
      update('Message Log', m.id, patch, SYSTEM);
    }
  } finally { busy = false; }
}

export async function fetchMetaLead(leadgenId) {
  const res = await fetch(`${GRAPH}/${encodeURIComponent(leadgenId)}?fields=field_data,form_id,campaign_name`, { headers: { Authorization: `Bearer ${process.env.META_PAGE_TOKEN}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Meta returned ${res.status}`);
  return res.json();
}
