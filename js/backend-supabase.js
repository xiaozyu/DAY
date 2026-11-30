// Supabase backend: all reads and writes go through here
const BUCKET = 'ourdays';

export async function createSupabaseBackend(cfg) {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  const urlCache = new Map(); // path -> {url, exp}

  const chk = ({ data, error }) => { if (error) throw error; return data; };

  const api = {
    mode: 'cloud',
    user: null,

    async init() {
      const { data } = await sb.auth.getSession();
      api.user = data.session?.user || null;
      sb.auth.onAuthStateChange((_e, s) => { api.user = s?.user || null; });
      return api.user;
    },
    async signUp(email, password, nickname) {
      const d = chk(await sb.auth.signUp({ email, password, options: { data: { nickname } } }));
      if (!d.session) throw new Error('註冊成功，但專案開了 Email 驗證：請到信箱點驗證連結後再登入（或在 Supabase 關掉 Confirm email）');
      api.user = d.user; return d.user;
    },
    async signIn(email, password) {
      const d = chk(await sb.auth.signInWithPassword({ email, password }));
      api.user = d.user; return d.user;
    },
    async signOut() { await sb.auth.signOut(); api.user = null; },
    async changePassword(pw) { chk(await sb.auth.updateUser({ password: pw })); },

    async loadMe() {
      return chk(await sb.from('profiles').select('*').eq('id', api.user.id).maybeSingle());
    },
    async loadCouple(coupleId) {
      if (!coupleId) return { couple: null, members: [] };
      const couple = chk(await sb.from('couples').select('*').eq('id', coupleId).maybeSingle());
      const members = chk(await sb.from('profiles').select('*').eq('couple_id', coupleId));
      return { couple, members };
    },
    async rpc(name, args = {}) { return chk(await sb.rpc(name, args)); },

    async select(table, q = {}) {
      let r = sb.from(table).select(q.cols || '*', q.count ? { count: 'exact' } : undefined);
      for (const [k, v] of Object.entries(q.eq || {})) r = r.eq(k, v);
      for (const [k, v] of Object.entries(q.gte || {})) r = r.gte(k, v);
      for (const [k, v] of Object.entries(q.lte || {})) r = r.lte(k, v);
      for (const [k, v] of Object.entries(q.in || {})) r = r.in(k, v.length ? v : ['00000000-0000-0000-0000-000000000000']);
      if (q.search) {
        const s = q.search.replace(/[,()%*\\]/g, ' ').trim();
        if (s) r = r.or(`title.ilike.*${s}*,body.ilike.*${s}*`);
      }
      for (const o of [].concat(q.order || [])) {
        const [col, dir] = o.split(' ');
        r = r.order(col, { ascending: dir === 'asc' });
      }
      if (q.limit != null) r = r.range(q.offset || 0, (q.offset || 0) + q.limit - 1);
      return chk(await r);
    },
    async insert(table, row) { return chk(await sb.from(table).insert(row).select().single()); },
    async update(table, id, patch) { return chk(await sb.from(table).update(patch).eq('id', id).select().single()); },
    async remove(table, id) { chk(await sb.from(table).delete().eq('id', id)); },

    async upload(blob, path) {
      chk(await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true }));
      return path;
    },
    async urls(paths) {
      const out = {}; const need = [];
      const now = Date.now();
      for (const p of paths) {
        if (!p) continue;
        const c = urlCache.get(p);
        if (c && c.exp > now) out[p] = c.url; else need.push(p);
      }
      for (let i = 0; i < need.length; i += 100) {
        const part = need.slice(i, i + 100);
        const d = chk(await sb.storage.from(BUCKET).createSignedUrls(part, 60 * 60 * 24));
        for (const it of d) {
          if (it.signedUrl) { out[it.path] = it.signedUrl; urlCache.set(it.path, { url: it.signedUrl, exp: now + 60 * 60 * 23 * 1000 }); }
        }
      }
      return out;
    },
    async fetchBlob(path) {
      return chk(await sb.storage.from(BUCKET).download(path));
    },
    async removeFiles(paths) {
      paths = paths.filter(Boolean);
      if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    },

    subscribe(coupleId, fn) {
      const ch = sb.channel('couple-' + coupleId);
      for (const t of ['stories', 'comments', 'memos']) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `couple_id=eq.${coupleId}` },
          (p) => fn(t, p));
      }
      ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `couple_id=eq.${coupleId}` },
        (p) => fn('profiles', p));
      ch.subscribe();
      return () => sb.removeChannel(ch);
    },
  };
  return api;
}
