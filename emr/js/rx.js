// Prescription / certificate / receipt rendering, shared by preview, Rx cards and printing.
import { S, pregInfo } from './state.js';
import { esc, fmtDN, fmtT, age, gpalHtml, gpalStr, fmtDL, money, $ } from './util.js';

const CM = 37.8; // px per cm at 96 dpi
export const PAPER = { A4: [21, 29.7], A5: [14.8, 21], Letter: [21.6, 27.9] };

export function symText(x) {
  const bits = [];
  for (const [q, v] of x.h || []) bits.push(q ? `${q}: ${v}` : v);
  if (x.dur) bits.push(`${x.dur} ${x.durT || ''}`.trim());
  if (x.sev) bits.push(x.sev);
  if (x.note) bits.push(x.note);
  return bits.length ? `${x.n} (${bits.join(', ')})` : x.n;
}
export const dxText = (x) => (x.note ? `${x.n} (${x.note})` : x.n);
export function doseText(m) {
  const parts = [];
  if (m.q || m.qt) parts.push(`${m.q || ''} ${m.qt || ''}`.trim());
  if (m.sch) parts.push(m.sch.split(',').slice(0, 3).join('-'));
  if (m.f) parts.push(m.f);
  if (m.t) parts.push(m.t);
  return parts.join(', ');
}
export const durText = (m) => (m.d ? (/^\d/.test(m.d) ? `${m.d} ${m.dt || ''}`.trim() : m.d) : '');
export function medLine(m) { return [m.n, doseText(m), durText(m) && `× ${durText(m)}`, m.note && `(${m.note})`].filter(Boolean).join('  '); }

export function vitalsText(vit = {}) {
  const o = [];
  if (vit.sys || vit.dia) o.push(`BP ${vit.sys || '-'}/${vit.dia || '-'} mmHg`);
  if (vit.weight) o.push(`Wt ${vit.weight} kg`);
  if (vit.height) o.push(`Ht ${vit.height} cm`);
  if (vit.bmi) o.push(`BMI ${vit.bmi}`);
  if (vit.pulse) o.push(`Pulse ${vit.pulse}/min`);
  if (vit.temp) o.push(`Temp ${vit.temp} °F`);
  if (vit.spo2) o.push(`SpO2 ${vit.spo2}%`);
  if (vit.fundal) o.push(`Fundal ht ${vit.fundal} cm`);
  if (vit.rbs) o.push(`RBS ${vit.rbs} mg/dl`);
  return o.join(', ');
}
export function obstetricLines(p) {
  const o = p?.obstetric || {};
  return (o.pregnancies || []).map((g, i) => {
    const { n, ...f } = g;
    const t = f.Type || '';
    const skip = ['Type', 'Pregnancy Start Date', 'GA by USG', 'End Pregnancy'];
    const fmt = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDN(v) : v);
    const rest = Object.entries(f).filter(([k]) => !skip.includes(k)).map(([k, v]) => (['Mode', 'Child', 'Note', 'Notes'].includes(k) ? v : `${k.replace(' (kg)', '')}: ${fmt(v)}${k.includes('(kg)') ? ' kg' : ''}`));
    if (t === 'Pregnant' && f['Pregnancy Start Date']) rest.unshift(`LMP ${fmtDN(f['Pregnancy Start Date'])}`);
    return `${i + 1}: ${t}${rest.length ? ', ' + rest.join(', ') : ''}`;
  });
}

// ---------- letterhead ----------
export function letterhead(st = S.settings) {
  if (st.headerMode === 'blank') return '';
  return `<div class="lh">${st.logo ? `<img src="${st.logo}" alt="">` : ''}
    <div><div class="dn">${esc(st.name)}</div><div class="ds">${[st.show.qual && st.qual, st.spec].filter(Boolean).map(esc).join('<br>')}${st.show.reg && st.reg ? `<br>Reg. No. ${esc(st.reg)}` : ''}</div></div>
    <div class="cl">${st.clinic ? `<b>${esc(st.clinic)}</b><br>` : ''}${esc(st.address)}${st.timings ? `<br>${esc(st.timings)}` : ''}${st.phone ? `<br>☎ ${esc(st.phone)}` : ''}${st.email ? `<br>${esc(st.email)}` : ''}${st.website ? `<br>${esc(st.website)}` : ''}</div></div>`;
}
function signBlock(st = S.settings) {
  if (!st.show.signature) return '';
  return `<div class="sig"><div>${st.signature ? `<img src="${st.signature}" alt="">` : '<div style="height:40px"></div>'}<b>${esc(st.name)}</b>${st.show.qual && st.qual ? `<br><span style="font-size:.85em">${esc(st.qual)}</span>` : ''}${st.show.reg && st.reg && st.headerMode === 'blank' ? `<br><span style="font-size:.85em">Reg. No. ${esc(st.reg)}</span>` : ''}</div></div>`;
}
function footer(st = S.settings) {
  return st.show.footer && st.footer ? `<div class="foot" style="text-align:${st.footerAlign}">${esc(st.footer)}</div>` : '';
}
export function paperStyle(st = S.settings) {
  const [w, h] = PAPER[st.paper] || PAPER.A4;
  return `width:${w * CM}px;min-height:${h * CM}px;padding:${st.mTop * CM}px ${st.mRight * CM}px ${st.mBottom * CM}px ${st.mLeft * CM}px;--rx-color:${st.color};--rx-fs:${st.fontSize}pt;--rx-font:${st.font}`;
}

// ---------- prescription ----------
export function rxHtml(v, p, { vitals = {}, labs = [] } = {}) {
  const st = S.settings, sh = st.show;
  const pg = v.gynae || {};
  // A visit saved with its own snapshot prints that snapshot. Without one (older imports), the patient's
  // current pregnancy is used only for visits made during it, so an old Rx never shows today's LMP / EDD.
  const curPreg = pregInfo(p);
  const preg = !v.gynae && curPreg && (v.date || '').slice(0, 10) >= curPreg.lmp ? curPreg : null;
  const g = pg.gpale || p?.obstetric?.gpale;
  // during a pregnancy the pregnancy's LMP is printed, so it always matches the EDD beside it
  const lmp = v.gynae ? pg.lmp : preg ? (preg.lmpKnown ? preg.lmp : '') : p?.menstrual?.lmp && (v.date || '').slice(0, 10) >= p.menstrual.lmp ? p.menstrual.lmp : '';
  const edd = pg.edd || preg?.edd;
  const sec = (title, inner) => (inner ? `<div class="sec"><b class="h">${title}:</b> ${inner}</div>` : '');
  const secList = (title, arr) => (arr?.length ? `<div class="sec"><b class="h">${title}:</b><ul>${arr.map((x) => `<li>${x}</li>`).join('')}</ul></div>` : '');
  const out = [];
  out.push(letterhead(st));
  out.push(`<div class="pbox">
    <div><b>Name:</b> ${esc(p?.name)}</div><div><b>Date:</b> ${fmtDN(v.date)} ${fmtT(v.date)}</div><div>${sh.gpal && g ? `<b>GPALE:</b> ${gpalHtml(g)}` : ''}</div>
    <div><b>Age/Sex:</b> ${esc(age(p?.dob, (v.date || '').slice(0, 10)))} / ${esc((p?.sex || 'F')[0])}</div><div>${sh.mobile && p?.mobile ? `<b>Mobile:</b> ${esc(p.mobile)}` : ''}</div><div>${sh.lmp && lmp ? `<b>LMP:</b> ${fmtDN(lmp)}` : ''}</div>
    <div>${sh.officeId && p?.officeId ? `<b>Office ID:</b> ${esc(p.officeId)}` : ''}</div><div></div><div>${sh.lmp && edd && (pg.pregnant || preg) ? `<b>EDD:</b> ${fmtDN(edd)}${pg.ga ? ` (${esc(pg.ga)})` : ''}` : ''}</div>
  </div>`);
  if (sh.vitals) out.push(sec('Vitals', esc(vitalsText(vitals))));
  if (sh.history) out.push(sec('Medical history', esc([p?.medicalHistory, p?.surgicalHistory && `Surgical: ${p.surgicalHistory}`, p?.familyHistory && `Family: ${p.familyHistory}`].filter(Boolean).join('; '))));
  if (sh.allergies && p?.allergies) out.push(sec('Allergies', esc(p.allergies)));
  if (sh.menstrual && v.menstrualNote) out.push(sec('Menstrual history', esc(v.menstrualNote)));
  if (sh.obstetric && v.printObs) { const l = obstetricLines(p); if (l.length) out.push(secList('Obstetric history', l.map(esc))); }
  if (sh.symptoms && v.complaints?.length) out.push(sec('Symptoms', esc(v.complaints.map(symText).join(', '))));
  if (sh.findings && v.findings?.length) out.push(`<div class="sec"><b class="h">Findings:</b><br>${v.findings.map((x) => esc(symText(x))).join('<br>')}</div>`);
  if (sh.diagnosis && v.diagnosis?.length) out.push(sec('Diagnosis', esc(v.diagnosis.map(dxText).join(', '))));
  if (sh.labResults && labs.length) out.push(sec('Investigation results', esc(labs.map((l) => `${l.param || l.test}: ${l.v}${l.unit ? ' ' + l.unit : ''}`).join(', '))));
  if (v.meds?.length) {
    out.push('<div class="rxsym">℞</div>');
    if (st.medLayout === 'list') {
      out.push(`<ol style="margin:0 0 10px;padding-left:22px">${v.meds.map((m) => `<li style="margin-bottom:4px"><b>${esc(m.cat ? m.cat + ' ' : '')}${esc(m.n)}</b>${sh.composition && m.comp ? `<div class="comp">${esc(m.comp)}</div>` : ''}<div>${esc(doseText(m))}${durText(m) ? ` × ${esc(durText(m))}` : ''}${m.note ? ` <i>(${esc(m.note)})</i>` : ''}</div></li>`).join('')}</ol>`);
    } else {
      const man = st.doseStyle === 'man';
      out.push(`<table class="meds"><thead><tr><th style="width:22px">#</th><th>Medicine</th>${man ? '<th>Qty</th><th>Morning</th><th>Afternoon</th><th>Night</th>' : '<th>Dose</th>'}<th>Duration</th></tr></thead><tbody>${v.meds.map((m, i) => {
        const sch = (m.sch || '').split(',');
        const tick = (k) => (+sch[k] ? (sch[k] === '1' ? '✓' : esc(sch[k])) : '');
        return `<tr><td class="c">${i + 1}</td><td>${esc(m.cat ? m.cat + ' ' : '')}<b>${esc(m.n)}</b>${sh.composition && m.comp ? `<div class="comp">${esc(m.comp)}</div>` : ''}${m.note ? `<div><i>${esc(m.note)}</i></div>` : ''}</td>${man ? `<td class="c">${esc(`${m.q || ''} ${m.qt || ''}`)}<div style="font-size:.85em">${esc([m.sch ? '' : m.f, m.t].filter(Boolean).join(', '))}</div></td><td class="c">${tick(0)}</td><td class="c">${tick(1)}</td><td class="c">${tick(2)}</td>` : `<td>${esc(doseText(m))}</td>`}<td>${esc(durText(m))}</td></tr>`;
      }).join('')}</tbody></table>`);
    }
  }
  if (sh.tests && v.tests?.length) out.push(sec('Advised investigations', esc(v.tests.map((t) => t.n + (t.on ? ` (on ${fmtDN(t.on)})` : '')).join(', '))));
  if (sh.procedures && v.procedures?.length) out.push(secList('Advised procedures', v.procedures.map((x) => esc(x.n + (x.params?.length ? ' — ' + x.params.map(([a, b]) => `${a}: ${b}`).join(', ') : '')))));
  if (sh.advice && v.advice?.length) out.push(secList('Instructions', v.advice.map(esc)));
  if (sh.plans && v.plans?.length) for (const pl of v.plans) out.push(`<div class="sec"><b class="h">${esc(pl.n)}:</b><ul>${(pl.items || []).map(([a, b]) => `<li><b>${esc(a)}</b> ${esc(b)}</li>`).join('')}</ul></div>`);
  if (v.rxNote) out.push(sec('Note', esc(v.rxNote)));
  if (sh.refer && v.refer?.length) out.push(sec('Referred to', esc(v.refer.map((r) => [r.n, r.spec, r.note].filter(Boolean).join(', ')).join('; '))));
  if (sh.followUp && v.followUp && (v.followUp.date || v.followUp.note)) out.push(sec('Follow up', `${v.followUp.date ? `<b>${fmtDL(v.followUp.date)}</b>` : ''}${v.followUp.note ? ` ${esc(v.followUp.note)}` : ''}`));
  out.push(signBlock(st));
  out.push(footer(st));
  return `<div class="rx-doc">${out.join('')}</div>`;
}

// Short summary for a WhatsApp message.
export function rxText(v, p) {
  const st = S.settings;
  const L = [`*${st.name || 'Prescription'}*${st.clinic ? ' – ' + st.clinic : ''}`, `${p?.name || ''} · ${fmtDN(v.date)}`, ''];
  if (v.diagnosis?.length) L.push(`*Diagnosis:* ${v.diagnosis.map((x) => x.n).join(', ')}`);
  if (v.meds?.length) { L.push('*Medicines:*'); v.meds.forEach((m, i) => L.push(`${i + 1}. ${m.cat ? m.cat + ' ' : ''}${m.n} – ${doseText(m)}${durText(m) ? ' × ' + durText(m) : ''}${m.note ? ' (' + m.note + ')' : ''}`)); }
  if (v.tests?.length) L.push(`*Tests:* ${v.tests.map((t) => t.n).join(', ')}`);
  if (v.advice?.length) { L.push('*Advice:*'); v.advice.forEach((a) => L.push(`• ${a}`)); }
  if (v.followUp?.date) L.push(`*Follow up:* ${fmtDL(v.followUp.date)}${v.followUp.note ? ' – ' + v.followUp.note : ''}`);
  if (st.phone) L.push('', `☎ ${st.phone}`);
  return L.join('\n');
}

// ---------- certificate & receipt ----------
export function certHtml(c, p) {
  return `<div class="rx-doc">${letterhead()}<div style="text-align:right">Date: ${fmtDN(c.date)}</div><div class="cert"><h2>${esc(c.title)}</h2><div>${c.html}</div></div>${signBlock()}${footer()}</div>`;
}
export function receiptHtml(b, p) {
  const st = S.settings;
  return `<div class="rx-doc">${letterhead()}
    <h2 style="text-align:center;margin:6px 0 12px">Receipt${b.status === 'cancelled' ? ' <span style="color:#c00">(CANCELLED)</span>' : ''}</h2>
    <div class="pbox"><div><b>Name:</b> ${esc(p?.name)}</div><div><b>Receipt no.:</b> ${esc(b.no)}</div><div><b>Date:</b> ${fmtDN(b.date)}</div>
    <div><b>Office ID:</b> ${esc(p?.officeId || '')}</div><div><b>Mobile:</b> ${esc(p?.mobile || '')}</div><div>${st.gstin ? `<b>GSTIN:</b> ${esc(st.gstin)}` : ''}</div></div>
    <table class="meds"><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>
    ${b.items.map((it, i) => `<tr><td class="c">${i + 1}</td><td>${esc(it.n)}</td><td class="c">${it.qty}</td><td>${money(it.p)}</td><td>${money(it.p * it.qty)}</td></tr>`).join('')}
    ${b.discount ? `<tr><td></td><td colspan="3">Discount</td><td>- ${money(b.discount)}</td></tr>` : ''}
    <tr><td></td><td colspan="3"><b>Total</b></td><td><b>${money(b.total)}</b></td></tr></tbody></table>
    <div>Paid: <b>${money(b.paid)}</b>${(b.payments || []).length > 1 ? ` (${b.payments.map((x) => `${money(x.amt)} ${esc(x.mode)} on ${fmtDN(x.date)}`).join('; ')})` : ` by ${esc(b.mode)}`}${b.total - b.paid > 0 ? ` · Balance due: <b>${money(b.total - b.paid)}</b>` : ''}</div>
    ${b.note ? `<div style="margin-top:6px">${esc(b.note)}</div>` : ''}${signBlock()}${footer()}</div>`;
}

// Print any of the above on the configured paper.
export function printDoc(inner) {
  const st = S.settings;
  const [w, h] = PAPER[st.paper] || PAPER.A4;
  let style = $('#print-page-style');
  if (!style) { style = document.createElement('style'); style.id = 'print-page-style'; document.head.appendChild(style); }
  style.textContent = `@page { size: ${w}cm ${h}cm; margin: 0; }`;
  const root = $('#print-root');
  root.innerHTML = `<div class="paper" style="${paperStyle(st)};min-height:0">${inner}</div>`;
  setTimeout(() => { window.print(); }, 60);
}
export { gpalStr };
