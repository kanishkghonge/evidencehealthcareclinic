// IndexedDB storage. Everything stays on this device; nothing is sent to any server.
const DB_NAME = 'evhc-emr';
const DB_VER = 1;
// store name -> indexes
export const STORES = {
  patients: ['mobile', 'officeId'],
  visits: ['patientId', 'date'],
  vitals: ['patientId'],
  labs: ['patientId'],
  vaccinations: ['patientId'],
  certificates: ['patientId'],
  attachments: ['patientId'],
  bills: ['patientId', 'date'],
  lib: [],   // { key, items } : libraries imported from the old app + learned terms
  kv: [],    // { key, value } : settings, drafts, queue, counters
};
export const PATIENT_STORES = ['patients', 'visits', 'vitals', 'labs', 'vaccinations', 'certificates', 'attachments', 'bills'];

let dbp;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const [name, idx] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(name)) continue;
        const s = db.createObjectStore(name, { keyPath: name === 'lib' || name === 'kv' ? 'key' : 'id' });
        for (const i of idx) s.createIndex(i, i);
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Close other tabs of this app and reload.'));
  });
  return dbp;
}
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// Records are never erased: a deleted record keeps its id with `deleted` set (FHIR's "entered-in-error"),
// so a future sync can tell other devices / a server about it. Normal reads skip deleted records.
const live = (arr) => arr.filter((r) => !r?.deleted);
const isPatientStore = (s) => PATIENT_STORES.includes(s);
const stamp = (o) => { o.updatedAt = new Date().toISOString(); o.version = (+o.version || 0) + 1; return o; };
export async function get(store, key) { const db = await open(); return req(db.transaction(store).objectStore(store).get(key)); }
export async function all(store, { withDeleted = false } = {}) { const db = await open(); const r = await req(db.transaction(store).objectStore(store).getAll()); return withDeleted || !isPatientStore(store) ? r : live(r); }
export async function count(store) { return (await all(store)).length; }
export async function byIndex(store, index, value) { const db = await open(); return live(await req(db.transaction(store).objectStore(store).index(index).getAll(value))); }
// put() stamps clinical records with updatedAt + version (FHIR meta.lastUpdated / versionId); putMany() keeps
// what it is given, so imports and restores carry their own stamps.
export async function put(store, obj) { const db = await open(); if (isPatientStore(store)) stamp(obj); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(obj); await done(tx); return obj; }
export async function del(store, key) {
  if (isPatientStore(store)) { const r = await get(store, key); if (!r || r.deleted) return; r.deleted = new Date().toISOString(); return void (await put(store, r)); }
  return hardDel(store, key);
}
export async function hardDel(store, key) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); await done(tx); }
export async function clear(store) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).clear(); await done(tx); }
// putMany keeps the stamps it is given (imports, restores); new records saved in bulk pass { stamp: true }
export async function putMany(store, arr, onProgress, { stamp: doStamp = false } = {}) {
  const db = await open();
  if (doStamp && isPatientStore(store)) arr.forEach(stamp);
  for (let i = 0; i < arr.length; i += 1000) {
    const tx = db.transaction(store, 'readwrite');
    const s = tx.objectStore(store);
    for (const o of arr.slice(i, i + 1000)) s.put(o);
    await done(tx);
    onProgress?.(Math.min(arr.length, i + 1000));
  }
}
export async function kvGet(key, dflt) { const r = await get('kv', key); return r ? r.value : dflt; }
export async function kvSet(key, value) { return put('kv', { key, value }); }
export async function kvDel(key) { return del('kv', key); }

// Ask the browser not to evict our data when the disk is low.
export async function persist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) return await navigator.storage.persist(); return true; } catch { return false; }
}
export async function usage() { try { return await navigator.storage.estimate(); } catch { return {}; } }
