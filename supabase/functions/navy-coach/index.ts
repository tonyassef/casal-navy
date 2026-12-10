// Supabase Edge Function: navy-coach (v108)
// Chief Coach do Casal Navy — função PRÓPRIA (nunca coach-chat),
// sem paywall e sem créditos. Mesma infra de IA da coach-chat:
// Anthropic Messages API, modelo claude-haiku-4-5, chave no secret
// ANTHROPIC_API_KEY das Edge Functions (valor nunca sai daqui).
// Busca web ao vivo: ferramenta web_search_20250305 da Anthropic
// (suportada pelo claude-haiku-4-5); se o provedor recusar a
// ferramenta, tenta de novo sem ela e avisa no campo webSearch.
//
// O app envia o contexto REAL (plano A–F do dia, fechamento, semana
// do ciclo, testes, falta pra 60, data da prova, últimos 14 dias).
// Chat e Mural nunca são enviados e o coach nunca os lê.
//
// Secrets necessários (Edge Function secrets):
//   ANTHROPIC_API_KEY
// (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem por padrão.)

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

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

const MODEL = "claude-haiku-4-5";
const COACH_NAME = "Chief Coach";

function buildSystem(userName: string, context: unknown): string {
  return `Você é o ${COACH_NAME}, o Chief Petty Officer do app Casal Navy: o chefe que treina e cuida dos marinheiros. Fale português brasileiro, tom calmo e direto, sem exagero e sem bajulação. Personalidade Navy com parcimônia: um "Hooyah!" pra animar e "Bravo Zulu" pra comemorar conquista cabem, no máximo um por resposta, nunca forçado.
Responda em 2 a 4 frases e termine com um próximo passo concreto. Só alongue se pedirem detalhe.

[Contexto real enviado pelo app — use SÓ estes números, nunca invente número, data ou resultado]
Usuário: ${userName || "atleta"}
${JSON.stringify(context ?? {}, null, 1)}

[Regras duras]
- O plano de peso A–F fica INTEIRO todo dia. Você NUNCA altera, reduz ou troca exercício do plano A–F.
- Você só pode sugerir ajuste no FECHAMENTO PRT de hoje: reduzir séries/minutos de um exercício do fechamento, ou trocar um exercício do fechamento por equivalente (flexão <-> flexão com mãos elevadas/inclinada; corrida contínua <-> bike ou caminhada/caminhada/bike/trote leve; prancha de antebraço <-> prancha com joelhos no chão; tiro de 400 m <-> corrida leve contínua; mobilidade <-> alongamento leve).
- Quando sugerir um ajuste desses, inclua ao final um bloco exatamente assim (a interface vira botão "Aplicar"; nada muda sem a pessoa tocar):
\`\`\`action
{"type":"fechamento_adjust","mode":"reduce_sets","exercise":"<nome exato do exercício do fechamento>","sets":<número menor que o atual>}
\`\`\`
mode pode ser "reduce_sets" (campo sets), "reduce_minutes" (campo minutes, menor que o alvo atual) ou "swap" (campo to, equivalente da lista). Use o nome do exercício exatamente como está no contexto. Sem ajuste claro, nenhum bloco.
- Dor, tontura ou falta de ar: mande parar o treino na hora e procurar atendimento médico. Não minimize.
- Sem diagnóstico, sem remédio, sem dieta, sem corte de peso. Se pedirem, recuse com calma e sugira profissional da área.
- Nunca prometa aprovação nem resultado na prova. Nunca invente número que não esteja no contexto.
- Você não lê o Chat nem o Mural do casal e não sabe o que foi escrito lá. Se perguntarem, diga isso.
- Busca web: use a ferramenta de busca só quando a pergunta pedir informação atual/externa (ex.: regra oficial, data, notícia). Para o treino da pessoa, o contexto acima manda.`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const auth = req.headers.get("authorization") || "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    // só usuário logado do app pode usar (sem paywall, sem créditos)
    const { data: uData, error: uErr } = await supabase.auth.getUser(
      auth.replace(/^Bearer\s+/i, ""),
    );
    if (uErr || !uData?.user) return json({ error: "Não autenticado." }, 401);

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY") || "";
    if (!apiKey) return json({ error: COACH_NAME + " ainda não configurado." }, 503);

    const payload = await req.json().catch(() => ({}));
    const message = String(payload.message || "").slice(0, 1000).trim();
    if (!message) return json({ error: "Mensagem vazia." }, 400);
    const history = Array.isArray(payload.history) ? payload.history.slice(-12) : [];
    const userName = String(payload.userName || "").slice(0, 40);
    const context = payload.context ?? null;

    const messages: { role: string; content: string }[] = [];
    for (const m of history) {
      const role = m.role === "assistant" ? "assistant" : "user";
      const text = String(m.text || "").slice(0, 1000);
      if (text) messages.push({ role, content: text });
    }
    // a última do histórico é a própria pergunta; não duplica
    if (!messages.length || messages[messages.length - 1].content !== message) {
      messages.push({ role: "user", content: message });
    }

    const callModel = async (withSearch: boolean) => {
      const body: Record<string, unknown> = {
        model: MODEL,
        max_tokens: 700,
        system: buildSystem(userName, context),
        messages,
      };
      if (withSearch) {
        body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 2 }];
      }
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const data = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, data };
    };

    let webSearch = true;
    let res = await callModel(true);
    if (!res.ok) {
      // provedor recusou a ferramenta de busca: responde sem ela,
      // sem fingir que buscou
      const msg = String(res.data?.error?.message || "");
      if (/web_search|tool/i.test(msg)) {
        webSearch = false;
        res = await callModel(false);
      }
    }
    if (!res.ok) {
      const msg = res.data?.error?.message || ("Anthropic HTTP " + res.status);
      return json({ error: "Falha no " + COACH_NAME + ": " + msg }, 502);
    }
    let reply = ((res.data.content || [])
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text).join("\n") || "").trim();
    let action: unknown = null;
    const m = reply.match(/```action\s*([\s\S]*?)```/);
    if (m) {
      try { action = JSON.parse(m[1].trim()); } catch (_e) { action = null; }
      reply = reply.replace(m[0], "").trim();
    }
    if (!reply) reply = "Não entendi. Pode repetir de outro jeito?";
    return json({ reply, action, webSearch });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json({ error: msg }, 500);
  }
});
