// Reports (pregnancy list, follow-ups & reminders, visits, vaccination, accounting) and analytics.
import * as DB from './db.js';
import { S, pregInfo, allVisits } from './state.js';
import { $, $$, esc, ymd, addDays, daysBetween, parseD, fmtD, fmtDL, age, gaOn, downloadCsv, waLink, money, norm } from './util.js';
import { topbar, drawChart, bucketKey } from './main.js';

const TABS = [['pregnancy', 'Pregnancy List'], ['followups', 'Follow-ups & reminders'], ['visits', 'Visits'], ['vaccination', 'Vaccination'], ['accounting', 'Accounting']];
const pt = (id) => S.patients.get(id);
const ptLink = (p) => `<a href="#/clinic/${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a><div class="tiny muted">${esc(p.officeId || '')} · ${esc(p.mobile || '')}</div>`;
const monthRange = (off) => { const d = new Date(); const a = new Date(d.getFullYear(), d.getMonth() + off, 1), b = new Date(d.getFullYear(), d.getMonth() + off + 1, 0); return [ymd(a), ymd(b)]; };

export async function renderReports(app, tab, sub) {
  if (!TABS.some(([k]) => k === tab)) tab = 'pregnancy';
  app.innerHTML = `${topbar('Reports')}<div class="page"><div class="tabs" style="position:static;background:none">${TABS.map(([k, l]) => `<button data-go="#/reports/${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="rbody"></div></div>`;
  const el = $('#rbody');
  await ({ pregnancy, followups, visits, vaccination, accounting })[tab](el, sub);
}

// ---------- pregnancy list ----------
async function pregnancy(el, sub) {
  let range = sub === 'this' ? 'this' : sub === 'next' ? 'next' : 'all', by = 'lmp';
  const draw = () => {
    const rows = [];
    for (const p of S.patients.values()) {
      const pi = pregInfo(p); if (!pi) continue;
      const edd = by === 'usg' && pi.eddUsg ? pi.eddUsg : pi.edd;
      if (range !== 'all') { const [a, b] = monthRange(range === 'this' ? 0 : 1); if (edd < a || edd > b) continue; }
      rows.push({ p, pi, edd, ga: by === 'usg' && pi.eddUsg ? pi.gaUsg : pi.ga });
    }
    rows.sort((a, b) => a.edd.localeCompare(b.edd));
    el.innerHTML = `<div class="toolbar"><div class="seg">${[['all', 'All'], ['this', 'Due this month'], ['next', 'Due next month']].map(([k, l]) => `<button data-r="${k}" class="${range === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg">${[['lmp', 'EDD by LMP'], ['usg', 'EDD by USG']].map(([k, l]) => `<button data-b="${k}" class="${by === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="muted">${rows.length} pregnant patient${rows.length === 1 ? '' : 's'}</span><button class="btn sm ghost right" id="csv">Export CSV</button></div>
      <div class="card tscroll" style="padding:0"><table class="t"><thead><tr><th>Patient</th><th>Age</th><th>GPAL</th><th>LMP</th><th>EDD</th><th>GA today</th><th>Last visit</th><th></th></tr></thead><tbody>
      ${rows.map(({ p, pi, edd, ga }) => { const d = daysBetween(ymd(), edd); return `<tr><td>${ptLink(p)}</td><td>${esc(age(p.dob))}</td><td>${esc(Object.entries(p.obstetric?.gpale || {}).map(([a, b]) => a + b).join(' '))}</td><td>${fmtD(pi.lmp)}</td><td><b>${fmtD(edd)}</b>${d < 0 ? ' <span class="badge red">past</span>' : d <= 14 ? ' <span class="badge amber">soon</span>' : ''}</td><td>${esc(ga)}</td><td>${p.lastVisit ? fmtD(p.lastVisit) : ''}${p.lastVisit && daysBetween(p.lastVisit, ymd()) > 35 ? ' <span class="badge red">overdue</span>' : ''}</td><td><a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(p.mobile, `Namaste ${p.name}, `, S.settings.cc)}">WA</a></td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">No pregnant patients in this range.</td></tr>'}</tbody></table></div>`;
    $$('[data-r]', el).forEach((b) => (b.onclick = () => { range = b.dataset.r; draw(); }));
    $$('[data-b]', el).forEach((b) => (b.onclick = () => { by = b.dataset.b; draw(); }));
    $('#csv', el).onclick = () => downloadCsv(`pregnancy-list-${ymd()}.csv`, [['Name', 'Office ID', 'Mobile', 'Age', 'LMP', 'EDD', 'GA today', 'Last visit'], ...rows.map(({ p, pi, edd, ga }) => [p.name, p.officeId, p.mobile, age(p.dob), pi.lmp, edd, ga, (p.lastVisit || '').slice(0, 10)])]);
  };
  draw();
}

// ---------- follow-ups ----------
async function followups(el) {
  const vs = await allVisits();
  const latest = {};
  for (const v of vs) if (!latest[v.patientId] || v.date > latest[v.patientId]) latest[v.patientId] = v.date;
  let mode = 'upcoming', from = ymd(), to = addDays(ymd(), 7);
  const msg = (p, date) => S.settings.fuMsg.replace(/\{(\w+)\}/g, (_, k) => ({ name: p.name, date: fmtDL(date), clinic: S.settings.clinic || 'our clinic', doctor: S.settings.name, phone: S.settings.phone }[k] ?? ''));
  const draw = () => {
    const rows = [];
    for (const v of vs) {
      const d = v.followUp?.date; if (!d) continue;
      const p = pt(v.patientId); if (!p) continue;
      const cameBack = latest[v.patientId] > v.date;
      if (mode === 'upcoming' && (d < from || d > to || cameBack)) continue;
      if (mode === 'defaulters' && (d >= ymd() || cameBack || d < addDays(ymd(), -90))) continue;
      if (mode === 'all' && (d < from || d > to)) continue;
      rows.push({ v, p, d, cameBack });
    }
    rows.sort((a, b) => (mode === 'defaulters' ? b.d.localeCompare(a.d) : a.d.localeCompare(b.d)));
    el.innerHTML = `<div class="toolbar"><div class="seg">${[['upcoming', 'Due'], ['defaulters', 'Missed (last 90 days)'], ['all', 'All in range']].map(([k, l]) => `<button data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${mode !== 'defaulters' ? `<div class="field"><label>From</label><input type="date" id="f1" value="${from}"></div><div class="field"><label>To</label><input type="date" id="f2" value="${to}"></div>` : ''}
      <span class="muted">${rows.length} follow-ups</span><button class="btn sm ghost right" id="csv">Export CSV</button></div>
      <div class="card tscroll" style="padding:0"><table class="t"><thead><tr><th>Follow-up</th><th>Patient</th><th>Last visit</th><th>Diagnosis / note</th><th>Status</th><th>Reminder</th></tr></thead><tbody>
      ${rows.map(({ v, p, d, cameBack }) => `<tr><td class="nowrap"><b>${fmtD(d)}</b></td><td>${ptLink(p)}</td><td>${fmtD(v.date)}</td><td>${esc((v.diagnosis || []).map((x) => x.n).join(', ') || (v.complaints || []).slice(0, 2).map((x) => x.n).join(', '))}${v.followUp.note ? `<div class="tiny muted">${esc(v.followUp.note)}</div>` : ''}</td><td>${cameBack ? '<span class="badge green">Came</span>' : d < ymd() ? '<span class="badge red">Missed</span>' : d === ymd() ? '<span class="badge amber">Today</span>' : '<span class="badge gray">Due</span>'}</td><td><a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(p.mobile, msg(p, d), S.settings.cc)}">WhatsApp</a></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No follow-ups here.</td></tr>'}</tbody></table></div>`;
    $$('[data-m]', el).forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
    if ($('#f1', el)) { $('#f1', el).onchange = (e) => { from = e.target.value; draw(); }; $('#f2', el).onchange = (e) => { to = e.target.value; draw(); }; }
    $('#csv', el).onclick = () => downloadCsv(`follow-ups-${ymd()}.csv`, [['Follow-up date', 'Name', 'Mobile', 'Office ID', 'Visit date', 'Diagnosis', 'Note', 'Came back'], ...rows.map(({ v, p, d, cameBack }) => [d, p.name, p.mobile, p.officeId, v.date.slice(0, 10), (v.diagnosis || []).map((x) => x.n).join('; '), v.followUp.note || '', cameBack ? 'yes' : 'no'])]);
  };
  draw();
}

// ---------- visits ----------
async function visits(el) {
  const vs = await allVisits();
  let from = addDays(ymd(), -6), to = ymd();
  const draw = () => {
    const rows = vs.filter((v) => v.date && v.date.slice(0, 10) >= from && v.date.slice(0, 10) <= to).sort((a, b) => b.date.localeCompare(a.date));
    const first = {}; for (const v of vs) if (!first[v.patientId] || v.date < first[v.patientId]) first[v.patientId] = v.date;
    el.innerHTML = `<div class="toolbar"><div class="field"><label>From</label><input type="date" id="f1" value="${from}"></div><div class="field"><label>To</label><input type="date" id="f2" value="${to}"></div>
      <div class="seg">${[['Today', 0, 0], ['Yesterday', 1, 1], ['7 days', 6, 0], ['30 days', 29, 0]].map(([l, a, b]) => `<button data-q="${a},${b}">${l}</button>`).join('')}</div>
      <span class="muted">${rows.length} visits · ${new Set(rows.map((v) => v.patientId)).size} patients · ${rows.filter((v) => first[v.patientId] === v.date).length} new</span><button class="btn sm ghost right" id="csv">Export CSV</button></div>
      <div class="card tscroll" style="padding:0"><table class="t"><thead><tr><th>Date</th><th>Patient</th><th>Complaints</th><th>Diagnosis</th><th>Medicines</th></tr></thead><tbody>
      ${rows.slice(0, 500).map((v) => { const p = pt(v.patientId); return p ? `<tr class="click" data-go="#/clinic/${encodeURIComponent(p.id)}"><td class="nowrap">${fmtD(v.date)}<div class="tiny muted">${v.date.slice(11, 16)}</div></td><td>${ptLink(p)}${first[v.patientId] === v.date ? ' <span class="badge">New</span>' : ''}</td><td>${esc((v.complaints || []).map((x) => x.n).join(', '))}</td><td>${esc((v.diagnosis || []).map((x) => x.n).join(', '))}</td><td class="small">${esc((v.meds || []).map((x) => x.n).join(', '))}</td></tr>` : ''; }).join('') || '<tr><td colspan="5" class="empty">No visits in this range.</td></tr>'}</tbody></table></div>`;
    $('#f1', el).onchange = (e) => { from = e.target.value; draw(); }; $('#f2', el).onchange = (e) => { to = e.target.value; draw(); };
    $$('[data-q]', el).forEach((b) => (b.onclick = () => { const [a, c] = b.dataset.q.split(',').map(Number); from = addDays(ymd(), -a); to = addDays(ymd(), -c); draw(); }));
    $('#csv', el).onclick = () => downloadCsv(`visits-${from}-to-${to}.csv`, [['Date', 'Time', 'Name', 'Office ID', 'Mobile', 'Complaints', 'Diagnosis', 'Medicines', 'Investigations', 'Follow-up'], ...rows.map((v) => { const p = pt(v.patientId) || {}; return [v.date.slice(0, 10), v.date.slice(11, 16), p.name, p.officeId, p.mobile, (v.complaints || []).map((x) => x.n).join('; '), (v.diagnosis || []).map((x) => x.n).join('; '), (v.meds || []).map((x) => x.n).join('; '), (v.tests || []).map((x) => x.n).join('; '), v.followUp?.date || '']; })]);
  };
  draw();
}

// ---------- vaccination ----------
async function vaccination(el) {
  const all = await DB.all('vaccinations');
  let mode = 'due';
  const draw = () => {
    const t = ymd();
    const rows = all.filter((v) => (mode === 'due' ? !v.given && v.due && v.due >= addDays(t, -7) && v.due <= addDays(t, 30) : mode === 'overdue' ? !v.given && v.due && v.due < t : !!v.given)).sort((a, b) => (mode === 'given' ? (b.given || '').localeCompare(a.given || '') : (a.due || '').localeCompare(b.due || '')));
    el.innerHTML = `<div class="toolbar"><div class="seg">${[['due', 'Due (next 30 days)'], ['overdue', 'Overdue'], ['given', 'Given']].map(([k, l]) => `<button data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div><span class="muted">${rows.length}</span><button class="btn sm ghost right" id="csv">Export CSV</button></div>
      <div class="card tscroll" style="padding:0"><table class="t"><thead><tr><th>Patient</th><th>Vaccine</th><th>Due</th><th>Given</th><th>Brand</th></tr></thead><tbody>${rows.map((v) => { const p = pt(v.patientId); return p ? `<tr><td>${ptLink(p)}</td><td>${esc(v.n)}</td><td>${v.due ? fmtD(v.due) : ''}</td><td>${v.given ? fmtD(v.given) : ''}</td><td>${esc(v.brand || '')}</td></tr>` : ''; }).join('') || '<tr><td colspan="5" class="empty">Nothing here.</td></tr>'}</tbody></table></div>`;
    $$('[data-m]', el).forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
    $('#csv', el).onclick = () => downloadCsv(`vaccinations-${mode}-${t}.csv`, [['Name', 'Mobile', 'Vaccine', 'Due', 'Given', 'Brand'], ...rows.map((v) => { const p = pt(v.patientId) || {}; return [p.name, p.mobile, v.n, v.due, v.given, v.brand]; })]);
  };
  draw();
}

// ---------- accounting ----------
async function accounting(el) {
  const bills = await DB.all('bills');
  let [from, to] = monthRange(0);
  const draw = () => {
    // receipt numbers sort as numbers (R-9 before R-10); cancelled bills are listed but never counted
    const rows = bills.filter((b) => b.date >= from && b.date <= to).sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no, undefined, { numeric: true }));
    const live = rows.filter((b) => b.status !== 'cancelled');
    const sum = (f) => live.reduce((a, b) => a + (+f(b) || 0), 0);
    // money collected is counted on the day it was paid, so a balance paid next month shows next month
    const pays = bills.filter((b) => b.status !== 'cancelled').flatMap((b) => b.payments || (b.paid ? [{ date: b.date, amt: b.paid, mode: b.mode }] : [])).filter((x) => x.date >= from && x.date <= to);
    const byMode = {}; for (const x of pays) byMode[x.mode] = (byMode[x.mode] || 0) + (+x.amt || 0);
    const collected = pays.reduce((a, x) => a + (+x.amt || 0), 0);
    el.innerHTML = `<div class="toolbar"><div class="field"><label>From</label><input type="date" id="f1" value="${from}"></div><div class="field"><label>To</label><input type="date" id="f2" value="${to}"></div><div class="seg"><button data-mm="0">This month</button><button data-mm="-1">Last month</button></div><button class="btn sm ghost right" id="csv">Export CSV</button></div>
      <div class="grid4" style="margin-bottom:14px"><div class="stat"><div class="v">${money(sum((b) => b.total))}</div><div class="l">Billed</div></div><div class="stat"><div class="v">${money(collected)}</div><div class="l">Collected</div></div><div class="stat"><div class="v">${money(sum((b) => b.total - b.paid))}</div><div class="l">Pending</div></div><div class="stat"><div class="v small" style="font-size:1rem">${Object.entries(byMode).map(([m, v]) => `${esc(m)}: ${money(v)}`).join('<br>') || '-'}</div><div class="l">By mode</div></div></div>
      <div class="card tscroll" style="padding:0"><table class="t"><thead><tr><th>Date</th><th>Receipt</th><th>Patient</th><th>Items</th><th>Total</th><th>Paid</th><th>Mode</th></tr></thead><tbody>${rows.map((b) => { const p = pt(b.patientId); const off = b.status === 'cancelled'; return `<tr ${off ? 'style="opacity:.5;text-decoration:line-through"' : ''}><td>${fmtD(b.date)}</td><td>${esc(b.no)}${off ? ' <span class="badge gray">cancelled</span>' : ''}</td><td>${p ? ptLink(p) : ''}</td><td>${esc(b.items.map((i) => i.n).join(', '))}</td><td>${money(b.total)}</td><td>${money(b.paid)}${!off && b.total - b.paid > 0 ? ' <span class="badge red">due</span>' : ''}</td><td>${esc(b.mode)}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">No bills in this range. Billing was off in the old app, so there are none from the import.</td></tr>'}</tbody></table></div>`;
    $('#f1', el).onchange = (e) => { from = e.target.value; draw(); }; $('#f2', el).onchange = (e) => { to = e.target.value; draw(); };
    $$('[data-mm]', el).forEach((b) => (b.onclick = () => { [from, to] = monthRange(+b.dataset.mm); draw(); }));
    $('#csv', el).onclick = () => downloadCsv(`accounts-${from}-to-${to}.csv`, [['Date', 'Receipt', 'Name', 'Mobile', 'Items', 'Discount', 'Total', 'Paid', 'Mode', 'Status'], ...rows.map((b) => { const p = pt(b.patientId) || {}; return [b.date, b.no, p.name, p.mobile, b.items.map((i) => `${i.n} x${i.qty}`).join('; '), b.discount, b.total, b.paid, b.mode, b.status === 'cancelled' ? `cancelled: ${b.cancelReason || ''}` : 'issued']; })]);
  };
  draw();
}

// ---------- analytics ----------
export async function renderAnalytics(app) {
  const vs = await allVisits();
  const bills = await DB.all('bills');
  app.innerHTML = `${topbar('Analytics')}<div class="page" id="an"></div>`;
  const el = $('#an');
  let days = 30, tab = 'symptoms';
  const draw = () => {
    const from = days ? addDays(ymd(), -days + 1) : '0000';
    const rows = vs.filter((v) => v.date && v.date.slice(0, 10) >= from);
    const first = {}; for (const v of vs) if (!first[v.patientId] || v.date < first[v.patientId]) first[v.patientId] = v.date;
    const newPts = rows.filter((v) => first[v.patientId] === v.date).length;
    const rev = bills.filter((b) => b.status !== 'cancelled').flatMap((b) => b.payments || (b.paid ? [{ date: b.date, amt: b.paid }] : [])).filter((x) => x.date >= from).reduce((a, x) => a + (+x.amt || 0), 0);
    const per = days && days <= 31 ? 'D' : days && days <= 120 ? 'W' : 'M';
    const series = {}; for (const v of rows) { const k = bucketKey(v.date, per); series[k] = (series[k] || 0) + 1; }
    // every day / week / month in the range, including the empty ones, so gaps show as gaps
    const keys = [];
    const start = days ? from : (rows.reduce((a, v) => (v.date < a ? v.date : a), ymd())).slice(0, 10);
    for (let d = start; d <= ymd() && keys.length < 400;) {
      const k = bucketKey(d, per);
      if (keys[keys.length - 1] !== k) keys.push(k);
      if (per === 'M') { const p = parseD(d); d = ymd(new Date(p.getFullYear(), p.getMonth() + 1, 1)); } else d = addDays(d, per === 'W' ? 7 : 1);
    }
    if (per === 'W' && keys[keys.length - 1] !== bucketKey(ymd(), 'W')) keys.push(bucketKey(ymd(), 'W'));
    const top = (fn) => { const c = {}; for (const v of rows) for (const n of fn(v)) { const k = norm(n); if (!k) continue; (c[k] ||= { n, c: 0 }).c++; } return Object.values(c).sort((a, b) => b.c - a.c).slice(0, 25); };
    const lists = { symptoms: () => top((v) => (v.complaints || []).map((x) => x.n)), diagnosis: () => top((v) => (v.diagnosis || []).map((x) => x.n)), medicines: () => top((v) => (v.meds || []).map((x) => x.n)), investigations: () => top((v) => (v.tests || []).map((x) => x.n)), findings: () => top((v) => (v.findings || []).map((x) => x.n)) };
    const L = lists[tab](); const max = Math.max(1, ...L.map((x) => x.c));
    el.innerHTML = `<div class="toolbar"><div class="seg">${[[7, '7 days'], [30, '30 days'], [90, '3 months'], [365, '12 months'], [0, 'All time']].map(([d, l]) => `<button data-d="${d}" class="${days === d ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="grid4" style="margin-bottom:14px"><div class="stat"><div class="v">${rows.length.toLocaleString('en-IN')}</div><div class="l">Visits</div></div><div class="stat"><div class="v">${new Set(rows.map((v) => v.patientId)).size.toLocaleString('en-IN')}</div><div class="l">Patients seen</div></div><div class="stat"><div class="v">${newPts.toLocaleString('en-IN')}</div><div class="l">New patients</div></div><div class="stat"><div class="v">${money(rev)}</div><div class="l">Collected</div></div></div>
      <div class="card"><h3>Visits</h3><svg class="chart" id="ac"></svg></div>
      <div class="card"><div class="tabs" style="position:static">${Object.keys(lists).map((k) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
      <div class="bars">${L.map((x) => `<div class="b"><span class="ellip" title="${esc(x.n)}">${esc(x.n)}</span><i style="width:${(100 * x.c) / max}%"></i><b>${x.c}</b></div>`).join('') || '<div class="empty">No data in this range.</div>'}</div></div>`;
    drawChart($('#ac', el), keys.map((k) => [per === 'M' ? fmtD(k + '-01').slice(3) : fmtD(k).slice(0, 6), series[k] || 0]), { bars: true });
    $$('[data-d]', el).forEach((b) => (b.onclick = () => { days = +b.dataset.d; draw(); }));
    $$('[data-t]', el).forEach((b) => (b.onclick = () => { tab = b.dataset.t; draw(); }));
  };
  draw();
}
