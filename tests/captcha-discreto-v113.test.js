// Regressão v113: Turnstile nunca pode abrir modal/overlay sobre
// o app (print 10/12 "Verifying..." escurecendo a Hoje).
const fs = require('fs'), assert = require('node:assert/strict');
const src = fs.readFileSync(__dirname + '/../js/captcha.js', 'utf8');
assert.match(src, /appearance:\s*'interaction-only'/);
assert.match(src, /execution:\s*'execute'/);
assert.ok(!/rgba\(0,0,0/.test(src), 'backdrop escuro voltou');
assert.ok(!/position:fixed;inset:0/.test(src), 'overlay tela cheia voltou');
// widget nasce no formulário de login visível quando ele existe
assert.match(src, /#screen-auth:not\(\.hidden\) \.auth-form:not\(\.hidden\)/);
console.log('captcha-discreto-v113 ok');
