// Boot, routing, passcode lock and the dashboard.
import * as DB from './db.js';
import { S, load, pregInfo, allVisits, saveSettings } from './state.js';
import { $, $$, esc, ymd, addDays, daysBetween, parseD, toast, fmtD, BRAND } from './util.js';
import { renderClinic } from './clinic.js';
import { renderConsult } from './consult.js';
import { renderSettings } from './settings.js';
import { renderReports, renderAnalytics } from './reports.js';

const app = $('#app');
export const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
let leaveGuard = null; // a screen can block navigation (unsaved consult)
export const setLeaveGuard = (fn) => { leaveGuard = fn; };

export function topbar(title, { back = '#/', right = '' } = {}) {
  return `<header class="topbar">${back ? `<button class="icon-btn" data-go="${back}" aria-label="Back" style="font-size:1.4rem">←</button>` : ''}<h1>${title}</h1><div class="right row">${right}</div></header>`;
}
document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); } });

// Each history entry carries its position, so a navigation that is cancelled (Back, then "Stay" on an
// unsaved consult) can step back to the entry on screen instead of rewriting another entry. Rewriting it
// used to leave a copy of the consult's address in the list, and a later Back opened another patient.
let shownHash = '', shownPos = -1, restoring = false;
async function route() {
  if (locked) return;
  if (restoring) { if (location.hash === shownHash) { restoring = false; return; } restoring = false; }
  const [, name = '', ...rest] = (location.hash || '#/').slice(1).split('/');
  if (leaveGuard && !(await leaveGuard(name))) {
    // stayed: return to the entry that is on screen
    const pos = history.state?.pos;
    if (location.hash !== shownHash) {
      restoring = true;
      if (typeof pos === 'number' && pos !== shownPos) history.go(shownPos - pos);
      else if (pos == null) history.back(); // a new entry was pushed by a link: step back off it
      else { restoring = false; history.replaceState({ pos: shownPos }, '', shownHash || '#/'); }
    }
    return;
  }
  leaveGuard = null;
  const pos = typeof history.state?.pos === 'number' ? history.state.pos : shownPos + 1;
  if (history.state?.pos !== pos) history.replaceState({ pos }, '', location.href);
  shownPos = pos;
  shownHash = location.hash;
  document.title = BRAND.title;
  window.scrollTo(0, 0);
  rendered = true;
  try {
    if (name === 'clinic') await renderClinic(app, rest[0] ? decodeURIComponent(rest[0]) : null);
    else if (name === 'consult') await renderConsult(app, decodeURIComponent(rest[0] || ''), rest[1] ? decodeURIComponent(rest[1]) : null, rest[2] || '');
    else if (name === 'settings') await renderSettings(app, rest[0] || 'profile');
    else if (name === 'reports') await renderReports(app, rest[0] || 'pregnancy', rest[1]);
    else if (name === 'analytics') await renderAnalytics(app);
    else await renderDashboard();
  } catch (err) {
    console.error(err);
    app.innerHTML = `${topbar('Something went wrong')}<div class="page"><div class="card"><p>${esc(err.message || err)}</p><button class="btn" data-go="#/">Back to dashboard</button></div></div>`;
  }
}
window.addEventListener('hashchange', route);

// ---------- passcode lock ----------
// The clinic's default passcode. Only its salted hash is kept here, never the digits.
const DEFAULT_PIN = { salt: 'cm-default-7f3a91', hash: 'kAmgRKQpTVcu0Ch/S+RR9kKMUpWyzcDudwL4sDFsiE0=' };
let locked = false, idleT, rendered = false;
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
export async function setPin(pin) {
  if (!pin) { await DB.kvDel('pin'); await saveSettings({ lockOn: false, pinOff: true }); return; }
  const salt = crypto.getRandomValues(new Uint32Array(4)).join('-');
  await DB.kvSet('pin', { salt, hash: await hashPin(pin, salt) });
  await saveSettings({ lockOn: true, pinOff: false });
}
// Every device starts with the clinic passcode, unless it was turned off in Settings.
export async function ensurePin() {
  if (S.settings.pinOff) return;
  if (!(await DB.kvGet('pin'))) await DB.kvSet('pin', DEFAULT_PIN);
  if (!S.settings.lockOn) await saveSettings({ lockOn: true });
}
export async function lockNow() {
  const pin = await DB.kvGet('pin');
  if (!S.settings.lockOn || !pin || locked) return;
  locked = true;
  clearTimeout(idleT);
  document.activeElement?.blur?.();
  let entered = '', checking = false;
  // An overlay, so whatever was on screen (a consult, an open form) is still there after unlocking.
  const box = document.createElement('div');
  box.className = 'lock';
  box.innerHTML = `<div class="lock-box"><div class="lock-brand"><img class="logo-white" src="medcortico-logo.svg" alt="">${BRAND.app}<small>by ${BRAND.by}</small></div><div style="font-size:2.2rem">🔒</div><h2 style="font-weight:500">Enter Passcode</h2>
    <div class="dots">${'<i></i>'.repeat(4)}</div><div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}<span></span><button data-k="0">0</button><button class="txt" data-k="del">Delete</button></div></div>`;
  document.body.appendChild(box);
  document.body.classList.add('is-locked');
  const dots = $$('.dots i', box);
  const press = async (k) => {
    if (checking) return;
    if (k === 'del') entered = entered.slice(0, -1); else if (entered.length < 4) entered += k;
    dots.forEach((d, i) => d.classList.toggle('on', i < entered.length));
    if (entered.length === 4) {
      checking = true;
      if ((await hashPin(entered, pin.salt)) === pin.hash) {
        locked = false;
        document.removeEventListener('keydown', onKey, true);
        box.remove();
        document.body.classList.remove('is-locked');
        if (!rendered || location.hash !== shownHash) route(); // the address may have changed while locked
        armIdle();
      } else { $('.dots', box).classList.add('shake'); setTimeout(() => { entered = ''; checking = false; dots.forEach((d) => d.classList.remove('on')); $('.dots', box)?.classList.remove('shake'); }, 400); }
    }
  };
  // Capture phase, so keys typed on the lock screen never reach the screen underneath.
  const onKey = (e) => { e.stopPropagation(); if (e.key === 'Tab') return; e.preventDefault(); if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
  document.addEventListener('keydown', onKey, true);
  box.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); };
}
function armIdle() {
  clearTimeout(idleT);
  if (!S.settings.lockOn || locked) return;
  idleT = setTimeout(lockNow, lockMinutes() * 60000);
}
// 1 to 240 minutes whatever is stored: 0 or a negative number would lock again the moment it is unlocked
export function lockMinutes() { const m = Math.round(+S.settings.lockMins); return Number.isFinite(m) && m >= 1 ? Math.min(240, m) : 10;
}
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { if (!locked) armIdle(); }, { passive: true }));

// ---------- dashboard ----------
async function renderDashboard() {
  app.onclick = null;
  const st = S.settings;
  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good Morning' : hr < 17 ? 'Good Afternoon' : 'Good Evening';
  const empty = S.patients.size === 0;
  const today = ymd(), yest = addDays(today, -1);
  const visits = await allVisits();
  // alerts
  const m0 = today.slice(0, 7), m1 = ymd(new Date(parseD(today).getFullYear(), parseD(today).getMonth() + 1, 1)).slice(0, 7);
  let dueThis = 0, dueNext = 0;
  for (const p of S.patients.values()) { const pi = pregInfo(p); if (!pi) continue; const e = pi.edd.slice(0, 7); /* EDD by LMP, like the old app */ if (e === m0) dueThis++; else if (e === m1) dueNext++; }
  const yCount = visits.filter((v) => (v.date || '').startsWith(yest)).length;
  const tCount = visits.filter((v) => (v.date || '').startsWith(today)).length;
  const vacs = await DB.all('vaccinations');
  const vacToday = vacs.filter((v) => v.due === today && !v.given).length;
  const latestByPt = {};
  for (const v of visits) if (!latestByPt[v.patientId] || v.date > latestByPt[v.patientId]) latestByPt[v.patientId] = v.date;
  const fuToday = visits.filter((v) => v.followUp?.date === today && latestByPt[v.patientId] === v.date).length;
  const backupDue = !empty && (!st.lastBackup || daysBetween(st.lastBackup, today) >= (st.backupDays || 7));
  const n = (x, one, many) => `<span class="n">${x || 'No'}</span> ${x === 1 ? one : many}`;
  app.innerHTML = `${topbar(`<img class="brand-logo logo-white" src="medcortico-logo.svg" alt=""><span class="brand">${BRAND.app}</span> <small class="brand-by">by ${BRAND.by}</small>`, { back: '', right: `<button class="btn sm" data-lock ${st.lockOn ? '' : 'hidden'}>🔒 Lock</button>` })}
  <div class="dash">
    <div>
      <div class="card">
        <div class="greet">${greet}${st.name ? `, <b>${esc(st.name)}</b>` : ''}</div>
        ${empty ? `<div class="banner blue">No patients on this device yet. <button class="btn sm primary right" data-go="#/settings/data">Import patient data</button></div>` : ''}
        ${backupDue ? `<div class="banner">💾 ${st.lastBackup ? `Last backup was ${fmtD(st.lastBackup)}.` : 'No backup made on this device yet.'} <button class="btn sm right" data-backup>Back up now</button></div>` : ''}
        <ul class="alerts">
          <li data-go="#/reports/pregnancy/this"><span class="ic">🤰</span><span>${n(dueThis, 'delivery due this month', 'deliveries due this month')}</span></li>
          <li data-go="#/reports/pregnancy/next"><span class="ic">📅</span><span>${n(dueNext, 'delivery due next month', 'deliveries due next month')}</span></li>
          <li data-go="#/reports/followups"><span class="ic">🔁</span><span>${n(fuToday, 'follow-up due today', 'follow-ups due today')}</span></li>
          <li data-go="#/reports/vaccination"><span class="ic">💉</span><span>${vacToday ? n(vacToday, 'vaccination due today', 'vaccinations due today') : 'No vaccinations are due today'}</span></li>
          <li data-go="#/reports/visits"><span class="ic">🕘</span><span>${n(yCount, 'visit completed yesterday', 'visits completed yesterday')} · ${tCount} today</span></li>
        </ul>
      </div>
      <div class="card"><div class="card-h"><h3 id="ch-title">VISITS</h3><div class="right"><div class="seg" id="ch-kind"><button data-k="v" class="on">Visits</button><button data-k="n">New patients</button></div><div class="seg" id="ch-per"><button data-p="D" class="on">D</button><button data-p="W">W</button><button data-p="M">M</button></div></div></div><svg class="chart" id="chart"></svg></div>
    </div>
    <div class="tiles">
      <button class="tile big" data-go="#/clinic"><span class="ti">⊕</span>Enter Clinic</button>
      <button class="tile" data-go="#/reports"><span class="ti">📈</span>Reports</button>
      <button class="tile" data-go="#/analytics"><span class="ti">◔</span>Analytics</button>
      <button class="tile" data-go="#/reports/followups"><span class="ti">💬</span>Reminders</button>
      <button class="tile" data-go="#/settings"><span class="ti">⚙</span>Settings</button>
      <button class="tile" data-go="#/reports/pregnancy"><span class="ti">🤰</span>Pregnancy list</button>
      <button class="tile" data-go="#/settings/data"><span class="ti">💾</span>Backup &amp; data</button>
    </div>
  </div>`;
  $('[data-lock]', app).onclick = lockNow;
  const bk = $('[data-backup]', app);
  if (bk) bk.onclick = async () => { const { downloadBackup } = await import('./state.js'); await downloadBackup(); toast('Backup downloaded. Keep it somewhere safe.'); route(); };
  let kind = 'v', per = 'D';
  const draw = () => drawChart($('#chart'), seriesFor(kind, per, visits));
  $$('#ch-kind button').forEach((b) => (b.onclick = () => { kind = b.dataset.k; $$('#ch-kind button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  $$('#ch-per button').forEach((b) => (b.onclick = () => { per = b.dataset.p; $$('#ch-per button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  draw();
}
export function bucketKey(dateStr, per) {
  if (per === 'M') return dateStr.slice(0, 7);
  if (per === 'W') { const d = parseD(dateStr); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }
  return dateStr.slice(0, 10);
}
function seriesFor(kind, per, visits) {
  const n = per === 'D' ? 14 : per === 'W' ? 12 : 12;
  const keys = [];
  const t = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(t);
    if (per === 'D') d.setDate(d.getDate() - i); else if (per === 'W') d.setDate(d.getDate() - 7 * i); else d.setMonth(d.getMonth() - i, 1);
    keys.push(bucketKey(ymd(d), per));
  }
  const cnt = Object.fromEntries(keys.map((k) => [k, 0]));
  if (kind === 'v') { for (const v of visits) { const k = v.date && bucketKey(v.date, per); if (k in cnt) cnt[k]++; } }
  else {
    const first = {};
    for (const v of visits) if (!first[v.patientId] || v.date < first[v.patientId]) first[v.patientId] = v.date;
    for (const p of S.patients.values()) { const d = first[p.id] || p.createdAt; const k = d && bucketKey(d, per); if (k in cnt) cnt[k]++; }
  }
  const lab = (k) => (per === 'M' ? fmtD(k + '-01').slice(3) : fmtD(k).slice(0, 6));
  return keys.map((k) => [lab(k), cnt[k]]);
}
export function drawChart(svg, data, { bars = false } = {}) {
  const W = svg.clientWidth || 600, H = svg.clientHeight || 190, L = 30, B = 22, T = 10, R = 10;
  const max = Math.max(1, ...data.map((d) => d[1]));
  const n = data.length;
  // bars sit in the middle of equal slots; a line runs edge to edge
  const x = (i) => L + (bars ? ((i + 0.5) * (W - L - R)) / n : n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  let s = ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="#eef0f3"/><text x="${L - 6}" y="${y(t) + 3}" text-anchor="end">${t}</text>`).join('');
  // date labels counted back from the newest, so the last one is always shown and never collides with its neighbour
  const step = Math.ceil(n / 7);
  s += data.map((d, i) => ((n - 1 - i) % step === 0 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(d[0])}</text>` : '')).join('');
  if (bars) { const bw = Math.max(2, Math.min(40, (W - L - R) / n - 4)); s += data.map((d, i) => `<rect x="${x(i) - bw / 2}" y="${y(d[1])}" width="${bw}" height="${H - B - y(d[1])}" rx="3" fill="#0a84d6"><title>${d[0]}: ${d[1]}</title></rect>`).join(''); }
  else {
    s += `<polyline fill="none" stroke="#0a84d6" stroke-width="2.5" points="${data.map((d, i) => `${x(i)},${y(d[1])}`).join(' ')}"/>`;
    s += data.map((d, i) => `<circle cx="${x(i)}" cy="${y(d[1])}" r="3.5" fill="#0a84d6"><title>${d[0]}: ${d[1]}</title></circle>`).join('');
  }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = s;
}

// ---------- start ----------
async function start() {
  await load();
  document.documentElement.style.setProperty('--fs', (S.settings.uiSize || 15) + 'px');
  window.__emrStarted = true;
  DB.persist();
  await ensurePin();
  if (S.settings.lockOn) await lockNow(); else route();
  armIdle();
  import('./intake.js').then((m) => m.startIntakeSync()).catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
export { route };
