'use strict';
// Saf birim testleri: kayıt doğrulayıcı (#8) ve sürüm göçleri (#18). Tarayıcı gerekmez.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/schema.js');

const debt = (x = {}) => ({ id: 'd1', name: 'Kredi', amount: 1000, remaining: 500, recurring: false, status: 'active', ...x });

test('geçerli veri olduğu gibi geçer', () => {
  const r = S.validateData({ debts: [debt()], cards: [{ id: 'c1', name: 'Kart', amount: null, limit: 1000 }], payments: [{ id: 'p1', name: 'Kredi', amount: 100, date: '2026-12-01', type: 'debt', sourceId: 'd1' }], subscriptions: [{ id: 's1', name: 'Video', amount: 99.9, frequency: 'monthly', nextDate: '2026-12-15', status: 'active' }], expenses: [{ id: 'e1', name: 'Market', amount: 50, date: '2026-12-02', category: 'Market' }], snapshots: [{ month: '2026-12', total: 500 }] });
  assert.equal(r.invalid.length, 0);
  assert.equal(r.data.debts.length, 1);
  assert.equal(r.data.cards[0].amount, null);
});

test('adı olmayan, negatif ya da sonsuz tutarlı kayıtlar atlanır ve gerekçesiyle raporlanır', () => {
  const r = S.validateData({ debts: [debt({ name: undefined }), debt({ id: 'd2', amount: -5 }), debt({ id: 'd3', remaining: Infinity }), debt({ id: 'd4' })], expenses: [{ id: 'e1', name: 'X', amount: 10, date: '2026-13-40' }] });
  assert.deepEqual(r.data.debts.map(d => d.id), ['d4']);
  assert.equal(r.invalid.length, 4);
  assert.deepEqual(r.invalid.map(x => x.collection), ['debts', 'debts', 'debts', 'expenses']);
  assert.ok(r.invalid.every(x => x.errors.length > 0 && x.record));
});

test('sayı içeren metin alanları sayıya çevrilir, kayıt kaybolmaz', () => {
  const r = S.validateData({ debts: [debt({ amount: '1500', remaining: '1250.5' })] });
  assert.equal(r.invalid.length, 0);
  assert.equal(r.data.debts[0].amount, 1500);
  assert.equal(r.data.debts[0].remaining, 1250.5);
});

test('dizi olmayan koleksiyon atlanır ve raporlanır, diğerleri korunur', () => {
  const r = S.validateData({ debts: { a: 1 }, expenses: [{ id: 'e1', name: 'X', amount: 1, date: '2026-01-01' }] });
  assert.deepEqual(r.data.debts, []);
  assert.equal(r.data.expenses.length, 1);
  assert.equal(r.invalid.length, 1);
  assert.equal(r.invalid[0].collection, 'debts');
});

test('nesne olmayan girdi boş veri döner, çökmez', () => {
  for (const x of [null, 42, 'x', []]) assert.deepEqual(S.validateData(x).data.debts, []);
});

test('v1 -> v2: eski kategori adları ve bütçe limitleri taşınır, aynı kategoride limitler toplanır', () => {
  const v1 = { debts: [], cards: [], payments: [], expenses: [
    { id: 'e1', name: 'a', amount: 1, date: '2026-01-01', category: 'Yemek' }, { id: 'e2', name: 'b', amount: 1, date: '2026-01-01', category: 'Ev' },
    { id: 'e3', name: 'c', amount: 1, date: '2026-01-01', category: 'Alışveriş' }, { id: 'e4', name: 'd', amount: 1, date: '2026-01-01', category: 'Kişisel' },
    { id: 'e5', name: 'e', amount: 1, date: '2026-01-01', category: 'Market' }],
    settings: { expenseLimits: { Yemek: 500, 'Yeme-içme': 300, Ev: 1000, Market: 2000 } } };
  const r = S.migrate(v1);
  assert.equal(r.from, 1); assert.equal(r.to, S.SCHEMA_VERSION);
  assert.deepEqual(r.data.expenses.map(e => e.category), ['Yeme-içme', 'Ev ve faturalar', 'Online alışveriş', 'Kişisel bakım', 'Market']);
  assert.deepEqual(r.data.settings.expenseLimits, { 'Yeme-içme': 800, 'Ev ve faturalar': 1000, Market: 2000 });
  assert.equal(r.data.schemaVersion, S.SCHEMA_VERSION);
  assert.equal(r.data.app, S.APP_ID);
  assert.equal(r.report.renamedExpenses, 4);
  assert.equal(v1.expenses[0].category, 'Yemek', 'girdi nesnesi değiştirilmemeli');
});

test('v1 -> v2: yanlışlıkla kapanmış olabilecek süresiz kayıtlar yalnızca tespit edilir, değiştirilmez', () => {
  const closedRent = { id: 'k1', name: 'Kira', category: 'Kira', amount: 5000, remaining: 0, recurring: true, monthly: 5000, day: 5, installments: 0, status: 'paid' };
  const v1 = { debts: [closedRent, { ...closedRent, id: 'k2' }, { ...closedRent, id: 'k3', status: 'active', remaining: 5000 }, { ...closedRent, id: 'k4', recurring: false }],
    payments: [{ id: 'p1', name: 'Kira', amount: 5000, date: '2026-10-05', type: 'debt', sourceId: 'k1' }, { id: 'p2', name: 'Kira', amount: 5000, date: '2026-10-05', sourceId: 'k4' }], cards: [] };
  const r = S.migrate(v1);
  assert.deepEqual(r.report.reopenCandidates, ['k1']);
  assert.deepEqual(r.data.migrationReview.reopenCandidates, ['k1']);
  assert.deepEqual(r.data.debts[0], closedRent);
});

test('güncel sürümdeki veriye göç uygulanmaz; daha yeni sürüm reddedilir', () => {
  const cur = { schemaVersion: S.SCHEMA_VERSION, app: S.APP_ID, debts: [], expenses: [{ id: 'e', name: 'x', amount: 1, date: '2026-01-01', category: 'Yemek' }] };
  const r = S.migrate(cur);
  assert.equal(r.from, S.SCHEMA_VERSION);
  assert.equal(r.data.expenses[0].category, 'Yemek');
  assert.throws(() => S.migrate({ schemaVersion: S.SCHEMA_VERSION + 1 }), /daha yeni/);
});

test('başka uygulamaya ait dosya tanınır', () => {
  assert.equal(S.looksLikeBackup({ app: 'baska-uygulama', debts: [] }), false);
  assert.equal(S.looksLikeBackup({}), false);
  assert.equal(S.looksLikeBackup({ debts: [] }), true);
  assert.equal(S.looksLikeBackup({ app: S.APP_ID }), true);
});
