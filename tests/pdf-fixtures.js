'use strict';
// Test için sentetik ekstre dosyaları üretir (gerçek veri yok).
const LINES = ['05.12.2026 MIGROS MARKET 245,90', '07.12.2026 ECZANE SAGLIK 89,50', '09.12.2026 KITAPCI YAYIN 120,00'];

function statementHtml(fontPx) {
  return `<!doctype html><meta charset="utf-8"><body style="font-family:Arial,Helvetica,sans-serif;font-size:${fontPx}px;margin:40px;background:#fff;color:#000">
<div>HESAP OZETI</div>${LINES.map(l => `<div style="margin:${Math.round(fontPx / 2)}px 0">${l}</div>`).join('')}</body>`;
}

// Metin katmanı olan (dijital) PDF: Chromium'un PDF çıktısı.
async function textPdf(browser) {
  const page = await browser.newPage();
  await page.setContent(statementHtml(14));
  const buf = await page.pdf({ format: 'A4' });
  await page.close();
  return buf;
}

// Taranmış PDF: yalnızca bir JPEG görüntü içerir, metin katmanı yoktur.
async function scannedPdf(browser) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  await page.setContent(statementHtml(34));
  const jpg = await page.screenshot({ type: 'jpeg', quality: 95 });
  await page.close();
  return imagePdf(jpg, 1000, 600);
}

function imagePdf(jpg, w, h) {
  const parts = [], offsets = [];
  let len = 0;
  const push = b => { const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(buf); len += buf.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  obj(3, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
  obj(4, () => { push(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); push(jpg); push('\nendstream'); });
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  obj(5, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  const xref = len;
  push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map(n => String(offsets[n]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

// Excel (xlsx) dosyası: depodaki (vendor) SheetJS ile üretilir.
function xlsxFile() {
  const XLSX = require('../vendor/xlsx/xlsx.full.min.js');
  const ws = XLSX.utils.aoa_to_sheet([['Tarih', 'Açıklama', 'Tutar'], ['05.12.2026', 'MIGROS MARKET', '245,90'], ['07.12.2026', 'ECZANE SAGLIK', '89,50']]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Ekstre');
  return Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}

module.exports = { textPdf, scannedPdf, xlsxFile, LINES };
