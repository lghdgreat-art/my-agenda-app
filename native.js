/* Joins the agenda page to the phone: keeps the data in the app's private storage and passes files, reminders
   and settings to Android. In an ordinary browser (for testing) it uses localStorage and records the calls. */
(() => {
  const N = window.Phone, L = {calls: []};
  const ls = {get: k => { try { return localStorage.getItem(k) || '' } catch { return '' } }, set: (k, v) => { try { localStorage.setItem(k, v); return true } catch { return false } }};
  const load = () => N ? N.load() : ls.get('agenda'), save = s => N ? N.save(s) : ls.set('agenda', s);
  const call = (f, ...a) => N ? N[f](...a) : (L.calls.push([f, ...a]), L[f] ? L[f](...a) : true);

  let S = {v: 1, docs: {}, del: {}, prefs: '', logo: ''};
  try { const x = JSON.parse(load() || 'null'); if (x && x.docs) S = {...S, ...x} } catch (e) { console.error(e) }
  const keep = next => { if (!save(JSON.stringify(next))) return false; S = next; return true };

  /* same calls as the shared online store, so the agenda code is one and the same */
  const subs = new Set(), snap = (p, d) => ({id: p.split('/').pop(), exists: !!d, data: () => d, metadata: {fromCache: false, hasPendingWrites: false}});
  const all = c => { const docs = Object.entries(S.docs).filter(([k]) => k.startsWith(c + '/')).map(([k, d]) => snap(k, d)); return {docs, size: docs.length, empty: !docs.length, metadata: {fromCache: false}} };
  const fire = () => subs.forEach(f => f());
  const merge = (a, b) => { const o = {...a}; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(o[k] || {}, b[k]) : b[k]; return o };
  const stamp = p => Math.max(Date.now(), (S.docs[p]?.upd || 0) + 1);
  const put = (p, d) => { const del = {...S.del}, upd = stamp(p); delete del[p]; if (!keep({...S, docs: {...S.docs, [p]: {...d, upd}}, del})) throw {code: 'unavailable'}; api.onLocal?.(p, upd); fire() };
  const listen = g => { subs.add(g); setTimeout(g, 0); return () => subs.delete(g) };
  const db = {
    doc: p => ({
      set: async d => put(p, d),
      update: async d => { if (!S.docs[p]) throw {code: 'unavailable'}; put(p, merge(S.docs[p], d)) },
      delete: async () => { const docs = {...S.docs}, at = stamp(p); delete docs[p]; if (!keep({...S, docs, del: {...S.del, [p]: at}})) throw {code: 'unavailable'}; api.onLocal?.(p, at); fire() },
      onSnapshot: f => listen(() => f(snap(p, S.docs[p])))}),
    collection: c => ({onSnapshot: f => listen(() => f(all(c)))})};

  /* files from other people are checked field by field before anything is kept */
  const str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '', day = x => /^\d{4}-\d\d-\d\d$/.test(x) ? x : '', hour = x => /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : '', id = x => /^[\w-]{1,60}$/.test(x);
  const clean = (p, d) => {
    const [c, k, more] = p.split('/');
    if (more !== undefined || !d || typeof d !== 'object') return null;
    const upd = Math.min(+d.upd || 0, Date.now());
    if (p === 'settings/main') return {owner: str(d.owner, 80), upd};
    if (!['meetings', 'private', 'room'].includes(c) || !id(k) || !str(d.title, 200) || !day(d.date) || !hour(d.start) || !hour(d.end)) return null;
    const done = {}; for (const [q, on] of Object.entries(d.done || {}).slice(0, 5000)) if (/^[\w-]{1,60}@\d{4}-\d\d-\d\d$/.test(q)) done[q] = !!on;
    const list = (x, f) => Array.isArray(x) ? x.map(f).filter(v => v !== null && v !== '') : [];
    return {title: str(d.title, 200), type: c === 'room' ? 'room' : ['work', 'call', 'finance', 'medical', 'family', 'travel', 'study', 'personal'].includes(d.type) ? d.type : 'work', imp: !!d.imp, all: !!d.all, date: d.date, start: d.start, end: d.end, rep: ['none', 'daily', 'work', 'weekly', 'two', 'monthly', 'yearly'].includes(d.rep) ? d.rep : 'none', until: day(d.until), ex: list(d.ex, day),
      rem: list(d.rem, r => [0, 5, 10, 15, 30, 60, 1440].includes(r) ? r : null), place: str(d.place, 500), link: /^https:\/\//i.test(d.link || '') ? str(d.link, 1000) : '', phone: str(d.phone, 40), people: str(d.people, 500), notes: str(d.notes, 20000),
      tasks: list((d.tasks || []).slice?.(0, 300), q => q && id(q.id) && str(q.t, 500) ? {id: q.id, t: str(q.t, 500)} : null), done, made: +d.made || 0, by: str(d.by, 128), upd,
      ...(c === 'room' ? {room: str(d.room, 80), org: str(d.org, 120), count: Math.max(0, Math.floor(+d.count || 0)), need: list(d.need, q => ['screen', 'sound', 'video', 'food', 'board'].includes(q) ? q : null), both: !!d.both} : {})};
  };
  const twin = p => p.startsWith('meetings/') ? 'private/' + p.slice(9) : p.startsWith('private/') ? 'meetings/' + p.slice(8) : '';

  const api = {
    notifications: () => !!call('notifications'), askNotifications: () => call('askNotifications'), appSettings: () => call('appSettings'),
    schedule: s => call('schedule', s), test: (a, b, c, d) => call('test', a, b, c, d), copy: s => call('copy', s),
    share: (n, b, title) => !!call('share', n, b, title), saveAs: (n, b) => !!call('saveAs', n, b),
    takeImport: () => N ? N.takeImport() : (L.next || (L.next = '')), takeOpen: () => N ? N.takeOpen() : '',
    prefs: () => S.prefs, setPrefs: p => keep({...S, prefs: p}), logo: () => S.logo, setLogo: x => { if (!keep({...S, logo: x})) return false; try { put('settings/main', {...(S.docs['settings/main'] || {owner: ''})}) } catch { return false } return true },
    loadSync: () => N ? N.loadSync() : ls.get('sync'), saveSync: s => N ? N.saveSync(s) : ls.set('sync', s), shareText: (s, title) => call('shareText', s, title), done: () => call('done'),
    /* used by the live connection */
    store: {docs: () => S.docs, clean, fire,
      change: (list, logo) => { const docs = {...S.docs}, del = {...S.del}; for (const [p, d] of list) if (d) { docs[p] = d; delete del[p] } else { delete docs[p]; delete del[p] } if (keep({...S, docs, del, ...(logo === undefined ? {} : {logo})})) { fire(); return true } return false },
      replace: docs => { if (keep({...S, docs, del: {}})) fire() },
      reload: () => { try { const x = JSON.parse(load() || 'null'); if (x && x.docs) S = {...S, ...x} } catch (e) { console.error(e) } fire() }},
    pack: secret => JSON.stringify({app: 'mawaeedi', v: 1, at: Date.now(),
      docs: Object.fromEntries(Object.entries(S.docs).filter(([p]) => secret || !p.startsWith('private/'))),
      del: Object.fromEntries(Object.entries(S.del).filter(([p]) => secret || !p.startsWith('private/')))}),
    /* what a file would change here: the newer version of each entry wins */
    compare: txt => {
      let f; try { f = JSON.parse(txt) } catch { return null }
      if (!f || f.app !== 'mawaeedi' || !f.docs || typeof f.docs !== 'object') return null;
      const set = [], del = [];
      for (const [p, raw] of Object.entries(f.docs).slice(0, 20000)) {
        const d = clean(p, raw), mine = S.docs[p], other = S.docs[twin(p)];
        if (!d) continue;
        if (p === 'settings/main') { if (d.owner && !mine?.owner) set.push([p, d]); continue }
        if (d.upd > Math.max(mine?.upd || 0, other?.upd || 0, S.del[p] || 0)) { set.push([p, d]); if (other) del.push([twin(p), d.upd]) }
      }
      for (const [p, t] of Object.entries(f.del || {})) if (S.docs[p] && +t > (S.docs[p].upd || 0) && !del.some(x => x[0] === p) && !set.some(x => x[0] === twin(p))) del.push([p, Math.min(+t, Date.now())]);
      return {set, del};
    },
    apply: m => {
      const docs = {...S.docs}, del = {...S.del};
      m.del.forEach(([p, t]) => { delete docs[p]; del[p] = t });
      m.set.forEach(([p, d]) => { docs[p] = d; delete del[p] });
      if (!keep({...S, docs, del})) return false;
      m.set.forEach(([p, d]) => api.onLocal?.(p, d.upd)); m.del.forEach(([p, t]) => api.onLocal?.(p, t));
      fire(); return true;
    }};
  window.Native = api; window.__test = L;
  const user = {id: async () => window.Live?.me().uid || null, can: async () => window.Live ? window.Live.canEdit() : true, profiles: async ids => Object.fromEntries(ids.map(i => [i, {name: window.Live?.nameOf(i) || ''}]))};
  window.claude = {use: async n => n === 'db' ? db : n === 'downloads' ? {} : n === 'user' ? user : null};
})();
