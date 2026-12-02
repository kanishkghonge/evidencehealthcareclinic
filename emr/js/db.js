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

export async function get(store, key) { const db = await open(); return req(db.transaction(store).objectStore(store).get(key)); }
export async function all(store) { const db = await open(); return req(db.transaction(store).objectStore(store).getAll()); }
export async function count(store) { const db = await open(); return req(db.transaction(store).objectStore(store).count()); }
export async function byIndex(store, index, value) { const db = await open(); return req(db.transaction(store).objectStore(store).index(index).getAll(value)); }
export async function put(store, obj) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(obj); await done(tx); return obj; }
export async function del(store, key) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); await done(tx); }
export async function clear(store) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).clear(); await done(tx); }
export async function putMany(store, arr, onProgress) {
  const db = await open();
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
