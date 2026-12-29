// Site reports wait on the phone until they reach the server. Each belongs to the person who wrote it.
import { api, post } from './lib.jsx';

let opened;
const open = () => (opened ||= new Promise((ok, no) => { const r = indexedDB.open('talenmark', 1); r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'client_id' }); r.onsuccess = () => ok(r.result); r.onerror = () => { opened = null; no(new Error('This browser cannot keep reports without signal')); }; }));
const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('queue', mode); const r = fn(t.objectStore('queue')); t.oncomplete = () => ok(r?.result); t.onerror = () => no(new Error('The phone could not save this. Free some space and try again.')); t.onabort = t.onerror; }); };

export const queued = async (user) => (await run('readonly', (s) => s.getAll())).filter((x) => x.user === user).sort((a, b) => a.at - b.at);
export const enqueue = (x) => run('readwrite', (s) => s.put(x));
export const discard = (id) => run('readwrite', (s) => s.delete(id));

let busy = null;
/** Sends what is waiting, oldest first. Stops when there is no signal; keeps a refused entry with the reason. */
export function flush(user) { return (busy ||= send(user).finally(() => { busy = null; })); }
async function send(user) {
  const done = []; const list = (await queued(user)).filter((x) => !x.error);
  for (const x of list) {
    try {
      if (x.blob && !x.body.photo) { const f = await api('/files?name=site-photo.jpg', { method: 'POST', raw: x.blob, headers: { 'Content-Type': 'image/jpeg' } }); x.body.photo = f.id; await enqueue(x); }
      done.push({ ...(await post(x.path, x.body)), kind: x.kind }); await discard(x.client_id);
    } catch (e) { if (!e.status || e.status >= 500 || [401, 408, 429].includes(e.status)) return { done, stopped: e }; await enqueue({ ...x, error: e.message }); }
  }
  return { done };
}
/** A phone photo is several megabytes. This makes it small enough for a weak signal. */
export async function shrink(file) {
  try {
    const img = await createImageBitmap(file); const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); img.close();
    return await new Promise((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error())), 'image/jpeg', 0.8); });
  } catch { throw new Error('This photo could not be opened. Take a new one, or choose a JPG or PNG.'); }
}
