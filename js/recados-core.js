// recados-core.js — Lógica pura da conversa de Recados (Frente 2, v97).
// Sem DOM e sem rede: window.RecadosCore (web) e module.exports (testes).
//
// Persistência SEM migração: couple_notes não tem coluna jsonb, então os
// metadados novos (lacrado, conquista) viajam num marcador no fim/início
// da própria mensagem: [[CN2:{...json...}]] — recado comum continua texto
// puro, igual ao de sempre, e o app antigo lê o texto humano normalmente.
// No lacrado o texto vai codificado (base64 do UTF-8): nem o push, nem o
// app antigo, nem uma olhada rápida no banco mostram o conteúdo antes da
// hora. É um lacre de experiência, NÃO criptografia — quem tem acesso ao
// banco consegue decodificar. Guardados/fixado/abertos ficam na meta do
// próprio perfil (profiles.meta.recados), que já existe e já sincroniza.
(function (global) {
  'use strict';

  var MARKER = /\[\[CN2:(\{[\s\S]*?\})\]\]/;

  function b64encode(str) {
    var s = String(str == null ? '' : str);
    if (typeof btoa !== 'undefined') return btoa(unescape(encodeURIComponent(s)));
    return Buffer.from(s, 'utf8').toString('base64');
  }
  function b64decode(b64) {
    var s = String(b64 || '').replace(/\s+/g, '');
    if (typeof atob !== 'undefined') return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, 'base64').toString('utf8');
  }
  // JSON do marcador nunca pode conter "]]" (fecharia o marcador cedo).
  function cleanMeta(meta) {
    var out = {};
    Object.keys(meta || {}).forEach(function (k) {
      var v = meta[k];
      if (v == null || v === '') return;
      if (typeof v === 'string') v = v.replace(/\]\]/g, '] ]').slice(0, 120);
      out[k] = v;
    });
    return out;
  }
  function marker(meta) { return '[[CN2:' + JSON.stringify(cleanMeta(meta)) + ']]'; }

  // ---------- lacrado ----------
  var TRIGGERS = ['checkin', 'lastset', 'conclude', 'prova', 'datetime'];

  // Fallback "abre à noite": 21h do dia da escrita (se já passou das 20h,
  // 21h do dia seguinte — senão abriria quase na hora). Na prova, a noite
  // é a da própria prova; sem data conhecida, 21h de daqui a 2 dias.
  function fallbackFor(trig, now, testDate) {
    var d = new Date(now);
    if (trig === 'prova' && testDate) {
      var p = new Date(testDate + 'T21:00:00');
      if (!isNaN(p)) return p.toISOString();
    }
    var fb = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 21, 0, 0, 0);
    if (trig === 'prova') fb.setDate(fb.getDate() + 2);
    else if (d.getHours() >= 20) fb.setDate(fb.getDate() + 1);
    return fb.toISOString();
  }

  function encodeSealed(text, trig, opts) {
    opts = opts || {};
    if (TRIGGERS.indexOf(trig) < 0) throw new Error('gatilho inválido: ' + trig);
    var now = opts.now || new Date();
    var meta = {
      k: 'sealed', trig: trig,
      at: trig === 'datetime' ? (opts.at || null) : null,
      td: trig === 'prova' ? (opts.testDate || null) : null,
      fb: trig === 'datetime' ? (opts.at || null) : fallbackFor(trig, now, opts.testDate),
    };
    var msg = marker(meta) + b64encode(text);
    if (msg.length > 1900) throw new Error('recado lacrado muito longo');
    return msg;
  }

  function triggerLabel(meta, partnerName) {
    var who = partnerName || 'seu amor';
    if (!meta) return '';
    if (who === 'você') {
      switch (meta.trig) {
        case 'checkin': return 'abre no seu check-in 💪';
        case 'lastset': return 'abre na sua última série 🔥';
        case 'conclude': return 'abre quando você concluir o treino 🏁';
        case 'prova': return 'abre na manhã da prova ⚓';
        case 'datetime': return meta.at ? 'abre em ' + fmtDateTime(meta.at) : 'abre na hora marcada ⏰';
        default: return 'abre no momento certo 💌';
      }
    }
    switch (meta.trig) {
      case 'checkin': return 'abre no check-in de ' + who + ' 💪';
      case 'lastset': return 'abre na última série de ' + who + ' 🔥';
      case 'conclude': return 'abre quando ' + who + ' concluir o treino 🏁';
      case 'prova': return 'abre na manhã da prova ⚓';
      case 'datetime': return meta.at ? 'abre em ' + fmtDateTime(meta.at) : 'abre na hora marcada ⏰';
      default: return 'abre no momento certo 💌';
    }
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' às ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // ctx: { now, createdAt, partnerCheckinAt:[], partnerCheckoutAt:[],
  //        partnerSummaryAt:[], testDate (data da prova de quem recebe,
  //        se o marcador não trouxer), opened:bool (já observado aberto) }
  // Evento só conta se aconteceu DEPOIS da escrita do recado.
  function sealedState(meta, ctx) {
    ctx = ctx || {};
    if (!meta || meta.k !== 'sealed') return { open: true, reason: 'plain' };
    if (ctx.opened) return { open: true, reason: 'opened' };
    var now = ctx.now ? new Date(ctx.now).getTime() : Date.now();
    var created = ctx.createdAt ? new Date(ctx.createdAt).getTime() : 0;
    var after = function (list) {
      return (list || []).some(function (t) {
        var x = new Date(t).getTime();
        return !isNaN(x) && x >= created && x <= now;
      });
    };
    switch (meta.trig) {
      case 'checkin':
        if (after(ctx.partnerCheckinAt)) return { open: true, reason: 'checkin' };
        break;
      case 'lastset':
        // O app não enxerga as séries do parceiro em tempo real (o rascunho
        // é privado): última série ≈ check-out ou conclusão, o que vier 1º.
        if (after(ctx.partnerCheckoutAt) || after(ctx.partnerSummaryAt)) return { open: true, reason: 'lastset' };
        break;
      case 'conclude':
        if (after(ctx.partnerSummaryAt)) return { open: true, reason: 'conclude' };
        break;
      case 'prova': {
        // a data do ciclo de quem RECEBE manda; a embutida é só reserva
        var td = ctx.testDate || meta.td;
        if (td) {
          var morning = new Date(td + 'T06:00:00').getTime();
          if (!isNaN(morning) && now >= morning) return { open: true, reason: 'prova' };
          // data conhecida: o fallback é a noite DA PROVA, nunca antes
          var night = new Date(td + 'T21:00:00').getTime();
          if (!isNaN(night) && now >= night) return { open: true, reason: 'fallback' };
          return { open: false, reason: 'waiting' };
        }
        break;
      }
      case 'datetime':
        if (meta.at && now >= new Date(meta.at).getTime()) return { open: true, reason: 'datetime' };
        return { open: false, reason: 'waiting' };
    }
    if (meta.fb && now >= new Date(meta.fb).getTime()) return { open: true, reason: 'fallback' };
    return { open: false, reason: 'waiting' };
  }

  // ---------- cartão de conquista ----------
  // Só número real registrado entra aqui — quem chama passa o que salvou.
  function winHuman(d) {
    d = d || {};
    var parts = [];
    if (d.vol) parts.push(Number(d.vol).toLocaleString('pt-BR') + ' lbs de volume');
    if (d.dur) parts.push(d.dur + ' min');
    if (d.ex) parts.push(d.ex + (d.ex === 1 ? ' exercício' : ' exercícios'));
    if (d.streak && d.streak > 1) parts.push(d.streak + ' dias seguidos 🔥');
    var title = d.title || 'Treino concluído';
    var line = '🏆 ' + title + (d.label ? ': ' + d.label : '');
    if (parts.length) line += ' — ' + parts.join(' · ');
    if (d.extra) line += ' · ' + d.extra;
    return line;
  }
  function encodeWin(d) {
    d = d || {};
    var meta = {
      k: 'win', key: d.key || null, d: d.d || null, title: d.title || null,
      label: d.label || null, vol: d.vol || null, dur: d.dur || null,
      ex: d.ex || null, streak: d.streak || null, extra: d.extra || null,
    };
    // texto humano primeiro: push e app antigo mostram a conquista legível
    return winHuman(d) + '\n' + marker(meta);
  }

  // ---------- linha discreta de conquista (v105) ----------
  // A conquista mora no Mural; no Chat fica só esta linha discreta.
  function winLineHuman(d) {
    d = d || {};
    var line = '🏆 ' + (d.title || 'Conquista') + (d.label ? ' — ' + d.label : '');
    return line + ' · foi pro Mural 📌';
  }
  function encodeWinLine(d) {
    d = d || {};
    return winLineHuman(d) + '\n' + marker({ k: 'winline', key: d.key || null, d: d.d || null });
  }

  // ---------- leitura de um recado ----------
  function parseNote(n) {
    var msg = String((n && n.message) || '');
    var m = msg.match(MARKER);
    if (!m) return { kind: 'plain', text: msg, meta: null };
    var meta = null;
    try { meta = JSON.parse(m[1]); } catch (e) { meta = null; }
    if (!meta || !meta.k) return { kind: 'plain', text: msg, meta: null };
    if (meta.k === 'sealed') {
      var body = msg.slice(m.index + m[0].length);
      var text = '';
      try { text = b64decode(body); } catch (e) { text = ''; }
      return { kind: 'sealed', text: text, meta: meta };
    }
    if (meta.k === 'win') {
      return { kind: 'win', text: msg.replace(MARKER, '').trim(), meta: meta };
    }
    if (meta.k === 'winline') {
      return { kind: 'winline', text: msg.replace(MARKER, '').trim(), meta: meta };
    }
    return { kind: 'plain', text: msg.replace(MARKER, '').trim(), meta: meta };
  }

  // texto-placeholder de mídia sem legenda (não repetir dentro do balão)
  var MEDIA_PLACEHOLDERS = { photo: '📷 Foto', video: '🎥 Vídeo', audio: '🎙️ Áudio' };
  function mediaPlaceholder(type) { return MEDIA_PLACEHOLDERS[type] || '💌 Recado'; }
  function isMediaPlaceholder(text, type) {
    return !!type && String(text || '').trim() === mediaPlaceholder(type);
  }

  // miniatura leve mora ao lado do arquivo cheio: uid/abc.jpg -> uid/abc.thumb.jpg
  function thumbPath(path) {
    var p = String(path || '');
    if (!p) return '';
    var dot = p.lastIndexOf('.');
    return dot > 0 ? p.slice(0, dot) + '.thumb.jpg' : p + '.thumb.jpg';
  }

  // ---------- agrupamento da conversa ----------
  function dayKey(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function dayLabel(key, now) {
    if (!key) return '';
    var today = dayKey(now || new Date());
    var y = new Date(now || new Date()); y.setDate(y.getDate() - 1);
    if (key === today) return 'Hoje';
    if (key === dayKey(y)) return 'Ontem';
    var parts = key.split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }
  // notes em ordem cronológica crescente -> [{key,label,items}]
  function groupByDay(notes, now) {
    var groups = [], byKey = {};
    (notes || []).forEach(function (n) {
      var k = dayKey(n.created_at);
      if (!byKey[k]) { byKey[k] = { key: k, label: dayLabel(k, now), items: [] }; groups.push(byKey[k]); }
      byKey[k].items.push(n);
    });
    return groups;
  }
  // mesmo bloco visual: mesmo autor, mesmo dia, até 5 min de distância
  function sameBlock(a, b) {
    if (!a || !b) return false;
    if (String(a.from_user_id) !== String(b.from_user_id)) return false;
    if (dayKey(a.created_at) !== dayKey(b.created_at)) return false;
    return Math.abs(new Date(b.created_at) - new Date(a.created_at)) <= 5 * 60000;
  }

  // ---------- parceiro treinando agora? ----------
  // check-in de hoje sem check-out depois, dentro de uma janela sã (5h —
  // check-in esquecido de manhã não é "treinando" à noite).
  function partnerTraining(checkins, myId, now) {
    var t = now ? new Date(now).getTime() : Date.now();
    var today = dayKey(new Date(t));
    var theirs = (checkins || []).filter(function (c) {
      return String(c.user_id) !== String(myId) && dayKey(c.created_at) === today;
    }).sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
    if (!theirs.length) return { training: false };
    var last = theirs[0];
    if ((last.type || 'in') !== 'in') return { training: false };
    var since = new Date(last.created_at).getTime();
    if (t - since > 5 * 3600000) return { training: false };
    return { training: true, since: last.created_at, name: last.user_name || '' };
  }

  var RecadosCore = {
    TRIGGERS: TRIGGERS,
    encodeSealed: encodeSealed, sealedState: sealedState,
    fallbackFor: fallbackFor, triggerLabel: triggerLabel, fmtDateTime: fmtDateTime,
    encodeWin: encodeWin, winHuman: winHuman,
    encodeWinLine: encodeWinLine, winLineHuman: winLineHuman,
    parseNote: parseNote,
    mediaPlaceholder: mediaPlaceholder, isMediaPlaceholder: isMediaPlaceholder,
    thumbPath: thumbPath,
    dayKey: dayKey, dayLabel: dayLabel, groupByDay: groupByDay, sameBlock: sameBlock,
    partnerTraining: partnerTraining,
  };
  global.RecadosCore = RecadosCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = RecadosCore;
})(typeof window !== 'undefined' ? window : globalThis);
