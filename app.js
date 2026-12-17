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
const BASE = ['SZB','KUA','BKI','LBU','TWU','KCH','BWH','GK','VTE','SDK','MYY','PEN','JHB'];
const COLS = ['d1','d2','dd','n1','n2','nd'];
const COLN = ['1st Pilot','2nd Pilot','Dual','1st Pilot','2nd Pilot','Dual'];
const BFK = [['d1','(1) Hari 1st Pilot'],['d2','(2) Hari 2nd Pilot'],['dd','(3) Hari Dual'],['n1','(4) Malam 1st Pilot'],['n2','(5) Malam 2nd Pilot'],['nd','(6) Malam Dual'],['cap','(8) Captain'],['sim','(9) Sim'],['act','(10) Act']];
const DEMO = new URLSearchParams(location.search).has('demo');

const tot = f => r1(COLS.reduce((a, k) => a + (+f[k] || 0), 0));
const night = f => r1((+f.n1 || 0) + (+f.n2 || 0) + (+f.nd || 0));
const zero = () => ({ d1: 0, d2: 0, dd: 0, n1: 0, n2: 0, nd: 0, t: 0, cap: 0, sim: 0, act: 0, n: 0, apps: {}, types: new Set(), ldd: 0, ldn: 0 });
function addTo(s, f) {
  COLS.forEach(k => s[k] += +f[k] || 0);
  s.t += tot(f); s.cap += +f.cap || 0; s.sim += +f.sim || 0; s.act += +f.act || 0; s.n++;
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
const plus = (a, b) => { const s = zero(); ['d1','d2','dd','n1','n2','nd','t','cap','sim','act'].forEach(k => s[k] = (a[k] || 0) + (b[k] || 0)); return s; };
const appsTxt = o => Object.entries(o).map(([t, n]) => t + ' ' + pad(n)).join(' / ');
const sorted = () => [...flights].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.created_at || '').localeCompare(String(b.created_at || '')));
function toast(t) { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => e.style.display = 'none', 2600); }
const errMsg = e => e?.message || e?.error_description || String(e);

/* ================= state ================= */
let sb = null, user = null, flights = [], editId = null, role = '2', apps = [], deferredInstall = null;
const DEF_SETTINGS = { full_name: '', rank: '', unit: 'UNIT NO 20 SKN TUDM SUBANG', bf: {}, bf_note: '' };
let settings = { ...DEF_SETTINGS };
const ui = { year: '', q: '', range: '12m', from: '', to: '', pFrom: '', pTo: '', rows: 26 };
try { Object.assign(ui, JSON.parse(localStorage.getItem('lb.ui') || '{}')); } catch (e) {}
const saveUi = () => { try { localStorage.setItem('lb.ui', JSON.stringify(ui)); } catch (e) {} };

/* ================= data layers ================= */
const FIELDS = ['date','ac_type','tail','captain','copilot','callsign','route','role','d1','d2','dd','n1','n2','nd','cap','sim','act','approaches','ldg_day','ldg_night','remarks'];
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
    const row = { ...pick(f), updated_at: new Date().toISOString() };
    const q = f.id ? sb.from('flights').update(row).eq('id', f.id) : sb.from('flights').insert(row);
    const { data, error } = await q.select().single();
    if (error) throw error;
    return norm(data);
  },
  async insertMany(rows) {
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
    const row = { user_id: user.id, full_name: s.full_name, rank: s.rank, unit: s.unit, bf: s.bf, bf_note: s.bf_note, updated_at: new Date().toISOString() };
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
    out.push({ id: 'D' + i, date: ymd(d), ac_type: 'C130H-30', tail: 'M30-' + pad(9 + (i % 6)), captain: caps[i % 4], copilot: 'SELF', callsign: r[0], route: r[1], role: '2', d1: 0, d2: r1(t - Math.min(n, t)), dd: 0, n1: 0, n2: Math.min(n, t), nd: 0, cap: 0, sim: i % 2 ? 0.3 : 0, act: i % 4 === 1 ? 0.5 : 0, approaches: i % 2 ? [{ t: i % 3 ? 'ILS' : 'VOR', n: 1 }] : [], ldg_day: 1, ldg_night: n ? 1 : 0, remarks: '', created_at: d.toISOString() });
  }
  return out;
}
let store = DEMO ? Local : Remote;
const cacheKey = () => 'lb.cache.' + (user?.id || 'demo');
const writeCache = () => { if (DEMO) return; try { localStorage.setItem(cacheKey(), JSON.stringify({ flights, settings })); } catch (e) {} };
function readCache() { try { const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); if (c) { flights = (c.flights || []).map(norm); settings = { ...DEF_SETTINGS, ...(c.settings || {}) }; } } catch (e) {} }

async function loadAll() {
  const [fl, st] = await Promise.all([store.list(), store.getSettings()]);
  flights = fl; settings = { ...DEF_SETTINGS, ...(st || {}) }; writeCache();
}

/* ================= icons ================= */
const IC = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h12a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path d="M8 9h7M8 13h7"/></svg>',
  add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>',
  stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>'
};
const PLANE = '<svg viewBox="0 0 480 300" aria-label="Pesawat angkut empat enjin dilihat dari atas" fill="none"><g stroke="#fff" stroke-width="3" stroke-linejoin="round"><path d="M240 20c10 0 14 14 14 34v66l170 40v22l-170-18v62l46 26v16l-60-12-60 12v-16l46-26v-62l-170 18v-22l170-40V54c0-20 4-34 14-34z" fill="rgba(255,255,255,.12)"/><rect x="120" y="128" width="18" height="34" rx="6"/><rect x="168" y="118" width="18" height="34" rx="6"/><rect x="294" y="118" width="18" height="34" rx="6"/><rect x="342" y="128" width="18" height="34" rx="6"/></g><g stroke="rgba(255,255,255,.35)" stroke-width="1.5" stroke-dasharray="4 8"><path d="M20 280h440"/><path d="M20 250h440"/></g></svg>';

/* ================= auth ================= */
function viewAuth(mode = 'login', note = '') {
  $('#app').innerHTML = `
  <div class="auth">
    <div class="art">
      <div><div class="brand">AVTR Logbook</div><p style="opacity:.85;max-width:34em">Isi penerbangan dalam 30 saat. Jam diagih ikut kolum buku, statistik dikira sendiri, dan PDF dicetak ikut format logbook.</p></div>
      ${PLANE}
      <div class="hint" style="color:#fff;opacity:.8">Data anda disimpan dalam akaun anda sendiri. Hanya anda yang boleh baca.</div>
    </div>
    <div class="form">
      <form class="card" id="authf">
        <h2>${mode === 'login' ? 'Log masuk' : mode === 'signup' ? 'Daftar akaun' : 'Lupa kata laluan'}</h2>
        ${note ? `<p class="hint" style="color:var(--blue2);font-weight:600">${esc(note)}</p>` : ''}
        <div class="row"><div><label for="em">Emel</label><input id="em" type="email" autocomplete="email" required></div></div>
        ${mode !== 'reset' ? `<div class="row"><div><label for="pw">Kata laluan</label><input id="pw" type="password" minlength="6" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required></div></div>` : ''}
        <button class="btn big" type="submit">${mode === 'login' ? 'Log masuk' : mode === 'signup' ? 'Daftar' : 'Hantar pautan reset'}</button>
        <p class="hint" style="margin:14px 0 0;display:flex;gap:14px;flex-wrap:wrap">
          ${mode !== 'login' ? '<a href="#" data-m="login">Log masuk</a>' : ''}
          ${mode !== 'signup' ? '<a href="#" data-m="signup">Daftar akaun baru</a>' : ''}
          ${mode !== 'reset' ? '<a href="#" data-m="reset">Lupa kata laluan?</a>' : ''}
          <a href="?demo">Cuba demo</a>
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
        if (!data.session) viewAuth('login', 'Semak emel anda dan tekan pautan pengesahan, kemudian log masuk.');
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); if (error) throw error;
        viewAuth('login', 'Pautan reset kata laluan telah dihantar ke emel anda.');
      }
    } catch (err) {
      const m = errMsg(err);
      toast(/invalid login/i.test(m) ? 'Emel atau kata laluan salah' : /not confirmed/i.test(m) ? 'Emel belum disahkan. Semak inbox anda.' : m);
    } finally { btn.disabled = false; }
  };
}
function askNewPassword() {
  const d = document.createElement('dialog');
  d.innerHTML = '<form method="dialog" id="npf"><h2>Kata laluan baru</h2><div class="row"><div><label for="np">Kata laluan baru</label><input id="np" type="password" minlength="6" autocomplete="new-password" required></div></div><button class="btn big">Simpan</button></form>';
  document.body.appendChild(d); d.showModal();
  $('#npf', d).onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: $('#np', d).value }); if (error) return toast(errMsg(error)); d.close(); d.remove(); toast('Kata laluan dikemas kini'); };
}

/* ================= shell + router ================= */
const ROUTES = { home: 'Utama', log: 'Buku log', add: 'Tambah', stats: 'Statistik', print: 'Cetak PDF', settings: 'Tetapan' };
const curRoute = () => { const h = location.hash.slice(1); return ROUTES[h] ? h : 'home'; };
function shell() {
  $('#app').innerHTML = `
  <header class="top"><div class="wrap">
    <div class="bar"><a class="brand" href="#home">AVTR Logbook</a><div class="who">${DEMO ? 'Mod demo · <a href="./" style="color:#fff">log masuk</a>' : esc(settings.rank ? settings.rank + ' ' + settings.full_name : (user?.email || ''))}</div></div>
    <nav class="tabs">${Object.entries(ROUTES).map(([k, v]) => `<a href="#${k}" data-r="${k}">${v}</a>`).join('')}</nav>
  </div></header>
  <main class="wrap" id="main"></main>
  <nav class="bnav">
    <a href="#home" data-r="home">${IC.home}<span>Utama</span></a>
    <a href="#log" data-r="log">${IC.log}<span>Buku log</span></a>
    <a href="#add" data-r="add" class="add"><span class="ic">${IC.add}</span><span style="color:var(--blue2)">Tambah</span></a>
    <a href="#stats" data-r="stats">${IC.stats}<span>Statistik</span></a>
    <a href="#settings" data-r="settings">${IC.more}<span>Lagi</span></a>
  </nav>`;
}
function render() {
  if (!$('#main')) shell();
  const r = curRoute();
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === r || (r === 'print' && a.dataset.r === 'settings' && a.closest('.bnav'))));
  const m = $('#main');
  ({ home: viewHome, log: viewLog, add: viewAdd, stats: viewStats, print: viewPrint, settings: viewSettings })[r](m);
}
addEventListener('hashchange', () => { if (/[=&]/.test(location.hash)) return; if (curRoute() !== 'add') editId = null; render(); scrollTo(0, 0); });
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
  return `<div class="cols">${series.map(s => `<div title="${monLabel(s.k)}: ${h1(s.v)} jam"><b>${s.v ? h1(s.v) : ''}</b><i class="${s.k === curKey ? 'cur' : ''}" style="height:${(s.v / max) * 100}%"></i><em>${MON[+s.k.slice(5) - 1].slice(0, 3)}</em></div>`).join('')}</div>`;
}
function viewHome(m) {
  const now = new Date(), key = now.getFullYear() + '-' + pad(now.getMonth() + 1), all = sorted();
  const bf = bfTotals(), s = sumOf(all), grand = plus(bf, s);
  const d90 = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90));
  const mon = sumOf(all.filter(f => f.date.startsWith(key))), l90 = sumOf(all.filter(f => f.date >= d90)), yr = sumOf(all.filter(f => f.date.startsWith(String(now.getFullYear()))));
  const last = all[all.length - 1], days = last ? Math.round((parseD(today()) - parseD(last.date)) / 864e5) : null;
  m.innerHTML = `
  <div class="head"><h1>${all.length ? h1(grand.t) + ' jam' : 'Selamat datang'}</h1><a class="btn" href="#add">${IC.add.replace('<svg', '<svg width="18" height="18"')} Tambah penerbangan</a></div>
  <div class="stack">
    <div class="kpis">
      <div class="kpi hero"><b class="num">${h1(grand.t)}</b><span>Jumlah jam (C/F)</span></div>
      <div class="kpi"><b class="num">${h1(mon.t)}</b><span>${MON[now.getMonth()]} · ${mon.n} sortie</span></div>
      <div class="kpi"><b class="num">${h1(l90.t)}</b><span>90 hari lepas</span></div>
      <div class="kpi"><b class="num">${h1(yr.t)}</b><span>Tahun ${now.getFullYear()}</span></div>
    </div>
    <div class="grid2">
      <div class="card"><h2>Jam terbang 12 bulan</h2>${colsChart(monthSeries(all, key, 12), key)}
        <div class="row" style="margin:16px 0 0">
          <div><span class="hint">Malam (keseluruhan)</span><br><b class="num">${h1(grand.n1 + grand.n2 + grand.nd)}</b></div>
          <div><span class="hint">Instrumen sim + act</span><br><b class="num">${h1(grand.sim + grand.act)}</b></div>
          <div><span class="hint">Terbang terakhir</span><br><b class="num">${days === null ? '–' : days === 0 ? 'Hari ini' : days + ' hari lalu'}</b></div>
        </div>
      </div>
      <div class="card"><h2>Terkini</h2>${recentList(all.slice(-6).reverse())}
        ${all.length ? '<a class="btn ghost" href="#log" style="margin-top:12px">Buka buku log</a>' : ''}</div>
    </div>
    ${!all.length && !DEMO ? `<div class="card"><h2>Mula di sini</h2><p>1. Pergi ke <a href="#settings">Tetapan</a> dan masukkan angka <b>Totals brought forward</b> dari buku anda.<br>2. Tekan <a href="#add">Tambah</a> untuk isi penerbangan pertama.<br>3. Ada CSV dari app lama? Import di <a href="#settings">Tetapan</a>.</p></div>` : ''}
  </div>`;
  bindRecent(m);
}
function recentList(list) {
  if (!list.length) return '<div class="empty">Belum ada penerbangan.</div>';
  return '<ul class="list">' + list.map(f => { const d = f.date.split('-'); return `<li class="click" data-id="${esc(f.id)}"><span><b>${esc(d[2] + ' ' + MON[+d[1] - 1] + ' ' + d[0])}</b> · ${esc(f.tail)}<br><small>${esc(f.callsign)} ${esc(f.route)}</small></span><b class="num">${h1(tot(f))}</b></li>`; }).join('') + '</ul>';
}
function bindRecent(m) { $$('[data-id]', m).forEach(el => el.onclick = () => openEdit(el.dataset.id)); }
function openEdit(id) { editId = id; go('add'); }

/* ================= add / edit ================= */
function viewAdd(m) {
  const f = editId ? flights.find(x => x.id === editId) : null;
  if (editId && !f) editId = null;
  const last = sorted().slice(-1)[0];
  const v = f || { date: today(), ac_type: last?.ac_type || 'C130H-30', tail: last?.tail || '', copilot: 'SELF', role: last?.role && last.role !== 'm' ? last.role : '2' };
  role = v.role || '2'; apps = (f?.approaches || []).map(a => ({ ...a }));
  const lists = suggestions();
  m.innerHTML = `
  <div class="head"><h1>${f ? 'Ubah penerbangan' : 'Tambah penerbangan'}</h1>${f ? '<button class="btn ghost" type="button" id="dup">Salin sebagai baru</button>' : ''}</div>
  <div class="grid2">
  <form class="card" id="ff" autocomplete="off">
    <div class="row">
      <div><label for="date">Tarikh</label><input type="date" id="date" required value="${esc(v.date)}"></div>
      <div><label for="ac_type">Jenis pesawat</label><input id="ac_type" list="dl1" required value="${esc(v.ac_type)}"></div>
      <div><label for="tail">No. pesawat</label><input id="tail" list="dl2" placeholder="M30-14" required value="${esc(v.tail)}"></div>
    </div>
    <div class="row">
      <div><label for="captain">Captain / 1st Pilot</label><input id="captain" list="dl3" placeholder="MEJ …" value="${esc(v.captain)}"></div>
      <div><label for="copilot">Co-pilot / Crew</label><input id="copilot" list="dl4" value="${esc(v.copilot)}"></div>
    </div>
    <div class="row">
      <div><label for="callsign">Callsign / misi</label><input id="callsign" list="dl5" placeholder="RMF 182A" value="${esc(v.callsign)}"></div>
      <div style="grid-column:span 2"><label for="route">Laluan</label><input id="route" placeholder="SZB-BKI-LBU-SZB" value="${esc(v.route)}"></div>
    </div>
    <div class="chips" id="stations" style="margin:-4px 0 12px">${lists.stations.map(s => `<button type="button" class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('')}<button type="button" class="chip" data-s="⌫">⌫ undur</button></div>
    <div class="zone">
      <h3>Masa penerbangan</h3>
      <div class="row" style="margin-bottom:8px">
        <div><label for="tot">Jumlah (jam)</label><input id="tot" type="number" step="0.1" min="0" inputmode="decimal" placeholder="9.1" value="${f ? h1(tot(f)) : ''}"></div>
        <div><label for="night">Daripadanya malam</label><input id="night" type="number" step="0.1" min="0" inputmode="decimal" placeholder="0.0" value="${f ? f1(night(f)) : ''}"></div>
        <div><label for="cap">Kolum Captain (8)</label><input id="cap" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(f.cap) : ''}"></div>
      </div>
      <label>Peranan anda</label>
      <div class="seg" id="role">${[['1','1st Pilot'],['2','2nd Pilot'],['3','Dual'],['m','Manual']].map(([k, l]) => `<button type="button" data-r="${k}">${l}</button>`).join('')}</div>
      <div id="manual" style="display:none;margin-top:10px"><div class="hint">Isi terus kolum 1–6.</div>
        <div class="row" style="margin-top:6px">${COLS.map((k, i) => `<div><label for="m_${k}">(${i + 1}) ${i < 3 ? 'Hari' : 'Malam'} ${COLN[i]}</label><input id="m_${k}" type="number" step="0.1" min="0" value="${f ? f1(f[k]) : ''}"></div>`).join('')}</div>
      </div>
      <div class="row" style="margin:10px 0 0">
        <div><label for="ldg_day">Landing hari</label><input id="ldg_day" type="number" min="0" step="1" inputmode="numeric" value="${f?.ldg_day || ''}"></div>
        <div><label for="ldg_night">Landing malam</label><input id="ldg_night" type="number" min="0" step="1" inputmode="numeric" value="${f?.ldg_night || ''}"></div>
      </div>
    </div>
    <div class="zone">
      <h3>Instrument flying</h3>
      <div class="row" style="margin-bottom:6px">
        <div><label for="sim">Sim (9)</label><input id="sim" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(f.sim) : ''}"></div>
        <div><label for="act">Act (10)</label><input id="act" type="number" step="0.1" min="0" inputmode="decimal" value="${f ? f1(f.act) : ''}"></div>
      </div>
      <label>Approach: tekan untuk tambah, tekan dalam senarai untuk kurangkan</label>
      <div class="chips" id="appBtns">${APPS.map(t => `<button type="button" class="chip" data-a="${t}">+ ${t}</button>`).join('')}</div>
      <div class="chips" id="appList"></div>
    </div>
    <div class="row"><div><label for="remarks">Catatan (tak masuk buku)</label><input id="remarks" value="${esc(v.remarks)}"></div></div>
    <div class="btns">
      <button class="btn" type="submit" id="save">${f ? 'Simpan perubahan' : 'Simpan penerbangan'}</button>
      <a class="btn ghost" href="#${f ? 'log' : 'home'}">Batal</a>
      ${f ? '<button class="btn danger" type="button" id="del">Padam</button>' : ''}
    </div>
  </form>
  <div class="card" style="position:sticky;top:12px"><h2>Tulis dalam buku begini</h2><div class="scroll"><table id="prev"></table></div><p class="hint">Baris ini sama susunan dengan logbook: kiri (Bulan → Duty) dan kanan (kolum 1–12).</p></div>
  </div>
  ${['dl1','dl2','dl3','dl4','dl5'].map((id, i) => `<datalist id="${id}">${lists.dl[i].map(x => `<option value="${esc(x)}">`).join('')}</datalist>`).join('')}`;
  setRole(role); drawApps();
  const form = $('#ff');
  form.oninput = preview;
  $('#role').onclick = e => { const b = e.target.closest('button'); if (b) setRole(b.dataset.r); };
  $('#appBtns').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = apps.find(x => x.t === b.dataset.a); a ? a.n++ : apps.push({ t: b.dataset.a, n: 1 }); drawApps(); };
  $('#appList').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const a = apps[+b.dataset.i]; if (--a.n <= 0) apps.splice(+b.dataset.i, 1); drawApps(); };
  $('#stations').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; const r = $('#route'), p = r.value.trim().split('-').filter(Boolean); b.dataset.s === '⌫' ? p.pop() : p.push(b.dataset.s); r.value = p.join('-'); preview(); };
  if (f) {
    let armed = 0;
    $('#del').onclick = async () => {
      if (Date.now() - armed > 3000) { armed = Date.now(); $('#del').textContent = 'Tekan lagi untuk padam'; return; }
      try { await store.del(f.id); flights = flights.filter(x => x.id !== f.id); writeCache(); editId = null; toast('Dipadam'); go('log'); } catch (e) { toast('Gagal padam: ' + errMsg(e)); }
    };
    $('#dup').onclick = () => { editId = null; $('#date').value = today(); $('#save').textContent = 'Simpan penerbangan'; $('#dup').remove(); $('#del').remove(); $('h1', m).textContent = 'Tambah penerbangan (salinan)'; preview(); };
  }
  form.onsubmit = async e => {
    e.preventDefault();
    const c = computeCols();
    if (!COLS.some(k => c[k] > 0)) { toast('Masukkan jumlah masa'); $('#tot').focus(); return; }
    const up = id => $('#' + id).value.trim().toUpperCase();
    const rec = { id: editId || null, created_at: f?.created_at, date: $('#date').value, ac_type: up('ac_type'), tail: up('tail'), captain: up('captain'), copilot: up('copilot'), callsign: up('callsign'), route: up('route'), role, ...c, cap: r1($('#cap').value), sim: r1($('#sim').value), act: r1($('#act').value), approaches: apps.map(a => ({ t: a.t, n: a.n })), ldg_day: parseInt($('#ldg_day').value) || 0, ldg_night: parseInt($('#ldg_night').value) || 0, remarks: $('#remarks').value.trim() };
    const btn = $('#save'); btn.disabled = true;
    try {
      const saved = await store.save(rec);
      const i = flights.findIndex(x => x.id === saved.id); if (i >= 0) flights[i] = saved; else flights.push(saved);
      writeCache();
      toast(editId ? 'Perubahan disimpan' : 'Penerbangan disimpan ✓');
      const wasEdit = !!editId; editId = null;
      if (wasEdit) go('log'); else { render(); scrollTo(0, 0); }
    } catch (err) { toast('Gagal simpan: ' + errMsg(err)); btn.disabled = false; }
  };
}
function suggestions() {
  const u = k => { const c = {}; flights.forEach(f => { const v = (f[k] || '').trim(); if (v) c[v] = (c[v] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 50); };
  const cnt = {}; flights.forEach(f => (f.route || '').split(/[-\s]+/).filter(Boolean).forEach(s => cnt[s] = (cnt[s] || 0) + 1));
  return {
    stations: [...new Set([...Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]), ...BASE])].slice(0, 18),
    dl: [[...new Set([...u('ac_type'), 'C130H-30', 'C130H'])], u('tail'), u('captain'), [...new Set([...u('copilot'), 'SELF'])], u('callsign')]
  };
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
  const c = computeCols(), t = r1(COLS.reduce((a, k) => a + c[k], 0)), dt = ($('#date').value || '--').split('-');
  const up = id => esc($('#' + id).value.trim().toUpperCase());
  const duty = [up('callsign'), $('#route').value.trim() ? '(' + up('route') + ')' : ''].filter(Boolean).join(' ');
  const cells = [['Bulan', dt[1] ? MON[+dt[1] - 1] : ''], ['Tarikh', esc(dt[2])], ['Type', up('ac_type')], ['No.', up('tail')], ['Captain', up('captain')], ['Co-pilot', up('copilot')], ['Duty', duty]]
    .concat(COLS.map((k, i) => ['(' + (i + 1) + ')', f1(c[k])]))
    .concat([['(7)', '<b>' + f1(t) + '</b>'], ['(8)', f1($('#cap').value)], ['(9)', f1($('#sim').value)], ['(10)', f1($('#act').value)], ['(11)', esc(apps.map(a => a.t).join(', '))], ['(12)', esc(apps.map(a => pad(a.n)).join(', '))]]);
  $('#prev').innerHTML = cells.map(([h, v]) => `<tr><th style="text-align:left">${h}</th><td class="l">${v || '<span class="hint">–</span>'}</td></tr>`).join('');
}

/* ================= log (book view) ================= */
const HEAD = `<tr><th rowspan="2">Bulan</th><th rowspan="2">Tarikh</th><th rowspan="2">Type</th><th rowspan="2">No.</th><th rowspan="2">Captain / 1st Pilot</th><th rowspan="2">Co-pilot</th><th rowspan="2">Duty</th><th colspan="3">Day flying</th><th colspan="3">Night flying</th><th rowspan="2">Total<br>(7)</th><th rowspan="2">Capt<br>(8)</th><th rowspan="2">Sim<br>(9)</th><th rowspan="2">Act<br>(10)</th><th rowspan="2">Type<br>(11)</th><th rowspan="2">No<br>(12)</th></tr><tr>${COLN.map((c, i) => `<th>${c}<br>(${i + 1})</th>`).join('')}</tr>`;
function rowHtml(f) {
  const d = f.date.split('-'), duty = [f.callsign, f.route ? '(' + f.route + ')' : ''].filter(Boolean).join(' ');
  return `<tr class="f" data-id="${esc(f.id)}"><td>${MON[+d[1] - 1]}</td><td>${d[2]}</td><td>${esc(f.ac_type)}</td><td>${esc(f.tail)}</td><td class="l">${esc(f.captain)}</td><td>${esc(f.copilot)}</td><td class="l">${esc(duty)}</td>${COLS.map(k => `<td>${f1(f[k])}</td>`).join('')}<td><b>${f1(tot(f))}</b></td><td>${f1(f.cap)}</td><td>${f1(f.sim)}</td><td>${f1(f.act)}</td><td>${esc((f.approaches || []).map(a => a.t).join(', '))}</td><td>${esc((f.approaches || []).map(a => pad(a.n)).join(', '))}</td></tr>`;
}
const totRow = (cls, label, s, extra = '') => `<tr class="${cls}"><td colspan="7" class="l">${label}</td>${COLS.map(k => `<td>${f1(s[k])}</td>`).join('')}<td>${h1(s.t)}</td><td>${f1(s.cap)}</td><td>${f1(s.sim)}</td><td>${f1(s.act)}</td><td colspan="2">${esc(extra)}</td></tr>`;
function viewLog(m) {
  const all = sorted(), yrs = [...new Set(all.map(f => f.date.slice(0, 4)))].sort().reverse();
  if (!yrs.includes(ui.year)) ui.year = yrs[0] || '';
  m.innerHTML = `<div class="head"><h1>Buku log</h1><a class="btn" href="#add">Tambah</a></div>
  <div class="btns noprint" style="margin-bottom:16px">
    <select id="yr" style="width:auto" aria-label="Tahun">${yrs.map(y => `<option ${y === ui.year ? 'selected' : ''}>${y}</option>`).join('')}<option value="*" ${ui.year === '*' ? 'selected' : ''}>Semua tahun</option></select>
    <input id="q" type="search" placeholder="Cari captain, no. pesawat, laluan…" value="${esc(ui.q)}" style="flex:1;min-width:200px;width:auto">
    <a class="btn ghost" href="#print">Cetak PDF</a>
  </div><div id="book"></div>`;
  const draw = () => {
    if (!all.length) { $('#book').innerHTML = '<div class="empty">Belum ada penerbangan. <a href="#add">Tambah yang pertama</a>.</div>'; return; }
    const q = ui.q.trim().toUpperCase(), run = bfTotals(), months = {};
    all.forEach(f => (months[f.date.slice(0, 7)] = months[f.date.slice(0, 7)] || []).push(f));
    let html = '';
    Object.keys(months).sort().forEach(k => {
      const list = months[k], s = sumOf(list), bf = { ...run }; Object.assign(run, plus(run, s));
      if (ui.year !== '*' && k.slice(0, 4) !== ui.year) return;
      const shown = q ? list.filter(f => [f.captain, f.tail, f.route, f.callsign, f.copilot, f.remarks].join(' ').toUpperCase().includes(q)) : list;
      if (q && !shown.length) return;
      html = `<div class="month"><h3><span>${monLabel(k)}</span><span class="hint">${s.n} sortie · ${h1(s.t)} jam · ${esc([...s.types].join(', '))}</span></h3><div class="scroll"><table>${HEAD}${q ? '' : totRow('bf', 'Totals brought forward', bf)}${shown.map(rowHtml).join('')}${q ? '' : totRow('sum', 'Ringkasan untuk bulan ' + MON[+k.slice(5) - 1] + ' ' + k.slice(2, 4), s, appsTxt(s.apps)) + totRow('bf', 'Totals carried forward', run)}</table></div></div>` + html;
    });
    $('#book').innerHTML = html || '<div class="empty">Tiada padanan.</div>';
    bindRecent($('#book'));
  };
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
  if (!e.length) return '<p class="hint">Tiada data.</p>';
  return e.map(([k, v]) => `<div class="hbar"><span title="${esc(k)}">${esc(k)}</span><span class="t"><i style="width:${(v / max) * 100}%"></i></span><b>${unit === 'h' ? h1(v) : v}</b></div>`).join('');
}
function viewStats(m) {
  const [a, b] = rangeOf(), list = sorted().filter(f => f.date >= a && f.date <= b), s = sumOf(list);
  const by = (fn, val = tot) => { const o = {}; list.forEach(f => { const k = fn(f); if (k) o[k] = (o[k] || 0) + val(f); }); return o; };
  const st = {}; list.forEach(f => new Set((f.route || '').split(/[-\s]+/).filter(Boolean)).forEach(x => st[x] = (st[x] || 0) + 1));
  const nightT = s.n1 + s.n2 + s.nd, roleT = [['1st Pilot', s.d1 + s.n1, '#1240e0'], ['2nd Pilot', s.d2 + s.n2, '#5b7cff'], ['Dual', s.dd + s.nd, '#c4122f']];
  const first = list[0]?.date.slice(0, 7), lastK = (list[list.length - 1]?.date || today()).slice(0, 7);
  const spanM = first ? (+lastK.slice(0, 4) - +first.slice(0, 4)) * 12 + (+lastK.slice(5) - +first.slice(5)) + 1 : 12;
  const years = {}; list.forEach(f => addTo(years[f.date.slice(0, 4)] = years[f.date.slice(0, 4)] || zero(), f));
  const chips = [['12m', '12 bulan'], ['ytd', 'Tahun ini'], ['ly', 'Tahun lepas'], ['all', 'Semua'], ['custom', 'Pilih tarikh']];
  m.innerHTML = `<div class="head"><h1>Statistik</h1></div>
  <div class="chips" id="rng" style="margin-bottom:10px">${chips.map(([k, l]) => `<button class="chip ${ui.range === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
  ${ui.range === 'custom' ? `<div class="row" style="max-width:420px"><div><label for="sf">Dari</label><input type="date" id="sf" value="${esc(ui.from)}"></div><div><label for="stt">Hingga</label><input type="date" id="stt" value="${esc(ui.to)}"></div></div>` : ''}
  <div class="stack">
    <div class="kpis">
      <div class="kpi hero"><b class="num">${h1(s.t)}</b><span>Jam dalam tempoh</span></div>
      <div class="kpi"><b class="num">${s.n}</b><span>Sortie · purata ${s.n ? h1(s.t / s.n) : '0.0'} jam</span></div>
      <div class="kpi"><b class="num">${h1(nightT)}</b><span>Malam · ${s.t ? Math.round(nightT / s.t * 100) : 0}%</span></div>
      <div class="kpi"><b class="num">${h1(s.sim + s.act)}</b><span>Instrumen · ${Object.values(s.apps).reduce((x, y) => x + y, 0)} approach</span></div>
    </div>
    <div class="card"><h2>${spanM <= 24 ? 'Jam ikut bulan' : 'Jam ikut tahun'}</h2>${spanM <= 24 ? colsChart(monthSeries(list, lastK, Math.max(6, Math.min(24, spanM))), today().slice(0, 7)) : colsChartYears(years)}</div>
    <div class="card"><h2>Peranan</h2><div class="split">${roleT.map(([l, v, c]) => `<i style="width:${s.t ? v / s.t * 100 : 0}%;background:${c}" title="${l}"></i>`).join('')}</div>
      <div class="row" style="margin:10px 0 0">${roleT.map(([l, v, c]) => `<div><span class="hint"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${c}"></span> ${l}</span><br><b class="num">${h1(v)}</b> <span class="hint">jam</span></div>`).join('')}<div><span class="hint">Landing hari / malam</span><br><b class="num">${s.ldd} / ${s.ldn}</b></div></div></div>
    <div class="grid3">
      <div class="card"><h3>Jam ikut no. pesawat</h3>${hbars(by(f => f.tail), 'h')}</div>
      <div class="card"><h3>Jam bersama captain</h3>${hbars(by(f => f.captain), 'h')}</div>
      <div class="card"><h3>Stesen paling kerap (sortie)</h3>${hbars(st)}</div>
      <div class="card"><h3>Jam ikut jenis pesawat</h3>${hbars(by(f => f.ac_type), 'h')}</div>
      <div class="card"><h3>Jam ikut callsign</h3>${hbars(by(f => (f.callsign || '').split(' ')[0]), 'h')}</div>
      <div class="card"><h3>Approach ikut jenis</h3>${hbars(s.apps)}</div>
    </div>
    <div class="card"><h2>Ringkasan tahunan</h2><div class="scroll"><table><tr><th>Tahun</th><th>Sortie</th><th>Hari</th><th>Malam</th><th>Jumlah</th><th>Captain</th><th>Sim</th><th>Act</th></tr>${Object.keys(years).sort().reverse().map(y => { const v = years[y]; return `<tr><td><b>${y}</b></td><td>${v.n}</td><td>${h1(v.d1 + v.d2 + v.dd)}</td><td>${h1(v.n1 + v.n2 + v.nd)}</td><td><b>${h1(v.t)}</b></td><td>${f1(v.cap)}</td><td>${f1(v.sim)}</td><td>${f1(v.act)}</td></tr>`; }).join('') || '<tr><td colspan="8">Tiada data</td></tr>'}</table></div></div>
  </div>`;
  $('#rng').onclick = e => { const c = e.target.closest('[data-k]'); if (c) { ui.range = c.dataset.k; saveUi(); viewStats(m); } };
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
    const body = p.map(l => l.f ? rowHtml(l.f) : `<tr class="sum"><td colspan="7" class="l">Ringkasan untuk bulan ${MON[+l.sum.slice(5) - 1]} ${l.sum.slice(2, 4)} · ${esc(settings.unit)} · Jenis: ${esc([...l.s.types].join(', '))}<br><span class="sig">Pegawai Laksana ……………………  Pegawai Memerintah ……………………  Tarikh ………  T/Tangan ………</span></td>${COLS.map(k => `<td>${f1(l.s[k])}</td>`).join('')}<td>${h1(l.s.t)}</td><td>${f1(l.s.cap)}</td><td>${f1(l.s.sim)}</td><td>${f1(l.s.act)}</td><td colspan="2">${esc(appsTxt(l.s.apps))}</td></tr>`).join('');
    return `<div class="sheet"><div class="sh"><span>Year ${esc(yr)}${who ? ' · ' + esc(who) : ''}</span><span>Muka ${i + 1} / ${pages.length}</span></div><table>${HEAD}${totRow('bf', 'Totals brought forward', bf)}${body}${totRow('bf', 'Totals carried forward', run)}</table></div>`;
  });
}
function viewPrint(m) {
  const ks = [...new Set(sorted().map(f => f.date.slice(0, 7)))];
  const y = String(new Date().getFullYear());
  if (!ui.pFrom || !ks.includes(ui.pFrom)) ui.pFrom = ks.find(k => k.startsWith(y)) || ks[0] || '';
  if (!ui.pTo || !ks.includes(ui.pTo)) ui.pTo = ks[ks.length - 1] || '';
  const opt = sel => ks.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${monLabel(k)}</option>`).join('');
  m.innerHTML = `<div class="printzone">
  <div class="head"><h1>Cetak PDF ikut format buku</h1></div>
  ${ks.length ? `<div class="card" style="margin-bottom:16px">
    <div class="row">
      <div><label for="pf">Dari bulan</label><select id="pf">${opt(ui.pFrom)}</select></div>
      <div><label for="pt">Hingga bulan</label><select id="pt">${opt(ui.pTo)}</select></div>
      <div><label for="pr">Baris setiap muka</label><input id="pr" type="number" min="8" max="40" value="${ui.rows}"></div>
    </div>
    <div class="btns"><button class="btn" id="doPrint">Cetak / Simpan PDF</button><span class="hint">Pilih "Save as PDF" dalam tetingkap cetak. A4 landskap. B/F dan C/F dikira setiap muka.</span></div>
  </div>
  <div class="sheets preview-sheets" id="sheets"></div>` : '<div class="empty">Tiada penerbangan untuk dicetak.</div>'}
  </div>`;
  if (!ks.length) return;
  const draw = () => { const a = ui.pFrom <= ui.pTo ? [ui.pFrom, ui.pTo] : [ui.pTo, ui.pFrom]; $('#sheets').innerHTML = buildSheets(a[0], a[1], Math.max(8, Math.min(40, +ui.rows || 22))).join(''); };
  draw();
  $('#pf').onchange = e => { ui.pFrom = e.target.value; saveUi(); draw(); };
  $('#pt').onchange = e => { ui.pTo = e.target.value; saveUi(); draw(); };
  $('#pr').onchange = e => { ui.rows = +e.target.value || 22; saveUi(); draw(); };
  $('#doPrint').onclick = () => window.print();
}

/* ================= settings ================= */
function viewSettings(m) {
  const b = settings.bf || {};
  m.innerHTML = `<div class="head"><h1>Tetapan</h1></div>
  <div class="stack">
    <div class="grid2">
      <form class="card" id="sf1">
        <h2>Profil</h2>
        <div class="row"><div><label for="rank">Pangkat</label><input id="rank" value="${esc(settings.rank)}" placeholder="KAPT"></div><div><label for="full_name">Nama</label><input id="full_name" value="${esc(settings.full_name)}"></div></div>
        <div class="row"><div><label for="unit">Unit</label><input id="unit" value="${esc(settings.unit)}"></div></div>
        <h2 style="margin-top:8px">Totals brought forward</h2>
        <p class="hint">Angka B/F dari muka surat buku <b>sebelum</b> penerbangan pertama dalam app ini.</p>
        <div class="row">${BFK.map(([k, l]) => `<div><label for="bf_${k}">${l}</label><input id="bf_${k}" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(f1(b[k]))}"></div>`).join('')}</div>
        <div class="row"><div><label for="bf_note">Catatan B/F</label><input id="bf_note" value="${esc(settings.bf_note)}" placeholder="B/F sebelum JAN 2025"></div></div>
        <button class="btn" type="submit">Simpan tetapan</button>
      </form>
      <div class="stack">
        <div class="card"><h2>Pasang di phone</h2>
          <p><b>iPhone / iPad (Safari):</b> tekan butang Share, kemudian pilih <b>Add to Home Screen</b>.<br><b>Android (Chrome):</b> tekan menu ⋮, kemudian pilih <b>Install app</b>.</p>
          <button class="btn ghost" id="inst" ${deferredInstall ? '' : 'style="display:none"'}>Pasang sekarang</button></div>
        <div class="card"><h2>Import & eksport</h2>
          <p class="hint">Import CSV daripada app Logbook C-130H lama (butang "Muat turun CSV"), atau daripada fail Excel yang disimpan sebagai CSV.</p>
          <div class="btns"><label class="btn ghost" for="imp" style="color:var(--blue2)">Import CSV</label><input type="file" id="imp" accept=".csv,.txt,text/csv" hidden>
          <button class="btn ghost" id="expCsv">Eksport CSV</button><button class="btn ghost" id="expJson">Backup JSON</button></div></div>
        <div class="card"><h2>Akaun</h2><p class="hint">${DEMO ? 'Mod demo: data disimpan dalam pelayar ini sahaja.' : 'Log masuk sebagai ' + esc(user?.email)}</p>
          <div class="btns"><a class="btn ghost" href="#print">Cetak PDF</a>${DEMO ? '<a class="btn" href="./">Log masuk / daftar</a><button class="btn danger" id="resetDemo">Reset demo</button>' : '<button class="btn danger" id="out">Log keluar</button>'}</div></div>
      </div>
    </div>
  </div>`;
  $('#sf1').onsubmit = async e => {
    e.preventDefault();
    const bf = {}; BFK.forEach(([k]) => bf[k] = r1($('#bf_' + k).value));
    const ns = { ...settings, rank: $('#rank').value.trim().toUpperCase(), full_name: $('#full_name').value.trim().toUpperCase(), unit: $('#unit').value.trim().toUpperCase(), bf, bf_note: $('#bf_note').value.trim() };
    try { await store.saveSettings(ns); settings = ns; writeCache(); shell(); render(); toast('Tetapan disimpan'); } catch (err) { toast('Gagal: ' + errMsg(err)); }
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
async function importCsv(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return toast('Fail kosong');
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = re => h.findIndex(x => re.test(x));
  const I = { date: ix(/^date|tarikh/), type: ix(/^type$|jenis/), tail: ix(/^no$|^no\.|tail/), capt: ix(/^captain$|1st pilot/), copi: ix(/co-?pilot/), call: ix(/callsign/), route: ix(/route|laluan/), c: COLS.map((_, i) => ix(new RegExp('\\(' + (i + 1) + '\\)'))), cap: ix(/\(8\)/), sim: ix(/\(9\)|^sim/), act: ix(/\(10\)|^act/), at: ix(/\(11\)|app type/), an: ix(/\(12\)|app no/), ld: ix(/ldg day/), ln: ix(/ldg night/), rmk: ix(/remark|catatan/) };
  if (I.date < 0 || I.c.some(x => x < 0)) return toast('Format CSV tak dikenali: perlu kolum Date dan (1)–(6)');
  const g = (r, i) => i >= 0 ? (r[i] || '').trim() : '';
  const recs = rows.slice(1).map(r => {
    let d = g(r, I.date); const m = d.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/); if (m) d = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad(m[2]) + '-' + pad(m[1]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const ts = g(r, I.at).split(/[\/,]/).map(x => x.trim()).filter(Boolean), ns = g(r, I.an).split(/[\/,]/).map(x => parseInt(x) || 1);
    const o = { date: d, ac_type: g(r, I.type).toUpperCase() || 'C130H-30', tail: g(r, I.tail).toUpperCase(), captain: g(r, I.capt).toUpperCase(), copilot: g(r, I.copi).toUpperCase() || 'SELF', callsign: g(r, I.call).toUpperCase(), route: g(r, I.route).toUpperCase(), role: 'm', cap: r1(g(r, I.cap)), sim: r1(g(r, I.sim)), act: r1(g(r, I.act)), approaches: ts.map((t, i) => ({ t, n: ns[i] || 1 })), ldg_day: parseInt(g(r, I.ld)) || 0, ldg_night: parseInt(g(r, I.ln)) || 0, remarks: g(r, I.rmk) };
    COLS.forEach((k, i) => o[k] = r1(g(r, I.c[i])));
    const nz = COLS.filter(k => o[k] > 0); if (nz.every(k => k === 'd1' || k === 'n1')) o.role = '1'; else if (nz.every(k => k === 'd2' || k === 'n2')) o.role = '2'; else if (nz.every(k => k === 'dd' || k === 'nd')) o.role = '3';
    return o;
  }).filter(Boolean);
  if (!recs.length) return toast('Tiada baris sah dijumpai');
  const dupKey = f => f.date + '|' + f.tail + '|' + h1(tot(f));
  const have = new Set(flights.map(dupKey)), fresh = recs.filter(f => !have.has(dupKey(f)));
  const d = document.createElement('dialog');
  d.innerHTML = `<h2>Import ${recs.length} penerbangan?</h2><p>${fresh.length} baru, ${recs.length - fresh.length} sudah ada (tarikh, no. pesawat dan jam sama) dan akan dilangkau.<br>Jumlah jam baru: <b>${h1(fresh.reduce((a, f) => a + tot(f), 0))}</b></p><div class="btns"><button class="btn" id="go" ${fresh.length ? '' : 'disabled'}>Import</button><button class="btn ghost" id="no">Batal</button></div>`;
  document.body.appendChild(d); d.showModal();
  $('#no', d).onclick = () => { d.close(); d.remove(); };
  $('#go', d).onclick = async () => {
    $('#go', d).disabled = true;
    try { const saved = await store.insertMany(fresh); flights.push(...saved); writeCache(); toast(saved.length + ' penerbangan diimport'); d.close(); d.remove(); go('log'); }
    catch (e) { toast('Gagal import: ' + errMsg(e)); $('#go', d).disabled = false; }
  };
}

/* ================= boot ================= */
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; const b = $('#inst'); if (b) b.style.display = ''; });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

async function startApp() {
  readCache();
  if (flights.length || DEMO) { shell(); render(); }
  try { await loadAll(); } catch (e) { toast(navigator.onLine ? 'Gagal muat data: ' + errMsg(e) : 'Luar talian: papar data simpanan'); }
  shell(); render();
}
async function boot() {
  if (DEMO) { startApp(); return; }
  if (!window.supabase || !CFG.supabaseUrl) { $('#app').innerHTML = '<div class="splash"><b>AVTR Logbook</b><span>Tak dapat sambung. Semak internet dan cuba lagi.</span></div>'; return; }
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
