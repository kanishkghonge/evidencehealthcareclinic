// Reception desk: enter a patient's details and vitals; they appear in the doctor's Today's queue.
// Nothing is kept on this computer except the sync login and Firestore's offline cache.
import * as Cloud from '../js/cloud.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app');
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600); }

// ---------- passcode: the same clinic passcode as the doctor's app ----------
const PIN = { salt: 'cm-default-7f3a91', hash: 'kAmgRKQpTVcu0Ch/S+RR9kKMUpWyzcDudwL4sDFsiE0=' };
const LOCK_MINS = 10;
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
let unlocked = false, idleT, unwatch;
function lock() {
  unlocked = false; unwatch?.(); unwatch = null;
  app.innerHTML = `<div class="card gate"><div style="font-size:2.2rem">🔒</div><h2>Reception</h2><p class="muted">Enter the clinic passcode</p>
    <form id="pf"><div class="pinrow"><input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" autofocus></div><button class="btn primary block">Unlock</button></form></div>`;
  $('#pin').focus();
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    if ((await hashPin($('#pin').value, PIN.salt)) === PIN.hash) { unlocked = true; arm(); main(); } else { $('#pin').value = ''; toast('Wrong passcode'); }
  };
}
function arm() { clearTimeout(idleT); if (unlocked) idleT = setTimeout(lock, LOCK_MINS * 60000); }
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, arm, { passive: true }));

// ---------- one-time sync login on this computer ----------
async function main() {
  if (!Cloud.configured()) { app.innerHTML = '<div class="card gate"><h2>Not set up</h2><p class="muted">The sync service is not configured yet (js/cloud-config.js).</p></div>'; return; }
  let u;
  try { u = await Cloud.currentUser(); } catch { app.innerHTML = '<div class="card gate"><h2>No connection</h2><p class="muted">Could not reach the sync service. Check the internet and reload.</p><button class="btn primary" onclick="location.reload()">Reload</button></div>'; return; }
  if (!u) return login();
  desk();
}
function login() {
  app.innerHTML = `<div class="card gate"><h2>Connect this computer</h2><p class="muted small">One time only. Use the clinic's sync account.</p>
    <form id="lf"><div class="field"><input id="em" type="email" placeholder="Email" autocomplete="username"></div><div class="field"><input id="pw" type="password" placeholder="Password" autocomplete="current-password"></div><button class="btn primary block">Sign in</button></form></div>`;
  $('#lf').onsubmit = async (e) => { e.preventDefault(); try { await Cloud.signIn($('#em').value, $('#pw').value); desk(); } catch { toast('Wrong email or password'); } };
}

// ---------- the desk ----------
const F = (id, label, attrs = '', cls = '') => `<div class="field"><label class="${cls}" for="${id}">${label}</label><input id="${id}" ${attrs}></div>`;
const NUM = (id, label, unit, mode = 'decimal') => F(id, `${label} <span class="muted small">${unit}</span>`, `inputmode="${mode}" data-vital="${id}"`);
async function desk() {
  app.innerHTML = `<div class="topbar"><img class="brand-logo logo-white" src="../medcortico-logo.svg" alt="" style="height:28px"><b>Reception</b><span class="grow"></span><button class="btn sm solid" id="lk">🔒 Lock</button></div>
  <div class="rc">
    <form class="card" id="f" autocomplete="off"><h2 style="margin-top:0">New patient / check-in</h2>
      <p class="muted small">Only the name is needed. Fill in whatever else you have.</p>
      <div class="g2">${F('name', 'Name', 'required', 'req')}${F('mobile', 'Phone number', 'type="tel" inputmode="tel"')}</div>
      <div class="g3">${F('age', 'Age (years)', 'inputmode="numeric"')}<div class="field"><label for="sex">Sex</label><select id="sex"><option>Female</option><option>Male</option><option>Other</option></select></div><div></div></div>
      <div class="field"><label for="address">Address</label><textarea id="address" rows="2"></textarea></div>
      <h3>Vitals</h3>
      <div class="g3">${NUM('height', 'Height', 'cm')}${NUM('weight', 'Weight', 'kg')}${NUM('pulse', 'Pulse', '/min', 'numeric')}</div>
      <div class="g3">${NUM('sys', 'BP systolic', 'mmHg', 'numeric')}${NUM('dia', 'BP diastolic', 'mmHg', 'numeric')}${NUM('spo2', 'SpO2', '%', 'numeric')}</div>
      <div class="g3">${NUM('temp', 'Temperature', '°F')}</div>
      <button class="btn primary block" id="sv">Send to doctor</button>
    </form>
    <div class="card"><h2 style="margin-top:0">Today</h2><div id="list"><p class="muted">Loading…</p></div></div>
  </div>`;
  $('#lk').onclick = lock;
  $('#name').focus();
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => $('#' + id).value.trim();
    const rec = { day: ymd(), name: v('name'), mobile: v('mobile'), age: v('age'), sex: v('sex'), address: v('address') };
    if (!rec.name) return toast('Enter the name');
    if (rec.age && !(+rec.age > 0 && +rec.age < 120)) return toast('Check the age');
    for (const i of app.querySelectorAll('[data-vital]')) { const x = i.value.trim(); if (x && !Number.isFinite(+x)) return toast(`Check ${i.id}`); if (x) rec[i.id] = x; }
    $('#sv').disabled = true;
    // not awaited: with no internet the entry waits in the offline cache and goes when the connection is back
    Cloud.addIntake(rec).catch(() => toast('Could not save. Check the internet.'));
    toast(`${rec.name} sent to the doctor`);
    $('#f').reset(); $('#sv').disabled = false; $('#name').focus();
  };
  unwatch = await Cloud.watchDay(ymd(), (rows) => {
    const box = $('#list'); if (!box) return;
    box.innerHTML = rows.length ? rows.slice().reverse().map((r) => {
      const vit = [r.sys && r.dia ? `BP ${r.sys}/${r.dia}` : '', r.weight ? `${r.weight} kg` : '', r.pulse ? `P ${r.pulse}` : ''].filter(Boolean).join(' · ');
      return `<div class="ent"><div class="grow"><b>${esc(r.name)}</b>${r.age ? `, ${esc(r.age)}y` : ''}<div class="sub">${esc(r.mobile || '')}${vit ? ' · ' + esc(vit) : ''} · ${esc(r.createdAt ? new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')}</div></div>
        ${r.status === 'received' ? `<span class="badge green">With doctor${r.officeId ? ' · ' + esc(r.officeId) : ''}</span>` : '<span class="badge amber">Sending…</span>'}</div>`;
    }).join('') : '<p class="muted">No one entered yet today.</p>';
  });
}

lock();
