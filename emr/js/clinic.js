// Clinic workspace: patient list + queue on the left, the patient chart on the right.
import * as DB from './db.js';
import { S, searchPatients, visitsOf, saveVisit, pregInfo, pregProblem, saveSettings, saveTemplates, allVisits, invalidateVisits } from './state.js';
import { $, $$, esc, ymd, nowLocal, fmtD, fmtDN, fmtDL, fmtT, relDay, age, initials, avColor, gpalHtml, gaOn, daysBetween, addDays, toast, modal, confirmBox, promptBox, debounce, uid, money, waLink, fileToDataURL, shrinkImage } from './util.js';
import { go } from './main.js';
import { symText, dxText, doseText, durText, rxHtml, rxText, printDoc, obstetricLines, certHtml, receiptHtml, vitalsText, paperStyle } from './rx.js';
import { patientForm, historyEditor, obstetricEditor, menstrualEditor, labEditor } from './panels.js';

let state = { tab: null, q: '', pid: null, collapsed: false };

export async function renderClinic(app, pid) {
  state.pid = pid;
  state.tab ||= S.settings.listTab === 'all' ? 'all' : 'today';
  app.innerHTML = `<div class="clinic ${state.collapsed ? 'collapsed' : ''} ${pid ? 'has-pt' : ''}">
    <aside class="plist">
      <div class="plist-top"><button class="circle red" data-go="#/" title="Exit clinic">⏏</button>
        <div class="search grow" style="margin:0"><input id="p-q" placeholder="Find patient" title="Search by name, mobile number or office ID" value="${esc(state.q)}" autocomplete="off"></div>
        <button class="circle green" id="p-add" title="Add patient">＋</button></div>
      <div class="plist-body" id="p-list"></div>
      <div class="plist-tabs"><button data-tab="today">Today's queue</button><button data-tab="all">All patients</button></div>
    </aside>
    <main class="pmain" id="p-main"></main></div>`;
  const q = $('#p-q');
  q.oninput = debounce(() => { state.q = q.value; drawList(); }, 120);
  q.onkeydown = (e) => { if (e.key === 'Enter') { const first = $('#p-list .pitem'); if (first) first.click(); } };
  $('#p-add').onclick = () => patientForm(null, (p) => { state.q = ''; go(`#/clinic/${encodeURIComponent(p.id)}`); });
  $$('.plist-tabs button').forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; state.q = ''; q.value = ''; drawList(); }));
  await drawList();
  await drawPatient();
  if (!pid) setTimeout(() => q.focus(), 30);
}

// a reception entry arrived: refresh the list if it is on screen
window.addEventListener('emr:intake', () => { if ($('#p-list')) drawList(); });

async function queueToday() { return (await DB.kvGet('queue:' + ymd(), [])) || []; }
export async function checkIn(pid) {
  const k = 'queue:' + ymd();
  const qq = (await DB.kvGet(k, [])) || [];
  if (!qq.some((x) => x.pid === pid)) qq.push({ pid, t: nowLocal() });
  await DB.kvSet(k, qq);
}

async function drawList() {
  const box = $('#p-list');
  if (!box) return;
  $$('.plist-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab && !state.q.trim()));
  const item = (p, sub = '', right = '') => `<div class="pitem ${p.id === state.pid ? 'on' : ''}" data-pid="${esc(p.id)}"><div class="av" style="background:${avColor(p.name)}">${esc(initials(p.name))}</div><div class="grow"><div class="nm ellip">${esc(p.name)}</div><div class="sub">${esc((p.sex || 'F')[0])}${p.dob ? ', ' + esc(age(p.dob)) : ''} · ${esc(p.officeId || '')}${sub ? ' · ' + sub : ''}</div></div>${right}</div>`;
  let html = '';
  if (state.q.trim()) {
    const res = searchPatients(state.q);
    html = `<div class="qhead">${res.length} found</div>` + (res.map((p) => item(p, esc(p.mobile || ''))).join('') || `<div class="empty">No patient found.<br><button class="btn sm primary" style="margin-top:8px" id="p-add2">Add “${esc(state.q)}”</button></div>`);
  } else if (state.tab === 'today') {
    const today = ymd();
    const qq = await queueToday();
    const seen = (await allVisits()).filter((v) => (v.date || '').startsWith(today));
    const seenIds = new Set(seen.map((v) => v.patientId));
    const waiting = qq.filter((x) => !seenIds.has(x.pid) && S.patients.get(x.pid));
    html += `<div class="qhead">Waiting (${waiting.length})</div>` + (waiting.map((x) => item(S.patients.get(x.pid), `in ${fmtT(x.t)}`, '<span class="badge amber">Waiting</span>')).join('') || '<div class="empty small">Use “Check in” on a patient to add them here.</div>');
    const seenPts = [...new Set(seen.sort((a, b) => b.date.localeCompare(a.date)).map((v) => v.patientId))].map((id) => S.patients.get(id)).filter(Boolean);
    html += `<div class="qhead">Seen today (${seenPts.length})</div>` + seenPts.map((p) => item(p, '', '<span class="badge green">Seen</span>')).join('');
    // yesterday, as the old app showed
    const y = addDays(today, -1);
    const yPts = [...new Set((await allVisits()).filter((v) => (v.date || '').startsWith(y)).map((v) => v.patientId))].map((id) => S.patients.get(id)).filter(Boolean);
    if (yPts.length) html += `<div class="qhead">Yesterday (${yPts.length})</div>` + yPts.map((p) => item(p)).join('');
  } else {
    const all = [...S.patients.values()].sort((a, b) => (b.lastVisit || b.createdAt || '').localeCompare(a.lastVisit || a.createdAt || ''));
    const lim = state.allLimit || 150;
    html = `<div class="qhead">${all.length} patients · by last visit</div>` + all.slice(0, lim).map((p) => item(p, p.lastVisit ? fmtD(p.lastVisit) : '')).join('') + (all.length > lim ? `<div class="empty"><button class="btn sm" id="p-more">Show more</button></div>` : '');
  }
  box.innerHTML = html;
  box.onclick = (e) => {
    const it = e.target.closest('.pitem');
    if (it) go(`#/clinic/${encodeURIComponent(it.dataset.pid)}`);
    if (e.target.id === 'p-more') { state.allLimit = (state.allLimit || 150) + 300; drawList(); }
    if (e.target.id === 'p-add2') patientForm(null, (p) => { state.q = ''; go(`#/clinic/${encodeURIComponent(p.id)}`); });
  };
  const add2 = $('#p-add2');
  if (add2 && /^\d{10}$/.test(state.q.trim())) add2.textContent = 'Add new patient';
}

// ---------- patient chart ----------
async function drawPatient() {
  const main = $('#p-main');
  const p = S.patients.get(state.pid);
  if (!p) {
    main.innerHTML = `<div class="empty" style="padding-top:22vh"><div style="font-size:3rem">🩺</div><h2>Select a patient</h2><p>Search on the left, or pick from today's queue.</p>${S.patients.size ? '' : '<p><a href="#/settings/data">Import your patient data</a> to see your patients here.</p>'}</div>`;
    return;
  }
  const [visits, vitals, labs, vacs, certs, bills, atts] = await Promise.all([
    visitsOf(p.id), DB.byIndex('vitals', 'patientId', p.id), DB.byIndex('labs', 'patientId', p.id), DB.byIndex('vaccinations', 'patientId', p.id),
    DB.byIndex('certificates', 'patientId', p.id), DB.byIndex('bills', 'patientId', p.id), DB.byIndex('attachments', 'patientId', p.id)]);
  const ctx = { p, visits, vitals, labs, vacs, certs, bills, atts };
  const qq = await queueToday();
  const inQueue = qq.some((x) => x.pid === p.id);
  const preg = pregInfo(p);
  const g = p.obstetric?.gpale || {};
  main.innerHTML = `
  <div class="phead"><button class="icon-btn" id="p-coll" title="Show / hide list" style="font-size:1.4rem;color:var(--blue)">☰</button>
    <div class="av lg" style="background:${avColor(p.name)}">${esc(initials(p.name))}</div>
    <div class="grow"><div class="nm">${esc(p.name)} ${(p.flags || []).map((f) => `<span class="badge red">${esc(f)}</span>`).join(' ')}</div>
      <div class="muted">${esc(p.sex || 'Female')}${p.dob ? ', ' + esc(age(p.dob)) + (p.dobEstimated ? '' : '') : ''} &nbsp; <b style="color:var(--ink2)">${esc(p.officeId || '')}</b> &nbsp; ${esc(p.mobile || '')}${p.relative ? ' · ' + esc(p.relative) : ''}</div></div>
    <button class="btn sm ${inQueue ? 'ghost' : ''}" id="p-checkin">${inQueue ? '✓ Checked in' : 'Check in'}</button>
    <button class="btn sm ghost" id="p-edit">Edit</button>
    ${p.mobile ? `<a class="btn sm wa" href="${waLink(p.mobile, '', S.settings.cc)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>
  <div class="actions">
    <button class="btn primary" data-go="#/consult/${encodeURIComponent(p.id)}">New Consult</button>
    <button class="btn" id="a-fu" ${visits.length ? '' : 'disabled'}>Follow Up</button>
    <button class="btn" id="a-vac">Vaccination</button>
    <button class="btn" id="a-cert">Certificate</button>
    <button class="btn" id="a-bill">Add Bill/Payment</button>
    <button class="btn" id="a-lab">Add Reports</button>
  </div>
  <div class="pcols"><div>
    <div class="card"><div class="card-h"><h2>Medical History</h2><div class="right"><button class="btn sm ghost" id="e-hist">Edit</button></div></div>
      ${histBlock(p)}
      <div style="border-top:1px solid var(--line);margin:12px -16px 0;padding:12px 16px 0"><div class="card-h"><h3>Obstetric History</h3><div class="right"><button class="btn sm ghost" id="e-obs">Edit</button></div></div>
        <div class="gpal">${['G', 'P', 'A', 'L'].map((k) => `<span>${k}<sub>${esc(g[k] || 0)}</sub></span>`).join('')}${+g.E ? `<span>E<sub>${esc(g.E)}</sub></span>` : ''}</div>
        ${obstetricLines(p).map((l) => `<div style="margin-left:8px">${esc(l)}</div>`).join('')}
        ${pregProblem(p) ? `<div class="banner" style="margin-top:8px">⚠ ${esc(pregProblem(p))}</div>` : ''}</div>
      <div style="border-top:1px solid var(--line);margin:12px -16px 0;padding:12px 16px 0"><div class="card-h"><h3>Menstrual History</h3><div class="right"><button class="btn sm ghost" id="e-men">Edit</button></div></div>
        ${menBlock(p)}</div>
    </div>
    ${preg ? ancCard(ctx, preg) : ''}
    ${vitalsCard(vitals)}
    ${labsCard(labs)}
    ${vacCard(vacs)}
    ${certs.length ? `<div class="card"><div class="card-h"><h2>Certificates</h2></div>${certs.sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((c) => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><span class="grow">${esc(c.title)} <span class="muted small">${fmtD(c.date)}</span></span><button class="btn sm ghost" data-cert="${esc(c.id)}">Print</button></div>`).join('')}</div>` : ''}
    ${bills.length ? `<div class="card"><div class="card-h"><h2>Bills</h2><span class="right muted small">Total ${money(bills.filter((b) => b.status !== 'cancelled').reduce((a, b) => a + (+b.paid || 0), 0))} paid</span></div>${bills.sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((b) => { const off = b.status === 'cancelled'; const due = off ? 0 : b.total - b.paid; return `<div class="row wrap" style="padding:6px 0;border-bottom:1px solid var(--line)${off ? ';opacity:.55' : ''}"><span class="grow" ${off ? 'style="text-decoration:line-through"' : ''}>${esc(b.no)} · ${fmtD(b.date)} · ${esc(b.items.map((i) => i.n).join(', '))}</span><b>${money(b.total)}</b>${off ? '<span class="badge gray">Cancelled</span>' : due > 0 ? `<span class="badge red">Due ${money(due)}</span>` : ''}${!off && due > 0 ? `<button class="btn sm" data-pay="${esc(b.id)}">Record payment</button>` : ''}<button class="btn sm ghost" data-bill="${esc(b.id)}">Print</button>${off ? '' : `<button class="icon-btn" data-billx="${esc(b.id)}" title="Cancel this bill">✕</button>`}</div>`; }).join('')}</div>` : ''}
    <div class="card"><div class="card-h"><h2>Photos &amp; documents</h2><div class="right"><label class="btn sm ghost">+ Add<input type="file" id="att-file" accept="image/*,application/pdf" hidden></label></div></div>
      ${atts.length ? `<div class="row wrap">${atts.map((a) => a.data && a.mime === 'application/pdf' ? `<div class="img-slot" data-att="${esc(a.id)}" style="width:110px;height:110px;cursor:pointer;flex-direction:column;text-align:center;padding:6px" title="${esc(fmtD(a.date))}"><b style="font-size:1.6rem">PDF</b><span class="tiny ellip" style="max-width:100px">${esc(a.name || '')}</span></div>` : a.data ? `<img src="data:${a.mime};base64,${a.data}" data-att="${esc(a.id)}" style="width:110px;height:110px;object-fit:cover;border-radius:8px;cursor:pointer" title="${esc(fmtD(a.date))}">` : `<div class="img-slot" style="width:110px;height:110px" title="This photo was stored on the old app's servers and never downloaded to the iPad">not on iPad</div>`).join('')}</div>` : '<div class="empty small">No photos.</div>'}</div>
  </div>
  <div id="rx-col">${visits.length ? '' : '<div class="card empty">No prescriptions yet. Start with <b>New Consult</b>.</div>'}</div></div>`;
  drawRxCards(ctx);
  $$('.anc', main).forEach((t) => { const sc = t.closest('.tscroll'); if (sc) sc.scrollLeft = sc.scrollWidth; });
  // wire up
  $('#p-coll').onclick = () => { state.collapsed = !state.collapsed; $('.clinic').classList.toggle('collapsed', state.collapsed); if (innerWidth <= 720) go('#/clinic'); };
  $('#p-edit').onclick = () => patientForm(p, async () => { await drawList(); redraw(); }); // the list shows the new name too
  $('#p-checkin').onclick = async () => {
    const k = 'queue:' + ymd();
    let list = (await DB.kvGet(k, [])) || [];
    if (inQueue) list = list.filter((x) => x.pid !== p.id); else list.push({ pid: p.id, t: nowLocal() });
    await DB.kvSet(k, list); await drawList(); redraw();
  };
  $('#e-hist').onclick = () => historyEditor(p, redraw);
  $('#e-obs').onclick = () => obstetricEditor(p, redraw);
  $('#e-men').onclick = () => menstrualEditor(p, redraw);
  $('#a-fu').onclick = () => followUpModal(p, visits[0]);
  $('#a-vac').onclick = () => vaccinationModal(p, vacs, redraw);
  $('#a-cert').onclick = () => certificateModal(p, redraw);
  $('#a-bill').onclick = () => billModal(p, null, redraw);
  $('#a-lab').onclick = () => labEditor(p, redraw);
  main.querySelectorAll('[data-cert]').forEach((b) => (b.onclick = () => printDoc(certHtml(certs.find((c) => c.id === b.dataset.cert), p))));
  main.querySelectorAll('[data-bill]').forEach((b) => (b.onclick = () => printDoc(receiptHtml(bills.find((c) => c.id === b.dataset.bill), p))));
  main.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => paymentModal(bills.find((c) => c.id === b.dataset.pay), redraw)));
  main.querySelectorAll('[data-billx]').forEach((b) => (b.onclick = () => cancelBill(bills.find((c) => c.id === b.dataset.billx), redraw)));
  main.querySelectorAll('[data-att]').forEach((im) => (im.onclick = () => { const a = atts.find((x) => x.id === im.dataset.att); if (a.mime === 'application/pdf') return openPdf(a); modal({ title: `Photo · ${fmtDL((a.date || '').slice(0, 10))}`, size: 'wide', body: `<img src="${im.src}" style="max-width:100%;display:block;margin:auto">`, foot: `<button class="btn danger" data-delatt>Delete</button>`, onMount: (el, close) => { $('[data-delatt]', el).onclick = async () => { if (await confirmBox('Delete this photo?', 'Delete', true)) { await DB.del('attachments', a.id); close(); redraw(); } }; } }); }));
  $('#att-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    e.target.value = ''; // the same file can be picked again
    if (await addAttachment(p.id, f)) redraw();
  };
  $$('[data-addlab]', main).forEach((b) => (b.onclick = () => labEditor(p, redraw)));
  $$('[data-lab-del]', main).forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this result?', 'Delete', true)) { await DB.del('labs', b.dataset.labDel); redraw(); } }));
}
const redraw = () => drawPatient();

function histBlock(p) {
  const rows = [['Allergies', p.allergies], ['Medical', p.medicalHistory], ['Surgical', p.surgicalHistory], ['Family', p.familyHistory], ['Medication', p.longTermMeds], ['Personal', p.personalHistory], ['Notes', p.notes], ['Blood group', p.bloodGroup]].filter((r) => r[1]);
  return rows.length ? `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '<div class="empty" style="padding:8px">Add medical history</div>';
}
function menBlock(p) {
  const m = p.menstrual || {};
  const keys = Object.entries(m).filter(([k]) => !['lmp', 'lmpHistory'].includes(k));
  if (!m.lmp && !keys.length) return '<div class="muted small" style="margin-left:8px">Not recorded</div>';
  return `<dl class="kv" style="margin-left:8px">${m.lmp ? `<dt>LMP</dt><dd>${fmtDL(m.lmp)} <span class="muted small">(${daysBetween(m.lmp, ymd())} days ago)</span></dd>` : ''}${keys.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}

// ---------- ANC chart (one column per antenatal visit) ----------
export function ancRows(ctx, lmp) {
  const vitByDate = {};
  for (const r of ctx.vitals) (vitByDate[r.date] ||= {})[r.k] = r.v;
  const find = (v, ...names) => { const f = (v.findings || []).concat(v.complaints || []).find((x) => names.some((n) => x.n.toLowerCase() === n)); return f ? (f.h || []).map((h) => h[1]).join(', ') || f.note || '✓' : ''; };
  const usgFor = (d) => ctx.labs.filter((l) => l.date === d && /scan|usg|ultra|sono|doppler/i.test(l.test || '')).map((l) => `${l.param}: ${l.v}`).join('; ');
  return ctx.visits.filter((v) => v.date && v.date.slice(0, 10) >= lmp).sort((a, b) => a.date.localeCompare(b.date)).map((v) => {
    const d = v.date.slice(0, 10), vt = { ...(vitByDate[d] || {}), ...(v.vitals || {}) };
    return { d, ga: gaOn(lmp, d) || v.gynae?.ga || '', bp: vt.sys || vt.dia ? `${vt.sys || '-'}/${vt.dia || '-'}` : '', wt: vt.weight || '',
      ut: find(v, 'p/a uterus'), fh: vt.fundal || find(v, 'fundal height'), fetus: find(v, 'fetus', 'fetus present'), pres: find(v, 'fetal presentation', 'presentation'),
      fhr: find(v, 'fetal heart rate', 'fhr'), mov: find(v, 'fetal movement', 'fetal movements'), usg: usgFor(d) || v.ancUsg || '' };
  });
}
function ancCard(ctx, preg) {
  const rows = ancRows(ctx, preg.lmp);
  const L = [['GA', 'ga', 'weeks'], ['BP', 'bp', 'mmHg'], ['Weight', 'wt', 'kg'], ['P/A Uterus', 'ut'], ['Fundal Ht.', 'fh', 'cm'], ['Fetus present', 'fetus'], ['Fetal Presentation', 'pres'], ['Fetal Heart Rate', 'fhr'], ['Fetal Movement', 'mov'], ['USG', 'usg']];
  return `<div class="card"><div class="card-h"><h2>🤰 Pregnancy</h2><span class="badge">${esc(preg.ga || '')}</span></div>
    <dl class="kv" style="margin-bottom:10px"><dt>LMP</dt><dd>${fmtDL(preg.lmp)}${preg.lmpKnown ? '' : ' <span class="muted small">(not known; dated back from the USG EDD)</span>'}</dd><dt>${preg.lmpKnown ? 'EDD (LMP)' : 'EDD'}</dt><dd><b>${fmtDL(preg.edd)}</b> · ${daysBetween(ymd(), preg.edd) >= 0 ? `${daysBetween(ymd(), preg.edd)} days to go` : `<span class="badge red">${-daysBetween(ymd(), preg.edd)} days past EDD</span>`}</dd>${preg.eddUsg && preg.lmpKnown ? `<dt>EDD (USG)</dt><dd><b>${fmtDL(preg.eddUsg)}</b> · GA ${esc(preg.gaUsg)}</dd>` : ''}</dl>
    ${rows.length ? `<div class="tscroll"><table class="t anc"><tbody>${L.map(([lab, k, u]) => `<tr><td>${lab}${u ? ` <span class="muted tiny">${u}</span>` : ''}</td>${rows.map((r) => `<td>${k === 'ga' ? `<b>${esc(r.ga)}</b><div class="tiny muted">${fmtD(r.d)}</div>` : esc(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty small">The ANC chart fills in from each antenatal visit.</div>'}</div>`;
}
function vitalsCard(vitals) {
  if (!vitals.length) return '';
  const byDate = {};
  for (const r of vitals) (byDate[r.date] ||= {})[r.k] = r.v;
  const dates = Object.keys(byDate).sort().reverse().slice(0, 8);
  const keys = [['weight', 'Weight', 'kg'], ['sys', 'BP', 'mmHg'], ['bmi', 'BMI', ''], ['pulse', 'Pulse', '/min'], ['height', 'Height', 'cm'], ['fundal', 'Fundal ht', 'cm'], ['temp', 'Temp', '°F'], ['spo2', 'SpO2', '%'], ['rbs', 'RBS', 'mg/dl']].filter(([k]) => dates.some((d) => byDate[d][k]));
  return `<div class="card"><div class="card-h"><h2>Vitals</h2></div><div class="tscroll"><table class="t"><thead><tr><th>Date</th>${keys.map(([, l, u]) => `<th>${l} <span class="tiny muted">${u}</span></th>`).join('')}</tr></thead><tbody>${dates.map((d) => `<tr><td class="nowrap">${fmtD(d)}</td>${keys.map(([k]) => `<td>${esc(k === 'sys' ? (byDate[d].sys ? `${byDate[d].sys}/${byDate[d].dia || '-'}` : '') : byDate[d][k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}
function labsCard(labs) {
  const groups = {};
  for (const l of labs) (groups[(l.test || l.param) + '|' + l.date] ||= []).push(l);
  const keys = Object.keys(groups).sort((a, b) => b.split('|')[1].localeCompare(a.split('|')[1]));
  return `<div class="card"><div class="card-h"><h2>Investigation reports</h2><div class="right"><button class="btn sm ghost" data-addlab>+ Add</button></div></div>
    ${keys.length ? keys.slice(0, 30).map((k) => { const [t, d] = k.split('|'); return `<details style="border-bottom:1px solid var(--line);padding:6px 0"><summary style="cursor:pointer"><b>${esc(t)}</b> <span class="muted small">${fmtD(d)}</span> <span class="small">${esc(groups[k].slice(0, 3).map((l) => `${l.param}: ${l.v}`).join(', '))}${groups[k].length > 3 ? '…' : ''}</span></summary>
      <table class="t" style="margin-top:6px">${groups[k].map((l) => `<tr><td>${esc(l.param)}</td><td><b>${esc(l.v)}</b> ${esc(l.unit || '')}</td><td class="muted small">${esc(l.range || '')}</td><td><button class="icon-btn" data-lab-del="${esc(l.id)}" title="Delete">🗑</button></td></tr>`).join('')}</table></details>`; }).join('') + (keys.length > 30 ? `<p class="muted small">${keys.length - 30} older reports not shown.</p>` : '')
    : '<div class="empty small">No investigation results.</div>'}</div>`;
}
function vacCard(vacs) {
  if (!vacs.length) return `<div class="card"><div class="card-h"><h2>Vaccinations</h2></div><div class="empty small" style="color:var(--blue)">No vaccination records found.</div></div>`;
  return `<div class="card"><div class="card-h"><h2>Vaccinations</h2></div><table class="t"><thead><tr><th>Vaccine</th><th>Due</th><th>Given</th><th>Brand</th></tr></thead><tbody>${vacs.sort((a, b) => (a.given || a.due || '').localeCompare(b.given || b.due || '')).map((v) => `<tr><td>${esc(v.n)}</td><td>${v.due ? fmtD(v.due) : ''}</td><td>${v.given ? `<span class="badge green">${fmtD(v.given)}</span>` : v.due && v.due < ymd() ? '<span class="badge red">Overdue</span>' : ''}</td><td>${esc(v.brand || '')}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- prescription cards ----------
function rxCardBody(v) {
  const P = (t, s) => (s ? `<p><b>${t}:</b> ${s}</p>` : '');
  const L = (t, arr) => (arr?.length ? `<p><b>${t}:</b></p><ul>${arr.map((x) => `<li>${x}</li>`).join('')}</ul>` : '');
  return [
    P('Symptoms', esc((v.complaints || []).map(symText).join(', '))),
    v.findings?.length ? `<p><b>Findings:</b><br>${v.findings.map((x) => esc(symText(x))).join('<br>')}</p>` : '',
    P('Diagnosis', esc((v.diagnosis || []).map(dxText).join(', '))),
    L('Medicines', (v.meds || []).map((m) => `${m.cat ? `<span class="muted tiny">${esc(m.cat.toUpperCase())}</span> ` : ''}<b>${esc(m.n)}</b> — ${esc(doseText(m))}${durText(m) ? ' × ' + esc(durText(m)) : ''}${m.note ? ` <i>(${esc(m.note)})</i>` : ''}`)),
    P('Advised Investigations', esc((v.tests || []).map((t) => t.n).join(', '))),
    L('Advised Procedures', (v.procedures || []).map((x) => esc(x.n))),
    L('Instructions', (v.advice || []).map(esc)),
    v.plans?.length ? P('Plan', esc(v.plans.map((x) => x.n).join(', '))) : '',
    v.followUp?.date || v.followUp?.note ? P('Follow up', `${v.followUp.date ? fmtDL(v.followUp.date) : ''} ${esc(v.followUp.note || '')}`) : '',
    v.privateNote ? `<p class="muted small"><b>Private note:</b> ${esc(v.privateNote)}</p>` : '',
  ].join('');
}
// Past prescriptions as a slideshow: one card at a time, newest first. Swipe (touch or trackpad),
// the ‹ › buttons or the ← → keys move between them. Older cards are added as you get near the end.
const RX_BATCH = 15;
function rxCardHtml(v, i, n) {
  return `<div class="rxcard" data-v="${i}">
    <div class="rxcard-h"><div class="rx">℞</div><div class="grow"><div style="font-weight:700;font-size:1.15rem">${fmtD(v.date)}</div><div class="muted small">${relDay(v.date) || fmtT(v.date)}${v.src === 'import' ? ' · imported' : ''}</div></div>
      <span class="muted small">${i + 1} of ${n}</span></div>
    <div class="rxcard-b">${rxCardBody(v) || '<span class="muted">Empty visit</span>'}</div>
    <div class="rxcard-f"><button class="btn sm" data-a="print">🖨 Print</button><button class="btn sm wa" data-a="wa">WhatsApp</button><button class="btn sm ghost" data-a="edit">✎ Edit</button><button class="btn sm ghost" data-a="repeat">↻ Repeat</button><button class="btn sm ghost" data-a="tmpl">Save as template</button><button class="btn sm ghost right" data-a="del" title="Delete">🗑</button></div></div>`;
}
let rxGo = null; // moves the slideshow on screen, for the arrow keys
document.addEventListener('keydown', (e) => {
  if (!rxGo || !$('#rx-track') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]') || $('#modal-root').children.length || document.body.classList.contains('is-locked')) return;
  e.preventDefault(); rxGo(e.key === 'ArrowRight' ? 1 : -1);
});
function drawRxCards(ctx) {
  const col = $('#rx-col');
  rxGo = null;
  if (!ctx.visits.length) return;
  const n = ctx.visits.length;
  let shown = Math.min(n, RX_BATCH), at = 0;
  col.innerHTML = `<div class="rxshow">
    <div class="rxnav"><button class="icon-btn" data-nav="-1" title="Newer (←)" aria-label="Newer prescription">‹</button>
      <div class="grow"><b>Prescriptions</b> <span class="muted small" id="rx-pos"></span><div class="rxdots" id="rx-dots"></div></div>
      <button class="icon-btn" data-nav="1" title="Older (→)" aria-label="Older prescription">›</button></div>
    <div class="rxtrack" id="rx-track">${ctx.visits.slice(0, shown).map((v, i) => rxCardHtml(v, i, n)).join('')}</div></div>`;
  const track = $('#rx-track', col);
  const more = () => { if (shown >= n) return; const next = Math.min(n, shown + RX_BATCH); track.insertAdjacentHTML('beforeend', ctx.visits.slice(shown, next).map((v, i) => rxCardHtml(v, shown + i, n)).join('')); shown = next; };
  const show = () => {
    $('#rx-pos', col).textContent = `${at + 1} of ${n}`;
    $('[data-nav="-1"]', col).disabled = at === 0; $('[data-nav="1"]', col).disabled = at >= n - 1;
    // up to 12 dots around the current card, so a long history stays readable
    const a = Math.max(0, Math.min(at - 5, n - 12)), b = Math.min(n, a + 12);
    $('#rx-dots', col).innerHTML = Array.from({ length: b - a }, (_, k) => `<i class="${a + k === at ? 'on' : ''}" data-dot="${a + k}"></i>`).join('');
    if (at >= shown - 3) more();
  };
  // a move by button, key or dot owns the scroll until it arrives, so the half-way position of the
  // animation never resets the counter; any touch, wheel or drag hands control back to the swipe
  let target = null, targetT = 0;
  const goTo = (i) => {
    i = Math.max(0, Math.min(n - 1, i)); while (i >= shown) more();
    target = i; targetT = Date.now(); at = i; show();
    track.scrollTo({ left: i * track.clientWidth, behavior: Math.abs(track.scrollLeft / Math.max(1, track.clientWidth) - i) > 3 ? 'auto' : 'smooth' });
  };
  rxGo = (d) => goTo(at + d);
  const userTakes = () => { target = null; };
  track.addEventListener('touchstart', userTakes, { passive: true }); track.addEventListener('wheel', userTakes, { passive: true });
  // swiping moves the track; keep the counter in step once it settles
  let st; track.onscroll = () => { clearTimeout(st); st = setTimeout(() => {
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    if (target !== null) { if (i === target || Date.now() - targetT > 1500) target = null; else return; }
    if (i !== at) { at = i; show(); }
  }, 80); };
  // with a mouse: drag the card sideways (touch screens and trackpads swipe natively)
  let drag = null, dragged = false;
  track.onpointerdown = (e) => { if (e.pointerType !== 'mouse' || e.button !== 0) return; drag = { x: e.clientX, left: track.scrollLeft }; dragged = false; };
  track.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!dragged && Math.abs(dx) < 8) return;
    if (!dragged) { dragged = true; target = null; track.style.scrollSnapType = 'none'; track.setPointerCapture(e.pointerId); track.classList.add('dragging'); }
    track.scrollLeft = drag.left - dx;
  };
  const endDrag = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x; drag = null;
    if (!dragged) return;
    track.classList.remove('dragging'); track.style.scrollSnapType = '';
    const w = track.clientWidth; const from = Math.round((track.scrollLeft + dx) / w); // the card the drag started on
    goTo(Math.abs(dx) > w * 0.15 ? from + (dx < 0 ? 1 : -1) : from);
  };
  track.onpointerup = endDrag; track.onpointercancel = endDrag;
  track.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true); // a drag is not a tap on a button
  show();
  col.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]'); if (nav) { goTo(at + +nav.dataset.nav); return; }
    const dot = e.target.closest('[data-dot]'); if (dot) { goTo(+dot.dataset.dot); return; }
    const b = e.target.closest('[data-a]'); if (!b) return;
    const v = ctx.visits[+b.closest('[data-v]').dataset.v];
    const p = ctx.p;
    if (b.dataset.a === 'print') { const d = v.date.slice(0, 10); printDoc(rxHtml(v, p, { vitals: vitalsOn(ctx.vitals, d, v), labs: ctx.labs.filter((l) => l.visitId === v.id) })); }
    if (b.dataset.a === 'wa' && !p.mobile) return toast('No mobile number for this patient');
    if (b.dataset.a === 'wa') window.open(waLink(p.mobile, rxText(v, p), S.settings.cc), '_blank');
    if (b.dataset.a === 'edit') go(`#/consult/${encodeURIComponent(p.id)}/${encodeURIComponent(v.id)}`);
    if (b.dataset.a === 'repeat') followUpModal(p, v);
    if (b.dataset.a === 'tmpl') { const n = await promptBox('Template name', (v.diagnosis?.[0]?.n || v.complaints?.[0]?.n || 'My template')); if (n) { S.templates.push({ id: uid('tpl'), n, complaints: v.complaints, findings: v.findings, diagnosis: v.diagnosis, meds: v.meds, tests: v.tests, advice: v.advice, procedures: v.procedures }); await saveTemplates(); toast('Template saved'); } }
    if (b.dataset.a === 'del') { if (await confirmBox(`Delete the prescription of ${fmtDL(v.date)}? Lab results entered with it stay in the patient's file.`, 'Delete', true)) { await DB.del('visits', v.id); /* read fresh: the chart may have been drawn before results were added */ for (const r of await DB.byIndex('vitals', 'patientId', p.id)) if (r.visitId === v.id) await DB.del('vitals', r.id); for (const r of await DB.byIndex('labs', 'patientId', p.id)) if (r.visitId === v.id) await DB.put('labs', { ...r, visitId: '' }); await DB.kvDel('draft:' + v.id); invalidateVisits(); const vs = await visitsOf(p.id); p.visitCount = vs.length; p.lastVisit = vs[0]?.date || ''; await DB.put('patients', p); redraw(); } }
  };
}
export function vitalsOn(vitals, d, v) { const o = {}; for (const r of vitals) if (r.date === d) o[r.k] = r.v; return { ...o, ...(v?.vitals || {}) }; }

// ---------- follow up: choose what to carry forward from a previous Rx ----------
export function followUpModal(p, v) {
  if (!v) return;
  const parts = [['complaints', 'Symptoms & Findings', [...(v.complaints || []), ...(v.findings || [])].map((x) => x.n)], ['diagnosis', 'Diagnosis', (v.diagnosis || []).map((x) => x.n)], ['meds', 'Medicines', (v.meds || []).map((x) => x.n)], ['tests', 'Investigations', (v.tests || []).map((x) => x.n)], ['advice', 'Instructions', v.advice || []], ['procedures', 'Procedures', (v.procedures || []).map((x) => x.n)], ['rxNote', 'Notes', v.rxNote ? [v.rxNote] : []]].filter((x) => x[2].length);
  modal({
    title: 'Follow Up', body: `<h3>Select what is required for Rx</h3><p class="muted small">From the prescription of ${fmtDL(v.date)}</p>${parts.map(([k, t, arr]) => `<label class="check" style="align-items:flex-start"><input type="checkbox" data-k="${k}" checked><span><b>${t}</b><br><span class="muted">${esc(arr.join(', ') || 'none')}</span></span></label>`).join('')}`,
    foot: `<button class="btn ghost" data-x2>Close</button><button class="btn primary" data-go2>Continue</button>`,
    onMount(el, close) {
      $('[data-x2]', el).onclick = close;
      $('[data-go2]', el).onclick = async () => {
        const keep = $$('[data-k]:checked', el).map((i) => i.dataset.k);
        await DB.kvSet('carry:' + p.id, { from: v.id, keep });
        close(); go(`#/consult/${encodeURIComponent(p.id)}//carry`);
      };
    },
  });
}

// ---------- attachments (photos and PDFs) ----------
export async function addAttachment(pid, f, visitId = '') {
  const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  if (isPdf && f.size > 15e6) { toast('This PDF is over 15 MB. Please use a smaller file.'); return false; }
  const url = isPdf ? await fileToDataURL(f) : await shrinkImage(await fileToDataURL(f), 1600, 'image/jpeg');
  const [, mime, data] = url.match(/^data:([^;]+);base64,(.*)$/) || [];
  if (!data) { toast('Could not read this file'); return false; }
  await DB.put('attachments', { id: uid('att'), patientId: pid, ...(visitId ? { visitId } : {}), date: nowLocal(), mime: isPdf ? 'application/pdf' : mime, data, name: f.name, kind: isPdf ? 'Document' : 'Photo' });
  toast(isPdf ? 'PDF added' : 'Photo added');
  return true;
}
function openPdf(a) {
  const bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  modal({ title: esc(a.name || 'Document'), size: 'wide', body: `<p class="muted small">Added ${esc(fmtDL((a.date || '').slice(0, 10)))}</p><a class="btn primary" href="${url}" target="_blank" rel="noopener">Open PDF</a>`,
    foot: `<button class="btn danger" data-delatt>Delete</button>`,
    onMount: (el, close) => { $('[data-delatt]', el).onclick = async () => { if (await confirmBox('Delete this document?', 'Delete', true)) { await DB.del('attachments', a.id); close(); redraw(); } }; },
    onClose: () => setTimeout(() => URL.revokeObjectURL(url), 60000) });
}

// ---------- vaccinations: one record per dose (FHIR Immunization), so yearly flu or Tdap in each pregnancy all keep their own row ----------
function vaccinationModal(p, vacs, onSaved) {
  const list = S.settings.vaccines || [];
  const rows = vacs.slice().sort((a, b) => (a.given || a.due || '9').localeCompare(b.given || b.due || '9')).map((v) => ({ ...v }));
  const removed = [];
  const brandsOf = (r) => (list.find((x) => x.id === r.vaccineId || x.n === r.n)?.brands || []);
  const rowHtml = (r, i) => `<tr data-i="${i}"><td><b>${esc(r.n)}</b><div class="tiny muted">${esc(list.find((x) => x.id === r.vaccineId)?.group || '')}</div></td><td><input type="date" data-c="due" data-no-focus value="${esc(r.due || '')}"></td><td><div class="row"><input type="date" data-c="given" value="${esc(r.given || '')}" max="${ymd()}"><button class="btn sm ghost" data-today title="Given today">Today</button></div></td><td><input data-c="brand" list="vb${i}" value="${esc(r.brand || '')}" style="min-width:110px"><datalist id="vb${i}">${brandsOf(r).map((b) => `<option>${esc(b)}</option>`).join('')}</datalist></td><td><input data-c="note" value="${esc(r.note || '')}"></td><td><button class="icon-btn" data-rmv title="Remove this dose">🗑</button></td></tr>`;
  modal({
    title: 'Vaccination', size: 'wide',
    body: `<div class="row wrap" style="margin-bottom:10px"><select id="vx-pick" style="width:auto"><option value="">Add a dose…</option>${list.map((x, i) => `<option value="${i}">${esc(x.n)}${x.group ? ` (${esc(x.group)})` : ''}</option>`).join('')}</select><span class="muted small">Each dose is its own row. Edit the vaccine list in Settings → Vaccines.</span></div>
      <div class="tscroll"><table class="t"><thead><tr><th>Vaccine</th><th>Due date</th><th>Given on</th><th>Brand</th><th>Note</th><th></th></tr></thead><tbody id="vx-rows"></tbody></table></div>`,
    foot: `<button class="btn primary" data-save>Save</button>`,
    onMount(el, close) {
      const tb = $('#vx-rows', el);
      const sync = () => $$('tr[data-i]', tb).forEach((tr) => { const r = rows[+tr.dataset.i]; $$('[data-c]', tr).forEach((i) => (r[i.dataset.c] = i.value.trim())); });
      const draw = () => { tb.innerHTML = rows.map(rowHtml).join('') || '<tr><td colspan="6" class="muted">No vaccinations yet. Pick one above.</td></tr>'; };
      draw();
      $('#vx-pick', el).onchange = (e) => { if (e.target.value === '') return; sync(); const x = list[+e.target.value]; rows.push({ n: x.n, vaccineId: x.id }); e.target.value = ''; draw(); };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-today]'); if (t) t.previousElementSibling.value = ymd();
        const rm = e.target.closest('[data-rmv]'); if (rm) { sync(); const [r] = rows.splice(+rm.closest('tr').dataset.i, 1); if (r.id) removed.push(r.id); draw(); }
      });
      let busy = false;
      $('[data-save]', el).onclick = async () => {
        if (busy) return; busy = true;
        sync();
        const late = rows.find((r) => r.given && r.given > ymd());
        if (late) { busy = false; return toast(`${late.n}: the date given is in the future`); }
        const before = Object.fromEntries(vacs.map((v) => [v.id, v]));
        const same = (r) => { const o = before[r.id]; return o && ['due', 'given', 'brand', 'note'].every((k) => (o[k] || '') === (r[k] || '')); };
        for (const id of removed) await DB.del('vaccinations', id);
        for (const r of rows) {
          if (!r.due && !r.given && !r.brand && !r.note) { if (r.id) await DB.del('vaccinations', r.id); continue; }
          if (r.id && same(r)) continue; // unchanged doses keep their version
          await DB.put('vaccinations', { ...r, id: r.id || uid('vac'), patientId: p.id });
        }
        close(); toast('Vaccinations saved'); onSaved?.();
      };
    },
  });
}

// ---------- certificates ----------
export const CERT_TEMPLATES = [
  ['Medical Fitness Certificate', 'I certify that I have examined <b>{name}</b>, {age}, on {date}.<br><br>Based on the clinical examination, I certify that {she} is in a normal state of health and free from any communicable or non-communicable disease / illness or physical defect / infirmity, and is fit to {purpose}.'],
  ['Medical Leave Certificate', 'This is to certify that <b>{name}</b>, {age}, was under my treatment for <b>{diagnosis}</b> from {from} to {to}, and was advised rest for this period.<br><br>{She} is fit to resume duties from {resume}.'],
  ['Maternity Leave Certificate', 'This is to certify that <b>{name}</b>, {age}, is under my care for her pregnancy. Her LMP was {lmp} and her expected date of delivery is <b>{edd}</b>.<br><br>She is advised maternity leave from {from} to {to}.'],
  ['Fit to Fly Certificate', 'This is to certify that <b>{name}</b>, {age}, is currently {ga} pregnant (EDD {edd}). Her pregnancy is progressing normally with no complications at present.<br><br>She is fit to travel by air on {travel}.'],
  ['To Whom It May Concern', 'This is to certify that <b>{name}</b>, {age}, ...'],
  ['Referral Letter', 'Dear Doctor,<br><br>I am referring <b>{name}</b>, {age}, {gpal}, for your expert opinion and further management of <b>{diagnosis}</b>.<br><br>Relevant history: ...<br><br>Thank you.'],
];
async function certificateModal(p, onSaved) {
  const preg = pregInfo(p);
  const last = (await visitsOf(p.id))[0];
  const dx = (last?.diagnosis || []).map((d) => d.n).join(', ');
  const yrs = p.dob ? Math.floor(daysBetween(p.dob, ymd()) / 365.25) : null;
  const ageWords = yrs == null || !age(p.dob) ? '' : yrs >= 2 ? `${yrs} years` : `${age(p.dob).replace('m', '')} months`;
  const fill = (t) => t.replace(/\{(\w+)\}/g, (_, k) => ({ name: esc(p.name), age: esc(ageWords), date: fmtDL(ymd()), she: p.sex === 'Male' ? 'he' : 'she', She: p.sex === 'Male' ? 'He' : 'She', lmp: preg?.lmpKnown ? fmtDL(preg.lmp) : '___', edd: preg ? fmtDL(preg.eddUsg || preg.edd) : '___', ga: preg?.ga ? preg.ga.replace('w', ' weeks').replace('d', ' days') : '___', gpal: esc(Object.entries(p.obstetric?.gpale || {}).map(([a, b]) => a + b).join('')), diagnosis: dx ? esc(dx) : '________' }[k] ?? '________'));
  modal({
    title: 'Certificate', size: 'wide',
    body: `<div class="chips">${CERT_TEMPLATES.map(([t], i) => `<button class="chip sm" data-t="${i}">${esc(t)}</button>`).join('')}</div>
      <div class="row wrap"><div class="field grow"><label>Title</label><input id="c-title"></div><div class="field"><label>Certificate date</label><input type="date" id="c-date" value="${ymd()}"></div></div>
      <div class="field"><label>Text <span class="muted">(fill in the blanks; you can type freely)</span></label><div id="c-text" contenteditable="true" style="min-height:200px;border:1.5px solid var(--line);border-radius:9px;padding:12px;line-height:1.7"></div></div>`,
    foot: `<button class="btn primary" data-save>Save &amp; print</button>`,
    onMount(el, close) {
      $$('[data-t]', el).forEach((b) => (b.onclick = () => { const [t, body] = CERT_TEMPLATES[+b.dataset.t]; $('#c-title', el).value = t.toUpperCase(); $('#c-text', el).innerHTML = fill(body); $$('[data-t]', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      $('[data-t]', el).click();
      let busy = false;
      $('[data-save]', el).onclick = async () => {
        if (busy) return; busy = true;
        const d = $('#c-date', el).value || ymd();
        const c = { id: uid('cert'), patientId: p.id, date: d + nowLocal().slice(10), title: $('#c-title', el).value.trim() || 'Certificate', html: $('#c-text', el).innerHTML };
        await DB.put('certificates', c); close(); printDoc(certHtml(c, p)); onSaved?.();
      };
    },
  });
}

// ---------- bill / payment (FHIR Invoice: cancelled bills stay, marked, instead of being deleted) ----------
const int0 = (v) => Math.max(0, Math.round(+v || 0));
export function billModal(p, visit, onSaved) {
  const st = S.settings;
  const items = [];
  modal({
    title: 'Bill / Payment', size: 'wide',
    body: `<div class="chips">${st.billItems.map((b, i) => `<button class="chip sm" data-i="${i}">${esc(b.n || 'Item')}${b.p ? ` · ${money(b.p)}` : ''}</button>`).join('')}<button class="chip sm" data-custom>+ Other item</button></div>
      <div class="tscroll"><table class="t"><thead><tr><th>Item</th><th style="width:80px">Qty</th><th style="width:120px">Rate ₹</th><th style="width:100px">Amount</th><th></th></tr></thead><tbody id="b-rows"></tbody></table></div>
      <div class="grid4" style="margin-top:12px"><div class="field"><label>Discount ₹</label><input id="b-disc" type="number" min="0" inputmode="numeric" value="0" data-no-focus></div><div class="field"><label>Total</label><input id="b-total" readonly></div><div class="field"><label>Paid now ₹</label><input id="b-paid" type="number" min="0" inputmode="numeric"></div><div class="field"><label>Mode</label><select id="b-mode">${(st.payModes.length ? st.payModes : ['Cash']).map((m) => `<option>${esc(m)}</option>`).join('')}</select></div></div>
      <p class="small" id="b-warn" style="color:var(--red)"></p>
      <div class="field"><label>Note</label><input id="b-note"></div>`,
    foot: `<button class="btn ghost" data-saveonly>Save</button><button class="btn primary" data-save>Save &amp; print receipt</button>`,
    onMount(el, close) {
      const tb = $('#b-rows', el);
      let paidTouched = false;
      const sub = () => items.reduce((a, it) => a + it.p * it.qty, 0);
      const disc = () => Math.min(int0($('#b-disc', el).value), sub());
      const total = () => sub() - disc();
      const check = () => {
        const w = [];
        if (int0($('#b-disc', el).value) > sub()) w.push(`The discount is more than the bill (${money(sub())}); it is capped at that.`);
        if (+$('#b-disc', el).value < 0) w.push('A discount cannot be negative.');
        if (int0($('#b-paid', el).value) > total()) w.push('Paid is more than the total; only the total is recorded.');
        $('#b-warn', el).textContent = w.join(' ');
      };
      const upd = () => { $('#b-total', el).value = total(); if (!paidTouched) $('#b-paid', el).value = total(); check(); };
      const draw = () => {
        tb.innerHTML = items.map((it, i) => `<tr data-r="${i}"><td><input data-c="n" value="${esc(it.n)}"></td><td><input data-c="qty" type="number" min="1" inputmode="numeric" value="${it.qty}"></td><td><input data-c="p" type="number" min="0" inputmode="numeric" value="${it.p}"></td><td>${money(it.p * it.qty)}</td><td><button class="icon-btn" data-del>✕</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Tap an item above to add it.</td></tr>';
        upd();
      };
      // quantities are whole numbers of at least 1, rates are never negative
      tb.oninput = (e) => { const r = e.target.closest('[data-r]'); if (!r) return; const it = items[+r.dataset.r]; const c = e.target.dataset.c; it[c] = c === 'n' ? e.target.value : c === 'qty' ? Math.max(1, int0(e.target.value)) : int0(e.target.value); r.children[3].textContent = money(it.p * it.qty); upd(); };
      tb.onclick = (e) => { if (e.target.closest('[data-del]')) { items.splice(+e.target.closest('[data-r]').dataset.r, 1); draw(); } };
      $('#b-disc', el).oninput = upd; $('#b-paid', el).oninput = () => { paidTouched = true; check(); };
      el.querySelector('.chips').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.custom !== undefined) items.push({ n: '', qty: 1, p: 0 }); else { const x = st.billItems[+b.dataset.i]; items.push({ n: x.n, qty: 1, p: int0(x.p) }); } draw(); };
      draw();
      let busy = false;
      const save = async (print) => {
        if (busy) return; // a double tap must not make two bills
        const its = items.filter((i) => i.n.trim());
        if (!its.length) return toast('Add at least one item');
        busy = true; $$('.modal-f .btn', el).forEach((b) => (b.disabled = true));
        // take the receipt number before anything is awaited
        const num = Math.max(1, Math.floor(+st.receiptNext) || 1);
        const saving = saveSettings({ receiptNext: num + 1 });
        const t = total(), paid = Math.min(int0($('#b-paid', el).value), t), mode = $('#b-mode', el).value;
        const b = { id: uid('bill'), no: `${st.receiptPrefix}${num}`, status: 'issued', patientId: p.id, visitId: visit?.id || '', date: ymd(), items: its, discount: disc(), total: t, paid, mode, payments: paid ? [{ date: ymd(), amt: paid, mode }] : [], note: $('#b-note', el).value.trim() };
        await saving; await DB.put('bills', b);
        close(); toast(`Bill ${b.no} saved`); if (print) printDoc(receiptHtml(b, p)); onSaved?.(b);
      };
      $('[data-save]', el).onclick = () => save(true); $('[data-saveonly]', el).onclick = () => save(false);
    },
  });
}
// a later payment towards a bill's balance
export function paymentModal(b, onSaved) {
  const due = b.total - b.paid;
  modal({ title: `Payment for ${esc(b.no)}`, size: 'narrow',
    body: `<p>Balance due: <b>${money(due)}</b></p><div class="grid2"><div class="field"><label>Amount ₹</label><input id="py-a" type="number" min="1" inputmode="numeric" value="${due}"></div><div class="field"><label>Mode</label><select id="py-m">${(S.settings.payModes.length ? S.settings.payModes : ['Cash']).map((m) => `<option>${esc(m)}</option>`).join('')}</select></div></div>`,
    foot: `<button class="btn primary" data-ok>Save payment</button>`,
    onMount(el, close) {
      let busy = false;
      $('[data-ok]', el).onclick = async () => {
        const amt = int0($('#py-a', el).value);
        if (!amt) return toast('Enter an amount');
        if (amt > due) return toast(`That is more than the ${money(due)} due`);
        if (busy) return; busy = true;
        const mode = $('#py-m', el).value;
        const payments = [...(b.payments || (b.paid ? [{ date: b.date, amt: b.paid, mode: b.mode }] : [])), { date: ymd(), amt, mode }];
        await DB.put('bills', { ...b, payments, paid: b.paid + amt });
        close(); toast('Payment recorded'); onSaved?.();
      };
    } });
}
export async function cancelBill(b, onSaved) {
  const why = await promptBox(`Cancel bill ${esc(b.no)}? It stays on record, marked cancelled. Reason:`, '', 'e.g. entered twice');
  if (why === null) return;
  await DB.put('bills', { ...b, status: 'cancelled', cancelledOn: nowLocal(), cancelReason: why });
  toast(`Bill ${b.no} cancelled`); onSaved?.();
}
