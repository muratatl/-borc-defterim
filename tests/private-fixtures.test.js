'use strict';
// Gerçek banka ekstreleriyle doğrulama. Dosyalar tests/private-fixtures/ altında durur ve ASLA commit edilmez (.gitignore).
// Klasör yoksa testler "atlandı" olarak raporlanır. Çıktıya yalnızca sayılar yazılır; ekstre içeriği yazılmaz.
//
// Her dosya için isteğe bağlı beklenti dosyası: <dosya adı>.expected.json
//   { "rows": 42, "total": 12345.67, "expenses": 13000.00, "refunds": 654.33, "password": "...", "ocr": false }
// Beklenti yoksa dosya yalnızca okunur ve sayılar raporlanır (doğrulama sayılmaz).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, openApp } = require('./helpers');

const DIR = path.join(__dirname, 'private-fixtures');
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /\.(pdf|csv|txt|xlsx?|png|jpe?g)$/i.test(f)).sort() : [];

if (!files.length) {
  test('gerçek ekstre örnekleri (tests/private-fixtures/)', { skip: 'atlandı: tests/private-fixtures/ klasörü yok veya boş' }, () => {});
} else {
  let env, app;
  before(async () => { env = await launch(); app = await openApp(env); });
  after(async () => { await app.context.close(); await env.close(); });

  files.forEach((name, i) => {
    const expPath = path.join(DIR, name + '.expected.json');
    const exp = fs.existsSync(expPath) ? JSON.parse(fs.readFileSync(expPath, 'utf8')) : null;
    test(`gerçek örnek #${i + 1} (${path.extname(name)})${exp ? '' : ' – beklenti yok, yalnızca okundu'}`, { timeout: 300000 }, async t => {
      const b64 = fs.readFileSync(path.join(DIR, name)).toString('base64');
      const r = await app.page.evaluate(async ([name, b64, password, ocr]) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        try {
          const input = await BDInput.readStatementFile(new File([bytes], name), stmtDeps, { password, ocr });
          const p = BDParse.parseStatement(input);
          return { rows: p.rows.length, parser: p.parser, level: p.confidence.level, totalMatch: p.confidence.totalMatch, total: p.header.total, expenses: p.confidence.expenses, refunds: p.confidence.refunds, unparsed: p.confidence.unparsed };
        } catch (e) { return { error: e.code || 'hata' }; }
      }, [name, b64, exp && exp.password || '', !!(exp && exp.ocr)]);
      t.diagnostic(JSON.stringify(r));
      if (!exp) return;
      assert.equal(r.error, undefined);
      if (exp.rows !== undefined) assert.equal(r.rows, exp.rows, 'satır sayısı');
      if (exp.total !== undefined) assert.equal(r.total, exp.total, 'ekstre toplamı');
      if (exp.expenses !== undefined) assert.equal(r.expenses, exp.expenses, 'harcama toplamı');
      if (exp.refunds !== undefined) assert.equal(r.refunds, exp.refunds, 'iade toplamı');
      if (exp.totalMatch !== undefined) assert.equal(r.totalMatch, exp.totalMatch, 'toplam eşleşmesi');
    });
  });
}
