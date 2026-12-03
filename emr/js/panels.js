// Editors shared by the clinic workspace and the consultation screen.
import * as DB from './db.js';
import { S, savePatient, nextOfficeId, searchLib, libById, checkPregDates } from './state.js';
import { $, $$, esc, modal, toast, promptBox, confirmBox, ymd, age, ageYears, dobFromAge, eddFromLmp, gaOn, addDays, uid, norm, debounce, fmtDN } from './util.js';

const opt = (arr, cur) => arr.map((o) => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('');
export const RISK_FLAGS = ['Hypertension', 'Diabetes', 'GDM', 'Hypothyroid', 'PCOS', 'Asthma', 'Previous LSCS', 'Rh negative', 'Anaemia', 'Twins', 'IVF pregnancy', 'Bad obstetric history', 'Thalassemia trait', 'Epilepsy', 'Heart disease'];

// ---------- add / edit patient ----------
export function patientForm(p = null, onSaved) {
  const isNew = !p;
  p = p ? structuredClone(p) : { sex: 'Female' };
  const yrs = p.dob ? ageYears(p.dob) : '';
  modal({
    title: isNew ? 'Add patient' : 'Edit patient', size: 'wide',
    body: `<div class="tabs" style="position:static"><button class="on" data-t="1">Personal</button><button data-t="2">Additional</button><button data-t="3">Address</button></div>
    <div data-p="1"><div class="grid2">
      <div class="field"><label>Full name *</label><input id="f-name" value="${esc(p.name)}" autocomplete="off"></div>
      <div class="field"><label>Mobile *</label><input id="f-mobile" value="${esc(p.mobile)}" inputmode="tel" autocomplete="off"></div>
      <div class="field"><label>Sex</label><select id="f-sex">${opt(['Female', 'Male', 'Other'], p.sex)}</select></div>
      <div class="row"><div class="field grow"><label>Age (years)</label><input id="f-age" type="number" min="0" max="120" value="${esc(yrs)}"></div><div class="field grow"><label>or date of birth</label><input id="f-dob" type="date" max="${ymd()}" value="${p.dobEstimated ? '' : esc(p.dob || '')}"></div></div>
      <div class="field"><label>Office ID</label><input id="f-office" value="${esc(p.officeId || '')}" placeholder="${esc(nextOfficeId())} (automatic)"></div>
      <div class="field"><label>Blood group</label><select id="f-bg">${opt(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], p.bloodGroup || '')}</select></div>
    </div><p class="muted small" id="f-dupe"></p></div>
    <div data-p="2" hidden><div class="grid2">
      <div class="field"><label>Husband / relative name</label><input id="f-rel" value="${esc(p.relative)}"></div>
      <div class="field"><label>Second mobile</label><input id="f-mobile2" value="${esc(p.mobile2)}" inputmode="tel"></div>
      <div class="field"><label>Email</label><input id="f-email" type="email" value="${esc(p.email)}"></div>
      <div class="field"><label>Profession</label><input id="f-prof" value="${esc(p.profession)}"></div>
      <div class="field"><label>Referred by</label><input id="f-ref" value="${esc(p.referredBy)}"></div>
      <div class="field"><label>Preferred language</label><input id="f-lang" value="${esc(p.language)}" placeholder="Hindi, English…"></div>
    </div><div class="field"><label>Notes</label><textarea id="f-notes" rows="2">${esc(p.notes)}</textarea></div></div>
    <div data-p="3" hidden><div class="field"><label>Address</label><textarea id="f-addr" rows="3">${esc(p.address)}</textarea></div></div>`,
    foot: `<button class="btn ghost" data-x2>Cancel</button><button class="btn primary" data-save>${isNew ? 'Add patient' : 'Save'}</button>`,
    onMount(el, close) {
      $$('.tabs button', el).forEach((b) => (b.onclick = () => { $$('.tabs button', el).forEach((x) => x.classList.toggle('on', x === b)); $$('[data-p]', el).forEach((x) => (x.hidden = x.dataset.p !== b.dataset.t)); }));
      $('[data-x2]', el).onclick = close;
      // the age box follows the date of birth, so clearing the date clears the age too
      $('#f-dob', el).oninput = $('#f-dob', el).onchange = () => { const d = $('#f-dob', el).value; $('#f-age', el).value = d ? ageYears(d) : ''; };
      $('#f-mobile', el).oninput = debounce(() => {
        const m = $('#f-mobile', el).value.replace(/\D/g, '');
        const same = m.length >= 10 ? [...S.patients.values()].filter((x) => x.mobile?.replace(/\D/g, '').endsWith(m.slice(-10)) && x.id !== p.id) : [];
        $('#f-dupe', el).textContent = same.length ? `Also on this number: ${same.map((x) => x.name).join(', ')}` : '';
      }, 250);
      $('[data-save]', el).onclick = async () => {
        const v = (id) => $(id, el).value.trim();
        if (!v('#f-name')) return toast('Enter the patient name');
        if (v('#f-mobile').replace(/\D/g, '').length < 10) return toast('Enter a 10-digit mobile number');
        if (v('#f-dob') && v('#f-dob') > ymd()) return toast('The date of birth is in the future');
        if (v('#f-age') !== '' && (+v('#f-age') < 0 || +v('#f-age') > 120)) return toast('Enter an age between 0 and 120');
        const oid = v('#f-office').toLowerCase();
        const clash = oid && [...S.patients.values()].find((x) => x.id !== p.id && String(x.officeId || '').toLowerCase() === oid);
        if (clash) return toast(`Office ID ${v('#f-office')} is already used by ${clash.name}`);
        p.name = v('#f-name'); p.mobile = v('#f-mobile'); p.sex = v('#f-sex');
        if (v('#f-dob')) { p.dob = v('#f-dob'); p.dobEstimated = 0; } else if (v('#f-age') !== '' && +v('#f-age') !== yrs) { p.dob = dobFromAge(+v('#f-age')); p.dobEstimated = 1; } else if (v('#f-age') === '') { p.dob = ''; }
        if (v('#f-office')) p.officeId = v('#f-office');
        Object.assign(p, { bloodGroup: v('#f-bg'), relative: v('#f-rel'), mobile2: v('#f-mobile2'), email: v('#f-email'), profession: v('#f-prof'), referredBy: v('#f-ref'), language: v('#f-lang'), notes: v('#f-notes'), address: v('#f-addr') });
        const saved = await savePatient(p);
        close(); toast(isNew ? 'Patient added' : 'Saved');
        onSaved?.(saved);
      };
    },
  });
}

// ---------- medical history ----------
export function historyEditor(p, onSaved) {
  const flags = new Set(p.flags || []);
  modal({
    title: 'Medical history', size: 'wide',
    body: `<div class="field"><label>High-risk / medical conditions</label><div class="chips" id="h-flags">${RISK_FLAGS.concat([...flags].filter((f) => !RISK_FLAGS.includes(f))).map((f) => `<button class="chip sm ${flags.has(f) ? 'on' : ''}" data-f="${esc(f)}">${esc(f)}</button>`).join('')}<button class="chip sm" data-add>+ Other</button></div></div>
    <div class="grid2">
      <div class="field"><label>Medical history</label><textarea id="h-med" rows="3">${esc(p.medicalHistory)}</textarea></div>
      <div class="field"><label>Allergies</label><textarea id="h-all" rows="3" placeholder="Drug / food allergies">${esc(p.allergies)}</textarea></div>
      <div class="field"><label>Surgical history</label><textarea id="h-sur" rows="3">${esc(p.surgicalHistory)}</textarea></div>
      <div class="field"><label>Family history</label><textarea id="h-fam" rows="3">${esc(p.familyHistory)}</textarea></div>
      <div class="field"><label>Current / long-term medication</label><textarea id="h-meds" rows="2">${esc(p.longTermMeds)}</textarea></div>
      <div class="field"><label>Personal history (diet, habits…)</label><textarea id="h-pers" rows="2">${esc(p.personalHistory)}</textarea></div>
    </div>`,
    foot: `<button class="btn primary" data-save>Save</button>`,
    onMount(el, close) {
      $('#h-flags', el).onclick = async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.add !== undefined) { const t = await promptBox('Add a condition'); if (t && !flags.has(t)) { flags.add(t); const nb = document.createElement('button'); nb.className = 'chip sm on'; nb.dataset.f = t; nb.textContent = t; b.before(nb); } return; }
        const f = b.dataset.f; flags.has(f) ? flags.delete(f) : flags.add(f); b.classList.toggle('on');
      };
      $('[data-save]', el).onclick = async () => {
        Object.assign(p, { flags: [...flags], medicalHistory: $('#h-med', el).value.trim(), allergies: $('#h-all', el).value.trim(), surgicalHistory: $('#h-sur', el).value.trim(), familyHistory: $('#h-fam', el).value.trim(), longTermMeds: $('#h-meds', el).value.trim(), personalHistory: $('#h-pers', el).value.trim() });
        await savePatient(p); close(); onSaved?.(p);
      };
    },
  });
}

// ---------- obstetric history (GPALE + each pregnancy) ----------
const TYPES = ['Pregnant', 'Para', 'Abortion', 'Ectopic', 'Molar'];
const MODES = { Para: ['NVD', 'LSCS', 'Instrumental', 'Assisted breech', 'Preterm NVD'], Abortion: ['Spontaneous', 'Medical (MTP pills)', 'Surgical (D&C / S&E)', 'Missed'], Ectopic: ['Medical (MTX)', 'Laparoscopy', 'Laparotomy'], Molar: ['Suction evacuation'], Pregnant: [] };
export function obstetricEditor(p, onSaved) {
  const o = structuredClone(p.obstetric || {});
  const rows = (o.pregnancies || []).map((x) => ({ ...x }));
  const g = { ...(o.gpale || {}) };
  const rowHtml = (r, i) => {
    const fixed = ['n', 'Type', 'Mode', 'Child', 'Date of delivery', 'Birth weight (kg)', 'Note', 'Notes', 'Pregnancy Start Date', 'EDD by USG', 'End Pregnancy', 'Pregnancy End Date'];
    const other = Object.entries(r).filter(([k]) => !fixed.includes(k)).map(([k, v]) => `${k}: ${v}`).join(', ');
    return `<div class="card" style="padding:12px;margin-bottom:10px" data-i="${i}">
      <div class="row wrap"><b style="min-width:30px">G${i + 1}</b>
        <select data-k="Type" style="width:auto">${opt(TYPES, r.Type || 'Para')}</select>
        ${r.Type === 'Pregnant' ? `<label class="row" style="margin:0">LMP <input type="date" max="${ymd()}" data-k="Pregnancy Start Date" value="${esc(r['Pregnancy Start Date'] || o.current?.LMP || '')}" style="width:auto"></label>
          <label class="row" style="margin:0">EDD by USG <input type="date" data-k="EDD by USG" value="${esc(r['EDD by USG'] || '')}" style="width:auto"></label>`
        : `<input data-k="Mode" list="dl-mode-${esc(r.Type || 'Para')}" value="${esc(r.Mode || '')}" placeholder="Mode" style="width:150px">
          <datalist id="dl-mode-${esc(r.Type || 'Para')}">${(MODES[r.Type || 'Para'] || []).map((m) => `<option>${esc(m)}</option>`).join('')}</datalist>
          ${r.Type === 'Para' || !r.Type ? `<select data-k="Child" style="width:auto">${opt(['', 'Male', 'Female', 'Twins', 'IUD / stillbirth'], r.Child || '')}</select><input data-k="Birth weight (kg)" value="${esc(r['Birth weight (kg)'] || '')}" placeholder="Wt kg" style="width:80px">` : ''}
          <input data-k="Date of delivery" value="${esc(r['Date of delivery'] || r['Pregnancy End Date'] || '')}" placeholder="Year / date" style="width:110px">`}
        <button class="icon-btn right" data-del title="Remove">🗑</button></div>
      <input data-k="Note" value="${esc(r.Note || r.Notes || '')}" placeholder="Notes (e.g. IVF conception, PPH, indication for LSCS)" style="margin-top:8px">
      ${other ? `<div class="tiny muted" style="margin-top:4px">Imported: ${esc(other)}</div>` : ''}</div>`;
  };
  modal({
    title: 'Obstetric history', size: 'wide',
    body: `<div class="row wrap" style="gap:14px;margin-bottom:12px">${['G', 'P', 'A', 'L', 'E'].map((k) => `<label class="row" style="margin:0;font-size:1.1rem;font-weight:600">${k}<input data-g="${k}" type="number" min="0" value="${esc(g[k] ?? '')}" style="width:64px"></label>`).join('')}<button class="btn sm ghost" data-auto>Count from list</button></div>
      <div id="o-rows"></div><div class="row"><button class="btn sm" data-addp>+ Add previous pregnancy</button><button class="btn sm primary" data-addc>🤰 Mark currently pregnant</button></div>`,
    foot: `<button class="btn primary" data-save>Save</button>`,
    onMount(el, close) {
      const box = $('#o-rows', el);
      const draw = () => { box.innerHTML = rows.map(rowHtml).join('') || '<p class="muted">No pregnancies recorded.</p>'; };
      const sync = () => { $$('[data-i]', box).forEach((c) => { const r = rows[+c.dataset.i]; $$('[data-k]', c).forEach((inp) => { const k = inp.dataset.k; if (inp.value) r[k] = inp.value; else delete r[k]; if (k === 'Note') delete r.Notes; }); }); };
      box.onchange = (e) => {
        sync();
        if (e.target.dataset.k === 'Type') {
          const r = rows[+e.target.closest('[data-i]').dataset.i];
          if (r.Type !== 'Pregnant') { delete r['Pregnancy Start Date']; delete r['EDD by USG']; }
          draw();
        }
      };
      box.onclick = (e) => { if (e.target.closest('[data-del]')) { sync(); rows.splice(+e.target.closest('[data-i]').dataset.i, 1); draw(); } };
      $('[data-addp]', el).onclick = () => { sync(); rows.push({ Type: 'Para' }); draw(); };
      $('[data-addc]', el).onclick = () => { sync(); if (rows.some((r) => r.Type === 'Pregnant')) return toast('Already marked pregnant'); rows.push({ Type: 'Pregnant', 'Pregnancy Start Date': p.menstrual?.lmp || '' }); draw(); };
      $('[data-auto]', el).onclick = () => { sync(); const c = (t) => rows.filter((r) => r.Type === t).length; const set = (k, v) => ($(`[data-g=${k}]`, el).value = v); set('G', rows.length); set('P', c('Para')); set('A', c('Abortion') + c('Molar')); set('E', c('Ectopic') || ''); set('L', rows.filter((r) => r.Type === 'Para' && r.Child !== 'IUD / stillbirth').reduce((a, r) => a + (r.Child === 'Twins' ? 2 : 1), 0)); };
      draw();
      $('[data-save]', el).onclick = async () => {
        sync();
        const pr = rows.find((r) => r.Type === 'Pregnant');
        // check the dates only when they were entered or changed now, not on every edit of an old chart
        const was = (p.obstetric?.pregnancies || []).find((r) => r.Type === 'Pregnant') || {};
        const touched = pr && (!was.Type || pr['Pregnancy Start Date'] !== was['Pregnancy Start Date'] || pr['EDD by USG'] !== was['EDD by USG']);
        if (pr && touched) {
          if (!pr['Pregnancy Start Date'] && !pr['EDD by USG']) return toast('Enter the LMP, or the EDD by USG if the LMP is not known');
          const bad = checkPregDates(pr['Pregnancy Start Date'], pr['EDD by USG']);
          if (bad && (bad.includes('future') || !(await confirmBox(`${bad} Save anyway?`, 'Save anyway')))) return bad.includes('future') ? toast(bad) : undefined;
        }
        const gp = {}; $$('[data-g]', el).forEach((i) => { if (i.value !== '') gp[i.dataset.g] = i.value; });
        o.gpale = gp;
        o.pregnancies = rows.map((r, i) => ({ ...r, n: `G${i + 1}` }));
        const cur = o.pregnancies.find((r) => r.Type === 'Pregnant');
        if (cur && cur['Pregnancy Start Date']) o.current = { ...(o.current || {}), LMP: cur['Pregnancy Start Date'], 'EDD by date': eddFromLmp(cur['Pregnancy Start Date']), 'Gestational age': gaOn(cur['Pregnancy Start Date']) };
        else delete o.current;
        p.obstetric = o;
        await savePatient(p); close(); onSaved?.(p);
      };
    },
  });
}

// ---------- menstrual history ----------
export function menstrualEditor(p, onSaved) {
  const m = { ...(p.menstrual || {}) };
  const f = (k, label, html) => `<div class="field"><label>${label}</label>${html}</div>`;
  const sel = (k, arr) => `<select data-k="${k}">${opt(['', ...arr], m[k] || '')}</select>`;
  modal({
    title: 'Menstrual history',
    body: `<div class="grid2">
      ${f('lmp', 'LMP', `<input type="date" data-k="lmp" value="${esc(m.lmp || '')}">`)}
      ${f('Cycle', 'Cycle', sel('Cycle', ['Regular', 'Irregular', 'Menopause', 'Amenorrhoea']))}
      ${f('Interval of cycle (days)', 'Interval (days)', `<input data-k="Interval of cycle (days)" value="${esc(m['Interval of cycle (days)'] || '')}" placeholder="28-30">`)}
      ${f('Duration of menstrual flow (in days)', 'Duration of flow (days)', `<input data-k="Duration of menstrual flow (in days)" value="${esc(m['Duration of menstrual flow (in days)'] || '')}" placeholder="4-5">`)}
      ${f('Flow', 'Flow', sel('Flow', ['Normal', 'Scanty', 'Heavy', 'Heavy with clots']))}
      ${f('Pain', 'Pain', sel('Pain', ['None', 'Mild', 'Moderate', 'Severe']))}
      ${f('Age at menarche', 'Age at menarche', `<input data-k="Age at menarche" value="${esc(m['Age at menarche'] || '')}">`)}
      ${f('Number of pads per day', 'Pads per day', `<input data-k="Number of pads per day" value="${esc(m['Number of pads per day'] || '')}">`)}
    </div>${f('Notes', 'Notes', `<textarea data-k="Notes" rows="2">${esc(m.Notes || '')}</textarea>`)}
    ${(m.lmpHistory || []).length > 1 ? `<p class="small muted">Earlier LMPs: ${m.lmpHistory.slice(-8).reverse().map(fmtDN).join(', ')}</p>` : ''}`,
    foot: `<button class="btn primary" data-save>Save</button>`,
    onMount(el, close) {
      $('[data-save]', el).onclick = async () => {
        $$('[data-k]', el).forEach((i) => { if (i.value.trim()) m[i.dataset.k] = i.value.trim(); else delete m[i.dataset.k]; });
        if (m.lmp) m.lmpHistory = [...new Set([...(m.lmpHistory || []), m.lmp])].sort();
        p.menstrual = m; await savePatient(p); close(); onSaved?.(p);
      };
    },
  });
}

// ---------- lab results entry ----------
export function labEditor(p, onSaved, { date = ymd(), visitId = '' } = {}) {
  let test = null;
  modal({
    title: 'Add investigation results', size: 'wide',
    body: `<div class="row"><div class="search grow" style="margin:0"><input id="l-q" placeholder="Search test (e.g. CBC, TSH, NT scan)" autocomplete="off"></div><input id="l-date" type="date" value="${date}" max="${ymd()}" style="width:170px"></div>
      <div class="res" id="l-res" hidden></div><div id="l-form" style="margin-top:14px"></div>`,
    foot: `<button class="btn primary" data-save>Save results</button>`,
    onMount(el, close) {
      const q = $('#l-q', el), res = $('#l-res', el), form = $('#l-form', el);
      q.oninput = debounce(() => {
        const items = searchLib('tests', q.value, 15);
        res.hidden = !q.value.trim();
        res.innerHTML = items.map((t, i) => `<div data-i="${i}">${esc(t.n)} <span class="sub">${esc(t.type || '')}${t.p?.length ? ` · ${t.p.length} fields` : ''}</span></div>`).join('') + (q.value.trim() ? `<div data-new>Use “${esc(q.value.trim())}” with my own fields</div>` : '');
        res._items = items;
      }, 120);
      res.onclick = (e) => {
        const d = e.target.closest('div[data-i],div[data-new]'); if (!d) return;
        test = d.dataset.new !== undefined ? { n: q.value.trim(), p: [] } : res._items[+d.dataset.i];
        res.hidden = true; q.value = test.n;
        const params = test.p?.length ? test.p : [{ n: test.n, t: 'Text' }];
        form.innerHTML = `<table class="t"><thead><tr><th>Parameter</th><th>Value</th><th>Unit</th><th>Range</th></tr></thead><tbody>${params.map((x, i) => `<tr data-r="${i}"><td><input data-c="n" value="${esc(x.n)}"></td><td>${x.o?.length ? `<input data-c="v" list="lo${i}"><datalist id="lo${i}">${x.o.map((o) => `<option>${esc(o)}</option>`).join('')}</datalist>` : `<input data-c="v" ${x.t === 'Number' ? 'inputmode="decimal"' : ''}>`}</td><td><input data-c="unit" value="${esc(x.unit || '')}" style="width:90px"></td><td><input data-c="range" value="${esc(x.range || '')}" style="width:130px"></td></tr>`).join('')}</tbody></table>
          <button class="btn sm ghost" data-addrow style="margin-top:8px">+ Add field</button><div class="field" style="margin-top:10px"><label>Note</label><input id="l-note"></div>`;
        $('[data-addrow]', form).onclick = () => { const tb = $('tbody', form); const i = tb.children.length; tb.insertAdjacentHTML('beforeend', `<tr data-r="${i}"><td><input data-c="n"></td><td><input data-c="v"></td><td><input data-c="unit" style="width:90px"></td><td><input data-c="range" style="width:130px"></td></tr>`); };
        setTimeout(() => $('[data-c=v]', form)?.focus(), 20);
      };
      let busy = false;
      $('[data-save]', el).onclick = async () => {
        if (!test) return toast(q.value.trim() ? 'Pick the test from the list (or “Use … with my own fields”)' : 'Search for a test first');
        const d = $('#l-date', el).value || ymd();
        if (d > ymd()) return toast('The result date is in the future');
        if (busy) return;
        const note = $('#l-note', el)?.value.trim();
        const rows = $$('tr[data-r]', form).map((tr) => Object.fromEntries($$('[data-c]', tr).map((i) => [i.dataset.c, i.value.trim()]))).filter((r) => r.v);
        if (!rows.length) return toast('Enter at least one value');
        busy = true;
        const saved = rows.map((r) => ({ id: uid('lab'), patientId: p.id, date: d, testId: test.id || '', test: test.n, param: r.n, v: r.v, unit: r.unit, range: r.range, note, visitId }));
        await DB.putMany('labs', saved, null, { stamp: true });
        close(); toast('Results saved'); onSaved?.(saved);
      };
    },
  });
}
