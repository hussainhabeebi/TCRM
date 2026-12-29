// Storage on Cloudflare: the SQLite database inside a Durable Object. Same functions as server/store.js.
const storage = () => globalThis.__talenmarkStorage;
const sql = () => storage().sql;
const PART = 1024 * 1024; // rows are limited to 2 MB, so uploads are stored in parts

export const exec = (q) => { sql().exec(q); };
export const columns = (table) => sql().exec(`PRAGMA table_info(${table})`).toArray().map((c) => c.name);
export const all = (q, ...p) => sql().exec(q, ...p).toArray();
export const get = (q, ...p) => sql().exec(q, ...p).toArray()[0];
export const run = (q, ...p) => { sql().exec(q, ...p).toArray(); return { changes: sql().exec('SELECT changes() n').one().n }; };
export const transaction = (fn) => storage().transactionSync(fn);
export function saveFile(id, data) {
  exec('CREATE TABLE IF NOT EXISTS _blobs(file TEXT, part INTEGER, data BLOB, PRIMARY KEY(file, part))');
  transaction(() => { for (let i = 0; i * PART < data.length; i++) sql().exec('INSERT INTO _blobs VALUES(?,?,?)', id, i, new Uint8Array(data.subarray(i * PART, (i + 1) * PART)).buffer); });
}
export const readFile = (id) => Buffer.concat(all('SELECT data FROM _blobs WHERE file=? ORDER BY part', id).map((r) => Buffer.from(r.data)));
