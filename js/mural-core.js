// mural-core.js — Lógica pura do Mural de post-its (v105).
// Sem DOM e sem rede: window.MuralCore (web) e module.exports (testes).
// Regras: até 120 letras, 1 foto opcional, não expira (12 visíveis,
// mais antigo -> Arquivo), reação só emoji (um por pessoa, na coluna
// jsonb reactions {userId: emoji}), esconder é só pra si.
(function (global) {
  'use strict';

  var MAX_TEXT = 120;
  var VISIBLE = 12;

  function cleanText(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  }
  // { ok, text, error } — texto vazio só vale com foto.
  function validatePost(text, hasPhoto) {
    var t = String(text == null ? '' : text).trim();
    if (t.length > MAX_TEXT) {
      return { ok: false, text: t, error: 'Post-it tem no máximo ' + MAX_TEXT + ' letras (o seu tem ' + t.length + ').' };
    }
    if (!t && !hasPhoto) {
      return { ok: false, text: t, error: 'Escreve alguma coisa ou anexa uma foto 📌' };
    }
    return { ok: true, text: t, error: null };
  }
  // Cola um texto maior (ex.: mensagem do chat) como post-it: corta
  // numa palavra inteira e marca com reticências, nunca estoura 120.
  function toPostItText(text) {
    var t = cleanText(text);
    if (t.length <= MAX_TEXT) return t;
    var cut = t.slice(0, MAX_TEXT - 1);
    var sp = cut.lastIndexOf(' ');
    if (sp > MAX_TEXT * 0.6) cut = cut.slice(0, sp);
    return cut.trim() + '…';
  }

  // Mensagem do Chat -> post-it: a do parceiro leva a autoria na
  // frente (quem cola é quem fixa, mas a frase é de quem escreveu).
  function noteToPostIt(text, authorName, mine) {
    var t = cleanText(text);
    if (!t) return '';
    if (mine || !authorName) return toPostItText(t);
    return toPostItText(authorName + ': \u201c' + t + '\u201d');
  }
  // Já está no Mural? (mesmo texto de post-it) — não duplica.
  function alreadyOnMural(posts, text) {
    var t = cleanText(text);
    return (posts || []).some(function (p) { return cleanText(p.text) === t; });
  }

  function byNewest(posts) {
    return (posts || []).slice().sort(function (a, b) {
      return new Date(b.created_at) - new Date(a.created_at);
    });
  }
  // Escondidos somem só pra quem escondeu (lista pessoal de ids).
  function visibleFor(posts, hiddenIds) {
    var hidden = {};
    (hiddenIds || []).forEach(function (id) { hidden[String(id)] = true; });
    return byNewest(posts).filter(function (p) { return !hidden[String(p.id)]; });
  }
  // 12 visíveis no mural; o resto, Arquivo recolhido (nada expira).
  function split(posts, hiddenIds) {
    var all = visibleFor(posts, hiddenIds);
    return { visible: all.slice(0, VISIBLE), archive: all.slice(VISIBLE) };
  }

  // Reação: um emoji por pessoa; tocar no mesmo remove, outro troca.
  function toggleReaction(reactions, userId, emoji) {
    var out = {};
    Object.keys(reactions || {}).forEach(function (k) { out[k] = reactions[k]; });
    var uid = String(userId);
    if (out[uid] === emoji) delete out[uid];
    else out[uid] = emoji;
    return out;
  }
  function reactionList(reactions) {
    return Object.keys(reactions || {}).map(function (uid) {
      return { userId: uid, emoji: reactions[uid] };
    }).filter(function (r) { return !!r.emoji; });
  }

  // Post-it do dia no check-in da aba Hoje: rodízio determinístico —
  // mesmo dia, mesmo post-it nos dois aparelhos, sem sorteio nem servidor.
  function dailyPick(posts, dateISO, hiddenIds) {
    var pool = split(posts, hiddenIds).visible;
    if (!pool.length) return null;
    var s = String(dateISO || '');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
    return pool[h % pool.length];
  }

  var MuralCore = {
    MAX_TEXT: MAX_TEXT, VISIBLE: VISIBLE,
    cleanText: cleanText, validatePost: validatePost, toPostItText: toPostItText,
    noteToPostIt: noteToPostIt, alreadyOnMural: alreadyOnMural,
    byNewest: byNewest, visibleFor: visibleFor, split: split,
    toggleReaction: toggleReaction, reactionList: reactionList,
    dailyPick: dailyPick,
  };
  global.MuralCore = MuralCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = MuralCore;
})(typeof window !== 'undefined' ? window : globalThis);
