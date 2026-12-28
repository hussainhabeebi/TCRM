import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// Isolated database plus local stand-ins for Claude, ERPNext and Meta.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tlm-')); delete process.env.NODE_ENV;
export const seen = { ai: [], erp: [], wa: [] }; export const reply = { ai: null, erpFail: false };
const body = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)).on('end', () => r(s ? JSON.parse(s) : {})); });
export const fake = http.createServer(async (req, res) => {
  const b = await body(req); const send = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url.startsWith('/v1/messages')) { seen.ai.push({ body: b, headers: req.headers }); const r = reply.ai; return send({ id: 'msg_1', type: 'message', role: 'assistant', model: b.model, content: r?.stop === 'refusal' ? [] : [{ type: 'text', text: JSON.stringify(r) }], stop_reason: r?.stop || 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }); }
  if (req.url.startsWith('/api/resource/')) {
    seen.erp.push({ method: req.method, url: decodeURIComponent(req.url), body: b, auth: req.headers.authorization });
    if (reply.erpFail) return send({ exception: 'MandatoryError' }, 417);
    if (req.method === 'GET') return send({ data: req.url.includes('/Supplier') ? [{ name: 'SUPP-9', modified: '2026-01-02 10:00:00', supplier_name: 'From ERPNext', tax_id: 'GST1' }] : [] });
    return send({ data: { name: `ERP-${seen.erp.length}` } });
  }
  if (req.url.endsWith('/messages')) { seen.wa.push(b); return send({ messages: [{ id: 'x' }] }); }
  send({}, 404);
});
await new Promise((r) => fake.listen(0, r)); export const fakeUrl = `http://127.0.0.1:${fake.address().port}`;
fake.unref();
