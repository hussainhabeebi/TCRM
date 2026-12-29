import { useEffect, useRef, useState } from 'react';
import { Sparkles, Copy, TriangleAlert, CircleCheck, CircleX, Circle, ArrowRight, ArrowUp, Plus, Pencil, X } from 'lucide-react';
import { api, post, fail, toast, useApi, useApp, Pill, A, ago, fdate, fdt, inr } from './lib.jsx';

const ICON = { good: CircleCheck, warning: TriangleAlert, bad: CircleX, neutral: Circle };
export function AiResult({ r }) {
  return <div className="ai-result" aria-live="polite"><div className="ai-head"><strong>{r.headline}</strong>{r.score !== null && !r.headline.includes(String(r.score)) && <span className="score">{r.score}<small>/100</small></span>}{r.rating && <Pill v={r.rating} t={r.rating === 'Hot' ? 'red' : r.rating === 'Cold' ? 'gray' : undefined} />}</div><p>{r.summary}</p>
    {r.points.length > 0 && <ul className="points">{r.points.map((p, i) => { const I = ICON[p.tone] || Circle; return <li key={i} className={p.tone}><I size={15} aria-label={p.tone} /><span><b>{p.label}</b> {p.detail}</span></li>; })}</ul>}
    {r.draft && <div className="draft"><pre>{r.draft}</pre><button className="btn sm" onClick={() => navigator.clipboard.writeText(r.draft).then(() => toast('Copied'), () => toast('Select the text to copy it', 'orange'))}><Copy size={13} />Copy</button></div>}
    {r.next_actions.length > 0 && <><h4>Suggested next steps</h4><ol>{r.next_actions.map((a, i) => <li key={i}>{a}</li>)}</ol></>}
    <small className="muted">{r.mode === 'ai' ? 'Written by AI from your records. Check it before acting.' : 'Calculated with built-in rules. Connect AI in Settings for deeper analysis.'}</small></div>;
}
export function AiPanel({ slug, id, actions, onDone }) {
  const [busy, setBusy] = useState(null); const [r, set] = useState(null);
  const run = async (key) => { setBusy(key); set(null); try { set(await post(`/doc/${slug}/${encodeURIComponent(id)}/ai/${key}`)); onDone?.(); } catch (e) { fail(e); } finally { setBusy(null); } };
  return <section className="ai-panel"><header><Sparkles size={16} /><h3>AI assistant</h3></header><div className="row wrap">{actions.map((a) => <button key={a.key} className="btn" disabled={!!busy} onClick={() => run(a.key)}>{busy === a.key ? 'Working on it' : a.label}</button>)}</div>{r && <AiResult r={r} />}</section>;
}
export function Brief({ module }) {
  const [busy, setBusy] = useState(false); const [r, set] = useState(null); const { me } = useApp();
  const run = async () => { setBusy(true); try { set(await api(`/dashboard/${module}/brief`)); } catch (e) { fail(e); } finally { setBusy(false); } };
  return <section className="ai-panel brief"><header><Sparkles size={16} /><h3>Today's briefing</h3><span className="grow" /><button className="btn sm" onClick={run} disabled={busy}>{busy ? 'Reading your records' : r ? 'Refresh' : 'Brief me'}</button></header>{r ? <AiResult r={r} /> : <p className="muted">{me.ai ? 'A short summary of what needs attention, from the records you can see.' : 'A short list of what is overdue or waiting, from the records you can see.'}</p>}</section>;
}
/** One conversation shared by the home screen, the side panel and the Ask AI page. */
export function useChat(on, where) {
  const [items, set] = useState([]); const [busy, setBusy] = useState(false);
  const patch = (i, p) => set((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const send = async (text) => {
    const t = text.trim(); if (!t || busy) return; const at = items.length; setBusy(true); set([...items, { q: t, where }]);
    const history = items.filter((x) => x.a).map((x) => ({ q: x.q, a: [x.a.answer, ...Object.values(x.done || {}).map((d) => `[Confirmed by the user: ${d.text}]`)].join('\n') }));
    try { patch(at, { a: await post('/ask', { question: t, history, on }) }); } catch (e) { patch(at, { e }); } finally { setBusy(false); }
  };
  return { items, busy, send, done: (i, j, d) => set((l) => l.map((x, k) => (k === i ? { ...x, done: { ...x.done, [j]: d } } : x))), clear: () => set([]) };
}
const linkTo = (slug, id) => (slug === 'conversation' ? `/app/inbox/${encodeURIComponent(id)}` : `/app/${slug}/${encodeURIComponent(id)}`);
const show = (x, v) => (v === null || v === undefined || v === '' ? 'empty' : x.type === 'Currency' ? inr(v, true) : x.type === 'Datetime' ? fdt(v) : x.type === 'Date' ? fdate(v) : String(v));
function ActionCard({ x, done, onDone }) {
  const [busy, setBusy] = useState(false);
  if (x.kind === 'open') return <A className="act open" to={linkTo(x.slug, x.id)}><span className="t"><b>{x.title}</b><small>{x.doctype}. {x.reason}</small></span><ArrowRight size={15} /></A>;
  const make = x.kind === 'create'; const form = `/app/${x.slug}/new?${new URLSearchParams(Object.entries(x.values))}`;
  const save = async () => { setBusy(true); try { const id = make ? (await post(`/doc/${x.slug}`, x.values)).id : (await api(`/doc/${x.slug}/${encodeURIComponent(x.id)}`, { method: 'PUT', body: { ...x.values, modified: x.modified } }), x.id); dispatchEvent(new Event('saved')); onDone({ id, text: `${make ? 'created' : 'updated'} ${x.doctype} ${id}` }); } catch (e) { fail(e); } finally { setBusy(false); } };
  return <section className={`act ${done ? 'is-done' : ''}`}><header>{done ? <CircleCheck size={16} /> : make ? <Plus size={16} /> : <Pencil size={15} />}<b>{done ? `${x.doctype} ${make ? 'created' : 'updated'}` : make ? `Add ${x.doctype.toLowerCase()}` : `Change ${x.title}`}</b></header>
    <dl>{x.show.map((s) => <div key={s.field}><dt>{s.label}</dt><dd>{!make && <><s>{show(s, s.was)}</s> </>}{show(s, s.value)}</dd></div>)}</dl>
    {!done && x.problems.length > 0 && <ul className="probs">{x.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    <footer>{done ? <A className="btn sm" to={linkTo(x.slug, done.id)}>Open record</A> : <>{!(make && x.problems.length) && <button className="btn sm primary" disabled={busy} onClick={save}>{busy ? 'Saving' : make ? 'Create' : 'Save change'}</button>}<A className={`btn sm ${make && x.problems.length ? 'primary' : ''}`} to={make ? form : linkTo(x.slug, x.id)}>{make ? (x.problems.length ? 'Fill in the rest' : 'Edit first') : 'Open record'}</A></>}</footer></section>;
}
export function Thread({ chat }) {
  const end = useRef(); const n = chat.items.length; useEffect(() => { if (n) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [n, chat.busy]);
  return <div className="thread" aria-live="polite">{chat.items.map((x, i) => <div key={i} className="qa"><p className="q">{x.q}{x.where && <small>About {x.where}</small>}</p>{x.a ? <div className="a"><p className="pre">{x.a.answer}</p>{x.a.table && <div className="scroll"><table className="mini"><thead><tr>{x.a.table.columns.map((c, j) => <th key={j}>{c}</th>)}</tr></thead><tbody>{x.a.table.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table></div>}{x.a.actions?.map((a, j) => <ActionCard key={j} x={a} done={x.done?.[j]} onDone={(d) => chat.done(i, j, d)} />)}{x.a.sources.length > 0 && <small className="muted">From: {x.a.sources.join(', ')}</small>}</div> : x.e ? <div className="a" role="alert">{x.e.message}</div> : <div className="a thinking" role="status"><Sparkles size={15} />Reading your records</div>}</div>)}<div ref={end} /></div>;
}
export function Command({ chat, big, placeholder = 'Ask a question or say what to do', autoFocus, onSend }) {
  const [q, setQ] = useState(''); const go2 = () => { if (!q.trim() || chat.busy) return; chat.send(q); setQ(''); onSend?.(); };
  return <form className={`command ${big ? 'big' : ''}`} onSubmit={(e) => { e.preventDefault(); go2(); }}><Sparkles size={big ? 19 : 16} /><textarea rows={1} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go2(); } }} placeholder={placeholder} aria-label={placeholder} maxLength={2000} autoFocus={autoFocus} /><button aria-label="Send" disabled={chat.busy || !q.trim()}><ArrowUp size={17} /></button></form>;
}
export const Chips = ({ list, chat }) => <div className="chips">{list.map((s) => <button key={s} disabled={chat.busy} onClick={() => chat.send(s)}>{s}</button>)}</div>;
export function Ask({ chat }) {
  const { me } = useApp();
  return <div className="page narrow ask"><div className="page-head"><h1>Ask AI</h1><span className="grow" />{chat.items.length > 0 && <button className="btn sm" disabled={chat.busy} onClick={chat.clear}>New chat</button>}</div>{!chat.items.length && <div className="ask-empty"><h2>Ask about your work, or have it done</h2><p className="muted">It sees only the records you can open. You confirm every change.{!me.ai && ' AI is not connected yet, so only simple questions work.'}</p><Chips chat={chat} list={['What is overdue?', 'Leads by source', 'How much leave do I have left?']} /></div>}<Thread chat={chat} /><div className="dock-foot"><Command chat={chat} autoFocus /></div></div>;
}
/** The assistant beside any page. It knows which record is open. */
export function Dock({ chat, where, onClose }) {
  const box = useRef(); useEffect(() => { box.current?.querySelector('textarea')?.focus(); }, []);
  return <aside className="dock" aria-label="AI assistant" ref={box} onKeyDown={(e) => e.key === 'Escape' && onClose()}><header><Sparkles size={16} /><b>Ask AI</b><span className="grow" />{chat.items.length > 0 && <button className="btn sm" disabled={chat.busy} onClick={chat.clear}>New chat</button>}<button className="icon-btn" aria-label="Close assistant" onClick={onClose}><X size={16} /></button></header><div className="dock-body">{!chat.items.length && <div className="dock-empty"><p>{where ? `I can see ${where}. Ask about it, or tell me what to change.` : 'Ask about your work, or tell me what to add or change.'}</p><Chips chat={chat} list={where ? ['Summarise this', 'What should happen next?'] : ['What is overdue?', 'What should I do first today?']} /></div>}<Thread chat={chat} /></div><div className="dock-foot">{where && <small className="muted">Looking at {where}</small>}<Command chat={chat} /></div></aside>;
}
/** Today's briefing on the home screen: loads by itself when AI is connected. */
export function HomeBrief({ chat }) {
  const { data: r, error, loading, setData } = useApi('/home/brief'); const [busy, setBusy] = useState(false);
  const again = async () => { setBusy(true); try { setData(await api('/home/brief?fresh=1')); } catch (e) { fail(e); } finally { setBusy(false); } };
  if (loading) return <section className="briefing"><p className="thinking" role="status"><Sparkles size={15} />Reading your records for today's briefing</p></section>;
  if (error) return <section className="briefing"><p className="muted">{error.message}</p></section>;
  return <section className={`briefing ${busy ? 'dim' : ''}`}><header><h2>{r.headline}</h2><button className="text-btn" disabled={busy} onClick={again}>{busy ? 'Updating' : 'Refresh'}</button></header><p>{r.summary}</p>
    {r.points.length > 0 && <ul className="points">{r.points.map((p, i) => { const I = ICON[p.tone] || Circle; return <li key={i} className={p.tone}><I size={15} aria-label={p.tone} /><span><b>{p.label}</b> {p.detail}</span></li>; })}</ul>}
    {r.next_actions.length > 0 && <><h3>Have AI prepare this</h3><div className="nexts">{r.next_actions.map((a) => <button key={a} disabled={chat.busy} onClick={() => chat.send(`Help me do this: ${a}`)}><span>{a}</span><ArrowRight size={15} /></button>)}</div></>}
    <small className="muted">Written by AI from your records {ago(r.at)}. Check it before acting.</small></section>;
}
