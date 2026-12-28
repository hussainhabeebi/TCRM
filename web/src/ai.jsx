import { useState } from 'react';
import { Sparkles, Copy, TriangleAlert, CircleCheck, CircleX, Circle } from 'lucide-react';
import { api, post, fail, toast, useApp, Pill } from './lib.jsx';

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
export function Ask() {
  const [items, set] = useState([]); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const { me } = useApp();
  const send = async (text) => { const t = text.trim(); if (!t || busy) return; setBusy(true); setQ(''); const history = items.filter((x) => x.a).map((x) => ({ q: x.q, a: x.a.answer })); set([...items, { q: t }]); try { const a = await post('/ask', { question: t, history }); set((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, a } : x))); } catch (e) { set((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, e } : x))); } finally { setBusy(false); } };
  return <div className="page narrow"><div className="page-head"><h1>Ask AI</h1></div><div className="ask">{!items.length && <div className="ask-empty"><Sparkles size={26} /><h2>Ask about your work</h2><p className="muted">Answers use only the records you have access to.{!me.ai && ' AI is not connected yet, so only simple questions work.'}</p><div className="row wrap center">{['What is overdue?', 'Leads by source', 'How much leave do I have left?', 'Purchase order by status'].map((s) => <button key={s} className="btn" onClick={() => send(s)}>{s}</button>)}</div></div>}
    {items.map((x, i) => <div key={i} className="qa"><p className="q">{x.q}</p>{x.a ? <div className="a"><p className="pre">{x.a.answer}</p>{x.a.table && <div className="scroll"><table className="mini"><thead><tr>{x.a.table.columns.map((c, j) => <th key={j}>{c}</th>)}</tr></thead><tbody>{x.a.table.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table></div>}{x.a.sources.length > 0 && <small className="muted">From: {x.a.sources.join(', ')}</small>}</div> : x.e ? <div className="a" role="alert">{x.e.message}</div> : <div className="a muted" role="status">Reading your records</div>}</div>)}</div>
    <form className="composer" onSubmit={(e) => { e.preventDefault(); send(q); }}><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question" aria-label="Ask a question" maxLength={2000} autoFocus /><button className="btn primary" disabled={busy || !q.trim()}>Ask</button></form></div>;
}
