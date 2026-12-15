'use strict';
// Tur 6 #6 (#29/#30): modallarda role=dialog, odak yönetimi ve Escape; toast için aria-live; dvh ve güvenli alan;
// klavye açıkken taşan formlar; dokunma hedefleri en az 44px. Sentetik veri.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DATE = '2026-12-15T07:00:00Z';
const seed = baseData({
  debts: [{ id: 'd1', name: 'Örnek kira', category: 'Kira', amount: 1000, remaining: 1000, monthly: 1000, recurring: true, day: 20, status: 'active' }],
  cards: [{ id: 'c1', name: 'Örnek kart', limit: 1000, availableLimit: 500, cutDate: '2026-12-20', dueDate: '2026-12-30', status: 'active' }],
  subscriptions: [{ id: 's1', name: 'Örnek müzik', amount: 60, frequency: 'monthly', nextDate: '2026-12-28', category: 'Eğlence', status: 'active' }],
  expenses: [{ id: 'e1', name: 'Örnek market', amount: 20, category: 'Market', date: '2026-12-01' }]
});
const active = page => page.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.name || a.tagName) : null; });
const inModal = (page, sel) => page.evaluate(s => !!document.activeElement && !!document.activeElement.closest(s), sel);

test('kayıt formu: role=dialog, açılınca odak içeride, Tab dışarı çıkmaz, Escape kapatır ve odak geri döner', async () => {
  const app = await openApp(env, { seed, date: DATE });
  const m = app.page.locator('#modal');
  assert.equal(await m.getAttribute('role'), 'dialog');
  assert.equal(await m.getAttribute('aria-modal'), 'true');
  assert.equal(await m.getAttribute('aria-labelledby'), 'modalTitle');
  await app.page.evaluate(() => switchTab('debts'));
  await app.page.click('#addDebt');
  await app.page.waitForSelector('#modal.show');
  await app.page.waitForFunction(() => document.activeElement && document.activeElement.closest('#modal'));
  assert.equal(await active(app.page), 'name', 'ilk alana odak');
  for (let i = 0; i < 40; i++) { await app.page.keyboard.press('Tab'); assert.ok(await inModal(app.page, '#modal'), `Tab ${i}`); }
  for (let i = 0; i < 5; i++) { await app.page.keyboard.press('Shift+Tab'); assert.ok(await inModal(app.page, '#modal'), `Shift+Tab ${i}`); }
  await app.page.keyboard.press('Escape');
  assert.equal(await m.evaluate(el => el.classList.contains('show')), false);
  assert.equal(await active(app.page), 'addDebt', 'odak açan düğmeye döner');
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('tüm kayıtları sil penceresi: Escape kapatır, odak geri döner; kutlama penceresi de dialog ve Escape ile kapanır', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.evaluate(() => switchTab('data'));
  await app.page.click('#clearData');
  await app.page.waitForSelector('#clearDialog.show');
  assert.equal(await active(app.page), 'clearConfirmInput');
  await app.page.keyboard.press('Escape');
  assert.equal(await app.page.locator('#clearDialog.show').count(), 0);
  assert.equal(await active(app.page), 'clearData');

  await app.page.evaluate(() => celebrate('Örnek kutlama'));
  const c = app.page.locator('.celebrate');
  assert.equal(await c.getAttribute('role'), 'dialog');
  assert.equal(await c.getAttribute('aria-modal'), 'true');
  await app.page.waitForFunction(() => document.activeElement && document.activeElement.closest('.celebrate'));
  await app.page.keyboard.press('Escape');
  assert.equal(await c.count(), 0);
  await app.context.close();
});

test('toast ekran okuyucuya duyurulur (role=status, aria-live=polite)', async () => {
  const app = await openApp(env, { seed, date: DATE });
  const t = app.page.locator('#toast');
  assert.equal(await t.getAttribute('role'), 'status');
  assert.equal(await t.getAttribute('aria-live'), 'polite');
  await app.context.close();
});

test('CSS: 92vh yerine dvh (yedekli), üst ve alt güvenli alan', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  assert.match(css, /max-height:92vh;max-height:[^;}]*92dvh/);
  assert.match(css, /safe-area-inset-top/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(html, /viewport-fit=cover/);
});

test('klavye açıkken (kısa ekran) form pencereye sığar, odaklanan alan görünür olur', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.setViewportSize({ width: 390, height: 420 });
  await app.page.evaluate(() => switchTab('debts'));
  await app.page.click('#addDebt');
  await app.page.waitForSelector('#modal.show');
  const sheet = await app.page.locator('#modal .sheet').boundingBox();
  assert.ok(sheet.y >= 0 && sheet.y + sheet.height <= 420 + 1, JSON.stringify(sheet));
  const last = app.page.locator('#recordForm input[name=note]');
  await last.focus();
  await app.page.waitForTimeout(400);
  const b = await last.boundingBox();
  assert.ok(b.y >= 0 && b.y + b.height <= 420, JSON.stringify(b));
  // Kaydet/Vazgeç düğmeleri de görünür kalır.
  const save = await app.page.locator('#recordForm button[type=submit]').boundingBox();
  assert.ok(save.y + save.height <= 420 + 1, JSON.stringify(save));
  await app.context.close();
});

test('dokunma hedefleri: telefonda görünen tüm düğme, alan ve onay kutusu satırları en az 44px', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.setViewportSize({ width: 390, height: 844 });
  const views = ['overview', 'debts', 'cards', 'subscriptions', 'expenses', 'statement', 'calendar', 'history', 'data', 'settings'];
  const bad = [];
  for (const v of views) {
    await app.page.evaluate(x => switchTab(x), v);
    const small = await app.page.evaluate(() => {
      const out = [];
      const els = document.querySelectorAll('button, select, input, textarea, a[href], [role=button], [data-action]');
      for (const el of els) {
        if (el.closest('.modal:not(.show)') || el.closest('.hidden')) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
        // Onay kutusu/radyo: etiketin tamamı dokunma hedefidir.
        const target = (el.type === 'checkbox' || el.type === 'radio') && el.closest('label') ? el.closest('label').getBoundingClientRect() : r;
        if (el.type === 'file' && el.closest('label')) continue;
        if (target.height < 43.5) out.push(`${el.tagName.toLowerCase()}#${el.id || el.name || el.dataset.action || el.dataset.tab || el.textContent.trim().slice(0, 20)}=${Math.round(target.height)}`);
      }
      return out;
    });
    bad.push(...small.map(s => `${v}: ${s}`));
  }
  assert.deepEqual([...new Set(bad)], []);
  await app.context.close();
});
