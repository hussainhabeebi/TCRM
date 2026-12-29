// Web addresses for the building side: project home, map, plan, cash, site mode and the buyer's requests.
import express from 'express';
import { get, tx } from './db.js';
import { AppError, access, find, getDoc, getList, raw, titleOf, transition } from './engine.js';
import { limit } from './auth.js';
import { addTower, cashForecast, holdUnit, releaseUnit, suggestVendor } from './construction.js';
import { inviteVendors, keepUpload, linkFor, rememberSite, siteUrl } from './vendors.js';
import { addLog, buyerActs, buyerHomes, myDay, projectHome, projectMap, roleHome, setSpot, siteData, sitePunch, unitCard } from './build.js';
import { nudge, projectPlan, whatIf } from './pm.js';

const wrap = (fn) => async (req, res) => { const out = await fn(req, res); if (!res.headersSent) res.json(out ?? { ok: true }); };
const id = (req) => String(req.params.id);

export const build = express.Router();
build.use((req, res, next) => { rememberSite(`${req.protocol}://${req.headers.host}`); next(); });
build.get('/project-home/:id', wrap((req) => projectHome(id(req), req.user)));
build.get('/project-map/:id', wrap((req) => projectMap(id(req), req.user)));
build.get('/unit-card/:id', wrap((req) => unitCard(id(req), req.user)));
build.post('/units/tower', wrap((req) => tx(() => addTower(req.body, req.user))));
build.post('/units/:id/hold', wrap((req) => tx(() => holdUnit(getDoc('Unit', id(req), req.user).id, req.user, req.body))));
build.post('/units/:id/release', wrap((req) => tx(() => releaseUnit(getDoc('Unit', id(req), req.user).id, req.user))));
const ai = (req) => limit(`ai:${req.user.id}`, 60, 600);
build.get('/plan/:id', wrap((req) => { ai(req); return projectPlan(id(req), req.user, req.query.fresh === '1'); }));
build.post('/plan/:id/send', wrap((req) => { limit(`send:${req.user.id}`, 60, 600); getDoc('Project', id(req), req.user); return tx(() => nudge(id(req), String(req.body.key || ''), req.body.text, req.user)); }));
build.post('/what-if', wrap((req) => { ai(req); return whatIf(req.body.question, req.user); }));
build.get('/cash', wrap((req) => { const u = req.user; if (access(u, 'Payment').r !== 'all' || !access(u, 'Vendor Payment').r) throw new AppError(403, 'The cash forecast is for management'); const p = req.query.project ? getDoc('Project', String(req.query.project), u).id : null; return { ...cashForecast(p), project: p, projects: getList('Project', u, { sort: 'project_name asc', limit: 200 }).rows.map((x) => ({ id: x.id, name: x.project_name })) }; }));
build.get('/role-home', wrap((req) => roleHome(req.user)));
build.get('/my-day', wrap((req) => myDay(req.user)));

build.get('/site', wrap((req) => siteData(req.user)));
build.post('/site/log', wrap((req) => { limit(`site:${req.user.id}`, 300, 600); return tx(() => addLog(req.body, req.user)); }));
build.post('/site/punch', wrap((req) => { limit(`punch:${req.user.id}`, 30, 600); return tx(() => sitePunch(req.body, req.user)); }));
build.post('/site/spot', wrap((req) => tx(() => setSpot(req.body, req.user))));

build.post('/vendor-link/:id', wrap((req) => { const s = getDoc('Supplier', id(req), req.user); const l = tx(() => linkFor(s.id, req.user, { fresh: !!req.body.fresh })); return { ...l, url: siteUrl() + l.path, name: s.supplier_name, phone: s.phone, company: titleOf('Supplier', s.id) }; }));
/** Vendors worth asking for a price, best first, and what each said so far. */
build.get('/invite/:id', wrap((req) => {
  if (!access(req.user, 'Quote Invite').r) throw new AppError(403, "You don't have access to vendor prices"); const m = getDoc('Material Request', id(req), req.user); const words = m.items.map((i) => raw('Item', i.item)).map((i) => `${i.item_name} ${i.item_group}`.toLowerCase()).join(' '); const best = suggestVendor(m.items[0]?.item)?.id || m.suggested_supplier; const asked = Object.fromEntries(find('Quote Invite', 'material_request=?', m.id).map((q) => [q.supplier, q]));
  const list = find('Supplier', "status='Active'").map((s) => { const sold = get("SELECT COUNT(*) n FROM t_supplier_quotation q, json_each(q.items) j WHERE q.supplier=? AND json_extract(j.value,'$.item') IN (SELECT value FROM json_each(?))", s.id, JSON.stringify(m.items.map((i) => i.item))).n; return { id: s.id, name: s.supplier_name, category: s.category, score: s.score, note: s.score_note, asked: asked[s.id]?.status || null, fit: (s.id === best ? 100 : 0) + (sold ? 40 : 0) + (s.category && words.includes(s.category.toLowerCase()) ? 30 : 0) + (s.score || 0) / 10, best: s.id === best }; }).filter((s) => s.asked || s.fit > 25 || s.category !== 'Contractor').sort((a, b) => b.fit - a.fit).slice(0, 12);
  return { open: ['Pending Approval', 'Approved'].includes(m.status), can: !!access(req.user, 'Quote Invite').c, vendors: list };
}));
build.post('/invite/:id', wrap((req) => { limit(`send:${req.user.id}`, 60, 600); getDoc('Material Request', id(req), req.user); return tx(() => inviteVendors(id(req), req.body.suppliers, req.user)); }));
/** One-tap decisions from the day's list. The usual rules and roles still apply. */
build.post('/decide', wrap((req) => { transition(String(req.body.doctype), String(req.body.id), String(req.body.action), req.user, req.body.reason); return myDay(req.user); }));

export const buyer = express.Router();
const act = (path, fn) => buyer.post(path, wrap((req) => { limit(`buyer:${req.user.id}`, 40, 3600); return tx(() => fn(req)); }));
buyer.get('/homes', wrap((req) => buyerHomes(req.user.customer)));
buyer.post('/file', express.raw({ type: '*/*', limit: '12mb' }), wrap((req) => { limit(`bfile:${req.user.id}`, 40, 3600); const f = keepUpload(req, req.user.id); return { id: f.id, name: f.name }; }));
act('/change', (req) => buyerActs.change(req.body, req.user));
act('/change/:id/answer', (req) => buyerActs.answer(id(req), req.body, req.user));
act('/snag', (req) => buyerActs.snag(req.body, req.user));
act('/snag/:id/not-fixed', (req) => buyerActs.notFixed(id(req), req.body, req.user));
