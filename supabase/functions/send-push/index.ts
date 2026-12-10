// Supabase Edge Function: send-push
// Disparada por webhooks de INSERT em couple_notes (recado-push)
// e em gym_checkins (checkin-push).
// - recado normal  -> "💌 Recado de {nome}"
// - resposta       -> "↩️ {nome} respondeu seu recado"
// - check-in       -> "⚓ Check-in a bordo" + frase Navy rotativa pro par
//
// Secrets necessarios (Edge Function secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
// (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY ja existem por padrao.)

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Envia o push para as inscricoes dos userIds; limpa inscricoes expiradas.
async function pushToUserIds(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  userIds: string[],
  title: string,
  body: string,
  noteId?: string,
) {
  const { data: subs, error: sErr } = await supabase
    .from("push_subscriptions")
    .select("endpoint,subscription")
    .in("user_id", userIds);
  if (sErr) throw sErr;
  if (!subs || !subs.length) return { sent: 0, removed: 0, skipped: "no-subscription" };

  webpush.setVapidDetails(
    "mailto:casal-navy@tonyassef.app",
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );

  const data = JSON.stringify({
    title,
    body,
    noteId: noteId || "",
    url: "./#recados" + (noteId ? "=" + encodeURIComponent(noteId) : ""),
  });
  let sent = 0;
  let removed = 0;
  for (const s of subs as { endpoint: string; subscription: unknown }[]) {
    try {
      // deno-lint-ignore no-explicit-any
      await webpush.sendNotification(s.subscription as any, data);
      sent++;
    } catch (e: unknown) {
      // deno-lint-ignore no-explicit-any
      const code = (e as any)?.statusCode;
      if (code === 404 || code === 410) {
        // inscricao expirada: limpa pra nao tentar de novo
        await supabase.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        removed++;
      }
    }
  }
  return { sent, removed };
}


// Frases Navy do check-in/out (v118, ordem do dono 10/12) — MESMO
// banco do web (js/push-core.js) e do Expo, 1:1. Gira por
// dia+usuário: sem repetir em dias seguidos.
const CHECKIN_PHRASES = ["{name} chegou na academia! Hooyah, shipmate — bora treinar juntos 🔥", "{name} já está a bordo! Âncora levantada, missão de hoje começou ⚓", "{name} entrou no convés! Tripulação completa, hora de remar 💪", "{name} chegou! Um já está na missão — falta você, shipmate 🎯"];
const CHECKOUT_PHRASES = ["{name} saiu da academia! Bravo Zulu, missão cumprida 🏆", "{name} encerrou a missão de hoje. Orgulho da tripulação! ⚓", "{name} voltou pro porto. Treino pago, Bravo Zulu! 🌟", "{name} fechou o dia a bordo. Amanhã tem mais, shipmate 🔥"];
function crewPhrase(isOut: boolean, name: string, userId: string): string {
  const bank = isOut ? CHECKOUT_PHRASES : CHECKIN_PHRASES;
  const now = new Date();
  const doy = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 1)) / 86400000) + 1;
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return bank[(doy + h) % bank.length].replace("{name}", name);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const payload = await req.json().catch(() => ({}));
    const table = String(payload.table || "");
    const rec = payload.record || {};

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ---------- check-in / check-out na academia: avisa o par ----------
    if (table === "gym_checkins") {
      const fromId = String(rec.user_id || "");
      const fromName = String(rec.user_name || "").trim() || "Seu amor";
      const isOut = String(rec.type || "in") === "out";
      if (!fromId) return json({ skipped: "empty" });
      // isolamento ("modo amigo"): só o parceiro emparelhado recebe
      const { data: pairs, error: pErr } = await supabase
        .from("couple_pairs")
        .select("partner_id")
        .eq("user_id", fromId);
      if (pErr) throw pErr;
      const targets = (pairs || [])
        .map((p: { partner_id: string }) => p.partner_id)
        .filter((id: string) => id && id !== fromId);
      if (!targets.length) return json({ skipped: "no-recipient" });
      const cName = /undefined/i.test(fromName) ? "Seu amor" : fromName;
      const title = isOut ? "🏁 Missão cumprida" : "⚓ Check-in a bordo";
      const body = crewPhrase(isOut, cName, fromId);
      const r = await pushToUserIds(supabase, targets, title, body);
      return json({ kind: isOut ? "checkout" : "checkin", ...r });
    }

    // ---------- recadinhos: novo recado ou resposta ----------
    // Roteamento pelo pareamento (couple_pairs): o push vai para o par de quem
    // enviou — não depende mais do apelido digitado no "Para quem".
    // Fallback: match tolerante pelo nome (ex.: "Eliza" encontra "Elizama").
    const fromId = String(rec.from_user_id || "");
    const toName = String(rec.to_name || "").trim();
    const fromName = String(rec.from_name || "").trim() || "Seu amor";
    // Recados v97: metadados viajam num marcador [[CN2:{...}]] na mensagem.
    // Lacrado NUNCA revela conteúdo no push; conquista mostra o texto humano.
    const rawMessage = String(rec.message || "").trim();
    const marker = rawMessage.match(/\[\[CN2:(\{[\s\S]*?\})\]\]/);
    let kind = "";
    if (marker) {
      try { kind = String(JSON.parse(marker[1]).k || ""); } catch (_) { kind = ""; }
    }
    const mediaType = String(rec.media_type || "");
    let message = rawMessage.replace(/\[\[CN2:\{[\s\S]*?\}\]\]/, "").trim();
    if (kind === "sealed") {
      message = `🔒 Você recebeu um recado lacrado de ${fromName} — ele abre no momento certo 💌`;
    } else if (!message && mediaType) {
      message = mediaType === "audio" ? "🎙️ Áudio" : mediaType === "video" ? "🎥 Vídeo" : "📷 Foto";
    }
    message = message.slice(0, 140);
    if (!message) return json({ skipped: "empty" });

    const targetIds = new Set<string>();
    if (fromId) {
      const { data: pairs, error: pairErr } = await supabase
        .from("couple_pairs")
        .select("partner_id")
        .eq("user_id", fromId);
      if (pairErr) throw pairErr;
      (pairs || []).forEach((p: { partner_id: string }) => {
        if (p.partner_id && p.partner_id !== fromId) targetIds.add(p.partner_id);
      });
    }
    if (!targetIds.size && toName) {
      const { data: profiles, error: pErr } = await supabase.from("profiles").select("id,name");
      if (pErr) throw pErr;
      const tn = toName.toLowerCase();
      (profiles || []).forEach((p: { id: string; name?: string }) => {
        const n = String(p.name || "").toLowerCase().trim();
        if (n && p.id !== fromId && (n === tn || n.startsWith(tn) || tn.startsWith(n))) {
          targetIds.add(p.id);
        }
      });
    }
    if (!targetIds.size) return json({ skipped: "no-recipient", toName });

    // Silenciar recados (v108): quem silenciou (profiles.meta.recados.muted)
    // não recebe push de recado. Preferência pessoal, o outro não é avisado.
    {
      const { data: profs } = await supabase
        .from("profiles").select("id,meta").in("id", [...targetIds]);
      (profs || []).forEach((p: { id: string; meta?: { recados?: { muted?: boolean } } }) => {
        if (p.meta?.recados?.muted) targetIds.delete(p.id);
      });
      if (!targetIds.size) return json({ skipped: "muted" });
    }

    const isReply = !!rec.parent_id;
    const clean = (s: string, fb: string) => {
      const t = String(s || "").trim();
      return (!t || /undefined/i.test(t)) ? fb : t;
    };
    const title = clean(
      kind === "sealed"
        ? `🔒 Recado lacrado de ${fromName}`
        : kind === "win" || kind === "winline"
        ? `🏆 Bravo Zulu, ${fromName}!`
        : isReply
        ? `↩️ ${fromName} respondeu seu recado`
        : `💌 Recado de ${fromName}`,
      "💌 Novo recadinho",
    );
    const body = clean(message, "Abre o app pra ver 💕");
    const r = await pushToUserIds(
      supabase,
      [...targetIds],
      title,
      body,
      rec.id ? String(rec.id) : undefined,
    );
    return json({ kind: isReply ? "reply" : "note", ...r });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json({ error: msg }, 500);
  }
});
