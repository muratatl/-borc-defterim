'use strict';
// Tur 5 temizlik #34: ölü kod. Bulut kaldırıldıktan sonra artakalan yardımcılar ve kullanılmayan CSS kuralları kalmaz;
// index.html'deki her fonksiyon en az bir yerden çağrılır.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const body = html.slice(html.indexOf('</style>'));

test('#34 index.html içinde hiç çağrılmayan fonksiyon yok', () => {
  const names = [...new Set([...html.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]))];
  const unused = names.filter(n => (html.match(new RegExp(`(?<![\\w$])${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')) || []).length < 2);
  assert.deepEqual(unused, []);
});

test('#34 bulut sonrası artakalanlar ve kullanılmayan CSS sınıfları kaldırıldı', () => {
  for (const n of ['acceptExternal', 'setSyncStatus', 'updateSyncLabel']) assert.ok(!html.includes(n), n);
  const classes = new Set([...css.replace(/url\([^)]*\)|\d+\.\d+/g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
  const unusedCss = [...classes].filter(c => !new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(body));
  assert.deepEqual(unusedCss, []);
  assert.match(body, /id="syncStatus">Veriler yalnızca bu cihazda saklanır; hiçbir sunucuya gönderilmez\. Düzenli olarak yedek indir\.</);
});
