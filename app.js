(() => {
'use strict';
/* ================= helpers ================= */
const CFG = window.LOGBOOK_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = n => Math.round((+n || 0) * 10) / 10;
const f1 = n => { n = r1(n); return n ? n.toFixed(1) : ''; };
const h1 = n => r1(n).toFixed(1);
const pad = n => String(n).padStart(2, '0');
const MON = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const monLabel = k => MON[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);
const APPS = ['ILS','VOR','V/ILS','RNAV','NDB','TACAN','PAR','SRA'];
// Default stations when there is no history yet: military fields first (Subang, Kuantan, Gong Kedak, Butterworth, Alor Setar), then Kuching, Labuan, Tawau.
const BASE = ['SZB', 'KUA', 'GK', 'BWH', 'AOR', 'KCH', 'LBU', 'TWU'];
const COLS = ['d1','d2','dd','n1','n2','nd'];
const COLN = ['1st Pilot','2nd Pilot','Dual','1st Pilot','2nd Pilot','Dual'];
const BFK = [['d1','(1) Day 1st Pilot'],['d2','(2) Day 2nd Pilot'],['dd','(3) Day Dual'],['n1','(4) Night 1st Pilot'],['n2','(5) Night 2nd Pilot'],['nd','(6) Night Dual'],['cap','(8) Captain'],['sim','(9) Sim'],['act','(10) Act']];
const DEMO = new URLSearchParams(location.search).has('demo');

const tot = f => r1(COLS.reduce((a, k) => a + (+f[k] || 0), 0));
const night = f => r1((+f.n1 || 0) + (+f.n2 || 0) + (+f.nd || 0));
// Column (4) of the aircrew book is free text; numbers written there (e.g. instructor hours) are added up.
const spNum = v => /^\s*\d+(\.\d+)?\s*$/.test(v || '') ? +v : 0;
const zero = () => ({ sp: 0, d1: 0, d2: 0, dd: 0, n1: 0, n2: 0, nd: 0, t: 0, cap: 0, sim: 0, act: 0, n: 0, apps: {}, types: new Set(), ldd: 0, ldn: 0 });
function addTo(s, f) {
  COLS.forEach(k => s[k] += +f[k] || 0);
  s.sp += spNum(f.spare); s.t += tot(f); s.cap += +f.cap || 0; s.sim += +f.sim || 0; s.act += +f.act || 0; s.n++;
  s.ldd += +f.ldg_day || 0; s.ldn += +f.ldg_night || 0;
  (f.approaches || []).forEach(a => s.apps[a.t] = (s.apps[a.t] || 0) + (+a.n || 0));
  if (f.ac_type) s.types.add(f.ac_type);
  return s;
}
const sumOf = list => list.reduce(addTo, zero());
function bfTotals() {
  const b = settings.bf || {}, s = zero();
  BFK.forEach(([k]) => s[k] = +b[k] || 0);
  s.t = COLS.reduce((a, k) => a + s[k], 0);
  return s;
}
const plus = (a, b) => { const s = zero(); ['d1','d2','dd','n1','n2','nd','t','cap','sim','act','sp'].forEach(k => s[k] = (a[k] || 0) + (b[k] || 0)); return s; };
const appsTxt = o => Object.entries(o).map(([t, n]) => t + ' ' + pad(n)).join(' / ');
const sorted = () => [...flights].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.created_at || '').localeCompare(String(b.created_at || '')));
function toast(t) { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => e.style.display = 'none', 2600); }
const errMsg = e => e?.message || e?.error_description || String(e);

/* ================= state ================= */
let sb = null, user = null, flights = [], editId = null, role = '2', apps = [], deferredInstall = null;
const DEF_SETTINGS = { full_name: '', rank: '', unit: '', base: '', short_name: '', bf: {}, bf_note: '' };
let settings = { ...DEF_SETTINGS };
// licence: 14-day free trial, then an AVTR- code (RM49, one time) from avtrcrew.com; scan credits from SCAN- codes
let acct = null;
const SHOP = 'https://avtrcrew.com';
const PRICES = { app: 'RM49 one time', scan: [['RM10', 12], ['RM25', 35]] };
const licensed = () => DEMO || !!acct?.licensed_at;
const isAdmin = () => !!acct?.is_admin;
const trialLeft = () => acct ? Math.max(0, Math.ceil((new Date(acct.trial_ends) - Date.now()) / 864e5)) : 14;
const canWrite = () => DEMO || !acct || licensed() || new Date(acct.trial_ends) > new Date();
const READONLY_MSG = 'Your 14-day free trial has ended. Enter your activation code under Licence & credits to keep adding flights.';
const ui = { year: '', q: '', range: '12m', from: '', to: '', pFrom: '', pTo: '', rows: 26 };
try { Object.assign(ui, JSON.parse(localStorage.getItem('lb.ui') || '{}')); } catch (e) {}
const saveUi = () => { try { localStorage.setItem('lb.ui', JSON.stringify(ui)); } catch (e) {} };

/* ================= fleet (aircraft types, silhouettes) ================= */
const DEF_FLEET = [
  { type: 'C130H', reg: 'M30-', nums: '01-09', sil: 'c130' },
  { type: 'C130H-30', reg: 'M30-', nums: '10-16', sil: 'c130x' },
  { type: 'PC-7 MK II', reg: 'M50-', sil: 'pc7' },
  { type: 'KING AIR 350I', reg: 'M101-', sil: 'kingair' },
];
// A saved list from before the "Numbers" field gets the default numbers for C130H / C130H-30.
const fleet = () => (Array.isArray(settings.fleet) && settings.fleet.length
  ? settings.fleet.map(a => a.nums !== undefined ? a : { ...a, nums: DEF_FLEET.find(d => d.type === a.type && d.reg === a.reg)?.nums || '' })
  : DEF_FLEET);
// Is the number after the prefix inside "01-09, 20"-style ranges? null when the aircraft has no ranges or the no. has no number yet.
function numIn(a, tail) {
  if (!a.nums) return null;
  const n = parseInt(tail.slice(a.reg.length), 10); if (isNaN(n)) return null;
  return a.nums.split(/[,\s]+/).filter(Boolean).some(r => { const [x, y = x] = r.split('-').map(v => parseInt(v, 10)); return n >= x && n <= y; });
}
const fleetOf = t => fleet().find(a => a.type === String(t || '').toUpperCase());
// Type for an aircraft no., by the longest matching registration prefix. Keeps `cur` when it also matches.
function guessType(tail, cur) {
  tail = String(tail || '').toUpperCase(); if (!tail) return '';
  const all = fleet().filter(a => a.reg && tail.startsWith(a.reg.toUpperCase())).sort((a, b) => b.reg.length - a.reg.length);
  // a number inside a type's ranges decides it (M30-05 is a C130H, M30-12 a C130H-30)
  const hit = all.find(a => numIn(a, tail) === true); if (hit) return hit.type;
  const m = all.filter(a => numIn(a, tail) !== false);
  const c = fleetOf(cur); if (c && all.includes(c)) return c.type; // a no. outside every range: keep what was chosen
  if (!m.length) return '';
  // several types share a prefix (C130H / C130H-30): take the one flown most with that prefix
  const n = t => flights.filter(f => f.ac_type === t && (f.tail || '').toUpperCase().startsWith(m[0].reg.toUpperCase())).length;
  return m.filter(a => a.reg.length === m[0].reg.length).sort((a, b) => n(b.type) - n(a.type))[0].type;
}
const padTail = t => String(t || '').trim().toUpperCase().replace(/^(.*\D)(\d)$/, '$10$2'); // M101-1 -> M101-01
/* Top-view planforms drawn to each aircraft's real proportions (span, length, engine and tail positions), nose up.
   About 2.8 units per metre for the C-130 (span 40.4 m), 11 for the PC-7 Mk II (10.2 m), 6.35 for the King Air 350i (17.65 m). */
const fx = n => +n.toFixed(2);
const mir = right => { const l = right.slice().reverse().map(([x, y]) => [-x, y]); return [...right, ...l].filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]); };
const poly = pts => 'M' + pts.map(p => fx(p[0]) + ' ' + fx(p[1])).join(' L') + ' Z';
function smooth(pts) { // closed Catmull-Rom curve through the points
  const n = pts.length; let d = `M${fx(pts[0][0])} ${fx(pts[0][1])}`;
  for (let i = 0; i < n; i++) { const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n]; d += ` C${fx(p1[0] + (p2[0] - p0[0]) / 6)} ${fx(p1[1] + (p2[1] - p0[1]) / 6)} ${fx(p2[0] - (p3[0] - p1[0]) / 6)} ${fx(p2[1] - (p3[1] - p1[1]) / 6)} ${fx(p2[0])} ${fx(p2[1])}`; }
  return d + ' Z';
}
const PR = (x, y, r, sp = 1.3) => `<circle cx="${x}" cy="${y + .6}" r="${sp}"/><g transform="translate(${x} ${y})"><rect class="pr" x="${-r}" y="-.7" width="${2 * r}" height="1.4" rx=".7"/></g>`;
// More top-view planforms, nose up, each scaled so its larger dimension (span or length) fills about 112 units.
const HEL = o => { // helicopter: rotor disc, fuselage, tail boom, tail rotor or fenestron
  const { R, yN, hy, yT, bw, yC, tw = 1.8, n, tr = 0, fen, st = 10, sp = 0, eg } = o;
  const fus = mir(eg ? [[0, yN], [bw * .6, yN + 2], [bw * .92, yN + 8], [bw, yN + 18], [bw * .9, yC - 4], [bw * .5, yC], [tw, yC + 4], [tw, yT - 2], [0, yT]]
    : [[0, yN], [bw * .55, yN + 1.2], [bw * .85, yN + 4.5], [bw, yN + 11], [bw, yC], [bw * .72, yC + 6], [tw + .6, yC + 13], [tw, yT - 6], [tw * .8, yT - 1], [0, yT]]);
  const bl = Array.from({ length: n }, (_, i) => `<rect x="-1.15" y="${-R}" width="2.3" height="${R}" rx="1.1" transform="rotate(${(360 / n) * i + 18} 0 0)"/>`).join('');
  return `<circle class="disc" cx="0" cy="${hy}" r="${R}"/>` + (sp ? `<rect x="${-sp}" y="${hy - 3}" width="${2 * sp}" height="14" rx="5"/>` : '')
    + `<rect x="${-st}" y="${yT - 11}" width="${2 * st}" height="3.4" rx="1.4"/><path d="${smooth(fus)}"/>`
    + (fen ? `<ellipse class="dk" cx="0" cy="${yT - 4}" rx="2.2" ry="5"/>` : `<rect class="dk" x="${tw + .4}" y="${yT - 6 - tr}" width="1.3" height="${2 * tr}" rx=".6"/>`)
    + `<path class="gl" d="M${-bw * .7} ${yN + 6} Q0 ${yN + .5} ${bw * .7} ${yN + 6} L${bw * .8} ${yN + 10} Q0 ${yN + 6} ${-bw * .8} ${yN + 10} Z"/>`
    + `<g class="rot" transform="translate(0 ${hy})">${bl}<circle class="dk" r="3"/></g>`;
};
const SILS = {
  // CASA CN-235: span 25.8 m, length 21.4 m, high wing, twin CT7 turboprops, upswept tail.
  cn235: () => { const fus = mir([[0, -46.5], [3, -46], [5, -44], [6, -40.5], [6.3, -36], [6.3, 8], [6, 16], [4.8, 26], [3, 36], [1.6, 42], [0, 45]]);
    const wing = mir([[0, -15], [20, -14.3], [56, -11.5], [56, -7], [54, -6.2], [20, -2.5], [0, -2.5]]), stab = mir([[0, 34], [8, 35], [24, 38.5], [24, 42], [22, 43], [0, 44]]);
    return `<path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.7" y="24" width="1.4" height="21" rx=".7"/><path class="gl" d="M-4.4 -41 Q0 -43.4 4.4 -41 L4.9 -38.6 Q0 -40.6 -4.9 -38.6 Z"/><path d="${poly(wing)}"/>`
      + [17, -17].map(x => `<rect x="${x - 2.7}" y="-24" width="5.4" height="26" rx="2.7"/>` + PR(x, -25, 7.3, 1.5)).join(''); },
  // Airbus A400M: span 42.4 m, length 45.1 m, swept high wing, four 8-blade props, T-tail.
  a400m: () => { const fus = mir([[0, -56], [3.4, -55], [5.6, -52], [6.8, -47], [7, -40], [7, 18], [6.6, 30], [5, 40], [3, 48], [1.8, 52], [0, 55]]);
    const wing = mir([[0, -14], [30, -7], [52.6, -2.5], [52.6, 1.5], [50, 2.5], [30, 4.5], [0, 6]]), stab = mir([[0, 45], [10, 45.5], [24.4, 51], [24.4, 54], [10, 54.5], [0, 55]]);
    return `<path d="${smooth(fus)}"/><rect class="dk" x="-.7" y="30" width="1.4" height="25" rx=".7"/><path class="gl" d="M-5 -49.5 Q0 -52.4 5 -49.5 L5.6 -47 Q0 -49.4 -5.6 -47 Z"/><path d="${poly(wing)}"/>`
      + [[19.6, -21], [36, -17.5]].flatMap(([x, y]) => [[x, y], [-x, y]]).map(([x, y]) => `<rect x="${x - 2.3}" y="${y + 1}" width="4.6" height="18" rx="2.3"/>` + PR(x, y, 6.6, 1.4)).join('') + `<path d="${poly(stab)}"/>`; },
  // Boeing 737 / BBJ, Airbus A319: span 35.8 m, length 33.6 m, swept low wing, engines under the wing.
  b737: () => { const fus = mir([[0, -52.5], [3, -51], [4.8, -48], [5.8, -43], [5.9, -36], [5.9, 24], [5.2, 34], [3.6, 44], [2, 50], [0, 52.5]]);
    const wing = mir([[0, -12], [6, -12], [54, 12], [56, 12.6], [56, 15.6], [50, 15.6], [18, 6], [6, 7], [0, 7]]), stab = mir([[0, 36], [5, 36], [22, 46.5], [22, 49.5], [5, 49.5], [0, 51]]);
    return `<path d="${poly(wing)}"/><path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.6" y="34" width="1.2" height="18" rx=".6"/><path class="gl" d="M-4 -47 Q0 -49.4 4 -47 L4.6 -45 Q0 -47 -4.6 -45 Z"/>`
      + [15.5, -15.5].map(x => `<rect x="${x - 3}" y="-17" width="6" height="13" rx="3"/>`).join(''); },
  // Business jet (Global Express, Falcon 900): span 28.7 m, length 30.3 m, rear engines, T-tail.
  bizjet: () => { const fus = mir([[0, -56], [2.5, -54], [4, -50], [5, -44], [5.2, -36], [5.2, 20], [4.6, 32], [3.4, 44], [2, 52], [0, 55]]);
    const wing = mir([[0, -8], [6, -8], [53, 22], [53, 25], [46, 26], [6, 14], [0, 14]]), stab = mir([[0, 44], [6, 44], [22, 52], [22, 55], [6, 55], [0, 55.5]]);
    return `<path d="${poly(wing)}"/><path d="${smooth(fus)}"/><rect x="5" y="30" width="4" height="3" /><rect x="-9" y="30" width="4" height="3"/><rect x="8" y="25" width="6.4" height="16" rx="3.2"/><rect x="-14.4" y="25" width="6.4" height="16" rx="3.2"/>
      <rect class="dk" x="-.6" y="36" width="1.2" height="19" rx=".6"/><path class="gl" d="M-3.6 -50 Q0 -52.4 3.6 -50 L4.2 -48 Q0 -50 -4.2 -48 Z"/><path d="${poly(stab)}"/>`; },
  // Aermacchi MB-339CM: span 11.2 m over the tip tanks, length 11.0 m, straight wing, tandem canopy.
  mb339: () => { const fus = mir([[0, -55], [2, -53], [3.6, -48], [4.6, -40], [5.5, -28], [6.5, -14], [6.5, 4], [6, 18], [4.8, 32], [3.2, 44], [2, 52], [0, 54]]);
    const wing = mir([[0, -6], [52, 0], [52, 8], [0, 14]]), stab = mir([[0, 40], [20.6, 44], [20.6, 49], [0, 51]]), can = mir([[0, -42], [2.4, -39], [3.2, -31], [3.2, -20], [2.4, -15], [0, -13]]);
    return `<path d="${poly(wing)}"/><ellipse cx="52.5" cy="3" rx="3.2" ry="14"/><ellipse cx="-52.5" cy="3" rx="3.2" ry="14"/><path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.6" y="32" width="1.2" height="21" rx=".6"/><path class="gl" d="${smooth(can)}"/>`; },
  // BAE Hawk 108/208: span 9.4 m, length 11.4 m, swept low wing, side intakes, tandem canopy.
  hawk: () => { const fus = mir([[0, -56], [2, -54], [3.4, -49], [4.4, -42], [5.2, -32], [7.8, -24], [8.6, -14], [8.6, 6], [8, 18], [6.5, 30], [4.5, 42], [3, 50], [0, 54]]);
    const wing = mir([[0, -8], [8, -8], [46, 13], [46, 18], [40, 19], [8, 20], [0, 20]]), stab = mir([[0, 36], [5, 36], [21.5, 44], [21.5, 48], [5, 50], [0, 50]]), can = mir([[0, -44], [2, -41], [2.9, -34], [2.9, -24], [2, -19], [0, -17]]);
    return `<path d="${poly(wing)}"/><path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.6" y="30" width="1.2" height="24" rx=".6"/><path class="gl" d="${smooth(can)}"/>`; },
  // KAI FA-50M: span 9.45 m with wingtip rails, length 13.1 m, LEX, single fin.
  fa50: () => { const fus = mir([[0, -56], [1.6, -52], [3, -45], [4, -36], [4.6, -28], [6, -20], [7.4, -10], [7.6, 10], [7.2, 30], [6.2, 44], [4.6, 52], [0, 54]]);
    const lex = mir([[0, -26], [4.5, -24], [9, -6], [0, -6]]), wing = mir([[0, -8], [9, -8], [36, 14], [36, 19], [30, 20], [9, 22], [0, 22]]), stab = mir([[0, 38], [6, 38], [19, 46], [19, 50.5], [6, 52], [0, 52]]);
    return `<path d="${poly(wing)}"/><rect x="36" y="6" width="3.2" height="17" rx="1.6"/><rect x="-39.2" y="6" width="3.2" height="17" rx="1.6"/><path d="${poly(stab)}"/><path d="${poly(lex)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.7" y="24" width="1.4" height="30" rx=".7"/><ellipse class="gl" cx="0" cy="-31" rx="2.8" ry="9"/>`; },
  // Boeing F/A-18D Hornet: span 12.3 m, length 17.1 m, long LEX, twin canted fins, two-seat canopy.
  f18: () => { const fus = mir([[0, -56], [1.6, -52], [3, -45], [4, -36], [4.8, -26], [6.5, -14], [8, -2], [8.5, 20], [8, 40], [6.5, 50], [4, 53], [0, 54]]);
    const lex = mir([[0, -34], [3.5, -32], [9, -10], [10, -2], [0, -2]]), wing = mir([[0, -4], [9, -4], [40, 12], [40, 17], [28, 20], [9, 24], [0, 24]]), stab = mir([[0, 36], [8, 36], [21.6, 45], [21.6, 50], [8, 52], [0, 52]]);
    return `<path d="${poly(wing)}"/><rect x="39.6" y="0" width="2.4" height="20" rx="1.2"/><rect x="-42" y="0" width="2.4" height="20" rx="1.2"/><path d="${poly(stab)}"/><path d="${poly(lex)}"/><path d="${smooth(fus)}"/>
      <rect class="dk" x="5.6" y="20" width="1.8" height="22" rx=".9" transform="rotate(-6 6.5 31)"/><rect class="dk" x="-7.4" y="20" width="1.8" height="22" rx=".9" transform="rotate(6 -6.5 31)"/><ellipse class="gl" cx="0" cy="-36" rx="2.8" ry="9.5"/>`; },
  // Sukhoi Su-30MKM: span 14.7 m, length 21.9 m, canards, wide-set engines, twin fins, central tail sting.
  su30: () => { const fus = mir([[0, -56], [1.5, -52], [2.8, -46], [3.8, -38], [4.4, -30], [5, -22], [8, -14], [11, -4], [12, 10], [12, 30], [11, 44], [9, 50], [4, 51], [2.4, 54], [0, 56]]);
    const wing = mir([[0, -24], [5, -22], [13, -8], [37.5, 18], [37.5, 24], [30, 24], [12, 26], [0, 26]]), stab = mir([[0, 34], [25, 45], [25, 50], [0, 48]]), can = mir([[0, -29], [16, -22], [16, -19.5], [0, -21]]);
    return `<path d="${poly(wing)}"/><rect x="37" y="10" width="2.6" height="16" rx="1.3"/><rect x="-39.6" y="10" width="2.6" height="16" rx="1.3"/><path d="${poly(can)}"/><path d="${poly(stab)}"/><path d="${smooth(fus)}"/>
      <rect class="dk" x="7.2" y="26" width="1.6" height="24" rx=".8"/><rect class="dk" x="-8.8" y="26" width="1.6" height="24" rx=".8"/><ellipse class="gl" cx="0" cy="-35" rx="2.6" ry="8.5"/>`; },
  // Mikoyan MiG-29N (retired): span 11.4 m, length 17.3 m, large LERX, twin fins.
  mig29: () => { const fus = mir([[0, -56], [1.6, -50], [3, -42], [3.8, -34], [5, -26], [9, -18], [11, -8], [11.5, 10], [11.5, 30], [10.5, 44], [8, 50], [4, 52], [0, 53]]);
    const wing = mir([[0, -30], [5, -28], [12, -6], [36.7, 16], [36.7, 22], [12, 26], [0, 26]]), stab = mir([[0, 34], [24, 44], [24, 49], [0, 48]]);
    return `<path d="${poly(wing)}"/><path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="6.6" y="24" width="1.6" height="24" rx=".8"/><rect class="dk" x="-8.2" y="24" width="1.6" height="24" rx=".8"/><ellipse class="gl" cx="0" cy="-37" rx="2.6" ry="7"/>`; },
  // Northrop F-5E Tiger II (retired): span 8.1 m, length 14.5 m, long pointed nose, wingtip missiles.
  f5: () => { const fus = mir([[0, -56], [1.2, -50], [2.4, -42], [3.4, -32], [4.2, -22], [6.5, -14], [7, -4], [7, 22], [6.5, 38], [5.5, 48], [4, 54], [0, 55]]);
    const lex = mir([[0, -20], [4, -18], [8, -2], [0, -2]]), wing = mir([[0, -2], [7, -2], [30, 10], [30, 14], [7, 20], [0, 20]]), stab = mir([[0, 40], [17, 47], [17, 51], [0, 50]]);
    return `<path d="${poly(wing)}"/><rect x="29.6" y="-3" width="2.6" height="22" rx="1.3"/><rect x="-32.2" y="-3" width="2.6" height="22" rx="1.3"/><path d="${poly(stab)}"/><path d="${poly(lex)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.7" y="30" width="1.4" height="24" rx=".7"/><ellipse class="gl" cx="0" cy="-29" rx="2.4" ry="7"/>`; },
  // Helicopters: rotor diameter and overall length set the scale.
  h225: () => HEL({ R: 46.5, yN: -44, hy: -9, yT: 52, bw: 6, yC: 12, n: 5, tr: 9, st: 10, sp: 9.8 }),       // H225M / EC725 Caracal: rotor 16.2 m, length 19.5 m
  aw139: () => HEL({ R: 46.4, yN: -48, hy: -8, yT: 44.5, bw: 7.5, yC: 10, n: 5, tr: 9, st: 10, sp: 10 }),   // AW139: rotor 13.8 m, length 16.7 m
  s70: () => HEL({ R: 46.4, yN: -46, hy: -8, yT: 40.5, bw: 6.7, yC: 10, n: 4, tr: 9.5, st: 12.5 }),       // S-70A / UH-60 Black Hawk: rotor 16.4 m, length 19.8 m
  s61: () => HEL({ R: 47.7, yN: -44, hy: -6, yT: 40, bw: 6, yC: 18, n: 5, tr: 8, st: 8, sp: 11 }),           // S-61A-4 Nuri (retired): rotor 18.9 m, length 22.2 m
  lynx: () => HEL({ R: 47, yN: -46, hy: -9, yT: 42.6, bw: 7.4, yC: 8, n: 4, tr: 8, st: 8 }),             // Super Lynx 300 / AW159 Wildcat: rotor 12.8 m, length 15.2 m
  a109: () => HEL({ R: 47.3, yN: -50, hy: -9, yT: 48.5, bw: 6.9, yC: 8, n: 4, tr: 8.7, st: 12 }),         // AW109 / A109: rotor 11 m, length 13 m
  as555: () => HEL({ R: 46.2, yN: -48, hy: -10, yT: 46.5, bw: 7.8, yC: 6, n: 3, tr: 8, st: 12 }),         // AS555 Fennec: rotor 10.7 m, length 12.9 m
  ec120: () => HEL({ R: 48.6, yN: -46, hy: -12, yT: 47, bw: 7.3, yC: 4, n: 3, fen: 1, st: 10, tw: 2.2 }), // EC120 Colibri: rotor 10 m, length 11.5 m, fenestron
  md530: () => HEL({ R: 49.6, yN: -40, hy: -12, yT: 47, bw: 8.3, yC: 4, n: 5, tr: 8.3, st: 9, tw: 1.4, eg: 1 }), // MD 530G: rotor 8.3 m, length 9.4 m
};
const SIL_GROUPS = [
  ['Transport', [['c130', 'C-130H Hercules'], ['c130x', 'C-130H-30 Hercules (stretched)'], ['a400m', 'Airbus A400M Atlas'], ['cn235', 'CASA CN-235'], ['kingair', 'Beechcraft King Air 350i'], ['b737', 'Boeing 737 / BBJ, Airbus A319'], ['bizjet', 'Business jet (Global Express, Falcon 900)']]],
  ['Fighter & trainer', [['su30', 'Sukhoi Su-30MKM'], ['f18', 'Boeing F/A-18D Hornet'], ['fa50', 'KAI FA-50M'], ['hawk', 'BAE Hawk 108/208'], ['mb339', 'Aermacchi MB-339CM'], ['pc7', 'Pilatus PC-7 Mk II'], ['mig29', 'MiG-29N Fulcrum'], ['f5', 'Northrop F-5E Tiger II']]],
  ['Helicopter', [['h225', 'H225M / EC725 Caracal'], ['aw139', 'AgustaWestland AW139'], ['s70', 'Sikorsky S-70A Black Hawk'], ['s61', 'Sikorsky S-61 Nuri'], ['lynx', 'Super Lynx 300 / AW159 Wildcat'], ['a109', 'AW109 / A109'], ['as555', 'AS555 Fennec'], ['ec120', 'EC120 Colibri'], ['md530', 'MD 530G']]],
  ['Generic', [['jet', 'Jet transport (generic)'], ['fighter', 'Fighter (generic)'], ['heli', 'Helicopter (generic)']]],
];
const SIL_KINDS = SIL_GROUPS.flatMap(g => g[1]);
// A silhouette for a typed aircraft type, e.g. "SU-30MKM" -> su30. null when nothing matches.
const SIL_GUESS = [[/C-?130.*-?30|C130H?30|C-?130.*STRETCH/, 'c130x'], [/C-?130|HERC/, 'c130'], [/A400|ATLAS/, 'a400m'], [/CN-?235/, 'cn235'], [/KING ?AIR|B200|B350|BE20|BE35/, 'kingair'],
  [/737|BBJ|A3[12]\d|AIRBUS/, 'b737'], [/GLOBAL|FALCON|GULF|LEARJET|CHALLENGER|BIZ/, 'bizjet'], [/SU-?30|SUKHOI|FLANKER/, 'su30'], [/F\/?A-?18|HORNET/, 'f18'], [/FA-?50|T-?50|GOLDEN EAGLE/, 'fa50'],
  [/HAWK/, 'hawk'], [/MB-?339|AERMACCHI/, 'mb339'], [/PC-?7|PILATUS/, 'pc7'], [/MIG-?29|FULCRUM/, 'mig29'], [/F-?5|TIGER/, 'f5'], [/H225|EC-?725|CARACAL/, 'h225'], [/AW-?139/, 'aw139'],
  [/S-?70|UH-?60|BLACK ?HAWK/, 's70'], [/S-?61|NURI|SEA ?KING/, 's61'], [/LYNX|WILDCAT|AW-?159/, 'lynx'], [/A-?109|AW-?109/, 'a109'], [/AS-?555|AS-?355|FENNEC|ECUREUIL|AS-?350/, 'as555'],
  [/EC-?120|COLIBRI|EC-?130|H130/, 'ec120'], [/MD-?5[03]0|MD-?500/, 'md530'], [/HELI|ALOUETTE|BELL|MI-?17/, 'heli'], [/F-?16|F-?15|F-?35|RAFALE|GRIPEN|TYPHOON|FIGHTER/, 'fighter']];
const guessSil = t => (SIL_GUESS.find(([re]) => re.test(String(t || '').toUpperCase())) || [])[1] || null;
function silSvg(kind, label = '') {
  let g = '';
  if (kind === 'c130' || kind === 'c130x') {
    // C-130H: span 40.4 m, length 29.8 m; -30 adds 2.5 m ahead of the wing and 2.0 m behind it. High wing: drawn over the fuselage.
    const F = kind === 'c130x' ? 7 : 0, A = kind === 'c130x' ? 5.6 : 0, yW = -9 + (F - A) / 2, yN = yW - 32 - F, yT = yW + 50.6 + A;
    const fus = mir([[0, yN], [2.8, yN + .7], [4.7, yN + 2.6], [5.8, yN + 5.5], [6.1, yN + 9], [6.1, yW], [6.1, yW + 12 + A / 2], [6.1, yW + 21 + A], [5.5, yW + 29 + A], [4, yW + 37 + A], [2.3, yW + 45 + A], [1.2, yT - .5], [0, yT]]);
    const wing = mir([[0, yW], [55, yW + .8], [56.6, yW + 2.4], [56.6, yW + 6.4], [55, yW + 8.3], [30, yW + 13.6], [0, yW + 13.6]]);
    const y0 = yW + 35.5 + A, stab = mir([[0, y0], [20.6, y0 + 3.6], [22, y0 + 5.2], [21.6, y0 + 7.8], [19.5, y0 + 8.6], [0, y0 + 12]]);
    g = `<path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.7" y="${yW + 19 + A}" width="1.4" height="${yT - yW - 20 - A}" rx=".7"/>
      <path class="gl" d="M-4.6 ${yN + 5.3} Q0 ${yN + 3.2} 4.6 ${yN + 5.3} L5 ${yN + 7.2} Q0 ${yN + 5.4} -5 ${yN + 7.2} Z"/>
      <path d="${poly(wing)}"/>` + [13.6, 27.4].map(x => [x, -x]).flat().map(x => `<rect x="${x - 1.9}" y="${yW - 9.5}" width="3.8" height="${20 + (Math.abs(x) < 20 ? 2 : 0)}" rx="1.9"/>` + PR(x, yW - 10.6, 5.7)).join('');
  } else if (kind === 'pc7') {
    // PC-7 Mk II: span 10.2 m, length 10.2 m, long tandem canopy, low wing with swept leading edge.
    const fus = mir([[0, -55.5], [2.4, -54.6], [4, -51.5], [5.4, -47], [6.2, -40], [6.3, -28], [6.1, -14], [5.8, -2], [5.2, 10], [4, 24], [2.6, 37], [1.6, 49], [0, 53]]);
    const wing = mir([[0, -19.5], [53.5, -9.5], [55.8, -8], [56, -2], [54.5, .3], [0, 4.5]]);
    const stab = mir([[0, 38.5], [19.6, 43.2], [21, 44.6], [21, 48], [19.6, 49.4], [0, 51]]);
    const can = mir([[0, -30], [1.9, -27], [2.8, -19], [2.8, -6], [2.3, 0], [0, 2.5]]);
    g = `<path d="${poly(wing)}"/><path d="${poly(stab)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.6" y="26" width="1.2" height="26" rx=".6"/><path class="gl" d="${smooth(can)}"/><path class="dk" d="M-3.3 -12 L3.3 -12" stroke-width="1"/>` + PR(0, -56.6, 13, 1.8);
  } else if (kind === 'kingair') {
    // King Air 350i: span 17.65 m, length 14.2 m, twin PT6A nacelles 2.6 m out, T-tail.
    const fus = mir([[0, -45], [2.2, -44], [3.6, -41], [4.6, -36.5], [5.2, -31], [5.3, -24], [5.3, -6], [5.3, 9], [4.8, 18], [3.6, 27], [2.4, 35], [1.3, 41.5], [0, 44]]);
    const wing = mir([[0, -10.5], [53.5, -6.6], [55.4, -5.8], [56.2, -3.6], [56.2, -1], [55, .3], [0, 4.8]]);
    const stab = mir([[0, 33], [16.6, 37.4], [18, 38.6], [18, 41.6], [16.6, 42.6], [0, 44]]);
    g = `<path d="${poly(wing)}"/><path d="${smooth(fus)}"/><rect class="dk" x="-.6" y="14" width="1.2" height="29" rx=".6"/>
      <path class="gl" d="M-4.2 -35 Q0 -37.4 4.2 -35 L4.8 -32.4 Q0 -34.4 -4.8 -32.4 Z"/>` + [16.5, -16.5].map(x => `<rect x="${x - 2.6}" y="-23.5" width="5.2" height="36" rx="2.6"/>` + PR(x, -24.6, 8.5, 1.5)).join('') + `<path d="${poly(stab)}"/>`;
  } else if (kind === 'jet') {
    g = `<path d="${poly(mir([[0, 6], [54, 24], [54, 28.5], [6, 19]]))}"/><path d="${poly(mir([[0, 40], [20, 49], [20, 52], [3, 48]]))}"/><path d="${smooth(mir([[0, -52], [3.4, -49.5], [5.4, -44], [5.8, -32], [5.8, 20], [4.6, 34], [2.4, 46], [0, 52]]))}"/><rect x="${-22.5}" y="8" width="5" height="14" rx="2.5"/><rect x="17.5" y="8" width="5" height="14" rx="2.5"/><path class="gl" d="M-3.8 -44 Q0 -46.4 3.8 -44 L4.2 -41.6 Q0 -43.6 -4.2 -41.6 Z"/>`;
  } else if (SILS[kind]) {
    g = SILS[kind]();
  } else if (kind === 'fighter') {
    g = `<path d="M0 -55 C4 -45 5 -30 6 -14 L40 22 L40 30 L8 26 L8 34 L20 46 L20 50 L3 48 L0 52 L-3 48 L-20 50 L-20 46 L-8 34 L-8 26 L-40 30 L-40 22 L-6 -14 C-5 -30 -4 -45 0 -55 Z"/><ellipse class="gl" cx="0" cy="-30" rx="3" ry="8"/>`;
  } else {
    g = `<circle class="disc" cx="0" cy="-8" r="44"/><path d="${smooth(mir([[0, -28], [7, -26], [11, -16], [11, -4], [7, 8], [3, 14], [2, 48], [0, 48]]))}"/><rect x="-10" y="42" width="20" height="4" rx="2"/><ellipse class="gl" cx="0" cy="-17" rx="6" ry="7"/>
      <g class="rot"><rect x="-46" y="-9.2" width="92" height="2.4" rx="1.2"/><rect x="-1.2" y="-54" width="2.4" height="92" rx="1.2"/></g>`;
  }
  return `<svg class="sil" viewBox="-60 -60 120 120" role="img" aria-label="${esc(label)}">${g}</svg>`;
}
// The user's own photo of the aircraft when there is one, else its silhouette.
const acPic = (a, label = '') => a?.photo ? `<img class="acimg" src="${a.photo}" alt="${esc(label)}">` : silSvg(a?.sil || 'c130', label);
// Aircraft flown, most recent first: hours, sorties and the years flown.
function typeHistory(list) {
  const by = {}; list.forEach(f => { const t = f.ac_type || ''; if (!t) return; const o = by[t] || (by[t] = { type: t, h: 0, n: 0, first: f.date, last: f.date }); o.h += tot(f); o.n++; if (f.date < o.first) o.first = f.date; if (f.date > o.last) o.last = f.date; });
  return Object.values(by).map(o => ({ ...o, sil: fleetOf(o.type)?.sil || guessSil(o.type) || 'c130', photo: fleetOf(o.type)?.photo || null })).sort((a, b) => b.last.localeCompare(a.last));
}
const yrs = r => r.first.slice(0, 4) === r.last.slice(0, 4) ? r.first.slice(0, 4) : r.first.slice(0, 4) + '–' + r.last.slice(0, 4);
function historyList(rows) {
  if (!rows.length) return '<div class="empty">No flights yet.</div>';
  return '<ul class="list achist">' + rows.map(r => `<li><span class="mini">${acPic(r, r.type)}</span><span class="grow"><b>${esc(r.type)}</b><br><small>${yrs(r)} · ${r.n} sortie${r.n === 1 ? '' : 's'}</small></span><b class="num">${h1(r.h)}<small> hrs</small></b></li>`).join('') + '</ul>';
}

/* ================= date picker =================
   Our own calendar: changing month or year only moves the view; the date is set when you tap a day. */
const dLabel = v => { const d = (v || '').split('-'); return d.length === 3 ? d[2] + ' ' + MON[+d[1] - 1] + ' ' + d[0] : 'Choose date'; };
const dateField = (id, v) => `<input type="hidden" id="${id}" value="${esc(v)}"><button type="button" class="datebtn" id="${id}Btn" data-date-for="${id}"><span>${dLabel(v)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2v3M17 2v3M3.5 9h17M5 4.5h14A1.5 1.5 0 0 1 20.5 6v13a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
function setDateField(id, v) { const i = $('#' + id); if (!i) return; i.value = v; const b = $('#' + id + 'Btn span'); if (b) b.textContent = dLabel(v); i.dispatchEvent(new Event('change')); i.dispatchEvent(new Event('input', { bubbles: true })); }
function openCal(id) {
  const cur = $('#' + id).value || today(); let [y, mo] = cur.split('-').map(Number);
  const d = document.createElement('dialog'); d.className = 'cal'; document.body.appendChild(d);
  const thisY = new Date().getFullYear(), years = []; for (let k = thisY + 1; k >= 1970; k--) years.push(k);
  const draw = () => {
    const first = new Date(y, mo - 1, 1).getDay(), days = new Date(y, mo, 0).getDate(), cells = [];
    for (let i = 0; i < first; i++) cells.push('<span></span>');
    for (let k = 1; k <= days; k++) { const v = `${y}-${pad(mo)}-${pad(k)}`; cells.push(`<button type="button" data-d="${v}" class="${v === cur ? 'sel' : ''} ${v === today() ? 'now' : ''}">${k}</button>`); }
    d.innerHTML = `<div class="calhead"><button type="button" class="chip" data-m="-1" aria-label="Previous month">‹</button>
      <select id="calM" aria-label="Month">${MON.map((n, i) => `<option value="${i + 1}" ${i + 1 === mo ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <select id="calY" aria-label="Year">${years.map(k => `<option ${k === y ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <button type="button" class="chip" data-m="1" aria-label="Next month">›</button></div>
      <p class="hint" style="margin:6px 0">Pick the day</p>
      <div class="calgrid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(w => `<b>${w}</b>`).join('')}${cells.join('')}</div>
      <div class="btns" style="margin-top:12px"><button type="button" class="btn ghost" data-t>Today</button><button type="button" class="btn ghost" data-x>Cancel</button></div>`;
    $('#calM', d).onchange = e => { mo = +e.target.value; draw(); };
    $('#calY', d).onchange = e => { y = +e.target.value; draw(); };
  };
  const close = () => { d.close(); d.remove(); };
  d.onclick = e => {
    if (e.target === d) return close();
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.m) { mo += +b.dataset.m; if (mo < 1) { mo = 12; y--; } if (mo > 12) { mo = 1; y++; } draw(); }
    else if (b.dataset.d) { setDateField(id, b.dataset.d); close(); }
    else if ('t' in b.dataset) { setDateField(id, today()); close(); }
    else if ('x' in b.dataset) close();
  };
  d.addEventListener('cancel', () => setTimeout(() => d.remove(), 0));
  draw(); d.showModal();
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-date-for]'); if (b) openCal(b.dataset.dateFor); });

/* ================= data layers ================= */
const FIELDS = ['date','ac_type','tail','captain','copilot','callsign','route','role','duty','sortie','spare','d1','d2','dd','n1','n2','nd','cap','sim','act','approaches','ldg_day','ldg_night','remarks'];
const norm = r => { const o = { ...r }; ['d1','d2','dd','n1','n2','nd','cap','sim','act'].forEach(k => o[k] = +o[k] || 0); o.approaches = Array.isArray(o.approaches) ? o.approaches : []; return o; };
const pick = f => { const o = {}; FIELDS.forEach(k => o[k] = f[k]); return o; };

const Remote = {
  async list() {
    let all = [], from = 0;
    for (;;) {
      const { data, error } = await sb.from('flights').select('*').order('date').order('created_at').range(from, from + 999);
      if (error) throw error;
      all = all.concat(data);
      if (data.length < 1000) break;
      from += 1000;
    }
    return all.map(norm);
  },
  async save(f) {
    if (!canWrite()) throw new Error(READONLY_MSG);
    const row = { ...pick(f), updated_at: new Date().toISOString() };
    const q = f.id ? sb.from('flights').update(row).eq('id', f.id) : sb.from('flights').insert(row);
    const { data, error } = await q.select().single();
    if (error) throw error;
    return norm(data);
  },
  async insertMany(rows) {
    if (!canWrite()) throw new Error(READONLY_MSG);
    const out = [];
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await sb.from('flights').insert(rows.slice(i, i + 200).map(pick)).select();
      if (error) throw error;
      out.push(...data.map(norm));
    }
    return out;
  },
  async del(id) { const { error } = await sb.from('flights').delete().eq('id', id); if (error) throw error; },
  async getSettings() { const { data, error } = await sb.from('settings').select('*').maybeSingle(); if (error) throw error; return data; },
  async saveSettings(s) {
    const row = { user_id: user.id, full_name: s.full_name, rank: s.rank, unit: s.unit, base: s.base || null, short_name: s.short_name || null, bf: s.bf, bf_note: s.bf_note, fleet: s.fleet || null, checks: s.checks || null, sims: s.sims || null, photo: s.photo || null, crew_role: s.crew_role || 'pilot', quals: s.quals || null, updated_at: new Date().toISOString() };
    const { error } = await sb.from('settings').upsert(row); if (error) throw error;
  }
};
const LK = 'lb.demo';
const Local = {
  _get() { try { return JSON.parse(localStorage.getItem(LK)) || null; } catch (e) { return null; } },
  _put(d) { try { localStorage.setItem(LK, JSON.stringify(d)); } catch (e) {} },
  _db() { let d = this._get(); if (!d) { d = { flights: demoSeed(), settings: { ...DEF_SETTINGS, bf: { d2: 500, n2: 40, dd: 200, sim: 45, act: 25 }, bf_note: 'Data contoh' } }; this._put(d); } return d; },
  async list() { return this._db().flights.map(norm); },
  async save(f) { const d = this._db(); const o = { ...pick(f), id: f.id || 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), created_at: f.created_at || new Date().toISOString() }; const i = d.flights.findIndex(x => x.id === o.id); if (i >= 0) d.flights[i] = o; else d.flights.push(o); this._put(d); return norm(o); },
  async insertMany(rows) { const out = []; for (const r of rows) out.push(await this.save({ ...r, id: null })); return out; },
  async del(id) { const d = this._db(); d.flights = d.flights.filter(x => x.id !== id); this._put(d); },
  async getSettings() { return this._db().settings; },
  async saveSettings(s) { const d = this._db(); d.settings = s; this._put(d); }
};
function demoSeed() {
  const out = [], caps = ['MEJ AHMAD','MEJ FARID','LT KOL HASSAN','MEJ KAMAL'], routes = [['RMF 101','SZB-BKI-LBU-SZB'],['RMF 120','SZB-KCH-SZB'],['MEGA 05','SZB-GK-SZB'],['RMF 210','SZB-TWU-SDK-SZB'],['RMF 300','SZB-BWH-SZB']];
  const now = new Date();
  for (let i = 0; i < 26; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 13 - 2), t = r1(2 + ((i * 37) % 80) / 10), n = r1(i % 3 ? ((i * 7) % 20) / 10 : 0), r = routes[i % routes.length];
    out.push({ id: 'D' + i, date: ymd(d), ac_type: i >= 20 ? 'PC-7 MK II' : i >= 14 ? 'KING AIR 350I' : i % 3 ? 'C130H-30' : 'C130H', tail: i >= 20 ? 'M50-0' + (1 + i % 5) : i >= 14 ? 'M101-0' + (1 + i % 3) : 'M30-' + pad(9 + (i % 6)), captain: caps[i % 4], copilot: 'SELF', callsign: r[0], route: r[1], role: '2', d1: 0, d2: r1(t - Math.min(n, t)), dd: 0, n1: 0, n2: Math.min(n, t), nd: 0, cap: 0, sim: i % 2 ? 0.3 : 0, act: i % 4 === 1 ? 0.5 : 0, approaches: i % 2 ? [{ t: i % 3 ? 'ILS' : 'VOR', n: 1 }] : [], ldg_day: 1, ldg_night: n ? 1 : 0, remarks: '', created_at: d.toISOString() });
  }
  return out;
}
let store = DEMO ? Local : Remote;
const cacheKey = () => 'lb.cache.' + (user?.id || 'demo');
const writeCache = () => { if (DEMO) return; try { localStorage.setItem(cacheKey(), JSON.stringify({ flights, settings })); } catch (e) {} };
function readCache() { try { const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); if (c) { flights = (c.flights || []).map(norm); settings = { ...DEF_SETTINGS, ...(c.settings || {}) }; } } catch (e) {} }

async function loadAcct() {
  if (DEMO || !sb) return;
  const { data, error } = await sb.from('accounts').select('*').maybeSingle();
  if (!error) acct = data || { trial_ends: new Date(Date.now() + 14 * 864e5).toISOString(), scan_credits: 0 };
}
async function loadAll() {
  const [fl, st] = await Promise.all([store.list(), store.getSettings()]);
  flights = fl; settings = { ...DEF_SETTINGS, ...(st || {}) }; writeCache();
  await loadAcct();
}

/* ================= icons ================= */
const IC = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h12a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path d="M8 9h7M8 13h7"/></svg>',
  add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>',
  stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  cur: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  sim: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 12l3-3 2 2 4-4"/></svg>',
  sum: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7M9 8h4"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><path d="M7 14h10v7H7z"/></svg>',
  scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9h8M8 12h8M8 15h5"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/></svg>',
  plane: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2c1 0 1.5 1 1.5 2v5l7 4v2l-7-2v4l2 1.5V20l-3.5-1-3.5 1v-1.5l2-1.5v-4l-7 2v-2l7-4V4c0-1 .5-2 1.5-2z"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2.5"/><rect x="9" y="6" width="6" height="5" rx="1"/><path d="M11 18h2"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 4.5-3.4 7.7-8 9-4.6-1.3-8-4.5-8-9V6z"/><path d="M12 8v5M12 16v.5"/></svg>'
};
// profile picture: a photo saved in settings, or the initials of the name
const ownName = () => (settings.full_name || '').split(/\s+(?:BIN|BINTI|BT|B\.|A\/L|A\/P)\s+/i)[0].trim();
// "CAPT JERRY": rank + short name (or the first word of the own name)
const callName = () => { const n = settings.short_name || ownName().split(/\s+/)[0] || ''; return n ? [settings.rank, n].filter(Boolean).join(' ') : (DEMO ? 'Demo pilot' : (user?.email || 'Your name')); };
const unitLine = () => [settings.unit, settings.base].filter(Boolean).join(' · ');
const initials = () => { const own = (settings.full_name || user?.email || 'P').split(/\s+(?:BIN|BINTI|BT|B\.|A\/L|A\/P)\s+/i)[0].trim().split(/\s+/); return ((own[0] || 'P')[0] + (own[1] ? own[1][0] : '')).toUpperCase(); }; // own name, before BIN / BINTI
const avatar = (cls = '') => settings.photo ? `<img class="ava ${cls}" src="${esc(settings.photo)}" alt="">` : `<span class="ava ${cls}">${esc(initials())}</span>`;
function curSummary() {
  const st = allItems().map(c => checkState(c));
  const over = st.filter(x => x.cls === 'over').length, soon = st.filter(x => x.cls === 'soon').length;
  return { over, soon, cls: over ? 'over' : soon ? 'soon' : st.some(x => x.cls === 'ok') ? 'ok' : 'none', txt: over ? `${over} overdue` : soon ? `${soon} due soon` : 'All current' };
}
function openDrawer() {
  closeDrawer();
  const cs = curSummary(), r = curRoute();
  const L = (h, ic, t, extra = '') => `<a href="#${h}" class="${r === h ? 'on' : ''}">${IC[ic]}<span>${t}</span>${extra}</a>`;
  const d = document.createElement('div'); d.className = 'drawer-wrap'; d.id = 'drawer';
  d.innerHTML = `<div class="drawer-bg" data-close></div><aside class="drawer" role="dialog" aria-label="Menu">
    <div class="dhead"><label class="davaw" title="Change photo">${avatar('big')}<input type="file" accept="image/*" id="photoIn" hidden><span class="dcam">${settings.photo ? 'Change' : 'Add photo'}</span></label>
      <div><b>${esc(callName())}</b><small>${esc(settings.full_name ? [settings.rank, settings.full_name].filter(Boolean).join(' ') : '')}</small><small>${esc(CREW[crewRole()])}${catLine() ? ' · ' + esc(catLine()) : ''}${unitLine() ? ' · ' + esc(unitLine()) : ''}</small>${DEMO ? '' : `<small>${esc(user?.email || '')}</small>`}</div></div>
    <nav class="dnav">
      ${L('home', 'home', 'Home')}${L('log', 'log', 'Logbook')}${L('add', 'add', 'Add flight')}${L('stats', 'stats', 'Stats')}
      <hr>
      ${L('checks', 'cur', 'Currency', `<em class="dbadge ${cs.cls}">${cs.txt}</em>`)}${L('sim', 'sim', 'Simulator')}${L('widget', 'phone', 'Phone widget')}${L('summary', 'sum', 'Periodic summary')}
      <hr>
      ${L('print', 'print', 'Print PDF')}${L('scan', 'scan', 'Scan logbook')}
      <hr>
      ${L('settings', 'gear', 'Settings')}<a href="#settings" data-fleet>${IC.plane}<span>My aircraft</span></a>
      ${L('licence', 'key', 'Licence & credits', DEMO ? '' : `<em class="dbadge ${licensed() ? 'ok' : canWrite() ? 'soon' : 'over'}">${licensed() ? 'Full' : canWrite() ? `Trial ${trialLeft()}d` : 'Trial ended'}</em>`)}
      ${isAdmin() ? L('admin', 'shield', 'Admin') : ''}
      ${DEMO ? '<a href="./">' + IC.out + '<span>Sign in / create account</span></a>' : '<button type="button" id="dOut">' + IC.out + '<span>Sign out</span></button>'}
    </nav></aside>`;
  document.body.appendChild(d); document.body.classList.add('noscroll');
  requestAnimationFrame(() => d.classList.add('open'));
  d.onclick = e => {
    if (e.target.closest('[data-close]')) return closeDrawer();
    const a = e.target.closest('a'); if (a) { if ('fleet' in a.dataset) ui.scrollTo = 'fleet'; closeDrawer(); if (a.getAttribute('href') === '#' + curRoute()) { e.preventDefault(); render(); scrollTo(0, 0); } }
  };
  const out = $('#dOut', d); if (out) out.onclick = async () => { closeDrawer(); await sb.auth.signOut(); };
  const pin = $('#photoIn', d); if (pin) pin.onchange = async () => {
    try { await savePhoto(pin.files[0]); openDrawer(); } catch (err) { toast('Could not use that photo: ' + errMsg(err)); }
  };
}
// Crew roles. Each role will get its own logbook layout; pilot is the one built so far.
const CREW = { pilot: 'Pilot', navigator: 'Navigator', fe: 'Flight Engineer', lm: 'Loadmaster', steward: 'Air Stewardess / Steward' };
const crewRole = () => CREW[settings.crew_role] ? settings.crew_role : 'pilot';
const crewReady = () => true;
// Navigator, flight engineer, loadmaster and air steward(ess) use the aircrew logbook (Section 3):
// Pilot, Aircrew duty, Flight details, Day (1), Night (2), Total (3). Hours are kept in d1 (day) and n1 (night), role 'c'.
const crewMode = () => crewRole() !== 'pilot';
const DUTY_OF = { navigator: 'NAV', fe: 'FE', lm: 'LM', steward: 'AS' };
const DUTIES = ['NAV', 'FE', 'LM', 'AS'];
const dayH = f => r1(tot(f) - night(f));
async function loadAcPhoto(file) { // longest side 640 px, as taken (not cropped): shown filling its frame
  const { src, w, h, done } = await readImage(file), k = Math.min(1, 640 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); done();
  return c.toDataURL('image/jpeg', .78);
}
async function readImage(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Choose a photo');
  let src, url;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { url = URL.createObjectURL(file); src = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This photo format cannot be read. Try a JPEG or PNG, or a screenshot of it.')); i.src = url; }); }
  return { src, w: src.width || src.naturalWidth, h: src.height || src.naturalHeight, done: () => url && URL.revokeObjectURL(url) };
}
async function loadPhoto(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Choose a photo');
  let src, url;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { url = URL.createObjectURL(file); src = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This photo format cannot be read. Try a JPEG or PNG, or a screenshot of it.')); i.src = url; }); }
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight, k = Math.min(w, h), n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  c.getContext('2d').drawImage(src, (w - k) / 2, (h - k) / 2, k, k, 0, 0, n, n);
  if (url) URL.revokeObjectURL(url);
  return c.toDataURL('image/jpeg', .85);
}
async function savePhoto(file) {
  const photo = file ? await loadPhoto(file) : null;
  const ns = { ...settings, photo }; await store.saveSettings(ns); settings = ns; writeCache();
  const b = $('#avaBtn'); if (b) b.innerHTML = avatar();
  toast(photo ? 'Photo saved' : 'Photo removed');
}
function closeDrawer() { const d = $('#drawer'); if (d) d.remove(); document.body.classList.remove('noscroll'); }
addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

/* ================= auth ================= */
function viewAuth(mode = 'login', note = '') {
  $('#app').innerHTML = `
  <div class="auth">
    <div class="art">
      <div><p style="opacity:.85;max-width:34em">Log a flight in 30 seconds. Hours are split into your logbook columns, stats add up by themselves, and the PDF prints in your logbook's format.</p></div>
      <img src="icons/logo.jpg" alt="AVTR Logbook">
      <div class="hint" style="color:#fff;opacity:.8">Your data is stored in your own account. Only you can read it.</div>
    </div>
    <div class="form">
      <form class="card" id="authf">
        <h2>${mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Forgot password'}</h2>
        ${note ? `<p class="hint" style="color:var(--blue2);font-weight:600">${esc(note)}</p>` : ''}
        <div class="row"><div><label for="em">Email</label><input id="em" type="email" autocomplete="email" required></div></div>
        ${mode !== 'reset' ? `<div class="row"><div><label for="pw">Password</label><input id="pw" type="password" minlength="6" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required></div></div>` : ''}
        <button class="btn big" type="submit">${mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}</button>
        <p class="hint" style="margin:14px 0 0;display:flex;gap:14px;flex-wrap:wrap">
          ${mode !== 'login' ? '<a href="#" data-m="login">Sign in</a>' : ''}
          ${mode !== 'signup' ? '<a href="#" data-m="signup">Create an account</a>' : ''}
          ${mode !== 'reset' ? '<a href="#" data-m="reset">Forgot password?</a>' : ''}
          <a href="?demo">Try the demo</a>
        </p>
      </form>
    </div>
  </div>`;
  $$('[data-m]').forEach(a => a.onclick = e => { e.preventDefault(); viewAuth(a.dataset.m); });
  $('#authf').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#authf button'); btn.disabled = true;
    const email = $('#em').value.trim(), password = $('#pw')?.value;
    const back = location.origin + location.pathname;
    try {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: back } }); if (error) throw error;
        if (!data.session) viewAuth('login', 'Check your email and tap the confirmation link, then sign in.');
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); if (error) throw error;
        viewAuth('login', 'A password reset link has been sent to your email.');
      }
    } catch (err) {
      const m = errMsg(err);
      toast(/invalid login/i.test(m) ? 'Wrong email or password' : /not confirmed/i.test(m) ? 'Email not confirmed yet. Check your inbox.' : m);
    } finally { btn.disabled = false; }
  };
}
function askNewPassword() {
  const d = document.createElement('dialog');
  d.innerHTML = '<form method="dialog" id="npf"><h2>New password</h2><div class="row"><div><label for="np">New password</label><input id="np" type="password" minlength="6" autocomplete="new-password" required></div></div><button class="btn big">Save</button></form>';
  document.body.appendChild(d); d.showModal();
  $('#npf', d).onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: $('#np', d).value }); if (error) return toast(errMsg(error)); d.close(); d.remove(); toast('Password updated'); };
}

/* ================= shell + router ================= */
const ROUTES = { home: 'Home', log: 'Logbook', add: 'Add flight', stats: 'Stats', print: 'Print PDF', summary: 'Periodic summary', checks: 'Currency', sim: 'Simulator', licence: 'Licence', admin: 'Admin', scan: 'Scan logbook', settings: 'Settings', setup: 'Profile setup', widget: 'Widget' };
const curRoute = () => { const h = location.hash.slice(1); return ROUTES[h] ? h : 'home'; };
function shell() {
  $('#app').innerHTML = `
  <header class="top"><div class="wrap">
    <div class="bar"><div class="barl"><button type="button" class="avabtn" id="avaBtn" aria-label="Open menu">${avatar()}</button><div class="hname"><b>${esc(callName())}</b><small>${DEMO ? 'Demo mode · <a href="./" style="color:#fff">sign in</a>' : esc(settings.unit || CREW[crewRole()])}</small></div></div><a class="brand" href="#home" aria-label="AVTR Logbook home"><img src="icons/icon-192.png" alt=""><span>AVTR<small>LOGBOOK</small></span></a></div>
    <nav class="tabs">${Object.entries(ROUTES).filter(([k]) => k !== 'setup' && (k !== 'admin' || isAdmin())).map(([k, v]) => `<a href="#${k}" data-r="${k}">${v}</a>`).join('')}</nav>
  </div></header>
  <main class="wrap" id="main"></main>
  <nav class="bnav">
    <a href="#home" data-r="home">${IC.home}<span>Home</span></a>
    <a href="#log" data-r="log">${IC.log}<span>Logbook</span></a>
    <a href="#add" data-r="add" class="add"><span class="ic">${IC.add}</span><span style="color:var(--blue2)">Add</span></a>
    <a href="#stats" data-r="stats">${IC.stats}<span>Stats</span></a>
    <button type="button" id="menuBtn" data-r="menu">${IC.menu}<span>Menu</span></button>
  </nav>`;
  $('#avaBtn').onclick = openDrawer; $('#menuBtn').onclick = openDrawer;
}
function render() {
  if (!$('#main')) shell();
  const r0 = curRoute(), r = needSetup() && !['licence', 'setup'].includes(r0) ? 'setup' : r0;
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === r || (!['home', 'log', 'add', 'stats'].includes(r) && a.dataset.r === 'menu')));
  const m = $('#main');
  ({ home: viewHome, log: viewLog, add: viewAdd, stats: viewStats, print: viewPrint, summary: viewSummary, checks: viewChecks, sim: viewSim, licence: viewLicence, admin: viewAdmin, scan: viewScan, settings: viewSettings, setup: viewSetup, widget: viewWidget })[r](m);
}
let prevRoute = curRoute(), logY = 0, onScroll = null, fromLog = false;
addEventListener('scroll', () => { if (onScroll && curRoute() === 'log') onScroll(); }, { passive: true });
addEventListener('hashchange', () => {
  if (/[=&]/.test(location.hash)) return;
  closeDrawer();
  const r = curRoute(), back = r === 'log' && prevRoute === 'add' && fromLog;
  if (r !== 'add') fromLog = false;
  if (prevRoute === 'log') logY = scrollY;
  prevRoute = r; onScroll = null;
  if (r !== 'add') editId = null;
  render();
  scrollTo(0, back ? logY : 0);
  if (back && onScroll) onScroll();
});
const go = r => { if (location.hash === '#' + r) render(); else location.hash = r; };

/* ================= home ================= */
function monthSeries(list, endKey, n) {
  const [y, m] = endKey.split('-').map(Number), keys = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(y, m - 1 - i, 1); keys.push(d.getFullYear() + '-' + pad(d.getMonth() + 1)); }
  const by = {}; list.forEach(f => { const k = f.date.slice(0, 7); by[k] = (by[k] || 0) + tot(f); });
  return keys.map(k => ({ k, v: r1(by[k] || 0) }));
}
function colsChart(series, curKey) {
  const max = Math.max(1, ...series.map(s => s.v));
  return `<div class="cols">${series.map(s => `<div title="${monLabel(s.k)}: ${h1(s.v)} hrs"><b>${s.v ? h1(s.v) : ''}</b><i class="${s.k === curKey ? 'cur' : ''}" style="height:${(s.v / max) * 100}%"></i><em>${MON[+s.k.slice(5) - 1].slice(0, 3)}</em></div>`).join('')}</div>`;
}
function viewHome(m) {
  const now = new Date(), key = now.getFullYear() + '-' + pad(now.getMonth() + 1), all = sorted();
  const bf = bfTotals(), s = sumOf(all), grand = plus(bf, s), cs = curSummary();
  const d90 = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90));
  const mon = sumOf(all.filter(f => f.date.startsWith(key))), l90 = sumOf(all.filter(f => f.date >= d90)), yr = sumOf(all.filter(f => f.date.startsWith(String(now.getFullYear()))));
  const last = all[all.length - 1], days = last ? Math.round((parseD(today()) - parseD(last.date)) / 864e5) : null;
  const curT = last ? sumOf(all.filter(f => f.ac_type === last.ac_type)).t : 0;
  m.innerHTML = `
  ${trialBanner()}
  <section class="hero">
    <span class="hero-l">Total flying hours</span>
    <b class="hero-n num">${h1(grand.t).split('.')[0]}<small>.${h1(grand.t).split('.')[1]}</small></b>
    <a class="curpill" href="#checks"><i class="ckdot ${cs.cls}"></i>CURRENCY · ${esc(cs.txt.toUpperCase())}<span aria-hidden="true">→</span></a>
    <div class="qa">
      <a href="#add">${IC.add}<span>Add flight</span></a><a href="#checks">${IC.cur}<span>Currency</span></a>
      <a href="#sim">${IC.sim}<span>Simulator</span></a><a href="#scan">${IC.scan}<span>Scan</span></a>
    </div>
  </section>
  <div class="stack">
    <div class="kpis">
      <div class="kpi hero"><b class="num">${h1(grand.t)}</b><span>Total hours · all aircraft</span></div>
      <div class="kpi"><b class="num">${h1(curT)}</b><span>${last ? esc(last.ac_type) + ' · current aircraft' : 'Current aircraft'}</span></div>
      <div class="kpi"><b class="num">${h1(mon.t)}</b><span>${MON[now.getMonth()]} · ${mon.n} sorties</span></div>
      <div class="kpi"><b class="num">${h1(l90.t)}</b><span>Last 90 days</span></div>
      <div class="kpi"><b class="num">${h1(yr.t)}</b><span>Year ${now.getFullYear()}</span></div>
      <div class="kpi"><b class="num">${all.length}</b><span>Sorties logged</span></div>
    </div>
    <div class="grid2">
      <div class="card"><h2>Flying hours, last 12 months</h2>${colsChart(monthSeries(all, key, 12), key)}
        <div class="row" style="margin:16px 0 0">
          <div><span class="hint">Night (all time)</span><br><b class="num">${h1(grand.n1 + grand.n2 + grand.nd)}</b></div>
          ${crewMode() ? `<div><span class="hint">Day (all time)</span><br><b class="num">${h1(grand.t - grand.n1 - grand.n2 - grand.nd)}</b></div>` : `<div><span class="hint">Instrument sim + act</span><br><b class="num">${h1(grand.sim + grand.act)}</b></div>`}
          <div><span class="hint">Last flight</span><br><b class="num">${days === null ? '–' : days === 0 ? 'Today' : days + ' days ago'}</b></div>
        </div>
      </div>
      <div class="card"><h2>Recent</h2>${recentList(all.slice(-6).reverse())}
        ${all.length ? '<a class="btn ghost" href="#log" style="margin-top:12px">Open logbook</a>' : ''}</div>
    </div>
    ${curAircraft(all)}
    ${!all.length && !DEMO ? `<div class="card"><h2>Start here</h2><p>1. Go to <a href="#settings">Settings</a> and enter the <b>Totals brought forward</b> from your logbook.<br>2. Tap <a href="#add">Add flight</a> to log your first flight.<br>3. Have old pages? <a href="#scan">Scan them</a> from photos or a PDF, or import a CSV in <a href="#settings">Settings</a>.</p></div>` : ''}
  </div>`;
  bindRecent(m); bindFleet(m);
}
// Home: the aircraft you fly now (type of your latest flight) and the ones you flew before.
function curAircraft(all) {
  const hist = typeHistory(all); if (!hist.length) return '';
  const c = hist[0], since = c.first.split('-');
  return `<div class="card"><div class="curac">
      <button type="button" class="curpic" data-type="${esc(c.type)}" aria-label="Log a flight on the ${esc(c.type)}">${acPic(c, c.type)}</button>
      <div><span class="hint">Current aircraft</span><h2 style="margin:2px 0 4px">${esc(c.type)}</h2>
        <p style="margin:0 0 10px"><b class="num">${h1(c.h)}</b> hrs on type · since ${MON[+since[1] - 1]} ${since[0]}</p>
        <button type="button" class="btn" data-type="${esc(c.type)}">Log a flight on it</button></div></div>
    ${hist.length > 1 ? `<h3 style="margin:18px 0 4px">Aircraft flown</h3>${historyList(hist)}` : ''}</div>`;
}
function bindFleet(m) {
  m.querySelectorAll('.curac [data-type]').forEach(b => b.onclick = () => { ui.pickType = b.dataset.type; editId = null; go('add'); });
}
function recentList(list) {
  if (!list.length) return '<div class="empty">No flights yet.</div>';
  return '<ul class="list">' + list.map(f => { const d = f.date.split('-'); return `<li class="click" data-id="${esc(f.id)}"><span><b>${esc(d[2] + ' ' + MON[+d[1] - 1] + ' ' + d[0])}</b> · ${esc(f.tail)}<br><small>${esc(f.callsign)} ${esc(f.route)}</small></span><b class="num">${h1(tot(f))}</b></li>`; }).join('') + '</ul>';
}
function bindRecent(m) { $$('[data-id]', m).forEach(el => el.onclick = () => openEdit(el.dataset.id)); }
function openEdit(id) { editId = id; fromLog = curRoute() === 'log'; go('add'); }

/* ================= add / edit ================= */
function viewAdd(m) {
  if (crewMode()) return viewAddCrew(m);
  const f = editId ? flights.find(x => x.id === editId) : null;
  if (editId && !f) editId = null;
  const last = sorted().slice(-1)[0];
  const pt = !f && ui.pickType; ui.pickType = '';
  const lastOf = t => sorted().filter(x => x.ac_type === t).slice(-1)[0];
  const v = f || (pt ? { date: ui.lastDate || today(), ac_type: pt, tail: lastOf(pt)?.tail || fleetOf(pt)?.reg || '', copilot: 'SELF', role: lastOf(pt)?.role && lastOf(pt).role !== 'm' ? lastOf(pt).role : '2' }
    : { date: ui.lastDate || today(), ac_type: last?.ac_type || fleet()[0].type, tail: last?.tail || '', copilot: 'SELF', role: last?.role && last.role !== 'm' ? last.role : '2' });
  // New flight: SELF goes where the remembered role puts you (1st Pilot -> Captain, 2nd Pilot / Dual -> Co-pilot).
  if (!f) { if (v.role === '1') { v.captain = 'SELF'; v.copilot = ''; } else { v.captain = ''; v.copilot = 'SELF'; } }
  const picks = [...fleet(), ...(v.ac_type && !fleetOf(v.ac_type) ? [{ type: v.ac_type, reg: '', sil: 'c130' }] : [])];
  role = v.role || '2'; apps = (f?.approaches || []).map(a => ({ ...a }));
  const lists = suggestions();
  m.innerHTML = `
  <div class="head"><h1>${f ? 'Edit flight' : 'Add flight'}</h1>${f ? '<button class="btn ghost" type="button" id="dup">Copy as new</button>' : ''}</div>
  ${canWrite() ? '' : trialBanner()}
  <div class="grid2">
  <form class="card" id="ff" autocomplete="off">
    <div class="row"><div><label for="dateBtn">Date</label>${dateField('date', v.date)}<div class="hint" id="dateNote" style="margin-top:4px"></div></div></div>
    <div class="acsel">
      <div class="acpic" id="acPic" aria-hidden="true"></div>
      <div class="acf">
        <div><label for="ac_type">Aircraft type</label><select id="ac_type">${picks.map(a => `<option value="${esc(a.type)}" ${a.type === v.ac_type ? 'selected' : ''}>${esc(a.type)}</option>`).join('')}<option value="__add">+ Add another aircraft…</option></select></div>
        <div><label for="tail">Aircraft no.</label><input id="tail" list="dl2" placeholder="${esc(fleetOf(v.ac_type)?.reg || 'M30-')}01" required value="${esc(v.tail)}" autocapitalize="characters"></div>
      </div>
    </div>
    <div class="chips" id="tails" style="margin:-4px 0 12px"></div>
    <div class="row">
      <div><label for="captain">Captain / 1st Pilot</label><input id="captain" list="dl3" placeholder="MEJ …" value="${esc(v.captain)}"></div>
      <div><label for="copilot">Co-pilot / Crew</label><input id="copilot" list="dl4" value="${esc(v.copilot)}"></div>
    </div>
    <div class="row">
      <div><label for="callsign">Callsign / misi</label><input id="callsign" list="dl5" placeholder="RMF 182A" value="${esc(v.callsign)}"></div>
      <div style="grid-column:span 2"><label for="route">Route</label><input id="route" placeholder="SZB-BKI-LBU-SZB" value="${esc(v.route)}"></div>
    </div>
    <div class="chips" id="stations" style="margin:-4px 0 12px">${lists.stations.map(s => `<button type="button" class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('')}<button type="button" class="chip" data-s="⌫">⌫ BACK</button></div>
    <div class="zone">
      <h3>Flight time</h3>
      <div class="row" style="margin-bottom:8px">
        <div><label for="tot">Total (hrs)</label><input id="tot" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? h1(tot(f)) : ''}"></div>
        <div><label for="night">Of which night</label><input id="night" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(night(f)) : ''}"></div>
        <div><label for="cap">Captain column (8)</label><input id="cap" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(f.cap) : ''}"></div>
      </div>
      <label>Your role</label>
      <div class="seg" id="role">${[['1','1st Pilot'],['2','2nd Pilot'],['3','Dual'],['m','Manual']].map(([k, l]) => `<button type="button" data-r="${k}">${l}</button>`).join('')}</div>
      <div id="manual" style="display:none;margin-top:10px"><div class="hint">Fill columns 1–6 directly.</div>
        <div class="row" style="margin-top:6px">${COLS.map((k, i) => `<div><label for="m_${k}">(${i + 1}) ${i < 3 ? 'Day' : 'Night'} ${COLN[i]}</label><input id="m_${k}" type="number" step="0.1" min="0" value="${f ? f1(f[k]) : ''}"></div>`).join('')}</div>
      </div>
      <div class="row" style="margin:10px 0 0">
        <div><label for="ldg_day">Day landings</label><input id="ldg_day" type="number" min="0" step="1" inputmode="numeric" value="${f?.ldg_day || ''}"></div>
        <div><label for="ldg_night">Night landings</label><input id="ldg_night" type="number" min="0" step="1" inputmode="numeric" value="${f?.ldg_night || ''}"></div>
      </div>
    </div>
    <div class="zone">
      <h3>Instrument flying</h3>
      <div class="row" style="margin-bottom:6px">
        <div><label for="sim">Sim (9)</label><input id="sim" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(f.sim) : ''}"></div>
        <div><label for="act">Act (10)</label><input id="act" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(f.act) : ''}"></div>
      </div>
      <label>Approaches: tap to add, tap one in the list to remove</label>
      <div class="chips" id="appBtns">${APPS.map(t => `<button type="button" class="chip" data-a="${t}">+ ${t}</button>`).join('')}</div>
      <div class="chips" id="appList"></div>
    </div>
    <div class="row"><div><label for="remarks">Remarks (not printed)</label><input id="remarks" value="${esc(v.remarks)}"></div></div>
    <div class="btns">
      <button class="btn" type="submit" id="save">${f ? 'Save changes' : 'Save flight'}</button>
      <a class="btn ghost" href="#${f ? 'log' : 'home'}">Cancel</a>
      ${f ? '<button class="btn danger" type="button" id="del">Delete</button>' : ''}
    </div>
  </form>
  <div class="card" style="position:sticky;top:12px"><h2>Write it in your book like this</h2><div class="scroll"><table id="prev"></table></div><p class="hint">Same order as your logbook: left page (Month → Duty) and right page (columns 1–12).</p></div>
  </div>
  ${['dl1','dl2','dl3','dl4','dl5'].map((id, i) => `<datalist id="${id}">${lists.dl[i].map(x => `<option value="${esc(x)}">`).join('')}</datalist>`).join('')}`;
  setRole(role); drawApps();
  const form = $('#ff');
  bindAddCommon(m, f, v);
  form.oninput = preview;
  // 1st Pilot: you are the captain, so Captain = SELF and the other pilot moves to Co-pilot. 2nd Pilot / Dual: the reverse.
  const crewFor = r => {
    const cp = $('#captain'), co = $('#copilot'), c = cp.value.trim().toUpperCase(), o = co.value.trim().toUpperCase();
    if (r === '1' && c !== 'SELF') { cp.value = 'SELF'; co.value = c || (o === 'SELF' ? '' : o); }
    else if ((r === '2' || r === '3') && c === 'SELF') { cp.value = o === 'SELF' ? '' : o; co.value = 'SELF'; }
  };
  $('#role').onclick = e => { const b = e.target.closest('button'); if (b) { if (b.dataset.r !== role) crewFor(b.dataset.r); setRole(b.dataset.r); } };
  $('#appBtns').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = apps.find(x => x.t === b.dataset.a); a ? a.n++ : apps.push({ t: b.dataset.a, n: 1 }); drawApps(); };
  $('#appList').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const a = apps[+b.dataset.i]; if (--a.n <= 0) apps.splice(+b.dataset.i, 1); drawApps(); };
  form.onsubmit = async e => {
    e.preventDefault();
    const c = computeCols();
    if (!COLS.some(k => c[k] > 0)) { toast('Enter the flight time'); $('#tot').focus(); return; }
    const up = id => $('#' + id).value.trim().toUpperCase();
    $('#tail').value = padTail($('#tail').value);
    if (role === '1' && !$('#captain').value.trim()) $('#captain').value = 'SELF';
    const pre = fleetOf(up('ac_type'))?.reg?.toUpperCase();
    if (!up('tail') || (pre && up('tail') === pre)) { toast('Enter the aircraft no. (e.g. ' + (pre || 'M30-') + '01)'); $('#tail').focus(); return; }
    const rec = { id: editId || null, created_at: f?.created_at, date: $('#date').value, ac_type: up('ac_type'), tail: up('tail'), captain: up('captain'), copilot: up('copilot'), callsign: up('callsign'), route: up('route'), role, ...c, cap: r1($('#cap').value), sim: r1($('#sim').value), act: r1($('#act').value), approaches: apps.map(a => ({ t: a.t, n: a.n })), ldg_day: parseInt($('#ldg_day').value) || 0, ldg_night: parseInt($('#ldg_night').value) || 0, remarks: $('#remarks').value.trim().toUpperCase() };
    const btn = $('#save'); btn.disabled = true;
    try {
      const saved = await store.save(rec);
      if (!editId) { ui.lastDate = rec.date; saveUi(); }
      const i = flights.findIndex(x => x.id === saved.id); if (i >= 0) flights[i] = saved; else flights.push(saved);
      writeCache();
      toast(editId ? 'Changes saved' : 'Flight saved ✓');
      const wasEdit = !!editId; editId = null;
      if (wasEdit) go('log'); else { render(); scrollTo(0, 0); }
    } catch (err) { toast('Could not save: ' + errMsg(err)); btn.disabled = false; }
  };
}
function bindAddCommon(m, f, v) {
  // The date stays as you last picked it (handy when filling in old flights); a note shows when it is not today.
  const dateNote = () => { const d = $('#date').value, n = $('#dateNote'); n.innerHTML = !editId && d && d !== today() ? `Kept from your last entry · <button type="button" class="linkbtn" id="dToday">Use today</button>` : ''; const t = $('#dToday'); if (t) t.onclick = () => setDateField('date', today()); };
  $('#date').addEventListener('change', () => { if (!editId) { ui.lastDate = $('#date').value; saveUi(); } dateNote(); });
  dateNote();
  // aircraft picker: choosing a type fills the registration prefix; typing a registration picks the type
  const tailsOf = t => [...new Set(sorted().reverse().filter(x => x.ac_type === t).map(x => x.tail).filter(Boolean))].slice(0, 8);
  let shown = '';
  const pickType = (t, fromTail) => {
    $('#ac_type').value = t;
    const a = fleetOf(t), tl = $('#tail'), pic = $('#acPic');
    if (shown !== t) { pic.innerHTML = acPic(a || { sil: guessSil(t) || 'c130' }, t); shown = t; }
    if (!fromTail && a?.reg && !tl.value.toUpperCase().startsWith(a.reg.toUpperCase())) tl.value = a.reg;
    tl.placeholder = (a?.reg || '') + ((a?.nums || '').match(/\d+/)?.[0] || '01');
    $('#tails').innerHTML = tailsOf(t).map(x => `<button type="button" class="chip" data-tail="${esc(x)}">${esc(x)}</button>`).join('');
    preview();
  };
  $('#ac_type').onchange = e => {
    if (e.target.value === '__add') { e.target.value = shown; ui.scrollTo = 'fleet'; go('settings'); return; }
    pickType(e.target.value); const tl = $('#tail'); tl.focus(); tl.setSelectionRange(tl.value.length, tl.value.length);
  };
  $('#tail').addEventListener('blur', () => { const tl = $('#tail'); tl.value = padTail(tl.value); preview(); });
  $('#tails').onclick = e => { const b = e.target.closest('[data-tail]'); if (b) { $('#tail').value = b.dataset.tail; preview(); } };
  $('#tail').addEventListener('input', () => { const t = guessType($('#tail').value, $('#ac_type').value); if (t && t !== $('#ac_type').value) pickType(t, true); });
  pickType(v.ac_type, true);
  $('#stations').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; const r = $('#route'), p = r.value.trim().split('-').filter(Boolean); b.dataset.s === '⌫' ? p.pop() : p.push(b.dataset.s); r.value = p.join('-'); preview(); };
  if (f) {
    let armed = 0;
    $('#del').onclick = async () => {
      if (Date.now() - armed > 3000) { armed = Date.now(); $('#del').textContent = 'Tap again to delete'; return; }
      try { await store.del(f.id); flights = flights.filter(x => x.id !== f.id); writeCache(); editId = null; toast('Deleted'); go('log'); } catch (e) { toast('Could not delete: ' + errMsg(e)); }
    };
    $('#dup').onclick = () => { editId = null; setDateField('date', ui.lastDate || today()); $('#save').textContent = 'Save flight'; $('#dup').remove(); $('#del').remove(); $('h1', m).textContent = 'Add flight (copy)'; preview(); };
  }
}
function suggestions() {
  const u = k => { const c = {}; flights.forEach(f => { const v = (f[k] || '').trim(); if (v) c[v] = (c[v] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 50); };
  const cnt = {}; flights.forEach(f => (f.route || '').split(/[-\s]+/).filter(Boolean).forEach(s => cnt[s] = (cnt[s] || 0) + 1));
  return {
    stations: [...new Set([...Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || BASE.indexOf(a) - BASE.indexOf(b)), ...BASE])].slice(0, 4), // the 4 you use most
    dl: [[...new Set([...u('ac_type'), ...fleet().map(a => a.type)])], u('tail'), u('captain'), [...new Set([...u('copilot'), 'SELF'])], u('callsign'), [...new Set([...u('duty'), ...DUTIES])], u('sortie')], top: k => u(k).slice(0, 6)
  };
}
function viewAddCrew(m) {
  const f = editId ? flights.find(x => x.id === editId) : null;
  if (editId && !f) editId = null;
  const last = sorted().slice(-1)[0], pt = !f && ui.pickType; ui.pickType = '';
  const lastOf = t => sorted().filter(x => x.ac_type === t).slice(-1)[0];
  const v = f || { date: ui.lastDate || today(), ac_type: pt || last?.ac_type || fleet()[0].type, tail: (pt ? lastOf(pt)?.tail || fleetOf(pt)?.reg : last?.tail) || '', duty: last?.duty || DUTY_OF[crewRole()] || '' };
  const picks = [...fleet(), ...(v.ac_type && !fleetOf(v.ac_type) ? [{ type: v.ac_type, reg: '', sil: 'c130' }] : [])];
  const lists = suggestions(), duties = [...new Set([DUTY_OF[crewRole()], ...lists.dl[5]].filter(Boolean))].slice(0, 6), codes = lists.top('sortie');
  m.innerHTML = `
  <div class="head"><h1>${f ? 'Edit flight' : 'Add flight'}</h1>${f ? '<button class="btn ghost" type="button" id="dup">Copy as new</button>' : ''}</div>
  ${canWrite() ? '' : trialBanner()}
  <div class="grid2">
  <form class="card" id="ff" autocomplete="off">
    <div class="row"><div><label for="dateBtn">Date</label>${dateField('date', v.date)}<div class="hint" id="dateNote" style="margin-top:4px"></div></div></div>
    <div class="acsel">
      <div class="acpic" id="acPic" aria-hidden="true"></div>
      <div class="acf">
        <div><label for="ac_type">Aircraft type &amp; Mk.</label><select id="ac_type">${picks.map(a => `<option value="${esc(a.type)}" ${a.type === v.ac_type ? 'selected' : ''}>${esc(a.type)}</option>`).join('')}<option value="__add">+ Add another aircraft…</option></select></div>
        <div><label for="tail">Aircraft no.</label><input id="tail" list="dl2" placeholder="${esc(fleetOf(v.ac_type)?.reg || 'M30-')}01" required value="${esc(v.tail)}" autocapitalize="characters"></div>
      </div>
    </div>
    <div class="chips" id="tails" style="margin:-4px 0 12px"></div>
    <div class="row">
      <div><label for="captain">Pilot</label><input id="captain" list="dl3" placeholder="MEJ … TUDM" value="${esc(v.captain)}"></div>
      <div><label for="duty">Aircrew duty</label><input id="duty" list="dl6" placeholder="NAV" value="${esc(v.duty || '')}"></div>
    </div>
    <div class="chips" id="dutyC" style="margin:-4px 0 12px">${duties.map(d => `<button type="button" class="chip" data-v="${esc(d)}">${esc(d)}</button>`).join('')}</div>
    <h3 style="margin:4px 0 8px">Flight details</h3>
    <div class="row">
      <div><label for="callsign">Callsign</label><input id="callsign" list="dl5" placeholder="MEGA 06" value="${esc(v.callsign)}"></div>
      <div style="grid-column:span 2"><label for="route">Route</label><input id="route" placeholder="SZB-KUA-SZB" value="${esc(v.route)}"></div>
    </div>
    <div class="chips" id="stations" style="margin:-4px 0 12px">${lists.stations.map(x => `<button type="button" class="chip" data-s="${esc(x)}">${esc(x)}</button>`).join('')}<button type="button" class="chip" data-s="⌫">⌫ BACK</button></div>
    <div class="row"><div><label for="sortie">Sortie code</label><input id="sortie" list="dl7" placeholder="MCT" value="${esc(v.sortie || '')}"></div></div>
    ${codes.length ? `<div class="chips" id="codeC" style="margin:-4px 0 12px">${codes.map(d => `<button type="button" class="chip" data-v="${esc(d)}">${esc(d)}</button>`).join('')}</div>` : ''}
    <div class="zone">
      <h3>Flight time</h3>
      <div class="row">
        <div><label for="tot">Total (3)</label><input id="tot" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? h1(tot(f)) : ''}"></div>
        <div><label for="night">Of which night (2)</label><input id="night" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(night(f)) : ''}"></div>
      </div>
      <p class="hint" id="dayNote" style="margin:0"></p>
      <div class="row" style="margin:10px 0 0"><div><label for="spare">Column (4) · spare</label><input id="spare" placeholder="Anything, e.g. instructor hours 1.5" value="${esc(v.spare || '')}"></div></div>
      <p class="hint" style="margin:0">Free column. Numbers written here are added up in the monthly summary.</p>
    </div>
    <div class="row"><div><label for="remarks">Remarks (not printed)</label><input id="remarks" value="${esc(v.remarks)}"></div></div>
    <div class="btns">
      <button class="btn" type="submit" id="save">${f ? 'Save changes' : 'Save flight'}</button>
      <a class="btn ghost" href="#${f ? 'log' : 'home'}">Cancel</a>
      ${f ? '<button class="btn danger" type="button" id="del">Delete</button>' : ''}
    </div>
  </form>
  <div class="card" style="position:sticky;top:12px"><h2>Write it in your book like this</h2><div class="scroll"><table id="prev"></table></div><p class="hint">Same order as your aircrew logbook (Section 3).</p></div>
  </div>
  ${['dl1','dl2','dl3','dl4','dl5','dl6','dl7'].map((id, i) => `<datalist id="${id}">${lists.dl[i].map(x => `<option value="${esc(x)}">`).join('')}</datalist>`).join('')}`;
  const form = $('#ff');
  bindAddCommon(m, f, v);
  form.oninput = preview;
  const chipTo = (box, id) => { const el = $(box); if (el) el.onclick = e => { const b = e.target.closest('[data-v]'); if (b) { $(id).value = b.dataset.v; preview(); } }; };
  chipTo('#dutyC', '#duty'); chipTo('#codeC', '#sortie');
  preview();
  form.onsubmit = async e => {
    e.preventDefault();
    const t = r1($('#tot').value), n = Math.min(r1($('#night').value), t);
    if (!(t > 0)) { toast('Enter the flight time'); $('#tot').focus(); return; }
    const up = id => $('#' + id).value.trim().toUpperCase();
    $('#tail').value = padTail($('#tail').value);
    const pre = fleetOf(up('ac_type'))?.reg?.toUpperCase();
    if (!up('tail') || (pre && up('tail') === pre)) { toast('Enter the aircraft no. (e.g. ' + (pre || 'M30-') + '01)'); $('#tail').focus(); return; }
    const rec = { id: editId || null, created_at: f?.created_at, date: $('#date').value, ac_type: up('ac_type'), tail: up('tail'), captain: up('captain'), copilot: '', duty: up('duty'), callsign: up('callsign'), route: up('route'), sortie: up('sortie'), spare: up('spare'), role: 'c',
      d1: r1(t - n), d2: 0, dd: 0, n1: n, n2: 0, nd: 0, cap: 0, sim: 0, act: 0, approaches: [], ldg_day: 0, ldg_night: 0, remarks: $('#remarks').value.trim() };
    const btn = $('#save'); btn.disabled = true;
    try {
      const saved = await store.save(rec);
      if (!editId) { ui.lastDate = rec.date; saveUi(); }
      const i = flights.findIndex(x => x.id === saved.id); if (i >= 0) flights[i] = saved; else flights.push(saved);
      writeCache();
      toast(editId ? 'Changes saved' : 'Flight saved ✓');
      const wasEdit = !!editId; editId = null;
      if (wasEdit) go('log'); else { render(); scrollTo(0, 0); }
    } catch (err) { toast('Could not save: ' + errMsg(err)); btn.disabled = false; }
  };
}
function previewCrew() {
  const t = r1($('#tot').value), n = Math.min(r1($('#night').value), t), dt = ($('#date').value || '--').split('-');
  const up = id => esc($('#' + id).value.trim().toUpperCase()), dn = $('#dayNote');
  if (dn) dn.textContent = t ? `Day (1) ${f1(r1(t - n)) || '0.0'} · Night (2) ${f1(n) || '–'} · Total (3) ${h1(t)}` : '';
  const cells = [['Month', dt[1] ? MON[+dt[1] - 1] : ''], ['Date', esc(dt[2])], ['Type &amp; Mk.', up('ac_type')], ['No.', up('tail')], ['Pilot', up('captain')], ['Aircrew duty', up('duty')],
    ['Flight details', [up('callsign'), up('route'), up('sortie')].filter(Boolean).join(' · ')], ['Day (1)', f1(r1(t - n))], ['Night (2)', f1(n)], ['Total (3)', t ? '<b>' + h1(t) + '</b>' : ''], ['(4)', up('spare')]];
  $('#prev').innerHTML = cells.map(([h, v]) => `<tr><th style="text-align:left">${h}</th><td class="l">${v || '<span class="hint">–</span>'}</td></tr>`).join('');
}
function computeCols() {
  const c = {};
  if (role === 'm') { COLS.forEach(k => c[k] = r1($('#m_' + k).value)); return c; }
  const t = r1($('#tot').value), n = Math.min(r1($('#night').value), t), d = r1(t - n), i = +role - 1;
  COLS.forEach(k => c[k] = 0); c[COLS[i]] = d; c[COLS[i + 3]] = n;
  return c;
}
function setRole(r) {
  role = r;
  $$('#role button').forEach(b => b.classList.toggle('on', b.dataset.r === r));
  $('#manual').style.display = r === 'm' ? 'block' : 'none';
  if (r === 'm' && !COLS.some(k => $('#m_' + k).value)) { role = '2'; const c = computeCols(); role = 'm'; COLS.forEach(k => $('#m_' + k).value = f1(c[k])); }
  preview();
}
function drawApps() { $('#appList').innerHTML = apps.map((a, i) => `<button type="button" class="chip on" data-i="${i}">${esc(a.t)} × ${a.n} ✕</button>`).join(''); preview(); }
function preview() {
  if (crewMode()) return previewCrew();
  const c = computeCols(), t = r1(COLS.reduce((a, k) => a + c[k], 0)), dt = ($('#date').value || '--').split('-');
  const up = id => esc($('#' + id).value.trim().toUpperCase());
  const duty = [up('callsign'), $('#route').value.trim() ? '(' + up('route') + ')' : ''].filter(Boolean).join(' ');
  const cells = [['Month', dt[1] ? MON[+dt[1] - 1] : ''], ['Date', esc(dt[2])], ['Type', up('ac_type')], ['No.', up('tail')], ['Captain', up('captain')], ['Co-pilot', up('copilot')], ['Duty', duty]]
    .concat(COLS.map((k, i) => ['(' + (i + 1) + ')', f1(c[k])]))
    .concat([['(7)', '<b>' + f1(t) + '</b>'], ['(8)', f1($('#cap').value)], ['(9)', f1($('#sim').value)], ['(10)', f1($('#act').value)], ['(11)', esc(apps.map(a => a.t).join(', '))], ['(12)', esc(apps.map(a => pad(a.n)).join(', '))]]);
  $('#prev').innerHTML = cells.map(([h, v]) => `<tr><th style="text-align:left">${h}</th><td class="l">${v || '<span class="hint">–</span>'}</td></tr>`).join('');
}

/* ================= log (book view) ================= */
const HEAD_P = `<tr><th rowspan="2">Month</th><th rowspan="2">Date</th><th rowspan="2">Type</th><th rowspan="2">No.</th><th rowspan="2">Captain / 1st Pilot</th><th rowspan="2">Co-pilot</th><th rowspan="2">Duty</th><th colspan="3">Day flying</th><th colspan="3">Night flying</th><th rowspan="2">Total<br>(7)</th><th rowspan="2">Capt<br>(8)</th><th rowspan="2">Sim<br>(9)</th><th rowspan="2">Act<br>(10)</th><th rowspan="2">Type<br>(11)</th><th rowspan="2">No<br>(12)</th></tr><tr>${COLN.map((c, i) => `<th>${c}<br>(${i + 1})</th>`).join('')}</tr>`;
const HEAD_C = `<tr><th rowspan="2">Month</th><th rowspan="2">Date</th><th rowspan="2">Type &amp; Mk.</th><th rowspan="2">No.</th><th rowspan="2">Pilot</th><th rowspan="2">Aircrew duty</th><th colspan="3">Flight details</th><th rowspan="2">Day<br>(1)</th><th rowspan="2">Night<br>(2)</th><th rowspan="2">Total<br>(3)</th><th rowspan="2">(4)</th></tr><tr><th>Callsign</th><th>Route</th><th>Code</th></tr>`;
const head = () => crewMode() ? HEAD_C : HEAD_P;
const sumDN = s => { const n = (s.n1 || 0) + (s.n2 || 0) + (s.nd || 0); return [f1(r1(s.t - n)), f1(r1(n)), h1(s.t)]; };
function rowHtml(f) {
  if (crewMode()) { const d = f.date.split('-');
    return `<tr class="f" data-id="${esc(f.id)}"><td>${MON[+d[1] - 1]}</td><td>${d[2]}</td><td>${esc(f.ac_type)}</td><td>${esc(f.tail)}</td><td class="l">${esc(f.captain)}</td><td>${esc(f.duty || '')}</td><td class="l">${esc(f.callsign)}</td><td class="l">${esc(f.route)}</td><td>${esc(f.sortie || '')}</td><td>${f1(dayH(f))}</td><td>${f1(night(f))}</td><td><b>${f1(tot(f))}</b></td><td>${esc(f.spare || '')}</td></tr>`; }
  const d = f.date.split('-'), duty = [f.callsign, f.route ? '(' + f.route + ')' : ''].filter(Boolean).join(' ');
  return `<tr class="f" data-id="${esc(f.id)}"><td>${MON[+d[1] - 1]}</td><td>${d[2]}</td><td>${esc(f.ac_type)}</td><td>${esc(f.tail)}</td><td class="l">${esc(f.captain)}</td><td>${esc(f.copilot)}</td><td class="l">${esc(duty)}</td>${COLS.map(k => `<td>${f1(f[k])}</td>`).join('')}<td><b>${f1(tot(f))}</b></td><td>${f1(f.cap)}</td><td>${f1(f.sim)}</td><td>${f1(f.act)}</td><td>${esc((f.approaches || []).map(a => a.t).join(', '))}</td><td>${esc((f.approaches || []).map(a => pad(a.n)).join(', '))}</td></tr>`;
}
const totRow = (cls, label, s, extra = '') => crewMode() ? `<tr class="${cls}"><td colspan="9" class="l">${label}</td>${sumDN(s).map(v => `<td>${v}</td>`).join('')}<td>${s.sp ? f1(r1(s.sp)) : ''}</td></tr>` : `<tr class="${cls}"><td colspan="7" class="l">${label}</td>${COLS.map(k => `<td>${f1(s[k])}</td>`).join('')}<td>${h1(s.t)}</td><td>${f1(s.cap)}</td><td>${f1(s.sim)}</td><td>${f1(s.act)}</td><td colspan="2">${esc(extra)}</td></tr>`;
function viewLog(m) {
  const all = sorted(), yrs = [...new Set(all.map(f => f.date.slice(0, 4)))].sort().reverse();
  if (!yrs.includes(ui.year)) ui.year = yrs[0] || '';
  m.innerHTML = `<div class="head"><h1>Logbook</h1><a class="btn" href="#add">Add flight</a></div>
  <div class="btns noprint" style="margin-bottom:16px">
    <select id="yr" style="width:auto" aria-label="Year">${yrs.map(y => `<option ${y === ui.year ? 'selected' : ''}>${y}</option>`).join('')}<option value="*" ${ui.year === '*' ? 'selected' : ''}>All years</option></select>
    <input id="q" type="search" placeholder="Search captain, aircraft no., route…" value="${esc(ui.q)}" style="flex:1;min-width:200px;width:auto">
    <a class="btn ghost" href="#print">Print PDF</a>
  </div><nav class="mtabs noprint" id="mtabs" aria-label="Jump to month"></nav><div id="book"></div>`;
  const draw = () => {
    if (!all.length) { $('#book').innerHTML = '<div class="empty">No flights yet. <a href="#add">Add your first</a>.</div>'; return; }
    const q = ui.q.trim().toUpperCase(), run = bfTotals(), months = {};
    all.forEach(f => (months[f.date.slice(0, 7)] = months[f.date.slice(0, 7)] || []).push(f));
    let html = '';
    Object.keys(months).sort().forEach(k => {
      const list = months[k], s = sumOf(list), bf = { ...run }; Object.assign(run, plus(run, s));
      if (ui.year !== '*' && k.slice(0, 4) !== ui.year) return;
      const shown = q ? list.filter(f => [f.captain, f.tail, f.route, f.callsign, f.copilot, f.duty, f.sortie, f.remarks].join(' ').toUpperCase().includes(q)) : list;
      if (q && !shown.length) return;
      html = `<div class="month" id="m-${k}" data-k="${k}"><h3><span>${monLabel(k)}</span><span class="hint">${s.n} sorties · ${h1(s.t)} hrs · ${esc([...s.types].join(', '))}</span></h3><div class="scroll"><table>${head()}${q ? '' : totRow('bf', 'Totals brought forward', bf)}${shown.map(rowHtml).join('')}${q ? '' : totRow('sum', 'Summary for ' + MON[+k.slice(5) - 1] + ' ' + k.slice(2, 4), s, appsTxt(s.apps)) + totRow('bf', 'Totals carried forward', run)}</table></div></div>` + html;
    });
    $('#book').innerHTML = html || '<div class="empty">No matches.</div>';
    bindRecent($('#book'));
    const ks = $$('#book .month').map(el => el.dataset.k);
    $('#mtabs').innerHTML = ks.map(k => `<button type="button" class="chip" data-k="${k}">${MON[+k.slice(5) - 1]}${ui.year === '*' ? ' ' + k.slice(2, 4) : ''}</button>`).join('');
    $('#mtabs').hidden = ks.length < 2;
    $$('#mtabs [data-k]').forEach(b => b.onclick = () => {
      const el = $('#m-' + b.dataset.k), off = $('#mtabs').offsetHeight + 8;
      scrollTo({ top: el.getBoundingClientRect().top + scrollY - off, behavior: 'smooth' });
    });
    markTab();
  };
  const markTab = () => {
    const bar = $('#mtabs'); if (!bar || bar.hidden) return;
    const lim = bar.getBoundingClientRect().bottom + 40; let cur = null;
    $$('#book .month').forEach(el => { if (el.getBoundingClientRect().top <= lim) cur = el.dataset.k; });
    cur = cur || $('#book .month')?.dataset.k;
    $$('#mtabs [data-k]').forEach(b => { const on = b.dataset.k === cur; if (on !== b.classList.contains('on')) { b.classList.toggle('on', on); if (on) bar.scrollTo({ left: b.offsetLeft - bar.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }); } });
  };
  onScroll = markTab;
  draw();
  $('#yr').onchange = e => { ui.year = e.target.value; saveUi(); draw(); };
  $('#q').oninput = e => { ui.q = e.target.value; saveUi(); draw(); };
}

/* ================= stats ================= */
function rangeOf() {
  const n = new Date(), y = n.getFullYear();
  switch (ui.range) {
    case 'ytd': return [y + '-01-01', '9999'];
    case 'ly': return [(y - 1) + '-01-01', (y - 1) + '-12-31'];
    case '12m': return [ymd(new Date(y, n.getMonth() - 11, 1)), '9999'];
    case 'custom': return [ui.from || '0000', ui.to || '9999'];
    default: return ['0000', '9999'];
  }
}
function hbars(obj, unit = '', limit = 8) {
  const e = Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, limit), max = Math.max(1, ...e.map(x => x[1]));
  if (!e.length) return '<p class="hint">No data.</p>';
  return e.map(([k, v]) => `<div class="hbar"><span title="${esc(k)}">${esc(k)}</span><span class="t"><i style="width:${(v / max) * 100}%"></i></span><b>${unit === 'h' ? h1(v) : v}</b></div>`).join('');
}
function viewStats(m) {
  const [a, b] = rangeOf(), list = sorted().filter(f => f.date >= a && f.date <= b), s = sumOf(list);
  const by = (fn, val = tot) => { const o = {}; list.forEach(f => { const k = fn(f); if (k) o[k] = (o[k] || 0) + val(f); }); return o; };
  const st = {}; list.forEach(f => new Set((f.route || '').split(/[-\s]+/).filter(Boolean)).forEach(x => st[x] = (st[x] || 0) + 1));
  const nightT = s.n1 + s.n2 + s.nd, roleT = [['1st Pilot', s.d1 + s.n1, '#d81e27'], ['2nd Pilot', s.d2 + s.n2, '#9aa0a8'], ['Dual', s.dd + s.nd, '#2f7dff']];
  const first = list[0]?.date.slice(0, 7), lastK = (list[list.length - 1]?.date || today()).slice(0, 7);
  const spanM = first ? (+lastK.slice(0, 4) - +first.slice(0, 4)) * 12 + (+lastK.slice(5) - +first.slice(5)) + 1 : 12;
  const years = {}; list.forEach(f => addTo(years[f.date.slice(0, 4)] = years[f.date.slice(0, 4)] || zero(), f));
  const chips = [['12m', '12 months'], ['ytd', 'This year'], ['ly', 'Last year'], ['all', 'All time'], ['custom', 'Custom dates']];
  m.innerHTML = `<div class="head"><h1>Stats</h1></div>
  <div class="chips" id="rng" style="margin-bottom:10px">${chips.map(([k, l]) => `<button class="chip ${ui.range === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
  ${ui.range === 'custom' ? `<div class="row" style="max-width:420px"><div><label for="sfBtn">From</label>${dateField('sf', ui.from)}</div><div><label for="sttBtn">To</label>${dateField('stt', ui.to)}</div></div>` : ''}
  <div class="stack">
    <div class="kpis">
      <div class="kpi hero"><b class="num">${h1(s.t)}</b><span>Hours in period</span></div>
      <div class="kpi"><b class="num">${s.n}</b><span>Sorties · avg ${s.n ? h1(s.t / s.n) : '0.0'} hrs</span></div>
      <div class="kpi"><b class="num">${h1(nightT)}</b><span>Night · ${s.t ? Math.round(nightT / s.t * 100) : 0}%</span></div>
      ${crewMode() ? `<div class="kpi"><b class="num">${h1(s.t - nightT)}</b><span>Day</span></div>` : `<div class="kpi"><b class="num">${h1(s.sim + s.act)}</b><span>Instrument · ${Object.values(s.apps).reduce((x, y) => x + y, 0)} approaches</span></div>`}
    </div>
    <div class="card"><h2>${spanM <= 24 ? 'Hours by month' : 'Hours by year'}</h2>${spanM <= 24 ? colsChart(monthSeries(list, lastK, Math.max(6, Math.min(24, spanM))), today().slice(0, 7)) : colsChartYears(years)}</div>
    ${crewMode() ? '' : `<div class="card"><h2>Role</h2><div class="split">${roleT.map(([l, v, c]) => `<i style="width:${s.t ? v / s.t * 100 : 0}%;background:${c}" title="${l}"></i>`).join('')}</div>`}
      <div class="row" style="margin:10px 0 0">${roleT.map(([l, v, c]) => `<div><span class="hint"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${c}"></span> ${l}</span><br><b class="num">${h1(v)}</b> <span class="hint">hrs</span></div>`).join('')}<div><span class="hint">Landings day / night</span><br><b class="num">${s.ldd} / ${s.ldn}</b></div></div></div>
    <div class="card"><h2>Hours by aircraft type</h2>${historyList(typeHistory(list))}</div>
    <div class="grid3">
      <div class="card"><h3>Hours by aircraft no.</h3>${hbars(by(f => f.tail), 'h')}</div>
      <div class="card"><h3>Hours with ${crewMode() ? 'pilot' : 'captain'}</h3>${hbars(by(f => f.captain), 'h')}</div>
      <div class="card"><h3>Most visited stations (sorties)</h3>${hbars(st)}</div>
      <div class="card"><h3>Hours by callsign</h3>${hbars(by(f => (f.callsign || '').split(' ')[0]), 'h')}</div>
      ${crewMode() ? `<div class="card"><h3>Hours by duty</h3>${hbars(by(f => f.duty), 'h')}</div><div class="card"><h3>Sorties by code</h3>${hbars(by(f => f.sortie, () => 1))}</div>` : `<div class="card"><h3>Approaches by type</h3>${hbars(s.apps)}</div>`}
    </div>
    <div class="card"><h2>Yearly summary</h2><div class="scroll"><table><tr><th>Year</th><th>Sorties</th><th>Day</th><th>Night</th><th>Total</th><th>Captain</th><th>Sim</th><th>Act</th></tr>${Object.keys(years).sort().reverse().map(y => { const v = years[y]; return `<tr><td><b>${y}</b></td><td>${v.n}</td><td>${h1(v.d1 + v.d2 + v.dd)}</td><td>${h1(v.n1 + v.n2 + v.nd)}</td><td><b>${h1(v.t)}</b></td><td>${f1(v.cap)}</td><td>${f1(v.sim)}</td><td>${f1(v.act)}</td></tr>`; }).join('') || '<tr><td colspan="8">No data</td></tr>'}</table></div></div>
  </div>`;
  $('#rng').onclick = e => { const c = e.target.closest('[data-k]'); if (c) { ui.range = c.dataset.k; saveUi(); viewStats(m); } };
  bindFleet(m);
  if ($('#sf')) { $('#sf').onchange = e => { ui.from = e.target.value; saveUi(); viewStats(m); }; $('#stt').onchange = e => { ui.to = e.target.value; saveUi(); viewStats(m); }; }
}
function colsChartYears(years) {
  const ks = Object.keys(years).sort(), max = Math.max(1, ...ks.map(k => years[k].t));
  return `<div class="cols">${ks.map(k => `<div><b>${h1(years[k].t)}</b><i style="height:${years[k].t / max * 100}%"></i><em>${k}</em></div>`).join('')}</div>`;
}

/* ================= print (book format PDF) ================= */
function buildSheets(fromK, toK, perPage) {
  const all = sorted(), run = bfTotals();
  all.filter(f => f.date.slice(0, 7) < fromK).forEach(f => Object.assign(run, plus(run, sumOf([f]))));
  const inR = all.filter(f => { const k = f.date.slice(0, 7); return k >= fromK && k <= toK; });
  const lines = [], months = {};
  inR.forEach(f => (months[f.date.slice(0, 7)] = months[f.date.slice(0, 7)] || []).push(f));
  Object.keys(months).sort().forEach(k => { months[k].forEach(f => lines.push({ f })); lines.push({ sum: k, s: sumOf(months[k]) }); });
  const pages = []; let cur = [], used = 0;
  lines.forEach(l => { const cost = l.sum ? 3 : 1; if (used + cost > perPage && cur.length) { pages.push(cur); cur = []; used = 0; } cur.push(l); used += cost; });
  if (cur.length) pages.push(cur);
  const who = [settings.rank, settings.full_name].filter(Boolean).join(' ');
  return pages.map((p, i) => {
    const bf = { ...run };
    p.forEach(l => { if (l.f) Object.assign(run, plus(run, sumOf([l.f]))); });
    const yr = p.find(l => l.f)?.f.date.slice(0, 4) || '';
    const sig = l => `Summary for ${MON[+l.sum.slice(5) - 1]} ${l.sum.slice(2, 4)} · ${esc(unitLine())} · Type: ${esc([...l.s.types].join(', '))}<br><span class="sig">Executive Officer ……………………  Commanding Officer ……………………  Date ………  Signature ………</span>`;
    const body = p.map(l => l.f ? rowHtml(l.f) : crewMode() ? `<tr class="sum"><td colspan="9" class="l">${sig(l)}</td>${sumDN(l.s).map(v => `<td>${v}</td>`).join('')}<td>${l.s.sp ? f1(r1(l.s.sp)) : ''}</td></tr>` : `<tr class="sum"><td colspan="7" class="l">Summary for ${MON[+l.sum.slice(5) - 1]} ${l.sum.slice(2, 4)} · ${esc(unitLine())} · Type: ${esc([...l.s.types].join(', '))}<br><span class="sig">Executive Officer ……………………  Commanding Officer ……………………  Date ………  Signature ………</span></td>${COLS.map(k => `<td>${f1(l.s[k])}</td>`).join('')}<td>${h1(l.s.t)}</td><td>${f1(l.s.cap)}</td><td>${f1(l.s.sim)}</td><td>${f1(l.s.act)}</td><td colspan="2">${esc(appsTxt(l.s.apps))}</td></tr>`).join('');
    return `<div class="sheet"><div class="sh"><span>Year ${esc(yr)}${who ? ' · ' + esc(who) : ''}</span><span>Page ${i + 1} / ${pages.length}</span></div><table>${head()}${totRow('bf', 'Totals brought forward', bf)}${body}${totRow('bf', 'Totals carried forward', run)}</table></div>`;
  });
}
function viewPrint(m) {
  const ks = [...new Set(sorted().map(f => f.date.slice(0, 7)))];
  const y = String(new Date().getFullYear());
  if (!ui.pFrom || !ks.includes(ui.pFrom)) ui.pFrom = ks.find(k => k.startsWith(y)) || ks[0] || '';
  if (!ui.pTo || !ks.includes(ui.pTo)) ui.pTo = ks[ks.length - 1] || '';
  const opt = sel => ks.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${monLabel(k)}</option>`).join('');
  m.innerHTML = `<div class="printzone">
  <div class="head"><h1>Print PDF in logbook format</h1><a class="btn ghost" href="#summary">Periodic summary</a></div>
  ${ks.length ? `<div class="card" style="margin-bottom:16px">
    <div class="row">
      <div><label for="pf">From month</label><select id="pf">${opt(ui.pFrom)}</select></div>
      <div><label for="pt">To month</label><select id="pt">${opt(ui.pTo)}</select></div>
      <div><label for="pr">Rows per page</label><input id="pr" type="number" min="8" max="40" value="${ui.rows}"></div>
    </div>
    <div class="btns"><button class="btn" id="doPrint">Print / Save PDF</button><span class="hint">Choose "Save as PDF" in the print window. A4 landscape. B/F and C/F on every page.</span></div>
  </div>
  <div class="sheets preview-sheets" id="sheets"></div>` : '<div class="empty">No flights to print.</div>'}
  </div>`;
  if (!ks.length) return;
  const draw = () => { const a = ui.pFrom <= ui.pTo ? [ui.pFrom, ui.pTo] : [ui.pTo, ui.pFrom]; $('#sheets').innerHTML = buildSheets(a[0], a[1], Math.max(8, Math.min(40, +ui.rows || 22))).join(''); };
  draw();
  $('#pf').onchange = e => { ui.pFrom = e.target.value; saveUi(); draw(); };
  $('#pt').onchange = e => { ui.pTo = e.target.value; saveUi(); draw(); };
  $('#pr').onchange = e => { ui.rows = +e.target.value || 22; saveUi(); draw(); };
  $('#doPrint').onclick = () => window.print();
}

/* ================= periodic summary (logbook section 6) =================
   Annual (red ink) and End of course (blue ink): hours per class and type of aircraft for a period, then TOTAL FLYING. */
const CLASS_OF = { c130: 'TURBOPROP', c130x: 'TURBOPROP', pc7: 'TURBOPROP', kingair: 'TURBOPROP', jet: 'JET', fighter: 'JET', heli: 'HELICOPTER' };
const ord = n => n + (n % 10 === 1 && n !== 11 ? 'ST' : n % 10 === 2 && n !== 12 ? 'ND' : n % 10 === 3 && n !== 13 ? 'RD' : 'TH');
const dOrd = v => { const d = (v || '').split('-'); return d.length === 3 ? `${ord(+d[2])} ${MON[+d[1] - 1]} ${d[0].slice(2)}` : '……'; };
const dShort = v => { const d = (v || '').split('-'); return d.length === 3 ? `${+d[2]} ${MON[+d[1] - 1]} ${d[0].slice(2)}` : ''; };
function viewSummary(m) {
  const all = sorted(), types = typeHistory(all);
  const S = ui.sum || (ui.sum = { occ: 'annual', year: '', type: '', from: '', to: '', assess: '', remark: '' });
  const years = [...new Set(all.map(f => f.date.slice(0, 4)))].sort().reverse();
  const setDefaults = () => {
    if (S.occ === 'annual') { if (!years.includes(S.year)) S.year = years[0] || String(new Date().getFullYear()); S.from = S.year + '-01-01'; S.to = S.year + '-12-31'; }
    else { if (!types.some(t => t.type === S.type)) S.type = types[0]?.type || ''; const t = types.find(x => x.type === S.type); S.from = t?.first || ''; S.to = t?.last || ''; }
  };
  if (!S.from || !S.to) setDefaults();
  const list = all.filter(f => f.date >= S.from && f.date <= S.to && (S.occ === 'annual' || !S.type || f.ac_type === S.type));
  // group: class -> type -> sums
  const groups = {}; list.forEach(f => { const cls = CLASS_OF[fleetOf(f.ac_type)?.sil] || 'OTHER'; const g = groups[cls] || (groups[cls] = {}); addTo(g[f.ac_type] || (g[f.ac_type] = zero()), f); });
  const total = sumOf(list), ink = S.occ === 'annual' ? 'annual' : 'eoc';
  const v = n => n > 0.04 ? h1(n) : '–';
  const cells = s => [s.d1, s.d2, s.dd, s.n1, s.n2, s.nd, s.t, s.cap, s.sim, s.act].map(x => `<td>${v(x)}</td>`).join('');
  const blank = '<td></td>'.repeat(10);
  const occTxt = S.occ === 'annual' ? 'ANNUAL' : 'END OF COURSE';
  const rows = [];
  Object.keys(groups).sort().forEach((cls, gi) => {
    rows.push(`<tr><td>${gi === 0 ? dShort(S.to) : ''}</td><td>${gi === 0 ? occTxt : ''}</td><td class="l">${cls}</td>${blank}</tr>`);
    Object.keys(groups[cls]).sort().forEach(t => rows.push(`<tr><td></td><td></td><td class="l ind">${esc(t)}</td>${cells(groups[cls][t])}</tr>`));
  });
  if (!rows.length) rows.push(`<tr><td>${dShort(S.to)}</td><td>${occTxt}</td><td class="l">–</td>${blank}</tr>`);
  rows.push(`<tr class="tf"><td></td><td></td><td class="l ind">TOTAL FLYING</td>${cells(total)}</tr>`);
  const line = (k, val) => `<div class="cl"><span>${k}</span><b>:</b><span class="fill">${esc(val || '')}</span></div>`;
  m.innerHTML = `<div class="printzone">
  <div class="head"><h1>Periodic summary</h1></div>
  <div class="card" style="margin-bottom:16px">
    <label>Occasion</label>
    <div class="seg" id="occ" style="max-width:420px">${[['annual', 'Annual'], ['eoc', 'End of course']].map(([k, l]) => `<button type="button" data-o="${k}" class="${S.occ === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="row" style="margin-top:12px">
      ${S.occ === 'annual' ? `<div><label for="sy">Year</label><select id="sy">${(years.length ? years : [S.year]).map(y => `<option ${y === S.year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>`
      : `<div><label for="sty">Course aircraft</label><select id="sty">${types.map(t => `<option value="${esc(t.type)}" ${t.type === S.type ? 'selected' : ''}>${esc(t.type)} (${yrs(t)})</option>`).join('')}</select></div>`}
      <div><label for="sfrBtn">Period from</label>${dateField('sfr', S.from)}</div>
      <div><label for="stoBtn">Period to</label>${dateField('sto', S.to)}</div>
    </div>
    <div class="row">
      <div><label for="sas">Assessment of ability (optional)</label><input id="sas" value="${esc(S.assess)}" placeholder="LEAVE BLANK TO WRITE BY HAND"></div>
      <div><label for="srm">Remark (optional)</label><input id="srm" value="${esc(S.remark)}"></div>
    </div>
    <div class="btns"><button class="btn" id="sPrint">Print / Save PDF</button><span class="hint">${S.occ === 'annual' ? 'Annual is written in red.' : 'End of course is written in blue.'} ${list.length} flights in this period. Signature and date are left blank for your OC.</span></div>
  </div>
  <div class="sheets preview-sheets"><div class="sheet psum ${ink}">
    <div class="sh"><span>PERIODIC SUMMARY</span><span>SECTION 6</span></div>
    <div class="scroll"><table>
      <tr><th rowspan="2">Date</th><th rowspan="2">Occasion</th><th rowspan="2">Class/Type of A/C</th><th colspan="3">Day Flying</th><th colspan="3">Night Flying</th><th colspan="2">Flight Time</th><th colspan="2">Instrument Flying</th></tr>
      <tr>${['1st Pilot (1)', '2nd Pilot (2)', 'Dual (3)', '1st Pilot (4)', '2nd Pilot (5)', 'Dual (6)', 'Total (7)', 'Captain (8)', 'Sim (9)', 'Act (10)'].map(h => `<th>${h}</th>`).join('')}</tr>
      ${rows.join('')}
    </table></div>
    <div class="cert">
      <p>CERTIFIED CORRECT FOR PERIOD <b>${dOrd(S.from)}</b> TO <b>${dOrd(S.to)}</b></p>
      ${line('SIGNATURE')}${line('DATE')}${line('ASSESSMENT OF ABILITY', S.assess)}${line('REMARK', S.remark)}
    </div>
  </div></div></div>`;
  const re = () => { saveUi(); viewSummary(m); };
  $('#occ').onclick = e => { const b = e.target.closest('[data-o]'); if (b && b.dataset.o !== S.occ) { S.occ = b.dataset.o; setDefaults(); re(); } };
  if ($('#sy')) $('#sy').onchange = e => { S.year = e.target.value; setDefaults(); re(); };
  if ($('#sty')) $('#sty').onchange = e => { S.type = e.target.value; setDefaults(); re(); };
  $('#sfr').onchange = e => { S.from = e.target.value; re(); };
  $('#sto').onchange = e => { S.to = e.target.value; re(); };
  $('#sas').onchange = e => { S.assess = e.target.value.trim().toUpperCase(); re(); };
  $('#srm').onchange = e => { S.remark = e.target.value.trim().toUpperCase(); re(); };
  $('#sPrint').onclick = () => print();
}

/* ================= checks & currency ================= */
const ck = c => ({ done: '', due: '', rn: 1, ru: 'm', grp: 'gen', ...c });
// default checks; the simulator check is for pilots (its Date CX follows the latest practice on the Simulator page)
const defChecks = () => [
  { name: 'AIRCREW MEDICAL', months: 12 }, { name: 'CHECK ABC', months: 6 }, { name: 'DINGHY DRILL', months: 12 },
  { name: 'MAIN LANDING GEAR LOWERING', months: 6 },
  ...(crewRole() === 'pilot' ? [{ name: 'SIMULATOR', months: 12, auto: 'sim' }] : []),
  { name: 'SURVIVAL', months: 36 }, { name: 'DECOMPRESSION CHAMBER', months: 36 }, { name: 'UWET', months: 36 },
].map(ck);
const checksList = () => (Array.isArray(settings.checks) && settings.checks.length ? settings.checks : defChecks());
const GRP = { fly: 'Flying currency', cat: 'Category & standard checks', gen: 'Checks & drills', rq: 'Role qualifications (RQ)' };
// flying currency: fly at least every 28 days (CAT B) or 21 days (CAT C / D); none for CONV or NIL
const flyLimit = () => ({ B: 28, C: 21, D: 21 })[quals().ops] || 0;
function flyItem() {
  const lim = flyLimit(); if (!lim) return null;
  const last = flights.reduce((a, f) => f.date > a ? f.date : a, '');
  let due = ''; if (last) { const [y, mo, d] = last.split('-').map(Number); due = ymd(new Date(y, mo - 1, d + lim)); }
  return { name: 'FLYING CURRENCY', grp: 'fly', done: last, due, months: '', rn: 7, ru: 'd', fly: lim };
}
const allItems = () => { const f = flyItem(); return f ? [f, ...checksList()] : checksList(); };
const grpOf = c => GRP[c.grp] ? c.grp : 'gen';
// category: ops cat B / C / D, CONV (under conversion) or NIL; instructor cat B or C with the instructor type of the crew role
const CATS = { B: 'B', C: 'C', D: 'D', CONV: 'CONV (under conversion)', NIL: 'NIL' };
const INST_T = { pilot: 'QTFI', navigator: 'QNI', fe: 'QFEI', lm: 'QCI', steward: 'QCI' };
const quals = () => settings.quals || {};
const needSetup = () => !DEMO && !quals().setup;
const catLine = () => { const q = quals(); return q.ops ? 'CAT ' + q.ops + (q.inst ? ` · ${q.inst} - ${INST_T[crewRole()]}` : '') : ''; };
// C-130 role qualifications (MB SSR): 6-monthly, yearly, and special RQ (no expiry unless you set months). p pilot, n navigator, f FE, l loadmaster
const RQ_C130 = [['PARA', 6, 'pnfl'], ['HE', 6, 'pnfl'], ['CDS', 6, 'pnfl'], ['SURV/MAROP', 6, 'pnfl'], ['TAC NAV', 6, 'pn'],
  ['MPRT/RHIB', 12, 'pnfl'], ['MPRT/CRRC', 12, 'pnfl'], ['TALO', 12, 'pnfl'], ['HAHO/HALO', 12, 'pnfl'], ['TAC FORM', 12, 'pn'],
  ['CLOUD SEEDING', '', 'pnfl'], ['MINE LAYING', '', 'pnfl']];
const RL = { pilot: 'p', navigator: 'n', fe: 'f', lm: 'l', steward: 's' };
const rqPreset = () => RQ_C130.filter(r => r[2].includes(RL[crewRole()])).map(([name, months]) => ck({ name, months, grp: 'rq' }));
const hasC130 = () => fleet().some(a => /C-?130/i.test(a.type));
// the category items made by Profile setup: [name, applies, months]
function catItems(ops, inst) {
  const on = ['B', 'C', 'D'].includes(ops), b = ops === 'B';
  return [['OPS CAT', on, b ? 12 : 6], ['OPS STD CHECK', on, b ? 6 : 3], ['INST CAT', !!inst, 12], ['INST STD CHECK', !!inst, 6], ['INSTRUMENT RATING', on && crewRole() === 'pilot', b ? 6 : 3]];
}
// Valid for N months: done 14 May 26, 12 months -> due 13 May 27 (the day before the anniversary)
function dueFrom(done, months) {
  if (!done || !months) return '';
  const [y, m, d] = done.split('-').map(Number), t = new Date(y, m - 1 + +months, d);
  if (t.getDate() !== d) t.setDate(0); // 31 Aug + 6 months -> end of Feb
  t.setDate(t.getDate() - 1); return ymd(t);
}
const dueOf = c => c.due || dueFrom(c.done, c.months);
const RU = { d: 'days', w: 'weeks', m: 'months' };
// the day the reminder starts: rn days / weeks / months before the due date (default 1 month)
function remindOf(c, due = dueOf(c)) {
  if (!due) return '';
  const n = +(c.rn ?? 1) || 0, u = c.ru || 'm', [y, m, d] = due.split('-').map(Number);
  if (u === 'm') { const t = new Date(y, m - 1 - n, d); if (t.getDate() !== d) t.setDate(0); return ymd(t); }
  return ymd(new Date(y, m - 1, d - n * (u === 'w' ? 7 : 1)));
}
const remTxt = c => { const n = +(c.rn ?? 1) || 0, u = RU[c.ru || 'm']; return n ? `${n} ${n === 1 ? u.slice(0, -1) : u} before` : 'On the due date'; };
// calendar file (.ics): an all-day event on the due date with an alarm at 09:00 on the reminder day and on the due day
function icsFor(list) {
  const st = x => x.replace(/-/g, ''), esc2 = x => String(x).replace(/[\\,;]/g, m => '\\' + m);
  const ev = list.filter(c => dueOf(c)).map(c => {
    const due = dueOf(c), rem = remindOf(c, due), d = Math.round((parseD(due) - parseD(rem)) / 864e5), nx = new Date(parseD(due)); nx.setDate(nx.getDate() + 1);
    const before = d > 0 ? `BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:${esc2(c.name)} due ${dmy(due)}\r\nTRIGGER:-P${d - 1}DT15H\r\nEND:VALARM\r\n` : '';
    return `BEGIN:VEVENT\r\nUID:avtr-${st(due)}-${c.name.replace(/[^A-Z0-9]/gi, '')}@avtr-logbook\r\nDTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}\r\nDTSTART;VALUE=DATE:${st(due)}\r\nDTEND;VALUE=DATE:${st(ymd(nx))}\r\nSUMMARY:DUE: ${esc2(c.name)}\r\nDESCRIPTION:${esc2(c.name)} done ${dmy(c.done)} · due ${dmy(due)}. From AVTR Logbook.\r\n${before}BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:${esc2(c.name)} due today\r\nTRIGGER:PT9H\r\nEND:VALARM\r\nEND:VEVENT\r\n`;
  });
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//AVTR Logbook//Checks//EN\r\nCALSCALE:GREGORIAN\r\n${ev.join('')}END:VCALENDAR\r\n`;
}
function downloadIcs(list, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([icsFor(list)], { type: 'text/calendar' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function checkState(c) {
  const due = dueOf(c);
  if (!due) return c.done && !+c.months ? { cls: 'ok', txt: 'Qualified · no expiry', days: 1e6 } : { cls: 'none', txt: 'Not entered', days: Infinity };
  const days = Math.round((parseD(due) - parseD(today())) / 864e5);
  if (days < 0) return { cls: 'over', txt: `Overdue ${-days} day${days === -1 ? '' : 's'}`, days };
  if (days === 0) return { cls: 'soon', txt: 'Due today', days };
  if (today() >= remindOf(c, due)) return { cls: 'soon', txt: `${days} day${days === 1 ? '' : 's'} left`, days };
  const mo = Math.floor(days / 30.44);
  return { cls: 'ok', txt: mo >= 1 ? `${mo} month${mo === 1 ? '' : 's'} left` : `${days} days left`, days };
}
const dmy = v => v ? `${v.slice(8)}/${v.slice(5, 7)}/${v.slice(2, 4)}` : '–';
async function saveChecks(list) { const ns = { ...settings, checks: list }; await store.saveSettings(ns); settings = ns; writeCache(); }
function viewChecks(m) {
  const fi = flyItem(), all = (fi ? [{ c: fi, i: -1, s: checkState(fi) }] : []).concat(checksList().map((c, i) => ({ c, i, s: checkState(c) }))), cs = curSummary(), q = quals();
  const tapAttr = i => i < 0 ? 'data-fly="1"' : `data-i="${i}"`;
  const flyNote = fi ? `CAT ${esc(q.ops)}: fly at least every ${fi.fly} days. ${fi.done ? 'Last flight ' + dmy(fi.done) + '.' : 'No flight logged yet.'} Each flight you log resets it.` : '';
  const card = ({ c, i, s }) => `<button type="button" class="curcard ${s.cls}" ${tapAttr(i)}>
      <span class="cc-top"><b>${esc(c.name)}</b><span class="cktxt ${s.cls}">${s.txt}</span></span>
      <span class="cc-due"><small>DUE</small>${dueOf(c) ? dLabel(dueOf(c)) : c.done && !+c.months ? 'No expiry' : 'Not entered'}</span>
      <span class="cc-bar"><i style="width:${barPct(c)}%"></i></span>
      <span class="cc-foot"><span>Done ${dmy(c.done)}${c.auto === 'sim' ? ' · from Simulator' : ''}${docsOf(c).length ? ' · 📎 ' + docsOf(c).length : ''}</span><span>${dueOf(c) ? '🔔 ' + remTxt(c).toLowerCase() : 'Tap to set up'}</span></span>
    </button>`;
  const sec = g => {
    const l = all.filter(x => grpOf(x.c) === g).sort((x, y) => x.s.days - y.s.days);
    let extra = '';
    if (g === 'fly') { if (!l.length) return ''; extra = `<p class="hint">${flyNote}</p>`; }
    if (g === 'cat') extra = `<div class="catline"><span><small>CATEGORY</small><b>${esc(catLine() || 'Not set')}</b></span><a class="btn ghost" href="#setup">Edit category</a></div>`;
    if (g === 'rq') extra = `${l.length ? '' : '<p class="hint">No RQ selected. When you get an RQ, tap Select RQ and tick it.</p>'}${rqPreset().length ? '<div class="btns" style="margin-bottom:10px"><button class="btn ghost" type="button" data-rqsel>Select RQ</button></div>' : ''}`;
    return `<section class="cursec"><div class="head" style="margin:18px 0 8px"><h2 style="margin:0">${GRP[g]}</h2>${g === 'fly' ? '' : `<button class="btn ghost" type="button" data-new="${g}">+ Add${g === 'rq' ? ' own RQ' : ''}</button>`}</div>
      ${extra}${l.length ? `<div class="curgrid">${l.map(card).join('')}</div>` : g === 'rq' ? '' : '<div class="empty">Nothing here yet.</div>'}</section>`;
  };
  // ---- at a glance: rings + one compact row per item (tap a row to open it) ----
  const view = ui.ckView || 'list', flt = ui.ckF || 'all';
  const FL = { all: 'All', over: 'Overdue', soon: 'Due soon', cat: 'Cat & std cx', gen: 'Checks', rq: 'RQ' };
  const pass = x => flt === 'all' || (['over', 'soon'].includes(flt) ? x.s.cls === flt : grpOf(x.c) === flt);
  const nOk = all.filter(x => x.s.cls === 'ok').length, nSet = all.filter(x => x.s.cls !== 'none').length;
  const now = new Date(), ago = d => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - d)), fl = sorted();
  const per = (lbl, from) => { const l = fl.filter(f => f.date >= from), t = sumOf(l); return { lbl, h: t.t, n: l.length }; };
  const fs = fi ? checkState(fi) : null, flyPct = fi && fi.due ? Math.max(0, Math.min(1, fs.days / fi.fly)) : 0;
  const flyCol = fs ? ({ over: 'var(--red)', soon: '#e8a317', ok: '#22a35a' })[fs.cls] || 'transparent' : 'transparent';
  const flyRing = `<svg viewBox="0 0 100 100" class="ringsvg"><circle cx="50" cy="50" r="42" class="rtrack"/>${flyPct ? `<circle cx="50" cy="50" r="42" stroke="${flyCol}" stroke-dasharray="${2 * Math.PI * 42 * flyPct} ${2 * Math.PI * 42}"/>` : ''}</svg>`;
  const flyIn = !fi ? '<b class="num">–</b><span>no limit</span>' : !fi.due ? '<b class="num">–</b><span>no flight</span>' : fs.days < 0 ? `<b class="num" style="color:var(--red)">${-fs.days}</b><span>days over</span>` : `<b class="num">${fs.days}</b><span>days left</span>`;
  const P = [per('28 days', ago(28)), per('90 days', ago(90)), per('12 months', ymd(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())))];
  const C = 2 * Math.PI * 42, seg = (n, off, col) => n ? `<circle cx="50" cy="50" r="42" stroke="${col}" stroke-dasharray="${C * n / all.length} ${C}" stroke-dashoffset="${-C * off / all.length}"/>` : '';
  const donut = `<svg viewBox="0 0 100 100" class="ringsvg"><circle cx="50" cy="50" r="42" class="rtrack"/>${seg(cs.over, 0, 'var(--red)')}${seg(cs.soon, cs.over, '#e8a317')}${seg(nOk, cs.over + cs.soon, '#22a35a')}</svg>`;
  const left = x => { const d = x.s.days; return x.s.cls === 'none' ? 'Not entered' : d >= 1e6 ? 'No expiry' : d < 0 ? `${-d} day${d === -1 ? '' : 's'} over` : `${d} day${d === 1 ? '' : 's'} left`; };
  const remain = c => { const due = dueOf(c); if (!due) return c.done ? 100 : 0; if (!c.done) { const d = Math.round((parseD(due) - parseD(today())) / 864e5); return d < 0 ? 0 : Math.min(100, d / ((+c.months || 12) * 30.44) * 100); } return 100 - barPct(c); };
  const row = x => `<button type="button" class="rrow ${x.s.cls}" ${tapAttr(x.i)}><span class="rtop"><i class="ckdot ${x.s.cls}"></i><b>${esc(x.c.name)}</b><span class="rleft">${left(x)}</span><span class="rdue">${dueOf(x.c) ? dmy(dueOf(x.c)) : x.c.done && !+x.c.months ? 'QUAL' : '–'}${docsOf(x.c).length ? ' 📎' : ''}</span></span><span class="rbar"><i style="width:${remain(x.c).toFixed(0)}%"></i></span></button>`;
  const panel = g => { const l = all.filter(x => grpOf(x.c) === g && pass(x)).sort((x, y) => x.s.days - y.s.days); if (!l.length && flt !== 'all' && flt !== g) return '';
    if (g === 'fly' && !l.length) return '';
    return `<div class="rpanel"><div class="rph"><span>${GRP[g].toUpperCase()}</span>${g === 'cat' ? `<a href="#setup">${esc(catLine() || 'Set category')}</a>` : ''}${g === 'rq' && rqPreset().length ? '<button type="button" class="linkbtn" data-rqsel>Select RQ</button>' : ''}${g === 'fly' ? '' : `<button type="button" class="rpadd" data-new="${g}" aria-label="Add to ${GRP[g]}">+</button>`}</div>
      ${l.map(row).join('') || `<p class="hint" style="margin:6px 0">${g === 'rq' ? 'No RQ selected. When you get an RQ, tap Select RQ and tick it.' : 'Nothing here yet. Tap +.'}</p>`}${g === 'fly' ? `<p class="hint" style="margin:2px 0 6px">${flyNote}</p>` : ''}</div>`; };
  m.innerHTML = `<div class="head"><h1>Currency</h1><button class="btn ghost" type="button" id="ckView">${view === 'list' ? 'Cards view' : 'List view'}</button></div>
  <div class="glance">
    <div class="ring"><em class="rt">CHECKS</em><div class="rwrap">${donut}<div class="rin"><b class="num">${nOk}<small>/${all.length}</small></b><span>current</span></div></div><em>${cs.over ? `<i class="ckdot over"></i>${cs.over} overdue` : cs.soon ? `<i class="ckdot soon"></i>${cs.soon} due soon` : nSet ? '<i class="ckdot ok"></i>All current' : 'Not set up'}</em></div>
    <div class="ring"><em class="rt">FLYING</em><div class="rwrap">${flyRing}<div class="rin">${flyIn}</div></div><em>${fi ? `CAT ${esc(q.ops)} · every ${fi.fly} days` : q.ops ? `CAT ${esc(q.ops)} · no limit` : 'Set your CAT'}</em></div>
    <div class="ghrs"><em class="rt">HOURS FLOWN</em>${P.map(x => `<div><span>${x.lbl}</span><b class="num">${h1(x.h)}</b><small>${x.n} sortie${x.n === 1 ? '' : 's'}</small></div>`).join('')}</div>
  </div>
  <div class="chips ckf">${Object.entries(FL).map(([k, l]) => `<button type="button" class="chip ${flt === k ? 'on' : ''}" data-f="${k}">${l}${k === 'over' && cs.over ? ' ' + cs.over : k === 'soon' && cs.soon ? ' ' + cs.soon : ''}</button>`).join('')}</div>
  ${view === 'list' ? ['fly', 'cat', 'gen', 'rq'].map(panel).join('') || '<div class="empty">Nothing in this filter.</div>'
    : `<div class="cursum">
    <div class="${cs.over ? 'over' : ''}"><b class="num">${cs.over}</b><span>Overdue</span></div>
    <div class="${cs.soon ? 'soon' : ''}"><b class="num">${cs.soon}</b><span>Due soon</span></div>
    <div class="ok"><b class="num">${nOk}</b><span>Current</span></div>
  </div>${['fly', 'cat', 'gen', 'rq'].map(sec).join('')}`}
  <p class="hint" style="margin:10px 2px 16px">Tap an item to update it, attach its PDF, or set its reminder.${q.ops ? '' : ' Set your category in <a href="#setup">Profile setup</a>.'}</p>
  <div class="card" id="pushCard" style="margin-bottom:14px"></div>
  <div class="btns"><button class="btn ghost" type="button" id="ckIcsAll">Add all to calendar</button></div>`;
  $('#ckView').onclick = () => { ui.ckView = view === 'list' ? 'cards' : 'list'; saveUi(); viewChecks(m); };
  $$('[data-f]', m).forEach(b => b.onclick = () => { ui.ckF = b.dataset.f; saveUi(); viewChecks(m); });
  $$('.rrow[data-i]', m).forEach(b => b.onclick = () => editCheck(+b.dataset.i, m));
  $$('[data-fly]', m).forEach(b => b.onclick = () => go('add'));
  $$('[data-rqsel]', m).forEach(b => b.onclick = () => selectRq(m));
  pushCard();
  $$('.curcard[data-i]', m).forEach(b => b.onclick = () => editCheck(+b.dataset.i, m));
  $$('[data-new]', m).forEach(b => b.onclick = () => editCheck(-1, m, b.dataset.new));
  $('#ckIcsAll').onclick = () => { const l = checksList().filter(c => c.name && dueOf(c)); if (!l.length) return toast('Enter the Date CX first'); downloadIcs(l, 'avtr-checks.ics'); };
}
// how much of the validity period is used up (for the bar)
function barPct(c) { const due = dueOf(c); if (!c.done || !due) return 0; const t = parseD(due) - parseD(c.done), u = parseD(today()) - parseD(c.done); return Math.max(0, Math.min(100, Math.round(u / t * 100))); }
/* documents on a check (cat form, certificate …): private Storage bucket "docs", folder = user id */
const DOC_MAX = 10 * 1024 * 1024;
const docsOf = c => Array.isArray(c.files) ? c.files : [];
async function uploadDoc(file) {
  if (DEMO || !sb) throw new Error('Sign in to save documents');
  if (!canWrite()) throw new Error(READONLY_MSG);
  if (!/^(application\/pdf|image\/)/.test(file.type || '') && !/\.pdf$/i.test(file.name)) throw new Error(file.name + ': PDF or photo only');
  if (file.size > DOC_MAX) throw new Error(file.name + ' is over 10 MB');
  const ext = ((file.name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || 'pdf').toLowerCase();
  const path = `${user.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from('docs').upload(path, file, { contentType: file.type || 'application/pdf' });
  if (error) throw error;
  return { path, name: file.name.slice(0, 120), size: file.size, at: today() };
}
async function openDoc(f) {
  const w = open('', '_blank'); // opened before the await, so the phone does not block it as a pop-up
  const { data, error } = await sb.storage.from('docs').createSignedUrl(f.path, 600);
  if (error) { if (w) w.close(); throw error; }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}
async function removeDocs(l) { const p = l.map(f => f.path).filter(Boolean); if (p.length && sb && !DEMO) { const { error } = await sb.storage.from('docs').remove(p); if (error) throw error; } }
function editCheck(i, m, grp = 'gen') {
  const all = checksList().map(c => ({ ...c })), isNew = i < 0, c = isNew ? { name: '', months: grp === 'rq' ? 6 : 12, done: '', due: '', rn: 1, ru: 'm', grp } : all[i];
  const d = document.createElement('dialog'); d.className = 'sheet-d'; document.body.appendChild(d);
  const draw = () => {
    const s = checkState(c), due = dueOf(c);
    d.innerHTML = `<form method="dialog" class="ckform"><div class="head" style="margin:0 0 8px"><h2 style="margin:0">${isNew ? 'Add check' : esc(c.name)}</h2><button type="button" class="chip" data-x aria-label="Close">✕</button></div>
      <label for="ekn">Subject</label><input id="ekn" value="${esc(c.name)}" placeholder="E.G. AIRCREW MEDICAL" required>
      <div class="row"><div><label for="ekdBtn">Date CX (done)</label>${dateField('ekd', c.done)}</div><div><label for="ekm">Valid (months)</label><input id="ekm" type="number" inputmode="numeric" min="1" max="120" value="${esc(c.months || '')}" placeholder="No expiry"></div></div>
      <label for="ekg">Group</label><select id="ekg">${Object.entries(GRP).filter(([k]) => k !== 'fly').map(([k, l]) => `<option value="${k}" ${grpOf(c) === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${c.auto === 'sim' ? '<p class="hint" style="margin:4px 0 0">Date CX follows your latest practice on the Simulator page.</p>' : ''}
      <label for="ekvBtn">Date due</label>${dateField('ekv', due)}
      <p class="hint" style="margin:4px 0 10px">Worked out from Date CX and months valid. Change it if your unit gives a different date. Leave months empty for a qualification with no expiry.</p>
      <label for="ekr">Remind me</label><div class="ckremin"><input id="ekr" type="number" inputmode="numeric" min="0" max="365" value="${esc(c.rn ?? 1)}"><select id="eku" aria-label="Unit">${Object.entries(RU).map(([k, l]) => `<option value="${k}" ${(c.ru || 'm') === k ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="hint">before due</span></div>
      <label>Documents (PDF or photo)</label><div id="ekdocs" class="docs"></div>
      <p style="margin:12px 0" id="ekst"></p>
      <div class="btns"><button class="btn" type="submit">Save</button><button type="button" class="btn ghost" data-ics>Add to calendar</button>${isNew ? '' : '<button type="button" class="btn danger" data-del>Delete</button>'}</div></form>`;
    refresh();
    $('#ekd', d).onchange = e => { c.done = e.target.value; c.due = ''; refresh(); };
    $('#ekv', d).onchange = e => { if (busy) return; c.due = e.target.value === dueFrom(c.done, c.months) ? '' : e.target.value; refresh(); };
    $('#ekm', d).oninput = e => { c.months = +e.target.value || ''; c.due = ''; refresh(); };
    $('#ekr', d).oninput = e => { c.rn = Math.max(0, +e.target.value || 0); refresh(); };
    $('#eku', d).onchange = e => { c.ru = e.target.value; refresh(); };
    $('#ekg', d).onchange = e => { c.grp = e.target.value; };
    drawDocs();
  };
  // documents are saved straight away (only the file list of this check; other edits wait for Save)
  const saveDocs = async () => { const base = checksList().map(x => ({ ...x })); base[i].files = docsOf(c); await saveChecks(base); };
  const drawDocs = () => {
    const el = $('#ekdocs', d), l = docsOf(c);
    el.innerHTML = l.map((f, k) => `<div class="docrow"><button type="button" class="doclink" data-open="${k}">📄 <span>${esc(f.name)}</span></button><small class="hint">${dmy(f.at)} · ${f.size < 1048576 ? Math.max(1, Math.round(f.size / 1024)) + ' KB' : (f.size / 1048576).toFixed(1) + ' MB'}</small><button type="button" class="chip" data-rmdoc="${k}" aria-label="Remove ${esc(f.name)}">✕</button></div>`).join('')
      + (isNew ? '<p class="hint" style="margin:4px 0">Save the check first, then attach the PDF.</p>' : `<label class="btn ghost" for="ekfile">+ Attach PDF</label><input type="file" id="ekfile" accept="application/pdf,image/*" multiple hidden><p class="hint" style="margin:4px 0">E.g. the cat form, std check form or certificate. Up to 10 MB each.</p>`);
    const fi = $('#ekfile', el); if (!fi) return;
    fi.onchange = async () => {
      const files = [...fi.files]; if (!files.length) return;
      el.querySelector('label.btn').textContent = 'Uploading…';
      let n = 0;
      for (const f of files) { try { c.files = [...docsOf(c), await uploadDoc(f)]; n++; } catch (err) { toast(errMsg(err)); } }
      if (n) { try { await saveDocs(); toast(n === 1 ? 'Document saved ✓' : n + ' documents saved ✓'); } catch (err) { toast('Failed: ' + errMsg(err)); } }
      drawDocs();
    };
  };
  // update only the due date and the status line, so a field being typed in is never replaced
  let busy = false;
  const refresh = () => {
    const due = dueOf(c), s = checkState(c), v = $('#ekv', d);
    if (v.value !== due) { busy = true; v.value = due; $('#ekvBtn span', d).textContent = dLabel(due); busy = false; }
    $('#ekst', d).innerHTML = `<span class="cktxt ${s.cls}">${s.txt}</span>${due ? ` <span class="hint">· reminder on ${dmy(remindOf(c))}</span>` : ''}`;
    const ics = $('[data-ics]', d); if (ics) ics.hidden = !due;
  };
  const keep = () => { const n = $('#ekn', d); if (n) c.name = n.value.trim().toUpperCase(); };
  const close = () => { d.close(); d.remove(); };
  d.onclick = async e => {
    if (e.target === d || e.target.closest('[data-x]')) return close();
    if (e.target.closest('[data-ics]')) { keep(); downloadIcs([c], (c.name || 'check').replace(/[^A-Z0-9]+/gi, '-').toLowerCase() + '-due.ics'); }
    const od = e.target.closest('[data-open]'); if (od) openDoc(docsOf(c)[+od.dataset.open]).catch(err => toast('Could not open: ' + errMsg(err)));
    const rd = e.target.closest('[data-rmdoc]');
    if (rd) { const f = docsOf(c)[+rd.dataset.rmdoc]; if (!confirm(`Remove ${f.name}?`)) return; try { await removeDocs([f]); c.files = docsOf(c).filter(x => x !== f); await saveDocs(); toast('Removed'); } catch (err) { toast('Failed: ' + errMsg(err)); } drawDocs(); }
    if (e.target.closest('[data-del]')) { if (!confirm(`Delete ${c.name}?`)) return; all.splice(i, 1); try { await saveChecks(all); removeDocs(docsOf(c)).catch(() => {}); close(); toast('Deleted'); viewChecks(m); } catch (err) { toast('Failed: ' + errMsg(err)); } }
  };
  d.onsubmit = async e => {
    e.preventDefault(); keep(); if (!c.name) return toast('Enter the subject');
    const clean = { name: c.name, months: +c.months || '', done: c.done || '', due: c.due || '', rn: +(c.rn ?? 1) || 0, ru: c.ru || 'm', grp: grpOf(c) }; if (c.auto) clean.auto = c.auto; if (docsOf(c).length) clean.files = docsOf(c);
    if (isNew) all.push(clean); else all[i] = clean;
    try { await saveChecks(all); close(); toast('Saved'); viewChecks(m); } catch (err) { toast('Failed: ' + errMsg(err)); }
  };
  d.addEventListener('cancel', () => setTimeout(() => d.remove(), 0));
  draw(); d.showModal();
}

/* ---- phone notifications (Web Push from the push-reminders function, every day 09:00 Malaysia time) ---- */
const PUSH_FN = () => CFG.supabaseUrl + '/functions/v1/push-reminders';
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushFn(action) {
  const { data } = await sb.auth.getSession();
  const r = await fetch(PUSH_FN(), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.supabaseKey, Authorization: 'Bearer ' + (data.session?.access_token || CFG.supabaseKey) }, body: JSON.stringify({ action }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j;
}
async function currentSub() { if (!pushOK()) return null; const reg = await navigator.serviceWorker.getRegistration(); return reg ? reg.pushManager.getSubscription() : null; }
async function pushCard() {
  const el = $('#pushCard'); if (!el) return;
  const head = '<h2>Phone notifications</h2>';
  if (DEMO) { el.innerHTML = head + '<p class="hint">Sign in to get reminders on your phone.</p>'; return; }
  if (isIOS() && !standalone()) { el.innerHTML = head + '<p>On iPhone, notifications work only from the app on your Home Screen.</p><p class="hint">In Safari tap <b>Share</b> → <b>Add to Home Screen</b>, open AVTR Logbook from the new icon, then come back to this page.</p>'; return; }
  if (!pushOK()) { el.innerHTML = head + '<p class="hint">This browser cannot show notifications. Use the Home Screen app on your phone, or Chrome.</p>'; return; }
  const sub = await currentSub().catch(() => null), perm = Notification.permission;
  if (perm === 'denied') { el.innerHTML = head + '<p>Notifications are blocked for this app.</p><p class="hint">Turn them on in your phone settings (iPhone: Settings → Notifications → AVTR Logbook), then reopen the app.</p>'; return; }
  el.innerHTML = head + (sub
    ? '<p><b class="cktxt ok">On for this phone.</b> Every morning at 09:00 you get a notification on each check\'s reminder day, on the due date, and if it goes overdue.</p><div class="btns"><button class="btn ghost" type="button" id="pTest">Send a test</button><button class="btn ghost" type="button" id="pOff">Turn off on this phone</button></div>'
    : '<p>Get a notification on this phone when a check is coming due, even when the app is closed. You choose how early under <b>Remind me</b>.</p><div class="btns"><button class="btn" type="button" id="pOn">Turn on notifications</button></div>');
  const on = $('#pOn', el), test = $('#pTest', el), off = $('#pOff', el);
  if (on) on.onclick = async () => {
    on.disabled = true;
    try {
      if (await Notification.requestPermission() !== 'granted') { toast('Notifications not allowed'); return pushCard(); }
      const reg = await navigator.serviceWorker.ready, { publicKey } = await pushFn('key');
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(publicKey) });
      const { error } = await sb.from('push_subs').upsert({ endpoint: s.endpoint, sub: s.toJSON(), user_id: user.id }); if (error) throw error;
      if (!(Array.isArray(settings.checks) && settings.checks.length)) { const ns = { ...settings, checks: checksList() }; await store.saveSettings(ns); settings = ns; writeCache(); }
      await pushFn('test').catch(() => {}); toast('Notifications on ✓');
    } catch (err) { toast('Could not turn on: ' + errMsg(err)); }
    pushCard();
  };
  if (test) test.onclick = async () => { test.disabled = true; try { const r = await pushFn('test'); toast(r.sent ? 'Test sent' : 'No phone found. Turn notifications off and on again.'); } catch (err) { toast('Failed: ' + errMsg(err)); } test.disabled = false; };
  if (off) off.onclick = async () => { try { await sb.from('push_subs').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); toast('Notifications off on this phone'); } catch (err) { toast('Failed: ' + errMsg(err)); } pushCard(); };
}

/* ================= licence, credits, admin ================= */
function trialBanner() {
  if (DEMO || !acct || licensed()) return '';
  const left = trialLeft();
  return canWrite()
    ? `<a class="trialbar" href="#licence"><b>Free trial · ${left} day${left === 1 ? '' : 's'} left</b><span>Buy AVTR Logbook (${PRICES.app}) and enter your code →</span></a>`
    : `<a class="trialbar over" href="#licence"><b>Free trial ended · logbook is read-only</b><span>Your flights are safe. Enter your activation code to keep logging →</span></a>`;
}
const creditsLine = () => DEMO ? 'Demo mode' : isAdmin() ? 'Unlimited (admin)' : `${acct?.scan_credits ?? 0} page${acct?.scan_credits === 1 ? '' : 's'}`;
function viewLicence(m) {
  const lic = licensed(), left = trialLeft();
  m.innerHTML = `<div class="head"><h1>Licence &amp; credits</h1></div>
  <div class="stack">
    <div class="card"><h2>Licence</h2>
      ${DEMO ? '<p>Demo mode. Sign in to start your 14-day free trial.</p>'
        : lic ? `<p><b class="cktxt ok">Full licence</b>${acct.licensed_at ? ` <span class="hint">· activated ${dLabel(acct.licensed_at.slice(0, 10))}</span>` : ''}</p><p class="hint">Thank you for supporting AVTR Logbook. All features, all future updates.</p>`
        : canWrite() ? `<p><b class="cktxt soon">Free trial · ${left} day${left === 1 ? '' : 's'} left</b> <span class="hint">(ends ${dLabel(acct.trial_ends.slice(0, 10))})</span></p><p class="hint">Everything works during the trial. After it ends your logbook stays readable and printable, but adding flights needs a licence.</p>`
        : `<p><b class="cktxt over">Trial ended</b></p><p class="hint">Your flights are safe and you can still read, print and export them. Enter your activation code to add flights again.</p>`}
    </div>
    <div class="card"><h2>Scan credits</h2>
      <p><b class="num" style="font-size:28px">${creditsLine()}</b></p>
      <p class="hint">Scanning old logbook pages with AI uses 1 credit per page photo (1 per 40 rows for a CSV in another layout). A failed scan gives the credit back. Your app's own CSV format imports free.</p>
    </div>
    ${DEMO ? '' : `<form class="card" id="redeemF"><h2>Enter a code</h2>
      <p class="hint">An activation code (AVTR-…) unlocks the app; a scan code (SCAN-…) adds pages.</p>
      <div class="row"><div><label for="rcode">Code</label><input id="rcode" placeholder="AVTR-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" required></div></div>
      <button class="btn" id="rbtn">Redeem</button></form>`}
    <div class="card"><h2>How to buy</h2>
      <table class="pricet"><tr><td>AVTR Logbook licence</td><td><b>${PRICES.app}</b></td></tr>
      ${PRICES.scan.map(([rm, n]) => `<tr><td>Scan pack · ${n} pages</td><td><b>${rm}</b></td></tr>`).join('')}</table>
      <ol class="steps"><li>Order at <a href="${SHOP}" target="_blank" rel="noopener">avtrcrew.com</a> and pay by bank transfer or DuitNow QR.</li><li>Upload your receipt with the order.</li><li>Your code is sent to you on WhatsApp once the payment is checked.</li><li>Enter it above.</li></ol>
      <a class="btn" href="${SHOP}" target="_blank" rel="noopener">Go to avtrcrew.com</a>
    </div>
  </div>`;
  const f = $('#redeemF'); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault(); const b = $('#rbtn'); b.disabled = true;
    try {
      const { data, error } = await sb.rpc('redeem_code', { p_code: $('#rcode').value });
      if (error) throw error;
      const E = { invalid: 'That code is not valid. Check it and try again.', used: 'That code has already been used.', yours: 'You have already used this code.', too_many: 'Too many wrong codes. Try again in an hour.', signin: 'Please sign in again.' };
      if (!data.ok) { toast(E[data.error] || 'Code not accepted'); b.disabled = false; return; }
      await loadAcct(); toast(data.kind === 'app' ? 'AVTR Logbook activated ✓ Thank you!' : `${data.pages} scan pages added ✓`); shell(); render();
    } catch (err) { toast('Failed: ' + errMsg(err)); b.disabled = false; }
  };
}
async function viewAdmin(m) {
  if (!isAdmin()) { m.innerHTML = '<div class="empty">Admins only.</div>'; return; }
  m.innerHTML = `<div class="head"><h1>Admin</h1></div>
  <form class="card" id="mkF" style="margin-bottom:14px"><h2>Make codes</h2>
    <p class="hint">After you check a buyer's receipt on avtrcrew.com, make a code here and send it to them on WhatsApp. Each code works once.</p>
    <div class="row">
      <div><label for="mkKind">Type</label><select id="mkKind"><option value="app">App licence (${PRICES.app})</option>${PRICES.scan.map(([rm, n]) => `<option value="scan:${n}">Scan pack · ${n} pages (${rm})</option>`).join('')}<option value="scan:0">Scan pages · other amount</option></select></div>
      <div id="mkPw" hidden><label for="mkPages">Pages</label><input id="mkPages" type="number" min="1" max="1000" inputmode="numeric" value="10"></div>
      <div><label for="mkN">How many codes</label><input id="mkN" type="number" min="1" max="50" value="1" inputmode="numeric"></div>
    </div>
    <label for="mkNote">Note (buyer name or order no.)</label><input id="mkNote" placeholder="E.G. AV-7KQ2M · CAPT AHMAD">
    <button class="btn" style="margin-top:12px" id="mkBtn">Make code</button>
    <div id="mkOut"></div></form>
  <div id="adm"><div class="empty">Loading…</div></div>`;
  const kind = $('#mkKind'); kind.onchange = () => { $('#mkPw').hidden = kind.value !== 'scan:0'; };
  const load = async () => {
    const [{ data, error }, cost] = await Promise.all([sb.rpc('admin_overview'), sb.rpc('admin_scan_cost')]);
    if (error) { $('#adm').innerHTML = `<div class="empty">${esc(errMsg(error))}</div>`; return; }
    const users = data.users || [], codes = data.codes || [], c = cost.data || {};
    const usd = (c.tokens_in || 0) / 1e6 * 4 + (c.tokens_out || 0) / 1e6 * 20;
    const paid = users.filter(u => u.licensed_at && !u.admin).length, trial = users.filter(u => !u.licensed_at && new Date(u.trial_ends) > new Date()).length;
    $('#adm').innerHTML = `<div class="kpis" style="margin-bottom:14px">
        <div class="kpi hero"><b class="num">${paid}</b><span>Paid users</span></div><div class="kpi"><b class="num">${trial}</b><span>On trial</span></div>
        <div class="kpi"><b class="num">${users.length}</b><span>All accounts</span></div><div class="kpi"><b class="num">${c.pages || 0}</b><span>Pages scanned</span></div></div>
      <div class="card" style="margin-bottom:14px"><h2>AI scan cost</h2><p>${c.scans || 0} scans · ${c.pages || 0} pages · about <b>USD ${usd.toFixed(2)}</b>${c.pages ? ` · <b>USD ${(usd / c.pages).toFixed(3)}</b> a page` : ''}</p><p class="hint">Worked out from the tokens used, at USD 4 per million in and USD 20 per million out. Check the exact bill at console.anthropic.com → Usage.</p></div>
      <div class="card" style="margin-bottom:14px"><h2>Codes</h2><div class="scroll"><table class="simtbl"><thead><tr><th>Code</th><th>Type</th><th>Note</th><th>Made</th><th>Used by</th><th></th></tr></thead><tbody>
        ${codes.map(x => `<tr><td class="num">${esc(x.code)}</td><td>${x.kind === 'app' ? 'Licence' : x.pages + ' pages'}</td><td class="l">${esc(x.note || '')}</td><td>${dmy(x.created_at.slice(0, 10))}</td><td>${x.used_by ? esc(x.used_by) + ' · ' + dmy(x.used_at.slice(0, 10)) : '<span class="cktxt ok">Unused</span>'}</td><td>${x.used_by ? '' : `<button type="button" class="chip" data-copy="${esc(x.code)}">Copy</button>`}</td></tr>`).join('') || '<tr><td colspan="6">No codes yet.</td></tr>'}
      </tbody></table></div></div>
      <div class="card"><h2>Accounts</h2><div class="scroll"><table class="simtbl"><thead><tr><th class="l">Email</th><th>Joined</th><th>Status</th><th>Credits</th><th>Flights</th><th>Pages scanned</th></tr></thead><tbody>
        ${users.map(u => `<tr><td class="l">${esc(u.email || '')}${u.admin ? ' <span class="tag">admin</span>' : ''}</td><td>${dmy(u.created_at.slice(0, 10))}</td><td>${u.licensed_at ? '<span class="cktxt ok">Licensed</span>' : new Date(u.trial_ends) > new Date() ? `<span class="cktxt soon">Trial to ${dmy(u.trial_ends.slice(0, 10))}</span>` : '<span class="cktxt over">Trial ended</span>'}</td><td>${u.admin ? '∞' : u.credits}</td><td>${u.flights}</td><td>${u.pages}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  };
  m.onclick = e => { const b = e.target.closest('[data-copy]'); if (b) copyText(b.dataset.copy); };
  $('#mkF').onsubmit = async e => {
    e.preventDefault(); const [k, n] = kind.value.split(':'), pages = k === 'scan' ? (+n || +$('#mkPages').value) : 0, btn = $('#mkBtn'); btn.disabled = true;
    try {
      const { data, error } = await sb.rpc('admin_make_codes', { p_kind: k, p_pages: pages, p_count: +$('#mkN').value || 1, p_note: $('#mkNote').value });
      if (error) throw error;
      const label = k === 'app' ? 'AVTR Logbook licence' : `${pages} scan pages`;
      const msg = `Thank you for your purchase! Your ${label} code:\n${data.join('\n')}\n\nOpen AVTR Logbook → menu → Licence & credits → Enter a code.`;
      $('#mkOut').innerHTML = `<div class="codebox"><pre>${esc(data.join('\n'))}</pre><div class="btns"><button type="button" class="btn ghost" data-copy="${esc(data.join('\n'))}">Copy code</button><button type="button" class="btn ghost" data-copy="${esc(msg)}">Copy WhatsApp message</button></div></div>`;
      $('#mkNote').value = ''; load();
    } catch (err) { toast('Failed: ' + errMsg(err)); }
    btn.disabled = false;
  };
  load();
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch (e) { prompt('Copy this:', t); } }

/* ================= simulator practices (Section 7) ================= */
const simsList = () => (Array.isArray(settings.sims) ? settings.sims : []).slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
async function saveSims(list) {
  const ns = { ...settings, sims: list }, cl = checksList().map(c => ({ ...c }));
  if (simSync(cl, list)) ns.checks = cl;
  await store.saveSettings(ns); settings = ns; writeCache();
}
// a new practice renews the simulator check: its Date CX is the latest practice
function simSync(cl, sims = settings.sims || []) {
  const last = sims.reduce((a, x) => x.date > a ? x.date : a, ''), sc = cl.find(c => c.auto === 'sim');
  if (!sc || !last || last <= (sc.done || '')) return false;
  sc.done = last; sc.due = ''; return true;
}
function viewSim(m) {
  const all = simsList(), ed = ui.simEdit ? all.find(x => x.id === ui.simEdit) : null;
  const last = all[all.length - 1] || {}, tot = l => l.reduce((a, x) => [a[0] + (+x.p1 || 0), a[1] + (+x.p2 || 0)], [0, 0]);
  const T = tot(all), byType = {}; all.forEach(x => { const k = x.type || '–'; byType[k] = (byType[k] || 0) + (+x.p1 || 0) + (+x.p2 || 0); });
  const types = [...new Set([...fleet().map(a => a.type), ...all.map(x => x.type)].filter(Boolean))];
  const remarks = [...new Set(all.slice().reverse().map(x => x.remarks).filter(Boolean))].slice(0, 3);
  const v = ed || { date: ui.simDate || today(), type: last.type || types[0] || '', duty: '', p1: '', p2: '', remarks: '' };
  const years = {}; all.forEach(x => (years[x.date.slice(0, 4)] = years[x.date.slice(0, 4)] || []).push(x));
  m.innerHTML = `<div class="printzone"><div class="head"><h1>Simulator</h1><button class="btn ghost noprint" type="button" id="simPrint">Print Section 7</button></div>
  <div class="kpis noprint" style="margin-bottom:14px">
    <div class="kpi hero"><b class="num">${h1(T[0] + T[1])}</b><span>Simulator hours</span></div>
    <div class="kpi"><b class="num">${all.length}</b><span>Practices</span></div>
    <div class="kpi"><b class="num">${h1(T[0])}</b><span>1st Pilot</span></div>
    <div class="kpi"><b class="num">${h1(T[1])}</b><span>2nd Pilot</span></div>
  </div>
  <form class="card noprint" id="simF" style="margin-bottom:14px"><h2>${ed ? 'Edit practice' : 'Add practice'}</h2>
    <div class="row">
      <div><label for="sdBtn">Date</label>${dateField('sd', v.date)}</div>
      <div><label for="sty2">Aircraft type</label><select id="sty2">${types.map(t => `<option ${t === v.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div><label for="sdu">Duty or practice</label><input id="sdu" value="${esc(v.duty)}" placeholder="E.G. SIM 1, ITR, CP1" required></div>
    </div>
    <div class="row">
      <div><label for="sp1">1st Pilot time</label><input id="sp1" type="number" inputmode="decimal" step="0.1" min="0" value="${+v.p1 ? esc(v.p1) : ''}"></div>
      <div><label for="sp2">2nd Pilot time</label><input id="sp2" type="number" inputmode="decimal" step="0.1" min="0" value="${+v.p2 ? esc(v.p2) : ''}"></div>
    </div>
    <label for="srm">Remarks</label><input id="srm" value="${esc(v.remarks)}" placeholder="E.G. CERTIFIED FLIGHT SIMULATOR C130H PRACTICE CARRIED OUT AT ...">
    ${remarks.length ? `<div class="chips" id="srmc">${remarks.map(r => `<button type="button" class="chip" data-r="${esc(r)}">${esc(r.length > 40 ? r.slice(0, 40) + '…' : r)}</button>`).join('')}</div>` : ''}
    <div class="btns" style="margin-top:12px"><button class="btn" id="simSave">${ed ? 'Save changes' : 'Save practice'}</button>${ed ? '<button type="button" class="btn ghost" id="simCancel">Cancel</button><button type="button" class="btn danger" id="simDel">Delete</button>' : ''}</div>
  </form>
  ${all.length ? `<div class="card noprint" style="margin-bottom:14px"><h2>Hours by aircraft type</h2>${hbars(byType, 'h')}</div>` : ''}
  <div class="sheets"><div class="sheet simsheet"><h2 class="simtitle">RECORD OF FLIGHT SIMULATOR PRACTICES <small>SECTION 7</small></h2>
  ${all.length ? Object.keys(years).sort().reverse().map(y => { const l = years[y], t = tot(l); return `<h3 class="noprint" style="margin:16px 0 6px">${y} <span class="hint">${l.length} practices · ${h1(t[0] + t[1])} hrs</span></h3>
    <div class="scroll"><table class="simtbl"><thead><tr><th>Date</th><th>Aircraft type</th><th>Duty or practice</th><th>1st Pilot time</th><th>2nd Pilot time</th><th class="l">Remarks</th></tr></thead><tbody>
    ${l.map(x => `<tr data-sim="${x.id}" class="click"><td>${dmy(x.date)}</td><td>${esc(x.type)}</td><td>${esc(x.duty)}</td><td>${+x.p1 ? h1(+x.p1) : ''}</td><td>${+x.p2 ? h1(+x.p2) : ''}</td><td class="l">${esc(x.remarks || '')}</td></tr>`).join('')}
    <tr class="tf"><td colspan="3">Total ${y}</td><td>${t[0] ? h1(t[0]) : ''}</td><td>${t[1] ? h1(t[1]) : ''}</td><td></td></tr></tbody></table></div>`; }).join('')
    + `<table class="simtbl simgrand"><tr class="tf"><td colspan="3">Total simulator time</td><td>${h1(T[0])}</td><td>${h1(T[1])}</td><td class="l">${h1(T[0] + T[1])} hrs</td></tr></table>`
    : '<div class="empty">No simulator practices yet. Add your first above.</div>'}
  </div></div></div>`;
  $$('[data-sim]', m).forEach(r => r.onclick = () => { ui.simEdit = r.dataset.sim; viewSim(m); $('#simF').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('#simPrint').onclick = () => print();
  const rc = $('#srmc'); if (rc) rc.onclick = e => { const b = e.target.closest('[data-r]'); if (b) $('#srm').value = b.dataset.r; };
  $('#sd').addEventListener('change', () => { if (!ed) ui.simDate = $('#sd').value; });
  if (ed) {
    $('#simCancel').onclick = () => { ui.simEdit = null; viewSim(m); };
    $('#simDel').onclick = async () => { if (!confirm('Delete this practice?')) return; try { await saveSims((settings.sims || []).filter(x => x.id !== ed.id)); ui.simEdit = null; toast('Deleted'); viewSim(m); } catch (e) { toast('Failed: ' + errMsg(e)); } };
  }
  $('#simF').onsubmit = async e => {
    e.preventDefault();
    const rec = { id: ed ? ed.id : 'S' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: $('#sd').value || today(), type: $('#sty2').value, duty: $('#sdu').value.trim().toUpperCase(),
      p1: r1($('#sp1').value), p2: r1($('#sp2').value), remarks: $('#srm').value.trim().toUpperCase() };
    if (!rec.p1 && !rec.p2) return toast('Enter the 1st Pilot or 2nd Pilot time');
    const list = (settings.sims || []).filter(x => x.id !== rec.id).concat(rec);
    try { await saveSims(list); ui.simDate = rec.date; saveUi(); ui.simEdit = null; toast(ed ? 'Changes saved' : 'Practice saved ✓'); viewSim(m); } catch (err) { toast('Failed: ' + errMsg(err)); }
  };
}

/* ================= scan (photos / PDF of paper logbook) ================= */
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const SK = 'lb.scan.draft';
let scan = { pages: [], rows: [], sums: [], bf: null, busy: false, msg: '' };
try { const d = JSON.parse(localStorage.getItem(SK) || 'null'); if (d) { scan.rows = d.rows || []; scan.sums = d.sums || []; scan.bf = d.bf || null; } } catch (e) {}
const saveDraft = () => { try { localStorage.setItem(SK, JSON.stringify({ rows: scan.rows, sums: scan.sums, bf: scan.bf })); } catch (e) {} };
function loadScript(src) { return new Promise((ok, no) => { if ($(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
function canvasToJpeg(c) { return c.toDataURL('image/jpeg', 0.85); }
function fitCanvas(w, h, max = 2200) { const k = Math.min(1, max / Math.max(w, h)); const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); return c; }
async function imageToJpeg(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bmp) throw new Error(file.name + ': this image format is not supported. Use JPG or PNG.');
  const c = fitCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return canvasToJpeg(c);
}
async function pdfToJpegs(file) {
  await loadScript(PDFJS + 'pdf.min.js');
  const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
  const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise, out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i), v0 = pg.getViewport({ scale: 1 }), k = 2200 / Math.max(v0.width, v0.height), v = pg.getViewport({ scale: k });
    const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
    await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; out.push(canvasToJpeg(c));
  }
  return out;
}
const rowTotal = r => r1(COLS.reduce((a, k) => a + (+r[k] || 0), 0));
const dupKeyOf = f => f.date + '|' + (f.tail || '').toUpperCase() + '|' + h1(tot(f));
function viewScan(m) {
  if (DEMO) { m.innerHTML = '<div class="head"><h1>Scan logbook</h1></div><div class="card"><p>Scanning reads your paper logbook pages with AI. It needs a signed-in account.</p><a class="btn" href="./">Sign in / create account</a></div>'; return; }
  const have = new Set(flights.map(dupKeyOf));
  const nSel = scan.rows.filter(r => r.keep).length;
  m.innerHTML = `<div class="head"><h1>Scan logbook</h1></div>
  <div class="credline"><span>Scan credits: <b>${creditsLine()}</b> <span class="hint">· 1 credit per page</span></span><a class="chip" href="#licence">Buy more</a></div>
  ${scan.needCredits ? `<div class="trialbar over" style="margin-bottom:14px"><b>Not enough scan credits</b><span>Buy a scan pack (${PRICES.scan.map(([rm, n]) => `${n} pages ${rm}`).join(' · ')}) at avtrcrew.com, then enter the SCAN- code under <a href="#licence">Licence &amp; credits</a>.</span></div>` : ''}
  <div class="stack">
    <div class="card">
      <h2>1. Add page photos, a PDF or a CSV</h2>
      <p class="hint">${crewMode() ? 'Your logbook: aircrew Section 3 layout. ' : ''}Photograph each page flat, in good light, with the whole page in frame. Add the left page, then its right page (or one photo of the whole spread). A PDF is read two pages at a time, in order. A CSV in any column layout (Excel, another logbook app) also works.</p>
      <div class="btns">
        <label class="btn" for="scCam">Take photo</label><input id="scCam" type="file" accept="image/*" capture="environment" hidden>
        <label class="btn ghost" for="scFile" style="color:var(--blue2)">Choose photos or PDF</label><input id="scFile" type="file" accept="image/*,application/pdf,.csv,text/csv" multiple hidden>
        <label class="btn ghost" for="scCsv" style="color:var(--blue2)">Upload CSV</label><input id="scCsv" type="file" accept=".csv,.txt,text/csv,text/comma-separated-values" hidden>
        <div style="width:9em"><label for="scYear">Year (if not on page)</label><input id="scYear" inputmode="numeric" placeholder="${new Date().getFullYear()}" value="${esc(ui.scanYear || '')}"></div>
      </div>
      <div class="thumbs" id="scThumbs">${scan.pages.map((p, i) => `<figure><img src="${p}" alt="Page ${i + 1}"><figcaption>${i + 1} <button class="chip" data-rm="${i}" aria-label="Remove page ${i + 1}">✕</button></figcaption></figure>`).join('')}</div>
      <div class="btns" style="margin-top:12px"><button class="btn" id="scGo" ${scan.pages.length && !scan.busy ? '' : 'disabled'}>Read ${scan.pages.length || ''} page${scan.pages.length === 1 ? '' : 's'}</button>${scan.pages.length ? '<button class="btn ghost" id="scClr">Clear pages</button>' : ''}<span class="hint" id="scMsg">${esc(scan.msg)}</span></div>
    </div>
    ${scan.rows.length ? `<div class="card">
      <h2>2. Check what was read</h2>
      <p class="hint">Fix anything that is wrong, untick rows you don't want, then import. <span class="tag low">Low</span> rows were hard to read. Rows already in your logbook are unticked.</p>
      ${scanChecks()}
      ${crewMode() ? scanTableCrew(have) : `      <div class="scroll"><table class="rv"><tr><th>✓</th><th>Date</th><th>Type</th><th>No.</th><th>Captain</th><th>Co-pilot</th><th>Callsign</th><th>Route</th>${COLN.map((c, i) => `<th>(${i + 1})</th>`).join('')}<th>(7)</th><th>(8)</th><th>Sim</th><th>Act</th><th>Approaches</th><th>Read</th></tr>
      ${scan.rows.map((r, i) => { const dup = have.has(dupKeyOf(r)), bad = r.total != null && Math.abs(rowTotal(r) - r.total) > 0.05; return `<tr class="${r.confidence === 'low' ? 'lowrow' : ''}" data-i="${i}">
        <td><input type="checkbox" data-f="keep" ${r.keep ? 'checked' : ''} aria-label="Import row ${i + 1}"></td>
        <td><input type="date" data-f="date" value="${esc(r.date)}"></td>
        ${['ac_type', 'tail', 'captain', 'copilot', 'callsign', 'route'].map(k => `<td><input data-f="${k}" value="${esc(r[k])}" class="${k === 'captain' || k === 'route' ? 'w' : ''}"></td>`).join('')}
        ${[...COLS, 'tsum', 'cap', 'sim', 'act'].map(k => k === 'tsum' ? `<td data-t class="${bad ? 'warn' : ''}" title="${bad ? 'Columns add up to ' + h1(rowTotal(r)) + ', book says ' + h1(r.total) : ''}"><b>${h1(rowTotal(r))}</b>${bad ? ' ⚠' : ''}</td>` : `<td><input class="n" data-f="${k}" inputmode="decimal" value="${esc(f1(r[k]))}"></td>`).join('')}
        <td><input data-f="apps" class="w" value="${esc((r.approaches || []).map(a => a.t + ' ' + a.n).join(', '))}" placeholder="ILS 1, VOR 2"></td>
        <td><span class="tag ${esc(r.confidence)}" title="${esc(r.issues)}">${esc(r.confidence)}</span>${dup ? ' <span class="hint">in logbook</span>' : ''}${r.issues ? `<br><small class="hint">${esc(r.issues)}</small>` : ''}</td></tr>`; }).join('')}
`}      </table></div>
      <div class="btns" style="margin-top:14px"><button class="btn" id="scImp" ${nSel ? '' : 'disabled'}>Import ${nSel} flight${nSel === 1 ? '' : 's'}</button><button class="btn danger" id="scDiscard">Discard results</button>
      ${scan.bf && scan.bf.present ? '<button class="btn ghost" id="scBf">Use the page’s B/F as my Totals brought forward</button>' : ''}</div>
    </div>` : ''}
  </div>`;
  const addFiles = async files => {
    scan.msg = 'Preparing pages…'; $('#scMsg').textContent = scan.msg;
    const csvs = files.filter(f => /\.(csv|txt)$/i.test(f.name) || /csv/.test(f.type)); files = files.filter(f => !csvs.includes(f));
    for (const f of csvs) await csvToScan(await f.text(), m);
    if (!files.length) return;
    try { for (const f of files) { if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) scan.pages.push(...await pdfToJpegs(f)); else scan.pages.push(await imageToJpeg(f)); } scan.msg = ''; }
    catch (e) { scan.msg = errMsg(e); }
    viewScan(m);
  };
  $('#scCam').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#scFile').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#scCsv').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await csvToScan(await f.text(), m); };
  $('#scYear').onchange = e => { ui.scanYear = e.target.value.trim(); saveUi(); };
  $('#scThumbs').onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { scan.pages.splice(+b.dataset.rm, 1); viewScan(m); } };
  if ($('#scClr')) $('#scClr').onclick = () => { scan.pages = []; viewScan(m); };
  $('#scGo').onclick = () => runScan(m);
  if (!scan.rows.length) return;
  const tbl = $('.rv', m);
  tbl.addEventListener('change', e => {
    const el = e.target, tr = el.closest('tr[data-i]'); if (!tr) return;
    const r = scan.rows[+tr.dataset.i], k = el.dataset.f;
    if (k === 'keep') r.keep = el.checked;
    else if (k === 'apps') r.approaches = el.value.split(',').map(x => x.trim()).filter(Boolean).map(x => { const mm = x.match(/^(.*?)\s*[x×]?\s*(\d+)$/); return mm ? { t: mm[1].trim().toUpperCase(), n: +mm[2] || 1 } : { t: x.toUpperCase(), n: 1 }; });
    else if ([...COLS, 'cap', 'sim', 'act'].includes(k)) r[k] = el.value.trim() === '' ? null : r1(el.value);
    else r[k] = k === 'date' ? el.value : el.value.trim().toUpperCase();
    saveDraft();
    // update in place so the next field keeps focus
    if (COLS.includes(k)) { const td = $('td[data-t]', tr), bad = r.total != null && Math.abs(rowTotal(r) - r.total) > 0.05; td.className = bad ? 'warn' : ''; td.innerHTML = '<b>' + h1(rowTotal(r)) + '</b>' + (bad ? ' ⚠' : ''); }
    const n = scan.rows.filter(x => x.keep).length, b = $('#scImp'); b.disabled = !n; b.textContent = `Import ${n} flight${n === 1 ? '' : 's'}`;
  });
  $('#scDiscard').onclick = () => { if (!$('#scDiscard').dataset.armed) { $('#scDiscard').dataset.armed = 1; $('#scDiscard').textContent = 'Tap again to discard'; return; } scan.rows = []; scan.sums = []; scan.bf = null; saveDraft(); viewScan(m); };
  if ($('#scBf')) $('#scBf').onclick = async () => {
    const b = scan.bf, bf = {}; BFK.forEach(([k]) => bf[k] = r1(b[k]));
    const ns = { ...settings, bf, bf_note: 'From scanned page' };
    try { await store.saveSettings(ns); settings = ns; writeCache(); toast('Totals brought forward updated'); } catch (e) { toast('Failed: ' + errMsg(e)); }
  };
  $('#scImp').onclick = async () => {
    const rows = scan.rows.filter(r => r.keep && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
    const skipped = scan.rows.filter(r => r.keep).length - rows.length;
    const recs = rows.map(r => { if (crewMode()) return { date: r.date, ac_type: r.ac_type || guessType(r.tail), tail: r.tail, captain: r.captain, copilot: '', duty: r.duty || DUTY_OF[crewRole()] || '', callsign: r.callsign, route: r.route, sortie: r.sortie || '', spare: r.spare || '', role: 'c',
        d1: r1((+r.d1 || 0) + (+r.d2 || 0) + (+r.dd || 0)), d2: 0, dd: 0, n1: r1((+r.n1 || 0) + (+r.n2 || 0) + (+r.nd || 0)), n2: 0, nd: 0, cap: 0, sim: 0, act: 0, approaches: [], ldg_day: 0, ldg_night: 0, remarks: '' };
      const o = { date: r.date, ac_type: r.ac_type || guessType(r.tail), tail: r.tail, captain: r.captain, copilot: r.copilot || 'SELF', callsign: r.callsign, route: r.route, role: 'm', cap: r1(r.cap), sim: r1(r.sim), act: r1(r.act), approaches: r.approaches || [], ldg_day: 0, ldg_night: 0, remarks: '' }; COLS.forEach(k => o[k] = r1(r[k])); const nz = COLS.filter(k => o[k] > 0); if (nz.length && nz.every(k => k === 'd1' || k === 'n1')) o.role = '1'; else if (nz.length && nz.every(k => k === 'd2' || k === 'n2')) o.role = '2'; else if (nz.length && nz.every(k => k === 'dd' || k === 'nd')) o.role = '3'; return o; });
    $('#scImp').disabled = true;
    try {
      const saved = await store.insertMany(recs); flights.push(...saved); writeCache();
      scan.rows = scan.rows.filter(r => !(r.keep && /^\d{4}-\d{2}-\d{2}$/.test(r.date))); if (!scan.rows.length) { scan.sums = []; scan.bf = null; } saveDraft();
      toast(saved.length + (saved.length === 1 ? ' flight' : ' flights') + ' imported' + (skipped ? ` · ${skipped} need a date` : '')); viewScan(m);
    } catch (e) { toast('Import failed: ' + errMsg(e)); $('#scImp').disabled = false; }
  };
}
function scanTableCrew(have) {
  return `<div class="scroll"><table class="rv"><tr><th>✓</th><th>Date</th><th>Type</th><th>No.</th><th>Pilot</th><th>Duty</th><th>Callsign</th><th>Route</th><th>Code</th><th>Day (1)</th><th>Night (2)</th><th>Total (3)</th><th>(4)</th><th>Read</th></tr>
      ${scan.rows.map((r, i) => { const dup = have.has(dupKeyOf(r)), bad = r.total != null && Math.abs(rowTotal(r) - r.total) > 0.05; return `<tr class="${r.confidence === 'low' ? 'lowrow' : ''}" data-i="${i}">
        <td><input type="checkbox" data-f="keep" ${r.keep ? 'checked' : ''} aria-label="Import row ${i + 1}"></td>
        <td><input type="date" data-f="date" value="${esc(r.date)}"></td>
        ${['ac_type', 'tail', 'captain', 'duty', 'callsign', 'route', 'sortie'].map(k => `<td><input data-f="${k}" value="${esc(r[k] || '')}" class="${k === 'captain' || k === 'route' ? 'w' : ''}"></td>`).join('')}
        <td><input class="n" data-f="d1" inputmode="decimal" value="${esc(f1(r.d1))}"></td><td><input class="n" data-f="n1" inputmode="decimal" value="${esc(f1(r.n1))}"></td>
        <td data-t class="${bad ? 'warn' : ''}" title="${bad ? 'Day + night = ' + h1(rowTotal(r)) + ', book says ' + h1(r.total) : ''}"><b>${h1(rowTotal(r))}</b>${bad ? ' ⚠' : ''}</td>
        <td><input data-f="spare" value="${esc(r.spare || '')}"></td>
        <td><span class="tag ${esc(r.confidence)}" title="${esc(r.issues)}">${esc(r.confidence)}</span>${dup ? ' <span class="hint">in logbook</span>' : ''}${r.issues ? `<br><small class="hint">${esc(r.issues)}</small>` : ''}</td></tr>`; }).join('')}
`;
}
function scanChecks() {
  if (!scan.sums.length) return '';
  const by = {}; scan.rows.forEach(r => { const k = (r.date || '').slice(0, 7); by[k] = (by[k] || 0) + rowTotal(r); });
  return '<ul class="list checks">' + scan.sums.filter(s => s.total != null).map(s => { const got = r1(by[s.month] || 0), ok = Math.abs(got - s.total) < 0.05; return `<li><span>${ok ? '✓' : '⚠'} ${esc(/^\d{4}-\d{2}$/.test(s.month) ? monLabel(s.month) : s.month)} summary in book: <b>${h1(s.total)}</b> hrs</span><span class="${ok ? 'ok' : 'warn'}">${ok ? 'rows match' : 'rows add up to ' + h1(got)}</span></li>`; }).join('') + '</ul>';
}
function addScanResult(res, have) {
  let n = 0;
  (res.rows || []).forEach(r => { const o = { ...r, approaches: (r.approaches || []).map(a => ({ t: String(a.type ?? a.t ?? '').toUpperCase(), n: a.count ?? a.n ?? 1 })) }; o.tail = padTail(o.tail); if (!o.ac_type) o.ac_type = guessType(o.tail); o.keep = !have.has(dupKeyOf(o)) && rowTotal(o) > 0; scan.rows.push(o); n++; });
  (res.month_summaries || []).forEach(s => scan.sums.push(s));
  if (res.brought_forward?.present && !scan.bf) scan.bf = res.brought_forward;
  return n;
}
async function csvToScan(text, m) {
  if (scan.busy) return toast('Wait for the current scan to finish');
  const have = new Set(flights.map(dupKeyOf)), recs = csvRecords(text);
  const done = msg => { scan.busy = false; scan.rows.sort((a, b) => (a.date || '9').localeCompare(b.date || '9')); saveDraft(); scan.msg = msg; if (curRoute() === 'scan') viewScan(m || $('main')); };
  if (recs && recs.length) { // our own layout: no AI needed
    const n = addScanResult({ rows: recs.map(r => ({ ...r, approaches: r.approaches.map(a => ({ type: a.t, count: a.n })), total: tot(r), confidence: 'high', issues: '' })) }, have);
    return done(`${n} row${n === 1 ? "" : "s"} from CSV. Check them below.`);
  }
  if (recs && !recs.length && parseCsv(text).length < 2) return toast('The CSV file is empty');
  // Any other layout: the AI maps the columns, 120 rows at a time.
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()), head = lines[0], body = lines.slice(1), parts = [];
  for (let i = 0; i < body.length; i += 120) parts.push([head, ...body.slice(i, i + 120)].join('\n'));
  scan.busy = true; scan.needCredits = false; let added = 0, failed = 0;
  for (let i = 0; i < parts.length; i++) {
    scan.msg = `Reading CSV part ${i + 1} of ${parts.length}… (about a minute)`; const el = $('#scMsg'); if (el) el.textContent = scan.msg;
    try {
      const { data, error } = await sb.functions.invoke('scan-logbook', { body: { csv: parts[i], year_hint: ui.scanYear || '', layout: crewMode() ? 'crew' : 'pilot' } });
      if (error) { let msg = error.message, j = {}; try { j = await error.context.json(); msg = j.error || msg; } catch (e) {} if (j.code === 'credits') { scan.needCredits = true; failed += parts.length - i - 1; i = parts.length; } throw new Error(msg); }
      if (acct && typeof data.balance === 'number') acct.scan_credits = data.balance;
      added += addScanResult(data.result || {}, have); saveDraft();
    } catch (e) { failed++; toast(errMsg(e)); }
  }
  done(added ? `${added} rows from CSV${failed ? `, ${failed} part(s) failed` : ''}. Check them below.` : (failed ? 'CSV read failed. See the message above.' : 'No flights found in the CSV.'));
}
async function runScan(m) {
  scan.needCredits = false;
  const pages = scan.pages.slice(), groups = [];
  for (let i = 0; i < pages.length; i += 2) groups.push(pages.slice(i, i + 2));
  scan.busy = true; const have = new Set(flights.map(dupKeyOf)); let added = 0, failed = 0;
  const say = t => { scan.msg = t; const el = $('#scMsg'); if (el) el.textContent = t; };
  $('#scGo').disabled = true;
  for (let g = 0; g < groups.length; g++) {
    say(`Reading pages ${g * 2 + 1}–${g * 2 + groups[g].length} of ${pages.length}… (about a minute)`);
    try {
      const { data, error } = await sb.functions.invoke('scan-logbook', { body: { images: groups[g].map(u => ({ media_type: 'image/jpeg', data: u.split(',')[1] })), year_hint: ui.scanYear || '', layout: crewMode() ? 'crew' : 'pilot' } });
      if (error) { let msg = error.message, j = {}; try { j = await error.context.json(); msg = j.error || msg; } catch (e) {} if (j.code === 'credits') { scan.needCredits = true; failed += groups.length - g - 1; g = groups.length; } throw new Error(msg); }
      if (acct && typeof data.balance === 'number') acct.scan_credits = data.balance;
      added += addScanResult(data.result || {}, have);
      saveDraft();
    } catch (e) { failed++; toast(errMsg(e)); }
  }
  scan.busy = false;
  if (added) scan.pages = [];
  scan.rows.sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  saveDraft();
  scan.msg = added ? `${added} rows read${failed ? `, ${failed} scan(s) failed` : ''}. Check them below.` : (failed ? 'Scan failed. See the message above.' : 'No flights found on these pages.');
  if (curRoute() === 'scan') viewScan(m);
}

/* ================= settings ================= */
/* ---- RQ: tick the C-130H RQ you hold; only ticked RQ are kept and shown ---- */
function rqRows(pre, list, keep = {}) {
  return `<div class="rqsel">${rqPreset().map((r, k) => {
    const have = list.find(c => c.name === r.name), on = keep[k] ? keep[k].on : !!have, v = keep[k] ? keep[k].d : (have?.done || '');
    return `<div class="rqrow ${on ? 'on' : ''}" data-k="${k}"><label class="chk"><input type="checkbox" data-rqk="${k}" ${on ? 'checked' : ''}> ${esc(r.name)} <small class="hint">${r.months ? r.months + ' monthly' : 'special'}</small></label><div class="rqd">${dateField(pre + k, v)}</div></div>`;
  }).join('')}</div>`;
}
function rqBind(box) { box.addEventListener('change', e => { const c = e.target.closest('[data-rqk]'); if (c) c.closest('.rqrow').classList.toggle('on', c.checked); }); }
// apply the ticks to a check list: add or date the ticked RQ, drop the unticked; returns an error text or ''
function rqApply(box, pre, list) {
  const P = rqPreset();
  for (const [k, r] of P.entries()) {
    const on = $(`[data-rqk="${k}"]`, box).checked, d = $('#' + pre + k).value, i = list.findIndex(c => c.name === r.name);
    if (on && !d) return `Enter the date done for ${r.name}`;
    if (!on) { if (i >= 0) list.splice(i, 1); continue; }
    if (i >= 0) { const c = list[i]; c.grp = 'rq'; if (d !== c.done) { c.done = d; c.due = ''; } } else list.push({ ...r, done: d });
  }
  return '';
}
function selectRq(m) {
  const d = document.createElement('dialog'); d.className = 'sheet-d'; document.body.appendChild(d);
  d.innerHTML = `<form method="dialog"><div class="head" style="margin:0 0 6px"><h2 style="margin:0">Select RQ</h2><button type="button" class="chip" data-x aria-label="Close">✕</button></div>
    <p class="hint" style="margin:0 0 8px">C-130H role qualifications. Tick the RQ you hold and enter the date done. Untick an RQ you no longer hold.</p>
    ${rqRows('sq', checksList())}
    <div class="btns" style="margin-top:12px"><button class="btn" type="submit">Save</button></div></form>`;
  rqBind(d);
  const close = () => { d.close(); d.remove(); };
  d.onclick = e => { if (e.target === d || e.target.closest('[data-x]')) close(); };
  d.onsubmit = async e => {
    e.preventDefault();
    const l = checksList().map(c => ({ ...c })), err = rqApply(d, 'sq', l); if (err) return toast(err);
    try { await saveChecks(l); close(); toast('RQ saved'); viewChecks(m); } catch (er) { toast('Failed: ' + errMsg(er)); }
  };
  d.addEventListener('cancel', () => setTimeout(() => d.remove(), 0));
  d.showModal();
}

/* ---- phone widget (iPhone: Scriptable) ---- */
// a preview of the medium widget, from the data in this browser
function widgetPreview() {
  const l = allItems().map(c => ({ c, s: checkState(c) })).sort((x, y) => x.s.days - y.s.days), cs = curSummary();
  const now = new Date(), from = d => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - d)), fl = sorted();
  const H = (lbl, f) => { const x = fl.filter(v => v.date >= f); return `<div><b>${h1(sumOf(x).t)}</b><small>${lbl} · ✈${x.length}</small></div>`; };
  const left = x => x.s.cls === 'none' ? 'not set' : x.s.days >= 1e6 ? 'no expiry' : x.s.days < 0 ? `${-x.s.days}d over` : `${x.s.days}d left`;
  return `<div class="wprev" aria-label="Widget preview"><div class="wph"><b>${esc(callName())}</b><span class="${cs.cls}"><i class="ckdot ${cs.cls}"></i>${esc(cs.txt)}</span></div>
    <div class="wphr">${H('28 DAYS', from(28))}${H('90 DAYS', from(90))}${H('12 MONTHS', ymd(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())))}</div>
    ${l.slice(0, 3).map(x => `<div class="wpi"><i class="ckdot ${x.s.cls}"></i><b>${esc(x.c.name)}</b><span class="${x.s.cls}">${left(x)}</span><em>${dueOf(x.c) ? dmy(dueOf(x.c)) : ''}</em></div>`).join('')}</div>`;
}
const APK_URL = 'https://github.com/avtrcrew/avtr-logbook/releases/download/android-widget/avtr-widget.apk';
function viewWidget(m) {
  const android = /Android/i.test(navigator.userAgent);
  const andCard = `<div class="card"><h2>Android</h2>
      <ol class="steps">
        <li>Download and install <b>AVTR Widget</b>. Android asks once to allow installs from Chrome: allow it.<div class="btns" style="margin-top:6px"><a class="btn ghost" href="${APK_URL}">Download APK</a></div></li>
        <li>Link it to your logbook:<div class="btns" style="margin-top:6px"><a class="btn" id="wLinkA" href="#widget" ${DEMO ? 'aria-disabled="true"' : ''}>${DEMO ? 'Sign in first' : 'Link this phone'}</a></div></li>
        <li>Touch and hold an empty spot on the Home Screen → <b>Widgets</b> → <b>AVTR Logbook</b>, and drag it to your Home Screen. Resize it to see more items.</li>
      </ol>
      <p class="hint">Link did not open AVTR Widget? ${DEMO ? '' : '<button type="button" class="linkbtn" id="wKeyA">Copy Android key</button> and paste it in AVTR Widget.'} The widget refreshes about every 30 minutes; tap ⟳ on it to refresh now.</p></div>`;
  m.innerHTML = `<div class="head"><h1>Phone widget</h1></div>
  <div class="stack">
    <div class="card"><h2>Your currency on the Home Screen</h2>
      <p class="hint">See what is overdue or due soon, and your hours for 28 days, 90 days and 12 months, without opening the app.</p>
      ${widgetPreview()}</div>
    ${android ? andCard : ''}
    <div class="card"><h2>iPhone / iPad</h2>
      <ol class="steps">
        <li>Install <b>Scriptable</b> from the App Store. It is free. <a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noopener">Open App Store</a></li>
        <li>Copy your widget script:<div class="btns" style="margin-top:6px"><button class="btn" type="button" id="wCopy" ${DEMO ? 'disabled' : ''}>${DEMO ? 'Sign in first' : 'Preparing…'}</button></div></li>
        <li>Open Scriptable, tap <b>+</b> and paste. Tap the title at the top and name it <b>AVTR Logbook</b>. Tap ▶ to see it.</li>
        <li>On the Home Screen, touch and hold an empty spot, tap <b>Edit</b> → <b>Add Widget</b> → <b>Scriptable</b>. Pick small, medium or large and tap <b>Add Widget</b>.</li>
        <li>Touch and hold the new widget → <b>Edit Widget</b> → <b>Script</b>: AVTR Logbook.</li>
      </ol>
      <p class="hint">Lock Screen: customise the Lock Screen, add a Scriptable widget and choose AVTR Logbook. The widget refreshes about every 2 hours (iPhone decides the exact time). Tap it to open your Currency page.</p></div>
    ${android ? '' : andCard}
    ${DEMO ? '' : `<div class="card"><h2>Widget key</h2><p class="hint">The script holds a private key that shows only your currency summary and hours. Do not share it. If it was shared by mistake, reset the key, then copy the script or link the phone again: the old widget stops working.</p><div class="btns"><button class="btn danger" type="button" id="wReset">Reset key</button></div></div>`}
  </div>`;
  if (DEMO) return;
  let script = '', wkey = '';
  const prep = async reset => {
    const b = $('#wCopy'); if (!b) return; b.disabled = true; b.textContent = 'Preparing…';
    try {
      const [{ data: key, error }, tpl] = await Promise.all([sb.rpc('widget_token', { p_reset: !!reset }), fetch('scriptable.js?v=' + Date.now()).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })]);
      if (error) throw error;
      wkey = key; const la = $('#wLinkA'); if (la) la.href = `intent://widget?t=${key}#Intent;scheme=avtrlogbook;package=my.avtrcrew.widget;S.browser_fallback_url=${encodeURIComponent(APK_URL)};end`;
      script = tpl.replace('__KEY__', key).replace('__API__', CFG.supabaseUrl).replace('__APP__', location.origin + location.pathname);
      b.disabled = false; b.textContent = 'Copy widget script';
      if (reset) toast('New key made. Copy the script again into Scriptable.');
    } catch (err) { b.textContent = 'Try again'; b.disabled = false; script = ''; toast('Failed: ' + errMsg(err)); }
  };
  // the script is ready before the tap, because iPhone only lets a page copy straight after a tap
  $('#wCopy').onclick = () => script ? copyText(script) : prep();
  const ka = $('#wKeyA'); if (ka) ka.onclick = () => wkey ? copyText(wkey) : prep();
  $('#wReset').onclick = () => { if (confirm('Make a new key? Your current widget stops working until you paste the new script.')) prep(true); };
  prep();
}

/* ---- profile setup: asked once after sign-up, and from Settings / Currency ---- */
function viewSetup(m) {
  const q = quals(), first = !q.setup, cl = checksList(), byName = n => cl.find(c => c.name === n);
  const dueAt = n => { const c = byName(n); return c ? dueOf(c) : ''; };
  const haveRq = new Set(cl.filter(c => grpOf(c) === 'rq').map(c => c.name));
  const D = (id, label, v) => `<div><label for="${id}Btn">${label}</label>${dateField(id, v)}</div>`;
  m.innerHTML = `<div class="head"><h1>${first ? 'Welcome — set up your profile' : 'Profile setup'}</h1></div>
  <form class="stack" id="suF">
    ${first ? '<p class="hint" style="margin:0">Fill this in once. Your category and check dates go into Currency, which reminds you before each is due.</p>' : ''}
    <div class="card"><h2>You</h2>
      <div class="row"><div><label for="su_role">Crew role</label><select id="su_role">${Object.entries(CREW).map(([k, l]) => `<option value="${k}" ${crewRole() === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <div class="row"><div><label for="su_rank">Rank</label><input id="su_rank" value="${esc(settings.rank)}" placeholder="CAPT" required></div><div><label for="su_short">Short name</label><input id="su_short" value="${esc(settings.short_name || '')}" placeholder="JERRY" maxlength="16" required></div></div>
      <div class="row"><div><label for="su_full">Full name (as in the logbook)</label><input id="su_full" value="${esc(settings.full_name)}" placeholder="MOHAMAD AZRI BIN …"></div></div>
      <div class="row"><div><label for="su_unit">Unit</label><input id="su_unit" value="${esc(settings.unit)}" placeholder="NO 20 SKN"></div><div><label for="su_base">Base</label><input id="su_base" value="${esc(settings.base || '')}" placeholder="PANGKALAN UDARA SUBANG"></div></div>
    </div>
    <div class="card"><h2>Category & standard check</h2>
      <div class="row"><div><label for="su_ops">Category (CAT)</label><select id="su_ops" required><option value="">Choose…</option>${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${q.ops === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label for="su_inst">Instructor category</label><select id="su_inst"><option value="">None</option>${['B', 'C'].map(k => `<option value="${k}" ${q.inst === k ? 'selected' : ''}>${k} - ${INST_T[crewRole()]}</option>`).join('')}</select></div></div>
      <div class="row" id="su_opsD">${D('su_oc', 'Ops cat due', dueAt('OPS CAT'))}${D('su_os', 'Ops std check due', dueAt('OPS STD CHECK'))}</div>
      <div class="row" id="su_irD">${D('su_ir', 'Instrument rating due', dueAt('INSTRUMENT RATING'))}</div>
      <div class="row" id="su_instD">${D('su_ic', 'Inst cat due', dueAt('INST CAT'))}${D('su_is', 'Inst std check due', dueAt('INST STD CHECK'))}</div>
      <p class="hint" id="su_note"></p>
    </div>
    <div class="card" id="su_rq"><h2>Role qualifications (RQ) · C-130H</h2>
      <p class="hint">Tick only the RQ you hold and enter the date done. Not qualified yet? Leave it unticked: it stays hidden until you tick it later in Currency → Select RQ. On another aircraft, add your own RQ in Currency.</p>
      <div id="su_rqL"></div>
    </div>
    <div class="btns"><button class="btn" type="submit">${first ? 'Save and start' : 'Save'}</button>${first ? '' : '<a class="btn ghost" href="#checks">Cancel</a>'}</div>
  </form>`;
  const role = () => $('#su_role').value;
  const drawRq = () => {
    const box = $('#su_rqL'), keepTicks = {};
    $$('.rqrow', box).forEach(r => { const k = r.dataset.k; keepTicks[k] = { on: $('[data-rqk]', r).checked, d: $('#su_rq' + k).value }; });
    const keep = settings.crew_role; settings.crew_role = role(); const n = rqPreset().length; box.innerHTML = n ? rqRows('su_rq', cl, keepTicks) : ''; settings.crew_role = keep;
    $('#su_rq').hidden = !n;
  };
  rqBind($('#su_rqL'));
  const sync = () => {
    const ops = $('#su_ops').value, on = ['B', 'C', 'D'].includes(ops), inst = $('#su_inst').value;
    $$('#su_inst option').forEach(o => { if (o.value) o.textContent = o.value + ' - ' + INST_T[role()]; });
    $('#su_opsD').hidden = !on; $('#su_irD').hidden = !(on && role() === 'pilot'); $('#su_instD').hidden = !inst;
    $('#su_note').textContent = ops === 'CONV' ? 'Under conversion: no cat or standard check dates yet. Come back here when you get your category.' : on ? 'Enter the due dates from your squadron board (e.g. the MB SSR). You can change the months valid later in Currency.' : '';
  };
  $('#su_ops').onchange = sync; $('#su_inst').onchange = sync;
  $('#su_role').onchange = () => { sync(); drawRq(); };
  $('#su_os').addEventListener('change', () => { if (!$('#su_ir').value && role() === 'pilot') setDateField('su_ir', $('#su_os').value); });
  sync(); drawRq();
  $('#suF').onsubmit = async e => {
    e.preventDefault();
    const ops = $('#su_ops').value, inst = $('#su_inst').value, v = id => $('#' + id).value;
    if (!ops) return toast('Choose your category');
    const on = ['B', 'C', 'D'].includes(ops);
    if (on && (!v('su_oc') || !v('su_os'))) return toast('Enter the ops cat and ops std check due dates');
    if (inst && (!v('su_ic') || !v('su_is'))) return toast('Enter the instructor cat and std check due dates');
    const keepRole = settings.crew_role; settings.crew_role = role();
    try {
      const list = checksList().map(c => ({ ...c })), names = new Set(list.map(c => c.name));
      defChecks().forEach(c => names.has(c.name) || list.push(c)); // e.g. MLG lowering, simulator
      simSync(list);
      const dates = { 'OPS CAT': v('su_oc'), 'OPS STD CHECK': v('su_os'), 'INSTRUMENT RATING': v('su_ir') || v('su_os'), 'INST CAT': v('su_ic'), 'INST STD CHECK': v('su_is') };
      catItems(ops, inst).forEach(([name, applies, months]) => {
        const k = list.findIndex(c => c.name === name);
        if (!applies) { if (k >= 0) list.splice(k, 1); return; }
        const c = k >= 0 ? list[k] : ck({ name, months, grp: 'cat' }); c.grp = 'cat';
        if (dates[name] && dates[name] !== dueOf(c)) { c.due = dates[name]; if (!c.months) c.months = months; }
        if (k < 0) list.push(c);
      });
      if (rqPreset().length) { const er = rqApply($('#su_rqL'), 'su_rq', list); if (er) { settings.crew_role = keepRole; return toast(er); } }
      const ns = { ...settings, crew_role: role(), rank: v('su_rank').trim().toUpperCase(), short_name: v('su_short').trim().toUpperCase(), full_name: v('su_full').trim().toUpperCase(),
        unit: v('su_unit').trim().toUpperCase(), base: v('su_base').trim().toUpperCase(), quals: { ...q, ops, inst, setup: 1 }, checks: list };
      await store.saveSettings(ns); settings = ns; writeCache(); shell(); toast(first ? 'Profile saved ✓' : 'Saved'); location.hash = 'checks'; render();
    } catch (err) { settings.crew_role = keepRole; toast('Failed: ' + errMsg(err)); }
  };
}
function viewSettings(m) {
  const b = settings.bf || {};
  m.innerHTML = `<div class="head"><h1>Settings</h1></div>
  <div class="stack">
    <div class="grid2">
      <form class="card" id="sf1">
        <h2>Profile</h2>
        <div class="profrow"><label class="davaw" for="setPhoto">${avatar('big')}</label><input type="file" accept="image/*" id="setPhoto" hidden>
          <div><b>Profile photo</b><p class="hint" style="margin:2px 0 6px">Shown at the top left. Tap it to open the menu.</p><div class="btns"><label class="btn ghost" for="setPhoto">${settings.photo ? 'Change photo' : 'Upload photo'}</label>${settings.photo ? '<button type="button" class="btn ghost" id="rmPhoto">Remove</button>' : ''}</div></div></div>
        <div class="row"><div><label for="crew_role">Crew role</label><select id="crew_role">${Object.entries(CREW).map(([k, l]) => `<option value="${k}" ${crewRole() === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <p class="hint" id="crewNote" style="margin-top:-4px"></p>
        <div class="row"><div><label for="rank">Rank</label><input id="rank" value="${esc(settings.rank)}" placeholder="CAPT"></div><div><label for="short_name">Short name</label><input id="short_name" value="${esc(settings.short_name || '')}" placeholder="${esc(ownName().split(/\s+/)[0] || 'JERRY')}" maxlength="16"></div></div>
        <div class="row"><div><label for="full_name">Full name (as in the logbook)</label><input id="full_name" value="${esc(settings.full_name)}" placeholder="MOHAMAD AZRI BIN …"></div></div>
        <p class="hint" style="margin-top:-4px">The top bar shows your rank and short name, e.g. CAPT JERRY. Your full name goes on the printed logbook.</p>
        <div class="row"><div><label for="unit">Unit</label><input id="unit" value="${esc(settings.unit)}" placeholder="NO 20 SKN"></div>
          <div><label for="base">Base</label><input id="base" list="baseList" value="${esc(settings.base || '')}" placeholder="PANGKALAN UDARA SUBANG"><datalist id="baseList">${['SUBANG', 'KUANTAN', 'BUTTERWORTH', 'LABUAN', 'KUCHING', 'GONG KEDAK', 'ALOR SETAR', 'SENDAYAN', 'KOTA KINABALU'].map(b => `<option value="PANGKALAN UDARA ${b}">`).join('')}</datalist></div></div>
        <div class="catline" style="margin:4px 0 12px"><span><small>CATEGORY</small><b>${esc(catLine() || 'Not set')}</b></span><a class="btn ghost" href="#setup">Category & checks</a></div>
        <h2 style="margin-top:8px">Totals brought forward</h2>
        <p class="hint">The B/F figures from your logbook page <b>before</b> the first flight in this app.</p>
        <div class="row" id="bfP" ${crewMode() ? 'hidden' : ''}>${BFK.map(([k, l]) => `<div><label for="bf_${k}">${l}</label><input id="bf_${k}" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(f1(b[k]))}"></div>`).join('')}</div>
        <div class="row" id="bfC" ${crewMode() ? '' : 'hidden'}><div><label for="bfc_d">Day (1)</label><input id="bfc_d" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(f1(r1((+b.d1 || 0) + (+b.d2 || 0) + (+b.dd || 0))))}"></div><div><label for="bfc_n">Night (2)</label><input id="bfc_n" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(f1(r1((+b.n1 || 0) + (+b.n2 || 0) + (+b.nd || 0))))}"></div></div>
        <div class="row"><div><label for="bf_note">B/F note</label><input id="bf_note" value="${esc(settings.bf_note)}" placeholder="B/F before JAN 2025"></div></div>
        <button class="btn" type="submit">Save settings</button>
      </form>
      <div class="stack">
        <div class="card"><h2>Install on your phone</h2>
          <p><b>iPhone / iPad (Safari):</b> tap Share, then <b>Add to Home Screen</b>.<br><b>Android (Chrome):</b> tap the ⋮ menu, then <b>Install app</b>.</p>
          <button class="btn ghost" id="inst" ${deferredInstall ? '' : 'style="display:none"'}>Install now</button></div>
        <div class="card"><h2>Import & export</h2>
          <p class="hint">Import a CSV from the old Logbook C-130H page (its "Download CSV" button), or an Excel sheet saved as CSV. For paper pages, use <a href="#scan">Scan logbook</a>.</p>
          <div class="btns"><label class="btn ghost" for="imp" style="color:var(--blue2)">Import CSV</label><input type="file" id="imp" accept=".csv,.txt,text/csv" hidden>
          <button class="btn ghost" id="expCsv">Export CSV</button><button class="btn ghost" id="expJson">Backup JSON</button></div></div>
        <div class="card"><h2>Account</h2><p class="hint">${DEMO ? 'Demo mode: data is kept in this browser only.' : 'Signed in as ' + esc(user?.email)}</p>
          <div class="btns"><a class="btn ghost" href="#scan">Scan logbook</a><a class="btn ghost" href="#print">Print PDF</a><a class="btn ghost" href="#summary">Periodic summary</a><a class="btn ghost" href="#checks">Currency</a><a class="btn ghost" href="#sim">Simulator</a>${DEMO ? '<a class="btn" href="./">Sign in / create account</a><button class="btn danger" id="resetDemo">Reset demo</button>' : '<button class="btn danger" id="out">Sign out</button>'}</div></div>
      </div>
    </div>
    <div class="card" id="fleet"><h2>My aircraft</h2>
      <p class="hint">The aircraft types you can choose on Add flight. The registration prefix (e.g. M30-) is filled in for you, and an aircraft no. you type picks its type. Numbers splits types that share a prefix: C130H 01-09, C130H-30 10-16 (use commas for more, e.g. 01-05, 08). Leave it blank for all numbers. Numbers are kept two-digit: M101-1 becomes M101-01.</p>
      <div id="flEd"></div>
      <div class="btns" style="margin-top:12px"><button class="btn ghost" type="button" id="flAdd">+ Add aircraft</button><button class="btn" type="button" id="flSave">Save aircraft</button><button class="btn ghost" type="button" id="flReset">Use default list</button></div>
    </div>
  </div>`;
  let fl = fleet().map(a => ({ ...a, silSet: true }));
  const drawFleet = () => { $('#flEd').innerHTML = fl.map((a, i) => `<div class="flrow" data-i="${i}">
      <div class="flpic"><label class="flsil" for="flp${i}" title="Add your own photo">${acPic(a, a.type)}</label><input type="file" accept="image/*" id="flp${i}" data-photo hidden>
        <label class="flbtn" for="flp${i}">${a.photo ? 'Change photo' : '+ Photo'}</label>${a.photo ? `<button type="button" class="flbtn" data-rmp="${i}">Use silhouette</button>` : ''}</div>
      <div><label for="flt${i}">Type</label><input id="flt${i}" data-k="type" value="${esc(a.type)}" placeholder="PC-7 MK II" autocapitalize="characters"></div>
      <div><label for="flr${i}">Reg. prefix</label><input id="flr${i}" data-k="reg" value="${esc(a.reg)}" placeholder="M50-" autocapitalize="characters"></div>
      <div><label for="fln${i}">Numbers</label><input id="fln${i}" data-k="nums" value="${esc(a.nums || '')}" placeholder="ALL" inputmode="numeric"></div>
      <div><label for="fls${i}">Silhouette</label><select id="fls${i}" data-k="sil">${SIL_GROUPS.map(([g, ks]) => `<optgroup label="${g}">${ks.map(([k, l]) => `<option value="${k}" ${a.sil === k ? 'selected' : ''}>${l}</option>`).join('')}</optgroup>`).join('')}</select></div>
      <button type="button" class="chip" data-del="${i}" aria-label="Remove ${esc(a.type)}">✕</button></div>`).join('') || '<div class="empty">No aircraft. Add one.</div>'; };
  drawFleet();
  $('#flEd').oninput = e => { const r = e.target.closest('[data-i]'), k = e.target.dataset.k; if (!r || !k) return; const a = fl[+r.dataset.i];
    if (k === 'sil') { a.sil = e.target.value; a.silSet = true; $('.flsil', r).innerHTML = acPic(a, a.type); return; }
    a[k] = e.target.value.toUpperCase();
    if (k === 'type' && !a.silSet) { const g = guessSil(a[k]); if (g && g !== a.sil) { a.sil = g; $('[data-k="sil"]', r).value = g; $('.flsil', r).innerHTML = acPic(a, a.type); } } };
  $('#flEd').onchange = async e => {
    if (!e.target.matches('[data-photo]')) return; const a = fl[+e.target.closest('[data-i]').dataset.i], file = e.target.files[0]; if (!file) return;
    try { a.photo = await loadAcPhoto(file); drawFleet(); await saveFleet('Photo saved'); } catch (err) { toast(errMsg(err)); }
  };
  $('#flEd').onclick = e => {
    const r = e.target.closest('[data-i]'); if (!r) return; const i = +r.dataset.i;
    if (e.target.closest('[data-del]')) { fl.splice(i, 1); drawFleet(); }
    if (e.target.closest('[data-rmp]')) { delete fl[i].photo; drawFleet(); saveFleet('Silhouette back'); }
  };
  $('#flAdd').onclick = () => { fl.push({ type: '', reg: '', sil: 'jet' }); drawFleet(); $(`#flt${fl.length - 1}`).focus(); };
  $('#flReset').onclick = () => { fl = DEF_FLEET.map(a => ({ ...a })); drawFleet(); toast('Default list loaded. Tap Save aircraft to keep it.'); };
  const saveFleet = async (msg = 'Aircraft saved') => {
    const clean = fl.map(a => ({ type: a.type.trim().toUpperCase(), reg: a.reg.trim().toUpperCase(), nums: (a.nums || '').replace(/[^\d,\-\s]/g, '').trim(), sil: a.sil, ...(a.photo ? { photo: a.photo } : {}) })).filter(a => a.type);
    if (!clean.length) { toast('Add at least one aircraft'); return false; }
    if (new Set(clean.map(a => a.type)).size !== clean.length) { toast('Two aircraft have the same type name'); return false; }
    const ns = { ...settings, fleet: clean };
    try { await store.saveSettings(ns); settings = ns; fl = clean.map(a => ({ ...a, silSet: true })); writeCache(); drawFleet(); toast(msg); return true; } catch (err) { toast('Failed: ' + errMsg(err)); return false; }
  };
  $('#flSave').onclick = async () => {
    if (!await saveFleet()) return;
    // flights already logged under the wrong type for their aircraft no.
    const wrong = flights.filter(f => f.tail && numIn(fleetOf(guessType(f.tail, f.ac_type)) || {}, f.tail.toUpperCase()) && guessType(f.tail, f.ac_type) !== f.ac_type);
    if (wrong.length && confirm(`${wrong.length} logged flight${wrong.length > 1 ? 's have' : ' has'} an aircraft no. that belongs to another type (e.g. ${wrong[0].tail} logged as ${wrong[0].ac_type}). Correct ${wrong.length > 1 ? 'them' : 'it'} now?`)) {
      try { for (const f of wrong) { const n = await store.save({ ...f, ac_type: guessType(f.tail, f.ac_type) }); flights[flights.indexOf(f)] = n; } writeCache(); toast(wrong.length + ' corrected'); } catch (err) { toast('Failed: ' + errMsg(err)); }
    }
  };
  const crewNote = () => { const r = $('#crew_role').value; $('#crewNote').textContent = r === 'pilot' ? 'Pilot logbook: Captain, Co-pilot, columns 1–12.' : 'Aircrew logbook (Section 3): Pilot, Aircrew duty, Flight details, Day (1), Night (2), Total (3).'; $('#bfP').hidden = r !== 'pilot'; $('#bfC').hidden = r === 'pilot'; };
  $('#crew_role').onchange = crewNote; crewNote();
  $('#setPhoto').onchange = async e => { try { await savePhoto(e.target.files[0]); render(); } catch (err) { toast('Could not use that photo: ' + errMsg(err)); } };
  if ($('#rmPhoto')) $('#rmPhoto').onclick = async () => { try { await savePhoto(null); render(); } catch (err) { toast('Failed: ' + errMsg(err)); } };
  if (ui.scrollTo === 'fleet') { ui.scrollTo = ''; setTimeout(() => $('#fleet').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }
  $('#sf1').onsubmit = async e => {
    e.preventDefault();
    const bf = {}; BFK.forEach(([k]) => bf[k] = r1($('#bf_' + k).value));
    if ($('#crew_role').value !== 'pilot') { // aircrew B/F is Day and Night only: keep a pilot split unless the figures were changed
      const dN = r1($('#bfc_d').value), nN = r1($('#bfc_n').value);
      if (dN !== r1(bf.d1 + bf.d2 + bf.dd) || nN !== r1(bf.n1 + bf.n2 + bf.nd)) Object.assign(bf, { d1: dN, d2: 0, dd: 0, n1: nN, n2: 0, nd: 0 });
    }
    const ns = { ...settings, crew_role: $('#crew_role').value, rank: $('#rank').value.trim().toUpperCase(), full_name: $('#full_name').value.trim().toUpperCase(), unit: $('#unit').value.trim().toUpperCase(), base: $('#base').value.trim().toUpperCase(), short_name: $('#short_name').value.trim().toUpperCase(), bf, bf_note: $('#bf_note').value.trim() };
    try { await store.saveSettings(ns); settings = ns; writeCache(); shell(); render(); toast('Settings saved'); } catch (err) { toast('Failed: ' + errMsg(err)); }
  };
  if ($('#inst')) $('#inst').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('#inst').style.display = 'none'; };
  $('#expCsv').onclick = () => download('logbook-' + today() + '.csv', csvText(), 'text/csv');
  $('#expJson').onclick = () => download('logbook-backup-' + today() + '.json', JSON.stringify({ settings, flights }, null, 1), 'application/json');
  $('#imp').onchange = e => { const file = e.target.files[0]; if (file) file.text().then(importCsv); e.target.value = ''; };
  if ($('#out')) $('#out').onclick = async () => { await sb.auth.signOut(); };
  if ($('#resetDemo')) $('#resetDemo').onclick = () => { localStorage.removeItem(LK); location.reload(); };
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function csvText() {
  if (crewMode()) { const q = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = ['Date','Month','Day','Type','No','Pilot','Aircrew duty','Callsign','Route','Code','Day(1)','Night(2)','Total(3)','Spare(4)','Remarks'];
    return [head, ...sorted().map(f => { const d = f.date.split('-'); return [f.date, MON[+d[1] - 1], d[2], f.ac_type, f.tail, f.captain, f.duty || '', f.callsign, f.route, f.sortie || '', f1(dayH(f)), f1(night(f)), f1(tot(f)), f.spare || '', f.remarks || '']; })].map(r => r.map(q).join(',')).join('\n'); }
  const q = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const head = ['Date','Month','Day','Type','No','Captain','Co-pilot','Callsign','Route','D 1st(1)','D 2nd(2)','D Dual(3)','N 1st(4)','N 2nd(5)','N Dual(6)','Total(7)','Captain(8)','Sim(9)','Act(10)','App type(11)','App no(12)','Ldg day','Ldg night','Remarks'];
  return [head, ...sorted().map(f => { const d = f.date.split('-'); return [f.date, MON[+d[1] - 1], d[2], f.ac_type, f.tail, f.captain, f.copilot, f.callsign, f.route, ...COLS.map(k => f1(f[k])), f1(tot(f)), f1(f.cap), f1(f.sim), f1(f.act), (f.approaches || []).map(a => a.t).join(' / '), (f.approaches || []).map(a => a.n).join(' / '), f.ldg_day || '', f.ldg_night || '', f.remarks]; })].map(r => r.map(q).join(',')).join('\n');
}
function parseCsv(text) {
  const sep = text.split('\n')[0].includes('\t') ? '\t' : ',', rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"') inQ = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
// Our own CSV layout -> flight records. Returns null if the columns are not recognised.
function csvRecords(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return [];
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = re => h.findIndex(x => re.test(x));
  const C = { date: ix(/^date|tarikh/), type: ix(/^type$|jenis/), tail: ix(/^no$|^no\.|tail/), pilot: ix(/^pilot$/), duty: ix(/duty/), call: ix(/callsign/), route: ix(/route|laluan/), code: ix(/^code$|sortie/), day: ix(/^day ?\(1\)$/), night: ix(/^night ?\(2\)$/), spare: ix(/spare|\(4\)/), rem: ix(/remark/) };
  if (C.date >= 0 && C.day >= 0 && C.night >= 0 && C.duty >= 0) { // our aircrew layout
    const g = (r, i) => i >= 0 ? (r[i] || '').trim() : '';
    return rows.slice(1).map(r => {
      let d = g(r, C.date); const m = d.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/); if (m) d = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad(m[2]) + '-' + pad(m[1]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
      return { date: d, ac_type: g(r, C.type).toUpperCase() || guessType(g(r, C.tail)), tail: padTail(g(r, C.tail)), captain: g(r, C.pilot).toUpperCase(), copilot: '', duty: g(r, C.duty).toUpperCase(), callsign: g(r, C.call).toUpperCase(), route: g(r, C.route).toUpperCase(), sortie: g(r, C.code).toUpperCase(), spare: g(r, C.spare).toUpperCase(), role: 'c',
        d1: r1(g(r, C.day)), d2: 0, dd: 0, n1: r1(g(r, C.night)), n2: 0, nd: 0, cap: 0, sim: 0, act: 0, approaches: [], ldg_day: 0, ldg_night: 0, remarks: g(r, C.rem) };
    }).filter(Boolean);
  }
  const I = { date: ix(/^date|tarikh/), type: ix(/^type$|jenis/), tail: ix(/^no$|^no\.|tail/), capt: ix(/^captain$|1st pilot/), copi: ix(/co-?pilot/), call: ix(/callsign/), route: ix(/route|laluan/), c: COLS.map((_, i) => ix(new RegExp('\\(' + (i + 1) + '\\)'))), cap: ix(/\(8\)/), sim: ix(/\(9\)|^sim/), act: ix(/\(10\)|^act/), at: ix(/\(11\)|app type/), an: ix(/\(12\)|app no/), ld: ix(/ldg day/), ln: ix(/ldg night/), rmk: ix(/remark|catatan/) };
  if (I.date < 0 || I.c.some(x => x < 0)) return null;
  const g = (r, i) => i >= 0 ? (r[i] || '').trim() : '';
  const recs = rows.slice(1).map(r => {
    let d = g(r, I.date); const m = d.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/); if (m) d = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad(m[2]) + '-' + pad(m[1]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const ts = g(r, I.at).split(/[\/,]/).map(x => x.trim()).filter(Boolean), ns = g(r, I.an).split(/[\/,]/).map(x => parseInt(x) || 1);
    const o = { date: d, ac_type: g(r, I.type).toUpperCase() || guessType(g(r, I.tail)), tail: padTail(g(r, I.tail)), captain: g(r, I.capt).toUpperCase(), copilot: g(r, I.copi).toUpperCase() || 'SELF', callsign: g(r, I.call).toUpperCase(), route: g(r, I.route).toUpperCase(), role: 'm', cap: r1(g(r, I.cap)), sim: r1(g(r, I.sim)), act: r1(g(r, I.act)), approaches: ts.map((t, i) => ({ t, n: ns[i] || 1 })), ldg_day: parseInt(g(r, I.ld)) || 0, ldg_night: parseInt(g(r, I.ln)) || 0, remarks: g(r, I.rmk) };
    COLS.forEach((k, i) => o[k] = r1(g(r, I.c[i])));
    const nz = COLS.filter(k => o[k] > 0); if (nz.every(k => k === 'd1' || k === 'n1')) o.role = '1'; else if (nz.every(k => k === 'd2' || k === 'n2')) o.role = '2'; else if (nz.every(k => k === 'dd' || k === 'nd')) o.role = '3';
    return o;
  }).filter(Boolean);
  return recs;
}
async function importCsv(text) {
  const recs = csvRecords(text);
  if (recs === null) { // other layout: let the AI map the columns on the Scan page
    if (DEMO) return toast('CSV format not recognised: it needs Date and (1)–(6) columns');
    toast('Other CSV layout: reading it on the Scan page'); go('scan'); setTimeout(() => csvToScan(text, $('#main') || document.querySelector('main')), 200); return;
  }
  if (!recs.length) return toast('No valid rows found');
  const dupKey = f => f.date + '|' + f.tail + '|' + h1(tot(f));
  const have = new Set(flights.map(dupKey)), fresh = recs.filter(f => !have.has(dupKey(f)));
  const d = document.createElement('dialog');
  d.innerHTML = `<h2>Import ${recs.length} flights?</h2><p>${fresh.length} new, ${recs.length - fresh.length} already in your logbook (same date, aircraft no. and hours) will be skipped.<br>New hours: <b>${h1(fresh.reduce((a, f) => a + tot(f), 0))}</b></p><div class="btns"><button class="btn" id="go" ${fresh.length ? '' : 'disabled'}>Import</button><button class="btn ghost" id="no">Cancel</button></div>`;
  document.body.appendChild(d); d.showModal();
  $('#no', d).onclick = () => { d.close(); d.remove(); };
  $('#go', d).onclick = async () => {
    $('#go', d).disabled = true;
    try { const saved = await store.insertMany(fresh); flights.push(...saved); writeCache(); toast(saved.length + (saved.length === 1 ? ' flight' : ' flights') + ' imported'); d.close(); d.remove(); go('log'); }
    catch (e) { toast('Import failed: ' + errMsg(e)); $('#go', d).disabled = false; }
  };
}

/* ================= boot ================= */
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; const b = $('#inst'); if (b) b.style.display = ''; });
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // a new version takes over as soon as it is installed; reload once so the page uses it
  const hadSw = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSw && !reloaded) { reloaded = true; location.reload(); } });
}

async function startApp() {
  readCache();
  if (flights.length || DEMO) { shell(); render(); }
  try { await loadAll(); } catch (e) { toast(navigator.onLine ? 'Could not load data: ' + errMsg(e) : 'Offline: showing saved data'); }
  shell(); render();
}
// Everything typed is kept in capitals, as in the paper logbook (email and password excepted).
document.addEventListener('input', e => {
  const el = e.target; if (!el.matches || !el.matches('input:not([type]),input[type=text],input[type=search],textarea')) return;
  const u = el.value.toUpperCase(); if (u === el.value) return;
  const a = el.selectionStart, b = el.selectionEnd; el.value = u; try { el.setSelectionRange(a, b); } catch (x) {}
}, true);
async function boot() {
  if (DEMO) { startApp(); return; }
  if (!window.supabase || !CFG.supabaseUrl) { $('#app').innerHTML = '<div class="splash"><b>AVTR Logbook</b><span>Cannot connect. Check your internet and try again.</span></div>'; return; }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') setTimeout(askNewPassword, 300);
    const u = session?.user || null;
    if (u && (!user || user.id !== u.id)) { user = u; if (/[=&]/.test(location.hash)) history.replaceState(null, '', location.pathname + '#home'); setTimeout(startApp, 0); }
    else if (!u) { user = null; flights = []; settings = { ...DEF_SETTINGS }; viewAuth(); }
  });
}
boot();
})();
