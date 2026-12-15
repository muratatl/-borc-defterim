'use strict';
// Tur 6 #3: bildirim adapter arayüzü, web adapter'ı ve sahte adapter ile planla→iptal→yeniden planla akışı. Sentetik veri.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const N = require('../js/notify.js');
const R = require('../js/reminders.js');
const { createFakeNotifyAdapter } = require('./fake-notify.js');

const NOW = Date.parse('2026-12-15T10:00:00Z');
const HOL = { dates: ['2027-01-01'], years: [2026, 2027], fixed: ['01-01'] };
const data = { debts: [{ id: 'd1', name: 'Örnek kira', amount: 1000, monthly: 1000, recurring: true, day: 20, status: 'active' }], cards: [], payments: [], subscriptions: [] };

test('web adapter: her işlem "desteklenmiyor"; mesaj sabit', async () => {
  const w = N.createWebAdapter();
  assert.equal(w.supported, false);
  assert.equal(await w.getPermission(), 'unsupported');
  assert.equal(await w.requestPermission(), 'unsupported');
  assert.deepEqual(await w.schedule([{ id: 'x' }]), { ok: false, reason: 'unsupported' });
  assert.deepEqual(await w.cancelAll(), { ok: false, reason: 'unsupported' });
  assert.equal(N.UNSUPPORTED_MESSAGE, 'Bildirimler yalnızca mobil uygulamada. Şimdilik takvime ekleyebilirsin.');
});

test('pick: geçerli adapter yoksa web adapter, eksik işlevli nesne kabul edilmez', () => {
  assert.equal(N.pick({}).supported, false);
  assert.equal(N.pick({ BDNotifyAdapter: { schedule() {} } }).supported, false);
  const fake = createFakeNotifyAdapter();
  assert.equal(N.pick({ BDNotifyAdapter: fake }), fake);
});

test('sahte adapter: resync önce hepsini iptal eder, sonra planlar; tekrar çalışınca çoğalma olmaz', async () => {
  const fake = createFakeNotifyAdapter({ permission: 'granted' });
  const list = R.plan({ data, settings: { r3: true, r1: true, r0: true }, now: NOW, holidays: HOL });
  assert.ok(list.length > 0);
  await N.resync(fake, list);
  const first = fake.scheduled;
  await N.resync(fake, R.plan({ data, settings: { r3: true, r1: true, r0: true }, now: NOW, holidays: HOL }));
  assert.deepEqual(fake.log, ['cancelAll', 'schedule:' + list.length, 'cancelAll', 'schedule:' + list.length]);
  assert.deepEqual(fake.scheduled, first);
  assert.equal(new Set(fake.scheduled.map(x => x.id)).size, fake.scheduled.length);
  // Tutar gizli (varsayılan): gövdede TL yok.
  assert.ok(fake.scheduled.every(x => !/TL/.test(x.body)));
});

test('sahte adapter: izin reddedilirse "denied" döner', async () => {
  const fake = createFakeNotifyAdapter({ grant: false });
  assert.equal(await fake.getPermission(), 'prompt');
  assert.equal(await fake.requestPermission(), 'denied');
});
