// Regressão v109: Eliza presa em versão velha sem aba Conta.
// Instalação do SW nunca pode ser abortada por precache, shell
// é network-first e as versões batem (SW × app × CSS).
const fs = require('fs'), assert = require('node:assert/strict');
const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');

const cache = sw.match(/const CACHE = 'casal-navy-(v\d+)'/)[1];
assert.equal(app.match(/APP_VERSION = '(v\d+)'/)[1], cache, 'APP_VERSION != CACHE do SW');
assert.ok(html.includes('css/style.css?v=' + cache.slice(1)), 'CSS sem versão no index');

// skipWaiting fora de qualquer espera de precache e sem abort
assert.match(sw, /addEventListener\('install'[\s\S]*?self\.skipWaiting\(\);/);
assert.ok(!sw.includes('ESSENTIAL'), 'precache essencial abortando instalação voltou');
assert.ok(!/throw new Error\('precache/.test(sw));
// precache leve: nada de jpg/png grande/áudio travando instalação
const assets = sw.match(/const ASSETS = \[[\s\S]*?\];/)[0];
assert.ok(!/\.jpg|\.mp3|body2_/.test(assets), 'precache pesado voltou: ' + assets);
// shell network-first, resto cache-first
assert.match(sw, /isShell[\s\S]*?fetch\(e\.request\)/);
assert.match(sw, /caches\.match\(e\.request\)/);
// checagem de atualização também no retorno do PWA (pageshow)
assert.match(app, /addEventListener\('pageshow'/);
console.log('sw-update-v109 ok');
