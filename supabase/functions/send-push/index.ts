// Supabase Edge Function: send-push  (v173/A2 — o app chama via
// Store._firePush a cada recado/check-in, mas a função NUNCA existiu:
// o comentário no store.js dizia que dependia de um webhook manual
// "que nunca foi criado", então ninguém recebia push de recado.)
//
// Contrato ATUAL (desde 01/11/2026): quem chama é o BANCO, pelos
//   gatilhos checkin-push (gym_checkins), recado-push (couple_notes),
//   duel-push (spotme_duels) e ping-push (spotme_pings), via
//   supabase_functions.http_request com a service role key + o
//   header x-korpus-secret. Deploy: verify_jwt = false, mas a
//   função confere a chamada na porta (ver "TRAVA DE CHAMADA" no
//   serve). As chamadas de cliente (_firePush/fireSendPush) foram
//   aposentadas por essa trava — o push sai pelo gatilho no INSERT.
//   A confiança NÃO vem do corpo: a função relê o registro
//   no banco com service_role e só dispara se ele existir de verdade
//   e for recente (< 15 min).
//   Tabelas aceitas: couple_notes (recadinho) e gym_checkins.
//   Destinatário: o(s) parceiro(s) do autor em couple_pairs.
//   O SW do app trata o payload pelo handler padrão (tag casal-recado).
//
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (os mesmos do
// rest-alert / send-morning-push) — perna Web Push.
// Fase 7: perna FCM pros apps nativos (push_tokens) — INERTE até
// o secret FCM_SERVICE_ACCOUNT (JSON da service account do
// Firebase) existir; a chave APNs mora no Firebase.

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

// ============================================================
// Perna FCM (Fase 7 — notificações nativas Android + iOS).
// A perna Web Push acima NÃO muda: quem usa o web continua igual.
// Os apps nativos registram o token do aparelho na tabela
// push_tokens (user_id, token, platform) e esta perna entrega via
// FCM HTTP v1 pros dois — no iPhone, o FCM atravessa o APNs com a
// chave que mora NO Firebase (projeto do Antonio).
//
// TRAVA DE SEGURANÇA: a perna só acorda se o secret
// FCM_SERVICE_ACCOUNT existir (o JSON da service account do
// Firebase). Sem o secret — estado de hoje — ela é INERTE: nenhuma
// chamada sai e o comportamento da função é o de sempre.
// Erro de push NUNCA quebra o fluxo (regra da casa, SendPush.kt).
// ============================================================

// deno-lint-ignore no-explicit-any
let fcmTokenCache: { token: string; exp: number } | null = null;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  return der;
}

// deno-lint-ignore no-explicit-any
async function fcmAccessToken(sa: any): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (fcmTokenCache && fcmTokenCache.exp > now + 60) return fcmTokenCache.token;
  try {
    const key = await crypto.subtle.importKey(
      "pkcs8",
      pemToDer(String(sa.private_key || "")),
      { name: "RSASSA-PKCS1-V1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const enc = new TextEncoder();
    const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const claims = b64url(enc.encode(JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })));
    const sig = await crypto.subtle.sign(
      "RSASSA-PKCS1-V1_5",
      key,
      enc.encode(`${header}.${claims}`),
    );
    const jwt = `${header}.${claims}.${b64url(new Uint8Array(sig))}`;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${jwt}`,
    });
    if (!res.ok) return null;
    const j = await res.json();
    if (!j.access_token) return null;
    fcmTokenCache = { token: String(j.access_token), exp: now + Number(j.expires_in || 3600) };
    return fcmTokenCache.token;
  } catch {
    return null;
  }
}

// Envia o MESMO payload da perna web pros tokens nativos do
// usuário. route = { target, channel } no vocabulário do app
// (target: hoje|plano|spotme|conta; channel: treino|social|sistema)
// — o cliente nativo usa pra abrir na aba certa e escolher o
// canal (Android: korpus_<channel>; iOS: interruption-level).
// deno-lint-ignore no-explicit-any
async function fcmPushToUser(
  supabase: any,
  userId: string,
  payload: Record<string, unknown>,
  route: { target: string; channel: string },
  platforms: string[] = ["android"],
): Promise<{ sent: number }> {
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) return { sent: 0 }; // sem a conta Firebase: perna inerte
  let sa: Record<string, unknown>;
  try {
    sa = JSON.parse(raw);
  } catch {
    return { sent: 0 };
  }
  const projectId = String(sa.project_id || "");
  if (!projectId || !sa.client_email || !sa.private_key) return { sent: 0 };
  const { data: rows, error } = await supabase
    .from("push_tokens")
    .select("token,platform")
    .eq("user_id", userId)
    .in("platform", platforms); // iOS vai pela perna APNs direta (token cru não é FCM)
  if (error || !rows || !rows.length) return { sent: 0 };
  const access = await fcmAccessToken(sa);
  if (!access) return { sent: 0 };

  const data: Record<string, string> = { target: route.target, channel: route.channel };
  for (const [k, v] of Object.entries(payload)) data[k] = String(v ?? "");
  const title = typeof payload.title === "string" ? payload.title : "";
  const body = typeof payload.body === "string" ? payload.body : "";
  const visible = title !== "";
  const tag = typeof payload.tag === "string" ? payload.tag : "";

  let sent = 0;
  for (const row of rows as { token: string; platform: string }[]) {
    // deno-lint-ignore no-explicit-any
    const message: any = { token: row.token, data };
    if (visible) {
      message.notification = { title, body };
      message.android = {
        priority: route.channel === "sistema" ? "NORMAL" : "HIGH",
        notification: { channel_id: row.platform === "android_navy" ? `navy_${route.channel}` : `korpus_${route.channel}`, ...(tag ? { tag } : {}) },
      };
      if (row.platform === "ios") {
        message.apns = {
          headers: {
            "apns-priority": route.channel === "sistema" ? "5" : "10",
            "apns-push-type": "alert",
          },
          payload: {
            aps: {
              alert: { title, body },
              sound: "default",
              ...(tag ? { "thread-id": tag } : {}),
              // LOW do Android (sistema) = passive; o resto = active.
              // O timeSensitive é SÓ do fim de descanso (local).
              "interruption-level": route.channel === "sistema" ? "passive" : "active",
            },
          },
        };
      }
    } else if (row.platform === "ios") {
      // Sem payload visível = push silencioso (não mostra nada).
      message.apns = {
        headers: { "apns-priority": "5", "apns-push-type": "background" },
        payload: { aps: { "content-available": 1 } },
      };
    }
    try {
      const res = await fetch(
        `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${access}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ message }),
        },
      );
      if (res.ok) {
        sent++;
      } else {
        const errBody = await res.json().catch(() => null);
        const status = errBody?.error?.status;
        if (res.status === 404 || status === "UNREGISTERED") {
          // token morto: limpa a linha (igual à limpeza da perna web)
          await supabase.from("push_tokens").delete().eq("token", row.token);
        }
      }
    } catch {
      // push nunca quebra o fluxo
    }
  }
  return { sent };
}

// ============================================================
// Perna APNs DIRETA (2026-11-01 — fecha a fiação do iOS).
// O app iOS registra o token CRU do APNs em push_tokens
// (getDevicePushTokenAsync — ver notifications.ts no app), que
// NÃO é token FCM: a entrega pro iPhone é direta na Apple.
// Secrets: APNS_P8 (conteúdo do .p8), APNS_KEY_ID, APNS_TEAM_ID.
// Sem os secrets, a perna é inerte como a do FCM era.
// Builds de TestFlight/App Store = ambiente PRODUCTION do APNs.
// ============================================================

// deno-lint-ignore no-explicit-any
let apnsJwtCache: { token: string; exp: number } | null = null;

function b64urlBytes(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// deno-lint-ignore no-explicit-any
async function apnsJwt(): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (apnsJwtCache && apnsJwtCache.exp > now + 60) return apnsJwtCache.token;
  const p8 = Deno.env.get("APNS_P8");
  const kid = Deno.env.get("APNS_KEY_ID");
  const iss = Deno.env.get("APNS_TEAM_ID");
  if (!p8 || !kid || !iss) return null;
  try {
    const key = await crypto.subtle.importKey(
      "pkcs8",
      pemToDer(p8),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const enc = new TextEncoder();
    const header = b64urlBytes(enc.encode(JSON.stringify({ alg: "ES256", kid, typ: "JWT" })));
    const claims = b64urlBytes(enc.encode(JSON.stringify({ iss, iat: now })));
    const sig = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      enc.encode(`${header}.${claims}`),
    );
    // WebCrypto devolve a assinatura ECDSA em formato bruto (r||s),
    // que é exatamente o JWS que o APNs espera.
    const jwt = `${header}.${claims}.${b64urlBytes(new Uint8Array(sig))}`;
    apnsJwtCache = { token: jwt, exp: now + 3000 }; // Apple aceita até 1h; renova aos 50min
    return jwt;
  } catch {
    return null;
  }
}

// deno-lint-ignore no-explicit-any
async function apnsPushToUser(
  supabase: any,
  userId: string,
  payload: Record<string, unknown>,
  route: { target: string; channel: string },
  platform = "ios",
  topic = "app.korpus.fitness",
  cleanup = true,
): Promise<{ sent: number }> {
  const jwt = await apnsJwt();
  if (!jwt) return { sent: 0 }; // sem a chave APNs: perna inerte
  const { data: rows, error } = await supabase
    .from("push_tokens")
    .select("token")
    .eq("user_id", userId)
    .eq("platform", platform);
  if (error || !rows || !rows.length) return { sent: 0 };
  const title = typeof payload.title === "string" ? payload.title : "";
  const body = typeof payload.body === "string" ? payload.body : "";
  const tag = typeof payload.tag === "string" ? payload.tag : "";
  // deno-lint-ignore no-explicit-any
  const aps: Record<string, any> = title !== ""
    ? {
        alert: { title, body },
        sound: "default",
        ...(tag ? { "thread-id": tag } : {}),
        "interruption-level": route.channel === "sistema" ? "passive" : "active",
      }
    : { "content-available": 1 };
  const bodyJson = JSON.stringify({
    aps,
    target: route.target,
    channel: route.channel,
    type: String(payload.type ?? ""),
  });
  let sent = 0;
  for (const row of rows as { token: string }[]) {
    try {
      const res = await fetch(`https://api.push.apple.com/3/device/${row.token}`, {
        method: "POST",
        headers: {
          authorization: `bearer ${jwt}`,
          "apns-topic": topic,
          "apns-push-type": title !== "" ? "alert" : "background",
          "apns-priority": title !== "" ? (route.channel === "sistema" ? "5" : "10") : "5",
          "content-type": "application/json",
        },
        body: bodyJson,
      });
      if (res.status === 200) {
        sent++;
      } else if (res.status === 410 || res.status === 400) {
        const errBody = await res.json().catch(() => null);
        if (cleanup && (res.status === 410 || errBody?.reason === "BadDeviceToken" || errBody?.reason === "Unregistered" || errBody?.reason === "DeviceTokenNotForTopic" || errBody?.reason === "BadTopic")) {
          await supabase.from("push_tokens").delete().eq("token", row.token);
        }
      }
    } catch {
      // push nunca quebra o fluxo
    }
  }
  return { sent };
}

// As pernas juntas, por ESCOPO de app:
// - 'korpus' (duelos/pings do SpotMe): web + FCM (Android) + APNs
//   direto pros tokens platform='ios' com o tópico do KORPUS.
// - 'navy' (recados/check-ins do casal): FCM (Android, como sempre) +
//   APNs pros tokens platform='ios_navy' com o tópico do Casal Navy;
//   se o usuário tem token do app Navy, o Web Push é PULADO (senão o
//   mesmo recado chegaria duas vezes: PWA + app nativo).
// Cada perna falha em silêncio.
// deno-lint-ignore no-explicit-any
async function pushEverywhere(
  supabase: any,
  userId: string,
  payload: Record<string, unknown>,
  route: { target: string; channel: string },
  scope: "korpus" | "navy" = "korpus",
) {
  if (scope === "navy") {
    const { data: navyTokens } = await supabase
      .from("push_tokens")
      .select("token")
      .eq("user_id", userId)
      .eq("platform", "ios_navy");
    const hasNavy = !!(navyTokens && navyTokens.length);
    const web = hasNavy
      ? { sent: 0 }
      : await pushToUser(supabase, userId, payload).catch(() => ({ sent: 0 }));
    const fcm = await fcmPushToUser(supabase, userId, payload, route, ["android", "android_navy"]).catch(() => ({ sent: 0 }));
    // No app Navy a aba de recados chama 'recados' (no KORPUS a rota
    // equivalente é 'conta'); 'hoje' é o mesmo nome nos dois.
    const navyRoute = {
      target: route.target === "conta" ? "recados" : route.target,
      channel: route.channel,
    };
    const apns = await apnsPushToUser(supabase, userId, payload, navyRoute, "ios_navy", "app.casalnavy.fitness")
      .catch(() => ({ sent: 0 }));
    return { sent: (web.sent || 0) + (fcm.sent || 0) + (apns.sent || 0) };
  }
  const web = await pushToUser(supabase, userId, payload).catch(() => ({ sent: 0 }));
  const fcm = await fcmPushToUser(supabase, userId, payload, route).catch(() => ({ sent: 0 }));
  const apns = await apnsPushToUser(supabase, userId, payload, route).catch(() => ({ sent: 0 }));
  return { sent: (web.sent || 0) + (fcm.sent || 0) + (apns.sent || 0) };
}

// mesmo padrão do rest-alert: envia pra todas as inscrições do usuário
// e limpa as mortas (404/410)
// deno-lint-ignore no-explicit-any
async function pushToUser(supabase: any, userId: string, payload: Record<string, unknown>) {
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("endpoint,subscription")
    .eq("user_id", userId);
  if (error) throw error;
  if (!subs || !subs.length) return { sent: 0 };
  webpush.setVapidDetails(
    "mailto:korpus@timekorpus.app",
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );
  const data = JSON.stringify(payload);
  let sent = 0;
  for (const s of subs as { endpoint: string; subscription: unknown }[]) {
    try {
      // deno-lint-ignore no-explicit-any
      await webpush.sendNotification(s.subscription as any, data);
      sent++;
    } catch (e: unknown) {
      // deno-lint-ignore no-explicit-any
      const code = (e as any)?.statusCode;
      if (code === 404 || code === 410) {
        await supabase.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }
  }
  return { sent };
}

// Frases Navy do check-in/out (v118, ordem do dono 10/12) — MESMO
// banco do web (js/push-core.js) e do Expo, 1:1. Gira por
// dia+usuário: sem repetir em dias seguidos. (Fusão 16/12: a
// versão web desta função sobrescreveu em 10/12 a versão com
// pernas FCM/APNs e matou o push nativo dos dois apps; esta é a
// versão canônica fundida — não deployar a antiga por cima.)
const CHECKIN_PHRASES = ["{name} chegou na academia! Hooyah, Sailor — bora treinar juntos 🔥", "{name} já está a bordo! Âncora levantada, missão de hoje começou ⚓", "{name} entrou no convés! Tripulação completa, hora de remar 💪", "{name} chegou! Um já está na missão — falta você, Sailor 🎯"];
const CHECKOUT_PHRASES = ["{name} saiu da academia! Bravo Zulu, missão cumprida 🏆", "{name} encerrou a missão de hoje. Orgulho da tripulação! ⚓", "{name} voltou pro porto. Treino pago, Bravo Zulu! 🌟", "{name} fechou o dia a bordo. Amanhã tem mais, Sailor 🔥"];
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
  // TRAVA DE CHAMADA (correção do teste de invasão 01/11/2026):
  // a função roda com verify_jwt=false (quem chama é o banco), mas
  // NÃO é mais aberta pra qualquer um com a anon key pública.
  // Aceita SÓ: (1) Authorization Bearer = service role key (os
  // gatilhos checkin-push/recado-push/duel-push/ping-push chamam
  // assim, via supabase_functions.http_request) OU (2) o header
  // x-korpus-secret com o segredo compartilhado SEND_PUSH_SECRET
  // (os mesmos gatilhos também o enviam — defesa em profundidade).
  // As chamadas antigas de cliente (_firePush do web com anon key e
  // fireSendPush do iOS com JWT) NÃO passam mais: os eventos delas
  // (couple_notes, gym_checkins, spotme_pings, spotme_duels) são
  // todos cobertos pelos gatilhos no INSERT — o push sai pelo banco.
  const authz = req.headers.get("Authorization") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const sharedSecret = Deno.env.get("SEND_PUSH_SECRET") || "";
  const fromServiceRole = serviceKey !== "" && authz === `Bearer ${serviceKey}`;
  const coachSecret = Deno.env.get("COACH_ANNOUNCE_SECRET") || "";
  const fromSharedSecret =
    (sharedSecret !== "" && req.headers.get("x-korpus-secret") === sharedSecret) ||
    (coachSecret !== "" && req.headers.get("x-coach-secret") === coachSecret);
  if (!fromServiceRole && !fromSharedSecret)
    return json({ error: "unauthorized" }, 401);
  try {
    const body = await req.json().catch(() => ({}));
    // Coach KORPUS (17/12): aviso de nova versão pros testadores.
    // Token iOS do Coach registra platform='ios' (igual KORPUS), mas o
    // tópico APNs é app.korpus.coach; cleanup=false pra nunca apagar
    // token do KORPUS normal de quem ainda não abriu o Coach.
    if (String(body.type || "") === "coach_announce") {
      const adminC = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      );
      const ids = Array.isArray(body.user_ids) ? body.user_ids.map(String).slice(0, 10) : [];
      const payloadC = {
        title: String(body.title || "Coach KORPUS"),
        body: String(body.body || ""),
        type: "coach_announce",
        tag: "coach-nova-versao",
      };
      const results: Record<string, number> = {};
      for (const uid of ids) {
        const apns = await apnsPushToUser(adminC, uid, payloadC, { target: "hoje", channel: "sistema" }, "ios", "app.korpus.coach", false).catch(() => ({ sent: 0 }));
        const fcm = await fcmPushToUser(adminC, uid, payloadC, { target: "hoje", channel: "sistema" }, ["android"]).catch(() => ({ sent: 0 }));
        results[uid] = (apns.sent || 0) + (fcm.sent || 0);
      }
      return json({ ok: true, results });
    }
    // Aviso direto por app (17/12): scope 'korpus' ou 'navy', mesmas
    // pernas do pushEverywhere (web/FCM/APNs do app certo). Mesma
    // trava de chamada acima — só service role ou segredo.
    if (String(body.type || "") === "app_announce") {
      const scope = String(body.scope || "") === "navy" ? "navy" : "korpus";
      const adminA = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      );
      const ids = Array.isArray(body.user_ids) ? body.user_ids.map(String).slice(0, 10) : [];
      const payloadA = {
        title: String(body.title || "KORPUS"),
        body: String(body.body || ""),
        type: "app_announce",
        tag: String(body.tag || "aviso"),
      };
      const results: Record<string, number> = {};
      for (const uid of ids) {
        const res = await pushEverywhere(adminA, uid, payloadA, { target: "hoje", channel: "social" }, scope).catch(() => ({ sent: 0 }));
        results[uid] = res.sent || 0;
      }
      return json({ ok: true, scope, results });
    }
    const table = String(body.table || "");
    const record = body.record || {};
    if (table !== "couple_notes" && table !== "gym_checkins" && table !== "spotme_pings" && table !== "spotme_duels")
      return json({ error: "table_not_allowed" }, 400);
    if (!record.id) return json({ error: "missing_record_id" }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // relê o registro de verdade (nunca confia no corpo da chamada)
    const { data: row, error: rErr } = await admin
      .from(table)
      .select("*")
      .eq("id", record.id)
      .maybeSingle();
    if (rErr) throw rErr;
    if (!row) return json({ ok: true, skipped: "record_not_found" });
    // anti-replay: registro velho não vira push de novo
    const created = row.created_at ? new Date(row.created_at).getTime() : 0;
    if (!created || Date.now() - created > 15 * 60 * 1000)
      return json({ ok: true, skipped: "stale" });

    // ===== SpotMe: convite de duelo pro oponente =====
    // (a linha de spotme_duels não tem user_id — as partes são
    // challenger_id/opponent_id; o gatilho duel-push chama esta
    // função no INSERT, que é o momento do convite.)
    if (table === "spotme_duels") {
      const challengerId = String(row.challenger_id || "");
      const opponentId = String(row.opponent_id || "");
      if (!challengerId || !opponentId) return json({ ok: true, skipped: "no_parties" });
      const { data: profD } = await admin
        .from("profiles").select("username,name").eq("id", challengerId).maybeSingle();
      const whoD = profD && profD.username ? "@" + profD.username : ((profD && profD.name) || "Um amigo");
      const duelTitle = String(row.title || "").trim();
      const payloadD = {
        title: "⚔️ Novo desafio no SpotMe!",
        body: duelTitle
          ? `${whoD} te desafiou: ${duelTitle.slice(0, 110)}`
          : `${whoD} te desafiou pra um duelo. Aceita? ⚔️`,
        type: "duel",
        tag: "spotme-duelo",
      };
      const resD = await pushEverywhere(admin, opponentId, payloadD, {
        target: "spotme",
        channel: "social",
      }).catch(() => ({ sent: 0 }));
      return json({ ok: true, sent: resD.sent || 0 });
    }

    const senderId = String(row.user_id || row.from_user_id || "");
    if (!senderId) return json({ ok: true, skipped: "no_sender" });

    // ===== SpotMe: ping "Hora do treino!" pros seguidores =====
    if (table === "spotme_pings") {
      // anti-spam: no máximo 1 ping a cada 3h (a linha atual conta como 1)
      const since = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
      const { data: recent } = await admin
        .from("spotme_pings").select("id").eq("user_id", senderId).gte("created_at", since);
      if (recent && recent.length > 1) return json({ ok: true, skipped: "cooldown" });
      const { data: prof } = await admin
        .from("profiles").select("username,name").eq("id", senderId).maybeSingle();
      const who = prof && prof.username ? "@" + prof.username : ((prof && prof.name) || "Um amigo");
      const { data: fols } = await admin
        .from("spotme_follows").select("follower_id").eq("following_id", senderId).eq("status", "accepted");
      const recips = new Set<string>();
      (fols || []).forEach((f: { follower_id: string }) => recips.add(String(f.follower_id)));
      recips.delete(senderId);
      if (!recips.size) return json({ ok: true, skipped: "no_followers" });
      const payload = {
        title: "🔔 Hora do treino!",
        body: `${who} começou a treinar agora. Bora junto? 💪`,
        type: "ping",
        tag: "spotme-ping",
      };
      let sentP = 0;
      for (const rid of recips) {
        const res = await pushEverywhere(admin, rid, payload, {
          target: "spotme",
          channel: "social",
        }).catch(() => ({ sent: 0 }));
        sentP += res.sent || 0;
      }
      return json({ ok: true, sent: sentP });
    }

    // parceiros do autor (os dois sentidos do couple_pairs)
    const partners = new Set<string>();
    const { data: out } = await admin
      .from("couple_pairs").select("partner_id").eq("user_id", senderId);
    (out || []).forEach((p: { partner_id: string }) => partners.add(String(p.partner_id)));
    const { data: inc } = await admin
      .from("couple_pairs").select("user_id").eq("partner_id", senderId);
    (inc || []).forEach((p: { user_id: string }) => partners.add(String(p.user_id)));
    partners.delete(senderId);
    if (!partners.size) return json({ ok: true, skipped: "no_partner" });

    // Silenciar recados (v108): quem silenciou
    // (profiles.meta.recados.muted) não recebe push de recado.
    if (table === "couple_notes") {
      const { data: profs } = await admin
        .from("profiles").select("id,meta").in("id", [...partners]);
      // deno-lint-ignore no-explicit-any
      (profs || []).forEach((p: any) => {
        if (p.meta?.recados?.muted) partners.delete(p.id);
      });
      if (!partners.size) return json({ ok: true, skipped: "muted" });
    }

    let payload: Record<string, unknown>;
    if (table === "couple_notes") {
      const from = String(row.from_name || "").trim() || "Seu amor";
      const rawMessage = String(row.message || "").trim();
      const marker = rawMessage.match(/\[\[CN2:(\{[\s\S]*?\})\]\]/);
      let kind = "";
      if (marker) {
        try { kind = String(JSON.parse(marker[1]).k || ""); } catch (_) { kind = ""; }
      }
      const mediaType = String(row.media_type || "");
      let message = rawMessage.replace(/\[\[CN2:\{[\s\S]*?\}\]\]/, "").trim();
      if (kind === "sealed") {
        message = `🔒 Você recebeu um recado lacrado de ${from} — ele abre no momento certo 💌`;
      } else if (!message && mediaType) {
        message = mediaType === "audio" ? "🎙️ Áudio" : mediaType === "video" ? "🎥 Vídeo" : "📷 Foto";
      }
      message = message.slice(0, 140);
      if (!message) return json({ ok: true, skipped: "empty" });
      const isReply = !!row.parent_id;
      const title = kind === "sealed"
        ? `🔒 Recado lacrado de ${from}`
        : kind === "win" || kind === "winline"
        ? `🏆 Bravo Zulu, ${from}!`
        : isReply
        ? `↩️ ${from} respondeu seu recado`
        : `💌 Recado de ${from}`;
      payload = { title, body: message, type: "note", tag: "casal-recado" };
    } else {
      const rawName = String(row.user_name || "").trim();
      const name = !rawName || /undefined/i.test(rawName) ? "Seu amor" : rawName;
      const isOut = row.type === "out";
      payload = {
        title: isOut ? "🏁 Missão cumprida" : "⚓ Check-in a bordo",
        body: crewPhrase(isOut, name, senderId),
        type: "note",
        tag: "casal-recado",
      };
    }

    // recado do casal abre na Conta/canal social; check-in abre na
    // Hoje/canal treino (channelFor do app Android).
    const route = table === "couple_notes"
      ? { target: "conta", channel: "social" }
      : { target: "hoje", channel: "treino" };
    let sent = 0;
    for (const pid of partners) {
      const res = await pushEverywhere(admin, pid, payload, route, "navy").catch(() => ({ sent: 0 }));
      sent += res.sent || 0;
    }
    return json({ ok: true, sent });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json({ error: msg }, 500);
  }
});
