'use strict';
// Ekstre turu: şema sürüm 3 – ekstre (statements) koleksiyonu, harcamada iade/ekstre bağı/taksit, kartta yalnızca son 4 hane.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/schema.js');

test('şema sürümü 3 ve statements koleksiyonu tanınıyor', () => {
  assert.equal(S.SCHEMA_VERSION, 3);
  assert.ok(S.COLLECTIONS.includes('statements'));
  assert.deepEqual(S.validateData({}).data.statements, []);
});

test('geçerli ekstre kaydı geçer; yeni alanların hepsi isteğe bağlı', () => {
  const st = { id: 'st1', cardId: 'c1', bank: 'Örnek Banka', last4: '1234', cutDate: '2026-12-05', dueDate: '2026-12-15', total: 1520.4, minimum: 304.08, source: 'manual' };
  const r = S.validateData({ statements: [st, { id: 'st2' }] });
  assert.deepEqual(r.invalid, []);
  assert.equal(r.data.statements.length, 2);
});

test('geçersiz ekstre alanları reddedilir', () => {
  const r = S.validateData({ statements: [{ id: 'a', last4: '12345' }, { id: 'b', cutDate: '2026-02-30' }, { id: 'c', source: 'uydurma' }, { id: 'd', minimum: -1 }, { last4: '1234' }] });
  assert.equal(r.data.statements.length, 0);
  assert.equal(r.invalid.length, 5);
});

test('harcamada iade, ekstre bağı ve taksit alanları isteğe bağlı ve doğrulanır', () => {
  const ok = { id: 'e1', name: 'İade', amount: 50, date: '2026-12-01', refund: true, statementId: 'st1', installment: { current: 2, total: 6 } };
  const r = S.validateData({ expenses: [ok, { id: 'e2', name: 'X', amount: 1, date: '2026-12-01', installment: { current: null, total: 3 } }, { id: 'e2b', name: 'X', amount: 1, date: '2026-12-01', installment: {} }, { id: 'e3', name: 'X', amount: 1, date: '2026-12-01', refund: 'evet' }, { id: 'e4', name: 'X', amount: 1, date: '2026-12-01', installment: { current: 7, total: 6 } }] });
  assert.deepEqual(r.data.expenses.map(e => e.id), ['e1', 'e2']);
  assert.deepEqual(r.invalid.map(x => x.record.id), ['e2b', 'e3', 'e4']);
});

test('eski sürüm (2) veri göçü: kart numarası yalnızca son 4 haneye iner, diğer alanlar korunur', () => {
  const v2 = { app: 'borc-defterim', schemaVersion: 2, cards: [{ id: 'c1', name: 'Kart • 1234', cardNo: '5555 66** **** 1234' }, { id: 'c2', name: 'K2', cardNo: '' }, { id: 'c3', name: 'K3' }], debts: [], expenses: [{ id: 'e1', name: 'M', amount: 5, date: '2026-12-01' }] };
  const m = S.migrate(v2);
  assert.equal(m.from, 2);
  assert.equal(m.data.schemaVersion, 3);
  assert.equal(m.data.cards[0].last4, '1234');
  assert.equal(m.data.cards[0].cardNo, undefined);
  assert.equal(m.data.cards[1].last4, undefined);
  assert.equal(m.data.cards[1].cardNo, undefined);
  assert.deepEqual(m.data.statements, []);
  assert.equal(m.report.maskedCardNumbers, 1);
  assert.equal(v2.cards[0].cardNo, '5555 66** **** 1234', 'girdi değiştirilmemeli');
  assert.deepEqual(S.validateData(m.data).invalid, []);
});

test('sürüm 1 veri iki göçten de geçer', () => {
  const m = S.migrate({ cards: [{ id: 'c1', name: 'K', cardNo: '4444333322221111' }], expenses: [{ id: 'e1', name: 'M', amount: 5, date: '2026-12-01', category: 'Yemek' }] });
  assert.equal(m.from, 1);
  assert.equal(m.data.cards[0].last4, '1111');
  assert.equal(m.data.expenses[0].category, 'Yeme-içme');
});

test('kartta tam numara saklanmaz: son 4 hane dışındaki last4 reddedilir', () => {
  const r = S.validateData({ cards: [{ id: 'c1', name: 'K', last4: '4444333322221111' }] });
  assert.equal(r.invalid.length, 1);
});
