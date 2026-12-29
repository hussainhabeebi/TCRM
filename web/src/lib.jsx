import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export async function api(path, { method = 'GET', body, raw, headers } = {}) {
  let res;
  try { res = await fetch(`/api${path}`, { method, headers: raw ? headers : body ? { 'Content-Type': 'application/json' } : {}, body: raw || (body ? JSON.stringify(body) : undefined) }); } catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Something went wrong. Try again.'); e.status = res.status; e.field = data.field; if (res.status === 401 && location.pathname.startsWith('/app')) go(`/login?next=${encodeURIComponent(location.pathname)}`, true); throw e; }
  return data;
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });

export function go(to, replace) { if (window.__dirty && !confirm('Leave without saving your changes?')) return; window.__dirty = false; history[replace ? 'replaceState' : 'pushState'](null, '', to); dispatchEvent(new Event('nav')); if (!to.includes('#')) scrollTo(0, 0); }
export function usePath() { const [p, set] = useState(location.pathname + location.search); useEffect(() => { const f = () => set(location.pathname + location.search); addEventListener('nav', f); addEventListener('popstate', f); return () => { removeEventListener('nav', f); removeEventListener('popstate', f); }; }, []); return p; }
export function A({ to, children, onClick, ...p }) { return <a href={to} {...p} onClick={(e) => { onClick?.(e); if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }}>{children}</a>; }

/** Loads data for a path; ignores answers that arrive after the path changed. */
export function useApi(path) {
  const [s, set] = useState({ loading: true }); const seq = useRef(0);
  const load = useCallback((quiet) => { if (!path) return Promise.resolve(); const n = ++seq.current; if (!quiet) set((x) => ({ ...x, loading: true, error: null })); return api(path).then((data) => n === seq.current && set({ data }), (error) => n === seq.current && !quiet && set({ error })); }, [path]);
  useEffect(() => { load(); return () => { seq.current++; }; }, [load]);
  return { ...s, reload: load, setData: (data) => { seq.current++; set({ data }); } };
}
export const Ctx = createContext(null); export const useApp = () => useContext(Ctx);

export const inr = (n, full) => { const v = Number(n) || 0; const a = Math.abs(v); if (!full && a >= 1e7) return `₹${+(v / 1e7).toFixed(2)} Cr`; if (!full && a >= 1e5) return `₹${+(v / 1e5).toFixed(2)} L`; return `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`; };
export const fdate = (v) => (v ? new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fdt = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export const fmt = (v, format) => (format === 'currency' ? inr(v) : format === 'percent' ? `${Math.round(v)}%` : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 }));
export const ago = (v) => { const m = Math.max(0, Math.round((Date.now() - new Date(v)) / 6e4)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 43200 ? `${Math.round(m / 1440)} d ago` : fdate(new Date(v).toISOString()); };
export const dates = (s) => String(s).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (x) => fdt(x)).replace(/\b\d{4}-\d\d-\d\d\b/g, (x) => fdate(x));
export const toLocal = (v) => { if (!v) return ''; const d = new Date(v); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

const TONES = { green: 'Won Approved Completed Active Paid Confirmed Published Success Sent Achieved Available Reviewed Delivered Received Accepted Hired Present Pass Done Resolved Low Open_Job Selected Public Kept On_Track Ready Positive Checked_In', red: 'Lost Rejected Overdue Failed Fail Absent Blocked Urgent Expired Broken Negative Needs_Template', orange: 'Late Pending High Hot On_Hold Returned Partly_Paid Paused Reserved No_Show Human Medium Negotiation On_Notice Pending_Approval Not_Configured Warm At_Risk Mixed Needs_Cleaning Requested', blue: 'New Open Working Contacted Submitted Ordered Scheduled In_Progress AI Applied Shortlisted Interview Offered Qualified Site_Visit Review Structure Foundation Finishing Handover Handed_Over Planned Customer Due On_Leave Suggested Proposal' };
const toneMap = Object.fromEntries(Object.entries(TONES).flatMap(([t, s]) => s.split(' ').map((x) => [x.replace(/_/g, ' '), t])));
export const tone = (v) => toneMap[v] || 'gray';
export const Pill = ({ v, t }) => (v === null || v === undefined || v === '' ? null : <span className={`pill ${t || tone(v)}`}>{v}</span>);

export function Value({ f, v, titles, link = true }) {
  const app = useApp();
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return <span className="muted">-</span>;
  switch (f.type) {
    case 'Currency': return inr(v, true); case 'Percent': return f.name !== 'progress' ? `${v}%` : <span className="meter-cell"><i><b style={{ width: `${Math.min(100, v)}%` }} /></i>{v}%</span>; case 'Date': return fdate(v); case 'Datetime': return fdt(v); case 'Check': return v ? 'Yes' : 'No'; case 'Select': return <Pill v={v} />;
    case 'Link': { const t = titles?.[`${f.options}:${v}`] || v; const d = app?.meta.doctypes[f.options]; return link && d ? <A to={`/app/${d.slug}/${encodeURIComponent(v)}`} className="link" onClick={(e) => e.stopPropagation()}>{t}</A> : t; }
    case 'Tags': return <span className="tags">{String(v).split(',').filter((x) => x.trim()).map((x, i) => <i key={i}>{x.trim()}</i>)}</span>; case 'MultiSelect': return v.join(', '); case 'Table': return `${v.length} rows`; case 'Attach': return 'Attached';
    default: return String(v);
  }
}
export const Avatar = ({ name = '?', s = 24 }) => <span className="avatar" style={{ width: s, height: s, fontSize: s * 0.42 }} aria-hidden>{name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}</span>;
export const Loading = () => <div className="state" role="status"><span className="spin" />Loading</div>;
export const ErrorBox = ({ error, retry }) => <div className="state" role="alert"><p>{error.message}</p>{retry && <button className="btn" onClick={() => retry()}>Try again</button>}</div>;
export const Logo = ({ light }) => <span className={`logo ${light ? 'light' : ''}`}><img src="/mark.svg" alt="" width="26" height="26" /><b>TALENMARK</b></span>;

let push; export const toast = (text, t = 'green') => push?.({ text, t, id: Math.random() });
export function Toasts() { const [l, set] = useState([]); push = (x) => { set((a) => [...a.slice(-3), x]); setTimeout(() => set((a) => a.filter((y) => y.id !== x.id)), 5000); }; return <div className="toasts" role="status" aria-live="polite">{l.map((x) => <div key={x.id} className={`toast ${x.t}`}>{x.text}</div>)}</div>; }
export const fail = (e) => toast(e.message, 'red');

export function Dialog({ title, onClose, children, wide }) {
  const ref = useRef(); useEffect(() => { const d = ref.current; d.showModal(); d.querySelector('.dialog-body input, .dialog-body textarea')?.focus(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? 'wide' : ''} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()} aria-label={title}><header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></header><div className="dialog-body">{children}</div></dialog>;
}
export function Menu({ label, children, className = 'btn', right, title }) {
  const [open, set] = useState(false); const ref = useRef();
  useEffect(() => { if (!open) return; const f = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) set(false); }; addEventListener('mousedown', f); addEventListener('keydown', f); return () => { removeEventListener('mousedown', f); removeEventListener('keydown', f); }; }, [open]);
  return <div className="menu" ref={ref}><button className={className} aria-expanded={open} aria-label={title} title={title} onClick={() => set(!open)}>{label}</button>{open && <div className={`menu-list ${right ? 'right' : ''}`} onClick={() => set(false)}>{children}</div>}</div>;
}
