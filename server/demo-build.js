// Fictional building data for the demo: a second tower, contractors, stock, photos, defects and changes.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { addDays, get, now, run, saveSetting, today } from './db.js';
import { SYSTEM, find, insert, raw, transition, update } from './engine.js';
import { saveFile } from './store.js';
import { linkFor } from './vendors.js';

/** A small drawn picture of a building site, so the demo has photos without using anyone's real ones. */
function picture(floors, { scaffold, wet, tone = [226, 150, 92], owner = 'system' } = {}) {
  const W = 480; const H = 320; const px = Buffer.alloc(W * H * 3); const box = (x, y, w, h, [r, g, b]) => { for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) for (let i = Math.max(0, x); i < Math.min(W, x + w); i++) { const k = (j * W + i) * 3; px[k] = r; px[k + 1] = g; px[k + 2] = b; } };
  for (let y = 0; y < H; y++) box(0, y, W, 1, [Math.round(150 + y * 0.3), Math.round(196 + y * 0.12), 232]); box(0, 262, W, 58, [178, 150, 116]);
  if (wet) { box(0, 0, W, H, [232, 226, 216]); box(0, 0, W, 60, [214, 207, 196]); for (let i = 0; i < 46; i++) box(170 + ((i * 37) % 120), 40 + i * 4, 34 + ((i * 13) % 40), 7, [176, 160, 132]); }
  else { for (let f = 0; f < floors; f++) { const y = 262 - (f + 1) * 38; box(120, y, 240, 38, f === floors - 1 ? [170, 170, 168] : tone); box(112, y, 256, 6, [128, 128, 126]); for (let k = 0; k < 5; k++) box(136 + k * 44, y + 13, 24, 18, f === floors - 1 ? [120, 122, 124] : [92, 120, 142]); } if (scaffold) for (let k = 0; k < 7; k++) { box(100 + k * 46, 262 - floors * 38 - 14, 3, floors * 38 + 14, [196, 140, 40]); if (k < floors) box(100, 262 - k * 38 - 20, 280, 3, [196, 140, 40]); } box(400, 60, 6, 202, [222, 168, 30]); box(250, 60, 200, 6, [222, 168, 30]); }
  const rows = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) px.copy(rows, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const n = Buffer.alloc(4); n.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]); }; const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  const data = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]); const id = crypto.randomUUID(); saveFile(id, data); run('INSERT INTO _files VALUES(?,?,?,?,?,?)', id, 'site-photo.png', 'image/png', data.length, owner, now()); return id;
}
function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }

export function buildDemo({ P, U, I, S, cust, as }) {
  const T = today(); const d = (n) => addDays(T, n); const add = (dt, o) => insert(dt, o, SYSTEM).id; const go = (dt, id, steps) => steps.forEach(([a, k]) => transition(dt, id, a, as(k)));
  saveSetting('bank_balance', 9500000); update('Project', P.palm, { monthly_costs: 850000, site_lat: '11.2588', site_lng: '75.7804' }, SYSTEM); update('Project', P.hill, { monthly_costs: 420000 }, SYSTEM); update('Project', P.lagoon, { monthly_costs: 1100000 }, SYSTEM);
  update('Item', I.cement, { reorder_level: 100 }, SYSTEM); update('Item', I.steel, { reorder_level: 2 }, SYSTEM);

  // Two towers: A with the first homes, B further ahead
  for (const u of find('Unit', 'project=?', P.palm)) update('Unit', u.id, { tower: 'Tower A', work_stage: 'Foundation' }, SYSTEM, { quiet: true });
  const B = []; for (let f = 1; f <= 6; f++) for (let k = 1; k <= 4; k++) B.push(add('Unit', { unit_no: `B-${f}0${k}`, project: P.palm, tower: 'Tower B', floor: f, unit_type: k % 2 ? '3 BHK' : '2 BHK', area: k % 2 ? 1640 : 1180, price: (k % 2 ? 9200000 : 7100000) + f * 60000, facing: k < 3 ? 'East' : 'West', view: k === 1 ? 'Sea view' : 'Garden view', features: 'Balcony, Covered parking', work_stage: 'Structure' }));
  const buyers = [['Shalini Nair', 0], ['Abdul Majeed', 5], ['Rosy Philip', 9], ['Karthik Subramaniam', 14], ['Devika Raj', 18]].map(([n, i], k) => { const c = add('Customer', { customer_name: n, category: 'Customer', phone: `+910000060${100 + k}`, language: k === 1 ? 'Malayalam' : 'English' }); const u = raw('Unit', B[i]); return { c, u, b: add('Booking', { customer: c, unit: u.id, salesperson: k % 2 ? U.meera : U.arjun, value: u.price, booking_date: d(-120 + k * 14), status: k === 4 ? 'Reserved' : 'Confirmed' }) }; });
  buyers.forEach(({ b, u }, i) => add('Payment', { description: 'Booking advance', booking: b, due_date: d(-110 + i * 14), amount: u.price * 0.1, paid_amount: u.price * 0.1, paid_on: d(-108 + i * 14), reference: `DEMO-B${i}` }));
  update('Unit', B[6], { status: 'Held', held_for: get("SELECT id FROM t_lead WHERE status IN ('Qualified','Negotiation') LIMIT 1")?.id, held_until: d(2) }, SYSTEM, { quiet: true });

  // Stages that buyers pay for
  const ms = (title) => get('SELECT id FROM t_milestone WHERE project=? AND title=?', P.palm, title).id; update('Milestone', ms('Structure complete'), { tower: 'Tower A', stage: 'Structure', demand_percent: 20 }, SYSTEM, { quiet: true }); update('Milestone', ms('Handover'), { demand_percent: 10 }, SYSTEM, { quiet: true });
  const slab = add('Milestone', { title: 'Sixth floor slab', project: P.palm, tower: 'Tower B', stage: 'Structure', demand_percent: 15, due_date: d(2) }); const brick = add('Milestone', { title: 'Brickwork complete', project: P.palm, tower: 'Tower B', stage: 'Brickwork', demand_percent: 10, due_date: d(48) });
  const t1 = add('Task', { title: 'Cast the sixth floor slab', project: P.palm, milestone: slab, assigned_to: U.site, priority: 'High', start_date: d(-12), due_date: d(1), status: 'Completed' }); const t2 = add('Task', { title: 'Block work, floors 1 to 3', project: P.palm, milestone: brick, assigned_to: U.site, priority: 'High', start_date: d(3), due_date: d(24), depends_on: t1 }); add('Task', { title: 'Block work, floors 4 to 6', project: P.palm, milestone: brick, assigned_to: U.projects, start_date: d(25), due_date: d(46), depends_on: t2 });

  // Contractors, work orders and bills
  const contractor = (supplier_name, k) => add('Supplier', { supplier_name, category: 'Contractor', contact_person: 'Site supervisor', phone: `+910000070${100 + k}`, payment_terms: '7 days' }); const civil = contractor('Kadavil Builders', 1); const wire = contractor('Brightline Electricals', 2); const water = contractor('DrySeal Waterproofing', 3);
  const boq = (title, kind, section, quantity, unit, rate, item) => add('BOQ Item', { title, project: P.palm, kind, section, quantity, unit, rate, item }); boq('Cement OPC 53', 'Material', 'Concrete', 9000, 'Bag', 385, I.cement); boq('TMT steel 12 mm', 'Material', 'Steel', 140, 'Tonne', 59500, I.steel); boq('M-sand', 'Material', 'Concrete', 260, 'Load', 5250, I.sand); const block = boq('Block work, 200 mm', 'Work', 'Masonry', 4200, 'Sq.m', 620); const form = boq('Slab shuttering and casting', 'Work', 'Concrete', 7800, 'Sq.m', 540); const wiring = boq('Concealed wiring', 'Work', 'Electrical', 34, 'Nos', 92000);
  const wo = (o, steps) => { const id = add('Work Order', { project: P.palm, owner: U.projects, ...o }); go('Work Order', id, steps); return id; }; const on = [['Submit for approval', 'projects'], ['Approve', 'management']];
  const w1 = wo({ title: 'Tower B structure', supplier: civil, tower: 'Tower B', trade: 'Civil', start_date: d(-140), end_date: d(20), lines: [{ work: 'Slab shuttering and casting', boq_item: form, qty: 3600, unit: 'Sq.m', rate: 545 }] }, on); wo({ title: 'Block work, both towers', supplier: civil, trade: 'Civil', start_date: d(3), end_date: d(95), lines: [{ work: 'Block work, 200 mm', boq_item: block, qty: 4200, unit: 'Sq.m', rate: 698 }] }, on);
  wo({ title: 'Bathroom and terrace waterproofing', supplier: water, trade: 'Waterproofing', start_date: d(-60), end_date: d(120), lines: [{ work: 'Bathroom waterproofing', qty: 68, unit: 'Nos', rate: 9500 }] }, on); wo({ title: 'Wiring, Tower B', supplier: wire, tower: 'Tower B', trade: 'Electrical', start_date: d(30), end_date: d(130), lines: [{ work: 'Concealed wiring', boq_item: wiring, qty: 24, unit: 'Nos', rate: 91000 }] }, on.slice(0, 1));
  const bill = (qty, claimed) => add('RA Bill', { work_order: w1, lines: [{ work: 'Slab shuttering and casting', claimed, qty, unit: 'Sq.m', rate: 545 }], photo: picture(5, { scaffold: true }) }); const b1 = bill(2400, 2450); go('RA Bill', b1, [['Submit measurement', 'site'], ['Approve', 'projects']]); bill(600, 600);
  const vp = get('SELECT id FROM t_vendor_payment WHERE ra_bill=?', b1).id; go('Vendor Payment', vp, [['Approve payment', 'management']]);

  // Stock at the site
  const stock = (item, type, quantity, n) => add('Stock Entry', { item, project: P.palm, type, quantity, date: d(n), owner: U.site }); stock(I.cement, 'Received', 900, -16); for (let n = -14; n < 0; n++) if (n % 7) stock(I.cement, 'Used', 60 + ((n * n) % 9), n); stock(I.steel, 'Received', 18, -30); stock(I.steel, 'Used', 13, -6); stock(I.sand, 'Received', 20, -12); stock(I.sand, 'Used', 9, -3);

  // What the site sent in
  const post = (o, days = 0) => { const id = add('Site Log', { project: P.palm, date: d(-days), owner: U.site, ...o }); run('UPDATE t_site_log SET created=? WHERE id=?', new Date(Date.now() - days * 864e5 - 36e5).toISOString(), id); return id; }; const home = get("SELECT id FROM t_unit WHERE unit_no='A-301'").id;
  post({ kind: 'Photo', text: 'Tower A seen from the garden side', tower: 'Tower A', photo: picture(3, { scaffold: true }), share: 1 }, 9); post({ kind: 'Photo', text: 'Fifth floor of Tower B is cast', tower: 'Tower B', photo: picture(5, { scaffold: true }), share: 1 }, 6); post({ kind: 'Photo', text: 'Your living room walls are marked out', unit: home, photo: picture(2, { tone: [208, 190, 168] }), share: 1 }, 2); post({ kind: 'Workers', text: '52 workers on site', quantity: 52 }); post({ kind: 'Problem', text: 'The hoist at Tower B is making noise and must be checked', tower: 'Tower B' }, 1);
  post({ kind: 'Stage Complete', text: 'Sixth floor slab cast and curing started', tower: 'Tower B', milestone: slab, photo: picture(6, { scaffold: true }), share: 1 });

  // Defects and changes
  add('Snag', { title: 'Damp patch on the bathroom ceiling', unit: home, trade: 'Waterproofing', severity: 'High', customer: cust[0], source: 'Customer app', details: 'A wet patch appeared after the rain last week.', photo: picture(0, { wet: true }), due_date: d(1) }); add('Snag', { title: 'Honeycombing in a column, second floor', project: P.palm, tower: 'Tower B', trade: 'Civil', severity: 'High', source: 'Site', due_date: d(-2) });
  const fixed = add('Snag', { title: 'Shuttering marks on the lobby ceiling', project: P.palm, tower: 'Tower B', trade: 'Civil', severity: 'Low', source: 'Site', due_date: d(4) }); update('Snag', fixed, { status: 'Fixed', fixed_photo: picture(4), fix_note: 'Ground smooth and filled.' }, SYSTEM);
  const mine = get('SELECT id FROM t_booking WHERE customer=? LIMIT 1', cust[0]).id; const ch = add('Change Request', { title: 'Larger tiles in the living room', booking: mine, category: 'Flooring and Tiles', details: 'Please use 800 x 1600 mm tiles in the living and dining rooms.', items: [{ item: I.tile, qty: 420, unit: 'Sq.ft' }], owner: 'customer@demo.example' });
  update('Change Request', ch, { price: 48000, extra_days: 0, answer: 'Includes the tiles, laying and skirting for both rooms.' }, SYSTEM); go('Change Request', ch, [['Submit price', 'projects'], ['Approve price', 'sales.manager']]); add('Change Request', { title: 'Four more power points in the kitchen', booking: buyers[0].b, category: 'Electrical', details: 'Two near the counter, one for the chimney and one for a water purifier.', owner: U.arjun });

  // Prices asked from vendors, and a private page for each
  const mr = find('Material Request', "title='Cement and sand for slab'")[0]; if (mr) { add('Quote Invite', { supplier: S.a, material_request: mr.id, reply_by: d(-1), status: 'Quoted', quotation: get('SELECT id FROM t_supplier_quotation WHERE supplier=? AND material_request=?', S.a, mr.id)?.id }); const late = add('Supplier', { supplier_name: 'Periyar Cement Agency', category: 'Cement', contact_person: 'Sales desk', phone: '+910000030199' }); add('Quote Invite', { supplier: late, material_request: mr.id, reply_by: d(-1) }); }
  for (const s of [civil, S.b, water]) linkFor(s);
}
