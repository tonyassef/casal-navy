// v122: login legível sobre a foto do casal (print do dono 10/12)
const fs=require('fs');const assert=require('assert');
const css=fs.readFileSync('css/style.css','utf8');
const html=fs.readFileSync('index.html','utf8');
assert.ok(html.includes('class="auth-card"'),'sem cartão atrás do formulário');
assert.match(css,/#screen-auth::before[^}]*rgba\(7,21,36,\.78\)/,'véu marinho fraco');
assert.match(css,/\.auth-card\{[^}]*background:rgba\(7,21,36,\.72\)/,'cartão translúcido escuro ausente');
assert.match(css,/#screen-auth \.brand p\{[^}]*color:#ffd97a/,'frase sem dourado legível');
assert.match(css,/#screen-auth \.hint\{color:#eaf5fd;}/,'hint ilegível');
assert.match(css,/#screen-auth \.brand h1\{color:#f2b632/,'nome Casal Navy sem dourado');
console.log('login-legivel-v122 ok');
