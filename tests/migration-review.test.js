'use strict';
// Tur 3 #18: ilk migration – kategori adları + yanlışlıkla kapanmış olabilecek süresiz kayıtlar için kayıt kayıt onay.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

// Sentetik eski (sürümsüz) veri: iki kira kaydı yanlışlıkla 'paid' + kalan 0 olmuş, bağlı ödemeleri var.
const legacy = baseData({
  debts: [
    { id: 'k1', name: 'Kira A', category: 'Kira', amount: 12000, monthly: 12000, remaining: 0, recurring: true, installments: 0, day: 5, status: 'paid' },
    { id: 'k2', name: 'Kira B', category: 'Kira', amount: 8000, monthly: 8000, remaining: 0, recurring: true, installments: 0, day: 10, status: 'paid' },
    { id: 'd3', name: 'Biten kredi', category: 'Kredi', amount: 5000, remaining: 0, recurring: false, status: 'paid' }
  ],
  payments: [
    { id: 'p1', name: 'Kira A', amount: 12000, date: '2026-11-05', type: 'debt', sourceId: 'k1' },
    { id: 'p2', name: 'Kira B', amount: 8000, date: '2026-11-10', type: 'debt', sourceId: 'k2' },
    { id: 'p3', name: 'Biten kredi', amount: 5000, date: '2026-10-01', type: 'debt', sourceId: 'd3' }
  ],
  expenses: [{ id: 'e1', name: 'Market', amount: 300, category: 'Yemek', date: '2026-12-01' }],
  settings: { r3: true, r1: true, r0: true, monthlyIncome: 0, expenseLimits: { Yemek: 1000, 'Yeme-içme': 500, Ev: 2000 } }
});

test('#18 yanlışlıkla kapanmış olabilecek kayıtlar tek tek sorulur; onaylanan yeniden açılır, diğerine dokunulmaz', async () => {
  const app = await openApp(env, { seed: legacy, dialogs: [true, false] });
  const asked = app.dialogLog.filter(m => /yanlışlıkla kapanmış olabilir, yeniden açılsın mı\?/.test(m));
  assert.equal(asked.length, 2);
  assert.match(asked[0], /Kira A/);
  assert.match(asked[1], /Kira B/);
  const s = await app.stored();
  const k1 = s.debts.find(d => d.id === 'k1'), k2 = s.debts.find(d => d.id === 'k2'), d3 = s.debts.find(d => d.id === 'd3');
  assert.equal(k1.status, 'active');
  assert.equal(k1.remaining, 12000);
  assert.equal(k2.status, 'paid');
  assert.equal(k2.remaining, 0);
  assert.equal(d3.status, 'paid');
  assert.equal(s.migrationReview, undefined);
  // Kategori adları ve limitler (çakışmada toplanır)
  assert.equal(s.expenses[0].category, 'Yeme-içme');
  assert.deepEqual(s.settings.expenseLimits, { 'Yeme-içme': 1500, 'Ev ve faturalar': 2000 });
  // Yeniden açılışta tekrar sorulmaz
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(app.dialogLog.filter(m => /yanlışlıkla kapanmış/.test(m)).length, 2);
  await app.context.close();
});

test('#18 migration özeti kullanıcıya bildirilir', async () => {
  const app = await openApp(env, { seed: legacy, dialogs: [false, false] });
  const t = await app.page.textContent('#dataNotices');
  assert.match(t, /1 harcamanın kategorisi değişti/);
  assert.match(t, /Yeme-içme/);
  await app.context.close();
});
