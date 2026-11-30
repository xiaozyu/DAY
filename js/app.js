// OurDays — The Couple replacement
import { createLocalBackend } from './backend-local.js';

const VERSION = '1.0.0';
const cfg = window.OURDAYS_CONFIG || {};
let B = null;              // backend
let unsub = null;
const S = {
  me: null, couple: null, members: [], partner: null, annivs: [],
  urls: {}, tab: 'home',
  cal: null, monthStories: {}, commentCounts: {},
  storyMode: 'cal', list: { rows: [], done: false, loading: false },
  memos: [],
};

// ---------------- utils ----------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => ymd(new Date());
const diffDays = (a, b) => { // b - a, string or Date
  const A = typeof a === 'string' ? parse(a) : a, Bd = typeof b === 'string' ? parse(b) : b;
  return Math.round((Date.UTC(Bd.getFullYear(), Bd.getMonth(), Bd.getDate()) - Date.UTC(A.getFullYear(), A.getMonth(), A.getDate())) / 864e5);
};
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const WD = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const fmtDate = (s) => s ? s.replaceAll('-', '/') : '';
const fmtDateW = (s) => `${fmtDate(s)}(${WD[parse(s).getDay()]})`;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const MOODS = [
  ['sun', '☀️', '晴天'], ['partly', '⛅', '晴時多雲'], ['cloud', '☁️', '陰天'], ['rain', '🌧️', '下雨'],
  ['storm', '⛈️', '雷雨'], ['snow', '❄️', '下雪'], ['rainbow', '🌈', '彩虹'], ['love', '💗', '戀愛中'],
];
const moodIcon = (k) => (MOODS.find((m) => m[0] === k) || [])[1] || '';
const THEMES = { pink: '#ff3d8b', red: '#ff5263', purple: '#a970ff', blue: '#4d9bff', mint: '#2ed3a6', orange: '#ff8a3d' };
const MEMO_COLORS = { default: '#232329', pink: '#4a2333', yellow: '#4a4120', green: '#1f3d2e', blue: '#1f3047', purple: '#36264a' };

function dayNo(dateStr) {
  const c = S.couple; if (!c) return 0;
  return diffDays(c.start_date, dateStr) + (c.count_from_one ? 1 : 0);
}
function dayLabel(dateStr) {
  const n = dayNo(dateStr);
  if (n >= 1 || (n === 0 && !S.couple.count_from_one)) return `${n}天`;
  return `交往前 ${diffDays(dateStr, S.couple.start_date)} 天`;
}
const memberById = (id) => S.members.find((m) => m.id === id) || (S.me && S.me.id === id ? S.me : null);
const nameOf = (id) => memberById(id)?.nickname || '（已離開）';

function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function errMsg(e) {
  const m = e?.message || String(e);
  const map = {
    CODE_NOT_FOUND: '找不到這個邀請碼', COUPLE_FULL: '這個空間已經有兩個人了', ALREADY_PAIRED: '你已經在一個空間裡了',
    'Invalid login credentials': 'Email 或密碼錯誤', 'User already registered': '這個 Email 已經註冊過',
  };
  for (const k in map) if (m.includes(k)) return map[k];
  return m;
}
async function guard(fn) { try { return await fn(); } catch (e) { console.error(e); toast('⚠️ ' + errMsg(e), 3500); } }

// ---------------- images ----------------
async function ensureUrls(paths) {
  const need = paths.filter((p) => p && !S.urls[p]);
  if (need.length) Object.assign(S.urls, await B.urls(need));
}
async function compressImage(file, max = 1600, q = 0.82) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const w = bmp.width, h = bmp.height, r = Math.min(1, max / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * r); cv.height = Math.round(h * r);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((res) => cv.toBlob(res, 'image/jpeg', q));
}
function avatarHtml(p, cls = '') {
  if (!p) return `<div class="av ${cls} av-empty">＋</div>`;
  const u = p.avatar_path && S.urls[p.avatar_path];
  return u ? `<div class="av ${cls}" style="background-image:url('${u}')"></div>`
    : `<div class="av ${cls} av-txt">${esc((p.nickname || '?').slice(0, 1))}</div>`;
}
const heartSvg = `<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 5 6.4 5c2.1 0 3.6 1.2 4.6 2.6l1 1.4 1-1.4C14 6.2 15.5 5 17.6 5 21 5 23 8.4 21.6 11.7 19.5 16.4 12 21 12 21z"/></svg>`;

// ---------------- overlay pages & sheets ----------------
function pushPage(html, mount) {
  const el = document.createElement('div');
  el.className = 'page'; el.innerHTML = html;
  $('#overlay').appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  el.addEventListener('click', (e) => { if (e.target.closest('[data-back]')) popPage(el); });
  // run mount after the caller's `const pg = pushPage(...)` has been assigned
  if (mount) queueMicrotask(() => { try { mount(el); } catch (e) { console.error(e); toast('⚠️ ' + errMsg(e)); } });
  return el;
}
function popPage(el) {
  el = el || $('#overlay').lastElementChild; if (!el) return;
  if (el._beforeClose && el._beforeClose() === false) return;
  el.classList.remove('in'); setTimeout(() => el.remove(), 250);
}
function openSheet(html, mount) {
  const root = $('#sheet-root');
  const wrap = document.createElement('div'); wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheet">${html}</div>`;
  root.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
  const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); };
  wrap.querySelector('.sheet-bg').onclick = close;
  wrap.close = close;
  mount && mount(wrap.querySelector('.sheet'), close);
  return wrap;
}
function confirmSheet(msg, okText = '確定', danger = true) {
  return new Promise((res) => {
    openSheet(`<div class="sheet-msg">${esc(msg)}</div>
      <button class="btn ${danger ? 'btn-danger' : 'btn-acc'}" data-ok>${esc(okText)}</button>
      <button class="btn btn-ghost" data-no>取消</button>`, (sh, close) => {
      sh.querySelector('[data-ok]').onclick = () => { close(); res(true); };
      sh.querySelector('[data-no]').onclick = () => { close(); res(false); };
    });
  });
}
function moodSheet(current, onPick) {
  openSheet(`<div class="sheet-title">今天的心情天氣</div>
    <div class="mood-grid">${MOODS.map(([k, i, t]) => `<button class="mood-btn ${k === current ? 'on' : ''}" data-m="${k}"><span>${i}</span><small>${t}</small></button>`).join('')}</div>`,
  (sh, close) => sh.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) { close(); onPick(b.dataset.m); } }));
}

// ---------------- boot ----------------
async function boot() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  try {
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      const { createSupabaseBackend } = await import('./backend-supabase.js');
      B = await createSupabaseBackend(cfg);
    } else {
      B = await createLocalBackend();
    }
    await B.init();
  } catch (e) {
    console.error(e);
    $('#app').innerHTML = `<div class="fatal">無法啟動：${esc(errMsg(e))}<br><button class="btn btn-acc" onclick="location.reload()">重新整理</button></div>`;
    return;
  }
  await lockGate();
  if (!B.user) return renderAuth();
  await enter();
}

async function enter() {
  await reloadCore();
  renderShell();
}

async function reloadCore() {
  S.me = await B.loadMe();
  if (!S.me) { await new Promise((r) => setTimeout(r, 800)); S.me = await B.loadMe(); }
  if (!S.me) throw new Error('找不到個人資料（profiles trigger 沒建立？請重跑 schema.sql）');
  const { couple, members } = await B.loadCouple(S.me.couple_id);
  S.couple = couple; S.members = members.length ? members : [S.me];
  S.me = S.members.find((m) => m.id === S.me.id) || S.me;
  S.partner = S.members.find((m) => m.id !== S.me.id) || null;
  S.annivs = S.couple ? await B.select('anniversaries', { eq: { couple_id: S.couple.id }, order: 'date asc' }) : [];
  await ensureUrls([S.couple?.bg_path, ...S.members.map((m) => m.avatar_path)]);
  applyTheme();
  if (unsub) unsub();
  unsub = S.couple ? B.subscribe(S.couple.id, onRemoteChange) : null;
}

function applyTheme() {
  const c = THEMES[S.couple?.theme] || THEMES.pink;
  document.documentElement.style.setProperty('--acc', c);
}

const onRemoteChange = debounce(async (table) => {
  if (table === 'profiles') { await reloadCore(); if (S.tab === 'home' || S.tab === 'my') renderTab(); return; }
  if (S.tab === 'story') { S.list = { rows: [], done: false }; renderTab(); }
  if (S.tab === 'memo' && table === 'memos') renderTab();
}, 600);

// ---------------- auth ----------------
function renderAuth() {
  $('#app').innerHTML = `
  <div class="auth">
    <div class="auth-logo">${heartSvg}</div>
    <h1>OurDays</h1>
    <p class="muted">我們兩個人的日子</p>
    <div class="seg auth-seg"><button class="on" data-m="in">登入</button><button data-m="up">註冊</button></div>
    <form id="authForm">
      <input class="inp" name="nick" placeholder="暱稱" style="display:none" autocomplete="nickname">
      <input class="inp" name="email" type="email" placeholder="Email" required autocomplete="email">
      <input class="inp" name="pw" type="password" placeholder="密碼（至少 6 碼）" required minlength="6" autocomplete="current-password">
      <button class="btn btn-acc" type="submit">登入</button>
    </form>
  </div>`;
  let mode = 'in';
  const f = $('#authForm');
  $$('.auth-seg button').forEach((b) => b.onclick = () => {
    mode = b.dataset.m; $$('.auth-seg button').forEach((x) => x.classList.toggle('on', x === b));
    f.nick.style.display = mode === 'up' ? '' : 'none';
    f.querySelector('button').textContent = mode === 'up' ? '註冊' : '登入';
  });
  f.onsubmit = (e) => {
    e.preventDefault();
    guard(async () => {
      const btn = f.querySelector('button'); btn.disabled = true;
      try {
        if (mode === 'up') await B.signUp(f.email.value.trim(), f.pw.value, f.nick.value.trim());
        else await B.signIn(f.email.value.trim(), f.pw.value);
        await enter();
      } finally { btn.disabled = false; }
    });
  };
}

// ---------------- shell ----------------
const TABS = [
  ['home', 'Home', '<path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 5 6.4 5c2.1 0 3.6 1.2 4.6 2.6l1 1.4 1-1.4C14 6.2 15.5 5 17.6 5 21 5 23 8.4 21.6 11.7 19.5 16.4 12 21 12 21z"/>'],
  ['story', 'Story', '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6M9 12h6" stroke="#000" stroke-width="1.8" stroke-linecap="round"/>'],
  ['memo', 'Memo', '<path d="M5 3h14a2 2 0 012 2v9l-7 7H5a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M14 21v-5a2 2 0 012-2h5" fill="none" stroke="#000" stroke-width="1.6"/>'],
  ['my', 'My', '<circle cx="12" cy="8" r="4.2"/><path d="M3.5 21c.8-4.4 4.3-7 8.5-7s7.7 2.6 8.5 7z"/>'],
];
function renderShell() {
  $('#app').innerHTML = `
    ${B.mode === 'demo' ? '<div class="demo-bar">示範模式・資料只存在這台裝置（設定 config.js 後改用雲端）</div>' : ''}
    <main id="view"></main>
    <nav class="tabbar">${TABS.map(([k, t, ico]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}"><svg viewBox="0 0 24 24">${ico}</svg><span>${t}</span></button>`).join('')}</nav>`;
  $('.tabbar').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab); };
  renderTab();
}
function switchTab(t) {
  S.tab = t;
  $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  renderTab(); window.scrollTo(0, 0);
}
function renderTab() {
  const f = { home: renderHome, story: renderStory, memo: renderMemo, my: renderMy }[S.tab];
  guard(f);
}
function needCouple(v) {
  v.innerHTML = `<div class="empty-big"><div class="eb-ico">${heartSvg}</div>
    <p>先建立你們的空間，或輸入另一半給你的邀請碼</p>
    <button class="btn btn-acc" data-act="connect">與戀人連接 →</button></div>`;
  v.querySelector('[data-act=connect]').onclick = openConnect;
}

// ---------------- HOME ----------------
function upcomingEvents(count = 8, horizon = 800) {
  const c = S.couple; if (!c) return [];
  const today = parse(todayStr()); const start = parse(c.start_date);
  const off = c.count_from_one ? 1 : 0; const ev = [];
  const nNow = dayNo(todayStr());
  for (let k = Math.max(1, Math.floor(nNow / 100)); k <= Math.floor(Math.max(nNow, 0) / 100) + 4; k++) {
    const d = addDays(start, k * 100 - off);
    if (d >= today) ev.push({ title: `${k * 100}天`, date: d, ico: '💯' });
  }
  for (let y = 1, got = 0; y < 200 && got < 2; y++) {
    const d = new Date(start.getFullYear() + y, start.getMonth(), start.getDate());
    if (d >= today) { ev.push({ title: `${y}週年`, date: d, ico: '💍' }); got++; }
  }
  const nextYearly = (s) => {
    const o = parse(s); let d = new Date(today.getFullYear(), o.getMonth(), o.getDate());
    if (d < today) d = new Date(today.getFullYear() + 1, o.getMonth(), o.getDate());
    return d;
  };
  for (const m of S.members) if (m.birthday) ev.push({ title: `${m.nickname} 生日`, date: nextYearly(m.birthday), ico: '🎂' });
  for (const a of S.annivs) {
    let d;
    if (a.repeat === 'yearly') d = nextYearly(a.date);
    else if (a.repeat === 'monthly') {
      const o = parse(a.date); d = new Date(today.getFullYear(), today.getMonth(), o.getDate());
      if (d < today) d = new Date(today.getFullYear(), today.getMonth() + 1, o.getDate());
    } else { d = parse(a.date); if (d < today) continue; }
    ev.push({ title: a.title, date: d, ico: '📌', id: a.id });
  }
  return ev.map((e) => ({ ...e, dd: diffDays(today, e.date) }))
    .filter((e) => e.dd <= horizon).sort((a, b) => a.dd - b.dd).slice(0, count);
}
const ddText = (dd) => dd === 0 ? '今天' : `D-${dd}`;

async function renderHome() {
  const v = $('#view');
  if (!S.couple) return needCouple(v);
  const c = S.couple; const bg = c.bg_path && S.urls[c.bg_path];
  const evs = upcomingEvents(6);
  v.innerHTML = `
  <section class="home">
    <div class="hero ${bg ? '' : 'nobg'}" data-act="bg" ${bg ? `style="background-image:url('${bg}')"` : ''}>
      <div class="hero-txt">
        <div class="hero-title">${esc(c.title)}</div>
        <div class="hero-n">${dayNo(todayStr())}天</div>
        <div class="hero-d">${fmtDate(c.start_date)}</div>
      </div>
      ${bg ? '' : '<div class="hero-hint">點一下設定背景照片</div>'}
    </div>
    <div class="pair">
      <div class="pair-p" data-act="mood-me">${avatarHtml(S.me, 'av-l')}<div class="pair-mood">${moodIcon(S.me.mood)}</div></div>
      <div class="pair-heart">${heartSvg}</div>
      <div class="pair-p" data-act="partner">${avatarHtml(S.partner, 'av-l')}<div class="pair-mood">${S.partner ? moodIcon(S.partner.mood) : '<small class="muted">邀請</small>'}</div></div>
    </div>
    <div class="card up">
      <div class="card-h"><span>即將到來</span><button class="link" data-act="anniv">管理</button></div>
      ${evs.map((e) => `<div class="up-row"><span class="up-ico">${e.ico}</span><span class="up-t">${esc(e.title)}</span><span class="up-d">${fmtDate(ymd(e.date))}</span><span class="up-dd ${e.dd <= 7 ? 'soon' : ''}">${ddText(e.dd)}</span></div>`).join('') || '<div class="muted">沒有紀念日</div>'}
    </div>
  </section>`;
  v.onclick = (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'bg') bgSheet();
    if (a === 'mood-me') moodSheet(S.me.mood, (m) => guard(async () => {
      await B.update('profiles', S.me.id, { mood: m, mood_at: new Date().toISOString() });
      S.me.mood = m; renderHome();
    }));
    if (a === 'partner' && !S.partner) openConnect();
    if (a === 'anniv') openAnniv();
  };
}
function bgSheet() {
  openSheet(`<div class="sheet-title">主畫面背景</div>
    <label class="btn btn-acc">選擇照片<input type="file" accept="image/*" hidden></label>
    ${S.couple.bg_path ? '<button class="btn btn-ghost" data-rm>移除背景</button>' : ''}
    <button class="btn btn-ghost" data-x>取消</button>`, (sh, close) => {
    sh.querySelector('input').onchange = (e) => guard(async () => {
      const f = e.target.files[0]; if (!f) return; close(); toast('上傳中…');
      const blob = await compressImage(f, 2000, 0.85);
      const old = S.couple.bg_path;
      const path = await B.upload(blob, `${S.couple.id}/bg/${uuid()}.jpg`);
      S.couple = await B.update('couples', S.couple.id, { bg_path: path });
      await ensureUrls([path]); if (old) B.removeFiles([old]).catch(() => {});
      renderTab(); toast('背景已更新');
    });
    const rm = sh.querySelector('[data-rm]');
    if (rm) rm.onclick = () => guard(async () => { close(); const old = S.couple.bg_path; S.couple = await B.update('couples', S.couple.id, { bg_path: null }); B.removeFiles([old]).catch(() => {}); renderTab(); });
    sh.querySelector('[data-x]').onclick = close;
  });
}

// ---------------- STORY ----------------
async function loadCommentCounts(ids) {
  if (!ids.length) return;
  const rows = await B.select('comments', { cols: 'story_id', in: { story_id: ids } });
  for (const id of ids) S.commentCounts[id] = 0;
  for (const r of rows) S.commentCounts[r.story_id] = (S.commentCounts[r.story_id] || 0) + 1;
}
function storyCard(s, showDate = false) {
  const a = memberById(s.author_id);
  const ph = s.photos || [];
  const cc = S.commentCounts[s.id] || 0;
  return `<article class="scard" data-story="${s.id}">
    <div class="sc-top">${avatarHtml(a, 'av-s')}<span class="sc-mood">${moodIcon(s.mood)}</span><span class="sc-name">${esc(nameOf(s.author_id))}</span>${showDate ? `<span class="sc-date">${fmtDateW(s.story_date)} · ${dayLabel(s.story_date)}</span>` : ''}</div>
    ${s.title ? `<h4 class="sc-title">${esc(s.title)}</h4>` : ''}
    ${s.body ? `<p class="sc-body">${esc(s.body)}</p>` : ''}
    ${ph.length ? `<div class="sc-photos">${ph.slice(0, 4).map((p, i) => `<div class="sc-ph" style="background-image:url('${S.urls[p] || ''}')">${i === 3 && ph.length > 4 ? `<span>+${ph.length - 4}</span>` : ''}</div>`).join('')}</div>` : ''}
    <div class="sc-foot"><span>💬 ${cc}</span>${ph.length ? `<span>🖼 ${ph.length}</span>` : ''}</div>
  </article>`;
}

async function renderStory() {
  const v = $('#view');
  if (!S.couple) return needCouple(v);
  if (!S.cal) { const t = new Date(); S.cal = { y: t.getFullYear(), m: t.getMonth(), sel: todayStr() }; }
  v.innerHTML = `
  <section class="story">
    <div class="topbar">
      <div class="seg"><button data-mode="cal" class="${S.storyMode === 'cal' ? 'on' : ''}" aria-label="月曆">📅</button><button data-mode="list" class="${S.storyMode === 'list' ? 'on' : ''}" aria-label="列表">☰</button></div>
      <div class="seg"><button data-act="album" aria-label="相簿">🖼</button><button data-act="search" aria-label="搜尋">🔍</button></div>
    </div>
    <div id="storyBody"></div>
    <button class="fab" data-act="new" aria-label="寫故事">＋</button>
  </section>`;
  v.onclick = (e) => {
    const m = e.target.closest('[data-mode]'); if (m) { S.storyMode = m.dataset.mode; renderStory(); return; }
    const card = e.target.closest('[data-story]'); if (card) { openStory(card.dataset.story); return; }
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'new') openEditor(null, S.storyMode === 'cal' ? S.cal.sel : todayStr());
    if (a === 'search') openSearch();
    if (a === 'album') openAlbum();
  };
  if (S.storyMode === 'cal') await renderCalendar(); else await renderList();
}

async function renderCalendar() {
  const { y, m } = S.cal;
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  const rows = await B.select('stories', { eq: { couple_id: S.couple.id }, gte: { story_date: ymd(first) }, lte: { story_date: ymd(last) }, order: ['story_date asc', 'created_at asc'] });
  S.monthStories = {};
  for (const r of rows) (S.monthStories[r.story_date] ||= []).push(r);
  await loadCommentCounts(rows.map((r) => r.id));
  await ensureUrls(rows.flatMap((r) => r.photos || []));
  const sel = S.cal.sel; const tStr = todayStr();
  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += '<div class="cal-c empty"></div>';
  for (let d = 1; d <= last.getDate(); d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`;
    const has = !!S.monthStories[ds];
    cells += `<button class="cal-c ${has ? 'has' : ''} ${ds === sel ? 'sel' : ''} ${ds === tStr ? 'today' : ''} ${ds === S.couple.start_date ? 'start' : ''}" data-d="${ds}">
      <span class="cal-h">${heartSvg}</span><span class="cal-n">${d}</span></button>`;
  }
  const list = S.monthStories[sel] || [];
  const inMonth = sel.startsWith(`${y}-${pad(m + 1)}`);
  $('#storyBody').innerHTML = `
    <div class="cal-head">
      <button class="icon" data-nav="-1">‹</button>
      <label class="cal-title">${y}年${pad(m + 1)}月 <span class="acc">›</span><input type="month" value="${y}-${pad(m + 1)}"></label>
      <button class="icon" data-nav="1">›</button>
      <div class="sp"></div>
      <button class="chip" data-jump="start">交往第一天</button><button class="chip" data-jump="today">今天</button>
    </div>
    <div class="cal-wd">${WD.map((w) => `<span>${w}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
    ${inMonth ? `<div class="daypanel">
      <div class="dp-head"><div><div class="dp-n">${dayLabel(sel)}</div><div class="dp-d">${fmtDateW(sel)}</div></div><div class="dp-c">${list.length}個故事</div></div>
      ${list.map((s) => storyCard(s)).join('') || '<div class="empty">這天還沒有故事，按 ＋ 寫一篇</div>'}
    </div>` : ''}`;
  const body = $('#storyBody');
  body.querySelector('input[type=month]').onchange = (e) => { const [yy, mm] = e.target.value.split('-').map(Number); if (yy) gotoMonth(yy, mm - 1); };
  body.addEventListener('click', (e) => {
    const n = e.target.closest('[data-nav]'); if (n) { gotoMonth(y, m + Number(n.dataset.nav)); return; }
    const j = e.target.closest('[data-jump]');
    if (j) { const ds = j.dataset.jump === 'start' ? S.couple.start_date : todayStr(); const d = parse(ds); S.cal = { y: d.getFullYear(), m: d.getMonth(), sel: ds }; renderCalendar(); return; }
    const c = e.target.closest('[data-d]'); if (c) { S.cal.sel = c.dataset.d; renderCalendar(); }
  });
  // swipe to change month
  const grid = body.querySelector('.cal-grid'); let sx = null;
  grid.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  grid.addEventListener('touchend', (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) gotoMonth(y, m + (dx < 0 ? 1 : -1)); });
}
function gotoMonth(y, m) {
  const d = new Date(y, m, 1); const t = new Date();
  const sameAsToday = d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth();
  S.cal = { y: d.getFullYear(), m: d.getMonth(), sel: sameAsToday ? todayStr() : ymd(d) };
  renderCalendar();
}

async function renderList(append = false) {
  const L = S.list;
  if (!append) { L.rows = []; L.done = false; }
  if (L.loading) return; L.loading = true;
  try {
    const rows = await B.select('stories', { eq: { couple_id: S.couple.id }, order: ['story_date desc', 'created_at desc'], limit: 20, offset: L.rows.length });
    if (rows.length < 20) L.done = true;
    L.rows.push(...rows);
    await loadCommentCounts(rows.map((r) => r.id));
    await ensureUrls(rows.flatMap((r) => r.photos || []));
  } finally { L.loading = false; }
  let html = '', lastM = '';
  for (const s of L.rows) {
    const mk = s.story_date.slice(0, 7);
    if (mk !== lastM) { html += `<div class="list-m">${mk.replace('-', '年')}月</div>`; lastM = mk; }
    html += storyCard(s, true);
  }
  const body = $('#storyBody'); if (!body) return;
  body.innerHTML = (html || '<div class="empty">還沒有任何故事</div>') + (L.done ? '' : '<button class="btn btn-ghost" id="more">載入更多</button>');
  const more = $('#more');
  if (more) {
    more.onclick = () => guard(() => renderList(true));
    new IntersectionObserver((ents, ob) => { if (ents[0].isIntersecting) { ob.disconnect(); guard(() => renderList(true)); } }).observe(more);
  }
}

function openSearch() {
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><input class="inp ph-search" placeholder="搜尋故事內容…" autofocus></header>
    <div class="pbody" id="sres"><div class="empty">輸入關鍵字</div></div>`, (pg) => {
    const inp = pg.querySelector('input'); setTimeout(() => inp.focus(), 300);
    inp.oninput = debounce(() => guard(async () => {
      const q = inp.value.trim(); const box = pg.querySelector('#sres');
      if (!q) { box.innerHTML = '<div class="empty">輸入關鍵字</div>'; return; }
      const rows = await B.select('stories', { eq: { couple_id: S.couple.id }, search: q, order: 'story_date desc', limit: 50 });
      await loadCommentCounts(rows.map((r) => r.id)); await ensureUrls(rows.flatMap((r) => r.photos || []));
      box.innerHTML = rows.map((s) => storyCard(s, true)).join('') || '<div class="empty">找不到</div>';
    }), 350);
    pg.querySelector('#sres').onclick = (e) => { const c = e.target.closest('[data-story]'); if (c) openStory(c.dataset.story); };
  });
}

async function openAlbum() {
  const rows = (await B.select('stories', { eq: { couple_id: S.couple.id }, order: 'story_date desc', limit: 1000 })).filter((s) => (s.photos || []).length);
  const items = rows.flatMap((s) => s.photos.map((p) => ({ p, s })));
  await ensureUrls(items.slice(0, 300).map((i) => i.p));
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">相簿 · ${items.length} 張</div><span></span></header>
    <div class="pbody album">${items.map((i, k) => `<div class="al-ph" data-k="${k}" data-src="${esc(i.p)}" style="${S.urls[i.p] ? `background-image:url('${S.urls[i.p]}')` : ''}"></div>`).join('') || '<div class="empty">還沒有照片</div>'}</div>`, (pg) => {
    pg.querySelector('.album').onclick = (e) => { const el = e.target.closest('[data-k]'); if (el) openStory(items[el.dataset.k].s.id); };
    // load more thumbnails lazily
    const io = new IntersectionObserver(async (ents) => {
      const vis = ents.filter((x) => x.isIntersecting).map((x) => x.target).filter((el) => !el.style.backgroundImage);
      if (!vis.length) return;
      await ensureUrls(vis.map((el) => el.dataset.src));
      vis.forEach((el) => { const u = S.urls[el.dataset.src]; if (u) el.style.backgroundImage = `url('${u}')`; });
    });
    pg.querySelectorAll('.al-ph').forEach((el) => io.observe(el));
  });
}

async function openStory(id) {
  const [s] = await B.select('stories', { eq: { id } });
  if (!s) return toast('這篇已被刪除');
  await ensureUrls(s.photos || []);
  const mine = s.author_id === S.me.id;
  const pg = pushPage(`
    <header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">${fmtDateW(s.story_date)}</div>
      <div class="ph-r">${mine ? '<button class="link" data-act="edit">編輯</button><button class="link danger" data-act="del">刪除</button>' : ''}</div></header>
    <div class="pbody sd">
      <div class="sd-meta">${avatarHtml(memberById(s.author_id), 'av-s')}<span>${esc(nameOf(s.author_id))}</span><span>${moodIcon(s.mood)}</span><span class="muted">· ${dayLabel(s.story_date)}</span></div>
      ${s.title ? `<h2 class="sd-title">${esc(s.title)}</h2>` : ''}
      ${s.body ? `<div class="sd-body">${esc(s.body)}</div>` : ''}
      <div class="sd-photos">${(s.photos || []).map((p, i) => `<img src="${S.urls[p] || ''}" data-i="${i}" loading="lazy">`).join('')}</div>
      <div class="cm-h">留言</div>
      <div class="cm-list"></div>
    </div>
    <form class="cbox"><input class="inp" placeholder="留言…" maxlength="1000"><button class="btn btn-acc">送出</button></form>`, (pg) => {
    pg.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'edit') { popPage(pg); openEditor(s); }
      if (a === 'del') guard(async () => {
        if (!(await confirmSheet('刪除這篇故事？照片與留言會一起刪除，無法復原。', '刪除'))) return;
        await B.remove('stories', s.id); B.removeFiles(s.photos || []).catch(() => {});
        popPage(pg); toast('已刪除'); refreshStory();
      });
      const img = e.target.closest('img[data-i]'); if (img) openViewer(s.photos, Number(img.dataset.i));
      const dc = e.target.closest('[data-delc]');
      if (dc) guard(async () => { if (await confirmSheet('刪除這則留言？', '刪除')) { await B.remove('comments', dc.dataset.delc); loadComments(); } });
    });
    pg.querySelector('.cbox').onsubmit = (e) => {
      e.preventDefault(); const inp = e.target.querySelector('input'); const body = inp.value.trim(); if (!body) return;
      guard(async () => { await B.insert('comments', { story_id: s.id, couple_id: S.couple.id, author_id: S.me.id, body }); inp.value = ''; await loadComments(); });
    };
  });
  async function loadComments() {
    const cs = await B.select('comments', { eq: { story_id: s.id }, order: 'created_at asc' });
    S.commentCounts[s.id] = cs.length;
    pg.querySelector('.cm-list').innerHTML = cs.map((c) => `<div class="cm">${avatarHtml(memberById(c.author_id), 'av-s')}<div class="cm-b"><div class="cm-n">${esc(nameOf(c.author_id))} <span class="muted">${new Date(c.created_at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>${c.author_id === S.me.id ? `<button class="link danger" data-delc="${c.id}">刪除</button>` : ''}</div><div>${esc(c.body)}</div></div></div>`).join('') || '<div class="muted">還沒有留言</div>';
  }
  loadComments();
}
function refreshStory() { if (S.tab === 'story') { S.list = { rows: [], done: false }; renderStory(); } }

function openViewer(paths, idx) {
  const el = document.createElement('div'); el.className = 'viewer';
  el.innerHTML = `<div class="vw-track">${paths.map((p) => `<div class="vw-slide"><img src="${S.urls[p] || ''}"></div>`).join('')}</div>
    <button class="vw-x">✕</button><div class="vw-i"></div>`;
  document.body.appendChild(el);
  const tr = el.querySelector('.vw-track'); const ind = el.querySelector('.vw-i');
  const upd = () => { ind.textContent = `${Math.round(tr.scrollLeft / tr.clientWidth) + 1} / ${paths.length}`; };
  requestAnimationFrame(() => { tr.scrollLeft = idx * tr.clientWidth; upd(); });
  tr.onscroll = upd;
  el.querySelector('.vw-x').onclick = () => el.remove();
}

function openEditor(story, dateStr) {
  const isNew = !story;
  const st = {
    date: story?.story_date || dateStr || todayStr(), mood: story?.mood || S.me.mood || 'sun',
    photos: (story?.photos || []).map((p) => ({ path: p })),
  };
  const orig = JSON.stringify([story?.title || '', story?.body || '', st.date, st.mood, story?.photos || []]);
  const pg = pushPage(`
    <header class="ph"><button class="link" data-back>取消</button><div class="ph-t">${isNew ? '寫故事' : '編輯故事'}</div><button class="link acc b" data-act="save">儲存</button></header>
    <div class="pbody ed">
      <div class="ed-row"><input type="date" class="inp ed-date" value="${st.date}"><span class="muted ed-dn"></span></div>
      <div class="ed-moods">${MOODS.map(([k, i, t]) => `<button class="ed-mood ${k === st.mood ? 'on' : ''}" data-m="${k}" title="${t}">${i}</button>`).join('')}</div>
      <input class="inp ed-title" placeholder="標題（選填）" value="${esc(story?.title || '')}" maxlength="100">
      <textarea class="inp ed-body" placeholder="今天發生了什麼…">${esc(story?.body || '')}</textarea>
      <div class="ed-photos"></div>
      <div class="muted small">最多 30 張，自動壓縮到 1600px</div>
    </div>`, (pg) => {
    const dn = () => { pg.querySelector('.ed-dn').textContent = dayLabel(pg.querySelector('.ed-date').value || todayStr()); };
    dn(); pg.querySelector('.ed-date').onchange = (e) => { st.date = e.target.value; dn(); };
    pg.querySelector('.ed-moods').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; st.mood = b.dataset.m; pg.querySelectorAll('.ed-mood').forEach((x) => x.classList.toggle('on', x === b)); };
    const ta = pg.querySelector('.ed-body');
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(180, ta.scrollHeight) + 'px'; };
    ta.oninput = grow; setTimeout(grow, 0);
    renderPh();
    pg.querySelector('[data-act=save]').onclick = save;
  });
  pg._beforeClose = () => {
    if (pg._saved) return true;
    const now = JSON.stringify([pg.querySelector('.ed-title').value, pg.querySelector('.ed-body').value, st.date, st.mood, st.photos.map((p) => p.path || 'new')]);
    if (now === orig) return true;
    confirmSheet('放棄這次的編輯？', '放棄').then((ok) => { if (ok) { pg._saved = true; popPage(pg); } });
    return false;
  };
  function renderPh() {
    const box = pg.querySelector('.ed-photos');
    box.innerHTML = st.photos.map((p, i) => `<div class="ed-ph" style="background-image:url('${p.url || S.urls[p.path] || ''}')">
      <button class="ed-x" data-rm="${i}">✕</button>${i > 0 ? `<button class="ed-l" data-left="${i}">‹</button>` : ''}</div>`).join('')
      + (st.photos.length < 30 ? '<label class="ed-add">＋<input type="file" accept="image/*" multiple hidden></label>' : '');
    box.onclick = (e) => {
      const r = e.target.closest('[data-rm]'); if (r) { st.photos.splice(Number(r.dataset.rm), 1); renderPh(); return; }
      const l = e.target.closest('[data-left]'); if (l) { const i = Number(l.dataset.left); [st.photos[i - 1], st.photos[i]] = [st.photos[i], st.photos[i - 1]]; renderPh(); }
    };
    const inp = box.querySelector('input');
    if (inp) inp.onchange = (e) => {
      const files = [...e.target.files].slice(0, 30 - st.photos.length);
      for (const f of files) st.photos.push({ file: f, url: URL.createObjectURL(f) });
      renderPh();
    };
  }
  async function save() {
    const btn = pg.querySelector('[data-act=save]'); if (btn.disabled) return;
    const title = pg.querySelector('.ed-title').value.trim(), body = pg.querySelector('.ed-body').value.trim();
    if (!title && !body && !st.photos.length) return toast('寫點什麼吧');
    btn.disabled = true;
    try {
      const paths = []; let k = 0; const newCount = st.photos.filter((p) => p.file).length;
      for (const p of st.photos) {
        if (p.path) { paths.push(p.path); continue; }
        btn.textContent = `上傳 ${++k}/${newCount}`;
        const blob = await compressImage(p.file);
        const path = await B.upload(blob, `${S.couple.id}/s/${uuid()}.jpg`);
        paths.push(path);
      }
      const row = { story_date: st.date, title, body, mood: st.mood, photos: paths };
      if (isNew) await B.insert('stories', { ...row, couple_id: S.couple.id, author_id: S.me.id });
      else {
        await B.update('stories', story.id, row);
        const removed = (story.photos || []).filter((p) => !paths.includes(p));
        if (removed.length) B.removeFiles(removed).catch(() => {});
      }
      pg._saved = true; popPage(pg); toast('已儲存');
      if (S.tab === 'story' && S.storyMode === 'cal') { const d = parse(st.date); S.cal = { y: d.getFullYear(), m: d.getMonth(), sel: st.date }; }
      refreshStory();
    } catch (e) { console.error(e); toast('⚠️ ' + errMsg(e), 4000); }
    finally { btn.disabled = false; btn.textContent = '儲存'; }
  }
}

// ---------------- MEMO ----------------
async function renderMemo() {
  const v = $('#view');
  if (!S.couple) return needCouple(v);
  S.memos = await B.select('memos', { eq: { couple_id: S.couple.id }, order: ['pinned desc', 'updated_at desc'] });
  v.innerHTML = `<section class="memo">
    <div class="tab-h"><h2>Memo</h2><button class="icon acc-bg" data-act="new">＋</button></div>
    <div class="memo-grid">${S.memos.map(memoCard).join('') || '<div class="empty" style="grid-column:1/-1">願望清單、購物清單、想對對方說的話…<br>按 ＋ 新增</div>'}</div>
  </section>`;
  v.onclick = (e) => {
    const chk = e.target.closest('[data-chk]');
    if (chk) {
      e.stopPropagation();
      const [id, i] = chk.dataset.chk.split(':'); const m = S.memos.find((x) => x.id === id);
      m.items[i].d = !m.items[i].d;
      chk.classList.toggle('done', m.items[i].d);
      guard(() => B.update('memos', id, { items: m.items }));
      return;
    }
    if (e.target.closest('[data-act=new]')) return openMemo(null);
    const c = e.target.closest('[data-memo]'); if (c) openMemo(S.memos.find((x) => x.id === c.dataset.memo));
  };
}
function memoCard(m) {
  const items = m.items || [];
  return `<div class="mcard" data-memo="${m.id}" style="background:${MEMO_COLORS[m.color] || MEMO_COLORS.default}">
    ${m.pinned ? '<span class="m-pin">📌</span>' : ''}
    ${m.title ? `<div class="m-title">${esc(m.title)}</div>` : ''}
    ${m.body ? `<div class="m-body">${esc(m.body)}</div>` : ''}
    ${items.length ? `<div class="m-items">${items.slice(0, 6).map((it, i) => `<div class="m-it ${it.d ? 'done' : ''}" data-chk="${m.id}:${i}"><span class="cb"></span>${esc(it.t)}</div>`).join('')}${items.length > 6 ? `<div class="muted small">…還有 ${items.length - 6} 項</div>` : ''}</div>` : ''}
    <div class="m-foot">${avatarHtml(memberById(m.author_id), 'av-xs')}<span>${new Date(m.updated_at).toLocaleDateString('zh-TW')}</span></div>
  </div>`;
}
function openMemo(memo) {
  const st = { title: memo?.title || '', body: memo?.body || '', items: JSON.parse(JSON.stringify(memo?.items || [])), color: memo?.color || 'default', pinned: !!memo?.pinned, list: (memo?.items || []).length > 0 };
  const orig = JSON.stringify(st);
  const pg = pushPage(`
    <header class="ph"><button class="icon" data-back>‹</button><div class="ph-t"></div>
      <div class="ph-r"><button class="link" data-act="pin"></button>${memo ? '<button class="link danger" data-act="del">刪除</button>' : ''}<button class="link acc b" data-act="done">完成</button></div></header>
    <div class="pbody me" style="background:${MEMO_COLORS[st.color]}">
      <input class="inp me-title" placeholder="標題" value="${esc(st.title)}" maxlength="100">
      <div class="seg me-mode"><button data-l="0">筆記</button><button data-l="1">清單</button></div>
      <textarea class="inp me-body" placeholder="內容…">${esc(st.body)}</textarea>
      <div class="me-items"></div>
      <div class="me-colors">${Object.entries(MEMO_COLORS).map(([k, c]) => `<button data-c="${k}" style="background:${c}"></button>`).join('')}</div>
    </div>`, (pg) => {
    const upd = () => {
      pg.querySelector('.pbody').style.background = MEMO_COLORS[st.color];
      pg.querySelector('[data-act=pin]').textContent = st.pinned ? '📌 已置頂' : '置頂';
      pg.querySelectorAll('.me-mode button').forEach((b) => b.classList.toggle('on', (b.dataset.l === '1') === st.list));
      pg.querySelectorAll('.me-colors button').forEach((b) => b.classList.toggle('on', b.dataset.c === st.color));
      pg.querySelector('.me-items').style.display = st.list ? '' : 'none';
      renderItems();
    };
    const renderItems = () => {
      const box = pg.querySelector('.me-items');
      box.innerHTML = st.items.map((it, i) => `<div class="me-it"><button class="cb ${it.d ? 'on' : ''}" data-tg="${i}"></button><input class="inp" data-it="${i}" value="${esc(it.t)}"><button class="link" data-rmi="${i}">✕</button></div>`).join('')
        + '<div class="me-it"><span class="cb ghost"></span><input class="inp" data-newit placeholder="新增項目，按 Enter"></div>';
    };
    pg.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'pin') { st.pinned = !st.pinned; upd(); }
      if (a === 'done') { save(true); }
      if (a === 'del') guard(async () => { if (await confirmSheet('刪除這則 Memo？', '刪除')) { await B.remove('memos', memo.id); pg._saved = true; popPage(pg); renderMemo(); } });
      const l = e.target.closest('[data-l]'); if (l) { st.list = l.dataset.l === '1'; upd(); }
      const c = e.target.closest('[data-c]'); if (c) { st.color = c.dataset.c; upd(); }
      const tg = e.target.closest('[data-tg]'); if (tg) { const i = +tg.dataset.tg; st.items[i].d = !st.items[i].d; renderItems(); }
      const rm = e.target.closest('[data-rmi]'); if (rm) { st.items.splice(+rm.dataset.rmi, 1); renderItems(); }
    });
    pg.addEventListener('input', (e) => {
      if (e.target.matches('.me-title')) st.title = e.target.value;
      if (e.target.matches('.me-body')) st.body = e.target.value;
      if (e.target.dataset.it != null) st.items[+e.target.dataset.it].t = e.target.value;
    });
    pg.addEventListener('keydown', (e) => {
      if (e.target.matches('[data-newit]') && e.key === 'Enter') {
        e.preventDefault(); const t = e.target.value.trim(); if (!t) return;
        st.items.push({ t, d: false }); renderItems(); pg.querySelector('[data-newit]').focus();
      }
    });
    upd();
  });
  pg._beforeClose = () => { if (pg._saved) return true; save(false); return false; };
  async function save(explicit) {
    const nt = pg.querySelector('[data-newit]'); if (nt && nt.value.trim()) { st.items.push({ t: nt.value.trim(), d: false }); nt.value = ''; }
    const items = st.list ? st.items.filter((i) => i.t.trim()) : [];
    if (JSON.stringify(st) === orig || (!memo && !st.title.trim() && !st.body.trim() && !items.length)) { pg._saved = true; popPage(pg); return; }
    await guard(async () => {
      const row = { title: st.title.trim(), body: st.body, items, color: st.color, pinned: st.pinned };
      if (memo) await B.update('memos', memo.id, row);
      else await B.insert('memos', { ...row, couple_id: S.couple.id, author_id: S.me.id });
      pg._saved = true; popPage(pg); if (explicit) toast('已儲存');
      if (S.tab === 'memo') renderMemo();
    });
  }
}

// ---------------- MY ----------------
function lockOn() { return !!localStorage.getItem('od_pin'); }
async function renderMy() {
  const v = $('#view');
  const me = S.me;
  v.innerHTML = `<section class="my">
    <div class="my-top">
      <div data-act="profile">${avatarHtml(me, 'av-xl')}</div>
      <div class="my-name">${esc(me.nickname || '未命名')} <span>${moodIcon(me.mood)}</span></div>
      ${S.partner ? `<div class="linked" data-act="connect">${avatarHtml(S.partner, 'av-xs')} 已與 <b>${esc(S.partner.nickname)}</b> 連接 ♥</div>`
    : `<button class="pill" data-act="connect">與戀人連接 →</button>`}
    </div>
    <div class="menu">
      ${[['profile', '個人資料', ''], ['account', '帳戶管理', ''], ['anniv', '紀念日管理', ''], ['decor', '裝飾', ''],
    ['lock', '鎖定設定', lockOn() ? '使用中' : '不使用'], ['backup', '資料備份', '匯出 / 匯入'], ['about', '關於', 'v' + VERSION]]
    .map(([k, t, r]) => `<button class="mi" data-act="${k}"><span>${t}</span><span class="mi-r">${r} ›</span></button>`).join('')}
    </div>
  </section>`;
  v.onclick = (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    ({ profile: openProfile, account: openAccount, anniv: openAnniv, decor: openDecor, lock: openLock, backup: openBackup, about: openAbout, connect: openConnect }[a] || (() => {}))();
  };
}

function openProfile() {
  let newAvatar = null;
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">個人資料</div><button class="link acc b" data-act="save">儲存</button></header>
    <div class="pbody form">
      <label class="av-pick">${avatarHtml(S.me, 'av-xl')}<span class="link">更換頭像</span><input type="file" accept="image/*" hidden></label>
      <label class="fl">暱稱<input class="inp" name="nick" value="${esc(S.me.nickname)}" maxlength="20"></label>
      <label class="fl">生日<input class="inp" type="date" name="bd" value="${S.me.birthday || ''}"></label>
      <label class="fl">今天的心情<button type="button" class="inp mood-now" data-act="mood">${moodIcon(S.me.mood)} 點此更改</button></label>
    </div>`, (pg) => {
    let mood = S.me.mood;
    pg.querySelector('input[type=file]').onchange = (e) => {
      const f = e.target.files[0]; if (!f) return; newAvatar = f;
      pg.querySelector('.av-pick .av').outerHTML = `<div class="av av-xl" style="background-image:url('${URL.createObjectURL(f)}')"></div>`;
    };
    pg.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'mood') moodSheet(mood, (m) => { mood = m; pg.querySelector('.mood-now').textContent = `${moodIcon(m)} 點此更改`; });
      if (a === 'save') guard(async () => {
        const patch = { nickname: pg.querySelector('[name=nick]').value.trim(), birthday: pg.querySelector('[name=bd]').value || null, mood };
        if (newAvatar) {
          const blob = await compressImage(newAvatar, 512, 0.85);
          const old = S.me.avatar_path;
          patch.avatar_path = await B.upload(blob, `u/${S.me.id}/${uuid()}.jpg`);
          if (old) B.removeFiles([old]).catch(() => {});
        }
        await B.update('profiles', S.me.id, patch);
        await reloadCore(); popPage(pg); renderTab(); toast('已更新');
      });
    });
  });
}

function openAccount() {
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">帳戶管理</div><span></span></header>
    <div class="pbody form">
      <div class="kv"><span>模式</span><b>${B.mode === 'demo' ? '示範（本機）' : '雲端 Supabase'}</b></div>
      <div class="kv"><span>Email</span><b>${esc(B.user?.email || '')}</b></div>
      ${B.mode === 'cloud' ? `<label class="fl">新密碼<input class="inp" type="password" name="pw" minlength="6" placeholder="至少 6 碼"></label>
      <button class="btn btn-ghost" data-act="pw">變更密碼</button>
      <button class="btn btn-ghost" data-act="out">登出</button>` : '<button class="btn btn-ghost" data-act="reset">重置示範資料</button>'}
      ${S.couple ? '<button class="btn btn-danger" data-act="leave">解除連接</button><p class="muted small">解除後你看不到共同空間；資料仍保留在空間內，對方仍可看到。用同一組邀請碼可再加入。</p>' : ''}
    </div>`, (pg) => {
    pg.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'pw') guard(async () => { const pw = pg.querySelector('[name=pw]').value; if (pw.length < 6) return toast('至少 6 碼'); await B.changePassword(pw); toast('密碼已更新'); });
      if (a === 'out') guard(async () => { await B.signOut(); location.reload(); });
      if (a === 'reset') guard(async () => { if (await confirmSheet('清空並重置示範資料？')) { await B.resetDemo(); location.reload(); } });
      if (a === 'leave') guard(async () => {
        if (!(await confirmSheet(`確定解除連接？\n邀請碼：${S.couple.invite_code}（請先記下）`, '解除'))) return;
        await B.rpc('leave_couple'); await reloadCore(); popPage(pg); renderShell();
      });
    });
  });
}

function openConnect() {
  if (S.couple) {
    const pg = pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">與戀人連接</div><span></span></header>
      <div class="pbody form center">
        <div class="pair big">${avatarHtml(S.me, 'av-l')}<div class="pair-heart">${heartSvg}</div>${avatarHtml(S.partner, 'av-l')}</div>
        ${S.partner ? `<p>你和 <b>${esc(S.partner.nickname)}</b> 已連接 ♥</p>`
    : `<p>把邀請碼給另一半，對方註冊後在「與戀人連接 → 輸入邀請碼」輸入</p>
           <div class="code">${esc(S.couple.invite_code)}</div>
           <button class="btn btn-acc" data-act="share">分享邀請碼</button>
           <button class="btn btn-ghost" data-act="refresh">對方加入了？重新整理</button>`}
      </div>`, () => {});
    pg.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      const text = `來 OurDays 跟我連接吧！邀請碼：${S.couple.invite_code}\n${location.origin + location.pathname}`;
      if (a === 'share') {
        if (navigator.share) navigator.share({ text }).catch(() => {});
        else navigator.clipboard.writeText(text).then(() => toast('已複製'));
      }
      if (a === 'refresh') guard(async () => { await reloadCore(); popPage(pg); renderShell(); if (S.partner) toast('連接成功 ♥'); else toast('對方還沒加入'); });
    });
    return;
  }
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">與戀人連接</div><span></span></header>
    <div class="pbody form">
      <div class="seg cn-seg"><button class="on" data-m="create">建立空間</button><button data-m="join">輸入邀請碼</button></div>
      <div class="cn" data-p="create">
        <label class="fl">紀念日名稱<input class="inp" name="title" value="交往的日子" maxlength="30"></label>
        <label class="fl">交往第一天<input class="inp" type="date" name="start" value="${todayStr()}"></label>
        <button class="btn btn-acc" data-act="create">建立並取得邀請碼</button>
      </div>
      <div class="cn" data-p="join" hidden>
        <label class="fl">另一半給你的邀請碼<input class="inp code-inp" name="code" maxlength="8" autocapitalize="characters" placeholder="ABC123"></label>
        <button class="btn btn-acc" data-act="join">加入</button>
      </div>
    </div>`, (pg) => {
    pg.addEventListener('click', (e) => {
      const m = e.target.closest('[data-m]');
      if (m) { pg.querySelectorAll('.cn-seg button').forEach((b) => b.classList.toggle('on', b === m)); pg.querySelectorAll('.cn').forEach((c) => c.hidden = c.dataset.p !== m.dataset.m); }
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'create') guard(async () => {
        await B.rpc('create_couple', { p_start: pg.querySelector('[name=start]').value || todayStr(), p_title: pg.querySelector('[name=title]').value.trim() || '交往的日子' });
        await reloadCore(); popPage(pg); renderShell(); openConnect();
      });
      if (a === 'join') guard(async () => {
        const code = pg.querySelector('[name=code]').value.trim(); if (!code) return;
        await B.rpc('join_couple', { p_code: code });
        await reloadCore(); popPage(pg); renderShell(); toast('連接成功 ♥');
      });
    });
  });
}

function openAnniv() {
  if (!S.couple) return openConnect();
  const pg = pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">紀念日管理</div><span></span></header>
    <div class="pbody form" id="annivBody"></div>`, () => {});
  const render = () => {
    const c = S.couple;
    pg.querySelector('#annivBody').innerHTML = `
      <div class="card">
        <label class="fl">主畫面標題<input class="inp" name="title" value="${esc(c.title)}" maxlength="30"></label>
        <label class="fl">交往第一天<input class="inp" type="date" name="start" value="${c.start_date}"></label>
        <label class="sw"><span>第一天算第 1 天<small class="muted">（關閉＝第一天算第 0 天）</small></span><input type="checkbox" name="one" ${c.count_from_one ? 'checked' : ''}></label>
        <button class="btn btn-acc" data-act="savec">儲存</button>
      </div>
      <div class="card">
        <div class="card-h"><span>自訂紀念日</span></div>
        ${S.annivs.map((a) => `<div class="up-row"><span class="up-ico">📌</span><span class="up-t">${esc(a.title)}</span><span class="up-d">${fmtDate(a.date)} · ${{ yearly: '每年', monthly: '每月', none: '單次' }[a.repeat]}</span><button class="link danger" data-dela="${a.id}">刪除</button></div>`).join('') || '<div class="muted small">尚無</div>'}
        <div class="add-anniv">
          <input class="inp" name="at" placeholder="名稱，例如 第一次約會" maxlength="30">
          <div class="row"><input class="inp" type="date" name="ad" value="${todayStr()}"><select class="inp" name="ar"><option value="yearly">每年</option><option value="monthly">每月</option><option value="none">單次</option></select></div>
          <button class="btn btn-ghost" data-act="adda">＋ 新增</button>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><span>接下來的日子</span></div>
        ${upcomingEvents(30, 3650).map((e) => `<div class="up-row"><span class="up-ico">${e.ico}</span><span class="up-t">${esc(e.title)}</span><span class="up-d">${fmtDateW(ymd(e.date))}</span><span class="up-dd">${ddText(e.dd)}</span></div>`).join('')}
      </div>`;
  };
  render();
  pg.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'savec') guard(async () => {
      S.couple = await B.update('couples', S.couple.id, { title: pg.querySelector('[name=title]').value.trim() || '交往的日子', start_date: pg.querySelector('[name=start]').value, count_from_one: pg.querySelector('[name=one]').checked });
      render(); renderTab(); toast('已儲存');
    });
    if (a === 'adda') guard(async () => {
      const t = pg.querySelector('[name=at]').value.trim(); if (!t) return toast('請輸入名稱');
      await B.insert('anniversaries', { couple_id: S.couple.id, title: t, date: pg.querySelector('[name=ad]').value, repeat: pg.querySelector('[name=ar]').value, created_by: S.me.id });
      S.annivs = await B.select('anniversaries', { eq: { couple_id: S.couple.id }, order: 'date asc' }); render(); renderTab();
    });
    const d = e.target.closest('[data-dela]');
    if (d) guard(async () => { if (!(await confirmSheet('刪除這個紀念日？', '刪除'))) return; await B.remove('anniversaries', d.dataset.dela); S.annivs = S.annivs.filter((x) => x.id !== d.dataset.dela); render(); renderTab(); });
  });
}

function openDecor() {
  if (!S.couple) return openConnect();
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">裝飾</div><span></span></header>
    <div class="pbody form">
      <div class="card"><div class="card-h"><span>主題色</span></div>
        <div class="themes">${Object.entries(THEMES).map(([k, c]) => `<button data-t="${k}" class="${S.couple.theme === k ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div></div>
      <div class="card"><div class="card-h"><span>主畫面背景照片</span></div><button class="btn btn-ghost" data-act="bg">更換 / 移除</button></div>
    </div>`, (pg) => {
    pg.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]');
      if (t) guard(async () => { S.couple = await B.update('couples', S.couple.id, { theme: t.dataset.t }); applyTheme(); pg.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b === t)); });
      if (e.target.closest('[data-act=bg]')) bgSheet();
    });
  });
}

// ---------------- LOCK (per-device PIN) ----------------
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('od:' + s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function pinPad(title, onDone) {
  const el = document.createElement('div'); el.className = 'lock';
  let v = '';
  el.innerHTML = `<div class="lock-ico">${heartSvg}</div><div class="lock-t">${esc(title)}</div><div class="lock-dots">${'<i></i>'.repeat(4)}</div>
    <div class="lock-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => `<button ${k === '' ? 'disabled class="blank"' : ''} data-k="${k}">${k}</button>`).join('')}</div>`;
  document.body.appendChild(el);
  const dots = () => el.querySelectorAll('.lock-dots i').forEach((d, i) => d.classList.toggle('on', i < v.length));
  el.querySelector('.lock-pad').onclick = async (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k; if (k == null || k === '') return;
    if (k === '⌫') v = v.slice(0, -1); else if (v.length < 4) v += k;
    dots();
    if (v.length === 4) {
      const res = await onDone(v);
      if (res === true) el.remove();
      else { el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400); v = ''; dots(); if (typeof res === 'string') el.querySelector('.lock-t').textContent = res; }
    }
  };
  return el;
}
function lockGate() {
  if (!lockOn()) return Promise.resolve();
  return new Promise((res) => pinPad('輸入密碼', async (v) => { if ((await sha(v)) === localStorage.getItem('od_pin')) { res(); return true; } return '密碼錯誤'; }));
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (lockOn() && hiddenAt && Date.now() - hiddenAt > 60000 && !$('.lock')) lockGate();
});
function openLock() {
  const on = lockOn();
  const pg = pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">鎖定設定</div><span></span></header>
    <div class="pbody form">
      <p class="muted">開啟後，每次打開 App（或離開超過 1 分鐘回來）要輸入 4 位數密碼。密碼只存在這台裝置。</p>
      ${on ? '<button class="btn btn-ghost" data-act="change">變更密碼</button><button class="btn btn-danger" data-act="off">關閉鎖定</button>' : '<button class="btn btn-acc" data-act="on">開啟鎖定</button>'}
    </div>`, () => {});
  const setNew = () => {
    let first = null;
    pinPad('設定 4 位數密碼', async (v) => {
      if (!first) { first = v; setTimeout(() => { $('.lock .lock-t').textContent = '再輸入一次'; }, 0); return '再輸入一次'; }
      if (first !== v) { first = null; return '兩次不一樣，重新設定'; }
      localStorage.setItem('od_pin', await sha(v)); popPage(pg); renderTab(); toast('已開啟鎖定'); return true;
    });
  };
  pg.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'on' || a === 'change') setNew();
    if (a === 'off') pinPad('輸入目前密碼', async (v) => {
      if ((await sha(v)) !== localStorage.getItem('od_pin')) return '密碼錯誤';
      localStorage.removeItem('od_pin'); popPage(pg); renderTab(); toast('已關閉鎖定'); return true;
    });
  });
}

// ---------------- BACKUP ----------------
const blobToDataUrl = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
async function dataUrlToBlob(u) { return (await fetch(u)).blob(); }
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function openBackup() {
  if (!S.couple) return openConnect();
  const pg = pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">資料備份</div><span></span></header>
    <div class="pbody form">
      <div class="card"><div class="card-h"><span>匯出</span></div>
        <p class="muted small">建議每個月匯出一次存到雲端硬碟。含照片的檔案會比較大。</p>
        <button class="btn btn-ghost" data-act="exp0">匯出文字（JSON）</button>
        <button class="btn btn-acc" data-act="exp1">匯出全部含照片（JSON）</button>
        <div class="muted small" id="expProg"></div>
      </div>
      <div class="card"><div class="card-h"><span>匯入</span></div>
        <p class="muted small">匯入 OurDays 匯出的 JSON（例如從示範模式搬到雲端），內容會「新增」到目前空間，不會覆蓋。</p>
        <label class="btn btn-ghost">選擇 JSON 檔<input type="file" accept="application/json,.json" hidden></label>
        <div class="muted small" id="impProg"></div>
      </div>
    </div>`, () => {});
  const prog = (id, t) => { pg.querySelector(id).textContent = t; };
  pg.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'exp0' || a === 'exp1') guard(async () => {
      const cid = S.couple.id; prog('#expProg', '讀取資料中…');
      const [stories, comments, memos] = await Promise.all([
        B.select('stories', { eq: { couple_id: cid }, order: 'story_date asc' }),
        B.select('comments', { eq: { couple_id: cid }, order: 'created_at asc' }),
        B.select('memos', { eq: { couple_id: cid }, order: 'created_at asc' }),
      ]);
      const out = {
        app: 'ourdays', version: 1, exported_at: new Date().toISOString(),
        couple: { title: S.couple.title, start_date: S.couple.start_date, count_from_one: S.couple.count_from_one },
        members: S.members.map((m) => ({ id: m.id, nickname: m.nickname, birthday: m.birthday })),
        anniversaries: S.annivs.map(({ title, date, repeat }) => ({ title, date, repeat })),
        stories: stories.map((s) => ({ ...s, comments: comments.filter((c) => c.story_id === s.id) })),
        memos, files: {},
      };
      if (a === 'exp1') {
        const paths = stories.flatMap((s) => s.photos || []);
        let i = 0;
        for (const p of paths) { prog('#expProg', `打包照片 ${++i}/${paths.length}`); const b = await B.fetchBlob(p); if (b) out.files[p] = await blobToDataUrl(b); }
      }
      prog('#expProg', '');
      await saveFile(new Blob([JSON.stringify(out)], { type: 'application/json' }), `ourdays-${todayStr()}${a === 'exp1' ? '-full' : ''}.json`);
    });
  });
  pg.querySelector('input[type=file]').onchange = (e) => guard(async () => {
    const f = e.target.files[0]; if (!f) return;
    const d = JSON.parse(await f.text());
    if (d.app !== 'ourdays') throw new Error('不是 OurDays 的備份檔');
    if (!(await confirmSheet(`匯入 ${d.stories.length} 篇故事、${d.memos.length} 則 Memo、${d.anniversaries.length} 個紀念日？`, '匯入', false))) return;
    const cid = S.couple.id;
    const mapAuthor = (oldId) => {
      if (S.members.some((m) => m.id === oldId)) return oldId;
      const nick = d.members.find((m) => m.id === oldId)?.nickname;
      return S.members.find((m) => m.nickname === nick)?.id || S.me.id;
    };
    for (const a of d.anniversaries) await B.insert('anniversaries', { ...a, couple_id: cid, created_by: S.me.id });
    let i = 0;
    for (const s of d.stories) {
      prog('#impProg', `故事 ${++i}/${d.stories.length}`);
      const photos = [];
      for (const p of s.photos || []) {
        if (!d.files?.[p]) continue;
        photos.push(await B.upload(await dataUrlToBlob(d.files[p]), `${cid}/s/${uuid()}.jpg`));
      }
      const ns = await B.insert('stories', { couple_id: cid, author_id: mapAuthor(s.author_id), story_date: s.story_date, title: s.title || '', body: s.body || '', mood: s.mood, photos, created_at: s.created_at });
      for (const c of s.comments || []) await B.insert('comments', { story_id: ns.id, couple_id: cid, author_id: mapAuthor(c.author_id), body: c.body, created_at: c.created_at });
    }
    for (const m of d.memos) await B.insert('memos', { couple_id: cid, author_id: mapAuthor(m.author_id), title: m.title, body: m.body, items: m.items, color: m.color, pinned: m.pinned });
    S.annivs = await B.select('anniversaries', { eq: { couple_id: cid }, order: 'date asc' });
    prog('#impProg', '完成 ✔'); toast('匯入完成');
  });
}

function openAbout() {
  pushPage(`<header class="ph"><button class="icon" data-back>‹</button><div class="ph-t">關於</div><span></span></header>
    <div class="pbody form center">
      <div class="auth-logo">${heartSvg}</div><h2>OurDays</h2><p class="muted">v${VERSION} · ${B.mode === 'demo' ? '示範模式' : '雲端模式'}</p>
      <p class="muted small">iPhone：Safari 開啟 → 分享 → 加入主畫面</p>
    </div>`);
}

boot();
