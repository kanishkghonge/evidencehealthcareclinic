// FHIR R4 export: turns the records on this device into FHIR resources (see FHIR.md for the mapping).
// Phase 1 of the server plan: a download, and a push of MOCK test patients to a test server.
// Nothing here runs unless the user asks for it.
import * as DB from './db.js';
import { S, pregInfo } from './state.js';
import { symText, dxText, doseText, durText } from './rx.js';

const SYS = {
  office: 'urn:clinicmate:office-id',
  loinc: 'http://loinc.org',
  ucum: 'http://unitsofmeasure.org',
  snomed: 'http://snomed.info/sct',
  obsCat: 'http://terminology.hl7.org/CodeSystem/observation-category',
  condCat: 'http://terminology.hl7.org/CodeSystem/condition-category',
  condClin: 'http://terminology.hl7.org/CodeSystem/condition-clinical',
  actCode: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
  recStatus: 'http://terminology.hl7.org/CodeSystem/immunization-recommendation-status',
};

// FHIR ids: letters, digits, '-' and '.', at most 64 characters. Older ids with '_' are mapped here.
export function fid(...parts) {
  const s = parts.join('-').replace(/[^A-Za-z0-9\-.]/g, '-').replace(/-+/g, '-');
  if (s.length <= 64) return s;
  let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return s.slice(0, 55) + '-' + h.toString(36);
}
const ref = (type, id) => ({ reference: `${type}/${id}` });
const cc = (text, coding) => ({ ...(coding ? { coding: [coding] } : {}), text });
const loinc = (code, display) => ({ system: SYS.loinc, code, display });
const num = (v) => { const s = String(v ?? '').trim(); return /^-?\d+(\.\d+)?$/.test(s) ? +s : null; };

// '2026-12-03T10:00' (local) -> '2026-12-03T10:00:00+05:30'; a date alone stays a date
function dt(s) {
  if (!s) return undefined;
  if (/Z$|[+-]\d\d:\d\d$/.test(s)) return s; // already has a zone
  if (s.length <= 10) return s.slice(0, 10);
  const d = new Date(s.slice(0, 16));
  if (isNaN(d)) return s.slice(0, 10);
  const off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-', a = Math.abs(off);
  return `${s.slice(0, 16)}:00${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}
// an instant needs a time and a zone: a date alone becomes midnight local time
const instant = (s) => (!s ? undefined : /Z$|[+-]\d\d:\d\d$/.test(s) ? s : dt(s.length <= 10 ? s.slice(0, 10) + 'T00:00' : s));
// meta.lastUpdated / versionId are set by the server; our own version travels as a tag for reference
const meta = (r) => (r?.version ? { tag: [{ system: 'urn:clinicmate:version', code: String(r.version) }] } : undefined);

// ---------- the doctor (Practitioner) ----------
// The test push always uses a placeholder, so the real doctor's details never go to a test server.
const DOC_ID = 'clinicmate-doctor';
const docRef = () => ref('Practitioner', DOC_ID);
function practitioner({ test = false } = {}) {
  const st = S.settings;
  return { resourceType: 'Practitioner', id: DOC_ID, name: [{ text: test ? 'Test Doctor' : st.name || 'Doctor' }],
    identifier: !test && st.reg ? [{ system: 'urn:clinicmate:registration', value: st.reg }] : undefined,
    qualification: !test && st.qual ? [{ code: cc(st.qual) }] : undefined,
    telecom: !test && st.phone ? [{ system: 'phone', value: st.phone }] : undefined };
}

// ---------- resources ----------
function patient(p) {
  const [given, ...rest] = String(p.name || '').trim().split(/\s+/);
  const r = {
    resourceType: 'Patient', id: fid(p.id), meta: meta(p),
    identifier: p.officeId ? [{ system: SYS.office, value: p.officeId }] : undefined,
    name: [{ text: p.name, ...(rest.length ? { family: rest.join(' '), given: [given] } : { given: given ? [given] : undefined }) }],
    telecom: [p.mobile && { system: 'phone', value: p.mobile, use: 'mobile' }, p.mobile2 && { system: 'phone', value: p.mobile2 }, p.email && { system: 'email', value: p.email }].filter(Boolean),
    gender: { Female: 'female', Male: 'male', Other: 'other' }[p.sex] || 'unknown',
    // an age typed in years is not a birth date; only a real date of birth is sent
    birthDate: p.dob && !+p.dobEstimated ? p.dob.slice(0, 10) : undefined,
    address: p.address ? [{ text: p.address }] : undefined,
    contact: p.relative ? [{ name: { text: p.relative } }] : undefined,
  };
  if (!r.telecom.length) delete r.telecom;
  return r;
}
function obs(id, pid, code, value, { cat = 'exam', date, enc, unit, ucum, note, components } = {}) {
  const r = { resourceType: 'Observation', id, status: 'final', category: [cc(cat, { system: SYS.obsCat, code: cat })], code, subject: ref('Patient', pid), encounter: enc ? ref('Encounter', enc) : undefined, effectiveDateTime: dt(date), performer: [docRef()] };
  if (components) r.component = components;
  else if (value != null && value !== '') {
    const n = num(value);
    if (n != null && (unit || ucum)) r.valueQuantity = { value: n, unit: unit || ucum, ...(ucum ? { system: SYS.ucum, code: ucum } : {}) };
    else if (n != null && !unit) r.valueQuantity = { value: n };
    else r.valueString = String(value);
  }
  if (note) r.note = [{ text: note }];
  return r;
}
const VITALS = {
  weight: ['29463-7', 'Body weight', 'kg'], height: ['8302-2', 'Body height', 'cm'], bmi: ['39156-5', 'Body mass index (BMI) [Ratio]', 'kg/m2'],
  pulse: ['8867-4', 'Heart rate', '/min'], temp: ['8310-5', 'Body temperature', '[degF]'], spo2: ['59408-5', 'Oxygen saturation in Arterial blood by Pulse oximetry', '%'],
  rbs: ['2339-0', 'Glucose [Mass/volume] in Blood', 'mg/dL'], fundal: ['11881-0', 'Uterus Fundal height by Tape measure', 'cm'],
};
function vitalObs(pid, date, vals, enc, idBase) {
  const out = [];
  if (vals.sys || vals.dia) {
    const comp = [['sys', '8480-6', 'Systolic blood pressure'], ['dia', '8462-4', 'Diastolic blood pressure']].filter(([k]) => num(vals[k]) != null)
      .map(([k, c, d]) => ({ code: cc(d, loinc(c, d)), valueQuantity: { value: num(vals[k]), unit: 'mmHg', system: SYS.ucum, code: 'mm[Hg]' } }));
    if (comp.length) out.push(obs(fid(idBase, 'bp'), pid, cc('Blood pressure panel', loinc('85354-9', 'Blood pressure panel with all children optional')), null, { cat: 'vital-signs', date, enc, components: comp }));
  }
  for (const [k, [code, disp, ucum]] of Object.entries(VITALS)) {
    if (vals[k] == null || vals[k] === '') continue;
    out.push(obs(fid(idBase, k), pid, cc(disp, loinc(code, disp)), vals[k], { cat: 'vital-signs', date, enc, ucum }));
  }
  return out;
}
// pregnancy: status, LMP, EDD, gravida / para (LOINC); the rest as text-coded observations
const PREG_KEYS = ['status', 'lmp', 'edd', 'edd-usg'];
function pregnancyObs(p) {
  const out = [], pid = fid(p.id), pi = pregInfo(p), g = p.obstetric?.gpale || {};
  const base = fid(p.id, 'preg');
  const when = p.updatedAt ? instant(p.updatedAt) : new Date().toISOString();
  if (pi) {
    out.push(obs(fid(base, 'status'), pid, cc('Pregnancy status', loinc('82810-3', 'Pregnancy status')), null, { date: when, cat: 'social-history' }));
    out[out.length - 1].valueCodeableConcept = cc('Pregnant', { system: SYS.snomed, code: '77386006', display: 'Pregnant' });
    if (pi.lmpKnown) { const o = obs(fid(base, 'lmp'), pid, cc('Last menstrual period start date', loinc('8665-2', 'Last menstrual period start date')), null, { date: when, cat: 'exam' }); o.valueDateTime = pi.lmp; out.push(o); }
    if (pi.lmpKnown) { const o = obs(fid(base, 'edd'), pid, cc('Delivery date Estimated', loinc('11778-8', 'Delivery date Estimated')), null, { date: when, cat: 'exam' }); o.valueDateTime = pi.edd; out.push(o); }
    if (pi.eddUsg) { const o = obs(fid(base, 'edd-usg'), pid, cc('Estimated delivery date by ultrasound'), null, { date: when, cat: 'imaging' }); o.valueDateTime = pi.eddUsg; out.push(o); }
  }
  const counts = [['G', '11996-6', '[#] Pregnancies'], ['P', '11977-6', '[#] Parity'], ['A', null, 'Abortions (count)'], ['L', null, 'Living children (count)'], ['E', null, 'Ectopic pregnancies (count)']];
  for (const [k, code, disp] of counts) {
    if (g[k] === undefined || g[k] === '' || num(g[k]) == null) continue;
    const o = obs(fid(base, k), pid, cc(disp, code ? loinc(code, disp) : undefined), null, { date: when, cat: 'social-history' });
    o.valueInteger = Math.round(num(g[k])); out.push(o);
  }
  // pregnancy facts that no longer hold (delivered, LMP not known) are removed from the server
  const have = new Set(out.map((o) => o.id));
  const gone = PREG_KEYS.map((k) => fid(base, k)).filter((id) => !have.has(id)).map((id) => ['Observation', id]);
  return { out, gone };
}
function visitResources(v, p) {
  const pid = fid(p.id), enc = fid(v.id), when = dt(v.date), out = [];
  const past = (v.date || '').slice(0, 10) < new Date().toISOString().slice(0, 10);
  out.push({ resourceType: 'Encounter', id: enc, meta: meta(v), status: 'finished', class: { system: SYS.actCode, code: 'AMB', display: 'ambulatory' }, subject: ref('Patient', pid), participant: [{ individual: docRef() }], period: { start: when } });
  (v.complaints || []).forEach((x, i) => out.push({ resourceType: 'Condition', id: fid(v.id, 'c', i), clinicalStatus: cc('Active', { system: SYS.condClin, code: 'active' }), category: [cc('Problem list item', { system: SYS.condCat, code: 'problem-list-item' })], code: cc(x.n), subject: ref('Patient', pid), encounter: ref('Encounter', enc), recordedDate: when, note: symText(x) !== x.n ? [{ text: symText(x) }] : undefined }));
  (v.diagnosis || []).forEach((x, i) => out.push({ resourceType: 'Condition', id: fid(v.id, 'dx', i), clinicalStatus: cc('Active', { system: SYS.condClin, code: 'active' }), category: [cc('Encounter diagnosis', { system: SYS.condCat, code: 'encounter-diagnosis' })], code: cc(x.n), subject: ref('Patient', pid), encounter: ref('Encounter', enc), recordedDate: when, note: x.note ? [{ text: dxText(x) }] : undefined }));
  (v.findings || []).forEach((x, i) => out.push(obs(fid(v.id, 'f', i), pid, cc(x.g ? `${x.g}: ${x.n}` : x.n), symText(x) !== x.n ? symText(x).slice(x.n.length).replace(/^ \(|\)$/g, '') : 'Present', { cat: 'exam', date: v.date, enc })));
  (v.meds || []).forEach((m, i) => {
    const days = num(m.d), unit = { Days: 'd', Weeks: 'wk', Months: 'mo', Years: 'a' }[m.dt];
    out.push({ resourceType: 'MedicationRequest', id: fid(v.id, 'm', i), status: past ? 'completed' : 'active', intent: 'order', medicationCodeableConcept: cc([m.cat, m.n].filter(Boolean).join(' ')), subject: ref('Patient', pid), encounter: ref('Encounter', enc), authoredOn: when, requester: docRef(),
      note: m.comp ? [{ text: `Composition: ${m.comp}` }] : undefined,
      dosageInstruction: [{ text: [doseText(m), durText(m) && `for ${durText(m)}`, m.note].filter(Boolean).join(', ') || undefined,
        ...(m.t ? { additionalInstruction: [cc(m.t)] } : {}),
        ...(days != null && unit ? { timing: { repeat: { boundsDuration: { value: days, unit: m.dt.toLowerCase(), system: SYS.ucum, code: unit } } } } : {}),
        ...(num(m.q) != null ? { doseAndRate: [{ doseQuantity: { value: num(m.q), ...(m.qt ? { unit: m.qt } : {}) } }] } : {}) }] });
  });
  (v.tests || []).forEach((t, i) => out.push({ resourceType: 'ServiceRequest', id: fid(v.id, 't', i), status: past ? 'completed' : 'active', intent: 'order', category: t.type ? [cc(t.type)] : undefined, code: cc(t.n), subject: ref('Patient', pid), encounter: ref('Encounter', enc), authoredOn: when, requester: docRef(), occurrenceDateTime: t.on || undefined }));
  (v.procedures || []).forEach((x, i) => out.push({ resourceType: 'ServiceRequest', id: fid(v.id, 'pr', i), status: past ? 'completed' : 'active', intent: 'order', category: [cc('Procedure')], code: cc(x.n), subject: ref('Patient', pid), encounter: ref('Encounter', enc), authoredOn: when, requester: docRef(), note: x.params?.length ? [{ text: x.params.map(([a, b]) => `${a}: ${b}`).join(', ') }] : undefined }));
  (v.refer || []).forEach((r, i) => out.push({ resourceType: 'ServiceRequest', id: fid(v.id, 'ref', i), status: past ? 'completed' : 'active', intent: 'order', category: [cc('Referral', { system: SYS.snomed, code: '3457005', display: 'Patient referral' })], code: cc(['Referral', r.spec].filter(Boolean).join(': ')), subject: ref('Patient', pid), encounter: ref('Encounter', enc), authoredOn: when, requester: docRef(), note: [r.n && { text: `To: ${r.n}` }, r.note && { text: r.note }].filter(Boolean) }));
  // instructions, diet / exercise plans and the printed Rx note; the private note stays on the device
  const advice = [...(v.advice || []), ...(v.plans || []).map((pl) => `${pl.n}: ${(pl.items || []).map(([a, b]) => `${a} ${b}`).join('; ')}`)];
  if (advice.length || v.rxNote) out.push({ resourceType: 'CarePlan', id: fid(v.id, 'plan'), status: past ? 'completed' : 'active', intent: 'plan', subject: ref('Patient', pid), encounter: ref('Encounter', enc), created: when, description: advice.join('\n') || undefined, note: v.rxNote ? [{ text: v.rxNote }] : undefined });
  // "proposed": a follow-up has a day but no booked time (other statuses need a start time)
  if (v.followUp?.date) out.push({ resourceType: 'Appointment', id: fid(v.id, 'fu'), status: 'proposed', description: v.followUp.note || 'Follow-up visit', requestedPeriod: [{ start: v.followUp.date, end: v.followUp.date }], participant: [{ actor: ref('Patient', pid), status: 'needs-action' }] });
  if (v.vitals && Object.keys(v.vitals).length) out.push(...vitalObs(pid, v.date, v.vitals, enc, fid(v.id, 'vs')));
  return out;
}
const drId = (pid, date, test) => fid('dr', pid, date, test);
function labResources(labs, pid) {
  const out = [], groups = {};
  for (const l of labs) (groups[`${l.test || l.param}|${l.date}`] ||= []).push(l);
  for (const [k, rows] of Object.entries(groups)) {
    const [test, date] = k.split('|');
    const obsList = rows.map((l) => {
      const o = obs(fid(l.id), pid, cc(l.param || l.test), l.v, { cat: 'laboratory', date: l.date, enc: l.visitId ? fid(l.visitId) : undefined, unit: l.unit || undefined, note: l.note || undefined });
      if (l.range) o.referenceRange = [{ text: l.range }];
      o.meta = meta(l); return o;
    });
    out.push(...obsList, { resourceType: 'DiagnosticReport', id: drId(pid, date, test), status: 'final', category: [cc('Laboratory', { system: 'http://terminology.hl7.org/CodeSystem/v2-0074', code: 'LAB' })], code: cc(test), subject: ref('Patient', pid), effectiveDateTime: date, result: obsList.map((o) => ref('Observation', o.id)) });
  }
  return out;
}
function vaccineResources(v, pid) {
  if (v.given) return [{ resourceType: 'Immunization', id: fid(v.id), meta: meta(v), status: 'completed', vaccineCode: cc(v.brand ? `${v.n} (${v.brand})` : v.n), patient: ref('Patient', pid), occurrenceDateTime: v.given, performer: [{ actor: docRef() }], note: v.note ? [{ text: v.note }] : undefined }];
  if (v.due) return [{ resourceType: 'ImmunizationRecommendation', id: fid(v.id), meta: meta(v), patient: ref('Patient', pid), date: instant(v.updatedAt || v.due), recommendation: [{ vaccineCode: [cc(v.n)], forecastStatus: cc('Due', { system: SYS.recStatus, code: 'due' }), dateCriterion: [{ code: cc('Date vaccine due', loinc('30980-7', 'Date vaccine due')), value: v.due }], description: v.note || undefined }] }];
  return [];
}
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
function docResource(id, pid, title, contentType, data, date, kind) {
  return { resourceType: 'DocumentReference', id, status: 'current', type: cc(kind), description: title, subject: ref('Patient', pid), author: [docRef()], date: instant(date), content: [{ attachment: { contentType, data, title, creation: dt(date) } }] };
}
function billResource(b, pid) {
  const money = (value) => ({ value: +value || 0, currency: 'INR' });
  const pays = b.payments || (b.paid ? [{ date: b.date, amt: b.paid, mode: b.mode }] : []);
  return { resourceType: 'Invoice', id: fid(b.id), meta: meta(b), identifier: [{ system: 'urn:clinicmate:receipt', value: b.no }], status: b.status === 'cancelled' ? 'cancelled' : (b.total - b.paid <= 0 ? 'balanced' : 'issued'), cancelledReason: b.status === 'cancelled' ? b.cancelReason || 'Cancelled' : undefined, subject: ref('Patient', pid), date: dt(b.date),
    lineItem: b.items.map((it, i) => ({ sequence: i + 1, chargeItemCodeableConcept: cc(it.n), priceComponent: [{ type: 'base', factor: it.qty, amount: money(it.p * it.qty) }] })),
    totalPriceComponent: b.discount ? [{ type: 'discount', amount: money(b.discount) }] : undefined,
    totalNet: money(b.total), totalGross: money(b.total),
    note: [...pays.map((x) => ({ text: `Paid ₹${x.amt} by ${x.mode} on ${x.date}` })), ...(b.note ? [{ text: b.note }] : [])] };
}

// ---------- narrative ----------
const xesc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function summary(r) {
  const val = r.valueQuantity ? `${r.valueQuantity.value} ${r.valueQuantity.unit || ''}` : r.valueString ?? r.valueDateTime ?? r.valueInteger ?? r.valueCodeableConcept?.text ?? (r.component || []).map((c) => c.valueQuantity?.value).join('/');
  switch (r.resourceType) {
    case 'Patient': return `${r.name?.[0]?.text || ''}${r.identifier ? ` (${r.identifier[0].value})` : ''}`;
    case 'Practitioner': return r.name?.[0]?.text;
    case 'Encounter': return `Clinic visit ${r.period?.start?.slice(0, 10) || ''}`;
    case 'Observation': return `${r.code?.text}: ${val ?? ''}`;
    case 'Condition': return r.code?.text;
    case 'MedicationRequest': return `${r.medicationCodeableConcept?.text}${r.dosageInstruction?.[0]?.text ? ` — ${r.dosageInstruction[0].text}` : ''}`;
    case 'ServiceRequest': return `${r.code?.text}${r.occurrenceDateTime ? ` on ${r.occurrenceDateTime}` : ''}`;
    case 'CarePlan': return r.description || r.note?.[0]?.text;
    case 'Appointment': return `${r.description} on ${r.requestedPeriod?.[0]?.start}`;
    case 'DiagnosticReport': return `${r.code?.text} ${r.effectiveDateTime || ''}`;
    case 'Immunization': return `${r.vaccineCode?.text} given ${r.occurrenceDateTime}`;
    case 'ImmunizationRecommendation': return `${r.recommendation?.[0]?.vaccineCode?.[0]?.text} due ${r.recommendation?.[0]?.dateCriterion?.[0]?.value}`;
    case 'DocumentReference': return r.description;
    case 'Invoice': return `Receipt ${r.identifier?.[0]?.value}: ₹${r.totalGross?.value} (${r.status})`;
    default: return r.resourceType;
  }
}
const narrate = (r) => ({ ...r, text: { status: 'generated', div: `<div xmlns="http://www.w3.org/1999/xhtml">${xesc(summary(r) || r.resourceType)}</div>` } });

// ---------- bundles ----------
// FHIR allows no empty values: undefined fields, empty strings, empty arrays and empty objects are dropped
function strip(o) {
  if (Array.isArray(o)) { const a = o.map(strip).filter((x) => x !== undefined); return a.length ? a : undefined; }
  if (o && typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) { const x = strip(v); if (x !== undefined) r[k] = x; } return Object.keys(r).length ? r : undefined; }
  return o === '' || o === null ? undefined : o;
}
// All resources for the given patients; deleted records become DELETE entries so a server removes them too.
const STORES = ['patients', 'visits', 'vitals', 'labs', 'vaccinations', 'certificates', 'attachments', 'bills'];
// every store read once (with deleted records); bundles are then cut from this in memory
async function loadAll() { return Object.fromEntries(await Promise.all(STORES.map(async (s) => [s, await DB.all(s, { withDeleted: true })]))); }
export async function buildResources(patientIds, { test = false, data } = {}) {
  const want = patientIds ? new Set(patientIds) : null;
  const pick = (r) => !want || want.has(r.patientId ?? r.id);
  data ||= await loadAll();
  const [pts, visits, vitals, labs, vacs, certs, atts, bills] = STORES.map((s) => data[s].filter(pick));
  const put = [practitioner({ test })], del = [];
  const byP = (arr) => { const m = {}; for (const r of arr) (m[r.patientId] ||= []).push(r); return m; };
  const V = byP(visits), VT = byP(vitals), L = byP(labs), VA = byP(vacs), C = byP(certs), A = byP(atts), B = byP(bills);
  for (const p of pts) {
    if (p.deleted) { del.push(['Patient', fid(p.id)]); continue; }
    const pid = fid(p.id);
    const preg = pregnancyObs(p);
    put.push(patient(p), ...preg.out); del.push(...preg.gone);
    // a deleted visit takes everything made from it (diagnoses, medicines…) with it, so nothing on the
    // server is left pointing at the deleted Encounter
    for (const v of V[p.id] || []) { if (v.deleted) del.push(...visitResources(v, p).map((r) => [r.resourceType, r.id])); else put.push(...visitResources(v, p)); }
    // vitals recorded outside a visit's own vitals (imported rows), one observation set per date
    const seen = new Set((V[p.id] || []).filter((v) => !v.deleted && v.vitals).map((v) => v.date.slice(0, 10)));
    const byDate = {}; for (const r of VT[p.id] || []) if (!r.deleted && !seen.has(r.date)) (byDate[r.date] ||= {})[r.k] = r.v;
    for (const [d, vals] of Object.entries(byDate)) put.push(...vitalObs(pid, d, vals, null, fid(p.id, 'vt', d)));
    for (const l of L[p.id] || []) if (l.deleted) del.push(['Observation', fid(l.id)]);
    const liveLabs = (L[p.id] || []).filter((l) => !l.deleted);
    put.push(...labResources(liveLabs, pid));
    // a report whose results were all deleted goes too
    const liveKeys = new Set(liveLabs.map((l) => `${l.test || l.param}|${l.date}`));
    for (const l of L[p.id] || []) { const k = `${l.test || l.param}|${l.date}`; if (l.deleted && !liveKeys.has(k)) { liveKeys.add(k); del.push(['DiagnosticReport', drId(pid, l.date, l.test || l.param)]); } }
    // a dose is a recommendation while due and an Immunization once given: the other kind is removed
    for (const v of VA[p.id] || []) {
      if (v.deleted) { del.push(['Immunization', fid(v.id)], ['ImmunizationRecommendation', fid(v.id)]); continue; }
      const rs = vaccineResources(v, pid); put.push(...rs);
      del.push([rs[0]?.resourceType === 'Immunization' ? 'ImmunizationRecommendation' : 'Immunization', fid(v.id)]);
    }
    for (const c of C[p.id] || []) if (!c.deleted) put.push(docResource(fid(c.id), pid, c.title, 'text/html', b64(c.html || ''), c.date, 'Certificate'));
    for (const a of A[p.id] || []) { if (a.deleted) del.push(['DocumentReference', fid(a.id)]); else if (a.data) put.push(docResource(fid(a.id), pid, a.name || a.kind, a.mime, a.data, a.date, a.kind || 'Document')); }
    for (const b of B[p.id] || []) if (!b.deleted) put.push(billResource(b, pid));
  }
  return { put: put.map((r) => strip(narrate(r))), del };
}
export function transaction(put, del = []) {
  return { resourceType: 'Bundle', type: 'transaction', entry: [
    ...put.map((r) => ({ fullUrl: `${r.resourceType}/${r.id}`, resource: r, request: { method: 'PUT', url: `${r.resourceType}/${r.id}` } })),
    ...[...new Set(del.map(([t, id]) => `${t}/${id}`))].map((url) => ({ request: { method: 'DELETE', url } })),
  ] };
}
// one bundle per group of patients, so a large practice does not make one enormous request
export async function buildBundles(patientIds, perBundle = 25, opts = {}) {
  const data = await loadAll();
  const ids = patientIds || data.patients.map((p) => p.id);
  // group each store by patient once, so cutting a bundle doesn't scan every record again
  const by = Object.fromEntries(STORES.map((s) => { const m = new Map(); for (const r of data[s]) { const k = s === 'patients' ? r.id : r.patientId; (m.get(k) || m.set(k, []).get(k)).push(r); } return [s, m]; }));
  const out = [];
  for (let i = 0; i < ids.length; i += perBundle) {
    const chunk = ids.slice(i, i + perBundle);
    const part = Object.fromEntries(STORES.map((s) => [s, chunk.flatMap((id) => by[s].get(id) || [])]));
    const { put, del } = await buildResources(chunk, { ...opts, data: part });
    out.push(transaction(put, del));
  }
  return out;
}
// The whole device as one FHIR R4 file (a transaction bundle a server can load in one go).
export async function exportFile() {
  const { put, del } = await buildResources(null);
  return { resourceType: 'Bundle', type: 'transaction', timestamp: new Date().toISOString(), entry: transaction(put, del).entry };
}
// Test push: only MOCK_ patients can be sent, so real patient data never leaves the device this way.
export async function pushMockToServer(base, onStep = () => {}) {
  base = base.replace(/\/+$/, '');
  const ids = (await DB.all('patients', { withDeleted: true })).map((p) => p.id).filter((id) => id.startsWith('MOCK_'));
  if (!ids.length) throw new Error('There are no mock patients to send. Load mock data first.');
  const bundles = await buildBundles(ids, 10, { test: true }), results = [];
  for (let i = 0; i < bundles.length; i++) {
    onStep(`Sending ${i + 1} of ${bundles.length}…`);
    const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/fhir+json', Accept: 'application/fhir+json' }, body: JSON.stringify(bundles[i]) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const msg = (body.issue || []).map((x) => x.diagnostics).join(' | ') || res.statusText; throw Object.assign(new Error(`Bundle ${i + 1}: HTTP ${res.status} ${msg}`), { body, bundle: bundles[i] }); }
    results.push(body);
  }
  return { patients: ids.length, bundles: bundles.length, entries: results.reduce((a, r) => a + (r.entry?.length || 0), 0) };
}
