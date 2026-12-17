// Settings: profile, letterhead & print, prescription content, medication defaults, billing,
// vaccines, patients & messages, security, backup & data, learned terms, app.
import * as DB from './db.js';
import { S, saveSettings, PRINT_ITEMS, importData, downloadBackup, buildBackup, wipeAll, removeMock, counts, forgetLearned, saveTemplates, DEFAULT_VACCINES } from './state.js';
import { $, $$, esc, toast, modal, confirmBox, promptBox, fileToDataURL, cleanSignature, shrinkImage, readMaybeGzip, gzip, download, ymd, fmtDL, uid, nowLocal, addDays } from './util.js';
import { topbar, setPin, go } from './main.js';
import { rxHtml, paperStyle, PAPER } from './rx.js';

const SECTIONS = [['profile', 'Doctor & clinic'], ['print', 'Letterhead & paper'], ['rx', 'Prescription content'], ['meds', 'Medication'], ['billing', 'Billing'], ['vaccines', 'Vaccines'], ['patients', 'Patients & messages'], ['security', 'Passcode'], ['reception', 'Reception sync'], ['data', 'Backup & data'], ['learned', 'Learned terms & templates'], ['app', 'App']];

export async function renderSettings(app, sec) {
  if (!SECTIONS.some(([k]) => k === sec)) sec = 'profile';
  app.innerHTML = `${topbar('Settings')}<div class="settings"><nav class="snav">${SECTIONS.map(([k, l]) => `<button data-go="#/settings/${k}" class="${k === sec ? 'on' : ''}">${l}</button>`).join('')}</nav><div class="sbody" id="sbody"></div></div>`;
  const body = $('#sbody');
  await ({ profile, print, rx, meds, billing, vaccines, patients, security, reception, data, learned, appSec })[sec === 'app' ? 'appSec' : sec](body);
}

// bind every [data-s] input to a settings key; saves as you type
function bind(el, after) {
  $$('[data-s]', el).forEach((i) => {
    const k = i.dataset.s;
    const [a, b] = k.split('.');
    const cur = b ? S.settings[a]?.[b] : S.settings[a];
    if (i.type === 'checkbox') i.checked = !!cur; else i.value = cur ?? '';
    i.addEventListener(i.type === 'checkbox' || i.tagName === 'SELECT' ? 'change' : 'input', async () => {
      // a number box being cleared to type a new value is not saved until it holds a number again
      if (i.type === 'number' && (i.value === '' || !Number.isFinite(+i.value))) return;
      let v = i.type === 'checkbox' ? i.checked : i.type === 'number' ? +i.value : i.value;
      // numbers are held to the box's own min / max (a lock time of -1 used to lock the app for good)
      if (i.type === 'number') {
        if (i.min !== '' && v < +i.min) v = +i.min;
        if (i.max !== '' && v > +i.max) v = +i.max;
        if (i.step === '' || Number.isInteger(+i.step)) v = Math.round(v);
      }
      if (b) await saveSettings({ [a]: { ...S.settings[a], [b]: v } }); else await saveSettings({ [a]: v });
      after?.();
    });
  });
}
const F = (label, inner, hint = '') => `<div class="field"><label>${label}</label>${inner}${hint ? `<div class="tiny muted" style="margin-top:3px">${hint}</div>` : ''}</div>`;
const I = (k, attrs = '') => `<input data-s="${k}" ${attrs}>`;
const SAMPLE = {
  p: { name: 'Sample Patient', sex: 'Female', dob: '1994-05-10', mobile: '9999999999', officeId: 'SD1001', obstetric: { gpale: { G: 2, P: 1, A: 0, L: 1 } }, menstrual: { lmp: '2026-08-21' } },
  v: { date: '2026-12-03T11:20', complaints: [{ n: 'Pregnancy', note: 'Second gravida' }, { n: 'Nausea', dur: '5', durT: 'Days' }], findings: [{ n: 'P/A', h: [['', 'Soft, non-tender']] }], diagnosis: [{ n: 'Pregnancy 15 weeks' }],
    meds: [{ n: 'Fol-XT', cat: 'Tablet', comp: 'L-methylfolate + Pyridoxal 5 Phosphate + Mecobalamin', q: '1', qt: 'tablet', f: 'Once a day', sch: '1,0,0', t: 'After Food', d: '1', dt: 'Months' }, { n: 'Shelcal XT', cat: 'Tablet', comp: 'Calcium + Vitamin D3', q: '1', qt: 'tablet', f: 'Once a day', sch: '0,0,1', t: 'After Food', d: '1', dt: 'Months' }],
    tests: [{ n: 'CBC - Complete Blood Count' }, { n: 'Ultrasound NT scan' }], advice: ['Plenty of fluids', 'Frequent small meals'], followUp: { date: '2026-12-17', note: 'Review with reports' }, gynae: { pregnant: 1, lmp: '2026-08-21', edd: '2027-05-28', ga: '14w 6d' } },
};
function preview(el, scale = 0.55) {
  const st = S.settings;
  const [w] = PAPER[st.paper] || PAPER.A4;
  el.innerHTML = `<div style="transform:scale(${scale});transform-origin:top left;width:${w * 37.8}px;height:0"><div class="paper" style="${paperStyle()}">${rxHtml(SAMPLE.v, SAMPLE.p, { vitals: { sys: 110, dia: 70, weight: 58 } })}</div></div>`;
  el.style.height = `${(PAPER[st.paper] || PAPER.A4)[1] * 37.8 * scale}px`;
  el.style.overflow = 'hidden';
}

// ---------- sections ----------
function profile(el) {
  el.innerHTML = `<div class="sgrid"><div class="card"><h2>Doctor &amp; clinic details</h2><p class="muted small">Changes save automatically and show on every prescription, including old ones when you print them again. Leave anything blank to hide it.</p>
    ${F('Doctor name', I('name', 'placeholder="Dr. …"'))}${F('Qualifications', I('qual', 'placeholder="MBBS, MS (Obs & Gynae)"'))}${F('Designation / speciality', I('spec'))}${F('Registration no.', I('reg'))}
    ${F('Clinic name', I('clinic'))}${F('Address', '<textarea data-s="address" rows="2"></textarea>')}${F('Timings', I('timings', 'placeholder="Mon–Sat 10 am – 1 pm, 5 – 8 pm"'))}
    <div class="grid2">${F('Phone', I('phone', 'type="tel"'))}${F('Email', I('email', 'type="email"'))}</div>${F('Website', I('website'))}${F('Footer note', '<textarea data-s="footer" rows="2"></textarea>')}</div>
    <div><div class="card"><h3>Preview</h3><div id="pv"></div></div></div></div>`;
  const pv = () => preview($('#pv', el), 0.5);
  bind(el, pv); pv();
}
function print(el) {
  el.innerHTML = `<div class="sgrid"><div>
    <div class="card"><h2>Letterhead</h2>
      ${F('Header', `<select data-s="headerMode"><option value="print">Print my letterhead on plain paper</option><option value="blank">I use pre-printed letterhead paper (leave space)</option></select>`)}
      ${F('Colour', I('color', 'type="color"'))}
      <div class="field"><label>Logo</label><div class="row"><div class="img-slot" id="logo-slot"></div><div><label class="btn sm ghost">Upload<input type="file" id="logo-f" accept="image/*" hidden></label> <button class="btn sm ghost" id="logo-del">Remove</button></div></div></div>
      <div class="field"><label>Signature</label><div class="row"><div class="img-slot" id="sig-slot"></div><div><label class="btn sm ghost">Upload<input type="file" id="sig-f" accept="image/*" hidden></label> <button class="btn sm ghost" id="sig-del">Remove</button><button class="btn sm ghost" id="sig-draw">Draw</button></div></div><div class="tiny muted">Sign on white paper and take a photo. The white background is removed for you.</div></div>
      ${F('Footer alignment', `<select data-s="footerAlign"><option>left</option><option>center</option><option>right</option></select>`)}</div>
    <div class="card"><h2>Paper</h2>
      <div class="grid2">${F('Paper size', `<select data-s="paper">${Object.keys(PAPER).map((k) => `<option>${k}</option>`).join('')}</select>`)}${F('Font size (pt)', I('fontSize', 'type="number" min="8" max="18" step="0.5"'))}</div>
      ${F('Font', `<select data-s="font"><option value="Arial, Helvetica, sans-serif">Arial</option><option value="'Segoe UI', Roboto, sans-serif">Segoe UI</option><option value="Georgia, 'Times New Roman', serif">Georgia</option><option value="'Times New Roman', serif">Times New Roman</option><option value="Verdana, sans-serif">Verdana</option></select>`)}
      <div class="grid4">${F('Top cm', I('mTop', 'type="number" step="0.1" min="0"'))}${F('Bottom cm', I('mBottom', 'type="number" step="0.1" min="0"'))}${F('Left cm', I('mLeft', 'type="number" step="0.1" min="0"'))}${F('Right cm', I('mRight', 'type="number" step="0.1" min="0"'))}</div>
      <p class="tiny muted">The old app printed with 4 cm top and bottom margins on pre-printed paper.</p>
      <button class="btn" id="test-print">🖨 Test print</button></div></div>
    <div><div class="card"><h3>Preview</h3><div id="pv"></div></div></div></div>`;
  const pv = () => preview($('#pv', el));
  const slots = () => {
    $('#logo-slot', el).style.backgroundImage = S.settings.logo ? `url(${S.settings.logo})` : ''; $('#logo-slot', el).textContent = S.settings.logo ? '' : 'No logo';
    $('#sig-slot', el).style.backgroundImage = S.settings.signature ? `url(${S.settings.signature})` : ''; $('#sig-slot', el).textContent = S.settings.signature ? '' : 'No signature';
  };
  bind(el, pv); pv(); slots();
  $('#logo-f', el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; await saveSettings({ logo: await shrinkImage(await fileToDataURL(f), 400) }); slots(); pv(); };
  $('#sig-f', el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; await saveSettings({ signature: await cleanSignature(await fileToDataURL(f)) }); slots(); pv(); };
  $('#logo-del', el).onclick = async () => { await saveSettings({ logo: '' }); slots(); pv(); };
  $('#sig-del', el).onclick = async () => { await saveSettings({ signature: '' }); slots(); pv(); };
  $('#sig-draw', el).onclick = () => drawSignature(() => { slots(); pv(); });
  $('#test-print', el).onclick = async () => { const { printDoc } = await import('./rx.js'); printDoc(rxHtml(SAMPLE.v, SAMPLE.p, { vitals: { sys: 110, dia: 70, weight: 58 } })); };
}
function drawSignature(done) {
  modal({ title: 'Draw your signature', body: `<canvas id="sc" width="560" height="200" style="width:100%;border:1.5px dashed var(--line);border-radius:10px;touch-action:none;background:#fff"></canvas>`,
    foot: `<button class="btn ghost" data-clr>Clear</button><button class="btn primary" data-ok>Use this</button>`,
    onMount(el, close) {
      const c = $('#sc', el), x = c.getContext('2d'); x.lineWidth = 2.6; x.lineCap = 'round'; x.strokeStyle = '#0b1f4d';
      let on = false; const pt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height)]; };
      c.onpointerdown = (e) => { on = true; x.beginPath(); x.moveTo(...pt(e)); c.setPointerCapture(e.pointerId); };
      c.onpointermove = (e) => { if (on) { x.lineTo(...pt(e)); x.stroke(); } };
      c.onpointerup = () => (on = false);
      $('[data-clr]', el).onclick = () => x.clearRect(0, 0, c.width, c.height);
      $('[data-ok]', el).onclick = async () => { await saveSettings({ signature: c.toDataURL('image/png') }); close(); done(); };
    } });
}
function rx(el) {
  el.innerHTML = `<div class="sgrid"><div class="card"><h2>What to print</h2><p class="muted small">Like the old app's print settings. Each item shows only when it has something in it.</p>
    ${PRINT_ITEMS.map(([k, l]) => `<label class="check"><input type="checkbox" data-s="show.${k}"> ${l}</label>`).join('')}
    <h3 style="margin-top:14px">Medicines</h3>
    ${F('Layout', `<select data-s="medLayout"><option value="table">Table</option><option value="list">Numbered list</option></select>`)}
    ${F('Dose columns (table)', `<select data-s="doseStyle"><option value="freq">Dose written out (1 tablet, once a day, after food)</option><option value="man">Morning / Afternoon / Night ticks</option></select>`)}</div>
    <div><div class="card"><h3>Preview</h3><div id="pv"></div></div></div></div>`;
  const pv = () => preview($('#pv', el)); bind(el, pv); pv();
}
function meds(el) {
  el.innerHTML = `<div class="card" style="max-width:620px"><h2>Medication defaults</h2><p class="muted small">Used for a medicine the first time you prescribe it. After that the app remembers the dose you last used for each medicine.</p>
    ${F('Default timing', `<select data-s="defTiming">${['', 'After Food', 'Before Food', 'Empty Stomach', 'Bedtime'].map((x) => `<option>${x}</option>`).join('')}</select>`)}
    <div class="grid2">${F('Default duration', I('defDur'))}${F('&nbsp;', `<select data-s="defDurT"><option>Days</option><option>Weeks</option><option>Months</option></select>`)}</div>
    ${F('Dose style on the prescription', `<select data-s="doseStyle"><option value="freq">Written out (Once a day, Twice a day…)</option><option value="man">Morning / Afternoon / Night ticks</option></select>`, 'The old app called this the timing switch: Hourly, MAEN, or Breakfast / Lunch / Dinner.')}</div>`;
  bind(el);
}
function billing(el) {
  const draw = () => {
    el.innerHTML = `<div class="sgrid"><div class="card"><h2>Billable items</h2><table class="t"><thead><tr><th>Item</th><th>Type</th><th>Price ₹</th><th></th></tr></thead><tbody>${S.settings.billItems.map((b, i) => `<tr data-i="${i}"><td><input data-c="n" value="${esc(b.n)}"></td><td><select data-c="type"><option ${b.type === 'Service' ? 'selected' : ''}>Service</option><option ${b.type === 'Consumable' ? 'selected' : ''}>Consumable</option></select></td><td><input data-c="p" type="number" value="${esc(b.p)}" style="width:100px"></td><td><button class="icon-btn" data-del>🗑</button></td></tr>`).join('')}</tbody></table><button class="btn sm" id="b-add" style="margin-top:10px">+ Add item</button></div>
      <div class="card"><h2>Receipts</h2>${F('GSTIN', I('gstin'))}<div class="grid2">${F('Receipt prefix', I('receiptPrefix'))}${F('Next receipt number', I('receiptNext', 'type="number" min="1"'))}</div>${F('Payment modes (comma separated)', `<input id="paym" value="${esc(S.settings.payModes.join(', '))}">`)}</div></div>`;
    bind(el);
    const tb = $('tbody', el);
    tb.oninput = tb.onchange = async (e) => { const r = e.target.closest('[data-i]'); if (!r) return; const items = S.settings.billItems.slice(); const c = e.target.dataset.c; items[+r.dataset.i] = { ...items[+r.dataset.i], [c]: c === 'p' ? +e.target.value || 0 : e.target.value }; await saveSettings({ billItems: items }); };
    tb.onclick = async (e) => { if (e.target.closest('[data-del]')) { const items = S.settings.billItems.slice(); items.splice(+e.target.closest('[data-i]').dataset.i, 1); await saveSettings({ billItems: items }); draw(); } };
    $('#b-add', el).onclick = async () => { await saveSettings({ billItems: [...S.settings.billItems, { n: '', p: 0, type: 'Service' }] }); draw(); };
    $('#paym', el).oninput = async (e) => saveSettings({ payModes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) });
  };
  draw();
}
function vaccines(el) {
  const draw = () => {
    el.innerHTML = `<div class="card"><div class="card-h"><h2>Vaccine schedule</h2><div class="right"><button class="btn sm ghost" id="v-reset">Reset to default</button></div></div><table class="t"><thead><tr><th>Vaccine</th><th>Group</th><th>Brands (comma separated)</th><th></th></tr></thead><tbody>${S.settings.vaccines.map((v, i) => `<tr data-i="${i}"><td><input data-c="n" value="${esc(v.n)}"></td><td><input data-c="group" value="${esc(v.group || '')}" style="width:140px"></td><td><input data-c="brands" value="${esc((v.brands || []).join(', '))}"></td><td><button class="icon-btn" data-del>🗑</button></td></tr>`).join('')}</tbody></table><button class="btn sm" id="v-add" style="margin-top:10px">+ Add vaccine</button></div>`;
    const tb = $('tbody', el);
    tb.oninput = async (e) => { const r = e.target.closest('[data-i]'); if (!r) return; const list = S.settings.vaccines.slice(); const c = e.target.dataset.c; list[+r.dataset.i] = { ...list[+r.dataset.i], [c]: c === 'brands' ? e.target.value.split(',').map((x) => x.trim()).filter(Boolean) : e.target.value }; await saveSettings({ vaccines: list }); };
    tb.onclick = async (e) => { if (e.target.closest('[data-del]')) { const list = S.settings.vaccines.slice(); list.splice(+e.target.closest('[data-i]').dataset.i, 1); await saveSettings({ vaccines: list }); draw(); } };
    $('#v-add', el).onclick = async () => { await saveSettings({ vaccines: [...S.settings.vaccines, { id: uid('vac'), n: '', group: '', brands: [] }] }); draw(); };
    $('#v-reset', el).onclick = async () => { if (await confirmBox('Replace the list with the default vaccines? Records already given are kept.', 'Reset')) { await saveSettings({ vaccines: DEFAULT_VACCINES }); draw(); } };
  };
  draw();
}
function patients(el) {
  el.innerHTML = `<div class="sgrid"><div class="card"><h2>Patient IDs &amp; queue</h2>
    <div class="grid2">${F('Office ID prefix', I('officePrefix'))}${F('Next number', I('officeNext', 'type="number" min="1"'))}</div>
    ${F('Patient list opens on', `<select data-s="listTab"><option value="today">Today's queue</option><option value="all">All patients</option></select>`)}</div>
    <div class="card"><h2>WhatsApp messages</h2>${F('Country code', I('cc', 'inputmode="numeric"'))}
    ${F('Follow-up reminder', '<textarea data-s="fuMsg" rows="3"></textarea>', 'You can use {name}, {date}, {clinic}, {doctor}, {phone}.')}
    ${F('Prescription message', '<textarea data-s="rxMsg" rows="2"></textarea>')}
    <p class="tiny muted">The old app's bulk SMS ran on its own servers, which no longer exist. Reminders here open WhatsApp with the message filled in, one patient at a time (Reports → Follow-ups).</p></div></div>`;
  bind(el);
}
async function security(el) {
  const has = !!(await DB.kvGet('pin'));
  el.innerHTML = `<div class="card" style="max-width:560px"><h2>Passcode lock</h2><p class="muted small">A 4-digit passcode, like the old app's. It stops someone at the clinic desk from opening patient records on this device. It does not encrypt the data; use your computer's own login and disk encryption for that.</p>
    <p>Status: ${has && S.settings.lockOn ? '<span class="badge green">On</span>' : '<span class="badge gray">Off</span>'}</p>
    <div class="row wrap"><input id="pin1" inputmode="numeric" maxlength="4" placeholder="New 4-digit passcode" style="width:200px" type="password"><input id="pin2" inputmode="numeric" maxlength="4" placeholder="Repeat" style="width:140px" type="password"><button class="btn primary" id="pin-set">${has ? 'Change' : 'Turn on'}</button>${has ? '<button class="btn danger" id="pin-off">Turn off</button>' : ''}</div>
    <div class="sp"></div>${F('Lock after this many minutes without use', I('lockMins', 'type="number" min="1" max="240" style="width:120px"'))}</div>`;
  bind(el);
  $('[data-s="lockMins"]', el).onchange = (e) => { e.target.value = S.settings.lockMins; }; // show the value actually kept
  $('#pin-set', el).onclick = async () => { const a = $('#pin1', el).value, b = $('#pin2', el).value; if (!/^\d{4}$/.test(a)) return toast('Use exactly 4 digits'); if (a !== b) return toast('The two passcodes do not match'); await setPin(a); toast('Passcode set'); security(el); };
  if (has) $('#pin-off', el).onclick = async () => { if (await confirmBox('Turn off the passcode?', 'Turn off', true)) { await setPin(''); security(el); } };
}
async function reception(el) {
  const Cloud = await import('./cloud.js');
  if (!Cloud.configured()) { el.innerHTML = '<div class="card" style="max-width:560px"><h2>Reception sync</h2><p class="muted">Not set up yet: the Firebase project details go in <code>js/cloud-config.js</code>. See RECEPTION.md.</p></div>'; return; }
  let u = null, err = '';
  try { u = await Cloud.currentUser(); } catch (e) { err = 'Could not reach the sync service. Check the internet connection.'; }
  el.innerHTML = `<div class="card" style="max-width:560px"><h2>Reception sync</h2><p class="muted small">Patients the reception desk enters at <a href="reception/" target="_blank">/emr/reception/</a> appear in Today's queue here, with their vitals. Only reception entries go through the cloud; your records stay on this device.</p>
    ${err ? `<div class="banner">${esc(err)}</div>` : u ? `<p>Status: <span class="badge green">On</span> · signed in as ${esc(u.email)}</p><button class="btn" id="rc-out">Sign out</button>`
      : `<p>Status: <span class="badge gray">Off</span>. Sign in with the clinic's sync account.</p><div class="row wrap"><input id="rc-em" type="email" placeholder="Email" style="width:220px" autocomplete="username"><input id="rc-pw" type="password" placeholder="Password" style="width:180px" autocomplete="current-password"><button class="btn primary" id="rc-in">Sign in</button></div>`}</div>`;
  const I = await import('./intake.js');
  if ($('#rc-in', el)) $('#rc-in', el).onclick = async () => { try { await Cloud.signIn($('#rc-em', el).value, $('#rc-pw', el).value); await I.startIntakeSync(); toast('Reception sync is on'); } catch { toast('Wrong email or password'); } reception(el); };
  if ($('#rc-out', el)) $('#rc-out', el).onclick = async () => { I.stopIntakeSync(); await Cloud.signOut(); reception(el); };
}
async function data(el) {
  const c = await counts();
  const u = await DB.usage();
  const persisted = await navigator.storage?.persisted?.();
  el.innerHTML = `<div class="sgrid"><div>
    <div class="card"><h2>Import patient data</h2><p class="muted small">Pick the <b>evhc-import.json.gz</b> file made from the old app's export. It loads all patients, visits, prescriptions, vitals, lab results, vaccinations and your medicine, complaint and test lists from the old app into this browser. Nothing is uploaded anywhere. Importing again updates records and does not duplicate them.</p>
      <label class="btn primary block">⬆ Choose import file<input type="file" id="imp" accept=".gz,.json,application/json,application/gzip,text/plain" hidden></label>
      <div id="imp-prog" hidden><div class="progress"><i></i></div><p class="small muted" id="imp-msg"></p></div></div>
    <div class="card"><h2>Backup</h2><p class="muted small">Everything lives only in this browser on this device. If the device is lost or the browser data is cleared, the records are gone, so keep backups. ${S.settings.lastBackup ? `Last backup: <b>${fmtDL(S.settings.lastBackup)}</b>.` : '<b>No backup yet.</b>'}</p>
      <button class="btn primary block" id="bk">⬇ Back up everything (download)</button>
      <button class="btn wa block" id="bk-share">📤 Share backup file (WhatsApp to yourself, Drive…)</button>
      <label class="btn ghost block">⬆ Restore from a backup<input type="file" id="rs" accept=".gz,.json,application/json,application/gzip,text/plain" hidden></label>
      ${F('Remind me to back up every', `<select data-s="backupDays">${[1, 3, 7, 14, 30].map((d) => `<option value="${d}">${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select>`)}</div></div>
    <div><div class="card"><h2>On this device</h2><dl class="kv">${Object.entries(c).map(([k, v]) => `<dt>${k}</dt><dd>${v.toLocaleString('en-IN')}</dd>`).join('')}<dt>Libraries</dt><dd>${S.clinicLib ? `${(S.clinicLib.medicines || []).length.toLocaleString('en-IN')} medicines, ${(S.clinicLib.symptoms || []).length} complaints & findings, ${(S.clinicLib.tests || []).length} tests` : 'MC-database lists only'}</dd>${u.usage ? `<dt>Storage used</dt><dd>${(u.usage / 1e6).toFixed(1)} MB${u.quota ? ` of ${(u.quota / 1e9).toFixed(1)} GB` : ''}</dd>` : ''}<dt>Protected from clean-up</dt><dd>${persisted ? '<span class="badge green">Yes</span>' : `<span class="badge amber">No</span> <button class="btn sm ghost" id="persist">Ask browser</button>`}</dd></dl></div>
    <div class="card"><h2>Mock data for testing</h2><p class="muted small">A file of made-up patients for trying the app or testing changes: 36 patients (14 pregnant, due over the coming months), 171 visits with ANC findings, vitals, lab results, vaccinations, follow-ups and a small demo library. Dates move to today when loaded. Every record is marked as mock, and you can remove them all with one tap without touching real patients.</p>
      <button class="btn ghost block" id="mock">🧪 Load mock data</button>
      <a class="btn ghost block" href="data/mock-import.json" download="clinicmate-mock-data.json">⬇ Download mock data file</a>
      <button class="btn ghost block" id="mock-rm">🧹 Remove mock data</button></div>
    <div class="card"><h2>FHIR (R4)</h2><p class="muted small">For a future FHIR server (see FHIR.md). <b>Download</b> saves everything on this device as one FHIR R4 file, kept on this device like a backup. <b>Test send</b> sends only the made-up mock patients to a test server; real patients are never sent.</p>
      <button class="btn ghost block" id="fhir-dl">⬇ Download FHIR export (.json)</button>
      <div class="field" style="margin-top:10px"><label>Test FHIR server</label><input id="fhir-url" value="https://hapi.fhir.org/baseR4" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url"><div class="tiny muted" style="margin-top:3px">hapi.fhir.org is public: anyone can see what is sent there.</div></div>
      <button class="btn ghost block" id="fhir-push">🧪 Send mock patients to the test server</button><p class="small muted" id="fhir-msg"></p></div>
    <div class="card"><h2>Remove all data</h2><p class="muted small">Deletes every patient, visit and setting from this browser. Make a backup first.</p><button class="btn danger block" id="wipe">🗑 Remove all data</button></div></div></div>`;
  bind(el);
  const prog = (msg, n, total) => { $('#imp-prog', el).hidden = false; $('#imp-msg', el).textContent = msg + (total ? ` ${n.toLocaleString('en-IN')} / ${total.toLocaleString('en-IN')}` : ''); $('#imp-prog i', el).style.width = total ? `${(100 * n) / total}%` : '100%'; };
  const doImport = async (file, isRestore) => {
    try {
      prog('Reading file…');
      const obj = JSON.parse(await readMaybeGzip(file));
      if (isRestore && obj.source !== 'backup' && !(await confirmBox('This is a patient import file, not a backup. Import it?', 'Import'))) return;
      if (!isRestore && obj.source === 'backup' && !(await confirmBox('This is a backup file. Restore it? Settings will be replaced by the ones in the backup.', 'Restore'))) return;
      const n = await importData(obj, prog);
      prog('Done', 1, 1);
      toast(`Imported ${n.patients.toLocaleString('en-IN')} patients and ${n.visits.toLocaleString('en-IN')} visits`, 5000);
      data(el);
    } catch (err) { console.error(err); $('#imp-msg', el).textContent = 'Could not import: ' + err.message; }
  };
  $('#imp', el).onchange = (e) => e.target.files[0] && doImport(e.target.files[0], false);
  $('#rs', el).onchange = (e) => e.target.files[0] && doImport(e.target.files[0], true);
  $('#bk', el).onclick = async () => { await downloadBackup(); toast('Backup downloaded'); data(el); };
  // Building the backup takes a few seconds with thousands of patients. Safari only lets a page open the
  // share sheet straight after a tap, so the file is built first and a second "Share now" tap shares it.
  $('#bk-share', el).onclick = async (e) => {
    const btn = e.currentTarget; btn.disabled = true; const label = btn.textContent; btn.textContent = 'Preparing backup…';
    try {
      const o = await buildBackup();
      const blob = await gzip(JSON.stringify(o));
      const file = new File([blob], `clinicmate-backup-${ymd()}.json.gz`, { type: 'application/gzip' });
      if (!navigator.canShare?.({ files: [file] })) { toast('Sharing files is not supported in this browser; downloading instead'); await downloadBackup(); return data(el); }
      modal({ title: 'Backup ready', size: 'narrow', body: `<p>${(blob.size / 1e6).toFixed(1)} MB. Tap Share, then pick WhatsApp, Drive, Files…</p>`, foot: '<button class="btn wa" data-sh>📤 Share now</button>',
        onMount(m, close) {
          $('[data-sh]', m).onclick = async () => {
            try { await navigator.share({ files: [file], title: 'ClinicMate backup' }); await saveSettings({ lastBackup: ymd() }); close(); toast('Backup shared'); data(el); }
            catch (err) { if (err.name !== 'AbortError') toast('Could not share: ' + err.message, 5000); }
          };
        } });
    } catch (err) { toast('Could not make the backup: ' + err.message, 5000); }
    finally { btn.disabled = false; btn.textContent = label; }
  };
  $('#persist', el) && ($('#persist', el).onclick = async () => { await DB.persist(); data(el); });
  $('#mock', el).onclick = async () => {
    try { prog('Loading mock data…'); const obj = await (await fetch('data/mock-import.json', { cache: 'no-cache' })).json(); const n = await importData(obj, prog); toast(`Loaded ${n.patients} mock patients and ${n.visits} visits`); data(el); }
    catch (err) { $('#imp-msg', el).textContent = 'Could not load mock data: ' + err.message; }
  };
  $('#fhir-dl', el).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const { exportFile } = await import('./fhir.js'); const bundle = await exportFile(); download(`clinicmate-fhir-${ymd()}.json`, new Blob([JSON.stringify(bundle)], { type: 'application/fhir+json' })); toast(`FHIR export: ${bundle.entry.length.toLocaleString('en-IN')} entries`); }
    catch (err) { toast('Could not export: ' + err.message, 5000); } finally { b.disabled = false; }
  };
  $('#fhir-push', el).onclick = async (e) => {
    const b = e.currentTarget, msg = $('#fhir-msg', el); // read before any await: currentTarget is cleared after the click
    const url = $('#fhir-url', el).value.trim();
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return toast('Enter the server address, e.g. https://hapi.fhir.org/baseR4');
    if (!(await confirmBox(`Send the mock (made-up) patients to <b>${esc(url)}</b>? Real patients are not sent.`, 'Send'))) return;
    b.disabled = true;
    try { const { pushMockToServer } = await import('./fhir.js'); const r = await pushMockToServer(url, (m) => (msg.textContent = m)); msg.textContent = `Sent ${r.patients} mock patients in ${r.bundles} bundles (${r.entries.toLocaleString('en-IN')} entries). The server accepted all of them.`; }
    catch (err) { msg.textContent = 'The server refused: ' + err.message.slice(0, 400); } finally { b.disabled = false; }
  };
  $('#mock-rm', el).onclick = async () => { if (await confirmBox('Remove all mock patients and their records? Real patients are not touched.', 'Remove')) { const n = await removeMock(); toast(`Removed ${n} mock records`); data(el); } };
  $('#wipe', el).onclick = () => modal({ title: 'Remove all data', size: 'narrow', body: `<p>This deletes <b>every patient and visit</b> from this browser and cannot be undone. Type <b>DELETE</b> to confirm.</p><input id="wc" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false">`, foot: `<button class="btn danger" data-ok>Remove everything</button>`,
    onMount(m, close) { $('[data-ok]', m).onclick = async () => { if ($('#wc', m).value.trim().toUpperCase() !== 'DELETE') return toast('Type DELETE in capitals'); await wipeAll(); close(); toast('All data removed'); data(el); }; } });
}
function learned(el) {
  const kinds = [['symptoms', 'Complaints'], ['findings', 'Findings'], ['diagnoses', 'Diagnoses'], ['meds', 'Medicines'], ['tests', 'Investigations'], ['advice', 'Instructions'], ['procedures', 'Procedures']];
  el.innerHTML = `<div class="sgrid"><div class="card"><h2>Learned terms</h2><p class="muted small">Anything you type that isn't in the library is remembered and suggested next time. Remove mistakes here.</p><input id="lq" placeholder="Search learned terms…"><div id="ll" style="margin-top:10px"></div></div>
    <div class="card"><h2>My templates</h2><div id="tl"></div></div></div>`;
  const drawL = () => {
    const q = $('#lq', el).value.toLowerCase();
    $('#ll', el).innerHTML = kinds.map(([k, l]) => { const items = (S.learned[k] || []).filter((x) => x.n.toLowerCase().includes(q)); return items.length ? `<h4 style="margin-top:10px">${l} (${items.length})</h4><div class="chips">${items.map((x) => `<button class="chip sm" data-k="${k}" data-n="${esc(x.n)}">${esc(x.n)} <span class="x">✕</span></button>`).join('')}</div>` : ''; }).join('') || '<p class="muted">Nothing learned yet.</p>';
  };
  const drawT = () => { $('#tl', el).innerHTML = S.templates.length ? S.templates.map((t, i) => `<div class="row" style="padding:7px 0;border-bottom:1px solid var(--line)"><span class="grow"><b>${esc(t.n)}</b><div class="tiny muted">${esc([...(t.meds || []).map((m) => m.n)].join(', '))}</div></span><button class="icon-btn" data-rn="${i}" title="Rename">✎</button><button class="icon-btn" data-t="${i}" title="Delete">🗑</button></div>`).join('') : '<p class="muted">Save a template from the Preview screen or from a past prescription.</p>'; };
  $('#lq', el).oninput = drawL;
  $('#ll', el).onclick = async (e) => { const b = e.target.closest('[data-k]'); if (b && (await confirmBox(`Forget “${b.dataset.n}”?`, 'Forget'))) { await forgetLearned(b.dataset.k, b.dataset.n); drawL(); } };
  $('#tl', el).onclick = async (e) => {
    const rn = e.target.closest('[data-rn]');
    if (rn) { const t = S.templates[+rn.dataset.rn]; const n = await promptBox('Rename template', t.n); if (n) { t.n = n; await saveTemplates(); drawT(); } return; }
    const b = e.target.closest('[data-t]'); if (b && (await confirmBox('Delete this template?', 'Delete', true))) { S.templates.splice(+b.dataset.t, 1); await saveTemplates(); drawT(); } };
  drawL(); drawT();
}
function appSec(el) {
  el.innerHTML = `<div class="card" style="max-width:560px"><h2>App</h2>${F('Text size', `<select data-s="uiSize">${[13, 14, 15, 16, 17, 18].map((s) => `<option value="${s}">${s}px${s === 15 ? ' (default)' : ''}</option>`).join('')}</select>`)}
    <p class="muted small">Install on an iPad or phone: Share → <b>Add to Home Screen</b>. On a laptop, Chrome's address bar shows an install button. It then opens like an app and works without internet.</p>
    <button class="btn ghost" onclick="__repairApp()">Repair app (refresh app files, keeps data)</button></div>`;
  bind(el, () => document.documentElement.style.setProperty('--fs', S.settings.uiSize + 'px'));
}
