// Doctor's device: copy reception entries (Firestore "intake") into this device's records and
// put the patient in today's queue. A returning patient (same mobile and name) is updated, not duplicated.
import * as DB from './db.js';
import { S, savePatient } from './state.js';
import { norm, ymd, toast } from './util.js';
import { checkIn } from './clinic.js';
import * as Cloud from './cloud.js';

export const VITAL_KEYS = ['height', 'weight', 'sys', 'dia', 'pulse', 'temp', 'spo2'];
const last10 = (m) => String(m || '').replace(/\D/g, '').slice(-10);

async function receive(e) {
  const mob = last10(e.mobile);
  let p = mob && [...S.patients.values()].find((x) => [x.mobile, x.mobile2].some((m) => last10(m) === mob) && norm(x.name) === norm(e.name));
  p = p ? { ...p } : { name: e.name.trim(), sex: e.sex || 'Female', src: 'reception' };
  if (mob) p.mobile = p.mobile || mob;
  if (e.address) p.address = e.address;
  if (e.age && !(p.dob && !p.dobEstimated)) { const d = new Date(); d.setFullYear(d.getFullYear() - Math.round(+e.age)); p.dob = ymd(d); p.dobEstimated = 1; }
  p = await savePatient(p);
  const day = e.day || ymd();
  const rows = VITAL_KEYS.filter((k) => e[k] !== '' && e[k] != null).map((k) => ({ id: `vt-rc-${e.id}-${k}`, patientId: p.id, date: day, k, v: String(e[k]), src: 'reception' }));
  if (rows.length) await DB.putMany('vitals', rows, null, { stamp: true });
  if (day === ymd()) await checkIn(p.id);
  toast(`Reception: ${p.name} added to today's queue`);
  window.dispatchEvent(new CustomEvent('emr:intake', { detail: { pid: p.id } }));
  return p;
}

let stop;
export async function startIntakeSync() {
  if (stop || !Cloud.configured()) return;
  try {
    if (!(await Cloud.currentUser())) return;
    stop = await Cloud.watchNew(receive, (err) => console.warn('reception sync', err));
  } catch (err) { console.warn('reception sync off', err); }
}
export function stopIntakeSync() { stop?.(); stop = null; }
