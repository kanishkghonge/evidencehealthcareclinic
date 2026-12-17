// Reception -> doctor sync through Firestore. Only the "intake" collection is in the cloud:
// reception adds a patient's details + vitals there, the doctor's device copies them into its own
// IndexedDB and marks them received. The doctor's full records never leave the doctor's device.
import { FIREBASE_CONFIG } from './cloud-config.js';

const V = '11.0.2';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;
export const configured = () => !!FIREBASE_CONFIG.apiKey;

let fbp;
function fb() {
  if (fbp) return fbp;
  fbp = (async () => {
    const [{ initializeApp }, A, F] = await Promise.all([import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-firestore.js`)]);
    const app = initializeApp(FIREBASE_CONFIG);
    const auth = A.getAuth(app);
    await A.setPersistence(auth, A.browserLocalPersistence);
    // offline cache: entries typed while the Wi-Fi is down are sent when it comes back
    let db;
    try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() }); } catch { db = F.getFirestore(app); }
    await auth.authStateReady();
    return { A, F, auth, db };
  })();
  fbp.catch(() => { fbp = null; });
  return fbp;
}

export async function currentUser() { if (!configured()) return null; const { auth } = await fb(); return auth.currentUser; }
export async function signIn(email, pass) { const { A, auth } = await fb(); return A.signInWithEmailAndPassword(auth, email.trim(), pass); }
export async function signOut() { const { A, auth } = await fb(); return A.signOut(auth); }

// ---------- reception ----------
export async function addIntake(rec) {
  const { F, db } = await fb();
  return F.addDoc(F.collection(db, 'intake'), { ...rec, status: 'new', createdAt: new Date().toISOString(), day: rec.day });
}
export async function updateIntake(id, patch) { const { F, db } = await fb(); return F.updateDoc(F.doc(db, 'intake', id), patch); }
// live list of one day's entries (reception's own list)
export async function watchDay(day, cb) {
  const { F, db } = await fb();
  return F.onSnapshot(F.query(F.collection(db, 'intake'), F.where('day', '==', day)), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))));
}

// ---------- doctor ----------
// cb(entry) is called once for every entry not yet received; it returns the patient it saved to
export async function watchNew(cb, onErr) {
  const { F, db } = await fb();
  const busy = new Set();
  return F.onSnapshot(F.query(F.collection(db, 'intake'), F.where('status', '==', 'new')), async (s) => {
    for (const d of s.docs) {
      if (busy.has(d.id)) continue;
      busy.add(d.id);
      try {
        const p = await cb({ id: d.id, ...d.data() });
        await F.updateDoc(d.ref, { status: 'received', receivedAt: new Date().toISOString(), officeId: p.officeId || '' });
      } catch (e) { onErr?.(e); } finally { busy.delete(d.id); }
    }
  }, onErr);
}
