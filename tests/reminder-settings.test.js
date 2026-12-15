'use strict';
// Tur 6 #2-3: hatırlatma ayarları ekranı, bildirim izni yalnızca kullanıcı açınca, web adapter "desteklenmiyor",
// sahte adapter ile açılışta / veri ve ayar değişince "önce hepsini iptal et, sonra yeniden planla". Sentetik veri.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DATE = '2026-12-15T07:00:00Z'; // 10:00 İstanbul
const seed = baseData({
  debts: [{ id: 'd1', name: 'Örnek kira', category: 'Kira', amount: 1000, monthly: 1000, recurring: true, day: 20, status: 'active' }],
  subscriptions: [{ id: 's1', name: 'Örnek müzik', amount: 60, frequency: 'monthly', nextDate: '2026-12-28', category: 'Eğlence', status: 'active' }]
});
const fakeLog = page => page.evaluate(() => window.BDNotifyAdapter.log.slice());
const fakeScheduled = page => page.evaluate(() => window.BDNotifyAdapter.scheduled);
// Bekleyen yazma, aç/kapa akışı ve yeniden planlama bitene kadar bekler.
const settle = page => page.evaluate(async () => { await window.__bdNotifyToggle; await BDStore.idle(); await new Promise(r => setTimeout(r, 0)); await window.__bdReminderSync; });

test('ayarlar ekranı: varsayılanlar (09:00, tüm türler, tutar gizli) ve web\'de "desteklenmiyor" mesajı', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.evaluate(() => switchTab('settings'));
  const v = app.page.locator('#view-settings');
  assert.equal(await v.locator('#remindTime').inputValue(), '09:00');
  for (const k of ['Debt', 'Card', 'Subscription', 'Overdue']) assert.equal(await v.locator(`#remindKind${k}`).isChecked(), true, k);
  assert.equal(await v.locator('#remindHideAmount').isChecked(), true);
  for (const id of ['#remind3', '#remind1', '#remind0']) assert.equal(await v.locator(id).isChecked(), true, id);
  assert.match(await v.locator('#notifyStatus').textContent(), /Bildirimler yalnızca mobil uygulamada\. Şimdilik takvime ekleyebilirsin\./);
  assert.equal(await v.locator('#notifyEnabled').isDisabled(), true);
  assert.equal(await v.locator('#notifyCalendar').count(), 1, 'takvime ekle düğmesi');
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('ayar değişiklikleri data.settings.reminders içine kaydedilir ve yeniden açılışta korunur', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.evaluate(() => switchTab('settings'));
  await app.page.fill('#remindTime', '20:30');
  await app.page.dispatchEvent('#remindTime', 'change');
  await app.page.uncheck('#remindKindSubscription');
  await app.page.uncheck('#remindHideAmount');
  await app.page.uncheck('#remind1');
  const st = (await app.stored()).settings;
  assert.deepEqual(st.reminders, { time: '20:30', kinds: { debt: true, card: true, subscription: false, overdue: true }, hideAmount: false });
  assert.equal(st.r1, false);
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await app.page.inputValue('#remindTime'), '20:30');
  assert.equal(await app.page.isChecked('#remindKindSubscription'), false);
  assert.equal(await app.page.isChecked('#remindHideAmount'), false);
  await app.context.close();
});

test('geçersiz saat kaydedilmez, eski değere döner', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.evaluate(() => { const el = $('remindTime'); el.value = ''; el.onchange(); });
  assert.equal(await app.page.inputValue('#remindTime'), '09:00');
  assert.equal((await app.stored()).settings.reminders, undefined);
  await app.context.close();
});

test('açılışta bildirim izni İSTENMEZ (web ve sahte adapter)', async () => {
  // Uygulama tarayıcının Notification API'sini hiç kullanmaz (izin penceresi açılamaz).
  assert.doesNotMatch(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8'), /Notification\.requestPermission|new Notification\(/);
  const app = await openApp(env, { seed, date: DATE, notify: { permission: 'prompt' } });
  await settle(app.page);
  assert.deepEqual(await fakeLog(app.page), []);
  assert.equal(await app.page.isDisabled('#notifyEnabled'), false);
  assert.equal(await app.page.isChecked('#notifyEnabled'), false);
  await app.context.close();
});

test('sahte adapter: kullanıcı açınca izin istenir, sonra iptal + planla; değişiklikte yeniden; kapatınca iptal', async () => {
  const app = await openApp(env, { seed, date: DATE, notify: { permission: 'prompt' } });
  await app.page.evaluate(() => switchTab('settings'));
  await app.page.check('#notifyEnabled');
  await settle(app.page);
  let log = await fakeLog(app.page);
  assert.deepEqual(log.slice(0, 2), ['getPermission', 'requestPermission']);
  assert.equal(log[log.length - 2], 'cancelAll');
  assert.match(log[log.length - 1], /^schedule:\d+$/);
  let list = await fakeScheduled(app.page);
  assert.ok(list.length > 0);
  assert.ok(list.some(x => x.kind === 'subscription') && list.some(x => x.kind === 'debt'));
  assert.ok(list.every(x => !/TL/.test(x.body)), 'tutar gizli');
  assert.ok(list.every(x => /T09:00:00\+03:00$/.test(x.fireAt)));
  assert.equal(await app.page.evaluate(() => BDStore.prefs.get('bd_notify_enabled', null)), '1');
  assert.match(await app.page.textContent('#notifyStatus'), /açık/i);

  // Ayar değişikliği: önce iptal, sonra yeniden planla; tutar artık görünür.
  await app.page.evaluate(() => { BDNotifyAdapter.log.length = 0; });
  await app.page.uncheck('#remindHideAmount');
  await settle(app.page);
  log = await fakeLog(app.page);
  assert.deepEqual(log.filter(x => x === 'cancelAll' || x.startsWith('schedule')).slice(-2)[0], 'cancelAll');
  assert.ok((await fakeScheduled(app.page)).some(x => /1\.000,00 TL/.test(x.body)));

  // Veri değişikliği: abonelik silinince planı yeniden kurulur.
  await app.page.evaluate(() => { BDNotifyAdapter.log.length = 0; data.subscriptions = []; return save(); });
  await settle(app.page);
  assert.deepEqual((await fakeLog(app.page)).filter(x => x !== 'getPermission').map(x => x.replace(/\d+$/, 'N')), ['cancelAll', 'schedule:N']);
  list = await fakeScheduled(app.page);
  assert.ok(list.length > 0 && !list.some(x => x.kind === 'subscription'));

  // Kapatınca: hepsi iptal, tercih silinir.
  await app.page.evaluate(() => { BDNotifyAdapter.log.length = 0; });
  await app.page.uncheck('#notifyEnabled');
  await settle(app.page);
  assert.deepEqual(await fakeLog(app.page), ['cancelAll']);
  assert.deepEqual(await fakeScheduled(app.page), []);
  assert.equal(await app.page.evaluate(() => BDStore.prefs.get('bd_notify_enabled', null)), null);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('sahte adapter: izin reddedilirse özellik kapalı kalır ve hiçbir şey planlanmaz', async () => {
  const app = await openApp(env, { seed, date: DATE, notify: { permission: 'prompt', grant: false } });
  await app.page.evaluate(() => switchTab('settings'));
  await app.page.click('#notifyEnabled');
  await settle(app.page);
  assert.equal(await app.page.isChecked('#notifyEnabled'), false);
  assert.ok(!(await fakeLog(app.page)).some(x => x.startsWith('schedule')));
  assert.equal(await app.page.evaluate(() => BDStore.prefs.get('bd_notify_enabled', null)), null);
  assert.match(await app.page.textContent('#notifyStatus'), /izni verilmedi/i);
  await app.context.close();
});

test('sahte adapter: özellik açıkken uygulama açılınca izin sorulmadan iptal + yeniden planla', async () => {
  const app = await openApp(env, { seed, date: DATE, notify: { permission: 'granted' } });
  await app.page.evaluate(() => switchTab('settings'));
  await app.page.check('#notifyEnabled');
  await settle(app.page);
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  await settle(app.page);
  const log = await fakeLog(app.page);
  assert.ok(!log.includes('requestPermission'));
  assert.deepEqual(log.filter(x => x !== 'getPermission').map(x => x.replace(/\d+$/, 'N')), ['cancelAll', 'schedule:N']);
  assert.equal(await app.page.isChecked('#notifyEnabled'), true);
  assert.ok((await fakeScheduled(app.page)).length > 0);
  await app.context.close();
});

test('yazma başarısızsa hatırlatma ayarı eski değerine döner', async () => {
  const app = await openApp(env, { seed, date: DATE });
  await app.page.evaluate(() => { BDStore._adapter.put = () => Promise.reject(new DOMException('Kota doldu', 'QuotaExceededError')); });
  await app.page.evaluate(() => { const el = $('remindHideAmount'); el.checked = false; el.onchange(); });
  await app.page.waitForTimeout(200);
  assert.equal(await app.page.isChecked('#remindHideAmount'), true);
  await app.context.close();
});
