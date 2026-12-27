/* Live updates between phones, through the organization's own Firebase project.
   Every phone keeps the whole agenda, so it also works offline: changes wait in "out" and are sent on reconnection.
   Who may read or write what is decided by the rules in rules.json, on the server, not by this file. */
(() => {
  const N = window.Phone, T = ((!N || N.web) && window.__fb) || {}, enc = encodeURIComponent, store = window.Native.store, SET = 'settings/main';
  const AUTH = T.auth || 'https://identitytoolkit.googleapis.com', TOKEN = T.token || 'https://securetoken.googleapis.com', BG = location.search === '?bg';
  const goodDb = u => (T.db && u === T.db) || /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)?\.(firebaseio\.com|firebasedatabase\.app)$/.test(u);
  const E = code => Object.assign(new Error(code), {code});
  const blank = () => ({cfg: null, user: null, role: '', name: '', team: '', code: '', out: {}, mine: null});
  let Y = blank(), state = 'off', M = {shared: null, priv: null}, es = {}, ready = {}, last = 0, timer = 0, wait = 1500, gen = 0, busy = false, refreshing = null;
  const read = () => { try { const x = JSON.parse(window.Native.loadSync() || 'null'); if (x) Y = {...blank(), ...x} } catch (e) { console.error(e) } };
  read();
  const keep = () => window.Native.saveSync(JSON.stringify(Y));
  const canEdit = () => !Y.user || !Y.role || Y.role === 'owner' || Y.role === 'edit' || Y.role === 'wait';
  const sends = () => Y.role === 'owner' || Y.role === 'edit';
  const tell = () => { self.__role?.(canEdit(), Y.user?.uid || null); self.__team?.() };
  const say = s => { if (state !== s) { state = s; tell() } };

  /* ---------- accounts ---------- */
  const post = async (url, body, form) => {
    let r; try { r = await fetch(url, {method: 'POST', headers: {'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json'}, body: form ? body : JSON.stringify(body)}) } catch { throw E('net') }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw E(String(j.error?.message || j.error || r.status));
    return j;
  };
  const signIn = async (cfg, email, pass, fresh) => {
    const j = await post(`${AUTH}/v1/accounts:${fresh ? 'signUp' : 'signInWithPassword'}?key=${enc(cfg.key)}`, {email, password: pass, returnSecureToken: true});
    return {uid: j.localId, email: j.email || email, id: j.idToken, ref: j.refreshToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000};
  };
  const token = force => {
    const u = Y.user; if (!u) return Promise.reject(E('auth'));
    if (!force && u.id && u.exp > Date.now() + 60000) return Promise.resolve(u.id);
    return refreshing ??= post(`${TOKEN}/v1/token?key=${enc(Y.cfg.key)}`, 'grant_type=refresh_token&refresh_token=' + enc(u.ref), true).then(j => {
      Object.assign(u, {id: j.id_token, ref: j.refresh_token || u.ref, exp: Date.now() + (+j.expires_in || 3600) * 1000}); keep(); return u.id;
    }, e => { if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|INVALID_GRANT/.test(e.code)) throw E('signin'); throw e }).finally(() => { refreshing = null });
  };
  const req = async (method, path, body, again) => {
    const id = await token(again);
    let r; try { r = await fetch(`${Y.cfg.db}/${path}.json?auth=${enc(id)}${method === 'GET' ? '' : '&print=silent'}`, {method, body: body === undefined ? undefined : JSON.stringify(body)}) } catch { throw E('net') }
    if (r.ok) return r.status === 204 ? null : r.json();
    const j = await r.json().catch(() => ({})), m = String(j.error || r.status);
    if (r.status === 401 && /expired|invalid|could not parse/i.test(m) && !again) return req(method, path, body, true);
    throw E(/permission denied/i.test(m) ? 'denied' : r.status >= 500 ? 'net' : m);
  };

  /* ---------- setup text and invitations ---------- */
  const setup = text => {
    const key = /apiKey["']?\s*[:=]\s*["']([\w-]{20,60})["']/.exec(text)?.[1], db = /databaseURL["']?\s*[:=]\s*["'](https?:\/\/[^"'\s]+?)\/?["']/.exec(text)?.[1] || /(https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.(?:firebaseio\.com|firebasedatabase\.app))/.exec(text)?.[1];
    if (!key) throw E('nokey'); if (!db || !goodDb(db)) throw E('nodb');
    return {key, db};
  };
  const b64u = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
  const invite = () => 'MAW1.' + b64u(JSON.stringify({k: Y.cfg.key, d: Y.cfg.db, c: Y.code, n: Y.team}));
  const opened = text => { const m = /MAW1\.([\w-]+)/.exec(text || ''); try { const j = JSON.parse(unb(m[1])); if (j.k && goodDb(j.d) && j.c) return {cfg: {key: j.k, db: j.d}, code: String(j.c), team: String(j.n || '').slice(0, 80)} } catch { /* told below */ } throw E('badinvite') };
  const code = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(24)); return [...r].map(x => a[x % a.length]).join('') };

  /* ---------- starting and joining a team ---------- */
  const begin = (cfg, user, x) => { stop(); Y = {...blank(), cfg, user, ...x, mine: {...store.docs()}}; M = {shared: null, priv: null} };
  const member = async () => { try { return await req('GET', 'shared/members/' + Y.user.uid) } catch (e) { throw e.code === 'denied' ? E('rules') : e } };
  const attempt = async (f) => { const was = Y; try { await f() } catch (e) { Y = was; keep(); tell(); if (Y.user) start(); throw e } };
  const create = o => attempt(async () => {
    const cfg = setup(o.text), user = await signIn(cfg, o.email, o.pass, o.fresh);
    begin(cfg, user, {name: o.name, team: o.team || o.name});
    const me = await member();
    if (me && me.role !== 'owner') throw E('taken');
    if (!me) {
      try { await req('PUT', 'shared/info', {owner: user.uid, name: Y.team, at: Date.now()}) } catch (e) { throw e.code === 'denied' ? E('taken') : e }
      await req('PUT', 'shared/members/' + user.uid, {name: o.name, role: 'owner', at: Date.now()});
      Y.code = code(); await req('PUT', 'code', Y.code);
    } else { Y.code = await req('GET', 'code') || ''; if (!Y.code) { Y.code = code(); await req('PUT', 'code', Y.code) } }
    keep(); await start();
  });
  const join = o => attempt(async () => {
    const v = opened(o.text), user = await signIn(v.cfg, o.email, o.pass, o.fresh);
    begin(v.cfg, user, {name: o.name, team: v.team});
    const me = await member();
    if (!me) try { await req('PUT', 'shared/members/' + user.uid, {name: o.name, role: 'wait', at: Date.now(), code: v.code}) } catch (e) { throw e.code === 'denied' ? E('badcode') : e }
    if (me?.role === 'owner') Y.code = await req('GET', 'code') || '';
    keep(); await start();
  });
  const reset = (text, email) => { let c; try { c = opened(text).cfg } catch { c = setup(text) } return post(`${AUTH}/v1/accounts:sendOobCode?key=${enc(c.key)}`, {requestType: 'PASSWORD_RESET', email}) };

  /* ---------- the live connection ---------- */
  const role = r => {
    const was = Y.role; if (r === was) return; Y.role = r;
    if ((r === 'owner' || r === 'edit') && (was === '' || was === 'wait')) for (const [p, d] of Object.entries(store.docs())) if (p !== SET || r === 'owner') Y.out[p] = d.upd || 1;
    if (r === 'view') { Y.out = {}; if (was === '' || was === 'wait') store.replace({}); else store.change(Object.keys(store.docs()).filter(p => p.startsWith('private/')).map(p => [p, null])) }
    keep(); tell();
  };
  const stop = () => { gen++; clearTimeout(timer); for (const k in es) es[k].close(); es = {}; ready = {} };
  const later = (ms, f = start) => { clearTimeout(timer); timer = setTimeout(f, ms) };
  const lose = () => { const mine = Y.mine || {}; stop(); Y = blank(); keep(); store.replace(mine); state = 'removed'; tell() };
  const start = async () => {
    stop(); if (!Y.user || !Y.cfg) return say('off');
    const g = gen; if (state !== 'offline') say('connect');
    try {
      const me = await member(); if (g !== gen) return;
      if (!me) return lose();
      if (me.role === 'wait') { role('wait'); say('wait'); return later(6000) }
      role(me.role); const id = await token(); if (g !== gen) return;
      open('shared', id); if (sends()) open('priv', id);
      last = Date.now(); wait = 1500;
    } catch (e) {
      if (g !== gen) return;
      say(e.code === 'signin' || e.code === 'rules' ? e.code : 'offline'); if (BG) return window.Native.done(); later(wait = Math.min(wait * 1.7, 60000));
    }
  };
  const open = (k, id) => {
    const s = es[k] = new EventSource(`${Y.cfg.db}/${k}.json?auth=${enc(id)}`), g = gen, on = (n, f) => s.addEventListener(n, e => { if (g === gen) { last = Date.now(); f(e) } });
    on('put', e => take(k, JSON.parse(e.data), false)); on('patch', e => take(k, JSON.parse(e.data), true)); on('keep-alive', () => {});
    on('cancel', () => later(300)); on('auth_revoked', () => { Y.user.exp = 0; later(100) });
    /* browsers differ in how, and whether, they reconnect by themselves, so this always starts afresh */
    s.onerror = () => { if (g !== gen) return; for (const n in es) es[n].close(); es = {}; ready = {}; say('offline'); later(wait = Math.min(wait * 1.7, 60000)) };
  };
  setInterval(() => { if (Object.keys(es).length && Date.now() - last > 75000) start() }, 15000);

  const setAt = (root, seg, v) => {
    if (!seg.length) return v; const o = root && typeof root === 'object' ? root : {}; let c = o;
    for (const k of seg.slice(0, -1)) c = c[k] = c[k] && typeof c[k] === 'object' ? c[k] : {};
    if (v === null) delete c[seg.at(-1)]; else c[seg.at(-1)] = v; return o;
  };
  const far = p => p === SET ? 'shared/brand' : p.startsWith('private/') ? 'priv/' + p.slice(8) : p.startsWith('room/') ? 'shared/room/' + p.slice(5) : 'shared/open/' + p.slice(9);
  const there = p => far(p).split('/').reduce((o, k) => o?.[k], M) || null;
  const near = (k, seg) => {
    const under = (pre, o) => [...new Set([...Object.keys(o || {}).map(i => pre + i), ...Object.keys(store.docs()).filter(p => p.startsWith(pre))])];
    if (k === 'priv') return seg[0] ? ['private/' + seg[0]] : under('private/', M.priv);
    const a = !seg[0]; let out = [];
    if (a || seg[0] === 'open') out = out.concat(seg[1] ? ['meetings/' + seg[1]] : under('meetings/', M.shared?.open));
    if (a || seg[0] === 'room') out = out.concat(seg[1] ? ['room/' + seg[1]] : under('room/', M.shared?.room));
    if (a || seg[0] === 'brand') out.push(SET);
    return out;
  };
  /* the phone's own unsent change wins only if it is newer */
  const settle = p => {
    const r = there(p), mine = store.docs()[p], pend = Y.out[p];
    if (r && typeof r.j === 'string') {
      if (pend && (mine?.upd || pend) > r.upd) return null;
      delete Y.out[p]; if (mine && mine.upd === r.upd) return null;
      let j; try { j = JSON.parse(r.j) } catch { return null }
      const d = store.clean(p, {...j, by: j.by || r.by}); if (!d) return null; d.upd = r.upd;
      const logo = p !== SET ? undefined : /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(j.logo || '') ? j.logo : '';
      return {p, d, logo, who: r.by};
    }
    if (pend && mine) return null;
    delete Y.out[p]; return mine && p !== SET ? {p, d: null, who: ''} : null;
  };
  const take = (k, {path, data}, patch) => {
    const seg = path.split('/').filter(Boolean), first = !ready[k], touched = new Set();
    for (const [s, v] of patch ? Object.entries(data || {}).map(([n, x]) => [[...seg, ...n.split('/').filter(Boolean)], x]) : [[seg, data]]) { M[k] = setAt(M[k], s, v); near(k, s).forEach(p => touched.add(p)) }
    const me = M.shared?.members?.[Y.user.uid];
    if (k === 'shared') { if (!me) return lose(); if (me.role !== Y.role) return start(); if (M.shared.info?.name) Y.team = M.shared.info.name }
    const ch = [...touched].map(settle).filter(Boolean), brand = ch.find(c => c.p === SET);
    if (ch.length) store.change(ch.map(c => [c.p, c.d]), brand?.logo);
    ready[k] = true; keep();
    if (Object.keys(es).every(n => ready[n])) { say('live'); wait = 1500; flush() }
    const others = ch.filter(c => c.who && c.who !== Y.user.uid && c.p !== SET); if (!first && others.length) self.__live?.(nameOf(others[0].who), others.length);
    if (brand) self.__brand?.(); self.__team?.();
  };
  const pack = p => { const d = store.docs()[p]; if (p === SET) return {j: JSON.stringify({owner: d.owner || '', logo: window.Native.logo() || ''}), upd: d.upd, by: Y.user.uid}; const {upd, ...x} = d; return {j: JSON.stringify(x), upd, by: Y.user.uid} };
  const flush = async () => {
    if (busy || !sends() || state !== 'live') return; busy = true; const g = gen;
    try {
      for (const p of Object.keys(Y.out)) {
        const at = Y.out[p]; if (g !== gen) break;
        try { if (store.docs()[p]) await req('PUT', far(p), pack(p)); else await req('DELETE', far(p)); if (Y.out[p] === at) { delete Y.out[p]; keep() } }
        catch (e) { if (e.code === 'net') throw e; delete Y.out[p]; keep(); const c = settle(p); if (c) store.change([[c.p, c.d]], c.logo); self.__refused?.() }
      }
    } catch { say('offline'); later(4000) }
    busy = false; self.__team?.();
    if (Object.keys(Y.out).length && state === 'live') setTimeout(flush, 50); else if (BG && state === 'live') setTimeout(() => window.Native.done(), 1200);
  };
  window.Native.onLocal = (p, at) => { if (!Y.user || !sends()) return; Y.out[p] = at; keep(); flush() };

  const nameOf = u => M.shared?.members?.[u]?.name || '';
  window.Live = {
    create, join, reset, invite, canEdit, nameOf, setup, opened, start,
    state: () => state, role: () => Y.role, team: () => Y.team, on: () => !!Y.user, me: () => ({uid: Y.user?.uid || null, email: Y.user?.email || '', name: Y.name}), pending: () => Object.keys(Y.out).length,
    people: () => Object.entries(M.shared?.members || {}).map(([uid, m]) => ({uid, name: String(m.name || ''), role: m.role})).sort((a, b) => (b.role === 'wait') - (a.role === 'wait') || (b.role === 'owner') - (a.role === 'owner') || a.name.localeCompare(b.name)),
    setRole: (u, r) => r ? req('PUT', `shared/members/${u}/role`, r) : req('DELETE', 'shared/members/' + u),
    newCode: async () => { const c = code(); await req('PUT', 'code', c); Y.code = c; keep(); tell() },
    leave: async () => { const own = Y.role === 'owner', mine = Y.mine; if (!own) try { await req('DELETE', 'shared/members/' + Y.user.uid) } catch (e) { if (e.code === 'net') throw e } stop(); Y = blank(); keep(); if (!own) store.replace(mine || {}); M = {shared: null, priv: null}; say('off'); tell() }
  };
  document.addEventListener('visibilitychange', () => { if (BG) return; if (document.hidden) { if (Y.user) { stop(); state = 'connect' } } else { store.reload(); read(); self.__brand?.(); start() } });
  addEventListener('online', () => Y.user && !document.hidden && start());
  addEventListener('load', () => setTimeout(start, 300));
})();
