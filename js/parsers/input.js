/*
 * Borç Defterim – ekstre girdi katmanı (yalnızca tarayıcı): CSV, Excel (XLS/XLSX), PDF metin katmanı, taranmış PDF/görsel için OCR (Beta).
 * Tüm okuma cihazda yapılır; dosya içeriği hiçbir sunucuya gönderilmez, saklanmaz ve konsola yazılmaz.
 * Şifreli PDF şifresi yalnızca bu çağrı süresince bellekte tutulur.
 * Kütüphane yükleyicileri dışarıdan verilir (deps): loadXLSX(), loadPdfjs(), loadTesseract().
 */
(function (root) {
  'use strict';
  const P = root.BDParse;

  class StatementInputError extends Error {
    constructor(code, message) { super(message); this.name = 'StatementInputError'; this.code = code; }
  }
  const MESSAGES = {
    'unsupported': 'Bu dosya türü desteklenmiyor. CSV, Excel (XLS/XLSX), PDF veya görsel (JPG/PNG) seç.',
    'empty': 'Dosya boş görünüyor.',
    'too-large': 'Dosya 15 MB sınırını aşıyor.',
    'password-needed': 'Bu PDF şifreli. Bankanın bildirdiği PDF şifresini gir ve tekrar dene. Şifre saklanmaz.',
    'password-wrong': 'PDF şifresi yanlış. Tekrar dene. Şifre saklanmaz.',
    'scanned-needs-ocr': 'Bu dosya taranmış (resim) görünüyor; metin katmanı okunamadı. “Metin tanıma (OCR) · Beta” seçeneğini açıp tekrar dene.',
    'unreadable': 'Dosya açılamadı; bozuk veya beklenen biçimde değil.'
  };
  const fail = code => { throw new StatementInputError(code, MESSAGES[code]); };
  const ext = name => String(name || '').toLowerCase().split('.').pop();
  const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'bmp'];

  // CSV: UTF-8 değilse (değiştirme karakteri çıkarsa) Türkçe Windows kodlamasıyla (1254) çöz.
  function decodeText(buf) {
    const bytes = new Uint8Array(buf);
    let text = new TextDecoder('utf-8').decode(bytes);
    if (text.includes('�')) { try { text = new TextDecoder('windows-1254').decode(bytes); } catch (e) { /* kodlama yok: UTF-8 kalır */ } }
    return text.replace(/^﻿/, '');
  }
  function parseCSV(text) {
    const sample = text.slice(0, 5000);
    const delim = [';', ',', '\t'].sort((a, b) => sample.split(b).length - sample.split(a).length)[0];
    const rows = []; let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
      else if (ch === delim && !quoted) { row.push(field); field = ''; }
      else if ((ch === '\n' || ch === '\r') && !quoted) { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(field); field = ''; if (row.some(x => String(x).trim())) rows.push(row); row = []; }
      else field += ch;
    }
    row.push(field); if (row.some(x => String(x).trim())) rows.push(row);
    return rows;
  }

  // Excel: tarih hücreleri biçimli metin yerine tarih kodundan okunur (ör. "12/5/26" gün/ay karışıklığı olmaz).
  function sheetMatrix(XLSX, ws) {
    if (!ws || !ws['!ref']) return [];
    const range = XLSX.utils.decode_range(ws['!ref']), out = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      const row = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (!cell) { row.push(''); continue; }
        if (cell.t === 'd' && cell.v instanceof Date) row.push(P.parseDate(cell.v));
        else if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) { const d = XLSX.SSF.parse_date_code(cell.v); row.push(d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : ''); }
        else if (cell.t === 'n') row.push(cell.v);
        else row.push(cell.w != null ? String(cell.w) : String(cell.v ?? ''));
      }
      out.push(row);
    }
    return out;
  }

  async function pdfLines(pdf) {
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p), content = await page.getTextContent(), groups = [];
      for (const item of content.items) {
        if (!item.str || !item.str.trim()) continue;
        const y = Math.round(item.transform?.[5] || 0);
        let g = groups.find(x => Math.abs(x.y - y) <= 2);
        if (!g) { g = { y, items: [] }; groups.push(g); }
        g.items.push({ x: item.transform?.[4] || 0, str: item.str });
      }
      groups.sort((a, b) => b.y - a.y).forEach(g => lines.push(g.items.sort((a, b) => a.x - b.x).map(x => x.str).join(' ').replace(/\s+/g, ' ').trim()));
    }
    return lines;
  }

  async function ocrSources(deps, sources, onStatus) {
    onStatus('Metin tanıma (OCR · Beta) yükleniyor… İlk kullanımda yaklaşık 13 MB dosya bu cihaza yüklenir.');
    const Tesseract = await deps.loadTesseract();
    const worker = await Tesseract.createWorker('tur+eng', 1, {
      workerPath: deps.vendorUrl('tesseract/worker.min.js'), corePath: deps.vendorUrl('tesseract/core'), langPath: deps.vendorUrl('tesseract/lang'),
      workerBlobURL: false, gzip: true,
      logger: m => { if (m && m.status === 'recognizing text') onStatus(`Metin tanınıyor… %${Math.round((m.progress || 0) * 100)}`); }
    });
    const pages = [];
    try { for (const src of sources) { const result = await worker.recognize(await src()); pages.push(result.data.text || ''); } }
    finally { await worker.terminate(); }
    return pages.join('\n');
  }
  function pdfPageCanvas(pdf, p) {
    return async () => {
      const page = await pdf.getPage(p), viewport = page.getViewport({ scale: 2 }), canvas = document.createElement('canvas');
      canvas.width = viewport.width; canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      return canvas;
    };
  }

  // Dosyayı okur: { kind, text?, matrix?, ocr }
  async function readStatementFile(file, deps, opts = {}) {
    const onStatus = opts.onStatus || (() => {});
    if (!file) fail('empty');
    if (file.size > 15 * 1024 * 1024) fail('too-large');
    if (file.size === 0) fail('empty');
    const kind = ext(file.name);
    if (kind === 'csv' || kind === 'txt') {
      const text = decodeText(await file.arrayBuffer());
      if (!text.trim()) fail('empty');
      return { kind: 'csv', matrix: parseCSV(text), text, ocr: false };
    }
    if (kind === 'xlsx' || kind === 'xls') {
      const XLSX = await deps.loadXLSX();
      let wb;
      try { wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellNF: true }); } catch (e) { fail('unreadable'); }
      const ws = wb.Sheets[wb.SheetNames[0]], matrix = sheetMatrix(XLSX, ws);
      if (!matrix.some(r => r.some(c => String(c).trim()))) fail('empty');
      return { kind: 'xlsx', matrix, ocr: false };
    }
    if (kind === 'pdf') {
      const pdfjs = await deps.loadPdfjs();
      let pdf;
      try {
        pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password: opts.password || undefined, isEvalSupported: false }).promise;
      } catch (e) {
        if (e && e.name === 'PasswordException') fail(e.code === 2 ? 'password-wrong' : 'password-needed');
        fail('unreadable');
      }
      try {
        const lines = await pdfLines(pdf);
        let text = lines.join('\n');
        // Yazı tipi kodlaması bozuk (EBCDIC) metin katmanı: OCR'a gerek kalmadan çözülür.
        if (P.looksEbcdic(text)) text = P.decodeEbcdic(text);
        if (P.isGarbled(text)) {
          if (!opts.ocr) fail('scanned-needs-ocr');
          const sources = []; for (let p = 1; p <= pdf.numPages; p++) sources.push(pdfPageCanvas(pdf, p));
          text = await ocrSources(deps, sources, onStatus);
          return { kind: 'pdf', text, ocr: true };
        }
        return { kind: 'pdf', text, ocr: false };
      } finally { try { await pdf.destroy(); } catch (e) { /* yoksay */ } }
    }
    if (IMAGE.includes(kind)) {
      if (!opts.ocr) fail('scanned-needs-ocr');
      const text = await ocrSources(deps, [async () => file], onStatus);
      return { kind: 'image', text, ocr: true };
    }
    fail('unsupported');
  }

  root.BDInput = { readStatementFile, parseCSV, decodeText, sheetMatrix, StatementInputError, MESSAGES };
})(typeof self !== 'undefined' ? self : this);
