// Small shared helpers: DOM, dates, obstetric maths, modals, toasts, files.
export const BRAND = { app: 'ClinicMate', by: 'MedCortico', full: "MedCortico's ClinicMate", title: 'ClinicMate · MedCortico' };
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// FHIR ids allow only letters, digits, '-' and '.', so new ids use '-' (older ids with '_' are mapped on export).
export const uid = (p = 'id') => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const uniq = (arr) => [...new Set(arr)];

// ---------- dates (all local, 'YYYY-MM-DD' strings) ----------
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const nowLocal = () => { const d = new Date(); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const parseD = (s) => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtD = (s) => { const d = parseD(s); return d ? `${pad(d.getDate())} ${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` : ''; };
export const fmtDL = (s) => { const d = parseD(s); return d ? `${pad(d.getDate())} ${MON[d.getMonth()]} ${d.getFullYear()}` : ''; };
export const fmtDN = (s) => { const d = parseD(s); return d ? `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}` : ''; };
export const fmtT = (s) => { if (!s || s.length < 16) return ''; let h = +s.slice(11, 13); const m = s.slice(14, 16); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${m} ${ap}`; };
export const relDay = (s) => { const n = daysBetween(s, ymd()); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n === -1 ? 'Tomorrow' : n > 1 && n < 7 ? `${n} days ago` : n < 0 ? `in ${-n} days` : ''; };
export function age(dob, at = ymd()) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return '';
  const a = parseD(dob), b = parseD(at);
  if (isNaN(a) || isNaN(b) || a > b) return '';
  let y = b.getFullYear() - a.getFullYear(), m = b.getMonth() - a.getMonth();
  if (b.getDate() < a.getDate()) m--;
  if (m < 0) { y--; m += 12; }
  return y >= 2 ? `${y}y${m ? ` ${m}m` : ''}` : `${y * 12 + m}m`;
}
export const ageYears = (dob) => (dob ? Math.floor(daysBetween(dob, ymd()) / 365.25) : null);
export const dobFromAge = (years) => addDays(ymd(), -Math.round(years * 365.25));

// ---------- obstetrics ----------
// Naegele's rule: LMP + 9 months + 7 days (what the old app used, minus its one-day timezone slip).
// The day is held to the end of the target month first (31 May + 9 months = 28/29 Feb, not "31 Feb" = 3 Mar).
export function eddFromLmp(lmp) {
  if (!lmp) return '';
  const d = parseD(lmp);
  const last = new Date(d.getFullYear(), d.getMonth() + 10, 0).getDate();
  return ymd(new Date(d.getFullYear(), d.getMonth() + 9, Math.min(d.getDate(), last) + 7));
}
export function gaOn(lmp, on = ymd()) { if (!lmp) return ''; const d = daysBetween(lmp, on); if (d < 0 || d > 320) return ''; return `${Math.floor(d / 7)}w ${d % 7}d`; }
export const gaWeeks = (lmp, on = ymd()) => (lmp ? daysBetween(lmp, on) / 7 : null);
export function lmpFromEdd(edd) { return edd ? addDays(edd, -280) : ''; }
// E (ectopic) only shows when there is one; values may be stored as strings, so "0" counts as none
export function gpalStr(g = {}) { return ['G', 'P', 'A', 'L'].map((k) => `${k}${g[k] || 0}`).join(' ') + (+g.E ? ` E${g.E}` : ''); }
export function gpalHtml(g = {}) { return ['G', 'P', 'A', 'L', 'E'].filter((k) => k !== 'E' || +g.E).map((k) => `${k}<sub>${esc(g[k] || 0)}</sub>`).join(' '); }

// ---------- names, colours ----------
export const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const AV = ['#b07a4a', '#0a84d6', '#8b8b29', '#7c3aed', '#db2777', '#0d9488', '#ea580c', '#4f46e5'];
export const avColor = (s) => AV[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];
export const money = (n) => '₹' + (Math.round(+n || 0)).toLocaleString('en-IN');

// ---------- UI ----------
export function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), ms); }

// modal({title, body (html), foot (html), size, onMount(el, close)}) -> {el, close}
export function modal({ title = '', body = '', foot = '', size = '', onMount, onClose, dismiss = true }) {
  const root = $('#modal-root');
  const el = document.createElement('div');
  el.className = 'modal';
  el.innerHTML = `<div class="modal-card ${size}"><div class="modal-h"><h2>${title}</h2><button class="icon-btn right" data-x aria-label="Close">✕</button></div><div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ''}</div>`;
  root.appendChild(el);
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && el === root.lastElementChild) close(); };
  document.addEventListener('keydown', onKey);
  $('[data-x]', el).onclick = close;
  if (dismiss) el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  onMount?.(el, close);
  const f = el.querySelector('input:not([type=hidden]):not([type=checkbox]), textarea');
  if (f && !('noFocus' in (f.dataset || {}))) setTimeout(() => f.focus(), 30);
  return { el, close };
}
export function confirmBox(msg, okText = 'OK', danger = false) {
  return new Promise((res) => {
    modal({ title: 'Please confirm', size: 'narrow', body: `<p>${msg}</p>`,
      foot: `<button class="btn ghost" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${okText}</button>`,
      onMount: (el, close) => { $('[data-no]', el).onclick = () => { res(false); close(); }; $('[data-ok]', el).onclick = () => { res(true); close(); }; }, // resolve before close: closing resolves false
      onClose: () => res(false) });
  });
}
export function promptBox(title, value = '', placeholder = '') {
  return new Promise((res) => {
    let v = null;
    modal({ title, size: 'narrow', body: `<input id="pb" value="${esc(value)}" placeholder="${esc(placeholder)}">`,
      foot: `<button class="btn ghost" data-no>Cancel</button><button class="btn primary" data-ok>OK</button>`,
      onMount: (el, close) => {
        const ok = () => { v = $('#pb', el).value.trim(); close(); };
        $('[data-no]', el).onclick = close; $('[data-ok]', el).onclick = ok;
        $('#pb', el).onkeydown = (e) => { if (e.key === 'Enter') ok(); };
      }, onClose: () => res(v) });
  });
}

// ---------- files ----------
export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
export function csv(rows) { return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n'); }
export const downloadCsv = (name, rows) => download(name, new Blob(['﻿' + csv(rows)], { type: 'text/csv' }));
export async function gzip(str) { const s = new Blob([str]).stream().pipeThrough(new CompressionStream('gzip')); return await new Response(s).blob(); }
export async function readMaybeGzip(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] === 0x1f && head[1] === 0x8b) return await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return await file.text();
}
export function fileToDataURL(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }); }
// Turn a photo of a signature on white paper into a transparent PNG.
export async function cleanSignature(dataUrl, maxW = 600) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const s = Math.min(1, maxW / img.width);
  const c = document.createElement('canvas'); c.width = img.width * s; c.height = img.height * s;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) { const l = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3; if (l > 185) d.data[i + 3] = 0; else { d.data[i + 3] = Math.min(255, (185 - l) * 3); } }
  x.putImageData(d, 0, 0);
  return c.toDataURL('image/png');
}
// PNG keeps a logo's transparency; photos use JPEG, which is several times smaller.
export async function shrinkImage(dataUrl, maxW = 500, type = 'image/png') {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const s = Math.min(1, maxW / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  const x = c.getContext('2d');
  if (type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(img, 0, 0, c.width, c.height);
  return type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.85) : c.toDataURL('image/png');
}
// WhatsApp link for an Indian (or other) mobile number.
export function waLink(mobile, text, cc = '91') {
  let n = String(mobile || '').replace(/\D/g, '');
  if (n.length === 10) n = cc + n; else if (n.startsWith('0')) n = cc + n.slice(1);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
