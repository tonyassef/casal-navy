// push-core.js — frases motivacionais Navy das notificações (v118).
// Ordem do dono 10/12: push em tom de marinha/PRT, casal treinando
// junto, português, curto, rotação sem repetir seguida.
// MESMO banco do Expo (src/lib/core/notifications.ts) e da edge
// send-push — 1:1 nos três lugares. Sem DOM e sem rede:
// window.PushCore (web) e module.exports (testes).
// NOTA: o web não agenda lembrete da manhã local (PWA não agenda
// push futuro sozinho); o banco da manhã aqui é a fonte 1:1 pro
// push matinal do servidor quando a edge send-morning-push existir
// — hoje quem agenda a manhã é o app (Expo), com este mesmo banco.
(function (global) {
  'use strict';

  var MORNING_MESSAGES_PT = [
    { t: "⚓ Bom dia, Marines!", b: "Temos uma nova missão a bordo pra hoje: treino + fechamento PRT. Hooyah!" },
    { t: "💪 Hooyah! Dia de treino", b: "Disciplina de Warrior, coração de casal: bora remar juntos." },
    { t: "🔥 Levanta, Navy SEALs!", b: "O PRT não se passa sozinho — um apoia o outro, série a série." },
    { t: "🏋️ Treino de hoje a bordo", b: "Plano pronto, âncoras levantadas. É só aparecer e remar." },
    { t: "⏰ Hora da missão!", b: "Flexão, prancha e corrida te esperam no fechamento. Sem enrolar, Marine." },
    { t: "🎯 Rumo aos 60 pontos", b: "Cada série de hoje empurra o navio pra meta do PRT." },
    { t: "🚀 Bom dia! Mar calmo não faz marinheiro", b: "Treino feito hoje, orgulho a dois amanhã." },
    { t: "💥 Sem desculpa, Sailor!", b: "O sofá não passa no PRT. Bora pra academia, juntos." },
    { t: "🌟 Bravo Zulu antecipado", b: "Quem treina hoje merece o elogio da frota inteira." },
    { t: "🦁 Warriors, espírito de equipe: ON", b: "Um casal, uma tripulação, uma missão: evoluir todo dia." },
    { t: "📈 Um ponto de cada vez", b: "Flexões de hoje viram pontos no dia da prova. Rema!" },
    { t: "⚡ Energia de convés!", b: "Começa o dia com treino feito e o resto vira maré a favor." },
    { t: "🏆 Sailor treina todo dia", b: "Não precisa ser perfeito, precisa estar a bordo. Vai!" },
    { t: "⚓ Anchors Aweigh! Novo dia, nova missão", b: "Âncora levantada: treino + fechamento PRT, lado a lado." },
    { t: "💎 Semper Fortis: disciplina é o leme", b: "Quem segura o rumo todo dia chega no porto dos 60 pontos." },
    { t: "🔥🔥 Hooyah, casal!", b: "Recorde não quebra sozinho — bora quebrar juntos hoje." }
  ];
  var MORNING_SPECIALS_PT = {
    1: [
      { t: "🗓️ Segunda: içar as velas", b: "Semana nova, missão nova. Quem treina na segunda comanda a frota." },
      { t: "⚓ Segunda-feira a bordo!", b: "O treino de hoje define o rumo da semana. Hooyah, Marines!" }
    ],
    5: [
      { t: "🎉 Sexta: fechar a semana a bordo", b: "Treino feito, consciência limpa, Bravo Zulu pra vocês dois." },
      { t: "🔥 Sextou, Sailors!", b: "Antes do porto de descanso: missão de hoje cumprida juntos." }
    ]
  };
  var CHECKIN_PHRASES = ["{name} chegou na academia! Hooyah, Marine — bora treinar juntos 🔥", "{name} já está a bordo! Âncora levantada, missão de hoje começou ⚓", "{name} entrou no convés! Tripulação completa, hora de remar 💪", "{name} chegou! Um já está na missão — falta você, Sailor 🎯"];
  var CHECKOUT_PHRASES = ["{name} saiu da academia! Bravo Zulu, missão cumprida 🏆", "{name} encerrou a missão de hoje. Orgulho da tripulação! ⚓", "{name} voltou pro porto. Treino pago, Bravo Zulu! 🌟", "{name} fechou o dia a bordo. Amanhã tem mais, Marine 🔥"];

  function hashStr(s) {
    var h = 0; s = String(s || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function dayOfYear(y, m, d) {
    var start = Date.UTC(y, 0, 1), cur = Date.UTC(y, m - 1, d);
    return Math.round((cur - start) / 86400000) + 1;
  }
  // Mesma escolha do Expo: especial seg/sex por (floor(doy/7)+hash),
  // geral por (doy+hash) — dias seguidos nunca repetem a frase.
  function pickMorningMessage(parts, userId) {
    var doy = dayOfYear(parts.y, parts.m, parts.d);
    var dow = new Date(Date.UTC(parts.y, parts.m - 1, parts.d)).getUTCDay();
    var hash = hashStr(userId);
    var specials = MORNING_SPECIALS_PT[dow];
    if (specials && specials.length) {
      return specials[(Math.floor(doy / 7) + hash) % specials.length];
    }
    return MORNING_MESSAGES_PT[(doy + hash) % MORNING_MESSAGES_PT.length];
  }
  // Check-in/out: gira por dia+usuário (sem repetir em dias seguidos).
  function pickCrewPhrase(isOut, name, parts, userId) {
    var bank = isOut ? CHECKOUT_PHRASES : CHECKIN_PHRASES;
    var doy = dayOfYear(parts.y, parts.m, parts.d);
    var phrase = bank[(doy + hashStr(userId)) % bank.length];
    return phrase.replace('{name}', String(name || 'Seu amor'));
  }

  var PushCore = {
    MORNING_MESSAGES_PT: MORNING_MESSAGES_PT,
    MORNING_SPECIALS_PT: MORNING_SPECIALS_PT,
    CHECKIN_PHRASES: CHECKIN_PHRASES,
    CHECKOUT_PHRASES: CHECKOUT_PHRASES,
    hashStr: hashStr, dayOfYear: dayOfYear,
    pickMorningMessage: pickMorningMessage,
    pickCrewPhrase: pickCrewPhrase
  };
  global.PushCore = PushCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = PushCore;
})(typeof window !== 'undefined' ? window : globalThis);
