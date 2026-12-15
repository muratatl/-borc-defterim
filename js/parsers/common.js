/*
 * Borç Defterim – ekstre ayrıştırma: ortak yardımcılar ve banka modülü kaydı.
 * Saf modül: ağ, DOM, depolama veya konsol kullanmaz (ekstre içeriği hiçbir yere yazılmaz).
 * Tarayıcıda window.BDParse, Node'da require ile kullanılır.
 *
 * Ortak ara temsil:
 *   başlık  { bank, last4, cutDate, dueDate, total, minimum }
 *   satır   { date, description, amount, sign: 'debit'|'credit', kind: 'expense'|'refund'|'payment', installment, raw }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BDParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  function validYMD(y, m, d) {
    if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  const iso = (y, m, d) => validYMD(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : '';

  function roundKurus(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return NaN;
    return Math.sign(v) * Math.round((Math.abs(v) + Number.EPSILON) * 100) / 100;
  }

  const lowerTR = s => String(s ?? '').toLocaleLowerCase('tr-TR');
  const upperTR = s => String(s ?? '').toLocaleUpperCase('tr-TR');
  // Anahtar kelime eşleştirmesi için Türkçe harfleri ASCII küçük harfe katlar ("İADE", "IADE", "iade" -> "iade").
  const FOLD = { 'ı': 'i', 'ğ': 'g', 'ü': 'u', 'ş': 's', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = s => lowerTR(s).replace(/i̇/g, 'i').replace(/[ığüşöçâîû]/g, c => FOLD[c]);
  // Ay adları: tam, kısaltma ve Türkçe karakter kaybolmuş varyantlar.
  const MONTHS = [
    ['ocak', 'oca'], ['şubat', 'şub', 'subat', 'sub'], ['mart', 'mar'], ['nisan', 'nis'], ['mayıs', 'may', 'mayis'], ['haziran', 'haz'],
    ['temmuz', 'tem'], ['ağustos', 'ağu', 'agustos', 'agu'], ['eylül', 'eyl', 'eylul'], ['ekim', 'eki'], ['kasım', 'kas', 'kasim'], ['aralık', 'ara', 'aralik']
  ];
  const MONTH_INDEX = new Map();
  MONTHS.forEach((names, i) => names.forEach(n => MONTH_INDEX.set(n, i + 1)));
  const MONTH_ALT = [...MONTH_INDEX.keys()].sort((a, b) => b.length - a.length).join('|');

  // Tarih kalıpları (satır başında veya tek başına). Yıl olmayan biçim yalnızca referans tarihle çözülür.
  const DATE_PATTERNS = [
    { re: /^(\d{4})-(\d{1,2})-(\d{1,2})(?![\d])/, f: m => iso(+m[1], +m[2], +m[3]) },
    { re: /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?![\d])/, f: m => iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]) },
    { re: new RegExp(`^(\\d{1,2})\\s*(?:[./-]\\s*)?(${MONTH_ALT})[a-zçğıöşü]*\\.?\\s*[./-]?\\s*(\\d{4})(?![\\d])`, 'i'), f: m => iso(+m[3], MONTH_INDEX.get(lowerTR(m[2])), +m[1]) },
    { re: /^(\d{1,2})[./](\d{1,2})(?![\d./-])/, yearless: true, f: (m, ref) => yearless(+m[1], +m[2], ref) }
  ];
  function yearless(d, m, ref) {
    const r = typeof ref === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ref) ? ref : '';
    if (!r) return '';
    const ry = +r.slice(0, 4), rm = +r.slice(5, 7);
    // Ekstre satırları kesim tarihinden önceki aylara aittir: referans aydan büyük ay önceki yıldır.
    return iso(m > rm ? ry - 1 : ry, m, d);
  }

  // Satır başındaki tarihi bulur: { iso, length } (bulunamazsa null). Geçersiz tarih (31.02) için iso ''.
  function matchDateAt(text, opts = {}) {
    const s = String(text ?? '');
    for (const p of DATE_PATTERNS) {
      const m = s.match(p.re);
      if (m) return { iso: p.f(m, opts.refDate), length: m[0].length, raw: m[0], yearless: !!p.yearless };
    }
    return null;
  }
  function parseDate(raw, opts = {}) {
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) return iso(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
    const s = String(raw ?? '').trim();
    const m = matchDateAt(s, opts);
    return m && m.length === s.length ? m.iso : (m && /^\s*$/.test(s.slice(m.length)) ? m.iso : '');
  }

  // Tutar: { value (pozitif, kuruşa yuvarlı), sign } veya null. Eksi (önde/sonda), parantez ve sondaki artı alacak (iade/ödeme) sayılır.
  function parseAmount(raw) {
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || roundKurus(raw) === 0) return null;
      return { value: roundKurus(Math.abs(raw)), sign: raw < 0 ? 'credit' : 'debit' };
    }
    let s = String(raw ?? '').replace(/[−‒–—]/g, '-').replace(/ /g, ' ').trim();
    if (!s) return null;
    let credit = false;
    s = s.replace(/(?:₺|\bTRY\b|\bTL\b)/gi, ' ').trim();
    // Sonda "(-)" alacak, "(+)" borç demektir (bazı bankalar işareti parantez içinde yazar).
    const suffix = s.match(/\(\s*([-+])\s*\)$/);
    if (suffix) { credit = suffix[1] === '-'; s = s.slice(0, suffix.index).trim(); }
    else if (/^\(.*\)$/.test(s)) { credit = true; s = s.slice(1, -1).trim(); }
    // Önde artı: Türk ekstrelerinde alacak (ödeme, iade, alacaklı devreden bakiye) anlamındadır.
    if (/^-/.test(s)) { credit = true; s = s.slice(1).trim(); }
    else if (/^\+/.test(s)) { credit = true; s = s.slice(1).trim(); }
    if (/-$/.test(s)) { credit = true; s = s.slice(0, -1).trim(); }
    else if (/\+$/.test(s)) { credit = true; s = s.slice(0, -1).trim(); }
    s = s.replace(/\s+/g, '');
    if (!/^\d[\d.,]*$/.test(s)) return null;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    let num;
    if (lc >= 0 && ld >= 0) num = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc >= 0) num = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
    else if (ld >= 0) num = (s.match(/\./g).length > 1 || /^\d{1,3}\.\d{3}$/.test(s)) ? s.replace(/\./g, '') : s;
    else num = s;
    const v = roundKurus(Number(num));
    if (!Number.isFinite(v) || v === 0) return null;
    return { value: v, sign: credit ? 'credit' : 'debit' };
  }

  // Taksit: { current, total } (bilinmeyen alan null) veya null. Yalnızca açık taksit ifadesi ya da açıklama sonundaki "x/y".
  function parseInstallment(text) {
    const s = String(text ?? '');
    const fix = (a, b) => {
      let current = a == null ? null : Number(a), total = b == null ? null : Number(b);
      if (current !== null && total !== null && current > total) [current, total] = [total, current];
      if ((current !== null && !(current >= 1 && current <= 99)) || (total !== null && !(total >= 1 && total <= 99))) return null;
      return { current, total };
    };
    let m = s.match(/(?:taksit|tks|tkst)\s*[:.]?\s*(\d{1,2})\s*\/\s*(\d{1,2})\b/i);
    if (m) return fix(m[1], m[2]);
    m = s.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\s*\.?\s*(?:taksit|tks|tkst)\b/i);
    if (m) return fix(m[1], m[2]);
    m = s.match(/\b(\d{1,2})\s*\.\s*(?:taksit|tk)\b/i);
    if (m) return fix(m[1], null);
    m = s.match(/\b(\d{1,2})\s*taksit\b/i);
    if (m) return fix(null, m[1]);
    m = s.match(/(?:^|\s)\(?(\d{1,2})\s*\/\s*(\d{1,2})\)?\s*$/);
    if (m && +m[1] >= 1 && +m[2] >= 2 && +m[1] <= +m[2] && +m[2] <= 36) return fix(m[1], m[2]);
    return null;
  }

  // Görünen banka adı (biçim tahmini için DEĞİL; yalnızca kart adına yazılır).
  const BANK_NAMES = [
    [/axess|akbank/i, 'Akbank'], [/deniz\s*bank/i, 'DenizBank'], [/vak[ıi]f\s*bank/i, 'VakıfBank'], [/garanti\s*bbva|garanti\s*bankas/i, 'Garanti BBVA'],
    [/i[şs]\s*bankas[ıi]|isbank|türkiye\s*iş/i, 'İş Bankası'], [/yap[ıi]\s*kredi/i, 'Yapı Kredi'], [/ziraat/i, 'Ziraat Bankası'], [/halk\s*bank/i, 'Halkbank'],
    [/\bqnb\b|finansbank/i, 'QNB'], [/\bing\s*bank/i, 'ING'], [/teb\b|türk\s*ekonomi\s*bankas/i, 'TEB'], [/enpara/i, 'Enpara'], [/kuveyt\s*türk/i, 'Kuveyt Türk']
  ];
  function detectBankName(text) {
    const t = String(text ?? '').slice(0, 20000);
    for (const [re, name] of BANK_NAMES) if (re.test(t)) return name;
    return '';
  }

  // Bozuk metin: PDF metin katmanı yanlış kodlanmışsa (mojibake), değiştirme/özel kullanım karakterleri çoksa ya da metin çok kısaysa.
  function isGarbled(text) {
    const t = String(text ?? '');
    if (t.replace(/\s+/g, '').length < 40) return true;
    const bad = (t.match(/[�-\u0000-\u0008\u000E-\u001F]/g) || []).length
      + (t.match(/[ÃÄÅÂ][\u0080-¿Œ-Ÿ‘-›Š-ž]/g) || []).length * 2;
    return bad > Math.max(8, t.length * 0.02);
  }

  // Bozuk yazı tipi kodlaması: bazı PDF'lerde metin katmanı EBCDIC (Türkçe, cp1026) baytlarının Latin-1 karşılığıdır
  // ("ñ ô añ ð aò ð ò ö" = "14/10/2026"). Rakamlar ð…ù, boşluk '@' olarak görünür; araya giren ASCII boşluklar anlamsızdır.
  const CP1026 = "\u0000\u0001\u0002\u0003\u009c\t\u0086\u007f\u0097\u008d\u008e\u000b\f\r\u000e\u000f\u0010\u0011\u0012\u0013\u009d\u0085\b\u0087\u0018\u0019\u0092\u008f\u001c\u001d\u001e\u001f\u0080\u0081\u0082\u0083\u0084\n\u0017\u001b\u0088\u0089\u008a\u008b\u008c\u0005\u0006\u0007\u0090\u0091\u0016\u0093\u0094\u0095\u0096\u0004\u0098\u0099\u009a\u009b\u0014\u0015\u009e\u001a \u00a0\u00e2\u00e4\u00e0\u00e1\u00e3\u00e5{\u00f1\u00c7.<(+!&\u00e9\u00ea\u00eb\u00e8\u00ed\u00ee\u00ef\u00ec\u00df\u011e\u0130*);^-/\u00c2\u00c4\u00c0\u00c1\u00c3\u00c5[\u00d1\u015f,%_>?\u00f8\u00c9\u00ca\u00cb\u00c8\u00cd\u00ce\u00cf\u00cc\u0131:\u00d6\u015e'=\u00dc\u00d8abcdefghi\u00ab\u00bb}`\u00a6\u00b1\u00b0jklmnopqr\u00aa\u00ba\u00e6\u00b8\u00c6\u00a4\u00b5\u00f6stuvwxyz\u00a1\u00bf]$@\u00ae\u00a2\u00a3\u00a5\u00b7\u00a9\u00a7\u00b6\u00bc\u00bd\u00be\u00ac|\u00af\u00a8\u00b4\u00d7\u00e7ABCDEFGHI\u00ad\u00f4~\u00f2\u00f3\u00f5\u011fJKLMNOPQR\u00b9\u00fb\\\u00f9\u00fa\u00ff\u00fc\u00f7STUVWXYZ\u00b2\u00d4#\u00d2\u00d3\u00d50123456789\u00b3\u00db\"\u00d9\u00da\u009f";
  // Yazı tipindeki Türkçe harf yerine gelen simgeler (gerçek örnekte görülenler; harf olan karakterlere dokunulmaz).
  const EBCDIC_TR = { '#': 'Ö', '~': 'ö', '\\': 'ü', '"': 'Ü', '{': 'ç', '[': 'Ç', '@': 'İ', '¥': 'Ş', '|': 'Ş', '¯': 'Ş', '®': 'ş', '¿': 'ş', '¼': 'ş', ']': 'ğ', '·': 'ğ', '½': 'ğ', '¡': 'ı', '¢': 'ı', '©': 'ı', '¾': 'ı', '¨': 'ı', '¬': 'İ', '´': 'İ', '¶': 'İ' };
  function looksEbcdic(text) {
    const t = String(text ?? '');
    const ebcdicDigits = (t.match(/[ðñòóôõ÷øù]/g) || []).length, asciiDigits = (t.match(/[0-9]/g) || []).length;
    return ebcdicDigits >= 20 && asciiDigits * 2 < ebcdicDigits;
  }
  function decodeEbcdic(text) {
    return String(text ?? '').split('\n').map(line => {
      let out = '';
      for (const ch of line.replace(/ /g, '')) { const c = ch.charCodeAt(0); out += c < 256 ? CP1026[c] : ch; }
      return out.replace(/[#~\\"{[@¥|¯®¿¼\]·½¡¢©¾¨¬´¶]/g, c => EBCDIC_TR[c]);
    }).join('\n');
  }

  const LABEL = {
    cutDate: /(?:Hesap\s*Kesim\s*Tarihi|Ekstre\s*(?:Kesim\s*)?Tarihi|Kesim\s*Tarihi|Statement\s*Date|Closing\s*Date)/i,
    dueDate: /(?:Son\s*[ÖO]deme\s*Tarihi|Payment\s*Due\s*Date)/i,
    total: /(?:D[öo]nem\s*Borcu(?:nuz)?|Toplam\s*Bor[çc](?:unuz)?|Ekstre\s*Borcu|Hesap\s*[ÖO]zeti\s*Borcu|[ÖO]denecek\s*Toplam\s*Tutar|Statement\s*Balance|New\s*Balance)/i,
    minimum: /(?:Asgari\s*[ÖO]deme(?:\s*Tutar[ıi])?|En\s*Az\s*[ÖO]deme(?:\s*Tutar[ıi])?|Minimum\s*Payment)/i,
    cardNo: /(?:Kart\s*Numaras[ıi]|Kart\s*No|Card\s*Number)/i
  };
  const AMOUNT_TOKEN = /[-+(]?\s*(?:₺\s*)?\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?\)?(?:\s*(?:TL|TRY|₺))?(?:\s*[-+])?/;
  function valueAfter(text, label, kind) {
    // OCR iki nokta üst üsteyi tek harf olarak okuyabilir ("Hesap Kesim Tarihi B 18/11/2026").
    const re = new RegExp(label.source + '(?:\\s*\\([^)]{0,20}\\))?(?:\\s*[:：]|\\s+[A-Z](?=\\s))?\\s*', 'g' + (label.flags.includes('i') ? 'i' : ''));
    let m;
    while ((m = re.exec(text))) {
      const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (kind === 'date') { const d = matchDateAt(rest); if (d && d.iso) return d.iso; continue; }
      const a = rest.match(AMOUNT_TOKEN);
      if (a && a.index === 0) { const p = parseAmount(a[0]); if (p) return p.sign === 'credit' ? -p.value : p.value; }
    }
    return kind === 'date' ? '' : null;
  }
  function extractHeader(text) {
    const t = String(text ?? '');
    let last4 = '';
    const cm = t.match(new RegExp(LABEL.cardNo.source + '\\s*[:：]?\\s*([0-9*Xx•\\s-]{8,30})', 'i'));
    if (cm) { const compact = cm[1].replace(/[\s-]/g, ''); const l = compact.match(/\d{4}$/); last4 = l ? l[0] : ''; }
    return {
      bank: detectBankName(t), last4,
      cutDate: valueAfter(t, LABEL.cutDate, 'date'), dueDate: valueAfter(t, LABEL.dueDate, 'date'),
      total: valueAfter(t, LABEL.total, 'amount'), minimum: valueAfter(t, LABEL.minimum, 'amount')
    };
  }

  // Satır türü: alacak (eksi/artı/parantez) ödeme ya da iade; açıklamada iade/iptal geçen borç satırı da iadedir.
  const PAYMENT_WORDS = /(?:hesaptan\s*odeme|otomatik\s*odeme|kart\s*odemesi|odemeniz|tahsilat|\bodeme\b|\bpayment\b|tesekkurler)/;
  const REFUND_WORDS = /(?:\biade\b|\biade\s|iadesi\b|\biptal|\brefund\b|\bgeri\s*odeme\b|cashback|chargeback)/;
  function classify(description, sign) {
    const d = fold(description);
    if (sign === 'credit') return REFUND_WORDS.test(d) || !PAYMENT_WORDS.test(d) ? 'refund' : 'payment';
    return REFUND_WORDS.test(d) ? 'refund' : 'expense';
  }

  // ---- Banka modülü kaydı ----
  // Modül: { id, name, verified (gerçek örnekle test edildi mi), detect(text) -> bool, parse(input, opts) -> { header?, rows, unparsed } }
  const banks = [];
  function registerBank(mod) {
    if (!mod || !mod.id || typeof mod.detect !== 'function' || typeof mod.parse !== 'function') throw new Error('Geçersiz banka modülü');
    if (!banks.some(b => b.id === mod.id)) banks.push(mod);
  }
  const supportedBanks = () => banks.filter(b => b.verified === true).map(b => b.name);

  return {
    roundKurus, parseDate, matchDateAt, parseAmount, parseInstallment, detectBankName, isGarbled, looksEbcdic, decodeEbcdic, extractHeader, classify,
    AMOUNT_TOKEN, lowerTR, upperTR, fold, registerBank, banks, supportedBanks
  };
});
