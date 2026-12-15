'use strict';
// Tur 6 #4: ICS etkinliklerine ayarlardaki sürelere ve saate göre VALARM; "tutarı gösterme" ayarına uyulur. Sentetik veri.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DATE = '2026-12-15T07:00:00Z';
const records = {
  debts: [{ id: 'd1', name: 'Örnek kira', category: 'Kira', amount: 1000, monthly: 1000, recurring: true, day: 20, installments: 1, status: 'active' }],
  cards: [{ id: 'c1', name: 'Örnek kart', limit: 1000, availableLimit: 500, cutDate: '2026-12-20', dueDate: '2026-12-30', status: 'active' }],
  subscriptions: [{ id: 's1', name: 'Örnek müzik', amount: 60, frequency: 'annual', nextDate: '2026-12-28', category: 'Eğlence', status: 'active' }]
};
async function ics(settings) {
  const seed = baseData({ ...records, settings: { ...baseData().settings, ...settings } });
  const app = await openApp(env, { seed, date: DATE });
  const [dl] = await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportCalendarICS())]);
  const raw = require('fs').readFileSync(await dl.path(), 'utf8');
  await app.context.close();
  return raw;
}
// Satır katlamasını açıp VEVENT'leri SUMMARY'ye göre ayırır.
function events(raw) {
  const lines = raw.replace(/\r\n /g, '').split('\r\n');
  const out = {}; let cur = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = [];
    else if (l === 'END:VEVENT') { out[cur.find(x => x.startsWith('SUMMARY:')).slice(8)] = cur; cur = null; }
    else if (cur) cur.push(l);
  }
  return out;
}
const alarms = ev => { const res = []; let a = null; for (const l of ev) { if (l === 'BEGIN:VALARM') a = []; else if (l === 'END:VALARM') { res.push(a); a = null; } else if (a) a.push(l); } return res; };
const triggers = ev => alarms(ev).map(a => a.find(l => l.startsWith('TRIGGER')));

test('varsayılan: 3 gün, 1 gün, vade günü saat 09:00 alarmları; biçim RFC 5545', async () => {
  const raw = await ics({});
  assert.ok(raw.endsWith('\r\n') && !/[^\r]\n/.test(raw), 'CRLF satır sonları');
  assert.ok(raw.split('\r\n').every(l => Buffer.byteLength(l) <= 75), '75 bayt katlama');
  const ev = events(raw);
  const debt = ev['Örnek kira · Son ödeme'];
  assert.ok(debt.includes('DTSTART;VALUE=DATE:20261221'), 'iş gününe kaymış gerçek vade');
  // Tüm gün etkinliği gece yarısı başlar: 3 gün önce 09:00 = -2 gün 15 saat; 1 gün önce 09:00 = -15 saat; vade günü 09:00 = +9 saat.
  assert.deepEqual(triggers(debt), ['TRIGGER;RELATED=START:-P2DT15H', 'TRIGGER;RELATED=START:-PT15H', 'TRIGGER;RELATED=START:PT9H']);
  for (const a of alarms(debt)) {
    assert.ok(a.includes('ACTION:DISPLAY'));
    assert.ok(a.some(l => /^DESCRIPTION:.+/.test(l)));
  }
  assert.equal(alarms(ev['Örnek kart · Son ödeme']).length, 3);
  assert.equal(alarms(ev['Örnek müzik · Son ödeme']).length, 3);
  assert.equal(alarms(ev['Örnek kart · Ekstre kesim']).length, 0, 'kesim tarihine alarm yok');
});

test('tutarı gösterme AÇIK (varsayılan): etkinlik ve alarm metinlerinde tutar yok', async () => {
  const raw = (await ics({})).replace(/\r\n /g, '');
  const leak = raw.split('\r\n').filter(l => /TL|₺|1\.000|\b60,00/.test(l));
  assert.deepEqual(leak, []);
});

test('tutarı gösterme KAPALI: açıklama ve alarmda tutar görünür', async () => {
  const ev = events(await ics({ reminders: { hideAmount: false } }));
  const debt = ev['Örnek kira · Son ödeme'];
  assert.ok(debt.some(l => l.startsWith('DESCRIPTION:') && l.includes('1.000\\,00')));
  assert.ok(alarms(debt).every(a => a.some(l => l.startsWith('DESCRIPTION:') && l.includes('1.000\\,00'))));
});

test('seçili süre ve saat: yalnızca 1 gün önce, 20:30', async () => {
  const ev = events(await ics({ r3: false, r1: true, r0: false, reminders: { time: '20:30' } }));
  // 1 gün önce 20:30 = gece yarısından 3 saat 30 dakika önce.
  assert.deepEqual(triggers(ev['Örnek kira · Son ödeme']), ['TRIGGER;RELATED=START:-PT3H30M']);
  const ev2 = events(await ics({ r3: true, r1: false, r0: true, reminders: { time: '00:00' } }));
  assert.deepEqual(triggers(ev2['Örnek kira · Son ödeme']), ['TRIGGER;RELATED=START:-P3D', 'TRIGGER;RELATED=START:PT0S']);
});

test('kapalı türlere alarm eklenmez, etkinlik yine takvimde kalır', async () => {
  const ev = events(await ics({ reminders: { kinds: { debt: true, card: false, subscription: false, overdue: true } } }));
  assert.equal(alarms(ev['Örnek kira · Son ödeme']).length, 3);
  assert.equal(alarms(ev['Örnek kart · Son ödeme']).length, 0);
  assert.equal(alarms(ev['Örnek müzik · Son ödeme']).length, 0);
});
