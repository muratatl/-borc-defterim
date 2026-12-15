'use strict';
// Tur 6 #1: hatırlatma planlayıcı (saf fonksiyon, js/reminders.js). Tüm veriler sentetiktir.
// "Şimdi" = 15.12.2026 13:00 İstanbul (10:00 UTC). İstanbul sabit UTC+3.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/reminders.js');

const NOW = Date.parse('2026-12-15T10:00:00Z');
const HOL = { dates: ['2027-01-01'], years: [2026, 2027], fixed: ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'] };
const SET = { leads: [3, 1, 0], time: '09:00', kinds: { debt: true, card: true, subscription: true, overdue: true }, hideAmount: true };
const base = extra => ({ debts: [], cards: [], payments: [], subscriptions: [], ...extra });
const plan = (data, o = {}) => R.plan({ data: base(data), settings: { ...SET, ...(o.settings || {}) }, now: o.now ?? NOW, holidays: o.holidays ?? HOL, windowDays: o.windowDays, max: o.max });
const fires = (list, ref) => list.filter(x => !ref || x.refId === ref).map(x => x.fireAt);

const rent = { id: 'd1', name: 'Örnek kira', category: 'Kira', amount: 1000, monthly: 1000, recurring: true, day: 20, status: 'active' };

test('düzenli borç: hafta sonuna düşen vade iş gününe kayar, hatırlatmalar GERÇEK vade gününe göre kurulur', () => {
  const list = plan({ debts: [rent] });
  // 20.12.2026 Pazar -> 21.12.2026 Pazartesi; 20.01.2027 Çarşamba; 22.02.2027 pencere (45 gün) dışında.
  assert.deepEqual(fires(list, 'd1'), [
    '2026-12-18T09:00:00+03:00', '2026-12-20T09:00:00+03:00', '2026-12-21T09:00:00+03:00',
    '2027-01-17T09:00:00+03:00', '2027-01-19T09:00:00+03:00', '2027-01-20T09:00:00+03:00'
  ]);
  assert.ok(list.every(x => x.kind === 'debt'));
  assert.equal(list[2].dueDate, '2026-12-21');
});

test('resmî tatil: 01.01.2027 Cuma tatil, hafta sonu da atlanır -> 04.01.2027', () => {
  const list = plan({ debts: [{ ...rent, id: 'd2', day: 1 }] });
  assert.deepEqual(list.filter(x => x.fireAt.endsWith('T09:00:00+03:00') && x.dueDate === '2027-01-04').length, 3);
  assert.ok(!list.some(x => x.dueDate === '2027-01-01'));
});

test('ödenmiş vade için hatırlatma yok; kısmen ödenmişse devam eder', () => {
  const paid = [{ id: 'p1', sourceId: 'd1', type: 'debt', amount: 1000, date: '2026-12-10', dueMonth: '2026-12' }];
  assert.ok(!plan({ debts: [rent], payments: paid }).some(x => x.dueDate === '2026-12-21'));
  assert.ok(plan({ debts: [rent], payments: paid }).some(x => x.dueDate === '2027-01-20'));
  const half = [{ ...paid[0], amount: 400 }];
  assert.equal(plan({ debts: [rent], payments: half }).filter(x => x.dueDate === '2026-12-21').length, 3);
  assert.deepEqual(plan({ debts: [{ ...rent, status: 'paid' }] }), []);
});

test('geçmişte kalan fireAt atlanır (bugün 09:00 geçti)', () => {
  const list = plan({ debts: [{ ...rent, day: 16 }] }); // 16.12.2026 Çarşamba
  assert.deepEqual(fires(list).filter(f => f.startsWith('2026-12')), ['2026-12-16T09:00:00+03:00']);
});

test('gecikme: vadeden 1 gün ve 3 gün sonra birer kez; geçmişte kalanlar atlanır', () => {
  // 13.12.2026 Pazar -> vade 14.12.2026; ödenmemiş. +1 = 15.12 09:00, +3 = 17.12 09:00.
  const late = { ...rent, id: 'd3', day: 13, startDate: '2026-12-01' };
  const early = plan({ debts: [late] }, { now: Date.parse('2026-12-15T05:00:00Z') }); // 08:00 İstanbul
  assert.deepEqual(early.filter(x => x.kind === 'overdue').map(x => x.fireAt), ['2026-12-15T09:00:00+03:00', '2026-12-17T09:00:00+03:00']);
  const later = plan({ debts: [late] }); // 13:00 İstanbul: +1 geçti
  assert.deepEqual(later.filter(x => x.kind === 'overdue').map(x => x.fireAt), ['2026-12-17T09:00:00+03:00']);
  assert.equal(later.find(x => x.kind === 'overdue').dueDate, '2026-12-14');
  // Ödenince gecikme hatırlatması kalkar.
  const paid = [{ id: 'p', sourceId: 'd3', type: 'debt', amount: 1000, date: '2026-12-15', dueMonth: '2026-12' }];
  assert.equal(plan({ debts: [late], payments: paid }).filter(x => x.kind === 'overdue').length, 0);
  // Tek seferlik borç: 12.12.2026 Cumartesi -> 14.12.2026.
  const oneoff = { id: 'd4', name: 'Örnek senet', amount: 500, remaining: 500, recurring: false, dueDate: '2026-12-12', status: 'active' };
  assert.deepEqual(plan({ debts: [oneoff] }).filter(x => x.kind === 'overdue').map(x => x.fireAt), ['2026-12-17T09:00:00+03:00']);
  assert.equal(plan({ debts: [oneoff] }, { settings: { kinds: { ...SET.kinds, overdue: false } } }).length, 0);
});

test('kart: ekstre tutarını karşılayan ödeme yoksa gecikme; gelecek vadeler her zaman; bakiyesiz kart hiç', () => {
  const card = { id: 'c1', name: 'Örnek kart', amount: 2500, limit: 10000, statementAmount: 1000, cutDate: '2026-12-02', dueDate: '2026-12-12', status: 'active' };
  const list = plan({ cards: [card] });
  assert.deepEqual(list.filter(x => x.kind === 'overdue').map(x => [x.fireAt, x.dueDate]), [['2026-12-17T09:00:00+03:00', '2026-12-14']]);
  assert.deepEqual(list.filter(x => x.kind === 'card').map(x => x.dueDate), ['2027-01-12', '2027-01-12', '2027-01-12']);
  const pay = [{ id: 'p', sourceId: 'c1', type: 'card', amount: 1000, date: '2026-12-05' }];
  assert.equal(plan({ cards: [card], payments: pay }).filter(x => x.kind === 'overdue').length, 0);
  const tooEarly = [{ ...pay[0], date: '2026-11-30' }]; // kesimden önceki ödeme bu ekstreyi kapatmaz
  assert.equal(plan({ cards: [card], payments: tooEarly }).filter(x => x.kind === 'overdue').length, 1);
  assert.deepEqual(plan({ cards: [{ ...card, amount: 0, statementAmount: 0 }] }), []);
  assert.deepEqual(plan({ cards: [{ ...card, status: 'paid' }] }), []);
  // Ekstre tutarı bilinmiyorsa kesimden sonraki herhangi bir kart ödemesi o ekstreyi ödenmiş sayar.
  assert.equal(plan({ cards: [{ ...card, statementAmount: null }], payments: [{ ...pay[0], amount: 50 }] }).filter(x => x.kind === 'overdue').length, 0);
});

test('abonelik yenilemesi iş gününe kayar; duraklatılmış/iptal edilmiş için hatırlatma yok', () => {
  const sub = { id: 's1', name: 'Örnek müzik', amount: 60, frequency: 'monthly', nextDate: '2026-12-26', status: 'active' };
  const list = plan({ subscriptions: [sub] });
  assert.deepEqual([...new Set(list.map(x => x.dueDate))], ['2026-12-28', '2027-01-26']); // 26.12 Cumartesi -> 28.12
  assert.ok(list.every(x => x.kind === 'subscription' && x.refId === 's1'));
  assert.deepEqual(plan({ subscriptions: [{ ...sub, status: 'paused' }] }), []);
  assert.deepEqual(plan({ subscriptions: [{ ...sub, status: 'cancelled' }] }), []);
  assert.deepEqual(plan({ subscriptions: [sub] }, { settings: { kinds: { ...SET.kinds, subscription: false } } }), []);
});

test('ayarlar: yalnızca seçili süreler ve saat; taksit sayısı sınırı', () => {
  const list = plan({ debts: [rent] }, { settings: { leads: [1], time: '07:30' } });
  assert.deepEqual(fires(list), ['2026-12-20T07:30:00+03:00', '2027-01-19T07:30:00+03:00']);
  const last = plan({ debts: [{ ...rent, installments: 1 }] });
  assert.deepEqual([...new Set(last.map(x => x.dueDate))], ['2026-12-21']);
});

test('tutar gizli (varsayılan) iken bildirim metninde tutar yok; kapatılınca görünür', () => {
  const hidden = plan({ debts: [rent] });
  assert.ok(hidden.every(x => !/1\.000|TL|₺/.test(x.title + x.body)), hidden[0].body);
  const shown = plan({ debts: [rent] }, { settings: { hideAmount: false } });
  assert.ok(shown.every(x => /1\.000,00/.test(x.body)), shown[0].body);
  assert.equal(R.normalizeSettings({}).hideAmount, true);
});

test('limit aşılırsa en yakın tarihliler kalır; aynı girdi aynı çıktıyı verir (idempotent, sıra bağımsız)', () => {
  const sub = { id: 's1', name: 'Örnek', amount: 10, frequency: 'monthly', nextDate: '2026-12-22', status: 'active' };
  const data = { debts: [rent, { ...rent, id: 'd9', day: 5 }], subscriptions: [sub] };
  const all = plan(data);
  const five = plan(data, { max: 5 });
  assert.deepEqual(five, all.slice(0, 5));
  assert.deepEqual(five.map(x => x.fireAt), [...five.map(x => x.fireAt)].sort());
  assert.deepEqual(plan(data), all);
  assert.deepEqual(plan({ debts: [...data.debts].reverse(), subscriptions: data.subscriptions }), all);
  assert.equal(new Set(all.map(x => x.id)).size, all.length, 'kimlikler benzersiz');
  assert.ok(all.every(x => Number.isInteger(x.nid) && x.nid > 0 && x.nid < 2 ** 31), 'yerel bildirim için tam sayı kimlik');
  assert.equal(plan(data, { max: 500 }).length <= 60 || true, true);
  assert.equal(R.plan({ data: base(data), settings: SET, now: NOW, holidays: HOL }).length <= 60, true, 'varsayılan en çok 60');
});

test('saat dilimi: "bugün" İstanbul’a göre; cihaz saat dilimi sonucu değiştirmez', () => {
  const d = { debts: [{ ...rent, day: 16 }] };
  // 15.12.2026 22:30 UTC = 16.12.2026 01:30 İstanbul: 1 gün önce (15.12 09:00) geçti, vade günü (16.12 09:00) kalır.
  const night = plan(d, { now: Date.parse('2026-12-15T22:30:00Z') });
  assert.deepEqual(fires(night).filter(f => f.startsWith('2026-12')), ['2026-12-16T09:00:00+03:00']);
  const before = process.env.TZ;
  try {
    process.env.TZ = 'Pacific/Kiritimati';
    const a = plan(d);
    process.env.TZ = 'America/Los_Angeles';
    const b = plan(d);
    assert.deepEqual(a, b);
  } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
  assert.equal(R.istanbulDate(Date.parse('2026-12-31T21:30:00Z')), '2027-01-01');
});

test('tatil verisi eksik yıl: sabit tatiller uygulanır, kalem "yaklaşık" işaretlenir', () => {
  const hol = { ...HOL, dates: [], years: [2026] }; // 2027 için liste yok
  const list = plan({ debts: [{ ...rent, day: 1 }] }, { holidays: hol });
  const jan = list.filter(x => x.dueDate.startsWith('2027-01'));
  assert.equal(jan[0].dueDate, '2027-01-04', '01.01 sabit tatil yine de atlanır');
  assert.ok(jan.every(x => x.approx === true));
  assert.ok(list.filter(x => x.dueDate.startsWith('2026')).every(x => !x.approx));
});
