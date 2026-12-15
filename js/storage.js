/*
 * Borç Defterim – depolama modülü. Uygulama verisine yapılan TÜM okuma/yazma buradan geçer.
 *
 * Katmanlar:
 *  - Adaptör (düşük seviye, değiştirilebilir): anahtar -> JSON metni saklar.
 *      get(key) -> Promise<string|undefined>
 *      put(entries, {expectRev}) -> Promise<number>   // tek işlemde (atomik) yazar, 'rev' sayacını 1 artırır;
 *                                                       // expectRev verilmiş ve depodaki rev farklıysa ConflictError
 *                                                       // keepRev:true -> yan kayıt (kopya, karantina): rev'e dokunmaz, kontrol etmez
 *      del(keys) -> Promise<void>
 *      list(prefix) -> Promise<string[]>
 *    Şimdilik IndexedDB (web). IndexedDB açılamazsa localStorage adaptörüne düşülür.
 *    İleride Capacitor'da aynı arayüzle bir SQLite adaptörü takılabilir.
 *  - Store (window.BDStore): open/load, save, snapshot, listSnapshots, restore, karantina, kurtarma, prefs.
 *    Veriyi açarken BDSchema ile göç (migrate) ve kayıt doğrulaması (validateData) uygular.
 */
(function (root) {
  'use strict';
  const S = root.BDSchema;
  const DB_NAME = 'borc-defterim', DB_VERSION = 1, OS = 'kv';
  const LEGACY_KEY = 'borcDefterim_v3';          // V8.5 ve öncesinin localStorage anahtarı (silinmez)
  const KEYS = { data: 'data', rev: 'rev', quarantine: 'quarantine', legacy: 'legacy-localStorage' };
  const SNAP_PREFIX = 'snap:', PREMIG_PREFIX = 'snap-premigration:', RECOVERY_PREFIX = 'recovery:';
  const MAX_SNAPSHOTS = 5;
  const CHANNEL = 'borc-defterim-data';

  function conflictError() { const e = new Error('Veriler başka bir sekmede değişti.'); e.name = 'ConflictError'; return e; }

  // ---------- IndexedDB adaptörü ----------
  function idbAdapter() {
    let dbp = null;
    function db() {
      if (!dbp) dbp = new Promise((resolve, reject) => {
        let req;
        try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(OS)) req.result.createObjectStore(OS); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB açılamadı'));
        req.onblocked = () => reject(new Error('IndexedDB başka bir sekme tarafından engellendi'));
      });
      return dbp;
    }
    function tx(mode, fn) {
      return db().then(d => new Promise((resolve, reject) => {
        const t = d.transaction(OS, mode), store = t.objectStore(OS);
        let result, failed = null;
        try { result = fn(store, t, e => { failed = e; t.abort(); }); } catch (e) { failed = e; try { t.abort(); } catch (_) {} }
        t.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
        t.onabort = () => reject(failed || t.error || new Error('IndexedDB işlemi iptal edildi'));
        t.onerror = ev => { ev.preventDefault(); };
      }));
    }
    return {
      name: 'indexeddb',
      ready: () => db().then(() => true),
      get: key => tx('readonly', store => { const r = store.get(key); return () => r.result; }),
      put: (entries, { expectRev, keepRev = false } = {}) => tx('readwrite', (store, t, fail) => {
        let next;
        const r = store.get(KEYS.rev);
        r.onsuccess = () => {
          const cur = Number(r.result) || 0;
          if (keepRev) { next = cur; for (const [k, v] of Object.entries(entries)) store.put(v, k); return; }
          if (expectRev !== undefined && cur !== expectRev) { fail(conflictError()); return; }
          next = cur + 1;
          for (const [k, v] of Object.entries(entries)) store.put(v, k);
          store.put(next, KEYS.rev);
        };
        return () => next;
      }),
      del: keys => tx('readwrite', store => { keys.forEach(k => store.delete(k)); }),
      list: prefix => tx('readonly', store => { const r = store.getAllKeys(); return () => r.result.map(String).filter(k => k.startsWith(prefix)); })
    };
  }

  // ---------- localStorage adaptörü (IndexedDB kullanılamazsa) ----------
  function localStorageAdapter() {
    const P = 'bd_store:';
    return {
      name: 'localstorage',
      ready: () => Promise.resolve(true),
      get: key => Promise.resolve(localStorage.getItem(P + key) ?? undefined),
      put: (entries, { expectRev, keepRev = false } = {}) => new Promise((resolve, reject) => {
        const cur = Number(localStorage.getItem(P + KEYS.rev)) || 0;
        if (!keepRev && expectRev !== undefined && cur !== expectRev) return reject(conflictError());
        const old = {};
        try {
          for (const [k, v] of Object.entries(entries)) { old[k] = localStorage.getItem(P + k); localStorage.setItem(P + k, v); }
          if (keepRev) { resolve(cur); return; }
          localStorage.setItem(P + KEYS.rev, String(cur + 1));
          resolve(cur + 1);
        } catch (e) {
          for (const [k, v] of Object.entries(old)) { try { v === null ? localStorage.removeItem(P + k) : localStorage.setItem(P + k, v); } catch (_) {} }
          reject(e);
        }
      }),
      del: keys => { keys.forEach(k => localStorage.removeItem(P + k)); return Promise.resolve(); },
      list: prefix => Promise.resolve(Object.keys(localStorage).filter(k => k.startsWith(P + prefix)).map(k => k.slice(P.length)))
    };
  }

  // ---------- Kullanıcı arayüzü tercihleri (tema vb.; finansal veri değil, eşzamanlı okunur) ----------
  const prefs = {
    get(k, fallback = '') { try { const v = localStorage.getItem(k); return v === null ? fallback : v; } catch (_) { return fallback; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); return true; } catch (_) { return false; } },
    remove(k) { try { localStorage.removeItem(k); } catch (_) {} },
    keys() { try { return Object.keys(localStorage); } catch (_) { return []; } }
  };

  const nowIso = () => new Date().toISOString();
  const emptyData = () => ({ schemaVersion: S.SCHEMA_VERSION, app: S.APP_ID, debts: [], cards: [], payments: [], subscriptions: [], snapshots: [], expenses: [], statements: [], settings: {} });

  // Ham nesneyi göç + doğrulamadan geçirir (yükleme, içe aktarma ve geri yükleme ortak yolu). Hata atabilir (daha yeni sürüm).
  function processRaw(raw) {
    const m = S.migrate(raw);
    const v = S.validateData(m.data);
    v.data.schemaVersion = S.SCHEMA_VERSION; v.data.app = S.APP_ID;
    return { data: v.data, invalid: v.invalid, migration: { from: m.from, to: m.to, report: m.report } };
  }

  let snapSeq = 0, adapter = null, knownRev = 0, queue = Promise.resolve(), readOnly = false, channel = null;
  const tabId = Math.random().toString(36).slice(2);
  const listeners = [];

  async function pickAdapter() {
    if (root.BD_STORAGE_ADAPTER) return root.BD_STORAGE_ADAPTER; // ileride Capacitor SQLite adaptörü buradan takılır
    if (typeof indexedDB !== 'undefined') {
      const a = idbAdapter();
      try { await a.ready(); return a; } catch (e) { console.warn('IndexedDB kullanılamıyor; localStorage kullanılacak', e); }
    }
    return localStorageAdapter();
  }

  async function appendQuarantine(invalid, source) {
    if (!invalid.length) return 0;
    let list = [];
    try { list = JSON.parse((await adapter.get(KEYS.quarantine)) || '[]'); if (!Array.isArray(list)) list = []; } catch (_) { list = []; }
    const seen = new Set(list.map(x => JSON.stringify([x.collection, x.record])));
    for (const x of invalid) {
      const sig = JSON.stringify([x.collection, x.record]);
      if (seen.has(sig)) continue;
      seen.add(sig); list.push({ at: nowIso(), source, collection: x.collection, errors: x.errors, record: x.record });
    }
    await adapter.put({ [KEYS.quarantine]: JSON.stringify(list) }, { keepRev: true }); // yan kayıt: veri sürümünü (rev) değiştirmez
    return list.length;
  }

  // Açılış: veriyi yükler, gerekirse localStorage'dan taşır, göç ve doğrulama uygular.
  async function open() {
    adapter = await pickAdapter();
    knownRev = Number(await adapter.get(KEYS.rev)) || 0;
    const report = { adapter: adapter.name, fromLegacy: false, legacyMigrated: false, corrupt: null, invalid: [], migration: null, tooNew: false };
    let text = await adapter.get(KEYS.data);
    if (text === undefined || text === null) {
      const legacy = prefs.get(LEGACY_KEY, null);
      if (legacy !== null) { text = legacy; report.fromLegacy = true; }
    }
    if (text === undefined || text === null) return { data: emptyData(), report };

    let parsed;
    try { parsed = JSON.parse(text); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Veri bir nesne değil'); }
    catch (e) {
      // Bozuk veri: orijinali kurtarma anahtarına kopyala, ana veriyi boş aç; orijinal hiçbir zaman ezilmez.
      const key = RECOVERY_PREFIX + nowIso();
      await adapter.put({ [key]: String(text) }, { keepRev: true });
      report.corrupt = { key, size: String(text).length, source: report.fromLegacy ? 'localStorage' : adapter.name, error: e.message };
      return { data: emptyData(), report };
    }

    let processed;
    try { processed = processRaw(parsed); }
    catch (e) { readOnly = true; report.tooNew = true; report.error = e.message; return { data: emptyData(), report }; }
    report.invalid = processed.invalid; report.migration = processed.migration;

    const writes = {};
    if (processed.migration.from < S.SCHEMA_VERSION) {
      const key = PREMIG_PREFIX + 'v' + processed.migration.from;
      if ((await adapter.get(key)) === undefined) writes[key] = JSON.stringify({ id: key, at: nowIso(), reason: `Sürüm ${processed.migration.from} → ${processed.migration.to} göçü öncesi`, data: String(text) });
    }
    if (report.fromLegacy) writes[KEYS.legacy] = String(text); // eski localStorage verisinin değiştirilmemiş kopyası
    if (processed.invalid.length) await appendQuarantine(processed.invalid, report.fromLegacy ? 'localStorage' : 'açılış');
    const changed = report.fromLegacy || processed.migration.from < S.SCHEMA_VERSION || processed.invalid.length > 0;
    if (changed) {
      const out = JSON.stringify(processed.data);
      writes[KEYS.data] = out;
      try {
        knownRev = await adapter.put(writes, { expectRev: knownRev });
        if (report.fromLegacy) {
          // Doğrula: geri okunan veri yazılanla aynı olmalı. localStorage'daki eski veri SİLİNMEZ.
          if ((await adapter.get(KEYS.data)) !== out) throw new Error('Taşınan veri doğrulanamadı');
          prefs.set('bd_migrated_to_idb', nowIso());
          report.legacyMigrated = true;
        }
      } catch (e) {
        console.error('Veri taşıma/göç yazılamadı; eski veri olduğu gibi korunuyor', e);
        report.writeError = e.message;
      }
    }
    if (!report.writeError) { try { report.maskedCopies = await maskStoredCardNumbers(); } catch (_) {} }
    return { data: processed.data, report };
  }

  // Tüm veriyi tek işlemde yazar. Başka sekme araya yazdıysa ConflictError ile reddeder (birbirini ezmez).
  function save(data) {
    const run = async () => {
      if (readOnly) return { ok: false, error: Object.assign(new Error('Veri salt okunur açıldı; kaydetme kapalı.'), { name: 'ReadOnlyError' }) };
      let text;
      try { text = JSON.stringify({ ...data, schemaVersion: S.SCHEMA_VERSION, app: S.APP_ID }); }
      catch (e) { return { ok: false, error: e }; }
      try {
        knownRev = await adapter.put({ [KEYS.data]: text }, { expectRev: knownRev });
        announce();
        return { ok: true, rev: knownRev, text };
      } catch (e) { return { ok: false, error: e }; }
    };
    const p = queue.then(run, run);
    queue = p.then(() => {}, () => {});
    return p;
  }

  // Anlık görüntü: verinin o anki kopyası. Son MAX_SNAPSHOTS tanesi dönüşümlü saklanır.
  async function snapshot(data, reason) {
    const at = nowIso(), id = SNAP_PREFIX + at + '-' + (++snapSeq).toString(36) + Math.random().toString(36).slice(2, 6); // saat sabit/aynı olsa da çakışmaz
    const body = JSON.stringify({ id, at, reason, schemaVersion: S.SCHEMA_VERSION, data: JSON.stringify(data) });
    await adapter.put({ [id]: body }, { keepRev: true }); // yan kayıt: diğer sekmelerde sahte çakışma yaratmaz
    const keys = (await adapter.list(SNAP_PREFIX)).sort();
    if (keys.length > MAX_SNAPSHOTS) await adapter.del(keys.slice(0, keys.length - MAX_SNAPSHOTS));
    return id;
  }
  async function listSnapshots() {
    const keys = [...(await adapter.list(SNAP_PREFIX)), ...(await adapter.list(PREMIG_PREFIX))];
    const out = [];
    for (const k of keys) { try { const s = JSON.parse(await adapter.get(k)); out.push({ id: s.id || k, at: s.at, reason: s.reason, size: String(s.data || '').length }); } catch (_) {} }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  // Anlık görüntüyü okur ve göç + doğrulamadan geçirir; veriyi değiştirmez (uygulama kaydeder).
  async function restore(id) {
    const body = await adapter.get(id);
    if (!body) throw new Error('Anlık görüntü bulunamadı');
    const s = JSON.parse(body);
    return processRaw(JSON.parse(s.data));
  }

  async function getQuarantine() { try { const l = JSON.parse((await adapter.get(KEYS.quarantine)) || '[]'); return Array.isArray(l) ? l : []; } catch (_) { return []; } }
  async function getRecovery() { const out = []; for (const k of (await adapter.list(RECOVERY_PREFIX)).sort().reverse()) out.push({ key: k, text: await adapter.get(k) }); return out; }

  // Çoklu sekme: başarılı yazmadan sonra diğer sekmelere haber ver.
  function announce() {
    const msg = { type: 'saved', rev: knownRev, tab: tabId };
    try { if (channel) channel.postMessage(msg); } catch (_) {}
    prefs.set('bd_store_signal', JSON.stringify({ ...msg, t: Date.now() }));
  }
  function onExternalChange(cb) {
    listeners.push(cb);
    if (listeners.length > 1) return;
    const fire = m => { if (m && m.type === 'saved' && m.tab !== tabId && m.rev !== knownRev) listeners.forEach(f => f(m)); };
    try { channel = new BroadcastChannel(CHANNEL); channel.onmessage = ev => fire(ev.data); } catch (_) { channel = null; }
    root.addEventListener('storage', ev => { if (ev.key === 'bd_store_signal' && ev.newValue) { try { fire(JSON.parse(ev.newValue)); } catch (_) {} } });
  }

  async function requestPersistence() {
    const st = root.navigator && root.navigator.storage;
    if (!st || typeof st.persist !== 'function') return 'unsupported';
    try { if (st.persisted && await st.persisted()) return 'granted'; return (await st.persist()) ? 'granted' : 'denied'; } catch (_) { return 'denied'; }
  }

  // "Tüm kayıtları sil": ana veri boş veriyle değiştirilir; güvenlik kopyaları, karantina, kurtarma kopyaları,
  // göç öncesi kopya ve eski localStorage kopyası dahil depodaki her şey silinir. Kullanıcının açık isteğiyle yapılır.
  function wipeAll(empty) {
    const run = async () => {
      let text;
      try {
        text = JSON.stringify({ ...empty, schemaVersion: S.SCHEMA_VERSION, app: S.APP_ID });
        knownRev = await adapter.put({ [KEYS.data]: text });
        const rest = (await adapter.list('')).filter(k => k !== KEYS.data && k !== KEYS.rev);
        if (rest.length) await adapter.del(rest);
        prefs.remove(LEGACY_KEY);
        announce();
        return { ok: true, rev: knownRev, text };
      } catch (e) { return { ok: false, error: e }; }
    };
    const p = queue.then(run, run);
    queue = p.then(() => {}, () => {});
    return p;
  }
  function clearLegacyCopy() { prefs.remove(LEGACY_KEY); return adapter.del([KEYS.legacy]); }

  // Tur 5: eski kopyalar (eski localStorage verisi, onun IndexedDB kopyası, göç öncesi yedekler) tam kart numarası içerebilir.
  // Yalnızca ana veri güncel şema sürümündeyse (göç yazıldı ve doğrulandı) listelenir; kullanıcı onaylarsa silinir.
  async function legacyCopies() {
    if (readOnly) return [];
    try { const cur = JSON.parse((await adapter.get(KEYS.data)) || 'null'); if (!cur || cur.schemaVersion !== S.SCHEMA_VERSION) return []; } catch (_) { return []; }
    const out = [];
    if (prefs.get(LEGACY_KEY, null) !== null) out.push({ kind: 'localStorage', key: LEGACY_KEY });
    if ((await adapter.get(KEYS.legacy)) !== undefined) out.push({ kind: 'idb-legacy', key: KEYS.legacy });
    for (const k of await adapter.list(PREMIG_PREFIX)) out.push({ kind: 'premigration', key: k });
    return out;
  }
  async function deleteLegacyCopies() {
    const list = await legacyCopies();
    prefs.remove(LEGACY_KEY);
    const keys = list.filter(x => x.kind !== 'localStorage').map(x => x.key);
    if (keys.length) await adapter.del(keys);
    return list.length;
  }
  // Otomatik güvenlik kopyaları ve karantina kayıtlarında kartın tam numarası yalnızca son 4 haneye indirilir (kopyalar geri yüklenebilir kalır).
  function maskCards(cards) {
    let n = 0;
    (Array.isArray(cards) ? cards : []).forEach(c => {
      if (!c || typeof c !== 'object' || !Object.prototype.hasOwnProperty.call(c, 'cardNo')) return;
      const l4 = S.toLast4(c.cardNo); delete c.cardNo; if (l4 && !c.last4) c.last4 = l4; n++;
    });
    return n;
  }
  async function maskStoredCardNumbers() {
    let changed = 0;
    for (const k of await adapter.list(SNAP_PREFIX)) {
      try {
        const body = JSON.parse(await adapter.get(k)), d = JSON.parse(body.data);
        if (maskCards(d && d.cards)) { body.data = JSON.stringify(d); await adapter.put({ [k]: JSON.stringify(body) }, { keepRev: true }); changed++; }
      } catch (_) { /* okunamayan kopya olduğu gibi kalır */ }
    }
    try {
      const q = JSON.parse((await adapter.get(KEYS.quarantine)) || '[]');
      if (Array.isArray(q) && maskCards(q.filter(x => x && x.collection === 'cards').map(x => x.record))) { await adapter.put({ [KEYS.quarantine]: JSON.stringify(q) }, { keepRev: true }); changed++; }
    } catch (_) {}
    return changed;
  }

  root.BDStore = {
    open, save, wipeAll, snapshot, listSnapshots, restore, processRaw, appendQuarantine: inv => appendQuarantine(inv, 'içe aktarma'),
    getQuarantine, getRecovery, onExternalChange, requestPersistence, clearLegacyCopy, legacyCopies, deleteLegacyCopies, prefs,
    idle: () => queue,
    get adapterName() { return adapter ? adapter.name : null; },
    get readOnly() { return readOnly; },
    // Testlerde yazma hatası benzetimi için adaptöre erişim.
    get _adapter() { return adapter; },
    KEYS, LEGACY_KEY
  };
})(typeof self !== 'undefined' ? self : this);
