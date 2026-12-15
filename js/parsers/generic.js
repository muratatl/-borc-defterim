/*
 * Borç Defterim – genel (bankadan bağımsız) ekstre ayrıştırıcı ve güven göstergesi.
 * Banka tanınmazsa veya banka modülü başarısız olursa kullanılır: tarih + açıklama + tutar içeren satırları sezgisel okur.
 * Saf modül: ağ, DOM, depolama veya konsol kullanmaz. Tarayıcıda BDParse'e eklenir, Node'da require ile kullanılır.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common.js'));
  else Object.assign(root.BDParse, factory(root.BDParse));
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const { roundKurus, parseDate, matchDateAt, parseAmount, parseInstallment, classify, extractHeader } = P;

  // Özet satırları işlem değildir; devreden bakiye ayrıca not edilir.
  // (Eşleştirme P.fold ile ASCII küçük harfe katlanmış metinde yapılır.)
  const SUMMARY_RE = /^(?:onceki\s*donem(?:\s*borcu)?|devreden\s*(?:bakiye|borc)|onceki\s*bakiye|onceki\s*hesap|toplam\b(?!\s*(?:donem\s*)?faiz)|ara\s*toplam|donem\s*borcu|ekstre\s*borcu|asgari|son\s*odeme|hesap\s*kesim)/;
  const PREVIOUS_RE = /^(?:onceki\s*donem(?:\s*borcu)?|devreden\s*(?:bakiye|borc)|onceki\s*bakiye|onceki\s*hesap)/;
  const SUMMARY = { test: s => SUMMARY_RE.test(P.fold(s)) }, PREVIOUS = { test: s => PREVIOUS_RE.test(P.fold(s)) };
  const PREVIOUS_LABEL = /(?:[ÖO]nceki\s*(?:D[öo]nem|Hesap)\s*(?:Hesap\s*[ÖO]zeti\s*|Ekstre\s*)?(?:Borcu|Bakiyesi|Bakiyeniz)|Devreden\s*(?:Bakiye|Bor[çc]))\s*[:：]?\s*/i;
  // Tutar belirteci: ondalıklı (1.234,56 / 1234,56 / 1,234.56), isteğe bağlı işaret, para birimi ve sonda +/-.
  const AMOUNT_RE = /(?:^|\s)(\(?[-+−]?\s*(?:₺\s*)?(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})\)?(?:\s*(?:TL|TRY|₺))?(?:\s*[-+](?=\s|$)|\([-+]\))?)(?=\s|$)/g;
  const OCR_AMOUNT_RE = /(?:^|\s)([-+]?\s*(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,3})?|\d+[.,]\d{2,}|\d{4,})(?:\s*\+)?(?:\s*TL)?)(?=\s|$)/g;

  // OCR, ondalık ayırıcıyı kaçırabilir: "24590" -> 245,90 (eski Ekstre Laboratuvarı davranışı korunur).
  function ocrAmount(raw) {
    const t = String(raw).trim(), credit = /^[-]|[+]\s*(?:TL)?$/.test(t);
    const s = t.replace(/[^0-9,.]/g, '');
    if (!s) return null;
    let v;
    const tail = s.match(/[.,](\d+)$/);
    if (tail && tail[1].length > 2) v = Number(s.replace(/[^0-9]/g, '')) / 100;
    else if (/[.,]/.test(s)) { const p = parseAmount(s); v = p ? p.value : NaN; }
    else if (/^\d{4,}$/.test(s)) v = Number(s) / 100;
    else v = Number(s);
    v = roundKurus(v);
    return Number.isFinite(v) && v > 0 ? { value: v, sign: credit ? 'credit' : 'debit' } : null;
  }


  // Tablo başlığından tutar sütununun yeri: "TUTAR … KALAN/TAKSİT/PUAN" ise işlem tutarı satırdaki İLK tutardır,
  // "KALAN … BONUS … İŞLEM TUTARI" ise SON tutardır. Başlık yoksa son tutar (eski davranış).
  function amountColumnOrder(lines) {
    for (const l of lines) {
      const f = P.fold(l);
      if (!/tutar/.test(f) || !/kalan|taksit|puan|bonus/.test(f) || /\d[.,]\d{2}/.test(f)) continue;
      const tutar = f.search(/(?<!kalan\s)tutar/), other = f.search(/kalan|taksit|puan|bonus/);
      return tutar >= 0 && tutar < other ? 'first' : 'last';
    }
    return 'last';
  }
  // "394.04394.04x8" gibi yapışık tutarları ayırır (yalnızca iki ondalıklı tutarın hemen ardından yine tutar geliyorsa).
  // Rakam dizisi tek başına geçerli bir tutarsa ya da tamamı geçerli tutarlara bölünemiyorsa (ör. tarih) dokunulmaz.
  const ONE_AMOUNT = /^(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,3}(?:,\d{3})*\.\d{2}|\d+[.,]\d{2}|\d{1,3}(?:[.,]\d{3})+|\d+)$/;
  const AMOUNT_PREFIXES = [/^\d{1,3}(?:,\d{3})*\.\d{2}/, /^\d{1,3}(?:\.\d{3})*,\d{2}/, /^\d+[.,]\d{2}/];
  // Dizinin tamamını geçerli tutarlara bölen ilk yolu bulur (uzun önekler önce; "8,283.658,283.65" -> 8,283.65 + 8,283.65).
  function decompose(rest) {
    if (!rest) return [];
    const cands = [...new Set(AMOUNT_PREFIXES.map(re => (rest.match(re) || [''])[0]).filter(Boolean))].sort((x, y) => y.length - x.length);
    for (const c of cands) { const tail = decompose(rest.slice(c.length)); if (tail) return [c, ...tail]; }
    return null;
  }
  function splitGlued(s) {
    return s.replace(/\d[\d.,]*\d/g, run => {
      if (ONE_AMOUNT.test(run)) return run;
      const parts = decompose(run);
      return parts && parts.length > 1 ? parts.join(' ') : run;
    });
  }
  // Açıklama içindeki asıl işlem tutarı "(1.120,05 TL)" tutar sayılmaz (satır sonundaki parantezli alacak tutarına dokunulmaz).
  const maskParenAmounts = s => s.replace(/\(\s*[\d.,]+\s*(?:TL|TRY)\s*\)(?=\s*\S)/gi, m => ' '.repeat(m.length));
  // Puan bölümleri (ParaPuan/Worldpuan/Bonus işlemleri) para hareketi değildir.
  const POINTS_START = /^(?:para\s*puan|world\s*puan|maxi\s*puan|bonus|chip-?para|puan)\b.*(?:islem|detay)/;
  const POINTS_END = /^(?:genel\s*toplam|asil\s*kart|ek\s*kart|hesap\s*ozet)/;
  // Tarihten hemen sonra gelen yyyymmdd (valör) tarihi: "20261118Ornek" -> "Ornek".
  function stripCompactDate(rest) {
    const m = rest.match(/^(\d{4})(\d{2})(\d{2})(?!\d)\s*/);
    return m && P.parseDate(`${m[1]}-${m[2]}-${m[3]}`) ? rest.slice(m[0].length) : rest;
  }

  function makeRow(date, description, amount, raw, installment) {
    const desc = String(description).replace(/\s+/g, ' ').trim();
    return { date, description: desc, amount: amount.value, sign: amount.sign, kind: classify(desc, amount.sign), installment: installment || parseInstallment(desc), raw: String(raw) };
  }

  // Metin satırlarından okuma (PDF metin katmanı, OCR çıktısı, yapıştırılmış metin).
  function parseLines(lines, opts = {}) {
    const header = opts.header || extractHeader(lines.join('\n'));
    const refDate = header.cutDate || opts.refDate || '';
    const order = amountColumnOrder(lines);
    const debitColumnFirst = /Bor[çc]\s*Tutar[ıi]/i.test(opts.fullText || '') && !/[İI]şlem\s*Tutar[ıi]/i.test(opts.fullText || '');
    const rows = [], unparsed = [];
    let previousBalance = null, pending = null;
    const flushPending = () => { if (pending) { unparsed.push(pending.raw); pending = null; } };
    const tryAmount = (rest) => {
      const re = opts.ocr ? OCR_AMOUNT_RE : AMOUNT_RE;
      const ms = [...maskParenAmounts(rest).matchAll(re)].map(m => ({ text: m[1], index: m.index + m[0].indexOf(m[1]) }));
      if (!ms.length) return null;
      let chosen = order === 'first' ? ms[0] : ms[ms.length - 1];
      if (debitColumnFirst) {
        const inst = rest.match(/\b\d{1,2}\s*[/.-]\s*\d{1,2}\s*\.?\s*taksit\b|\b\d{1,2}\s*\.\s*tk\b/i);
        if (inst) chosen = ms.find(m => m.index >= inst.index + inst[0].length) || chosen;
      }
      const amount = opts.ocr ? ocrAmount(chosen.text) : parseAmount(chosen.text);
      return amount ? { amount, description: rest.slice(0, chosen.index).trim() } : null;
    };
    let inPoints = false;
    for (const original of lines) {
      let line = splitGlued(String(original ?? '').replace(/\s+/g, ' ').trim());
      if (!line) continue;
      const folded = P.fold(line);
      if (inPoints) { if (POINTS_END.test(folded)) inPoints = false; else continue; }
      if (POINTS_START.test(folded) && !matchDateAt(line, { refDate })) { flushPending(); inPoints = true; continue; }
      // OCR: tarihten önce 1–3 karakterlik gürültü ("ba 20/10/2026 …").
      if (opts.ocr && !matchDateAt(line, { refDate })) { const g = line.match(/^[^\d\s]{1,3}\s+(?=\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/); if (g) line = line.slice(g[0].length); }
      const d = matchDateAt(line, { refDate });
      if (!d) {
        // Önceki tarihli satırın tutarı bir alt satırdaysa birleştir (çok satırlı açıklama).
        if (pending) {
          const a = tryAmount(line);
          if (a) { rows.push(makeRow(pending.date, pending.desc + ' ' + a.description, a.amount, pending.raw + '\n' + line)); pending = null; continue; }
          if (/^[A-Za-zÇĞİÖŞÜçğıöşü][^\d]{0,59}$/.test(line) && !/sayfa|page|toplam/i.test(line)) { pending.desc += ' ' + line; pending.raw += '\n' + line; continue; }
          flushPending();
        }
        continue;
      }
      flushPending();
      let rest = line.slice(d.length).trim();
      const second = matchDateAt(rest, { refDate }); // işlem + valör tarihi
      if (second && second.iso) rest = rest.slice(second.length).trim();
      rest = stripCompactDate(rest);
      // Düz yazı içindeki tarih ("23/11/2026 tarihinde … düşülecektir"): işlem değildir.
      if (/^[a-zçğıöşü]/.test(rest) && !tryAmount(rest)) continue;
      if (SUMMARY.test(rest)) {
        if (PREVIOUS.test(rest)) { const a = tryAmount(rest); if (a) previousBalance = a.amount.sign === 'credit' ? -a.amount.value : a.amount.value; }
        continue;
      }
      // Geçersiz tarih: yalnızca sayılardan oluşan özet satırı ("0.00 2,797.79 …") işlem değildir.
      if (!d.iso) { if (/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(line.replace(/\b(?:TL|TRY)\b/g, ''))) unparsed.push(line); continue; }
      const a = tryAmount(rest);
      if (!a || !a.description) { if (rest && !a) pending = { date: d.iso, desc: rest, raw: line }; else unparsed.push(line); continue; }
      rows.push(makeRow(d.iso, a.description, a.amount, line));
    }
    flushPending();
    if (previousBalance === null && opts.fullText) {
      const ft = opts.fullText.replace(/İ/g, 'I').replace(/ı/g, 'i'); // aynı uzunluk: büyük harfli "ÖNCEKİ" de eşleşsin
      const m = ft.match(PREVIOUS_LABEL);
      if (m) { const a = parseAmount((opts.fullText.slice(m.index + m[0].length).match(P.AMOUNT_TOKEN) || [''])[0]); if (a) previousBalance = a.sign === 'credit' ? -a.value : a.value; }
    }
    return { header: { ...header, previousBalance }, rows, unparsed };
  }

  function parseText(text, opts = {}) {
    const t = String(text ?? '');
    const r = parseLines(t.split(/\r?\n/), { ...opts, fullText: t });
    return { ...r, confidence: confidence(r) };
  }

  // Tablo (CSV/Excel) okuma: başlık satırını ilk 10 satırda arar.
  function guessColumns(cells) {
    const h = cells.map(x => P.lowerTR(x).trim());
    const find = (re, skip = []) => h.findIndex((x, i) => x && re.test(x) && !skip.includes(i));
    const date = find(/tarih|date/);
    const debit = find(/^(?:borç|borc|debit|harcama)(?:\s*tutar[ıi])?$|borç tutar|borc tutar/);
    const credit = find(/alacak|credit|iade|refund/);
    const amount = find(/tutar|amount|miktar/, [debit, credit]);
    const installment = find(/taksit/, [date, debit, credit, amount]);
    const desc = find(/açıklama|aciklama|işlem|islem|merchant|description|detay|üye işyeri|uye isyeri|işyeri|isyeri/, [date, debit, credit, amount, installment]);
    return { date, desc, amount, debit, credit, installment, score: [date, desc, amount, debit, credit].filter(n => n >= 0).length };
  }
  function parseMatrix(matrix, opts = {}) {
    const m = (Array.isArray(matrix) ? matrix : []).map(r => (Array.isArray(r) ? r : []).map(c => c == null ? '' : c));
    const flat = m.map(r => r.join(' ')).join('\n');
    const header = opts.header || extractHeader(flat);
    const refDate = header.cutDate || opts.refDate || '';
    let hi = -1, idx = { score: 0 };
    for (let i = 0; i < Math.min(10, m.length); i++) { const g = guessColumns(m[i].map(String)); if (g.date >= 0 && g.score >= 2 && g.score > idx.score) { hi = i; idx = g; } }
    if (hi < 0) idx = { date: 0, desc: 1, amount: 2, debit: -1, credit: -1, installment: -1 };
    const rows = [], unparsed = [];
    for (const row of m.slice(hi + 1)) {
      const raw = row.map(String).join(' | ');
      if (row.every(c => String(c).trim() === '')) continue;
      const desc = String(row[idx.desc] ?? '').replace(/\s+/g, ' ').trim();
      if (SUMMARY.test(desc) || (!String(row[idx.date] ?? '').trim() && /toplam|bakiye/i.test(raw))) continue;
      const date = parseDate(row[idx.date], { refDate });
      let amount = null;
      if (idx.debit >= 0 || idx.credit >= 0) {
        const dv = idx.debit >= 0 ? parseAmount(row[idx.debit]) : null, cv = idx.credit >= 0 ? parseAmount(row[idx.credit]) : null;
        if (dv) amount = dv.sign === 'credit' ? { value: dv.value, sign: 'credit' } : dv;
        else if (cv) amount = { value: cv.value, sign: 'credit' };
      }
      if (!amount && idx.amount >= 0) amount = parseAmount(row[idx.amount]);
      if (!date || !desc || !amount) { unparsed.push(raw); continue; }
      const inst = idx.installment >= 0 && String(row[idx.installment]).trim() ? parseInstallment('taksit ' + String(row[idx.installment]).trim()) : null;
      rows.push(makeRow(date, desc, amount, raw, inst));
    }
    const r = { header: { ...header, previousBalance: null }, rows, unparsed };
    return { ...r, confidence: confidence(r) };
  }

  // Güven göstergesi: toplam eşleşmesi, tanınmayan satır sayısı, tarih tutarlılığı.
  function confidence({ header = {}, rows = [], unparsed = [] }) {
    const sum = k => roundKurus(rows.filter(r => r.kind === k).reduce((a, r) => a + r.amount, 0));
    const expenses = sum('expense'), refunds = sum('refund'), payments = sum('payment');
    const net = roundKurus(expenses - refunds);
    const reasons = [];
    let totalMatch = null, difference = null;
    if (header.total !== null && header.total !== undefined && rows.length) {
      const pb = Number(header.previousBalance) || 0;
      const candidates = [net, roundKurus(net - payments + pb), roundKurus(net + pb), roundKurus(net - payments)];
      totalMatch = candidates.some(c => Math.abs(c - header.total) <= 0.01);
      const best = header.previousBalance !== null && header.previousBalance !== undefined ? candidates[1] : net;
      difference = totalMatch ? 0 : roundKurus(Math.abs(header.total - best));
      if (!totalMatch) reasons.push('Satırların toplamı ekstre toplamıyla eşleşmiyor');
    }
    let outOfPeriod = 0;
    if (header.cutDate) {
      const cut = Date.parse(header.cutDate + 'T00:00:00Z');
      // Taksit satırları ilk alışveriş tarihini taşır; eski tarih normaldir.
      outOfPeriod = rows.filter(r => !r.installment).filter(r => { const t = Date.parse(r.date + 'T00:00:00Z'); return t > cut + 3 * 864e5 || t < cut - 75 * 864e5; }).length;
      if (outOfPeriod) reasons.push(`${outOfPeriod} satırın tarihi ekstre dönemi dışında`);
    }
    const seen = rows.length + unparsed.length;
    if (unparsed.length) reasons.push(`${unparsed.length} satır tanınamadı`);
    if (!rows.length) reasons.push('Hiç işlem satırı bulunamadı');
    let level;
    if (!rows.length || (seen && unparsed.length / seen >= 0.3)) level = 'low';
    else if (totalMatch === true && !unparsed.length && !outOfPeriod) level = 'high';
    else level = 'medium';
    return { level, totalMatch, difference, expenses, refunds, payments, net, unparsed: unparsed.length, outOfPeriod, reasons };
  }

  // Giriş noktası: önce metinden tanınan banka modülü, başarısızsa genel okuma.
  function parseStatement(input = {}, opts = {}) {
    opts = { ocr: input.ocr === true, ...opts }; // OCR çıktısı gürültülüdür: OCR kuralları girdiye göre açılır
    const text = input.text != null ? String(input.text) : (input.matrix || []).map(r => (r || []).join(' ')).join('\n');
    for (const mod of P.banks) {
      let ok = false;
      try { ok = !!mod.detect(text); } catch (e) { ok = false; }
      if (!ok) continue;
      try {
        const r = mod.parse(input, opts);
        if (r && Array.isArray(r.rows) && r.rows.length) {
          const header = { ...extractHeader(text), previousBalance: null, ...(r.header || {}) };
          const out = { header, rows: r.rows, unparsed: r.unparsed || [] };
          return { ...out, confidence: confidence(out), parser: mod.id, bankName: mod.name, bankSupported: mod.verified === true };
        }
      } catch (e) { /* modül başarısız: genel okumaya düş (içerik loglanmaz) */ }
    }
    const r = input.matrix ? parseMatrix(input.matrix, opts) : parseText(text, opts);
    return { ...r, parser: 'generic', bankName: r.header.bank || '', bankSupported: false };
  }

  return { parseLines, parseText, parseMatrix, confidence, parseStatement, ocrAmount };
});
