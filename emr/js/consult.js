// Consultation: build a visit (symptoms, findings, diagnosis, treatment, tests, advice, procedures,
// plans, vitals, ANC) and preview / save / print the prescription.
import * as DB from './db.js';
import { S, visitsOf, saveVisit, pregInfo, searchLib, frequent, ranked, symptomDef, mcMeds, catPrefix, defaultDose, libById, saveTemplates, guessCat } from './state.js';
import { $, $$, esc, ymd, nowLocal, fmtD, fmtDL, fmtDN, age, gpalHtml, gaOn, eddFromLmp, addDays, daysBetween, toast, modal, confirmBox, promptBox, debounce, uid, norm, clone, waLink, fileToDataURL, shrinkImage } from './util.js';
import { go, setLeaveGuard } from './main.js';
import { rxHtml, rxText, printDoc, paperStyle, symText, doseText, durText } from './rx.js';
import { historyEditor, obstetricEditor, menstrualEditor, labEditor } from './panels.js';
import { ancRows, vitalsOn, billModal, addAttachment } from './clinic.js';

let V, P, ctx, app, tab, sub, dirty, editingId;
const SUB = { sym: 'symptoms', dx: 'diagnosis', med: 'meds', right: 'advice' };

export async function renderConsult(appEl, pid, vid, mode) {
  app = appEl;
  P = S.patients.get(pid);
  if (!P) { go('#/clinic'); return; }
  const visits = await visitsOf(pid);
  ctx = { p: P, visits, vitals: await DB.byIndex('vitals', 'patientId', pid), labs: await DB.byIndex('labs', 'patientId', pid) };
  editingId = vid || null;
  const draftKey = 'draft:' + (vid || pid);
  const draft = await DB.kvGet(draftKey);
  if (vid) {
    const v = visits.find((x) => x.id === vid);
    if (!v) { go(`#/clinic/${encodeURIComponent(pid)}`); return; }
    V = withLists(draft || clone(v));
    V.vitals ||= vitalsOn(ctx.vitals, v.date.slice(0, 10), v);
    dirty = !!draft;
  } else {
    // a draft of a visit that has since been saved is not a draft any more
    const stale = draft && visits.some((x) => x.id === draft.id);
    if (stale) await DB.kvDel(draftKey);
    V = withLists(!stale && draft ? draft : blankVisit());
    // a new consult left unsaved on an earlier day is for today now
    if (!stale && draft && V.date.slice(0, 10) < ymd()) V.date = nowLocal();
    let carried = false;
    if (mode === 'carry') {
      const c = await DB.kvGet('carry:' + pid);
      const src = c && visits.find((x) => x.id === c.from);
      // an unsaved consult must not be hidden (and later overwritten) by the follow-up
      // closing the question without an answer keeps the draft: only "Discard" throws it away
      const keepDraft = src && draft && !stale && (await askDraftOrCarry(draft));
      if (src && !keepDraft) {
        if (draft && !stale) await DB.kvDel(draftKey);
        carried = true;
        V = blankVisit();
        for (const k of c.keep) { if (k === 'complaints') { V.complaints = clone(src.complaints || []); V.findings = clone(src.findings || []); } else V[k] = clone(src[k] || (k === 'rxNote' ? '' : [])); }
        V.carriedFrom = src.id;
      }
      await DB.kvDel('carry:' + pid);
    } else if (draft && !stale) setTimeout(() => toast('Unsaved consult restored'), 300);
    if (carried) { dirty = true; editingId = null; saveDraft(); } // the carried items are unsaved work too
    else dirty = !!draft && V === draft;
  }
  tab = 'sym'; sub = { sym: 'symptoms', med: 'meds', right: 'advice' };
  setLeaveGuard(async () => !dirty || (await confirmBox('Leave this consult? It is kept as a draft and will reopen next time.', 'Leave')));
  draw();
}
function askDraftOrCarry(draft) {
  return new Promise((res) => {
    let ans = true;
    modal({ title: 'Unsaved consult', size: 'narrow', dismiss: false,
      body: `<p>There is an unsaved consult for <b>${esc(P.name)}</b> from ${fmtDL(draft.date)}.</p><p class="muted small">Open it to finish it, or discard it and start the follow-up.</p>`,
      foot: `<button class="btn danger" data-dis>Discard, start follow-up</button><button class="btn primary" data-open>Open unsaved consult</button>`,
      onMount(el, close) { $('[data-dis]', el).onclick = () => { ans = false; close(); }; $('[data-open]', el).onclick = close; },
      onClose: () => res(ans) });
  });
}
function blankVisit() {
  return { id: uid('v'), patientId: P.id, date: nowLocal(), complaints: [], findings: [], diagnosis: [], meds: [], tests: [], advice: [], procedures: [], plans: [], vitals: {}, followUp: {}, refer: [], rxNote: '', privateNote: '' };
}
// Visits imported from the old app leave out empty lists; every screen here expects them.
const LISTS = ['complaints', 'findings', 'diagnosis', 'meds', 'tests', 'advice', 'procedures', 'plans', 'refer'];
function withLists(v) { for (const k of LISTS) if (!Array.isArray(v[k])) v[k] = []; v.followUp ||= {}; return v; }
// The draft is written a moment after each change. A save cancels any pending write,
// otherwise the write lands after the save and the saved visit comes back as a "draft".
let draftT = null;
const saveDraft = () => { clearTimeout(draftT); draftT = setTimeout(() => { draftT = null; if (V && dirty) DB.kvSet('draft:' + (editingId || P.id), V); }, 400); };
const cancelDraft = () => { clearTimeout(draftT); draftT = null; };
function changed() { if (!V) return; dirty = true; saveDraft(); updateCounts(); }

// ---------- frame ----------
function draw() {
  const g = P.obstetric?.gpale || {};
  const preg = pregInfo(P);
  const tools = [['tmpl', '⚡', 'Templates'], ['att', '📎', 'Attachment'], ...(P.sex !== 'Male' ? [['anc', '🤰', 'ANC'], ['men', 'M', 'Menstrual'], ['obs', 'O', 'Obstetric']] : []), ['vit', 'V', 'Vitals'], ['med', 'H', 'Medical'], ['notes', '✎', 'Notes'], ['labs', '🧪', 'Reports']];
  const has = { vit: Object.values(V.vitals || {}).some(Boolean), notes: V.rxNote || V.privateNote, anc: preg };
  const order = ['sym', 'treat', 'tests', 'plans', 'preview'];
  app.innerHTML = `<div class="consult">
    <header class="topbar"><button class="icon-btn" data-exit style="font-size:1.4rem" title="Exit">←</button>
      <div class="tb-tools">${tools.map(([k, ic, l]) => `<button class="tb-tool" data-tool="${k}"><b>${ic}</b><span>${l}</span>${has[k] ? '<i class="dot"></i>' : ''}</button>`).join('')}</div>
      ${tab !== 'preview' ? `<button class="btn" data-next>${({ sym: 'Treat', treat: 'Tests', tests: 'Plans', plans: 'Preview' })[tab]} →</button>` : `<button class="btn" data-tmplsave><span class="hide-sm">Save as </span>Template</button><button class="btn solid" data-save>💾 Save Rx</button><button class="btn" data-print>🖨 Print Rx</button>`}</header>
    <div class="cbody ${tab === 'preview' || tab === 'plans' ? 'one' : ''}" id="cbody"></div>
    <nav class="bottombar">
      <button class="exit" data-exit><b>⊕</b>Exit</button>
      <button class="who"><span>${esc(P.name)}</span><small>${gpalHtml(g)} | ${esc(age(P.dob))}${preg ? ' | ' + esc(preg.ga) : ''}</small></button>
      ${[['sym', '♡', 'Symptoms'], ['treat', '💊', 'Treatment'], ['tests', '🧪', 'Investigations'], ['plans', '🍎', 'Plans']].map(([k, ic, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}"><b>${ic}</b>${l}${count(k) ? ` (${count(k)})` : ''}</button>`).join('')}
      <button class="prev ${tab === 'preview' ? 'on' : ''}" data-tab="preview"><b>🖨</b>Preview</button></nav></div>`;
  $$('[data-tab]', app).forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); }));
  $('[data-next]', app) && ($('[data-next]', app).onclick = () => { tab = order[order.indexOf(tab) + 1]; draw(); });
  $$('[data-exit]', app).forEach((b) => (b.onclick = exitConsult));
  $$('[data-tool]', app).forEach((b) => (b.onclick = () => tool(b.dataset.tool)));
  if (tab === 'preview') {
    $('[data-save]', app).onclick = () => save(false);
    $('[data-print]', app).onclick = () => save(true);
    $('[data-tmplsave]', app).onclick = saveAsTemplate;
  }
  ({ sym: drawSymptoms, treat: drawTreatment, tests: drawTests, plans: drawPlans, preview: drawPreview })[tab]();
}
function count(k) {
  return { sym: V.complaints.length + V.findings.length + V.diagnosis.length, treat: V.meds.length + V.advice.length + V.procedures.length, tests: V.tests.length, plans: V.plans.length }[k] || 0;
}
async function exitConsult() {
  if (dirty && !(await confirmBox('Exit this consult? It stays saved as a draft and reopens when you start a consult for this patient again.', 'Exit'))) return;
  setLeaveGuard(null); go(`#/clinic/${encodeURIComponent(P.id)}`);
}

// ---------- reusable picker: selected list + suggestions + frequent chips + search ----------
function picker(el, { kind, list, label, chip = (x) => esc(x.n), selText, onPick, onEdit, extraTop = '', freq, placeholder, chipClass = '', asList = false, asyncMore }) {
  const selHtml = () => list().map((x, i) => `<div class="sel"><div class="grow" data-edit="${i}"><div class="t1">${selText ? selText(x).t1 : esc(x.n || x)}</div>${selText && selText(x).t2 ? `<div class="t2">${selText(x).t2}</div>` : ''}</div><button class="icon-btn" data-rm="${i}" title="Remove">✕</button></div>`).join('');
  // the search box sits above the picked items, so it stays put as the list grows (a tap meant for it
  // used to land on the item just added)
  el.innerHTML = `${extraTop}<div class="search"><input data-q placeholder="${esc(placeholder || 'Search ' + label)}" autocomplete="off"></div><div class="res" data-res hidden></div>
    <div class="sel-list" data-sel>${selHtml()}</div>
    <div data-freq></div>`;
  const qI = $('[data-q]', el), res = $('[data-res]', el), fr = $('[data-freq]', el);
  const drawFreq = () => {
    const items = freq().filter((x) => !list().some((s) => norm(s.n || s) === norm(x.n)));
    fr.innerHTML = asList ? items.map((x, i) => `<div class="list-opt" data-f="${i}">${chip(x)}</div>`).join('') : `<div class="chips">${items.map((x, i) => `<button class="chip ${chipClass}" data-f="${i}">${chip(x)}</button>`).join('')}</div>`;
    fr._items = items;
  };
  drawFreq();
  let hi = 0;
  const showRes = async () => {
    const q = qI.value.trim();
    if (!q) { res.hidden = true; return; }
    let items = searchLib(kind, q, 25);
    res._items = items; res._q = q; hi = 0;
    const render = () => { res.innerHTML = res._items.map((x, i) => `<div data-r="${i}" class="${i === hi ? 'hi' : ''}">${chip(x)}${x.comp ? `<div class="sub">${esc(x.comp)}${x.mfr ? ' · ' + esc(x.mfr) : ''}</div>` : x.mc ? '<div class="sub">MC database</div>' : ''}</div>`).join('') + `<div data-new>+ Add “${esc(q)}”</div>`; res.hidden = false; };
    render();
    if (asyncMore && items.length < 25) { const more = await asyncMore(q); if (qI.value.trim() !== q) return; const have = new Set(items.map((x) => norm(x.n))); res._items = items.concat(more.filter((m) => !have.has(norm(m.n)))).slice(0, 40); render(); }
  };
  const showSoon = debounce(showRes, 110);
  qI.oninput = () => { res._q = null; showSoon(); }; // results on screen no longer match what is typed
  qI.onkeydown = (e) => {
    // Enter before the results caught up with the typing: search now, so the pick matches the text
    if (e.key === 'Enter' && qI.value.trim() && res._q !== qI.value.trim()) {
      e.preventDefault();
      const q = qI.value.trim();
      pick(searchLib(kind, q, 1)[0] || { n: q }); // same as Enter on shown results: the top match, or the typed text
      return;
    }
    const n = res._items?.length || 0;
    if (e.key === 'ArrowDown') { hi = Math.min(n, hi + 1); $$('[data-r],[data-new]', res).forEach((d, i) => d.classList.toggle('hi', i === hi)); e.preventDefault(); }
    if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); $$('[data-r],[data-new]', res).forEach((d, i) => d.classList.toggle('hi', i === hi)); e.preventDefault(); }
    if (e.key === 'Enter' && qI.value.trim()) { e.preventDefault(); const d = $$('[data-r],[data-new]', res)[hi]; d ? d.click() : pick({ n: qI.value.trim() }); }
    if (e.key === 'Escape') { res.hidden = true; }
  };
  const pick = (x) => { qI.value = ''; res.hidden = true; onPick(x); };
  res.onclick = (e) => { const d = e.target.closest('[data-r],[data-new]'); if (!d) return; pick(d.dataset.new !== undefined ? { n: qI.value.trim() } : res._items[+d.dataset.r]); };
  fr.onclick = (e) => { const d = e.target.closest('[data-f]'); if (d) onPick(fr._items[+d.dataset.f]); };
  $('[data-sel]', el).onclick = (e) => {
    const rm = e.target.closest('[data-rm]'), ed = e.target.closest('[data-edit]');
    if (rm) { list().splice(+rm.dataset.rm, 1); changed(); refresh(); }
    else if (ed && onEdit) onEdit(+ed.dataset.edit);
  };
  const refresh = () => { $('[data-sel]', el).innerHTML = selHtml(); drawFreq(); updateCounts(); };
  el._refresh = refresh;
  return refresh;
}
function updateCounts() { $$('.bottombar [data-tab]').forEach((b) => { const k = b.dataset.tab; if (k === 'preview') return; const lbl = { sym: 'Symptoms', treat: 'Treatment', tests: 'Investigations', plans: 'Plans' }[k]; b.innerHTML = `<b>${b.querySelector('b').innerHTML}</b>${lbl}${count(k) ? ` (${count(k)})` : ''}`; }); }

// ---------- Symptoms & Diagnosis ----------
function drawSymptoms() {
  const body = $('#cbody');
  body.innerHTML = `<section class="cpane" id="sym-l"></section><section class="cpane" id="sym-r"></section>`;
  const L = $('#sym-l'), R = $('#sym-r');
  const subTabs = () => `<div class="tabs"><button data-s="symptoms" class="${sub.sym === 'symptoms' ? 'on' : ''}">Symptoms${V.complaints.length ? `<span class="cnt">${V.complaints.length}</span>` : ''}</button><button data-s="findings" class="${sub.sym === 'findings' ? 'on' : ''}">Findings${V.findings.length ? `<span class="cnt">${V.findings.length}</span>` : ''}</button></div>`;
  const drawLeft = () => {
    const isF = sub.sym === 'findings';
    const list = () => (isF ? V.findings : V.complaints);
    let examChips = '';
    if (isF && S.clinicLib?.exams) {
      examChips = S.clinicLib.exams.filter((e) => e.items?.length).map((e) => `<details ${['exam1007', 'exam1006', 'exam1004', 'exam1005'].includes(e.id) ? 'open' : ''} style="margin-bottom:6px"><summary style="cursor:pointer;font-weight:600;color:var(--ink2)">${esc(e.n)}</summary><div class="chips" style="margin-top:6px">${e.items.map((id) => symptomDef('', id)).filter(Boolean).map((s) => `<button class="chip fnd sm" data-exam="${esc(s.id)}" data-g="${esc(e.short)}">${esc(s.n)}</button>`).join('')}</div></details>`).join('');
    }
    picker(L, {
      kind: isF ? 'findings' : 'symptoms', label: isF ? 'findings' : 'symptoms', list, chipClass: isF ? 'fnd' : 'sym',
      placeholder: isF ? 'Search findings (P/A, P/S, P/V, breast…)' : 'Search symptoms & complaints',
      extraTop: subTabs(), freq: () => frequent(isF ? 'findings' : 'symptoms', isF ? 18 : 30),
      selText: (x) => ({ t1: `${x.g ? `<span class="tag">${esc(x.g)}</span> ` : ''}${esc(x.n)}`, t2: esc(symText(x).slice(x.n.length).replace(/^ \(|\)$/g, '')) }),
      onPick: (x) => {
        const dup = list().find((y) => norm(y.n) === norm(x.n));
        if (dup) { toast(`${x.n} is already added`); return detailEditor(dup, () => { drawLeft(); drawRight(); }); }
        const it = { id: x.id, n: x.n, ...(isF ? { f: 1 } : {}) }; list().push(it); changed(); detailEditor(it, () => { drawLeft(); drawRight(); });
      },
      onEdit: (i) => detailEditor(list()[i], () => { drawLeft(); drawRight(); }),
    });
    if (examChips) L.insertAdjacentHTML('beforeend', `<h4 class="muted" style="margin-top:8px">Examination</h4>${examChips}`);
    $$('[data-s]', L).forEach((b) => (b.onclick = () => { sub.sym = b.dataset.s; drawLeft(); }));
    $$('[data-exam]', L).forEach((b) => (b.onclick = () => { const s = symptomDef('', b.dataset.exam); const dup = V.findings.find((y) => (y.id && y.id === s.id) || (norm(y.n) === norm(s.n) && (y.g || '') === b.dataset.g)); if (dup) { toast(`${s.n} is already added`); return detailEditor(dup, drawLeft); } const it = { id: s.id, n: s.n, f: 1, g: b.dataset.g }; V.findings.push(it); changed(); detailEditor(it, drawLeft); }));
  };
  const drawRight = () => {
    // suggestions from complaints (the old app's symptom -> diagnosis links)
    const sugg = [];
    for (const c of V.complaints) for (const did of S.clinicLib?.symLinks?.[c.id] || []) { const d = libById('diagnoses', did); if (d && !sugg.some((x) => x.id === d.id) && !V.diagnosis.some((x) => norm(x.n) === norm(d.n))) sugg.push(d); }
    picker(R, {
      kind: 'diagnoses', label: 'diagnosis', list: () => V.diagnosis,
      extraTop: `<div class="tabs"><button class="on">Diagnosis${V.diagnosis.length ? `<span class="cnt">${V.diagnosis.length}</span>` : ''}</button></div>${sugg.length ? `<div class="sugg"><h4>Suggested from symptoms</h4><div class="chips">${sugg.slice(0, 10).map((d, i) => `<button class="chip sm" data-sg="${i}">${esc(d.n)}</button>`).join('')}</div></div>` : ''}`,
      freq: () => frequent('diagnoses', 24),
      selText: (x) => ({ t1: esc(x.n), t2: esc(x.note || '') }),
      onPick: (x) => { if (!V.diagnosis.some((d) => norm(d.n) === norm(x.n))) V.diagnosis.push({ id: x.id, n: x.n }); changed(); drawRight(); },
      onEdit: (i) => noteEditor(V.diagnosis[i], 'Diagnosis note', drawRight),
    });
    $$('[data-sg]', R).forEach((b) => (b.onclick = () => { const d = sugg[+b.dataset.sg]; V.diagnosis.push({ id: d.id, n: d.n }); changed(); drawRight(); }));
  };
  drawLeft(); drawRight();
}

// HOPI / detail editor for a complaint or finding
function detailEditor(it, onDone) {
  const def = symptomDef(it.n, it.id);
  const h = Object.fromEntries((it.h || []).map(([q, v]) => [q, v]));
  const qs = (def?.h || []).map((x, i) => ({ q: x.q || '', key: x.q || `#${i}`, o: x.o || [], multi: x.t === 'Multioptions' }));
  // values stored with an empty question label are matched by position
  const blank = (it.h || []).filter(([q]) => !q).map(([, v]) => v);
  let bi = 0;
  for (const q of qs) if (!q.q && blank[bi] !== undefined) h[q.key] = blank[bi++];
  modal({
    title: esc(it.n), size: 'wide',
    body: `${qs.map((q, i) => `<div class="optrow" data-qi="${i}">${q.q ? `<div class="q">${esc(q.q)}</div>` : ''}<div class="chips" style="margin:0">${q.o.map((o) => { const cur = (h[q.key] || '').split(',').map((s) => s.trim()); return `<button class="chip sm ${cur.includes(o) ? 'on' : ''}" data-o="${esc(o)}">${esc(o)}</button>`; }).join('')}</div></div>`).join('')}
      ${!it.f ? `<div class="row wrap" style="margin:10px 0"><div class="field" style="margin:0;width:100px"><label>Since</label><input id="d-dur" value="${esc(it.dur || '')}" inputmode="numeric"></div><div class="field" style="margin:0;width:130px"><label>&nbsp;</label><select id="d-durT">${['Days', 'Weeks', 'Months', 'Years'].map((x) => `<option ${x === (it.durT || 'Days') ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="field" style="margin:0"><label>Severity</label><div class="chips" style="margin:0" id="d-sev">${['Mild', 'Moderate', 'Severe'].map((x) => `<button class="chip sm ${it.sev === x ? 'on' : ''}">${x}</button>`).join('')}</div></div></div>` : ''}
      <div class="field"><label>Note</label><textarea id="d-note" rows="2">${esc(it.note || '')}</textarea></div>
      ${!qs.length && !it.f ? '' : ''}`,
    foot: `<button class="btn danger" data-rm style="margin-right:auto">Remove</button><button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) {
      el.addEventListener('click', (e) => {
        const c = e.target.closest('[data-o]');
        if (c) { const row = c.closest('[data-qi]'); const q = qs[+row.dataset.qi]; if (!q.multi) $$('[data-o]', row).forEach((x) => x !== c && x.classList.remove('on')); c.classList.toggle('on'); }
        const s = e.target.closest('#d-sev .chip'); if (s) { $$('#d-sev .chip', el).forEach((x) => x !== s && x.classList.remove('on')); s.classList.toggle('on'); }
      });
      $('[data-ok]', el).onclick = () => {
        it.h = qs.map((q, i) => [q.q, $$(`[data-qi="${i}"] .chip.on`, el).map((c) => c.dataset.o).join(', ')]).filter(([, v]) => v);
        if (!it.h.length) delete it.h;
        it.note = $('#d-note', el).value.trim() || undefined;
        if (!it.f) { it.dur = $('#d-dur', el).value.trim() || undefined; it.durT = it.dur ? $('#d-durT', el).value : undefined; it.sev = $('#d-sev .chip.on', el)?.textContent || undefined; }
        Object.keys(it).forEach((k) => it[k] === undefined && delete it[k]);
        changed(); close(); onDone?.();
      };
      $('[data-rm]', el).onclick = () => { for (const l of [V.complaints, V.findings]) { const i = l.indexOf(it); if (i >= 0) l.splice(i, 1); } changed(); close(); onDone?.(); };
    },
  });
}
function noteEditor(it, title, onDone) {
  modal({ title: `${title}: ${esc(it.n)}`, size: 'narrow', body: `<textarea id="n-t" rows="4">${esc(it.note || '')}</textarea>`, foot: `<button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) { $('[data-ok]', el).onclick = () => { it.note = $('#n-t', el).value.trim(); if (!it.note) delete it.note; changed(); close(); onDone?.(); }; } });
}

// ---------- Treatment ----------
function drawTreatment() {
  const body = $('#cbody');
  body.innerHTML = `<section class="cpane" id="tr-l"></section><section class="cpane" id="tr-r"></section>`;
  drawMeds(); drawRightTreat();
}
const medChip = (x) => `<span class="pre">${esc(catPrefix(x.cat) || '')}</span>${esc(x.n)}`;
function drawMeds() {
  const L = $('#tr-l');
  const tabsHtml = `<div class="tabs">${[['meds', 'Medicines'], ['prev', 'Previous Rx'], ['tmpl', 'Templates']].map(([k, l]) => `<button data-s="${k}" class="${sub.med === k ? 'on' : ''}">${l}${k === 'meds' && V.meds.length ? `<span class="cnt">${V.meds.length}</span>` : ''}</button>`).join('')}</div>`;
  if (sub.med === 'prev') {
    const prev = ctx.visits.filter((v) => v.id !== V.id && v.meds?.length).slice(0, 12);
    L.innerHTML = tabsHtml + (prev.map((v, i) => `<div class="card" style="padding:12px"><div class="card-h"><b>${fmtDL(v.date)}</b><span class="muted small">${esc((v.diagnosis || []).map((d) => d.n).join(', '))}</span><div class="right"><button class="btn sm primary" data-rep="${i}">Repeat all</button></div></div>${v.meds.map((m, j) => `<div class="row" style="padding:4px 0;border-top:1px solid var(--line)"><span class="grow"><b>${esc(m.n)}</b> <span class="muted small">${esc(doseText(m))}${durText(m) ? ' × ' + esc(durText(m)) : ''}</span></span><button class="btn sm ghost" data-one="${i}:${j}">Add</button></div>`).join('')}</div>`).join('') || '<div class="empty">No previous prescriptions with medicines.</div>');
    $$('[data-rep]', L).forEach((b) => (b.onclick = () => { for (const m of prev[+b.dataset.rep].meds) addMed(clone(m), false); toast('Medicines repeated'); sub.med = 'meds'; drawMeds(); }));
    $$('[data-one]', L).forEach((b) => (b.onclick = () => { const [i, j] = b.dataset.one.split(':').map(Number); addMed(clone(prev[i].meds[j]), false); b.textContent = 'Added'; b.disabled = true; }));
  } else if (sub.med === 'tmpl') {
    const T = [...S.templates, ...(S.clinicLib?.templates || [])];
    L.innerHTML = tabsHtml + (T.length ? T.map((t, i) => `<div class="sel"><div class="grow" data-apply="${i}"><div class="t1">${esc(t.n)}</div><div class="t2">${esc([...(t.diagnosis || []).map((x) => x.n), ...(t.meds || []).map((x) => x.n)].join(', ').slice(0, 160))}</div></div><button class="btn sm primary" data-apply="${i}">Apply</button></div>`).join('') : '<div class="empty">No templates yet. Use “Save as Template” on the Preview screen or on a past prescription.</div>');
    $$('[data-apply]', L).forEach((b) => (b.onclick = () => applyTemplate(T[+b.dataset.apply])));
  } else {
    const sugg = [];
    for (const d of V.diagnosis) for (const mid of S.clinicLib?.dxLinks?.[d.id]?.m || []) { const m = libById('meds', mid); if (m && !sugg.some((x) => x.id === m.id) && !V.meds.some((x) => norm(x.n) === norm(m.n))) sugg.push(m); }
    picker(L, {
      kind: 'meds', label: 'medicine', list: () => V.meds, chip: medChip, placeholder: 'Search medicine (brand or composition)',
      extraTop: tabsHtml + (sugg.length ? `<div class="sugg"><h4>Often used for ${esc(V.diagnosis.map((d) => d.n).join(', '))}</h4><div class="chips">${sugg.slice(0, 10).map((m, i) => `<button class="chip sm" data-sg="${i}">${medChip(m)}</button>`).join('')}</div></div>` : ''),
      freq: () => frequent('meds', 30),
      selText: (m) => ({ t1: `<span class="tag">${esc(catPrefix(m.cat))}</span> ${esc(m.n)}`, t2: `${esc(doseText(m))}${durText(m) ? ' × ' + esc(durText(m)) : ''}${m.note ? ' · <i>' + esc(m.note) + '</i>' : ''}` }),
      onPick: (x) => addMed({ id: x.id, n: x.n, cat: x.cat || guessCat(x.n), comp: x.comp, ...defaultDose(x) }, true),
      onEdit: (i) => doseEditor(V.meds[i], drawMeds),
      asyncMore: (q) => mcMeds(q),
    });
    $$('[data-sg]', L).forEach((b) => (b.onclick = () => { const m = sugg[+b.dataset.sg]; addMed({ id: m.id, n: m.n, cat: m.cat, comp: m.comp, ...defaultDose(m) }, true); }));
  }
  $$('[data-s]', L).forEach((b) => (b.onclick = () => { sub.med = b.dataset.s; drawMeds(); }));
}
function addMed(m, edit) {
  Object.keys(m).forEach((k) => (m[k] === undefined || m[k] === '') && delete m[k]);
  if (V.meds.some((x) => norm(x.n) === norm(m.n))) { toast(`${m.n} is already added`); return; }
  V.meds.push(m); changed();
  if (edit) doseEditor(m, drawMeds); else if (sub.med === 'meds') drawMeds();
}
const FREQS = ['Once a day', 'Twice a day', 'Thrice a day', 'Four times a day', 'At bedtime', 'Once a week', 'Twice a week', 'Once a month', 'Alternate days', 'SOS', 'Stat'];
const TIMINGS = ['After Food', 'Before Food', 'Empty Stomach', 'With Food', 'Bedtime'];
const UNITS = ['tablet', 'capsule', 'ml', 'scoop', 'sachet', 'drops', 'ampule', 'vial', 'pessary', 'suppository', 'fingertip', 'application', 'puff', 'unit', 'mg', 'biscuit', 'lozenge'];
const CATS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Sachet', 'Powder', 'Drops', 'Cream', 'Gel', 'Ointment', 'Pessary', 'Suppository', 'Vaginal Tablet', 'Vaginal Gel', 'Lotion', 'Spray', 'Soap'];
function doseEditor(m, onDone) {
  const chips = (arr, cur, attr) => arr.map((x) => `<button class="chip sm ${String(cur) === String(x) ? 'on' : ''}" data-${attr}="${esc(x)}">${esc(x)}</button>`).join('');
  const sch = (m.sch || '0,0,0').split(',');
  modal({
    title: `<span class="muted" style="font-weight:500">${esc(catPrefix(m.cat))}</span> ${esc(m.n)}`, size: 'wide',
    body: `${m.comp ? `<p class="muted small" style="margin-top:-6px">${esc(m.comp)}</p>` : ''}
    <div class="dose-grid">
      <div><div class="field"><label>Quantity</label><div class="row"><input id="m-q" value="${esc(m.q || '')}" style="width:80px"><select id="m-qt">${['', ...UNITS].map((u) => `<option ${u === m.qt ? 'selected' : ''}>${u}</option>`).join('')}</select></div><div class="chips" style="margin:6px 0 0">${chips(['½', '1', '1½', '2', '5', '10'], m.q, 'q')}</div></div>
        <div class="field"><label>How often</label><div class="chips" style="margin:0">${chips(FREQS, m.f, 'f')}</div><input id="m-f" value="${esc(m.f || '')}" placeholder="or type (e.g. 6 hourly)" style="margin-top:6px"></div>
        <div class="field"><label>Morning – Afternoon – Night <span class="muted">(optional)</span></label><div class="row">${['Morning', 'Afternoon', 'Night'].map((l, i) => `<input data-sch="${i}" value="${+sch[i] ? esc(sch[i]) : ''}" placeholder="${l[0]}" style="width:64px;text-align:center">`).join('')}<div class="chips" style="margin:0">${chips(['1-0-1', '1-0-0', '0-0-1', '1-1-1'], '', 'pat')}</div></div></div></div>
      <div><div class="field"><label>When</label><div class="chips" style="margin:0">${chips(TIMINGS, m.t, 't')}</div></div>
        <div class="field"><label>Duration</label><div class="row"><input id="m-d" value="${esc(m.d || '')}" style="width:90px"><select id="m-dt">${['Days', 'Weeks', 'Months', 'Years'].map((u) => `<option ${u === (m.dt || 'Days') ? 'selected' : ''}>${u}</option>`).join('')}</select></div><div class="chips" style="margin:6px 0 0">${chips(['3', '5', '7', '10', '15', '1', '2', '3 ', 'SoS', 'Continue', 'Till delivery'], '', 'd')}</div></div>
        <div class="field"><label>Note</label><input id="m-note" value="${esc(m.note || '')}" placeholder="e.g. SOS for pain, with milk"></div>
        <div class="row"><div class="field grow"><label>Form</label><select id="m-cat">${['', ...CATS].map((c) => `<option ${c === m.cat ? 'selected' : ''}>${c}</option>`).join('')}</select></div><div class="field grow"><label>Name</label><input id="m-n" value="${esc(m.n)}"></div></div></div></div>`,
    foot: `<button class="btn danger" data-rm style="margin-right:auto">Remove</button><button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) {
      const one = (attr, cb) => el.addEventListener('click', (e) => { const c = e.target.closest(`[data-${attr}]`); if (!c) return; $$(`[data-${attr}]`, el).forEach((x) => x.classList.toggle('on', x === c)); cb(c.dataset[attr]); });
      one('q', (v) => ($('#m-q', el).value = v)); one('f', (v) => ($('#m-f', el).value = v));
      // timing: tap again to clear it
      el.addEventListener('click', (e) => { const c = e.target.closest('[data-t]'); if (!c) return; const was = c.classList.contains('on'); $$('[data-t]', el).forEach((x) => x.classList.remove('on')); if (!was) c.classList.add('on'); });
      one('pat', (v) => v.split('-').forEach((x, i) => ($(`[data-sch="${i}"]`, el).value = +x ? x : '')));
      // "3" is 3 days, "3 " (with a space, shown as "3 mo") is 3 months
      one('d', (raw) => { const v = raw.trim(); const mon = ['1', '2', '3 '].includes(raw); const days = ['3', '5', '7', '10', '15'].includes(raw); $('#m-d', el).value = v; if (mon) $('#m-dt', el).value = 'Months'; else if (days) $('#m-dt', el).value = 'Days'; });
      // the "3 " chip (with a space) means 3 months
      $$('[data-d]', el).forEach((c) => { if (['1', '2', '3 '].includes(c.dataset.d)) c.textContent = c.dataset.d.trim() + ' mo'; });
      $('[data-ok]', el).onclick = () => {
        const s = [0, 1, 2].map((i) => $(`[data-sch="${i}"]`, el).value.trim() || '0');
        Object.assign(m, { n: $('#m-n', el).value.trim() || m.n, cat: $('#m-cat', el).value, q: $('#m-q', el).value.trim(), qt: $('#m-qt', el).value, f: $('#m-f', el).value.trim(), t: $('[data-t].on', el)?.dataset.t || '', d: $('#m-d', el).value.trim(), dt: $('#m-dt', el).value, note: $('#m-note', el).value.trim(), sch: s.some((x) => x !== '0') ? s.join(',') + ',0,0,0' : '' });
        if (!/^\d/.test(m.d)) m.dt = '';
        Object.keys(m).forEach((k) => m[k] === '' && delete m[k]);
        changed(); close(); onDone?.();
      };
      $('[data-rm]', el).onclick = () => { V.meds.splice(V.meds.indexOf(m), 1); changed(); close(); onDone?.(); };
    },
  });
}
function drawRightTreat() {
  const R = $('#tr-r');
  const tabsHtml = `<div class="tabs">${[['advice', 'Instructions', V.advice.length], ['proc', 'Procedures', V.procedures.length]].map(([k, l, n]) => `<button data-s="${k}" class="${sub.right === k ? 'on' : ''}">${l}${n ? `<span class="cnt">${n}</span>` : ''}</button>`).join('')}</div>`;
  if (sub.right === 'proc') {
    picker(R, {
      kind: 'procedures', label: 'procedures', list: () => V.procedures, extraTop: tabsHtml, freq: () => frequent('procedures', 20),
      selText: (x) => ({ t1: esc(x.n), t2: esc((x.params || []).map(([a, b]) => `${a}: ${b}`).join(', ')) }),
      onPick: (x) => { V.procedures.push({ n: x.n, type: 'advised' }); changed(); drawRightTreat(); },
      onEdit: (i) => procEditor(V.procedures[i], drawRightTreat),
    });
  } else {
    const sugg = [];
    for (const d of V.diagnosis) for (const aid of S.clinicLib?.dxLinks?.[d.id]?.a || []) { const a = libById('advice', aid); if (a && !sugg.some((x) => x.n === a.n) && !V.advice.includes(a.n)) sugg.push(a); }
    picker(R, {
      kind: 'advice', label: 'instructions', list: () => V.advice, asList: true,
      extraTop: tabsHtml + (sugg.length ? `<div class="sugg"><h4>Suggested</h4>${sugg.slice(0, 6).map((a, i) => `<div class="list-opt" data-sg="${i}" style="color:var(--blue-d)">${esc(a.n)}</div>`).join('')}</div>` : ''),
      freq: () => frequent('advice', 40), selText: (x) => ({ t1: esc(x) }),
      onPick: (x) => { if (!V.advice.includes(x.n)) V.advice.push(x.n); changed(); R._refresh(); },
      onEdit: async (i) => { const t = await promptBox('Edit instruction', V.advice[i]); if (t) { V.advice[i] = t; changed(); R._refresh(); } },
    });
    $$('[data-sg]', R).forEach((b) => (b.onclick = () => { V.advice.push(sugg[+b.dataset.sg].n); changed(); drawRightTreat(); }));
  }
  $$('[data-s]', R).forEach((b) => (b.onclick = () => { sub.right = b.dataset.s; drawRightTreat(); }));
}
function procEditor(x, onDone) {
  const params = Object.fromEntries(x.params || []);
  modal({ title: esc(x.n), size: 'narrow',
    body: `<div class="field"><label>Type</label><select id="pr-t">${['advised', 'pre-op', 'done today', 'post-op'].map((t) => `<option ${t === x.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>${['Date & time', 'Location', 'Indication', 'Note'].map((k) => `<div class="field"><label>${k}</label><input data-k="${k}" value="${esc(params[k] || '')}"></div>`).join('')}`,
    foot: `<button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) { $('[data-ok]', el).onclick = () => { x.type = $('#pr-t', el).value; x.params = $$('[data-k]', el).map((i) => [i.dataset.k, i.value.trim()]).filter(([, v]) => v); changed(); close(); onDone(); }; } });
}

// ---------- Investigations ----------
function drawTests() {
  const body = $('#cbody');
  body.innerHTML = `<section class="cpane" id="ts-l"></section><section class="cpane" id="ts-r"></section>`;
  const L = $('#ts-l');
  const filt = sub.tests || 'All';
  const sugg = [];
  for (const d of V.diagnosis) for (const tid of S.clinicLib?.dxLinks?.[d.id]?.t || []) { const t = libById('tests', tid); if (t && !sugg.some((x) => x.id === t.id) && !V.tests.some((x) => norm(x.n) === norm(t.n))) sugg.push(t); }
  const panels = S.clinicLib?.panels || [];
  picker(L, {
    kind: 'tests', label: 'investigations', list: () => V.tests,
    chip: (x) => `${x.score > 20 ? '★ ' : ''}${esc(x.n)}`,
    extraTop: `<div class="tabs">${['All', 'Pathology', 'Imaging'].map((k) => `<button data-s="${k}" class="${filt === k ? 'on' : ''}">${k}</button>`).join('')}<span class="right muted small" style="align-self:center">${V.tests.length} advised</span></div>
      ${panels.length ? `<div class="sugg"><h4>Panels</h4><div class="chips">${panels.map((p, i) => `<button class="chip sm" data-pn="${i}">${esc(p.n)}</button>`).join('')}</div></div>` : ''}
      ${sugg.length ? `<div class="sugg"><h4>Suggested for diagnosis</h4><div class="chips">${sugg.slice(0, 10).map((t, i) => `<button class="chip sm" data-sg="${i}">${esc(t.n)}</button>`).join('')}</div></div>` : ''}`,
    freq: () => ranked('tests').filter((x) => x.score > 0 && (filt === 'All' || x.type === filt)).slice(0, 40), asList: true,
    selText: (x) => ({ t1: `${x.type ? `<span class="tag">${esc(x.type)}</span> ` : ''}${esc(x.n)}`, t2: x.on ? `On ${fmtDL(x.on)}` : '' }),
    onPick: (x) => { if (!V.tests.some((t) => norm(t.n) === norm(x.n))) V.tests.push({ id: x.id, n: x.n, type: x.type }); changed(); L._refresh(); },
    onEdit: (i) => testDate(V.tests[i], () => L._refresh()),
  });
  $$('[data-s]', L).forEach((b) => (b.onclick = () => { sub.tests = b.dataset.s; drawTests(); }));
  $$('[data-sg]', L).forEach((b) => (b.onclick = () => { const t = sugg[+b.dataset.sg]; V.tests.push({ id: t.id, n: t.n, type: t.type }); changed(); drawTests(); }));
  $$('[data-pn]', L).forEach((b) => (b.onclick = () => { for (const id of panels[+b.dataset.pn].tests) { const t = libById('tests', id); if (t && !V.tests.some((x) => x.id === t.id)) V.tests.push({ id: t.id, n: t.n, type: t.type }); } changed(); drawTests(); }));
  // right: results already on file + add new
  const R = $('#ts-r');
  const recent = ctx.labs.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 40);
  R.innerHTML = `<div class="tabs"><button class="on">Reports on file</button><button class="right btn sm primary" id="ts-add" style="margin:4px 0">+ Add results</button></div>
    ${recent.length ? `<table class="t"><thead><tr><th>Date</th><th>Test</th><th>Result</th></tr></thead><tbody>${recent.map((l) => `<tr><td class="nowrap">${fmtD(l.date)}</td><td>${esc(l.test)}<div class="tiny muted">${esc(l.param)}</div></td><td><b>${esc(l.v)}</b> ${esc(l.unit || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No results on file.</div>'}`;
  $('#ts-add').onclick = () => labEditor(P, async (rows) => { ctx.labs.push(...rows); drawTests(); }, { visitId: V.id });
}

// when an advised test is to be done (a date picker, not typed text)
function testDate(t, onDone) {
  modal({ title: esc(t.n), size: 'narrow', body: `<div class="field"><label>Do this test on <span class="muted">(optional)</span></label><input type="date" id="td" value="${esc(t.on || '')}" min="${V.date.slice(0, 10)}"></div>`,
    foot: `<button class="btn ghost" data-clr>No date</button><button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) {
      $('[data-clr]', el).onclick = () => { delete t.on; changed(); close(); onDone(); };
      $('[data-ok]', el).onclick = () => { const d = $('#td', el).value; if (d) t.on = d; else delete t.on; changed(); close(); onDone(); };
    } });
}

// ---------- Plans (diet & exercise) ----------
function drawPlans() {
  const body = $('#cbody');
  const plans = S.clinicLib?.plans || [];
  body.innerHTML = `<section class="cpane"><div class="tabs"><button class="on">Diet &amp; exercise plans</button></div>
    ${plans.length ? plans.map((p, i) => { const on = V.plans.some((x) => x.n === p.n); return `<div class="card" style="padding:12px"><div class="card-h"><b>${esc(p.n)}</b><span class="badge gray">${esc(p.type)}</span><div class="right"><button class="btn sm ${on ? 'primary' : ''}" data-pl="${i}">${on ? '✓ Added to Rx' : 'Add to Rx'}</button></div></div><details><summary class="muted small" style="cursor:pointer">Show plan</summary><ul class="small">${p.items.map(([a, b]) => `<li><b>${esc(a)}</b> ${esc(b)}</li>`).join('')}</ul></details></div>`; }).join('') : '<div class="empty">Diet and exercise plans come with your patient data import.</div>'}</section>`;
  $$('[data-pl]', body).forEach((b) => (b.onclick = () => { const p = plans[+b.dataset.pl]; const i = V.plans.findIndex((x) => x.n === p.n); if (i >= 0) V.plans.splice(i, 1); else V.plans.push({ n: p.n, type: p.type, items: p.items }); changed(); drawPlans(); updateCounts(); }));
}

// ---------- Preview ----------
function drawPreview() {
  const body = $('#cbody');
  const fu = V.followUp || {};
  // the LMP line is offered for a new visit only; an old visit keeps whatever it had
  const menDefault = !editingId && P.menstrual?.lmp ? `LMP ${fmtDN(P.menstrual.lmp)}` : '';
  body.innerHTML = `<div class="prevwrap"><aside class="prevside">
    <button class="btn primary block" id="pv-bill">Create Bill / Payment</button>
    <div class="card" style="padding:12px"><div class="card-h"><h3>Follow Up</h3><div class="right"><button class="link red" id="fu-reset">Reset</button></div></div>
      <div class="chips">${[['3d', 3], ['5d', 5], ['1w', 7], ['2w', 14], ['1m', 30], ['45d', 45], ['3m', 90], ['6m', 180], ['1y', 365]].map(([l, d]) => `<button class="chip sm ${fu.days === d ? 'on' : ''}" data-fd="${d}">${l}</button>`).join('')}</div>
      <div class="field"><label>Date</label><input type="date" id="fu-date" value="${esc(fu.date || '')}" min="${esc(V.date.slice(0, 10))}"></div>
      <div class="field" style="margin:0"><label>Note</label><input id="fu-note" value="${esc(fu.note || '')}" placeholder="Add follow up note (e.g. Review with reports)"></div></div>
    <div class="card" style="padding:12px"><h3>Refer to</h3><div class="grid2"><input id="rf-n" placeholder="Doctor" value="${esc(V.refer?.[0]?.n || '')}"><input id="rf-s" placeholder="Speciality / hospital" value="${esc(V.refer?.[0]?.spec || '')}"></div><input id="rf-note" placeholder="Reason" value="${esc(V.refer?.[0]?.note || '')}" style="margin-top:8px"></div>
    <div class="card" style="padding:12px"><h3>On this prescription</h3>
      <label class="check"><input type="checkbox" id="pv-obs" ${V.printObs ? 'checked' : ''}> Obstetric history</label>
      <div class="field"><label>Menstrual history line</label><input id="pv-men" value="${esc(V.menstrualNote ?? menDefault)}"></div>
      <div class="row"><select id="pv-layout" style="width:auto">${[['table', 'Medicine table'], ['list', 'Medicine list']].map(([k, l]) => `<option value="${k}" ${S.settings.medLayout === k ? 'selected' : ''}>${l}</option>`).join('')}</select><a href="#/settings/print" class="small">All print settings</a></div></div>
    <div class="card" style="padding:12px"><div class="field" style="margin:0"><label>Visit date &amp; time</label><input type="datetime-local" id="pv-date" value="${esc(V.date)}"></div></div>
    <button class="btn wa block" id="pv-wa">Save &amp; send on WhatsApp</button>
  </aside><div class="prevpage"><div class="paper" id="paper"></div></div></div>`;
  const paint = () => {
    const paper = $('#paper');
    if (!V || !paper) return;
    paper.setAttribute('style', paperStyle());
    paper.innerHTML = rxHtml(snapshot(), P, { vitals: V.vitals, labs: ctx.labs.filter((l) => l.visitId === V.id) });
    const avail = $('.prevpage').clientWidth - 36;
    paper.style.zoom = Math.min(1, avail / paper.offsetWidth); // shrink the A4 page to fit the screen
  };
  window.onresize = () => { if ($('#paper')) paint(); };
  // typed values go into the visit at once (so Save right after typing keeps them); only the repaint waits
  const later = debounce(() => { if ($('#paper')) paint(); }, 200);
  const setFu = (patch, now = true) => { V.followUp = { ...V.followUp, ...patch }; Object.keys(V.followUp).forEach((k) => !V.followUp[k] && delete V.followUp[k]); changed(); now ? paint() : later(); };
  $$('[data-fd]', body).forEach((b) => (b.onclick = () => { const d = +b.dataset.fd; $$('[data-fd]', body).forEach((x) => x.classList.toggle('on', x === b)); const date = addDays(V.date.slice(0, 10), d); $('#fu-date').value = date; setFu({ days: d, date }); }));
  $('#fu-date').onchange = (e) => { if (e.target.value && e.target.value < V.date.slice(0, 10)) { toast('The follow-up is before the visit date'); e.target.value = V.followUp.date || ''; return; } $$('[data-fd]', body).forEach((x) => x.classList.remove('on')); setFu({ date: e.target.value, days: e.target.value ? daysBetween(V.date.slice(0, 10), e.target.value) : 0 }); };
  $('#fu-note').oninput = (e) => setFu({ note: e.target.value.trim() }, false);
  $('#fu-reset').onclick = () => { V.followUp = {}; changed(); drawPreview(); };
  const ref = () => { const r = { n: $('#rf-n').value.trim(), spec: $('#rf-s').value.trim(), note: $('#rf-note').value.trim() }; V.refer = r.n || r.spec || r.note ? [r] : []; changed(); later(); };
  ['#rf-n', '#rf-s', '#rf-note'].forEach((s) => ($(s).oninput = ref));
  $('#pv-obs').onchange = (e) => { V.printObs = e.target.checked; changed(); paint(); };
  $('#pv-men').oninput = (e) => { V.menstrualNote = e.target.value; changed(); later(); };
  $('#pv-layout').onchange = async (e) => { const { saveSettings } = await import('./state.js'); await saveSettings({ medLayout: e.target.value }); paint(); };
  $('#pv-date').onchange = (e) => {
    if (!e.target.value) return;
    V.date = e.target.value.slice(0, 16);
    // a preset follow-up ("2w") moves with the visit date
    if (V.followUp?.days && V.followUp.date && $('[data-fd].on')) { V.followUp.date = addDays(V.date.slice(0, 10), V.followUp.days); $('#fu-date').value = V.followUp.date; }
    $('#fu-date').min = V.date.slice(0, 10);
    changed(); paint();
  };
  $('#pv-bill').onclick = () => billModal(P, V);
  // open the window first (browsers only allow it straight from the tap), then save and leave the consult like Save does
  $('#pv-wa').onclick = async () => {
    if (!P.mobile) return toast('No mobile number for this patient');
    const p = P, w = window.open('', '_blank');
    const v = await save(false);
    if (!v) return w?.close();
    const url = waLink(p.mobile, rxText(v, p), S.settings.cc);
    if (w && !w.closed) w.location = url;
    // the browser blocked the window (installed iPad app): offer a button, which is a fresh tap
    else setTimeout(() => modal({ title: 'Send on WhatsApp', size: 'narrow', body: '<p>The prescription is saved.</p>', foot: `<a class="btn wa" href="${url}" target="_blank" rel="noopener" data-x2>Open WhatsApp</a>`, onMount: (el, close) => { $('[data-x2]', el).addEventListener('click', () => setTimeout(close, 300)); } }), 300);
  };
  if (V.menstrualNote === undefined && menDefault) V.menstrualNote = menDefault;
  paint();
}
// gynae snapshot stored with the visit, as the old app did
function snapshot() {
  // editing an old visit keeps what was true on its day; it never takes on today's pregnancy
  if (editingId && V.gynae) return V;
  const d = V.date.slice(0, 10);
  const cur = pregInfo(P);
  const preg = cur && d >= cur.lmp ? cur : null;
  const g = P.obstetric?.gpale;
  // during a pregnancy only the pregnancy's own LMP is kept (none if it was dated by USG), so it matches the EDD
  const lmp = preg ? '' : P.menstrual?.lmp && d >= P.menstrual.lmp ? P.menstrual.lmp : '';
  V.gynae = { ...(g ? { gpale: g } : {}), ...(lmp ? { lmp } : {}), ...(preg ? { pregnant: 1, ...(preg.lmpKnown ? { lmp: preg.lmp } : {}), edd: preg.edd, ga: gaOn(preg.lmp, d), ...(preg.eddUsg ? { eddUsg: preg.eddUsg } : {}) } : {}) };
  if (!Object.keys(V.gynae).length) delete V.gynae;
  return V;
}

// ---------- save ----------
let saving = false;
async function save(print) {
  if (saving || !V) return false; // a double tap saves once
  saving = true;
  try { return await doSave(print); } finally { saving = false; }
}
async function doSave(print) {
  snapshot();
  const empty = !V.complaints.length && !V.findings.length && !V.diagnosis.length && !V.meds.length && !V.tests.length && !V.advice.length && !V.procedures.length;
  if (empty && !(await confirmBox('This prescription is empty. Save anyway?', 'Save'))) return false;
  // vitals rows for the visit date (replace any earlier rows from this visit)
  const d = V.date.slice(0, 10);
  const old = ctx.vitals.filter((r) => r.visitId === V.id || (r.date === d && editingId && V.src === 'import'));
  for (const r of old) await DB.del('vitals', r.id);
  const rows = Object.entries(V.vitals || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => ({ id: `vt-${V.id}-${k}`.replace(/_/g, '-'), patientId: P.id, date: d, k, v: String(v), visitId: V.id }));
  if (rows.length) await DB.putMany('vitals', rows, null, { stamp: true });
  const v = clone(V); delete v.vitals;
  if (rows.length) v.vitals = Object.fromEntries(rows.map((r) => [r.k, r.v]));
  dirty = false; cancelDraft();
  await saveVisit(v);
  await DB.kvDel('draft:' + (editingId || P.id));
  setLeaveGuard(null);
  toast('Prescription saved');
  if (print) printDoc(rxHtml(v, P, { vitals: V.vitals, labs: ctx.labs.filter((l) => l.visitId === V.id) }));
  const pid = P.id;
  V = null; // closed: nothing typed from here on can bring the visit back as a draft
  setTimeout(() => go(`#/clinic/${encodeURIComponent(pid)}`), print ? 400 : 0);
  return v;
}
async function saveAsTemplate() {
  const n = await promptBox('Template name', V.diagnosis[0]?.n || V.complaints[0]?.n || '');
  if (!n) return;
  S.templates.push({ id: uid('tpl'), n, complaints: clone(V.complaints), findings: clone(V.findings), diagnosis: clone(V.diagnosis), meds: clone(V.meds), tests: clone(V.tests), advice: clone(V.advice), procedures: clone(V.procedures) });
  await saveTemplates(); toast('Template saved');
}
function applyTemplate(t) {
  const add = (k, keyFn = (x) => norm(x.n || x)) => { for (const x of t[k] || []) if (!V[k].some((y) => keyFn(y) === keyFn(x))) V[k].push(clone(x)); };
  ['complaints', 'findings', 'diagnosis', 'meds', 'tests', 'advice', 'procedures'].forEach((k) => add(k));
  changed(); toast(`Applied “${t.n}”`); sub.med = 'meds'; draw();
}

// ---------- top toolbar panels ----------
function tool(k) {
  const redraw = () => { ctx.p = P = S.patients.get(P.id); draw(); };
  if (k === 'men') return menstrualEditor(P, redraw);
  if (k === 'obs') return obstetricEditor(P, redraw);
  if (k === 'med') return historyEditor(P, redraw);
  if (k === 'labs') return labEditor(P, (rows) => { ctx.labs.push(...rows); draw(); }, { visitId: V.id });
  if (k === 'vit') return vitalsPanel();
  if (k === 'anc') return ancPanel();
  if (k === 'notes') return notesPanel();
  if (k === 'tmpl') { sub.med = 'tmpl'; tab = 'treat'; return draw(); }
  if (k === 'att') return attachPanel();
}
function vitalsPanel() {
  const f = [['sys', 'Systolic', 'mmHg'], ['dia', 'Diastolic', 'mmHg'], ['pulse', 'Pulse', '/min'], ['weight', 'Weight', 'kg'], ['height', 'Height', 'cm'], ['bmi', 'BMI', 'kg/m²'], ['temp', 'Temperature', '°F'], ['spo2', 'SpO2', '%'], ['rbs', 'Random blood sugar', 'mg/dl'], ['fundal', 'Fundal height', 'cm']];
  const last = {}; for (const r of ctx.vitals.slice().sort((a, b) => a.date.localeCompare(b.date))) last[r.k] = r.v;
  modal({ title: 'Vitals', body: `<div class="grid2">${f.map(([k, l, u]) => `<div class="field"><label>${l} <span class="muted">${u}</span></label><input data-k="${k}" inputmode="decimal" value="${esc(V.vitals?.[k] || (k === 'height' ? last.height || '' : ''))}" placeholder="${esc(last[k] ? 'last ' + last[k] : '')}"></div>`).join('')}</div>`,
    foot: `<button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) {
      const bmi = () => { const w = +$('[data-k=weight]', el).value, h = +$('[data-k=height]', el).value / 100; if (w && h) $('[data-k=bmi]', el).value = (w / (h * h)).toFixed(1); };
      $('[data-k=weight]', el).oninput = bmi; $('[data-k=height]', el).oninput = bmi;
      $('[data-ok]', el).onclick = () => { V.vitals = Object.fromEntries($$('[data-k]', el).map((i) => [i.dataset.k, i.value.trim()]).filter(([, v]) => v)); changed(); close(); draw(); };
    } });
}
const ANC_FIELDS = [['P/A Uterus', ['12-14 wks', '14-16 wks', '16-18 wks', '18-20 wks', '20-22 wks', '22-24 wks', '24-26 wks', '26-28 wks', '28-30 wks', '30-32 wks', '32-34 wks', '34-36 wks', '36 wks', '38 wks', '40 wks', 'Not palpable']], ['Fetus', ['Single', 'Twins', 'Triplets']], ['Fetal Presentation', ['Cephalic', 'Breech', 'Transverse', 'Oblique', 'Unstable']], ['Fetal Heart Rate', ['Present', 'Regular', 'Absent', '<120/min', '120-160/min', '>160/min']], ['Fetal Movement', ['Present', 'Reduced', 'Absent']]];
function ancPanel() {
  const preg = pregInfo(P);
  if (!preg) {
    return modal({ title: 'ANC', body: `<div class="empty"><p>The chart appears once the patient is marked pregnant with an LMP.</p><button class="btn primary" id="mk">Mark as pregnant</button></div>`, onMount(el, close) { $('#mk', el).onclick = () => { close(); obstetricEditor(P, () => { P = S.patients.get(P.id); draw(); ancPanel(); }); }; } });
  }
  const cur = (n) => { const f = V.findings.find((x) => x.n.toLowerCase() === n.toLowerCase()); return f ? (f.h || []).map((h) => h[1]).join(', ') : ''; };
  const rows = ancRows(ctx, preg.lmp);
  modal({
    title: `ANC · ${esc(gaOn(preg.lmp, V.date.slice(0, 10)))}`, size: 'wide',
    body: `<div class="row wrap small" style="gap:18px;margin-bottom:12px"><span><b>${gpalHtml(P.obstetric?.gpale || {})}</b></span><span><b>LMP:</b> ${fmtDL(preg.lmp)}</span><span><b>EDD (LMP):</b> ${fmtDL(preg.edd)}</span><span><b>EDD (USG):</b> ${preg.eddUsg ? fmtDL(preg.eddUsg) : '-'}</span></div>
      <div class="grid4"><div class="field"><label>BP systolic</label><input data-v="sys" value="${esc(V.vitals?.sys || '')}" inputmode="numeric"></div><div class="field"><label>BP diastolic</label><input data-v="dia" value="${esc(V.vitals?.dia || '')}" inputmode="numeric"></div><div class="field"><label>Weight kg</label><input data-v="weight" value="${esc(V.vitals?.weight || '')}" inputmode="decimal"></div><div class="field"><label>Fundal ht cm</label><input data-v="fundal" value="${esc(V.vitals?.fundal || '')}" inputmode="decimal"></div></div>
      ${ANC_FIELDS.map(([n, o]) => `<div class="optrow"><div class="q">${n}</div><div class="chips" style="margin:0" data-a="${esc(n)}">${o.map((x) => `<button class="chip sm ${cur(n).split(', ').includes(x) ? 'on' : ''}">${esc(x)}</button>`).join('')}</div></div>`).join('')}
      <div class="field"><label>USG findings</label><input id="anc-usg" value="${esc(V.ancUsg || '')}" placeholder="e.g. SLIUP 28w2d, AFI 12, placenta posterior, EFW 1.2 kg"></div>
      ${rows.length ? `<details><summary class="muted" style="cursor:pointer">Earlier ANC visits (${rows.length})</summary><div class="tscroll"><table class="t anc"><tbody>${[['GA', 'ga'], ['BP', 'bp'], ['Weight', 'wt'], ['P/A Uterus', 'ut'], ['Fundal', 'fh'], ['Presentation', 'pres'], ['FHR', 'fhr'], ['USG', 'usg']].map(([l, k]) => `<tr><td>${l}</td>${rows.map((r) => `<td>${esc(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>` : ''}`,
    foot: `<button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) {
      el.addEventListener('click', (e) => { const c = e.target.closest('[data-a] .chip'); if (!c) return; const multi = c.parentElement.dataset.a === 'Fetal Heart Rate'; if (!multi) $$('.chip', c.parentElement).forEach((x) => x !== c && x.classList.remove('on')); c.classList.toggle('on'); });
      $('[data-ok]', el).onclick = () => {
        V.vitals ||= {};
        $$('[data-v]', el).forEach((i) => { if (i.value.trim()) V.vitals[i.dataset.v] = i.value.trim(); else delete V.vitals[i.dataset.v]; });
        for (const [n] of ANC_FIELDS) {
          const vals = $$(`[data-a="${n}"] .chip.on`, el).map((c) => c.textContent);
          const i = V.findings.findIndex((x) => x.n.toLowerCase() === n.toLowerCase());
          if (vals.length) { const def = symptomDef(n); const it = i >= 0 ? V.findings[i] : { id: def?.id, n, f: 1, g: 'ANC' }; it.h = [['', vals.join(', ')]]; if (i < 0) V.findings.push(it); }
          else if (i >= 0) V.findings.splice(i, 1);
        }
        V.ancUsg = $('#anc-usg', el).value.trim(); if (!V.ancUsg) delete V.ancUsg;
        changed(); close(); draw();
      };
    },
  });
}
function notesPanel() {
  modal({ title: 'Notes', body: `<div class="field"><label>Rx note <span class="muted">(printed on the prescription)</span></label><textarea id="n-rx" rows="3">${esc(V.rxNote || '')}</textarea></div><div class="field"><label>Private note <span class="muted">(only you see this)</span></label><textarea id="n-pv" rows="4">${esc(V.privateNote || '')}</textarea></div>`,
    foot: `<button class="btn primary" data-ok>Done</button>`,
    onMount(el, close) { $('[data-ok]', el).onclick = () => { V.rxNote = $('#n-rx', el).value.trim(); V.privateNote = $('#n-pv', el).value.trim(); changed(); close(); draw(); }; } });
}
function attachPanel() {
  modal({ title: 'Attachment', size: 'narrow', body: `<p class="muted">Add a photo or PDF of a report, USG or scan to this patient's file.</p><label class="btn primary block">Choose photo or PDF<input type="file" id="at-f" accept="image/*,application/pdf" hidden></label>`,
    onMount(el, close) {
      $('#at-f', el).onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        if (await addAttachment(P.id, f, V.id)) close();
      };
    } });
}
