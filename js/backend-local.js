// Demo mode: same interface as the Supabase backend, data stored in this browser's IndexedDB
// Used before config.js is filled in, for previewing the UI and testing; no account or internet needed
const DB = 'ourdays-demo';

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(db, store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode); const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => rej(t.error);
  });
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now());
const nowIso = () => new Date().toISOString();

function seed() {
  const cid = 'demo-couple';
  const iso = (d) => d.toISOString().slice(0, 10);
  const today = new Date();
  const ago = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return iso(d); };
  return {
    couples: [{ id: cid, invite_code: 'DEMO42', title: '認識ㄉ日子', start_date: '2023-03-18', count_from_one: true, bg_path: null, theme: 'pink', created_by: 'me', created_at: nowIso() }],
    profiles: [
      { id: 'me', nickname: '我', avatar_path: null, birthday: '1996-12-28', mood: 'cloud', couple_id: cid },
      { id: 'pt', nickname: '寶貝', avatar_path: null, birthday: '1998-05-20', mood: 'rain', couple_id: cid },
    ],
    anniversaries: [{ id: uid(), couple_id: cid, title: '第一次出國', date: '2025-04-03', repeat: 'yearly', created_at: nowIso() }],
    stories: [
      { id: uid(), couple_id: cid, author_id: 'pt', story_date: ago(0), title: '', body: '今天好累，但下班看到你傳的貓咪照片就好了 🐱', mood: 'cloud', photos: [], created_at: nowIso(), updated_at: nowIso() },
      { id: uid(), couple_id: cid, author_id: 'me', story_date: ago(3), title: '火鍋', body: '吃到撐。下次要點兩份牛。', mood: 'sun', photos: [], created_at: nowIso(), updated_at: nowIso() },
      { id: uid(), couple_id: cid, author_id: 'pt', story_date: ago(12), title: '看展', body: '下雨天的美術館人超少，拍了好多照片。', mood: 'rain', photos: [], created_at: nowIso(), updated_at: nowIso() },
    ],
    comments: [],
    memos: [
      { id: uid(), couple_id: cid, author_id: 'pt', title: '想去的地方', body: '', items: [{ t: '合歡山看雪', d: false }, { t: '墾丁', d: true }, { t: '京都賞楓', d: false }], color: 'pink', pinned: true, created_at: nowIso(), updated_at: nowIso() },
      { id: uid(), couple_id: cid, author_id: 'me', title: '禮物清單', body: '耳機、香氛蠟燭', items: [], color: 'default', pinned: false, created_at: nowIso(), updated_at: nowIso() },
    ],
  };
}

export async function createLocalBackend() {
  const db = await idb();
  let data = await tx(db, 'kv', 'readonly', (s) => s.get('data'));
  if (!data) { data = seed(); await tx(db, 'kv', 'readwrite', (s) => s.put(data, 'data')); }
  const save = () => tx(db, 'kv', 'readwrite', (s) => s.put(data, 'data'));
  const urlCache = new Map();
  const listeners = new Set();
  const emit = (t) => listeners.forEach((f) => f(t, {}));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const api = {
    mode: 'demo',
    user: { id: 'me', email: 'demo@local' },
    async init() { return api.user; },
    async signUp() { return api.user; },
    async signIn() { return api.user; },
    async signOut() {},
    async changePassword() {},
    async loadMe() { return clone(data.profiles.find((p) => p.id === api.user.id)); },
    async loadCouple(cid) {
      if (!cid) return { couple: null, members: [] };
      return { couple: clone(data.couples.find((c) => c.id === cid) || null), members: clone(data.profiles.filter((p) => p.couple_id === cid)) };
    },
    async rpc(name, args) {
      const me = data.profiles.find((p) => p.id === api.user.id);
      if (name === 'create_couple') {
        const c = { id: uid(), invite_code: Math.random().toString(36).slice(2, 8).toUpperCase(), title: args.p_title || '交往的日子', start_date: args.p_start, count_from_one: true, bg_path: null, theme: 'pink', created_by: me.id, created_at: nowIso() };
        data.couples.push(c); me.couple_id = c.id; await save(); return c.invite_code;
      }
      if (name === 'join_couple') {
        const c = data.couples.find((x) => x.invite_code === String(args.p_code).trim().toUpperCase());
        if (!c) throw new Error('CODE_NOT_FOUND');
        me.couple_id = c.id; await save(); return c.id;
      }
      if (name === 'leave_couple') { me.couple_id = null; await save(); return null; }
      throw new Error('unknown rpc ' + name);
    },
    async select(table, q = {}) {
      let rows = (data[table] || []).filter((r) => {
        for (const [k, v] of Object.entries(q.eq || {})) if (r[k] !== v) return false;
        for (const [k, v] of Object.entries(q.gte || {})) if (!(r[k] >= v)) return false;
        for (const [k, v] of Object.entries(q.lte || {})) if (!(r[k] <= v)) return false;
        for (const [k, v] of Object.entries(q.in || {})) if (!v.includes(r[k])) return false;
        if (q.search) {
          const s = q.search.toLowerCase();
          if (!((r.title || '').toLowerCase().includes(s) || (r.body || '').toLowerCase().includes(s))) return false;
        }
        return true;
      });
      const orders = [].concat(q.order || []).map((o) => o.split(' '));
      rows.sort((a, b) => {
        for (const [c, d] of orders) {
          const x = a[c], y = b[c];
          if (x === y) continue;
          const r = (x > y ? 1 : -1) * (d === 'asc' ? 1 : -1);
          return r;
        }
        return 0;
      });
      if (q.limit != null) rows = rows.slice(q.offset || 0, (q.offset || 0) + q.limit);
      return clone(rows);
    },
    async insert(table, row) {
      const r = { id: uid(), created_at: nowIso(), updated_at: nowIso(), ...row };
      if (table === 'profiles') throw new Error('no');
      (data[table] ||= []).push(r); await save(); emit(table); return clone(r);
    },
    async update(table, id, patch) {
      const r = data[table].find((x) => x.id === id);
      if (!r) throw new Error('not found');
      Object.assign(r, patch, table === 'stories' || table === 'memos' ? { updated_at: nowIso() } : {});
      await save(); emit(table); return clone(r);
    },
    async remove(table, id) {
      data[table] = data[table].filter((x) => x.id !== id);
      if (table === 'stories') data.comments = data.comments.filter((c) => c.story_id !== id);
      await save(); emit(table);
    },
    async upload(blob, path) { await tx(db, 'files', 'readwrite', (s) => s.put(blob, path)); urlCache.delete(path); return path; },
    async urls(paths) {
      const out = {};
      for (const p of paths) {
        if (!p) continue;
        if (!urlCache.has(p)) {
          const b = await tx(db, 'files', 'readonly', (s) => s.get(p));
          if (b) urlCache.set(p, URL.createObjectURL(b));
        }
        if (urlCache.has(p)) out[p] = urlCache.get(p);
      }
      return out;
    },
    async fetchBlob(path) { return tx(db, 'files', 'readonly', (s) => s.get(path)); },
    async removeFiles(paths) { for (const p of paths.filter(Boolean)) { await tx(db, 'files', 'readwrite', (s) => s.delete(p)); urlCache.delete(p); } },
    subscribe(_cid, fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async resetDemo() { data = seed(); await save(); await tx(db, 'files', 'readwrite', (s) => s.clear()); },
  };
  return api;
}
