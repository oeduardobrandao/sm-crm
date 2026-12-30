// supabase/functions/instagram-automation-cron/handler.ts
// Cron de retry/manutenção da automação de comentário ou resposta a story
// -> DM (roda a cada 5 min via pg_cron, migration 20260815000005). Público na Meta: acesso é só
// x-cron-secret, sem CORS (tráfego servidor-a-servidor, padrão de todo cron
// da casa).
//
// Nove fases, nesta ordem, cada uma no seu try/catch: uma fase quebrada NUNCA
// impede as seguintes de rodar. Falhas são acumuladas e reportadas via
// `reportCronFailure` (_shared/triage.ts) no final, se houver alguma; a
// resposta HTTP é sempre 200 com { ok: true, failed: N } -- nunca detalhe
// interno para fora.
//
//   1. Auth (x-cron-secret + timingSafeEqual) -- ANTES de qualquer chamada de
//      banco; `createServiceDb()` só é invocado depois que o segredo confere.
//   2. `fail_ineligible_automation_sends()` -- encerra sends que nunca mais
//      serão elegíveis (janela vencida, 7 dias em comentário e 24 h em
//      story, ou conta inapta).
//   3. Sweep de convergência: `sweep_pending_instagram_automation_links()`
//      liga automações com alvo em post interno que já publicou. Roda ANTES do
//      sweep de eventos órfãos: um evento reprocessado no mesmo tick precisa
//      enxergar o vínculo já estabelecido, senão perde a automação em definitivo.
//   4. Alvo orfao: `reconcile_unlinked_automation_targets()` carimba automacao
//      cujo post alvo virou 'postado' sem media (publicado na mao) e limpa a
//      marca quando ela nao vale mais; depois notifica as ATIVAS cuja marca
//      passou de 15 min. A carencia existe para que uma media que chegue tarde
//      limpe a marca antes de virar aviso.
//   5. Sweep de eventos órfãos: `instagram_webhook_events` nunca normalizados
//      (processed_at NULL) há mais de 10 min -> reprocessa via
//      `processDelivery` (Task 9), idempotente por natureza (claims caem em
//      conflito). Vale para comentário e story (`kind`).
//   6. Retries: `claim_retryable_automation_sends(25)` -> `executeSend`
//      (Task 9, a MESMA máquina de estados do webhook) para cada linha
//      claimada.
//   7. Re-check diário de assinaturas: contas com automação ativa cuja
//      `comments_subscribed_at` ou `messages_subscribed_at` passou de 24h ->
//      UM `fetchSubscribedFields` (Task 6) por conta; cada carimbo vencido é
//      avaliado sozinho: campo ausente -> limpa a coluna + notifica
//      (`subscription_lost`; por `messages`, só cliente com automação de story
//      ativa); presente -> renova o carimbo. Nunca faz POST.
//   7b. Assinatura de `messages`: contas aptas com automação de story ativa, de
//      workspace com `feature_instagram_automation` e `feature_instagram_story_automation`, e
//      `messages_subscribed_at` nulo (conectadas antes do gatilho de story, ou
//      que a fase 7 acabou de limpar) -> POST dos dois campos + GET, carimba só
//      o confirmado. Até 10 contas por tick, em rodízio. Falha de uma conta (token
//      ou Graph) fica só no log; erro de banco conta como falha do cron.
//   8. Purge: eventos processados há mais de 30 dias e respostas a story (texto
//      de DM) com mais de 30 dias, processadas ou não.
import { createProcessDelivery, executeSend } from "../instagram-webhook/process.ts";
import type { ClaimedSend } from "../instagram-webhook/process.ts";
import type { EventRow } from "../instagram-webhook/handler.ts";
import {
  fetchSubscribedFields,
  IgApiError,
  STORY_WEBHOOK_FIELDS,
  subscribeToAutomationFields,
} from "../_shared/instagram-messaging.ts";
import type { IgMessagingDeps } from "../_shared/instagram-messaging.ts";
import { IG_OPTIONAL_SCOPES } from "../_shared/instagram-scopes.ts";
import { decryptToken as defaultDecryptToken } from "../_shared/instagram-publish-utils.ts";
import { effectivePlanFeature } from "../_shared/entitlements-rpc.ts";
import { notifyAutomationFailure } from "../_shared/automation-notify.ts";
import { reportCronFailure } from "../_shared/triage.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const CRON_NAME = "instagram-automation-cron";
const SWEEP_LIMIT = 50;
const SWEEP_STALE_MS = 10 * 60 * 1000;
const RETRY_LIMIT = 25;
const SUBSCRIPTION_STALE_MS = 24 * 60 * 60 * 1000;
const STORY_SUBSCRIBE_LIMIT = 10;
// Intervalo do pg_cron (migration 20260815000005): passo do rodízio da fase 7b.
const TICK_MS = 5 * 60 * 1000;
const PURGE_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const UNLINKED_GRACE_MS = 15 * 60 * 1000;
// Teto por tick, no padrão de SWEEP_LIMIT/RETRY_LIMIT. O select é ORDER BY
// target_unlinked_at ASC LIMIT 50 sem cursor nem offset: o mesmo lote das 50
// mais antigas volta em todo tick, e as posições 51+ não são sequer selecionadas
// enquanto as primeiras 50 não forem resolvidas por ação humana (re-mirar) ou o
// post deixar de ser órfão. O teto existe para o handler não estourar o wall
// clock no backfill do primeiro tick depois do deploy, e a ordenação prioriza
// quem espera há mais tempo. Um backlog maior que o teto avança conforme as
// automações mais antigas forem resolvidas.
const UNLINKED_LIMIT = 50;

export interface InstagramAutomationCronDeps {
  cronSecret: string;
  createServiceDb: () => SupabaseClient;
  timingSafeEqual: (a: string, b: string) => boolean;
  fetchFn?: typeof fetch;
  decryptToken?: (t: string) => Promise<string>;
  now?: () => Date;
}

interface CronErrorEntry {
  accountId?: string;
  error: string;
}

interface AutomationRefRow {
  client_id: number;
  conta_id: string;
  trigger_kind?: string;
}

interface AccountTokenRow {
  id: string;
  encrypted_access_token: string;
}

interface StaleAccountRow extends AccountTokenRow {
  client_id: number;
  comments_subscribed_at?: string | null;
  messages_subscribed_at?: string | null;
}

interface ReconcileUnlinkedCounts {
  marked: number;
  cleared: number;
}

interface UnlinkedAutomationRow {
  id: string;
  conta_id: string;
  client_id: number;
  name: string;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Também para o erro do PostgREST que `effectivePlanFeature` relança como veio: um
// objeto simples com `message`, que errMessage escreveria "[object Object]".
function rpcErrMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(err);
}

// O carimbo de `messages` é o que deixa o webhook gravar resposta a story da conta (as DMs
// chegam de toda conta conectada, ver _shared/instagram-messaging.ts): só para workspace que
// pode mandar a DM de story, isto é, com as duas flags (as mesmas do envio em executeSend).
async function storyAutomationAllowed(svc: SupabaseClient, contaId: string): Promise<boolean> {
  return await effectivePlanFeature(svc, contaId, "feature_instagram_automation") &&
    await effectivePlanFeature(svc, contaId, "feature_instagram_story_automation");
}

/** Fase 4: reconcilia a marca de alvo orfao e notifica o que passou da carencia. */
export async function runUnlinkedPhase(svc: SupabaseClient, now: Date): Promise<void> {
  const { data: countsData, error: rpcErr } = await svc
    .rpc("reconcile_unlinked_automation_targets")
    .single();
  if (rpcErr) throw new Error(errMessage(rpcErr));
  const counts = countsData as ReconcileUnlinkedCounts | null;
  console.log(
    `[${CRON_NAME}] reconcile_unlinked_automation_targets: ${counts?.marked ?? 0} marcada(s), ${counts?.cleared ?? 0} limpa(s)`,
  );

  const cutoff = new Date(now.getTime() - UNLINKED_GRACE_MS).toISOString();
  const { data: orfasData, error: selErr } = await svc
    .from("instagram_comment_automations")
    .select("id, conta_id, client_id, name")
    .eq("ativo", true)
    .is("ig_media_id", null)
    .not("target_unlinked_at", "is", null)
    .lt("target_unlinked_at", cutoff)
    .order("target_unlinked_at", { ascending: true })
    .limit(UNLINKED_LIMIT);
  if (selErr) throw new Error(errMessage(selErr));
  const orfas = (orfasData ?? []) as UnlinkedAutomationRow[];

  for (const a of orfas) {
    // `svc as any` porque notifyAutomationFailure tipa o cliente
    // estruturalmente (DbClient local, automation-notify.ts:8) e o SupabaseClient
    // nao casa direto. E o MESMO cast que o call site existente ja usa
    // (fase 7, re-check de assinaturas, abaixo): siga o padrao, nao invente um
    // tipo novo.
    await notifyAutomationFailure(svc as any, {
      contaId: a.conta_id,
      clientId: a.client_id,
      reason: "target_never_published",
      extraMetadata: { automation_id: a.id, automation_name: a.name },
    });
  }
}

/**
 * Fase 7b: assina `messages` nas contas já conectadas dos clientes com automação de
 * story ativa, só em workspace com as duas flags do envio de story. Devolve as flags que não deu
 * para ler (aquele workspace fica para o próximo tick) e os carimbos que o banco recusou;
 * lança se uma das buscas falhar.
 * Tem a própria busca de automações: reusar a da fase 7 pularia esta fase em silêncio
 * quando ela falha, e o teto de linhas do PostgREST sobre TODAS as ativas poderia deixar
 * clientes de story de fora.
 * Falha de token ou da Graph numa conta só vai para o log: ela é tentada de novo a cada
 * tick, e como falha do cron viraria um e-mail de alerta a cada 5 minutos, sem fim.
 *
 * Rodízio: não há coluna de "última tentativa", e um ORDER BY com LIMIT 10 deixaria dez
 * contas que nunca confirmam travando as demais para sempre. Por isso busca todas as
 * pendentes em ordem estável de id e tenta uma janela circular de 10 que anda 10
 * posições a cada tick: com N pendentes, todas são tentadas em cerca de N/10 ticks.
 */
async function upgradeStorySubscriptions(
  svc: SupabaseClient,
  deps: { msgDeps: IgMessagingDeps; decryptToken: (t: string) => Promise<string>; now: Date },
): Promise<CronErrorEntry[]> {
  const { data: automationRows, error: autoErr } = await svc
    .from("instagram_comment_automations")
    .select("client_id, conta_id")
    .eq("trigger_kind", "story_reply")
    .eq("ativo", true);
  if (autoErr) throw new Error(errMessage(autoErr));
  const automations = (automationRows ?? []) as AutomationRefRow[];

  const failures: CronErrorEntry[] = [];
  const enabledContas = new Set<string>();
  for (const contaId of new Set(automations.map((a) => a.conta_id))) {
    try {
      if (await storyAutomationAllowed(svc, contaId)) enabledContas.add(contaId);
    } catch (err) {
      console.error(`[${CRON_NAME}] flag de story ilegível (workspace ${contaId}):`, rpcErrMessage(err));
      failures.push({ accountId: contaId, error: `story flag: ${rpcErrMessage(err)}` });
    }
  }
  const storyClientIds = [
    ...new Set(automations.filter((a) => enabledContas.has(a.conta_id)).map((a) => a.client_id)),
  ];
  if (storyClientIds.length === 0) return failures;

  // Mesma aptidão do envio (selectEligibleAccounts em instagram-webhook/process.ts):
  // status ativo e os dois escopos de automação.
  const { data, error } = await svc
    .from("instagram_accounts")
    .select("id, encrypted_access_token")
    .in("client_id", storyClientIds)
    .eq("authorization_status", "active")
    .contains("permissions", [...IG_OPTIONAL_SCOPES])
    .not("encrypted_access_token", "is", null)
    .is("messages_subscribed_at", null)
    .order("id", { ascending: true });
  if (error) throw new Error(errMessage(error));
  const pending = (data ?? []) as AccountTokenRow[];
  if (pending.length === 0) return failures;

  const tick = Math.floor(deps.now.getTime() / TICK_MS);
  const start = (tick * STORY_SUBSCRIBE_LIMIT) % pending.length;
  const batch = [...pending.slice(start), ...pending.slice(0, start)].slice(0, STORY_SUBSCRIBE_LIMIT);

  for (const account of batch) {
    let confirmed: boolean;
    try {
      const token = await deps.decryptToken(account.encrypted_access_token);
      await subscribeToAutomationFields(deps.msgDeps, token, STORY_WEBHOOK_FIELDS);
      confirmed = (await fetchSubscribedFields(deps.msgDeps, token)).includes("messages");
    } catch (err) {
      // Só o tipo do erro: o detalhe da Graph já foi logado por igRequest.
      const reason = err instanceof IgApiError ? `${err.kind}, code ${err.graphCode ?? "?"}` : "erro interno";
      console.error(`[${CRON_NAME}] assinatura de messages falhou (conta ${account.id}): ${reason}`);
      continue;
    }
    if (!confirmed) {
      console.warn(`[${CRON_NAME}] assinatura de messages não confirmada (conta ${account.id})`);
      continue;
    }
    const { error: updErr } = await svc
      .from("instagram_accounts")
      .update({ messages_subscribed_at: deps.now.toISOString() })
      .eq("id", account.id);
    if (updErr) {
      console.error(`[${CRON_NAME}] carimbo de messages falhou (conta ${account.id}):`, errMessage(updErr));
      failures.push({ accountId: account.id, error: `story subscription: ${errMessage(updErr)}` });
    }
  }
  return failures;
}

export function createInstagramAutomationCronHandler(deps: InstagramAutomationCronDeps) {
  const decryptTokenFn = deps.decryptToken ?? defaultDecryptToken;
  const now = deps.now ?? (() => new Date());
  const msgDeps: IgMessagingDeps = { fetchFn: deps.fetchFn };
  // `svc` aqui é `any` (contrato de createProcessDelivery, Task 9): o cast pra
  // baixo pro seu DbClient estrito é interno ao próprio módulo.
  const processDelivery = createProcessDelivery({
    fetchFn: deps.fetchFn,
    decryptToken: decryptTokenFn,
    now,
  });

  return async (req: Request): Promise<Response> => {
    if (!deps.timingSafeEqual(req.headers.get("x-cron-secret") ?? "", deps.cronSecret)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const svc = deps.createServiceDb();
    const nowDate = now();
    let failed = 0;
    const errors: CronErrorEntry[] = [];

    // 2. Sends que nunca mais serão elegíveis (janela vencida / conta inapta).
    try {
      const { data, error } = await svc.rpc("fail_ineligible_automation_sends");
      if (error) throw new Error(errMessage(error));
      console.log(`[${CRON_NAME}] fail_ineligible_automation_sends: ${data ?? 0} encerrado(s)`);
    } catch (err) {
      console.error(`[${CRON_NAME}] fail_ineligible_automation_sends falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `fail_ineligible_automation_sends: ${errMessage(err)}` });
    }

    // 3. Sweep de convergência dos vínculos pendentes. O resolver das
    // automações lê `workflow_posts` SEM lock (evita deadlock com a
    // publicação), então sobra uma janela MVCC: o post publica e uma automação
    // pendente commitada em paralelo não enxerga o media ID (nem o trigger
    // enxerga a automação). A RPC religa o que ficou para trás -- convergência
    // em no máximo 5 min, o intervalo do cron. As guardas de deriva
    // (cliente/plataforma/tipo) são da própria RPC; aqui só chamamos e logamos.
    // Precisa vir ANTES do sweep de eventos órfãos: um evento reprocessado no
    // mesmo tick tem que enxergar o vínculo JÁ estabelecido -- na ordem
    // inversa ele não casaria a automação e o processed_at ficaria carimbado,
    // perdendo o envio em definitivo.
    try {
      const { data, error } = await svc.rpc("sweep_pending_instagram_automation_links");
      if (error) throw new Error(errMessage(error));
      console.log(`[${CRON_NAME}] sweep_pending_instagram_automation_links: ${data ?? 0} vínculo(s) ligado(s)`);
    } catch (err) {
      console.error(`[${CRON_NAME}] sweep_pending_instagram_automation_links falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `sweep_pending_instagram_automation_links: ${errMessage(err)}` });
    }

    // 4. Alvo orfao: reconcilia a marca e notifica depois da carencia.
    try {
      await runUnlinkedPhase(svc, nowDate);
    } catch (err) {
      console.error(`[${CRON_NAME}] fase de alvo orfao falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `unlinked_phase: ${errMessage(err)}` });
    }

    // 5. Sweep de eventos órfãos: nunca normalizados, mais de 10 min parados.
    // Reprocessar é seguro (idempotente): claim_automation_send cai em
    // conflito de comment_id UNIQUE se já tiver rodado antes (story: message_mid).
    // Do mais antigo para o mais novo: sem ordem, quais linhas entram no LIMIT
    // seria imprevisível quando algumas falham sempre.
    // `mayHaveUnprocessedEvents` serve ao purge (fase 8): sweep vazio prova que não há
    // linha antiga sem carimbo; com erro, não dá para saber. Por isso esta busca tem que
    // continuar cobrindo TODA linha sem carimbo mais velha que o corte: um filtro a mais
    // aqui faria o purge de story pular linhas que ninguém mais apaga.
    let mayHaveUnprocessedEvents = true;
    try {
      const staleCutoff = new Date(nowDate.getTime() - SWEEP_STALE_MS).toISOString();
      const { data, error } = await svc
        .from("instagram_webhook_events")
        .select("id, delivery_id, ig_user_id, kind, comment_id, message_mid, raw")
        .is("processed_at", null)
        .lt("received_at", staleCutoff)
        .order("received_at", { ascending: true })
        .limit(SWEEP_LIMIT);
      if (error) throw new Error(errMessage(error));
      const rows = (data ?? []) as EventRow[];
      mayHaveUnprocessedEvents = rows.length > 0;
      if (rows.length > 0) {
        console.log(`[${CRON_NAME}] sweep: ${rows.length} evento(s) órfão(s)`);
        // deno-lint-ignore no-explicit-any
        await processDelivery(svc as any, rows);
      }
    } catch (err) {
      console.error(`[${CRON_NAME}] sweep falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `sweep: ${errMessage(err)}` });
    }

    // 6. Retries: envios com retry vencido ou processing órfão (RPC, Task 3).
    try {
      const { data, error } = await svc.rpc("claim_retryable_automation_sends", { p_limit: RETRY_LIMIT });
      if (error) throw new Error(errMessage(error));
      const claimed = (data ?? []) as ClaimedSend[];
      if (claimed.length > 0) console.log(`[${CRON_NAME}] retries: ${claimed.length} envio(s) claimado(s)`);
      for (const send of claimed) {
        try {
          // deno-lint-ignore no-explicit-any
          await executeSend({ svc: svc as any, fetchFn: deps.fetchFn, decryptToken: decryptTokenFn, now }, send);
        } catch (err) {
          console.error(`[${CRON_NAME}] executeSend falhou (send ${send.send_id}):`, errMessage(err));
          failed++;
          errors.push({ accountId: send.send_id, error: `executeSend: ${errMessage(err)}` });
        }
      }
    } catch (err) {
      console.error(`[${CRON_NAME}] claim_retryable_automation_sends falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `claim_retryable_automation_sends: ${errMessage(err)}` });
    }

    // 7. Re-check diário de assinaturas: contas com AO MENOS uma automação
    // ativa cuja confirmação de subscribed_apps (comments ou messages) passou de
    // 24h.
    // `mayHaveActiveAutomations` serve à fase 7b: lista lida e vazia prova que não há
    // automação de story; com erro, não dá para saber.
    let mayHaveActiveAutomations = true;
    try {
      const { data: automationRows, error: autoErr } = await svc
        .from("instagram_comment_automations")
        .select("client_id, conta_id, trigger_kind")
        .eq("ativo", true);
      if (autoErr) throw new Error(errMessage(autoErr));
      const activeAutomations = (automationRows ?? []) as AutomationRefRow[];
      mayHaveActiveAutomations = activeAutomations.length > 0;
      const storyClientIds = [
        ...new Set(activeAutomations.filter((a) => a.trigger_kind === "story_reply").map((a) => a.client_id)),
      ];

      if (activeAutomations.length > 0) {
        // client_id -> conta_id é 1:1 (FK composta (client_id, conta_id) ->
        // clientes(id, conta_id), Task 2): qualquer automação do cliente serve
        // como representante para a notificação.
        const contaByClient = new Map<number, string>();
        for (const row of activeAutomations) {
          if (!contaByClient.has(row.client_id)) contaByClient.set(row.client_id, row.conta_id);
        }
        const clientIds = [...contaByClient.keys()];

        const subscriptionCutoff = new Date(nowDate.getTime() - SUBSCRIPTION_STALE_MS);
        const cutoffIso = subscriptionCutoff.toISOString();
        const { data: staleRows, error: acctErr } = await svc
          .from("instagram_accounts")
          .select("id, client_id, encrypted_access_token, comments_subscribed_at, messages_subscribed_at")
          .in("client_id", clientIds)
          .eq("authorization_status", "active")
          .or(`comments_subscribed_at.lt.${cutoffIso},messages_subscribed_at.lt.${cutoffIso}`);
        if (acctErr) throw new Error(errMessage(acctErr));
        const staleAccounts = (staleRows ?? []) as StaleAccountRow[];
        const isStale = (stamp: string | null | undefined): boolean =>
          !!stamp && new Date(stamp).getTime() < subscriptionCutoff.getTime();

        for (const account of staleAccounts) {
          try {
            // A linha só volta da busca com ao menos um carimbo vencido: se não é o de
            // messages, é o de comments.
            const messagesDue = isStale(account.messages_subscribed_at);
            const commentsDue = isStale(account.comments_subscribed_at) || !messagesDue;

            const token = await decryptTokenFn(account.encrypted_access_token);
            const fields = await fetchSubscribedFields(msgDeps, token);
            const hasComments = fields.includes("comments");
            const hasMessages = fields.includes("messages");
            const { error } = await svc
              .from("instagram_accounts")
              .update({
                ...(commentsDue ? { comments_subscribed_at: hasComments ? nowDate.toISOString() : null } : {}),
                ...(messagesDue ? { messages_subscribed_at: hasMessages ? nowDate.toISOString() : null } : {}),
              })
              .eq("id", account.id);
            if (error) throw new Error(errMessage(error));

            // Perder `messages` só afeta quem tem automação de story. Um aviso por
            // conta, mesmo com os dois campos perdidos: o remédio é o mesmo.
            const lost = (commentsDue && !hasComments) ||
              (messagesDue && !hasMessages && storyClientIds.includes(account.client_id));
            const contaId = contaByClient.get(account.client_id);
            if (lost && contaId) {
              // deno-lint-ignore no-explicit-any
              await notifyAutomationFailure(svc as any, {
                contaId,
                clientId: account.client_id,
                reason: "subscription_lost",
              });
            }
          } catch (err) {
            console.error(`[${CRON_NAME}] re-check de assinatura falhou (conta ${account.id}):`, errMessage(err));
            failed++;
            errors.push({ accountId: account.id, error: `subscription re-check: ${errMessage(err)}` });
          }
        }
      }
    } catch (err) {
      console.error(`[${CRON_NAME}] re-check de assinaturas falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `subscription re-check: ${errMessage(err)}` });
    }

    // 7b. Assinatura de `messages` nas contas já conectadas com automação de story.
    try {
      const failures = mayHaveActiveAutomations
        ? await upgradeStorySubscriptions(svc, { msgDeps, decryptToken: decryptTokenFn, now: nowDate })
        : [];
      failed += failures.length;
      errors.push(...failures);
    } catch (err) {
      console.error(`[${CRON_NAME}] assinatura de messages falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `story subscription: ${errMessage(err)}` });
    }

    // 8. Purge: eventos já processados há mais de 30 dias.
    const purgeCutoff = new Date(nowDate.getTime() - PURGE_AGE_MS).toISOString();
    try {
      const { error } = await svc
        .from("instagram_webhook_events")
        .delete()
        .not("processed_at", "is", null)
        .lt("received_at", purgeCutoff);
      if (error) throw new Error(errMessage(error));
    } catch (err) {
      console.error(`[${CRON_NAME}] purge falhou:`, errMessage(err));
      failed++;
      errors.push({ error: `purge: ${errMessage(err)}` });
    }

    // Resposta a story guarda texto de DM: sai no mesmo prazo ainda que nunca tenha
    // sido processada (as processadas já saíram no delete acima). Sweep vazio quer
    // dizer que não há linha antiga sem carimbo, então não há o que apagar.
    if (mayHaveUnprocessedEvents) {
      try {
        const { error } = await svc
          .from("instagram_webhook_events")
          .delete()
          .eq("kind", "story_reply")
          .lt("received_at", purgeCutoff);
        if (error) throw new Error(errMessage(error));
      } catch (err) {
        console.error(`[${CRON_NAME}] purge de story falhou:`, errMessage(err));
        failed++;
        errors.push({ error: `purge de story: ${errMessage(err)}` });
      }
    }

    if (failed > 0) {
      await reportCronFailure(svc, CRON_NAME, { failed, errors });
    }

    return new Response(JSON.stringify({ ok: true, failed }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
}
