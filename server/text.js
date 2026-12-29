// Reads dates and quantities out of plain messages, for use when AI is not connected
// and to look up live records before the AI answers.
import { today, addDays } from './db.js';
import { EVENT_TYPES } from './meta.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const month = (s) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));
const iso = (y, m, d) => { const x = new Date(Date.UTC(y, m, d)); return x.getUTCMonth() === m && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null; };
const upcoming = (m, d, y) => { const t = today(); if (y) return iso(y, m, d); const a = iso(+t.slice(0, 4), m, d); return a && a >= t ? a : iso(+t.slice(0, 4) + 1, m, d); };

/** Dates mentioned in a message, in the order they appear. Day comes before month, as written in India. */
export function datesIn(text) {
  const s = String(text || '').toLowerCase(); const out = []; const put = (i, d) => d && out.push([i, d]);
  for (const m of s.matchAll(/\b(\d{4})-(\d\d)-(\d\d)\b/g)) put(m.index, iso(+m[1], m[2] - 1, +m[3]));
  for (const m of s.matchAll(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?\b/g)) if (m[3] || m[0].includes('/')) put(m.index, upcoming(m[2] - 1, +m[1], m[3] && (m[3].length === 2 ? 2000 + +m[3] : +m[3])));
  for (const m of s.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|to|and|until|till)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M}\\b(?:,?\\s+(\\d{4}))?`, 'g'))) { const y = m[4] && +m[4]; put(m.index, upcoming(month(m[3]), +m[1], y)); put(m.index + 0.5, upcoming(month(m[3]), +m[2], y)); }
  const seen = new Set(out.map(([, d]) => d));
  for (const m of s.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M}\\b(?:,?\\s+(\\d{4}))?`, 'g'))) { const d = upcoming(month(m[2]), +m[1], m[3] && +m[3]); if (!seen.has(d)) put(m.index, d); }
  for (const m of s.matchAll(new RegExp(`\\b${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d)(?:,?\\s+(\\d{4}))?`, 'g'))) { const d = upcoming(month(m[1]), +m[2], m[3] && +m[3]); if (!seen.has(d)) put(m.index, d); }
  const rel = s.match(/\btomorrow\b/); if (rel) put(rel.index, addDays(today(), 1)); const now = s.match(/\b(today|tonight)\b/); if (now) put(now.index, today());
  return [...new Set(out.sort((a, b) => a[0] - b[0]).map(([, d]) => d))];
}
/** A deadline such as "by June", "by 15 March 2027" or "within 6 months". A month alone means its last day. */
export function deadlineIn(text) {
  const s = String(text || '').toLowerCase(); const span = s.match(/\b(?:in|within)\s+(\d{1,3})\s*(day|week|month)s?\b/);
  if (span) { const n = +span[1]; if (span[2] !== 'month') return addDays(today(), n * (span[2] === 'week' ? 7 : 1)); const [y, m, d] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, 28))).toISOString().slice(0, 10); }
  const exact = datesIn(s)[0]; if (exact) return exact;
  const m = s.match(new RegExp(`\\b(?:by|before|in|during)\\s+(?:the\\s+)?(?:end\\s+of\\s+)?${M}\\b(?:,?\\s+(\\d{4}))?`)); if (!m) return null;
  const t = today(); const k = month(m[1]); const y = m[2] ? +m[2] : k + 1 >= +t.slice(5, 7) ? +t.slice(0, 4) : +t.slice(0, 4) + 1;
  return new Date(Date.UTC(y, k + 1, 0)).toISOString().slice(0, 10);
}
export function moneyIn(text) { const b = String(text || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|l\b|crores?|cr\b)/); return b ? Math.round(+b[1] * (/^c/.test(b[2]) ? 1e7 : 1e5)) : null; }
export function unitTypeIn(text) {
  const s = String(text || '').toLowerCase(); const w = { one: 1, two: 2, three: 3 }; const m = s.match(/\b(1|2|3|one|two|three)\s*-?\s*(?:bhk|bed(?:room)?s?)\b/);
  if (m) return `${w[m[1]] || m[1]} BHK`; return /\bvillas?\b/.test(s) ? 'Villa' : /\bplots?\b/.test(s) ? 'Plot' : /\b(shop|office|commercial)\b/.test(s) ? 'Commercial' : null;
}
export function eventIn(text) {
  const s = String(text || '').toLowerCase(); const num = (re) => { const m = s.match(re); return m ? +m[1].replace(/,/g, '') : null; };
  const type = EVENT_TYPES.find((t) => t !== 'Other' && s.includes(t.toLowerCase())) || (/\bmarriage|nikah\b/.test(s) ? 'Wedding' : /\b(seminar|meeting)\b/.test(s) ? 'Conference' : null);
  return { event_type: type, event_date: datesIn(s)[0] || null, last_date: datesIn(s)[1] || null, guests: num(/\b(\d[\d,]*)\s*(?:guests?|people|persons?|pax|adults?|members)\b/), rooms: num(/\b(\d+)\s*rooms?\b/), days: num(/\b(\d+)[\s-]*days?\b/) };
}
