/*
 * Borç Defterim – hatırlatma planlayıcı (saf modül).
 * Girdi: veri, hatırlatma ayarları, "şimdi" (an), pencere ve en çok adet. Çıktı: zamanı gelmiş bildirim listesi.
 * Ağ, DOM, depolama, konsol ve cihaz saat dilimi kullanılmaz: tüm tarih hesabı İstanbul (sabit UTC+3) takvim günleriyle,
 * UTC üzerinden yapılır. Aynı girdi her zaman aynı çıktıyı verir.
 * Tarayıcıda window.BDReminders, Node'da require ile kullanılır.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BDReminders = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const IST_OFFSET_MS = 3 * 3600 * 1000; // Türkiye 2016'dan beri yaz saati uygulamaz: sabit UTC+3.
  const pad = n => String(n).padStart(2, '0');
  const toISO = t => new Date(t).toISOString().slice(0, 10);
  const parts = iso => iso.split('-').map(Number);
  const utc = iso => { const [y, m, d] = parts(iso); return Date.UTC(y, m - 1, d); };
  const addDays = (iso, n) => toISO(utc(iso) + n * 864e5);
  const weekday = iso => new Date(utc(iso)).getUTCDay();
  const validISO = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(utc(s.slice(0, 10))) && toISO(utc(s.slice(0, 10))) === s.slice(0, 10);
  // Ayın belirli günü; ay kısaysa son gün (31 -> 28/29/30).
  function monthDay(year, month0, day) {
    const y = year + Math.floor(month0 / 12), m = ((month0 % 12) + 12) % 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return `${y}-${pad(m + 1)}-${pad(Math.min(Math.max(Number(day) || 1, 1), last))}`;
  }
  const addMonths = (iso, n) => { const [y, m, d] = parts(iso); return monthDay(y, m - 1 + n, d); };

  function istanbulDate(now) { return toISO(Number(now) + IST_OFFSET_MS); }

  // Tatil: { dates: ['YYYY-MM-DD'], years: [yıl], fixed: ['AA-GG'] }. Listesi olmayan yılda yalnızca sabit tatiller.
  function holidayInfo(h) {
    const dates = new Set((h && h.dates) || []), years = new Set(((h && h.years) || []).map(Number)), fixed = new Set((h && h.fixed) || []);
    return { missing: y => !years.has(Number(y)), isHoliday: iso => years.has(Number(iso.slice(0, 4))) ? dates.has(iso) : fixed.has(iso.slice(5)) };
  }
  function nextBusinessDay(iso, hol) {
    let x = iso;
    for (let i = 0; i < 15 && (weekday(x) === 0 || weekday(x) === 6 || hol.isHoliday(x)); i++) x = addDays(x, 1);
    return x;
  }

  const DEFAULT_KINDS = { debt: true, card: true, subscription: true, overdue: true };
  // Uygulama ayarlarından (data.settings) ya da hazır biçimden planlayıcı ayarı üretir.
  // Önceden süreler: mevcut r3/r1/r0 kutuları (varsayılan açık). Tutar varsayılan olarak GİZLİ.
  function normalizeSettings(s) {
    s = s && typeof s === 'object' ? s : {};
    const r = s.reminders && typeof s.reminders === 'object' ? s.reminders : s;
    const leads = Array.isArray(s.leads) ? s.leads : [[3, s.r3], [1, s.r1], [0, s.r0]].filter(([, on]) => on !== false).map(([n]) => n);
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time || '')) ? r.time : '09:00';
    const kinds = { ...DEFAULT_KINDS };
    if (r.kinds && typeof r.kinds === 'object') for (const k of Object.keys(DEFAULT_KINDS)) if (typeof r.kinds[k] === 'boolean') kinds[k] = r.kinds[k];
    return { leads: [...new Set(leads.map(Number).filter(n => [0, 1, 3].includes(n)))].sort((a, b) => b - a), time, kinds, hideAmount: r.hideAmount !== false };
  }

  const money = n => {
    const [i, f] = (Math.round(Math.abs(Number(n) || 0) * 100) / 100).toFixed(2).split('.');
    return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${f} TL`;
  };
  const fmt = iso => { const [y, m, d] = parts(iso); return `${pad(d)}.${pad(m)}.${y}`; };
  // Yerel bildirim kimliği: dizeden kararlı 31 bitlik pozitif tam sayı (FNV-1a).
  function nid(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return (h & 0x7fffffff) || 1;
  }
  const TITLES = { debt: 'Ödeme hatırlatması', card: 'Kart son ödeme', subscription: 'Abonelik yenileme', overdue: 'Gecikmiş ödeme' };

  function cardBalance(c) {
    const limit = Number(c.limit), avail = Number(c.availableLimit);
    if (Number.isFinite(limit) && limit > 0 && Number.isFinite(avail) && avail >= 0 && avail <= limit) return Math.round((limit - avail) * 100) / 100;
    return Math.max(0, Number(c.amount) || 0);
  }

  function plan({ data, settings, now, windowDays = 45, max = 60, holidays } = {}) {
    const d = data || {}, S = normalizeSettings(settings), hol = holidayInfo(holidays);
    const nowMs = Number(now), today = istanbulDate(nowMs), end = addDays(today, Math.max(0, Number(windowDays) || 0));
    const payments = Array.isArray(d.payments) ? d.payments : [];
    const out = [];
    const due = raw => nextBusinessDay(raw, hol);
    const push = (kind, ref, dueDate, offsetDays, tag, amount, bodyText) => {
      if (!S.kinds[kind]) return;
      const day = addDays(dueDate, offsetDays), fireAt = `${day}T${S.time}:00+03:00`;
      if (day > end || Date.parse(fireAt) <= nowMs) return; // pencere dışı veya geçmişte kalmış
      const id = `${kind}|${ref.id}|${dueDate}|${tag}`;
      const showAmount = !S.hideAmount && Number(amount) > 0;
      out.push({ id, nid: nid(id), fireAt, kind, refId: String(ref.id), dueDate, title: `${TITLES[kind]}: ${ref.name || ''}`.trim(), body: bodyText + (showAmount ? ` · ${money(amount)}` : ''), approx: hol.missing(dueDate.slice(0, 4)) });
    };
    const ahead = (kind, ref, dueDate, amount) => {
      if (dueDate < today) return;
      for (const lead of S.leads) push(kind, ref, dueDate, -lead, `L${lead}`, amount, lead === 0 ? `Bugün son gün (${fmt(dueDate)})` : lead === 1 ? `Yarın son gün (${fmt(dueDate)})` : `${lead} gün sonra son gün (${fmt(dueDate)})`);
    };
    // Gecikme: vadeden 1 ve 3 gün sonra birer kez.
    const late = (ref, dueDate, amount) => { for (const n of [1, 3]) push('overdue', ref, dueDate, n, `O${n}`, amount, `Vadesi geçti (${fmt(dueDate)}). Ödediysen uygulamada işaretle.`); };
    const [ty, tm] = parts(today);
    const monthsAhead = Math.ceil((Number(windowDays) || 0) / 28) + 2;

    for (const debt of Array.isArray(d.debts) ? d.debts : []) {
      if (!debt || debt.status === 'paid') continue;
      if (debt.recurring) {
        const amount = Math.max(0, Number(debt.monthly || debt.amount) || 0);
        const paidFor = key => payments.filter(p => p && p.sourceId === debt.id && (p.type || 'debt') === 'debt' && ((p.dueMonth) || String(p.date || '').slice(0, 7)) === key).reduce((a, p) => a + Math.max(0, Number(p.amount) || 0), 0);
        const unpaid = raw => !(amount > 0 && paidFor(raw.slice(0, 7)) >= amount - 0.01);
        const startKey = debt.startDate ? String(debt.startDate).slice(0, 7) : today.slice(0, 7);
        for (let i = -2; i <= 0; i++) { // gecikmiş vadeler (ilk taksit ayından ya da bu aydan itibaren)
          const raw = monthDay(ty, tm - 1 + i, debt.day), dd = due(raw);
          if (raw.slice(0, 7) >= startKey && dd < today && unpaid(raw)) late(debt, dd, amount);
        }
        const limit = Number(debt.installments) > 0 ? Number(debt.installments) : Infinity;
        let count = 0;
        for (let i = 0; i <= monthsAhead && count < limit; i++) {
          const raw = monthDay(ty, tm - 1 + i, debt.day), dd = due(raw);
          if (dd < today) continue;
          count++;
          if (unpaid(raw)) ahead('debt', debt, dd, amount);
        }
      } else if (validISO(debt.dueDate)) {
        const remaining = Number(debt.remaining ?? debt.amount);
        if (!(remaining > 0)) continue;
        const dd = due(debt.dueDate.slice(0, 10));
        if (dd < today) late(debt, dd, remaining); else ahead('debt', debt, dd, remaining);
      }
    }

    for (const card of Array.isArray(d.cards) ? d.cards : []) {
      if (!card || card.status === 'paid' || !validISO(card.dueDate)) continue;
      const stmt = Number(card.statementAmount) > 0 ? Number(card.statementAmount) : null;
      if (!(cardBalance(card) > 0) && !stmt) continue;
      const dueDay = parts(card.dueDate.slice(0, 10))[2];
      // Son kesimin ekstresi: kesimden sonraki ilk son ödeme günü. Kesimden sonra yapılan kart ödemeleri ekstre
      // tutarını karşılıyorsa (tutar bilinmiyorsa herhangi bir ödeme varsa) bu ekstre ödenmiş sayılır.
      let stmtRaw = null, stmtPaid = false;
      if (validISO(card.cutDate)) {
        const cut = card.cutDate.slice(0, 10), [cy, cm] = parts(cut);
        stmtRaw = monthDay(cy, cm - 1, dueDay);
        if (stmtRaw <= cut) stmtRaw = monthDay(cy, cm, dueDay);
        const paid = payments.filter(p => p && p.sourceId === card.id && p.type === 'card' && String(p.date || '') > cut).reduce((a, p) => a + Math.max(0, Number(p.amount) || 0), 0);
        stmtPaid = stmt ? paid >= stmt - 0.01 : paid > 0;
        const sd = due(stmtRaw);
        if (sd < today && !stmtPaid) late(card, sd, stmt);
      }
      for (let i = 0; i <= monthsAhead; i++) {
        const raw = monthDay(ty, tm - 1 + i, dueDay), dd = due(raw);
        if (dd < today || (raw === stmtRaw && stmtPaid)) continue;
        ahead('card', card, dd, raw === stmtRaw ? stmt : null);
      }
    }

    for (const sub of Array.isArray(d.subscriptions) ? d.subscriptions : []) {
      if (!sub || sub.status === 'paused' || sub.status === 'cancelled' || !validISO(sub.nextDate)) continue;
      const step = sub.frequency === 'quarterly' ? 3 : sub.frequency === 'semiannual' ? 6 : sub.frequency === 'annual' ? 12 : 1;
      const first = sub.nextDate.slice(0, 10);
      for (let k = 0; k < 400; k++) {
        const raw = addMonths(first, k * step);
        if (raw > addDays(end, 3)) break;
        const dd = due(raw);
        if (dd >= today) ahead('subscription', sub, dd, sub.amount);
      }
    }

    out.sort((a, b) => a.fireAt < b.fireAt ? -1 : a.fireAt > b.fireAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const seen = new Set();
    return out.filter(x => !seen.has(x.id) && seen.add(x.id)).slice(0, Math.max(0, Number(max) || 0));
  }

  return { plan, normalizeSettings, istanbulDate, nextBusinessDay: (iso, h) => nextBusinessDay(iso, holidayInfo(h)), DEFAULT_KINDS };
});
