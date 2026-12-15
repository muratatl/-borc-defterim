'use strict';
// Tur 4: tüm kaydetme yolları başarı mesajını yazma sonucu geldikten SONRA gösterir; yazma başarısızsa "kaydedildi/silindi" çıkmaz.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const seed = baseData({
  debts: [{ id: 'd1', name: 'Kredi', category: 'Kredi', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }],
  payments: [{ id: 'p1', name: 'Kredi', amount: 250, date: '2026-12-01', type: 'debt', sourceId: 'd1', balanceBefore: 1000, balanceAfter: 750 }],
  subscriptions: [{ id: 's1', name: 'Müzik', amount: 60, frequency: 'monthly', nextDate: '2027-01-05', category: 'Eğlence', status: 'active' }],
  expenses: [{ id: 'e1', name: 'Çay', amount: 20, category: 'Yeme-içme', date: '2026-12-01' }],
  settings: { r3: true, r1: true, r0: true, monthlyIncome: 30000, expenseLimits: { 'Yeme-içme': 2000 } }
});

async function setup(failing, dialogs = Array(20).fill(true)) {
  const app = await openApp(env, { seed, dialogs });
  await app.page.evaluate(f => {
    window.__toasts = [];
    const orig = toast; toast = m => { window.__toasts.push(String(m)); orig(m); };
    if (f) BDStore._adapter.put = () => Promise.reject(new DOMException('Kota doldu', 'QuotaExceededError'));
  }, failing);
  return app;
}
const SUCCESS = /eklendi|güncellendi|duraklatıldı|aktif|iptal edildi|silindi|kaydedildi|kaldırıldı|işlendi/i;

const actions = {
  'abonelik duraklat': () => toggleSub('s1'),
  // #28 abonelik ekleme/düzenleme artık form ile
  'abonelik ekle (form)': () => { addSubscription(); const f = document.getElementById('recordForm').elements; f.namedItem('name').value = 'Video'; f.namedItem('amount').value = '99'; f.namedItem('nextDate').value = '2027-01-01'; document.getElementById('recordForm').requestSubmit(); },
  'abonelik düzenle (form)': () => { editSubscription('s1'); document.getElementById('recordForm').elements.namedItem('amount').value = '75,50'; document.getElementById('recordForm').requestSubmit(); },
  'abonelik iptal': () => cancelSubscription('s1'),
  'abonelik sil': () => removeSub('s1'),
  'harcama sil': () => deleteExpense('e1'),
  'bütçe limiti kaldır': () => removeExpenseLimit('Yeme-içme'),
  'borç sil': () => removeRecord('debt', 'd1'),
  'ödeme sil': () => deletePayment('p1'),
  'gelir değiştir': () => { document.getElementById('monthlyIncome').value = '45000'; document.getElementById('monthlyIncome').onchange(); },
  'hatırlatma ayarı': () => { const el = document.getElementById('remind3'); el.checked = false; el.onchange(); }
};

for (const [label, fn] of Object.entries(actions)) {
  test(`yazma başarısızsa "${label}" başarı mesajı göstermez ve veri değişmez`, async () => {
    const app = await setup(true);
    const before = await app.page.evaluate(() => JSON.stringify({ d: data.debts, p: data.payments, s: data.subscriptions, e: data.expenses, st: data.settings }));
    await app.page.evaluate(fn);
    await app.page.waitForTimeout(200);
    const toasts = await app.page.evaluate(() => window.__toasts);
    assert.deepEqual(toasts.filter(t => SUCCESS.test(t) && !/kaydedilemedi/i.test(t)), [], toasts.join(' | '));
    assert.ok(toasts.some(t => /kaydedilemedi/i.test(t)), toasts.join(' | '));
    const afterState = await app.page.evaluate(() => JSON.stringify({ d: data.debts, p: data.payments, s: data.subscriptions, e: data.expenses, st: data.settings }));
    assert.equal(afterState, before);
    if (label === 'hatırlatma ayarı') assert.equal(await app.page.isChecked('#remind3'), true);
    if (label === 'gelir değiştir') assert.equal(await app.page.inputValue('#monthlyIncome'), '30000');
    await app.context.close();
  });
}

for (const [label, fn, dialogs] of [
  ['bütçe limiti koy', () => setExpenseLimit(), ['Ulaşım', '3000']]
]) {
  test(`yazma başarısızsa "${label}" (soru akışı) başarı mesajı göstermez`, async () => {
    const app = await setup(true, dialogs);
    const before = await app.page.evaluate(() => JSON.stringify({ s: data.subscriptions, st: data.settings }));
    await app.page.evaluate(fn);
    await app.page.waitForTimeout(200);
    const toasts = await app.page.evaluate(() => window.__toasts);
    assert.deepEqual(toasts.filter(t => SUCCESS.test(t) && !/kaydedilemedi/i.test(t)), [], toasts.join(' | '));
    assert.equal(await app.page.evaluate(() => JSON.stringify({ s: data.subscriptions, st: data.settings })), before);
    await app.context.close();
  });
}

test('yazma başarılıysa başarı mesajı yazma bittikten sonra gösterilir', async () => {
  const app = await setup(false);
  await app.page.evaluate(() => {
    const put = BDStore._adapter.put;
    BDStore._adapter.put = (...a) => { window.__putDone = false; return put(...a).then(r => { window.__putDone = true; window.__toastsAtPut = window.__toasts.length; return r; }); };
  });
  await app.page.evaluate(() => toggleSub('s1'));
  await app.page.waitForFunction(() => window.__toasts.some(t => /duraklatıldı/.test(t)));
  assert.equal(await app.page.evaluate(() => window.__toastsAtPut), 0);
  assert.equal((await app.stored()).subscriptions[0].status, 'paused');
  await app.context.close();
});
