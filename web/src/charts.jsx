import { useState } from 'react';
import { fmt, fdate } from './lib.jsx';

function Frame({ c, columns, rows, children }) {
  const [table, set] = useState(false);
  return <section className="card chart"><header><h3>{c.title}</h3><button className="text-btn" aria-pressed={table} onClick={() => set(!table)}>{table ? 'Chart' : 'Table'}</button></header>
    {table ? <table className="mini"><thead><tr>{columns.map((x) => <th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((x, j) => <td key={j}>{x}</td>)}</tr>)}</tbody></table> : children}</section>;
}
/** One measure, one colour. Values sit beside each bar, so no axis is needed. */
function Bars({ c }) {
  const max = c.max || Math.max(...c.data.map((d) => d.value), 1); const total = c.data.reduce((s, d) => s + d.value, 0);
  return <Frame c={c} columns={['', 'Value']} rows={c.data.map((d) => [d.label, fmt(d.value, c.format)])}><div className="bars">{c.data.map((d) => <div className="bar-row" key={d.label} tabIndex={0}><span className="bar-label" title={d.label}>{d.label}</span><span className="bar-track"><i style={{ width: `${(d.value / max) * 100}%` }} /></span><span className="bar-value">{fmt(d.value, c.format)}</span><span className="tip" role="tooltip"><b>{fmt(d.value, c.format)}</b> {d.label}{c.format !== 'percent' && total ? `, ${Math.round((d.value / total) * 100)}% of total` : ''}</span></div>)}</div></Frame>;
}
function Target({ c }) {
  return <Frame c={c} columns={['', 'Actual', 'Target']} rows={c.data.map((d) => [d.label, fmt(d.value, c.format), fmt(d.target, c.format)])}><div className="bars">{c.data.map((d) => { const p = d.target ? (d.value / d.target) * 100 : 0; return <div className="target-row" key={d.label} tabIndex={0}><div><span>{d.label}</span><span className="muted">{fmt(d.value, c.format)} of {fmt(d.target, c.format)}</span></div><span className="bar-track wide"><i style={{ width: `${Math.min(100, p)}%` }} /></span><span className="tip" role="tooltip"><b>{Math.round(p)}%</b> of target</span></div>; })}</div></Frame>;
}
function Line({ c }) {
  const [h, set] = useState(null); const W = 520; const H = 170; const L = 30; const R = 14; const T = 14; const B = 24; const n = c.data.length;
  const raw = Math.max(...c.data.map((d) => d.value), 1); const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => raw / s <= 4) || Math.ceil(raw / 4); const max = Math.ceil(raw / step) * step;
  const x = (i) => L + (i / (n - 1)) * (W - L - R); const y = (v) => T + (1 - v / max) * (H - T - B); const pts = c.data.map((d, i) => `${x(i)},${y(d.value)}`).join(' '); const ticks = []; for (let v = 0; v <= max; v += step) ticks.push(v);
  const cur = h === null ? n - 1 : h; const short = (s) => fdate(s).replace(/ \d{4}$/, '');
  const move = (e) => { const r = e.currentTarget.getBoundingClientRect(); set(Math.max(0, Math.min(n - 1, Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / (n - 1)))))); };
  return <Frame c={c} columns={['Week of', 'Value']} rows={c.data.map((d) => [fdate(d.label), d.value])}><div className="line-wrap"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${c.title}. Latest: ${c.data[n - 1].value}`} tabIndex={0} onPointerMove={move} onPointerLeave={() => set(null)} onBlur={() => set(null)} onKeyDown={(e) => { if (e.key === 'ArrowLeft') set(Math.max(0, cur - 1)); if (e.key === 'ArrowRight') set(Math.min(n - 1, cur + 1)); }}>
    {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
    {[0, Math.floor(n / 2), n - 1].map((i) => <text key={i} x={x(i)} y={H - 5} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{short(c.data[i].label)}</text>)}
    <polygon points={`${x(0)},${y(0)} ${pts} ${x(n - 1)},${y(0)}`} className="area" /><polyline points={pts} className="line" />{h !== null && <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} className="cross" />}<circle cx={x(cur)} cy={y(c.data[cur].value)} r="5" className="dot" />
  </svg>{h !== null && <span className="tip show" style={{ left: `${(x(h) / W) * 100}%`, top: 0 }}><b>{c.data[h].value}</b> week of {short(c.data[h].label)}</span>}</div></Frame>;
}
export const Chart = ({ c }) => (c.type === 'line' ? <Line c={c} /> : c.type === 'target' ? <Target c={c} /> : <Bars c={c} />);
