/*
 * Borç Defterim – veri şeması: kayıt doğrulayıcı ve sürüm göçleri.
 * Saf modül: DOM'a veya depolamaya dokunmaz; tarayıcıda window.BDSchema, Node'da require ile kullanılır.
 * Yükleme, içe aktarma ve geri yükleme aynı doğrulayıcıyı kullanır.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BDSchema = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const APP_ID = 'borc-defterim';
  const SCHEMA_VERSION = 3; // 1 = sürüm alanı olmayan eski veri (V8.5 ve öncesi), 3 = ekstre kayıtları + kartta yalnızca son 4 hane
  const COLLECTIONS = ['debts', 'cards', 'payments', 'subscriptions', 'expenses', 'snapshots', 'statements'];
  const STATEMENT_SOURCES = ['manual', 'csv', 'xlsx', 'pdf', 'ocr', 'paste'];

  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const clone = x => JSON.parse(JSON.stringify(x));
  const NUMERIC_TEXT = /^\s*-?\d+(\.\d+)?\s*$/;
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }

  // Alan kuralları. Her kural: (kayıt, alan, hatalar) – gerekirse sayı içeren metni sayıya çevirir.
  function num(rec, key, errors, { required = false, nullable = false, min = 0, integer = false, max = Infinity } = {}) {
    let v = rec[key];
    if (v === undefined || (nullable && (v === null || v === ''))) { if (required) errors.push(`${key} eksik`); else if (v === '') rec[key] = null; return; }
    if (typeof v === 'string' && NUMERIC_TEXT.test(v)) v = rec[key] = Number(v);
    if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${key} sonlu bir sayı olmalı`); return; }
    if (v < min) errors.push(`${key} ${min} veya daha büyük olmalı`);
    if (v > max) errors.push(`${key} en fazla ${max} olabilir`);
    if (integer && !Number.isInteger(v)) errors.push(`${key} tam sayı olmalı`);
  }
  function text(rec, key, errors, { required = false, nonEmpty = false } = {}) {
    const v = rec[key];
    if (v === undefined || v === null) { if (required) errors.push(`${key} eksik`); return; }
    if (typeof v !== 'string') { errors.push(`${key} metin olmalı`); return; }
    if (nonEmpty && !v.trim()) errors.push(`${key} boş olamaz`);
  }
  function date(rec, key, errors, { required = false } = {}) {
    const v = rec[key];
    if (v === undefined || v === null || v === '') { if (required) errors.push(`${key} eksik`); return; }
    if (!isDate(v)) errors.push(`${key} YYYY-AA-GG biçiminde geçerli bir tarih olmalı`);
  }
  function oneOf(rec, key, errors, values) {
    const v = rec[key];
    if (v !== undefined && v !== null && !values.includes(v)) errors.push(`${key} geçersiz: ${String(v).slice(0, 30)}`);
  }
  function id(rec, errors) {
    const v = rec.id;
    if (!((typeof v === 'string' && v.trim()) || (typeof v === 'number' && Number.isFinite(v)))) errors.push('id eksik veya geçersiz');
  }
  function bool(rec, key, errors) {
    const v = rec[key];
    if (v !== undefined && v !== null && typeof v !== 'boolean') errors.push(`${key} doğru/yanlış olmalı`);
  }

  function last4(rec, key, errors) {
    const v = rec[key];
    if (v === undefined || v === null || v === '') return;
    if (typeof v !== 'string' || !/^\d{4}$/.test(v)) errors.push(`${key} yalnızca kartın son 4 hanesi olmalı`);
  }
  // Kartın tam numarası saklanmaz: herhangi bir metinden yalnızca son 4 rakam.
  function toLast4(v) { const digits = String(v ?? '').replace(/\D/g, ''); return digits.length >= 4 ? digits.slice(-4) : ''; }

  const RULES = {
    debts(r, e) {
      id(r, e); text(r, 'name', e, { required: true, nonEmpty: true });
      num(r, 'amount', e, { required: true }); num(r, 'remaining', e, { nullable: true });
      num(r, 'monthly', e, { nullable: true }); num(r, 'day', e, { nullable: true, min: 1, max: 31, integer: true });
      num(r, 'installments', e, { nullable: true }); num(r, 'rate', e, { nullable: true });
      bool(r, 'recurring', e); date(r, 'dueDate', e); date(r, 'startDate', e);
      oneOf(r, 'status', e, ['active', 'paid']); text(r, 'category', e); text(r, 'note', e);
    },
    cards(r, e) {
      id(r, e); text(r, 'name', e, { required: true, nonEmpty: true });
      for (const k of ['amount', 'limit', 'availableLimit', 'minimum', 'rate', 'statementAmount']) num(r, k, e, { nullable: true });
      date(r, 'cutDate', e); date(r, 'dueDate', e); oneOf(r, 'status', e, ['active', 'paid']); last4(r, 'last4', e);
      if (r.cardNo !== undefined && r.cardNo !== null && r.cardNo !== '') e.push('cardNo saklanmaz; yalnızca last4 kullanılır');
    },
    payments(r, e) {
      id(r, e); text(r, 'name', e, { required: true }); num(r, 'amount', e, { required: true });
      date(r, 'date', e, { required: true }); oneOf(r, 'type', e, ['debt', 'card']);
      if (r.dueMonth !== undefined && r.dueMonth !== null && !/^\d{4}-\d{2}$/.test(String(r.dueMonth))) e.push('dueMonth geçersiz');
      date(r, 'dueDate', e);
    },
    subscriptions(r, e) {
      id(r, e); text(r, 'name', e, { required: true, nonEmpty: true }); num(r, 'amount', e, { required: true });
      oneOf(r, 'frequency', e, ['monthly', 'quarterly', 'semiannual', 'annual']); date(r, 'nextDate', e);
      oneOf(r, 'status', e, ['active', 'paused', 'cancelled']);
    },
    expenses(r, e) {
      id(r, e); text(r, 'name', e, { required: true, nonEmpty: true }); num(r, 'amount', e, { required: true });
      date(r, 'date', e, { required: true }); text(r, 'category', e);
      bool(r, 'refund', e); text(r, 'statementId', e);
      if (r.installment !== undefined && r.installment !== null) {
        const t = r.installment;
        const okN = v => v === undefined || v === null || (Number.isInteger(v) && v >= 1 && v <= 99);
        const has = v => v !== undefined && v !== null;
        if (!isObj(t) || !okN(t.current) || !okN(t.total) || (!has(t.current) && !has(t.total)) || (has(t.current) && has(t.total) && t.total < t.current)) e.push('installment geçersiz (kaçıncı/toplam)');
      }
    },
    statements(r, e) {
      id(r, e); text(r, 'cardId', e); text(r, 'bank', e); last4(r, 'last4', e);
      date(r, 'cutDate', e); date(r, 'dueDate', e);
      num(r, 'total', e, { nullable: true }); num(r, 'minimum', e, { nullable: true });
      oneOf(r, 'source', e, STATEMENT_SOURCES); text(r, 'note', e);
    },
    snapshots(r, e) {
      if (!/^\d{4}-\d{2}$/.test(String(r.month || ''))) e.push('month geçersiz');
      num(r, 'total', e, { required: true });
    }
  };

  // Kayıt düzeyinde doğrulama. Geçersiz kayıtlar veriden çıkarılır ve gerekçesiyle döndürülür.
  function validateData(raw) {
    const src = isObj(raw) ? raw : {};
    const data = { ...src }, invalid = [];
    for (const c of COLLECTIONS) {
      const list = src[c];
      if (list === undefined || list === null) { data[c] = []; continue; }
      if (!Array.isArray(list)) { invalid.push({ collection: c, index: null, record: list, errors: ['koleksiyon bir liste değil'] }); data[c] = []; continue; }
      data[c] = [];
      list.forEach((item, index) => {
        if (!isObj(item)) { invalid.push({ collection: c, index, record: item, errors: ['kayıt bir nesne değil'] }); return; }
        const rec = { ...item }, errors = [];
        RULES[c](rec, errors);
        if (errors.length) invalid.push({ collection: c, index, record: item, errors }); else data[c].push(rec);
      });
    }
    if (src.settings !== undefined && !isObj(src.settings)) { invalid.push({ collection: 'settings', index: null, record: src.settings, errors: ['ayarlar bir nesne değil'] }); data.settings = {}; }
    return { data, invalid };
  }

  // ---- Sürüm göçleri: her fonksiyon N sürümündeki veriyi N+1'e taşır. Girdi değiştirilmez. ----
  const CATEGORY_RENAMES = { 'Yemek': 'Yeme-içme', 'Ev': 'Ev ve faturalar', 'Alışveriş': 'Online alışveriş', 'Kişisel': 'Kişisel bakım' };
  const MIGRATIONS = {
    // 1 -> 2: eski harcama kategorilerini yeni adlara taşı, bütçe limitlerini birleştir (aynı kategoride topla),
    // yanlışlıkla kapanmış olabilecek süresiz düzenli kayıtları yalnızca tespit et (değiştirmeden).
    1(d, report) {
      if (Array.isArray(d.expenses)) d.expenses.forEach(x => { if (isObj(x) && CATEGORY_RENAMES[x.category]) { x.category = CATEGORY_RENAMES[x.category]; report.renamedExpenses++; } });
      if (isObj(d.settings) && isObj(d.settings.expenseLimits)) {
        const limits = d.settings.expenseLimits;
        for (const [from, to] of Object.entries(CATEGORY_RENAMES)) {
          if (!Object.prototype.hasOwnProperty.call(limits, from)) continue;
          const a = Number(limits[from]), b = Number(limits[to]);
          const total = (Number.isFinite(a) ? a : 0) + (Number.isFinite(b) ? b : 0);
          limits[to] = Math.round(total * 100) / 100; delete limits[from];
          report.mergedLimits.push({ from, to, total: limits[to] });
        }
      }
      const payments = Array.isArray(d.payments) ? d.payments : [];
      const candidates = (Array.isArray(d.debts) ? d.debts : []).filter(x => isObj(x) && x.recurring === true && x.status === 'paid'
        && !(Number(x.installments) > 0) && Number(x.remaining ?? x.amount) <= 0
        && payments.some(p => isObj(p) && p.sourceId === x.id && (p.type || 'debt') === 'debt')).map(x => x.id);
      if (candidates.length) d.migrationReview = { ...(isObj(d.migrationReview) ? d.migrationReview : {}), reopenCandidates: candidates };
      report.reopenCandidates = candidates;
    },
    // 2 -> 3: kartın tam numarası yerine yalnızca son 4 hane (gizlilik); boş ekstre koleksiyonu.
    2(d, report) {
      if (Array.isArray(d.cards)) d.cards.forEach(c => {
        if (!isObj(c) || !Object.prototype.hasOwnProperty.call(c, 'cardNo')) return;
        const l4 = toLast4(c.cardNo); delete c.cardNo;
        if (l4) { if (!c.last4) c.last4 = l4; report.maskedCardNumbers++; }
      });
      if (!Array.isArray(d.statements)) d.statements = [];
    }
  };

  function schemaVersionOf(raw) { return isObj(raw) && Number.isInteger(raw.schemaVersion) && raw.schemaVersion > 0 ? raw.schemaVersion : 1; }

  function migrate(raw) {
    const from = schemaVersionOf(raw);
    if (from > SCHEMA_VERSION) throw new Error('Bu veri uygulamanın daha yeni bir sürümüne ait; önce uygulamayı güncelle.');
    const data = isObj(raw) ? clone(raw) : {};
    const report = { renamedExpenses: 0, mergedLimits: [], reopenCandidates: [], maskedCardNumbers: 0 };
    for (let v = from; v < SCHEMA_VERSION; v++) MIGRATIONS[v](data, report);
    data.schemaVersion = SCHEMA_VERSION; data.app = APP_ID;
    return { data, from, to: SCHEMA_VERSION, report };
  }

  // Yedek dosyası bu uygulamaya ait mi? (Boş nesne veya başka uygulamanın dosyası verinin üzerine yazmamalı.)
  function looksLikeBackup(raw) {
    if (!isObj(raw)) return false;
    if (raw.app !== undefined) return raw.app === APP_ID;
    return COLLECTIONS.some(c => Array.isArray(raw[c]));
  }

  return { APP_ID, SCHEMA_VERSION, COLLECTIONS, STATEMENT_SOURCES, toLast4, CATEGORY_RENAMES, validateData, migrate, schemaVersionOf, looksLikeBackup, isDate };
});
