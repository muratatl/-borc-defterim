'use strict';
// Tur 5 #28: abonelik ekleme/düzenleme prompt() yerine form ile. Tarih doğrulama, "99,90" biçimi,
// iptal edilen aboneliği yeniden etkinleştirme. Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const F = name => `#recordForm [name=${name}]`;
async function setField(page, name, value) {
  if (await page.$eval(F(name), e => e.tagName) === 'SELECT') await page.selectOption(F(name), value);
  else await page.fill(F(name), value);
}
async function submit(page) {
  await page.evaluate(() => document.getElementById('toast').classList.remove('show'));
  await page.click('#recordForm button[type=submit]');
  await page.waitForTimeout(80);
}
const modalOpen = page => page.$eval('#modal', e => e.classList.contains('show'));

test('#28 "＋ Ekle" soru penceresi değil form açar; "99,90" kabul edilir ve kaydedilir', async () => {
  const app = await openApp(env, { seed: baseData(), date: '2026-12-15T10:00:00Z' });
  await app.page.evaluate(() => switchTab('subscriptions'));
  await app.page.click('[data-action="addSubscription"]');
  assert.equal(await modalOpen(app.page), true);
  assert.equal(await app.page.textContent('#modalTitle'), 'Abonelik ekle');
  assert.equal(await app.page.inputValue(F('nextDate')), '2026-12-15', 'varsayılan tarih bugün');
  for (const [k, v] of [['name', 'Örnek Video'], ['amount', '99,90'], ['frequency', 'quarterly'], ['nextDate', '2027-01-15'], ['category', 'Video']]) await setField(app.page, k, v);
  await submit(app.page);
  await app.page.waitForFunction(() => data.subscriptions.length === 1 && !document.getElementById('modal').classList.contains('show'));
  assert.deepEqual(app.dialogLog, [], 'prompt/confirm kullanılmamalı');
  const s = (await app.stored()).subscriptions[0];
  assert.equal(s.name, 'Örnek Video');
  assert.equal(s.amount, 99.9);
  assert.equal(s.frequency, 'quarterly');
  assert.equal(s.nextDate, '2027-01-15');
  assert.equal(s.category, 'Video');
  assert.equal(s.status, 'active');
  await app.context.close();
});

test('#28 geçersiz tutar ve tarih reddedilir; form açık kalır, kayıt eklenmez', async () => {
  const app = await openApp(env, { seed: baseData() });
  await app.page.evaluate(() => addSubscription());
  await setField(app.page, 'name', 'Örnek');
  for (const bad of ['0', '-5', 'abc', '1e400']) {
    await setField(app.page, 'amount', bad);
    await submit(app.page);
    assert.equal(await modalOpen(app.page), true, bad);
    assert.match(await app.page.textContent('#toast'), /tutar/i, bad);
  }
  await setField(app.page, 'amount', '49,99');
  // Tarih seçicisi olmayan ortamlarda elle yazılmış hatalı tarih (30 Şubat), boş tarih ve aralık dışı yıl
  for (const bad of ['2027-02-30', '', '15.01.2027', '1999-01-01']) {
    await app.page.$eval(F('nextDate'), (e, v) => { e.type = 'text'; e.removeAttribute('required'); e.value = v; }, bad);
    await submit(app.page);
    assert.equal(await modalOpen(app.page), true, `tarih "${bad}"`);
    assert.match(await app.page.textContent('#toast'), /tarih/i, `tarih "${bad}"`);
  }
  assert.equal(await app.page.evaluate(() => data.subscriptions.length), 0);
  await app.page.click('#cancelModal');
  assert.equal((await app.stored()).subscriptions.length, 0);
  assert.deepEqual(app.dialogLog, []);
  await app.context.close();
});

test('#28 düzenleme formu mevcut değerlerle dolar, Türkçe biçimli tutarla güncellenir', async () => {
  const sub = { id: 's1', name: 'Örnek Bulut', amount: 1234.5, frequency: 'annual', nextDate: '2027-03-01', category: 'Cloud', status: 'active' };
  const app = await openApp(env, { seed: baseData({ subscriptions: [sub] }) });
  await app.page.evaluate(() => switchTab('subscriptions'));
  await app.page.click('[data-action="editSubscription"][data-id="s1"]');
  assert.equal(await app.page.inputValue(F('name')), 'Örnek Bulut');
  assert.equal(await app.page.inputValue(F('amount')), '1234,50');
  assert.equal(await app.page.inputValue(F('frequency')), 'annual');
  assert.equal(await app.page.inputValue(F('nextDate')), '2027-03-01');
  assert.equal(await app.page.inputValue(F('category')), 'Cloud');
  await setField(app.page, 'amount', '1.500,75');
  await setField(app.page, 'frequency', 'monthly');
  await submit(app.page);
  await app.page.waitForFunction(() => data.subscriptions[0].amount === 1500.75);
  const s = (await app.stored()).subscriptions[0];
  assert.equal(s.frequency, 'monthly');
  assert.equal(s.id, 's1');
  assert.equal(await app.page.evaluate(() => data.subscriptions.length), 1);
  assert.deepEqual(app.dialogLog, []);
  await app.context.close();
});

test('#28 iptal edilen abonelik "Yeniden etkinleştir" ile tekrar aktif olur ve aylık yüke girer', async () => {
  const sub = { id: 's1', name: 'Örnek Müzik', amount: 60, frequency: 'monthly', nextDate: '2026-10-05', category: 'Music', status: 'cancelled' };
  const app = await openApp(env, { seed: baseData({ subscriptions: [sub] }), date: '2026-12-15T10:00:00Z' });
  await app.page.evaluate(() => switchTab('subscriptions'));
  assert.equal(await app.page.textContent('#subsMonthly'), '₺0,00');
  await app.page.click('[data-action="reactivateSubscription"][data-id="s1"]');
  assert.equal(await modalOpen(app.page), true);
  assert.equal(await app.page.inputValue(F('status')), 'active');
  assert.equal(await app.page.inputValue(F('nextDate')), '2026-12-15', 'geçmişte kalan tarih bugüne çekilir');
  await submit(app.page);
  await app.page.waitForFunction(() => data.subscriptions[0].status === 'active');
  assert.equal((await app.stored()).subscriptions[0].status, 'active');
  assert.equal(await app.page.textContent('#subsMonthly'), '₺60,00');
  assert.deepEqual(app.dialogLog, []);
  await app.context.close();
});

test('#28 düzenleme formunda durum değiştirilebilir (aktif → duraklatıldı)', async () => {
  const sub = { id: 's1', name: 'Örnek', amount: 10, frequency: 'monthly', nextDate: '2027-01-01', category: 'Diğer', status: 'active' };
  const app = await openApp(env, { seed: baseData({ subscriptions: [sub] }) });
  await app.page.evaluate(() => editSubscription('s1'));
  await setField(app.page, 'status', 'paused');
  await submit(app.page);
  await app.page.waitForFunction(() => data.subscriptions[0].status === 'paused');
  await app.context.close();
});
