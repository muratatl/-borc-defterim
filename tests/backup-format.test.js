'use strict';
// Tur 3 #11: yedek dosyası biçimi (JSON + app + schemaVersion) ve eski sürüm yedeklerinin sorunsuz içe aktarımı.
// Örnek yedekler tests/fixtures altında, tamamen sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const S = require('../js/schema.js');
const { launch, openApp, baseData, downloadText } = require('./helpers');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

for (const name of ['backup-v8.0-minimal.json', 'backup-v8.3-categories.json', 'backup-v8.5-mixed.json']) {
  test(`#11 eski yedek ${name} şemadan çökmeden geçer`, () => {
    const raw = JSON.parse(fixture(name));
    assert.equal(S.looksLikeBackup(raw), true);
    const m = S.migrate(raw);
    assert.equal(m.from, 1);
    const v = S.validateData(m.data);
    for (const c of S.COLLECTIONS) assert.ok(Array.isArray(v.data[c]), c);
  });
}

const mine = baseData({ debts: [{ id: 'd1', name: 'Kredi', category: 'Kredi', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }], expenses: [{ id: 'e1', name: 'Çay', amount: 20, category: 'Yeme-içme', date: '2026-12-01' }] });

test('#11 dışa aktarılan yedek app, schemaVersion ve exportedAt içerir ve doğrulayıcıdan hatasız geçer', async () => {
  const app = await openApp(env, { seed: mine });
  await app.page.evaluate(() => switchTab('data'));
  const { name, text } = await downloadText(app.page, '#exportBtn');
  assert.match(name, /^borc-defterim-yedek-\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(text);
  assert.equal(file.app, 'borc-defterim');
  assert.equal(file.schemaVersion, S.SCHEMA_VERSION);
  assert.ok(!Number.isNaN(Date.parse(file.exportedAt)));
  const v = S.validateData(S.migrate(file).data);
  assert.deepEqual(v.invalid, []);
  assert.equal(v.data.debts[0].name, 'Kredi');
  assert.equal(v.data.expenses[0].category, 'Yeme-içme');
  await app.context.close();
});

test('#11 dışa aktarılan yedek geri içe aktarılınca aynı veri elde edilir', async () => {
  const app = await openApp(env, { seed: mine, dialogs: [true] });
  await app.page.evaluate(() => switchTab('data'));
  const { text } = await downloadText(app.page, '#exportBtn');
  await app.page.evaluate(() => { data.debts = []; data.expenses = []; return save(); });
  await app.page.setInputFiles('#importFile', { name: 'yedek.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await app.page.waitForFunction(() => data.debts.length === 1 && data.expenses.length === 1);
  const s = await app.stored();
  assert.equal(s.debts[0].remaining, 750);
  assert.equal(s.expenses[0].name, 'Çay');
  await app.context.close();
});

test('#11 v8.0 (eksik alanlı) yedek içe aktarılır', async () => {
  const app = await openApp(env, { dialogs: [true] });
  await app.page.setInputFiles('#importFile', { name: 'eski.json', mimeType: 'application/json', buffer: Buffer.from(fixture('backup-v8.0-minimal.json')) });
  await app.page.waitForFunction(() => data.debts.length === 2);
  const s = await app.stored();
  assert.equal(s.schemaVersion, S.SCHEMA_VERSION);
  assert.deepEqual([s.cards.length, s.payments.length, s.expenses.length, s.subscriptions.length], [1, 1, 0, 0]);
  assert.equal(s.debts.find(d => d.id === 'a2').amount, 750);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('#11 v8.3 yedeğinde kategori adları ve bütçe limitleri yeni adlara taşınır (çakışmada toplanır)', async () => {
  const app = await openApp(env, { dialogs: [true] });
  await app.page.setInputFiles('#importFile', { name: 'eski.json', mimeType: 'application/json', buffer: Buffer.from(fixture('backup-v8.3-categories.json')) });
  await app.page.waitForFunction(() => data.expenses.length === 4);
  const s = await app.stored();
  assert.deepEqual(s.expenses.map(e => e.category), ['Yeme-içme', 'Ev ve faturalar', 'Online alışveriş', 'Kişisel bakım']);
  assert.deepEqual(s.settings.expenseLimits, { 'Yeme-içme': 5000, 'Kişisel bakım': 1000 });
  assert.equal(s.settings.monthlyIncome, 40000);
  assert.equal(s.settings.r1, false);
  await app.context.close();
});

test('#11 v8.5 yedeğinde geçersiz kayıtlar atlanır, yanlışlıkla kapanmış kira kaydı sorulur', async () => {
  const app = await openApp(env, { dialogs: [true, true] });
  await app.page.setInputFiles('#importFile', { name: 'eski.json', mimeType: 'application/json', buffer: Buffer.from(fixture('backup-v8.5-mixed.json')) });
  await app.page.waitForFunction(() => data.debts.length === 2 && !data.migrationReview);
  assert.ok(app.dialogLog.some(m => /Okunamayan kayıt: 2/.test(m)), app.dialogLog.join('\n'));
  assert.ok(app.dialogLog.some(m => /yanlışlıkla kapanmış olabilir/.test(m) && /Ev kirası/.test(m)));
  const s = await app.stored();
  const rent = s.debts.find(d => d.id === 'r1');
  assert.equal(rent.status, 'active');
  assert.equal(rent.remaining, 15000);
  assert.equal(s.payments.length, 2);
  assert.equal(s.expenses[0].category, 'Yeme-içme');
  assert.match(await app.page.textContent('#dataNotices'), /2 kayıt okunamadı/);
  await app.context.close();
});
