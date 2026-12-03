// App state: settings, patients (kept in memory for instant search), clinical libraries,
// learned terms, saving records, and import / backup.
import * as DB from './db.js';
import { norm, uid, ymd, nowLocal, addDays, daysBetween, eddFromLmp, lmpFromEdd, fmtDL, gaOn, gzip, download, uniq } from './util.js';

export const DEFAULT_VACCINES = [
  ['HPV 1', 'HPV', 'Cervarix,Gardasil,Gardasil 9,Cervavac'], ['HPV 2', 'HPV', 'Cervarix,Gardasil,Gardasil 9,Cervavac'], ['HPV 3', 'HPV', 'Cervarix,Gardasil,Gardasil 9,Cervavac'],
  ['Tdap (pregnancy)', 'Pregnancy', 'Boostrix,Adacel'], ['TT / Td 1', 'Pregnancy', 'Td-Vac,Tetavac'], ['TT / Td 2', 'Pregnancy', 'Td-Vac,Tetavac'],
  ['Influenza', 'Yearly', 'Influvac Tetra,Vaxigrip Tetra,FluQuadri,VaxiFlu 4'],
  ['Hepatitis B 1', 'Adult', 'Engerix-B,Genevac B'], ['Hepatitis B 2', 'Adult', 'Engerix-B,Genevac B'], ['Hepatitis B 3', 'Adult', 'Engerix-B,Genevac B'],
  ['MMR / Rubella', 'Pre-conception', 'Tresivac,Priorix'], ['Varicella', 'Pre-conception', 'Varilrix,Varivax'], ['COVID-19', 'Adult', 'Covishield,Covaxin,Corbevax'],
  ['Pneumococcal', 'Adult', 'Prevenar 13,Pneumovax 23'], ['Anti-D', 'Pregnancy', 'Rhoclone,WinRho'],
].map(([n, group, b], i) => ({ id: `vac_${i + 1}`, n, group, brands: b.split(',') }));

export const PRINT_ITEMS = [
  ['officeId', 'Office ID'], ['mobile', 'Patient mobile'], ['gpal', 'GPAL / GPALE'], ['lmp', 'LMP / EDD'], ['vitals', 'Vitals'],
  ['history', 'Medical history'], ['allergies', 'Allergies'], ['menstrual', 'Menstrual history'], ['obstetric', 'Obstetric history'],
  ['symptoms', 'Symptoms'], ['findings', 'Findings'], ['diagnosis', 'Diagnosis'], ['labResults', 'Investigation results (this visit)'],
  ['composition', 'Medicine composition'], ['tests', 'Advised investigations'], ['procedures', 'Procedures'], ['advice', 'Instructions'],
  ['plans', 'Diet / exercise plan'], ['followUp', 'Follow-up'], ['refer', 'Referral'], ['qual', 'Qualifications'], ['reg', 'Registration number'],
  ['signature', 'Signature'], ['footer', 'Footer note'],
];

export const DEFAULT_SETTINGS = {
  name: '', qual: '', spec: 'Obstetrician & Gynaecologist', reg: '', clinic: '', address: '', timings: '', phone: '', email: '', website: '',
  footer: 'Not valid for medico-legal purposes.', color: '#00294d', logo: '', signature: '',
  headerMode: 'print', // print = print the letterhead; blank = pre-printed paper, leave the space empty
  paper: 'A4', mTop: 1.2, mBottom: 1.2, mLeft: 1.5, mRight: 1.5, fontSize: 12, font: 'Arial, Helvetica, sans-serif', footerAlign: 'left',
  show: Object.fromEntries(PRINT_ITEMS.map(([k]) => [k, !['reg', 'labResults', 'history'].includes(k)])),
  medLayout: 'table', doseStyle: 'freq', defTiming: 'After Food', defDur: '1', defDurT: 'Months',
  officePrefix: 'SD', officeNext: 1, cc: '91', listTab: 'today',
  fuMsg: 'Namaste {name}, this is a reminder from {clinic} for your follow-up visit on {date}. Please call {phone} to book a time.',
  rxMsg: 'Namaste {name}, here is your prescription from {doctor} dated {date}.',
  billItems: [{ n: 'Consultation', p: 0, type: 'Service' }, { n: 'Follow-up consultation', p: 0, type: 'Service' }],
  gstin: '', receiptPrefix: 'R-', receiptNext: 1, payModes: ['Cash', 'UPI', 'Card'],
  vaccines: DEFAULT_VACCINES,
  lockOn: false, lockMins: 10, uiSize: 15,
  lastBackup: null, backupDays: 7,
};

export const S = {
  settings: structuredClone(DEFAULT_SETTINGS),
  patients: new Map(),
  clinicLib: null, // library imported from the old app
  mc: { complaints: [], tests: [], advice: [] }, // MC-database lists shipped with the app
  learned: { symptoms: [], findings: [], diagnoses: [], meds: [], tests: [], advice: [], procedures: [] },
  usage: {},       // kind -> { normName: count }
  lastDose: {},    // normName -> dose
  templates: [],   // saved visit / Rx templates
};

// ---------- loading ----------
export async function load() {
  const saved = await DB.kvGet('settings', {});
  S.settings = { ...structuredClone(DEFAULT_SETTINGS), ...saved, show: { ...DEFAULT_SETTINGS.show, ...(saved.show || {}) } };
  const pts = await DB.all('patients');
  S.patients = new Map(pts.map((p) => [p.id, p]));
  S.clinicLib = (await DB.get('lib', 'clinic'))?.items || null;
  S.learned = { ...S.learned, ...((await DB.get('lib', 'learned'))?.items || {}) };
  S.usage = await DB.kvGet('usage', {});
  S.lastDose = await DB.kvGet('lastDose', {});
  S.templates = (await DB.get('lib', 'templates'))?.items || [];
  libGen++; symIndex = null;
  pruneQueues();
  loadMc();
}
// one "queue:YYYY-MM-DD" key is written per clinic day; keep only the last 30 days
async function pruneQueues() {
  const cut = 'queue:' + addDays(ymd(), -30);
  for (const r of await DB.all('kv')) if (r.key.startsWith('queue:') && r.key < cut) await DB.hardDel('kv', r.key);
}
let libGen = 0; // bumps whenever libraries are (re)loaded, so cached search lists are rebuilt
let mcLoaded;
export function loadMc() {
  if (mcLoaded) return mcLoaded;
  const j = (u) => fetch(u).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  mcLoaded = Promise.all([j('data/complaints.json'), j('data/investigations.json'), j('data/advice.json')]).then(([c, t, a]) => { S.mc = { complaints: c, tests: t, advice: a }; });
  return mcLoaded;
}
export async function saveSettings(patch) { Object.assign(S.settings, patch); await DB.kvSet('settings', S.settings); }

// ---------- patients ----------
// The next free office ID. The number is forced to a whole number (a cleared settings box must not
// turn 1 into "1", "11", "111"…) and skips any ID already in use, e.g. after an import.
function nextOfficeNum() {
  const used = new Set([...S.patients.values()].map((p) => String(p.officeId || '').toLowerCase()));
  let n = Math.max(1, Math.floor(+S.settings.officeNext) || 1);
  while (used.has(`${S.settings.officePrefix}${n}`.toLowerCase())) n++;
  return n;
}
export function nextOfficeId() { return `${S.settings.officePrefix}${nextOfficeNum()}`; }
export async function savePatient(p) {
  const isNew = !p.id;
  if (isNew) {
    p.id = uid('P');
    p.createdAt = nowLocal();
    if (!p.officeId) { const n = nextOfficeNum(); p.officeId = `${S.settings.officePrefix}${n}`; await saveSettings({ officeNext: n + 1 }); }
  }
  await DB.put('patients', p); // stamps updatedAt + version
  S.patients.set(p.id, p);
  return p;
}
export function searchPatients(q, limit = 60) {
  const all = [...S.patients.values()];
  q = q.trim();
  if (!q) return [];
  // a typed or pasted phone number: only digits, spaces, + - ( ); "+91 98…" or "098…" match the 10-digit number
  const isPhone = /^[\d\s()+-]+$/.test(q);
  let digits = isPhone ? q.replace(/\D/g, '') : '';
  if (digits.length > 10) digits = digits.slice(-10);
  const nq = norm(q);
  // only punctuation typed ("." "-" "/"): nothing to match, rather than every patient
  if (!nq && digits.length < 3) return [];
  const out = [];
  for (const p of all) {
    let s = 0;
    if ((p.officeId || '').toLowerCase() === q.toLowerCase()) s = 4;
    else if (digits.length >= 3 && [p.mobile, p.mobile2].some((m) => String(m || '').replace(/\D/g, '').includes(digits))) s = 3;
    else {
      const n = norm(p.name);
      if (n.startsWith(nq)) s = 3; else if (n.includes(' ' + nq)) s = 2; else if (n.includes(nq)) s = 1;
      else if ((p.officeId || '').toLowerCase().includes(q.toLowerCase())) s = 1;
    }
    if (s) out.push([s, p]);
  }
  out.sort((a, b) => b[0] - a[0] || (b[1].lastVisit || '').localeCompare(a[1].lastVisit || ''));
  return out.slice(0, limit).map((x) => x[1]);
}

// Current pregnancy, worked out from the obstetric history.
export function pregInfo(p) {
  if (!p) return null;
  const o = p.obstetric || {};
  const cur = o.current || {};
  const pr = (o.pregnancies || []).filter((x) => x.Type === 'Pregnant' && !x['End Pregnancy'] && !x['Pregnancy End Date']).pop();
  if (!pr) return null;
  const eddUsg = pr['EDD by USG'] || cur['EDD by USG'] || '';
  // a pregnancy dated by USG alone (LMP not known) is dated back from the USG EDD
  const lmp = cur.LMP || pr['Pregnancy Start Date'] || pr.LMP || lmpFromEdd(eddUsg);
  if (!lmp) return null;
  const lmpKnown = !!(cur.LMP || pr['Pregnancy Start Date'] || pr.LMP);
  const edd = lmpKnown ? eddFromLmp(lmp) : eddUsg; // worked out from the LMP every time; saved EDDs can be stale
  const ref = eddUsg || edd;
  if (daysBetween(ref, ymd()) > 30) return null; // delivered or lost to follow-up
  return { lmp, lmpKnown, edd, eddUsg, ga: gaOn(lmp), gaUsg: eddUsg ? gaOn(addDays(eddUsg, -280)) : '', g: pr.n };
}
// Marked pregnant, but the dates don't give a current pregnancy (EDD long past, a mistyped year, no dates):
// the chart says so instead of the pregnancy silently vanishing.
export function pregProblem(p) {
  const pr = (p?.obstetric?.pregnancies || []).filter((x) => x.Type === 'Pregnant' && !x['End Pregnancy'] && !x['Pregnancy End Date']).pop();
  if (!pr || pregInfo(p)) return '';
  const lmp = p.obstetric?.current?.LMP || pr['Pregnancy Start Date'] || pr.LMP;
  if (!lmp && !pr['EDD by USG']) return 'Marked pregnant, but there is no LMP or EDD by USG.';
  // only a recent EDD is flagged (a mistyped year, an outcome not yet recorded); pregnancies left open years
  // ago in the old app are history, and warning on hundreds of old charts would only be noise
  if (daysBetween(pr['EDD by USG'] || eddFromLmp(lmp), ymd()) > 365) return '';
  return `Marked pregnant, but the EDD (${fmtDL(pr['EDD by USG'] || eddFromLmp(lmp))}) is more than a month past. Record the outcome, or check the year of the LMP.`;
}
// Checks for the obstetric editor: returns a problem with an LMP / USG EDD, or ''.
export function checkPregDates(lmp, eddUsg) {
  const t = ymd();
  if (lmp && lmp > t) return 'The LMP is in the future.';
  if (lmp && daysBetween(lmp, t) > 44 * 7) return `The LMP is ${Math.floor(daysBetween(lmp, t) / 7)} weeks ago. Is the year right?`;
  if (eddUsg && daysBetween(eddUsg, t) > 30) return 'The EDD by USG is more than a month past.';
  if (eddUsg && daysBetween(t, eddUsg) > 300) return 'The EDD by USG is more than 10 months away.';
  return '';
}

// ---------- visits & related ----------
export async function visitsOf(pid) { const v = await DB.byIndex('visits', 'patientId', pid); return v.sort((a, b) => (b.date || '').localeCompare(a.date || '')); }
let _allVisits = null;
export async function allVisits() { return (_allVisits ||= DB.all('visits')); }
export const invalidateVisits = () => { _allVisits = null; };
export async function saveVisit(v) {
  v.updatedAt = nowLocal();
  _allVisits = null;
  await DB.put('visits', v);
  const p = S.patients.get(v.patientId);
  if (p) {
    const vs = await DB.byIndex('visits', 'patientId', p.id);
    p.visitCount = vs.length;
    p.lastVisit = vs.map((x) => x.date).sort().pop();
    await DB.put('patients', p);
  }
  learnFromVisit(v);
  return v;
}

// ---------- learning: every term used is remembered and ranked higher next time ----------
function bump(kind, name, n = 1) { const k = norm(name); if (!k) return; (S.usage[kind] ||= {})[k] = (S.usage[kind][k] || 0) + n; }
function learnFromVisit(v) {
  const add = (kind, item) => { if (!item?.n || item.id) return; const l = (S.learned[kind] ||= []); if (!l.some((x) => norm(x.n) === norm(item.n))) l.push(item); };
  for (const x of v.complaints || []) { bump('symptoms', x.n); add('symptoms', { n: x.n }); }
  for (const x of v.findings || []) { bump('findings', x.n); add('findings', { n: x.n, f: 1 }); }
  for (const x of v.diagnosis || []) { bump('diagnoses', x.n); add('diagnoses', { n: x.n }); }
  for (const x of v.meds || []) {
    bump('meds', x.n); add('meds', { n: x.n, cat: x.cat, comp: x.comp });
    S.lastDose[norm(x.n)] = { q: x.q, qt: x.qt, f: x.f, sch: x.sch, t: x.t, d: x.d, dt: x.dt, note: x.note };
  }
  for (const x of v.tests || []) { bump('tests', x.n); add('tests', { n: x.n, type: x.type }); }
  for (const x of v.advice || []) { bump('advice', x); add('advice', { n: x }); }
  for (const x of v.procedures || []) { bump('procedures', x.n); add('procedures', { n: x.n }); }
  DB.kvSet('usage', S.usage); DB.kvSet('lastDose', S.lastDose); DB.put('lib', { key: 'learned', items: S.learned });
}
export async function forgetLearned(kind, name) {
  S.learned[kind] = (S.learned[kind] || []).filter((x) => x.n !== name);
  delete (S.usage[kind] || {})[norm(name)];
  await DB.put('lib', { key: 'learned', items: S.learned }); await DB.kvSet('usage', S.usage);
}
export async function saveTemplates() { await DB.put('lib', { key: 'templates', items: S.templates }); }

// ---------- library search ----------
const kindLib = { symptoms: 'symptoms', findings: 'symptoms', diagnoses: 'diagnoses', meds: 'medicines', tests: 'tests', advice: 'advice', procedures: 'procedures' };
export function libItems(kind) {
  const base = S.clinicLib?.[kindLib[kind]] || [];
  let items = kind === 'symptoms' ? base.filter((x) => !x.f) : kind === 'findings' ? base.filter((x) => x.f) : base;
  const u = S.usage[kind] || {};
  const seen = new Set(items.map((x) => norm(x.n)));
  const extra = (S.learned[kind] || []).filter((x) => !seen.has(norm(x.n)));
  return items.concat(extra).map((x) => ({ ...x, score: (x.c || 0) + 3 * (u[norm(x.n)] || 0) }));
}
const cache = {};
export function ranked(kind) {
  const k = kind + ':' + libGen + ':' + Object.keys(S.usage[kind] || {}).length + ':' + (S.learned[kind] || []).length;
  if (cache[kind]?.k !== k) cache[kind] = { k, list: libItems(kind).sort((a, b) => b.score - a.score) };
  return cache[kind].list;
}
export function frequent(kind, n = 24) { return ranked(kind).filter((x) => x.score > 0).slice(0, n); }
export function searchLib(kind, q, limit = 30) {
  const nq = norm(q);
  if (!nq) return [];
  const words = nq.split(' ');
  const out = [];
  for (const x of ranked(kind)) {
    const n = norm(x.n) + (x.comp ? ' | ' + norm(x.comp) : '');
    let s = 0;
    if (n.startsWith(nq)) s = 4; else if (n.includes(' ' + nq)) s = 3; else if (words.every((w) => n.includes(w))) s = 2;
    if (s) { out.push([s * 1e6 + x.score, x]); }
    if (out.length > 4000) break;
  }
  out.sort((a, b) => b[0] - a[0]);
  let res = out.slice(0, limit).map((x) => x[1]);
  // top up from MC-database lists
  if (res.length < limit) {
    const mc = kind === 'symptoms' ? S.mc.complaints : kind === 'tests' ? S.mc.tests : kind === 'advice' ? S.mc.advice : null;
    if (mc) {
      const have = new Set(res.map((x) => norm(x.n)));
      for (const n of mc) { const nn = norm(n); if (!have.has(nn) && (nn.startsWith(nq) || nn.includes(' ' + nq))) { res.push({ n, mc: 1 }); if (res.length >= limit) break; } }
    }
  }
  return res;
}
export function libById(kind, id) { return (S.clinicLib?.[kindLib[kind]] || []).find((x) => x.id === id); }
let symIndex;
export function symptomDef(name, id) {
  if (!S.clinicLib) return null;
  if (!symIndex) { symIndex = new Map(); for (const s of S.clinicLib.symptoms) { symIndex.set(s.id, s); symIndex.set('n:' + norm(s.n), s); } }
  return (id && symIndex.get(id)) || symIndex.get('n:' + norm(name)) || null;
}
// MC-database medicine shards (Indian brands with composition), loaded on demand per first letter.
const shards = {};
export function mcMeds(q) {
  const c = norm(q)[0];
  const k = c && /[a-z]/.test(c) ? c : '0';
  shards[k] ||= fetch(`data/meds/${k}.json`).then((r) => r.json()).catch(() => ({ g: [], m: [] }));
  return shards[k].then((s) => {
    const nq = norm(q), out = [];
    for (const [n, gi] of s.m) { if (norm(n).startsWith(nq)) { out.push({ n, comp: s.g[gi], mc: 1, cat: guessCat(n) }); if (out.length >= 25) break; } }
    return out;
  });
}
export function guessCat(n) {
  const m = String(n).toLowerCase().match(/\b(tablet|tab|capsule|cap|syrup|syp|injection|inj|infusion|suspension|drops?|cream|gel|ointment|sachet|powder|pessary|suppository|lotion|spray|soap|vaginal)\b/);
  const map = { tab: 'Tablet', tablet: 'Tablet', cap: 'Capsule', capsule: 'Capsule', syp: 'Syrup', syrup: 'Syrup', suspension: 'Syrup', inj: 'Injection', injection: 'Injection', infusion: 'Injection', drop: 'Drops', drops: 'Drops', cream: 'Cream', gel: 'Gel', ointment: 'Ointment', sachet: 'Sachet', powder: 'Powder', pessary: 'Pessary', suppository: 'Suppository', lotion: 'Lotion', spray: 'Spray', vaginal: 'Vaginal' };
  return m ? map[m[1]] : '';
}
export const CAT_PREFIX = { Tablet: 'TAB', Capsule: 'CAP', Syrup: 'SYP', Injection: 'INJ', Drops: 'DRP', Cream: 'CRM', Gel: 'GEL', Ointment: 'OINT', Sachet: 'SAC', Powder: 'POW', Pessary: 'PESS', Suppository: 'SUPP', Lotion: 'LOT', Spray: 'SPR', Soap: 'SOAP', Vaginal: 'VAG', 'Vaginal Tablet': 'V-TAB', 'Vaginal Gel': 'V-GEL' };
export const catPrefix = (c) => CAT_PREFIX[c] || (c ? c.slice(0, 4).toUpperCase() : '');
export function defaultDose(med) {
  const ld = S.lastDose[norm(med.n)];
  if (ld) return { ...ld };
  if (med.dose) return { ...med.dose };
  const cat = med.cat || '';
  const qt = { Tablet: 'tablet', Capsule: 'capsule', Syrup: 'ml', Injection: 'ampule', Sachet: 'sachet', Powder: 'scoop', Drops: 'drops', Pessary: 'pessary', Suppository: 'suppository' }[cat] || '';
  return { q: qt ? '1' : '', qt, f: 'Once a day', t: S.settings.defTiming, d: S.settings.defDur, dt: S.settings.defDurT };
}

// ---------- import / backup ----------
export async function importData(obj, onStep = () => {}) {
  if (obj?.format !== 'evhc-emr') throw new Error('This file is not a ClinicMate import or backup file.');
  const stores = ['patients', 'visits', 'vitals', 'labs', 'vaccinations', 'certificates', 'attachments', 'bills'];
  const mock = obj.source === 'mock';
  if (mock) {
    // test data: move every date so the file always looks current, and never touch real settings or a real library
    const shift = daysBetween(obj.baseDate, ymd());
    const fix = (o) => { for (const [k, v] of Object.entries(o)) { if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) o[k] = addDays(v.slice(0, 10), shift) + v.slice(10); else if (v && typeof v === 'object') fix(v); } };
    for (const s of stores) (obj[s] || []).forEach(fix);
    delete obj.settings;
    if (S.clinicLib && !S.clinicLib.__mock) delete obj.library; else if (obj.library) obj.library.__mock = true;
  }
  const counts = {};
  for (const s of stores) {
    const arr = obj[s] || [];
    counts[s] = arr.length;
    if (!arr.length) continue;
    // keep anything already on this device that was changed more recently (an older backup must not undo newer work)
    const have = new Map((await DB.all(s, { withDeleted: true })).map((r) => [r.id, r]));
    const newer = (a, b) => stampOf(a) > stampOf(b);
    const keep = arr.filter((r) => { const old = have.get(r.id); return !old || !newer(old, r); });
    onStep(`Saving ${s}…`, 0, keep.length);
    await DB.putMany(s, keep, (n) => onStep(`Saving ${s}…`, n, keep.length));
  }
  if (obj.library) { onStep('Saving clinical library…'); await DB.put('lib', { key: 'clinic', items: obj.library }); }
  if (obj.learned) await DB.put('lib', { key: 'learned', items: { ...S.learned, ...obj.learned } });
  if (obj.templates) await DB.put('lib', { key: 'templates', items: uniqBy([...(S.templates || []), ...obj.templates], 'id') });
  if (obj.usage) await DB.kvSet('usage', mergeCounts(S.usage, obj.usage));
  if (obj.lastDose) await DB.kvSet('lastDose', { ...obj.lastDose, ...S.lastDose });
  if (obj.queue) for (const [k, v] of Object.entries(obj.queue)) await DB.kvSet(k, v);
  // settings: backups restore everything; an import from the old app only fills blanks
  const cur = (await DB.kvGet('settings', {})) || {};
  let next;
  if (obj.source === 'backup') {
    // the passcode and the backup reminder belong to this device, not to the backup
    const { lockOn, lockMins, pinOff, lastBackup, ...rest } = obj.settings || {};
    next = { ...cur, ...rest };
  }
  else {
    next = { ...cur };
    for (const [k, v] of Object.entries(obj.settings || {})) if (k === 'officeNext' ? (cur.officeNext || 1) < v : !cur[k]) next[k] = v;
    if (obj.library?.vaccines?.length && !cur.vaccines) next.vaccines = mergeVaccines(obj.library.vaccines);
  }
  await DB.kvSet('settings', next);
  // recompute visit counts / last visit for patients
  onStep('Indexing patients…');
  const vis = await DB.all('visits');
  const agg = {};
  for (const v of vis) { const a = (agg[v.patientId] ||= { n: 0, last: '' }); a.n++; if ((v.date || '') > a.last) a.last = v.date; }
  const pts = await DB.all('patients');
  for (const p of pts) { const a = agg[p.id]; p.visitCount = a?.n || 0; p.lastVisit = a?.last || p.lastVisit || ''; }
  await DB.putMany('patients', pts);
  await load();
  symIndex = null; _allVisits = null;
  return counts;
}
// updatedAt is ISO (UTC) on newer records and local time on older ones; compare as times
function stampOf(r) { const u = r?.updatedAt; if (!u) return 0; const t = Date.parse(u); return isNaN(t) ? 0 : t; }
function uniqBy(arr, k) { const m = new Map(); for (const x of arr) m.set(x[k], x); return [...m.values()]; }
function mergeCounts(a, b) { const o = structuredClone(a || {}); for (const [k, m] of Object.entries(b || {})) { o[k] ||= {}; for (const [n, c] of Object.entries(m)) o[k][n] = Math.max(o[k][n] || 0, c); } return o; }
function mergeVaccines(list) {
  const out = DEFAULT_VACCINES.slice();
  for (const v of list) if (!out.some((x) => norm(x.n) === norm(v.n))) out.push({ id: v.id, n: v.n, group: v.group, brands: v.brands || [] });
  return out;
}
export async function buildBackup() {
  const o = { format: 'evhc-emr', version: 1, source: 'backup', builtAt: nowLocal(), settings: S.settings };
  for (const s of DB.PATIENT_STORES) o[s] = await DB.all(s, { withDeleted: true }); // deletions travel too
  o.library = S.clinicLib; o.learned = S.learned; o.templates = S.templates; o.usage = S.usage; o.lastDose = S.lastDose;
  o.queue = Object.fromEntries((await DB.all('kv')).filter((x) => x.key.startsWith('queue:')).map((x) => [x.key, x.value]));
  return o;
}
export async function downloadBackup() {
  const o = await buildBackup();
  const blob = await gzip(JSON.stringify(o));
  const name = `clinicmate-backup-${ymd()}.json.gz`;
  download(name, blob);
  await saveSettings({ lastBackup: ymd() });
  return { name, blob };
}
// Remove everything that came from the mock data file (ids start with MOCK_).
export async function removeMock() {
  let n = 0;
  for (const s of DB.PATIENT_STORES) {
    for (const r of await DB.all(s, { withDeleted: true })) if (String(r.id).startsWith('MOCK_') || String(r.patientId || '').startsWith('MOCK_')) { await DB.hardDel(s, r.id); n++; }
  }
  if (S.clinicLib?.__mock) await DB.hardDel('lib', 'clinic');
  for (const r of await DB.all('kv')) if (r.key.startsWith('draft:MOCK_') || r.key.startsWith('carry:MOCK_')) await DB.hardDel('kv', r.key);
  _allVisits = null; symIndex = null;
  await load();
  return n;
}
export async function wipeAll() {
  // the passcode stays: removing the data must not also unlock the device
  const pin = await DB.kvGet('pin');
  const { lockOn, lockMins, pinOff } = S.settings;
  for (const s of Object.keys(DB.STORES)) await DB.clear(s);
  if (pin) await DB.kvSet('pin', pin);
  await DB.kvSet('settings', { lockOn, lockMins, pinOff });
  _allVisits = null; symIndex = null;
  await load();
}
export const counts = async () => Object.fromEntries(await Promise.all(DB.PATIENT_STORES.map(async (s) => [s, await DB.count(s)])));
export { uniq };
