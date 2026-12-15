'use strict';
// index.html içindeki satır içi <script> bloklarının SHA-256 özetlerini hesaplar ve CSP <meta> etiketini günceller.
// Kullanım: node scripts/csp.js          -> index.html'i günceller
//           node scripts/csp.js --check  -> yalnızca denetler (uyuşmazlıkta çıkış kodu 1)
// index.html'deki satır içi JS her değiştiğinde çalıştırılmalı; testler (tests/csp.test.js) unutulursa başarısız olur.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'index.html');
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
const SUPABASE_API = 'https://fujcbmfindlknuqiclja.supabase.co';

function inlineScripts(html) {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
}
function hashes(html) {
  return inlineScripts(html).map(code => `'sha256-${crypto.createHash('sha256').update(code, 'utf8').digest('base64')}'`);
}
function policy(html) {
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes(html).join(' ')} ${SUPABASE_JS}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${SUPABASE_API}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ');
}
const META_RE = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/;

module.exports = { policy, hashes, inlineScripts, META_RE };

if (require.main === module) {
  const html = fs.readFileSync(FILE, 'utf8');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy(html)}">`;
  const current = (html.match(META_RE) || [])[0];
  if (process.argv.includes('--check')) {
    if (current !== meta) { console.error('CSP güncel değil: node scripts/csp.js çalıştır.'); process.exit(1); }
    console.log('CSP güncel.');
  } else {
    const next = current ? html.replace(META_RE, meta) : html.replace(/<meta charset="[^"]*">/i, m => `${m}\n${meta}`);
    if (next === html && !current) throw new Error('charset meta etiketi bulunamadı');
    fs.writeFileSync(FILE, next);
    console.log(current === meta ? 'CSP zaten güncel.' : 'CSP güncellendi.');
  }
}
