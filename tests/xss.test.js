'use strict';
// Tur 4 #9 / #36: kötü niyetli içerikli yedek içe aktarılır; hiçbir betik çalışmaz, metin olduğu gibi görünür.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const HIT = 'window.__xss=(window.__xss||0)+1';
const P = {
  img: `<img src=x onerror="${HIT}">`,
  script: `"><script>${HIT}</script>`,
  js: `');${HIT};//`,
  attr: `" autofocus onfocus="${HIT}" x="`,
  amp: 'Ali & Veli <b>kalın değil</b>'
};
const id = k => `${P.js}${k}`; // id'ler de saldırı içerir

const evil = {
  app: 'borc-defterim', schemaVersion: 2,
  debts: [
    { id: id('d1'), name: P.img, category: P.script, note: P.attr, amount: 1000, remaining: 750, recurring: true, monthly: 250, day: 20, installments: 3, status: 'active' },
    { id: id('d2'), name: P.amp, category: P.js, note: P.img, amount: 300, remaining: 300, recurring: false, dueDate: '2026-12-20', status: 'active' }
  ],
  cards: [{ id: id('c1'), name: P.script, note: P.js, limit: 5000, amount: 1200, minimum: 300, cutDate: '2026-12-25', dueDate: '2027-01-04', status: 'active' }],
  payments: [{ id: id('p1'), name: P.amp, note: P.img, amount: 100, date: '2026-12-01', type: 'debt', sourceId: id('d2'), balanceBefore: 400, balanceAfter: 300 }],
  subscriptions: [{ id: id('s1'), name: P.img, category: P.script, amount: 50, frequency: 'monthly', nextDate: '2026-12-22', status: 'active' }],
  expenses: [{ id: id('e1'), name: P.script, category: P.img, method: P.js, note: P.attr, amount: 80, date: '2026-12-10' }],
  snapshots: [],
  settings: { r3: true, r1: true, r0: true, monthlyIncome: 30000, expenseLimits: { [P.img]: 500, [P.js]: 400 } }
};

const TABS = ['overview', 'debts', 'cards', 'subscriptions', 'expenses', 'statement', 'calendar', 'history', 'settings', 'data'];

async function importEvil() {
  const app = await openApp(env, { dialogs: [true], date: '2026-12-15T10:00:00' });
  await app.page.evaluate(() => { window.alert = () => { window.__xss = (window.__xss || 0) + 1; }; });
  await app.page.setInputFiles('#importFile', { name: 'kotu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(evil)) });
  await app.page.waitForFunction(() => data.debts.length === 2);
  return app;
}
const xss = page => page.evaluate(() => window.__xss || 0);

test('#9 kötü niyetli yedek: tüm ekranlarda betik çalışmaz, metin aynen görünür', async () => {
  const app = await importEvil();
  const seen = new Set();
  for (const t of TABS) {
    await app.page.evaluate(tab => switchTab(tab), t);
    await app.page.waitForTimeout(30);
    const text = await app.page.evaluate(() => document.body.innerText);
    for (const [k, v] of Object.entries(P)) if (text.includes(v.trim())) seen.add(k);
    assert.equal(await app.page.$$eval('img[src="x"], script:not([src])', els => els.filter(e => !e.closest('head') && e.textContent.includes('__xss') || e.tagName === 'IMG').length), 0, `${t}: enjekte edilen eleman`);
  }
  assert.deepEqual([...seen].sort(), Object.keys(P).sort(), 'tüm saldırı metinleri düz metin olarak görünmeli');
  assert.equal(await app.page.$$eval('[onclick],[onchange],[onfocus],[onerror],[oninput]', els => els.length), 0, 'satır içi olay özelliği kalmamalı');
  assert.equal(await xss(app.page), 0);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('#9 düğmeler doğru kaydı açar; düzenleme formlarında değerler aynen görünür, betik çalışmaz', async () => {
  const app = await importEvil();
  await app.page.evaluate(() => switchTab('debts'));
  const editBtn = app.page.locator('#debtList [data-action="editDebt"]').first();
  await editBtn.click();
  await app.page.waitForSelector('#modal.show');
  assert.equal(await app.page.inputValue('#recordForm input[name=name]'), P.img);
  assert.equal(await app.page.inputValue('#recordForm input[name=note]'), P.attr);
  await app.page.click('#cancelModal');
  await app.page.evaluate(() => switchTab('expenses'));
  await app.page.locator('#expenseList [data-action="editExpense"]').first().click();
  assert.equal(await app.page.inputValue('#recordForm input[name=name]'), P.script);
  assert.equal(await app.page.inputValue('#recordForm select[name=category]'), P.img);
  await app.page.click('#cancelModal');
  await app.page.evaluate(() => switchTab('cards'));
  await app.page.locator('#cardList [data-action="editCard"]').first().click();
  assert.equal(await app.page.inputValue('#recordForm input[name=name]'), P.script);
  assert.equal(await app.page.inputValue('#recordForm input[name=note]'), P.js);
  await app.page.click('#cancelModal');
  // Ödeme formu (id'de tırnak var)
  await app.page.evaluate(() => switchTab('debts'));
  await app.page.locator('#debtList [data-action="pay"]').first().click();
  await app.page.waitForSelector('#modal.show input[name=amount]');
  assert.match(await app.page.textContent('#modalTitle'), /<img src=x/);
  await app.page.click('#cancelModal');
  assert.equal(await xss(app.page), 0);
  await app.context.close();
});

test('#9 silme ve limit kaldırma tuhaf id/kategori ile doğru kaydı hedefler', async () => {
  const app = await openApp(env, { dialogs: [true, true, true], date: '2026-12-15T10:00:00' });
  await app.page.setInputFiles('#importFile', { name: 'kotu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(evil)) });
  await app.page.waitForFunction(() => data.debts.length === 2);
  await app.page.evaluate(() => switchTab('expenses'));
  await app.page.locator('#expenseLimits [data-action="removeExpenseLimit"]').first().click();
  await app.page.waitForFunction(() => Object.keys(data.settings.expenseLimits).length === 1);
  await app.page.locator('#expenseList [data-action="deleteExpense"]').first().click();
  await app.page.waitForFunction(() => data.expenses.length === 0);
  assert.equal(await xss(app.page), 0);
  await app.context.close();
});

test('#36 silme onayında "&amp;" görünmez, ad olduğu gibi yazılır', async () => {
  const app = await importEvil();
  app.answers.push(false);
  await app.page.evaluate(() => switchTab('history'));
  await app.page.locator('#historyList [data-action="deletePayment"]').first().click();
  await app.page.waitForTimeout(100);
  const msg = app.dialogLog.find(m => /silinsin mi/.test(m));
  assert.ok(msg, app.dialogLog.join('\n'));
  assert.ok(msg.includes(P.amp), msg);
  assert.ok(!msg.includes('&amp;') && !msg.includes('&lt;'), msg);
  await app.context.close();
});

test('#9 borç kapanınca kutlama penceresi adı düz metin gösterir', async () => {
  const app = await importEvil();
  await app.page.evaluate(() => pay('debt', data.debts.find(d => d.name.startsWith('Ali')).id));
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForSelector('.celebrate h2');
  assert.equal(await app.page.textContent('.celebrate h2'), `${P.amp} kapandı!`);
  assert.equal(await xss(app.page), 0);
  await app.context.close();
});

test('#9 ICS dışa aktarma: saldırı içeriği satır/alan enjekte edemez, metin kaçışlı yazılır', async () => {
  const bad = JSON.parse(JSON.stringify(evil));
  bad.debts[0].id = 'x\r\nATTACH:http://kotu.example/\r\nX-Y:1';
  bad.debts[0].name = 'Kira\r\nATTACH:http://kotu.example/;, son';
  const app = await openApp(env, { dialogs: [true], date: '2026-12-15T10:00:00' });
  await app.page.setInputFiles('#importFile', { name: 'kotu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await app.page.waitForFunction(() => data.debts.length === 2);
  const [dl] = await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportCalendarICS())]);
  const text = require('fs').readFileSync(await dl.path(), 'utf8');
  const unfolded = text.replace(/\r\n /g, '');
  const lines = unfolded.split('\r\n');
  assert.ok(!lines.some(l => /^ATTACH|^X-Y/.test(l)), 'enjekte edilmiş ICS satırı olmamalı');
  for (const l of lines) assert.match(l, /^([A-Z-]+[;:]|$)/, 'her satır bir ICS özelliği olmalı: ' + l);
  assert.ok(unfolded.includes('SUMMARY:Kira\\nATTACH:http://kotu.example/\\;\\, son · Son ödeme'));
  assert.ok(unfolded.includes('SUMMARY:<img src=x onerror="window.__xss=(window.__xss||0)+1"> · Son ödeme'));
  await app.context.close();
});

test('#9 ekstre ekranı: dosyadan gelen işlem ve kart adları düz metin gösterilir; seçim/kategori değişikliği çalışır', async () => {
  const app = await importEvil();
  await app.page.evaluate(p => {
    switchTab('statement');
    stmtOpenEditor({ header: { bank: p.script, last4: '1234', total: 100, cardTarget: 'none' }, rows: [stmtNewRow({ name: p.img, amount: 10, date: '2026-12-01', category: p.script, installment: { current: 1, total: 3 } }), stmtNewRow({ name: p.attr, amount: 20, date: '2026-12-02', category: 'Diğer', selected: false })], meta: { name: p.script, last4: '1234', statementAmount: 100, limit: 5000, availableLimit: 1000, minimum: null, spendAmount: null, feeTotal: null, dueDate: '', cutDate: '', nextCutDate: '' }, source: 'pdf', parse: { confidence: { level: 'low', reasons: [p.script], unparsed: 1 }, unparsed: [p.img + p.attr], bankSupported: false, bankName: '' } });
  }, P);
  const values = await app.page.$$eval('#statementRows [data-stmt-field="name"]', els => els.map(e => e.value));
  assert.deepEqual(values, [P.img, P.attr]);
  assert.equal(await app.page.inputValue('[data-stmt-h="bank"]'), P.script);
  const text = await app.page.textContent('#statementResults');
  assert.ok(text.includes(P.script) && text.includes(P.img), 'güven nedenleri, tanınamayan satırlar ve kart adı düz metin');
  assert.equal(await app.page.$$eval('#statementResults img, #statementResults script', els => els.length), 0);
  await app.page.locator('#statementRows [data-stmt-select]').nth(1).check();
  assert.equal(await app.page.evaluate(() => statementRows[1].selected), true);
  await app.page.locator('#statementRows [data-stmt-category]').nth(1).selectOption('Ulaşım');
  assert.equal(await app.page.evaluate(() => statementRows[1].category), 'Ulaşım');
  assert.equal(await xss(app.page), 0);
  await app.context.close();
});
