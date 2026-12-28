// supabase/functions/instagram-webhook/process.ts
// Processador de eventos do webhook: comentário -> DM (`processRow`) e resposta a
// story -> DM (`processStoryRow`). Para cada linha de
// `instagram_webhook_events`: resolve a(s) conta(s) candidata(s), casa
// automações ativas, faz o claim atômico do envio e roda a máquina de estados
// (`executeSend`, REUSADA pelo cron de retry, Task 10). `processDelivery`
// NUNCA lança: cada linha roda no seu próprio try/catch e um crash deixa
// `processed_at` NULL de propósito, para o sweep do cron reprocessar depois.
import type { EventRow } from "./handler.ts";
import { parseWebhookDelivery, storyEventFromRaw, toValidIso } from "./parse.ts";
import {
  matchesKeywords,
  matchesStoryKeywords,
  pickStoryWinner,
  pickWinner,
  storyTargetMatches,
  targetMatches,
} from "../_shared/instagram-comment-matching.ts";
import type { AutomationCandidate, StoryAutomationTarget } from "../_shared/instagram-comment-matching.ts";
import {
  classifyIgError,
  fetchComment,
  fetchMessagingUsername,
  fetchReplies,
  IgApiError,
  replyToComment,
  sendDirectMessage,
  sendPrivateReply,
} from "../_shared/instagram-messaging.ts";
import type { IgMessagingDeps } from "../_shared/instagram-messaging.ts";
import {
  buildCardMessage,
  buildCardText,
  buildFallbackText,
  buildPrivateReplyMessage,
  parseDmButtons,
  parseDmMedia,
} from "../_shared/instagram-dm-payload.ts";
import type { PrivateReplyMessage } from "../_shared/instagram-dm-payload.ts";
import { decryptToken as defaultDecryptToken } from "../_shared/instagram-publish-utils.ts";
import { notifyAutomationFailure } from "../_shared/automation-notify.ts";
import { parsePublicReplies, pickPublicReply } from "../_shared/instagram-public-replies.ts";
import { signGetUrl } from "../_shared/r2.ts";
import { effectivePlanFeature } from "../_shared/entitlements-rpc.ts";

// deno-lint-ignore no-explicit-any
type DbClient = { from: (table: string) => any; rpc: (name: string, params: Record<string, unknown>) => any };

// Teste real (staging 2026-08-15): a doc de private replies lista só
// manage_comments, mas o POST /messages devolve 403 code 10 sem
// manage_messages no token. Elegibilidade exige os DOIS escopos.
const AUTOMATION_SCOPES = [
  "instagram_business_manage_comments",
  "instagram_business_manage_messages",
];
type DmKind = "text" | "buttons" | "buttons_fallback_text" | "card" | "card_fallback_buttons" | "card_fallback_text";

const MAX_ATTEMPTS = 5;
const RETRY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias, janela da private reply
// 24 h a partir da mensagem: janela padrão de DM da Meta. A mesma conta está no SQL
// (claim_retryable_automation_sends / fail_ineligible_automation_sends).
export const STORY_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

// Backoff exponencial em segundos: 1min, 5min, 15min, 1h, 6h. Índice = tentativas
// já feitas ANTES desta (attempts=0 -> 60s na primeira falha).
export const BACKOFF_SECONDS = [60, 300, 900, 3600, 21600];

export interface ProcessDeps {
  fetchFn?: typeof fetch;
  decryptToken?: (t: string) => Promise<string>;
  now?: () => Date;
  hourlyCap?: number;
}

// Snapshot do claim, suficiente para rodar o envio sem re-derivar nada do
// evento original. `send_id` nulo nunca chega aqui: quem chama já tratou
// outcome 'duplicate'/'cooldown' antes de montar isto.
export interface ClaimedSend {
  send_id: string;
  // Exatamente um dos dois, conforme trigger_kind (CHECK ias_kind_key_chk).
  comment_id: string | null;
  message_mid: string | null;
  // Ausente (RPC antiga na janela de deploy) = comentário: compare só com "story_reply".
  trigger_kind: "comment" | "story_reply";
  automation_id: string;
  conta_id: string;
  // Mídia do comentário resolvida no matching (null = desconhecida), ou o id do
  // story respondido; `commenter_id` é o IGSID de quem respondeu. Alimenta a
  // revalidação de ALVO em `executeSend`; no cron vem da própria coluna
  // `media_id` devolvida por `claim_retryable_automation_sends`.
  media_id: string | null;
  commenter_id: string | null;
  comment_created_at: string;
  dm_status: string | null;
  public_reply_status: string | null;
  // Snapshot do sorteio: o texto planejado, persistido no mesmo UPDATE que
  // grava o estado em voo 'unknown'. NULL = ainda não sorteado (primeira
  // tentativa) ou send legado (criado antes desta coluna existir).
  public_reply_text: string | null;
  attempts: number;
  encrypted_access_token: string;
  instagram_user_id: string;
}

interface SendContext {
  svc: DbClient;
  fetchFn?: typeof fetch;
  decryptToken: (t: string) => Promise<string>;
  now: () => Date;
  random?: () => number;
  signMediaUrl?: (key: string) => Promise<string>;
}

interface EligibleAccount {
  id: string;
  client_id: number;
  instagram_user_id: string;
  encrypted_access_token: string;
}

interface AutomationRow extends AutomationCandidate {
  workflow_post_id: number | null;
  keywords: string[];
  dm_message: string;
  public_reply: string | null;
  trigger_kind?: string;
}

interface StoryAutomationRow extends AutomationCandidate, StoryAutomationTarget {
  keywords: string[];
  trigger_kind?: string;
}

interface RevalidatedAutomation {
  ativo: boolean;
  dm_message: string;
  dm_buttons: unknown;
  dm_media: unknown;
  dm_subtitle: string | null;
  public_reply: string | null;
  public_replies: unknown;
  client_id: number;
  ig_media_id: string | null;
  workflow_post_id: number | null;
  trigger_kind?: string;
  story_media_ids: string[] | null;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Campo do webhook que a automação escuta: comentário usa `comments`, resposta a
// story usa `messages`. Cada um tem o próprio carimbo em instagram_accounts.
type WebhookField = "comments" | "messages";

// Mesmos critérios de aptidão em todo o módulo (candidatos do webhook e
// revalidação no envio): status ativo, escopo explícito, assinatura confirmada.
async function selectEligibleAccounts(
  svc: DbClient,
  filter: { instagramUserId?: string; clientId?: number; subscription: WebhookField },
): Promise<EligibleAccount[]> {
  // deno-lint-ignore no-explicit-any
  let q: any = svc
    .from("instagram_accounts")
    .select("id, client_id, instagram_user_id, encrypted_access_token")
    .eq("authorization_status", "active")
    .contains("permissions", AUTOMATION_SCOPES)
    .not(`${filter.subscription}_subscribed_at`, "is", null);
  if (filter.instagramUserId !== undefined) {
    // entry.id do webhook é o ID PROFISSIONAL (professional_account_id);
    // instagram_user_id (app-scoped) fica como fallback para contas em que os
    // dois espaços de ID coincidem. Como o valor entra na expressão do .or(),
    // qualquer caractere fora do conjunto seguro (ids reais são dígitos)
    // devolve zero candidatos em vez de arriscar a sintaxe do PostgREST.
    if (!/^[A-Za-z0-9_-]+$/.test(filter.instagramUserId)) return [];
    q = q.or(
      `professional_account_id.eq.${filter.instagramUserId},instagram_user_id.eq.${filter.instagramUserId}`,
    );
  }
  if (filter.clientId !== undefined) q = q.eq("client_id", filter.clientId);
  const { data, error } = await q;
  if (error) throw new Error(`instagram_accounts (candidatos): ${errMessage(error)}`);
  return (data ?? []) as EligibleAccount[];
}

// Devolve também o professional_account_id: o endpoint de private reply é
// POST /<IG_ID_PROFISSIONAL>/messages -- com o ID app-scoped o Graph responde
// 403 code 10 ("Application does not have permission for this action").
async function getEligibleAccount(
  svc: DbClient,
  clientId: number,
  subscription: WebhookField,
): Promise<{ id: string; professional_account_id: string | null } | null> {
  const { data, error } = await svc
    .from("instagram_accounts")
    .select("id, professional_account_id")
    .eq("client_id", clientId)
    .eq("authorization_status", "active")
    .contains("permissions", AUTOMATION_SCOPES)
    .not(`${subscription}_subscribed_at`, "is", null)
    .maybeSingle();
  if (error) throw new Error(`instagram_accounts (aptidão): ${errMessage(error)}`);
  return (data ?? null) as { id: string; professional_account_id: string | null } | null;
}

async function stampProcessed(svc: DbClient, rowId: string, now: Date): Promise<void> {
  const { error } = await svc
    .from("instagram_webhook_events")
    .update({ processed_at: now.toISOString() })
    .eq("id", rowId);
  if (error) throw new Error(`instagram_webhook_events (stamp): ${errMessage(error)}`);
}

// Resposta a story de conta que deixou de usar a automação entre a gravação e o
// processamento (o handler nem grava a de quem não aderiu): o texto é conversa privada e
// não há nada a processar, então a linha sai em vez de esperar a limpeza. O log (para o
// piloto saber por que uma resposta não virou DM) leva só o id da nossa linha e o motivo:
// nunca o texto, o remetente, o mid, o story ou a conta da Meta.
type DeleteReason = "no_account" | "no_story_automation";

async function deleteEvent(svc: DbClient, rowId: string, reason: DeleteReason): Promise<void> {
  const { error } = await svc.from("instagram_webhook_events").delete().eq("id", rowId);
  if (error) throw new Error(`instagram_webhook_events (delete): ${errMessage(error)}`);
  console.log(`[instagram-webhook] resposta a story ${rowId} apagada: ${reason}`);
}

// Contas aptas a story de um id da Meta e as automações de story ativas dos clientes delas.
// As duas listas com conteúdo = a conta aderiu ao gatilho de story: a mesma regra decide o
// que o webhook pode gravar (`selectStoryOptIns`) e o que o processador responde.
async function selectStoryTargets(
  svc: DbClient,
  igUserId: string,
): Promise<{ candidates: EligibleAccount[]; automations: StoryAutomationRow[] }> {
  const candidates = await selectEligibleAccounts(svc, { instagramUserId: igUserId, subscription: "messages" });
  if (candidates.length === 0) return { candidates, automations: [] };
  const { data, error } = await svc
    .from("instagram_comment_automations")
    .select(
      "id, conta_id, client_id, ig_media_id, workflow_post_id, story_media_ids, keywords, trigger_kind, created_at",
    )
    .eq("ativo", true)
    .eq("trigger_kind", "story_reply")
    .in("client_id", [...new Set(candidates.map((c) => c.client_id))]);
  if (error) throw new Error(`instagram_comment_automations (story): ${errMessage(error)}`);
  const automations = ((data ?? []) as StoryAutomationRow[]).filter((a) => a.trigger_kind === "story_reply");
  return { candidates, automations };
}

/**
 * Dos ids de conta de uma entrega, os que aderiram ao gatilho de story. O handler chama
 * ANTES de gravar: a Meta entrega as DMs de toda conta conectada ao app, e resposta a story
 * de quem não aderiu não pode ir ao banco. Lança em erro de leitura (o handler responde 500
 * e a Meta reentrega), nunca devolve "pode gravar" na dúvida.
 */
// deno-lint-ignore no-explicit-any
export async function selectStoryOptIns(svc: any, igUserIds: string[]): Promise<Set<string>> {
  const optedIn = new Set<string>();
  for (const igUserId of new Set(igUserIds)) {
    const { automations } = await selectStoryTargets(svc as DbClient, igUserId);
    if (automations.length > 0) optedIn.add(igUserId);
  }
  return optedIn;
}

// Plano efetivo do workspace. Comentário lê só a flag de automação; story exige também a
// do gatilho de story.
async function planAllowsSend(svc: DbClient, contaId: string, isStory: boolean): Promise<boolean> {
  // DbClient is the structural subset of SupabaseClient this module uses.
  const planSvc = svc as unknown as Parameters<typeof effectivePlanFeature>[0];
  if (!(await effectivePlanFeature(planSvc, contaId, "feature_instagram_automation"))) return false;
  return !isStory || await effectivePlanFeature(planSvc, contaId, "feature_instagram_story_automation");
}

// Conflito cross-workspace: mais de uma workspace com automação casando o mesmo
// evento -> fail-closed, ninguém envia, notifica cada workspace.
async function notifyIfWorkspaceConflict(
  svc: DbClient,
  matched: Array<{ conta_id: string; client_id: number }>,
): Promise<boolean> {
  const contaIds = [...new Set(matched.map((m) => m.conta_id))];
  if (contaIds.length <= 1) return false;
  for (const contaId of contaIds) {
    const representative = matched.find((m) => m.conta_id === contaId)!;
    await notifyAutomationFailure(svc, {
      contaId,
      clientId: representative.client_id,
      reason: "duplicate_account_conflict",
    });
  }
  return true;
}

// Throttle interno: sends com DM enviada na última hora, das automações do mesmo
// cliente (não só a que casou), de comentário e de story somados. Consulta
// DEDICADA, sem filtro de `ativo`: uma automação pausada continua contando para o
// teto -- ela pode ter disparado 690 DMs e sido pausada logo depois, e uma segunda
// automação ativa do MESMO cliente não pode contornar o teto só porque a lista do
// matching (filtrada `ativo=true`) não a enxerga mais. Devolve true quando o teto
// foi atingido e o send já ficou agendado para depois.
async function deferIfOverHourlyCap(
  svc: DbClient,
  args: { clientId: number; sendId: string; now: Date; hourlyCap: number },
): Promise<boolean> {
  const { data: clientAutomationRows, error: clientAutoErr } = await svc
    .from("instagram_comment_automations")
    .select("id")
    .eq("client_id", args.clientId);
  if (clientAutoErr) {
    throw new Error(`instagram_comment_automations (throttle): ${errMessage(clientAutoErr)}`);
  }
  const clientAutomationIds = ((clientAutomationRows ?? []) as Array<{ id: string }>).map((a) => a.id);
  const hourAgoIso = new Date(args.now.getTime() - 60 * 60 * 1000).toISOString();
  const { count, error: countErr } = await svc
    .from("instagram_automation_sends")
    .select("id", { count: "exact", head: true })
    .eq("dm_status", "sent")
    .gt("updated_at", hourAgoIso)
    .in("automation_id", clientAutomationIds);
  if (countErr) throw new Error(`instagram_automation_sends (throttle): ${errMessage(countErr)}`);
  if ((count ?? 0) < args.hourlyCap) return false;
  const { error: throttleErr } = await svc
    .from("instagram_automation_sends")
    .update({ status: "retry", next_attempt_at: new Date(args.now.getTime() + 10 * 60 * 1000).toISOString() })
    .eq("id", args.sendId);
  if (throttleErr) throw new Error(`instagram_automation_sends (throttle update): ${errMessage(throttleErr)}`);
  return true;
}

interface RowCtx {
  decryptTokenFn: (t: string) => Promise<string>;
  now: () => Date;
  hourlyCap: number;
  msgDeps: IgMessagingDeps;
  fetchFn?: typeof fetch;
}

async function processRow(svc: DbClient, row: EventRow, ctx: RowCtx): Promise<void> {
  // Linha de story lida sem `kind`: lança para ficar sem carimbo, em vez de ser dada
  // como processada sem ninguém responder.
  if (row.comment_id === null) throw new Error("evento de comentário sem comment_id");
  const nowDate = ctx.now();

  // 1. Candidatos: contas aptas para este ig_user_id.
  const candidates = await selectEligibleAccounts(svc, { instagramUserId: row.ig_user_id, subscription: "comments" });
  if (candidates.length === 0) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // `raw` é o change ÚNICO já normalizado com sucesso na ingestão (handler.ts);
  // reembrulhar como uma entrega de 1 entry/1 change reusa o parser sem duplicar
  // sua lógica. Se por algum motivo não normalizar de novo, skip seguro.
  const [event] = parseWebhookDelivery({ entry: [{ id: row.ig_user_id, changes: [row.raw] }] });
  if (!event) {
    console.error(`[instagram-webhook] evento ${row.id} não reparseou; skip seguro`);
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 2. Automações ativas dos clientes candidatos (todas — o throttle do passo 9
  // usa esta mesma lista, sem restringir por mídia). O filtro por mídia roda
  // MAIS ABAIXO, só depois do passo 3 -- precisa do mediaId JÁ enriquecido.
  const candidateClientIds = [...new Set(candidates.map((c) => c.client_id))];
  const { data: automationRows, error: autoErr } = await svc
    .from("instagram_comment_automations")
    .select(
      "id, conta_id, client_id, ig_media_id, workflow_post_id, keywords, dm_message, public_reply, trigger_kind, created_at",
    )
    .eq("ativo", true)
    .eq("trigger_kind", "comment")
    .in("client_id", candidateClientIds);
  if (autoErr) throw new Error(`instagram_comment_automations: ${errMessage(autoErr)}`);
  // Conferido também aqui: "todos os stories" tem os dois alvos nulos e passaria por
  // "todos os posts", mandando DM a quem só comentou.
  const automationsAll = ((automationRows ?? []) as AutomationRow[]).filter((a) => a.trigger_kind !== "story_reply");

  // 3. Campos que faltam no payload -> GET de reconciliação (token do 1º candidato).
  // Gatilho = falta commenterId OU text OU mediaId. `mediaId` ENTRA no gatilho:
  // ele alimenta o filtro de automações específicas de post logo abaixo e o
  // `p_media_id` do claim -- um comentário assinado que só omite `value.media.id`
  // (a Meta não garante o campo) faria toda automação de post específico ficar
  // silenciosamente de fora do matching, e uma regra "todos os posts" venceria
  // no lugar dela. `parentId` continua FORA do gatilho: sua ausência no payload
  // da Meta É o sinal normal de "comentário de primeiro nível" (não é campo
  // obrigatório só em replies) -- tratá-la como "faltando" acionaria o GET em
  // todo comentário comum, o caso mais frequente, sem necessidade. Quando o GET
  // roda por outro motivo, `parentId`/timestamp são enriquecidos de graça abaixo
  // mesmo assim.
  let commenterId = event.commenterId;
  let commenterUsername = event.commenterUsername;
  let text = event.text;
  let parentId = event.parentId;
  let mediaId = event.mediaId;
  const valueTimestamp = event.timestamp;
  let getTimestamp: string | undefined;

  if (commenterId === undefined || text === undefined || mediaId === undefined) {
    const token = await ctx.decryptTokenFn(candidates[0].encrypted_access_token);
    const fetched = await fetchComment(ctx.msgDeps, { commentId: row.comment_id, token });
    commenterId = commenterId ?? fetched.from?.id;
    commenterUsername = commenterUsername ?? fetched.from?.username;
    text = text ?? fetched.text;
    parentId = parentId ?? fetched.parent_id;
    mediaId = mediaId ?? fetched.media?.id;
    getTimestamp = fetched.timestamp === undefined ? undefined : toValidIso(fetched.timestamp);
  }

  // Ainda indeterminado após o GET (sem from ou sem text) -> não dá para decidir
  // com segurança; skip sem enviar DM.
  if (commenterId === undefined || text === undefined) {
    console.log(`[instagram-webhook] comentário ${row.comment_id} sem from/text mesmo após GET; skip seguro`);
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // mediaId ainda indeterminado após o GET: NÃO é motivo de skip (from/text já
  // resolvidos) -- segue com mediaId nulo, que só exclui automações específicas
  // de post (uma automação "todos os posts" ainda pode casar); só loga.
  if (mediaId === undefined) {
    console.log(
      `[instagram-webhook] comentário ${row.comment_id} sem media.id mesmo após GET; automações específicas de post ficam de fora`,
    );
  }
  const resolvedMediaId = mediaId ?? null;
  // Alvo: específico/ligado casa só a própria mídia, "todos os posts" casa
  // qualquer uma e pendente (post interno ainda não publicado) nunca casa.
  const automations = automationsAll.filter((a) => targetMatches(a, resolvedMediaId));

  // 4. comment_created_at: timestamp do value, senão do GET, senão o instante
  // do processamento como aproximação conservadora.
  const commentCreatedAt = valueTimestamp ?? getTimestamp ?? nowDate.toISOString();

  // 5. Skips: comentário da própria conta (anti-loop) ou reply.
  if (commenterId === row.ig_user_id || parentId !== undefined) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 6. Matching.
  const matched = automations.filter((a) => matchesKeywords(text as string, a.keywords));
  if (matched.length === 0) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 7. Conflito cross-workspace: ninguém envia.
  if (await notifyIfWorkspaceConflict(svc, matched)) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 8. Claim atômico (desempate determinístico primeiro).
  const winner = pickWinner<AutomationRow>(matched)!;
  const { data: claimRows, error: claimErr } = await svc.rpc("claim_automation_send", {
    p_comment_id: row.comment_id,
    p_automation_id: winner.id,
    p_conta_id: winner.conta_id,
    p_media_id: resolvedMediaId,
    p_commenter_id: commenterId,
    p_commenter_username: commenterUsername ?? null,
    p_comment_text: text,
    p_comment_created_at: commentCreatedAt,
  });
  if (claimErr) throw new Error(`claim_automation_send: ${errMessage(claimErr)}`);
  const claim = ((claimRows ?? []) as Array<{ send_id: string | null; outcome: string }>)[0];
  if (!claim || claim.outcome !== "claimed" || !claim.send_id) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }
  const sendId = claim.send_id;

  // 9. Teto por hora do cliente.
  const deferred = await deferIfOverHourlyCap(svc, {
    clientId: winner.client_id,
    sendId,
    now: nowDate,
    hourlyCap: ctx.hourlyCap,
  });
  if (deferred) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 10. Envio.
  const account = candidates.find((c) => c.client_id === winner.client_id)!;
  const send: ClaimedSend = {
    send_id: sendId,
    comment_id: row.comment_id,
    message_mid: null,
    trigger_kind: "comment",
    automation_id: winner.id,
    conta_id: winner.conta_id,
    media_id: resolvedMediaId,
    commenter_id: commenterId,
    comment_created_at: commentCreatedAt,
    dm_status: null,
    public_reply_status: null,
    public_reply_text: null,
    attempts: 0,
    encrypted_access_token: account.encrypted_access_token,
    instagram_user_id: account.instagram_user_id,
  };

  await executeSend({ svc, fetchFn: ctx.fetchFn, decryptToken: ctx.decryptTokenFn, now: ctx.now }, send);
  await stampProcessed(svc, row.id, nowDate);
}

// Username de quem respondeu, para a lista de contatos. Melhor esforço: qualquer
// falha vira null e a DM sai do mesmo jeito. O log leva só o tipo do erro. Workspace sem
// o plano não consulta o perfil de ninguém: o envio vai fechar sem DM em `executeSend`.
async function fetchReplierUsername(
  svc: DbClient,
  ctx: RowCtx,
  args: { rowId: string; contaId: string; senderId: string; encryptedToken: string },
): Promise<string | null> {
  try {
    if (!(await planAllowsSend(svc, args.contaId, true))) return null;
    const token = await ctx.decryptTokenFn(args.encryptedToken);
    return await fetchMessagingUsername(ctx.msgDeps, { igsid: args.senderId, token });
  } catch (err) {
    const reason = err instanceof IgApiError ? `${err.kind}, code ${err.graphCode ?? "?"}` : "erro interno";
    console.warn(`[instagram-webhook] username indisponível no evento ${args.rowId}: ${reason}`);
    return null;
  }
}

// Irmã de `processRow` para resposta a story. Toda linha termina carimbada ou
// apagada, salvo falha inesperada (que sobe e deixa a linha para o sweep). O log
// só leva o id da linha: nunca o texto nem quem respondeu.
async function processStoryRow(svc: DbClient, row: EventRow, ctx: RowCtx): Promise<void> {
  const nowDate = ctx.now();

  // 1. Contas aptas a receber `messages` e automações de story ativas dos clientes.
  // O handler só grava a resposta de conta que aderiu, mas a automação pode ter sido pausada
  // (ou a conta desconectada) antes deste ponto ou do sweep: aí o evento é apagado.
  const { candidates, automations } = await selectStoryTargets(svc, row.ig_user_id);
  if (candidates.length === 0) {
    await deleteEvent(svc, row.id, "no_account");
    return;
  }
  if (automations.length === 0) {
    await deleteEvent(svc, row.id, "no_story_automation");
    return;
  }

  const event = storyEventFromRaw(row.ig_user_id, row.raw);
  if (!event) {
    console.error(`[instagram-webhook] evento de story ${row.id} não reparseou; skip seguro`);
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 2. Skips: mensagem da própria conta (anti-loop, além do is_echo do parser) ou
  // fora da janela de DM. A ingestão sempre grava um timestamp; se faltar, vale o
  // instante do processamento, como no comentário.
  const messageAt = event.timestamp ?? nowDate.toISOString();
  const tooOld = new Date(messageAt).getTime() <= nowDate.getTime() - STORY_RETRY_WINDOW_MS;
  if (event.senderId === row.ig_user_id || tooOld) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 3. Matching e conflito entre workspaces.
  const matched = automations.filter((a) =>
    storyTargetMatches(a, event.storyId) && matchesStoryKeywords(event.text, a.keywords)
  );
  const winner = pickStoryWinner(matched);
  if (!winner || await notifyIfWorkspaceConflict(svc, matched)) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 4. Claim atômico. O webhook não traz o username de quem respondeu: busca antes,
  // porque o contato é gravado junto com o claim.
  const account = candidates.find((c) => c.client_id === winner.client_id)!;
  const username = await fetchReplierUsername(svc, ctx, {
    rowId: row.id,
    contaId: winner.conta_id,
    senderId: event.senderId,
    encryptedToken: account.encrypted_access_token,
  });
  const { data: claimRows, error: claimErr } = await svc.rpc("claim_story_automation_send", {
    p_message_mid: event.messageMid,
    p_automation_id: winner.id,
    p_conta_id: winner.conta_id,
    p_story_media_id: event.storyId,
    p_sender_id: event.senderId,
    p_sender_username: username,
    p_text: event.text ?? null,
    p_message_at: messageAt,
  });
  if (claimErr) throw new Error(`claim_story_automation_send: ${errMessage(claimErr)}`);
  const claim = ((claimRows ?? []) as Array<{ send_id: string | null; outcome: string }>)[0];
  if (!claim || claim.outcome !== "claimed" || !claim.send_id) {
    await stampProcessed(svc, row.id, nowDate);
    return;
  }

  // 5. Teto por hora do cliente (o mesmo dos comentários) e envio.
  const deferred = await deferIfOverHourlyCap(svc, {
    clientId: winner.client_id,
    sendId: claim.send_id,
    now: nowDate,
    hourlyCap: ctx.hourlyCap,
  });
  if (!deferred) {
    await executeSend({ svc, fetchFn: ctx.fetchFn, decryptToken: ctx.decryptTokenFn, now: ctx.now }, {
      send_id: claim.send_id,
      comment_id: null,
      message_mid: event.messageMid,
      trigger_kind: "story_reply",
      automation_id: winner.id,
      conta_id: winner.conta_id,
      media_id: event.storyId,
      commenter_id: event.senderId,
      comment_created_at: messageAt,
      dm_status: null,
      public_reply_status: null,
      public_reply_text: null,
      attempts: 0,
      encrypted_access_token: account.encrypted_access_token,
      instagram_user_id: account.instagram_user_id,
    });
  }
  await stampProcessed(svc, row.id, nowDate);
}

export function createProcessDelivery(deps: ProcessDeps) {
  const rowCtx: RowCtx = {
    decryptTokenFn: deps.decryptToken ?? defaultDecryptToken,
    now: deps.now ?? (() => new Date()),
    hourlyCap: deps.hourlyCap ?? 700,
    msgDeps: { fetchFn: deps.fetchFn },
    fetchFn: deps.fetchFn,
  };

  // `InstagramWebhookDeps.processDelivery` (handler.ts, Task 8) tipa `svc` com um
  // `DbClient` mais estreito (só `from`, sem `rpc`) do que este módulo precisa
  // internamente. `any` aqui é o boundary deliberado com esse contrato mais
  // largo; o cast pra baixo devolve o tipo estrito (`from` + `rpc`) para todo o
  // resto do arquivo, incluindo `executeSend`.
  // deno-lint-ignore no-explicit-any
  return async (svc: any, rows: EventRow[]): Promise<void> => {
    const client = svc as DbClient;
    for (const row of rows) {
      try {
        if (row.kind === "story_reply") await processStoryRow(client, row, rowCtx);
        else await processRow(client, row, rowCtx);
      } catch (err) {
        // processed_at fica NULL de propósito: o sweep do cron reprocessa esta
        // linha depois. Nunca deixamos um crash subir e derrubar as demais.
        console.error(
          `[instagram-webhook] falha ao processar evento ${row.id} (${
            row.kind === "story_reply" ? "story" : `comment ${row.comment_id}`
          }):`,
          errMessage(err),
        );
      }
    }
  };
}

// Máquina de estados do envio: reusada pelo cron de retry (Task 10) sobre
// sends claimados por `claim_retryable_automation_sends`. NÃO tem o mesmo
// contrato de "nunca lança" de `processDelivery` — quem chama (webhook ou
// cron) decide como lidar com uma falha inesperada de banco.
export async function executeSend(ctx: SendContext, send: ClaimedSend): Promise<void> {
  const nowDate = ctx.now();
  const msgDeps: IgMessagingDeps = { fetchFn: ctx.fetchFn };
  const isStory = send.trigger_kind === "story_reply";
  const windowMs = isStory ? STORY_RETRY_WINDOW_MS : RETRY_WINDOW_MS;
  const windowExpired = (at: Date): boolean =>
    new Date(send.comment_created_at).getTime() <= at.getTime() - windowMs;
  // Falha temporária que não volta mais a ser tentada. A janela de story é curta e já
  // foi conferida na entrada: relê o relógio, que andou durante as chamadas.
  const retriesExhausted = (): boolean =>
    send.attempts >= MAX_ATTEMPTS || windowExpired(isStory ? ctx.now() : nowDate);

  // 0. Story fora da janela de 24 h: a Meta recusaria a DM, então nem tenta. Uma DM
  // que já saiu segue para o fechamento normal.
  if (isStory && send.dm_status !== "sent" && windowExpired(nowDate)) {
    const { error } = await ctx.svc
      .from("instagram_automation_sends")
      .update({ status: "failed", error_code: "reply_window_expired" })
      .eq("id", send.send_id);
    if (error) throw new Error(`instagram_automation_sends (reply_window_expired): ${errMessage(error)}`);
    return;
  }

  // 1. Revalidação: a automação precisa existir e estar ativa; a conta
  // precisa seguir apta. Usa os valores ATUAIS (edições valem até o envio real).
  const { data: automationData, error: autoErr } = await ctx.svc
    .from("instagram_comment_automations")
    .select(
      "ativo, dm_message, dm_buttons, dm_media, dm_subtitle, public_reply, public_replies, client_id, ig_media_id, workflow_post_id, trigger_kind, story_media_ids",
    )
    .eq("id", send.automation_id)
    .maybeSingle();
  if (autoErr) throw new Error(`instagram_comment_automations (revalidação): ${errMessage(autoErr)}`);

  const automation = automationData as RevalidatedAutomation | null;
  if (!automation || !automation.ativo) {
    const { error } = await ctx.svc
      .from("instagram_automation_sends")
      .update({ status: "skipped", skip_reason: "automation_inactive" })
      .eq("id", send.send_id);
    if (error) throw new Error(`instagram_automation_sends (skipped): ${errMessage(error)}`);
    return;
  }

  // 1b. Revalidação de ALVO. O matching roda ANTES do claim: uma automação
  // "todos os posts" que ganhou um send em retry e foi trocada para um alvo
  // específico (ou para um post interno ainda não publicado) mandaria a DM
  // assim mesmo. Só vale enquanto o DM NÃO saiu -- um DM já entregue não é
  // des-entregável, e nesse caso o retry apenas completa a resposta pública
  // como configurado. Cada gatilho tem a própria regra de alvo, e um send nunca
  // sai por uma automação do outro gatilho.
  const sameTrigger = (automation.trigger_kind === "story_reply") === isStory;
  const targetOk = sameTrigger && (isStory
    ? storyTargetMatches(automation, send.media_id ?? "")
    : targetMatches(automation, send.media_id));
  if (send.dm_status !== "sent" && !targetOk) {
    const { error } = await ctx.svc
      .from("instagram_automation_sends")
      .update({ status: "skipped", skip_reason: "target_changed" })
      .eq("id", send.send_id);
    if (error) throw new Error(`instagram_automation_sends (target_changed): ${errMessage(error)}`);
    return;
  }

  const apta = await getEligibleAccount(ctx.svc, automation.client_id, isStory ? "messages" : "comments");
  if (!apta) {
    const { error } = await ctx.svc
      .from("instagram_automation_sends")
      .update({ status: "failed", error_code: "account_unauthorized" })
      .eq("id", send.send_id);
    if (error) throw new Error(`instagram_automation_sends (account_unauthorized): ${errMessage(error)}`);
    return;
  }

  // 1c. Plano: sem `feature_instagram_automation` no plano efetivo do
  // workspace (fim do teste reverso, cliente que deixou de pagar), ou num send
  // de story sem `feature_instagram_story_automation`, nenhuma
  // resposta automática sai, nem a DM nem a resposta pública de um retry. A
  // automação fica como está (nada é desativado) e volta a valer no upgrade.
  // Fica aqui, logo antes do envio, porque o webhook e o cron de retry passam
  // os dois por `executeSend`. Erro ao ler o plano sobe como qualquer falha de
  // banco: o webhook deixa o evento para o sweep e o cron conta a falha.
  if (!(await planAllowsSend(ctx.svc, send.conta_id, isStory))) {
    // Retry com a DM já entregue: a DM não é des-entregável, então o send
    // fecha como 'sent_partial' (a resposta pública não sai), nunca como
    // 'skipped', que diria que nada foi enviado.
    const dmAlreadySent = send.dm_status === "sent";
    // Mesmo critério do fechamento normal (`hadPlanned`, mais abaixo): sem resposta pública
    // planejada, ou com ela já enviada, o send estava completo e fecha como 'sent'.
    const publicReplyPending = !isStory && send.public_reply_status !== "sent" && (
      (send.public_reply_text ?? null) !== null ||
      send.public_reply_status === "unknown" ||
      send.public_reply_status === "failed" ||
      parsePublicReplies(automation.public_replies, automation.public_reply).length > 0
    );
    console.log(
      `[instagram-webhook] plano do workspace ${send.conta_id} sem automação; send ${send.send_id} ${
        dmAlreadySent ? "fechado sem a resposta pública" : "ignorado"
      }`,
    );
    const { error } = await ctx.svc
      .from("instagram_automation_sends")
      .update(
        !dmAlreadySent
          ? { status: "skipped", skip_reason: "plan_feature_off" }
          : publicReplyPending
          ? { status: "sent_partial", skip_reason: "plan_feature_off" }
          : { status: "sent" },
      )
      .eq("id", send.send_id);
    if (error) throw new Error(`instagram_automation_sends (plan_feature_off): ${errMessage(error)}`);
    return;
  }

  // 2. Token (o já resolvido no claim; a revalidação acima só confirma aptidão).
  const token = await ctx.decryptToken(send.encrypted_access_token);

  // 3. DM: private reply no comentário, DM por IGSID na resposta a story. Retry com
  // dm_status já 'sent' pula direto pra resposta pública.
  // `dmDelivered` separa "a Meta aceitou o DM" de "gravamos que aceitou": o
  // try/catch classifica SÓ o resultado de `sendPrivateReply` (a chamada
  // externa); `mark_automation_dm_sent` roda DEPOIS, fora do catch -- uma falha
  // transitória de banco/RPC nessa RPC não pode ser classificada como erro
  // permanente da Graph (Finding 1, P1: isso gravava status='failed' num DM que
  // JÁ tinha sido entregue, e failed nunca é reclamado pelo cron).
  //
  // Com botões (dm_buttons), a lista tem DUAS tentativas: o button template e
  // um fallback de texto puro com as URLs anexadas. O fallback SÓ roda quando
  // o template falha com erro `permanent` (a Meta recusou a forma); qualquer
  // outro kind (transient/timeout/token_expired/already_replied), em qualquer
  // tentativa, cai nas ramificações originais abaixo -- em particular, um
  // retry posterior reconstrói a lista e recomeça do template. Nunca duplica
  // DM: a Meta só aceita uma private reply por comentário. Em story essa trava não
  // existe: um timeout ou crash depois da entrega pode repetir a DM no retry, o que
  // a spec aceita em vez de perder a DM.
  let dmDelivered = send.dm_status === "sent";
  let deliveredKind: DmKind | null = null;
  if (!dmDelivered) {
    const buttons = parseDmButtons(automation.dm_buttons);
    const rawMedia = parseDmMedia(automation.dm_media);
    // Defesa em profundidade: espelha o CHECK de tenant do banco. Key fora do
    // prefixo da própria conta NUNCA é pré-assinada; segue como automação sem
    // mídia (o CHECK impede isso de existir, mas o envio não confia só nele).
    const media = rawMedia && rawMedia.key.startsWith(`automation-media/${send.conta_id}/`) ? rawMedia : null;
    if (rawMedia && !media) {
      console.warn(`[instagram-webhook] dm_media com key fora do tenant no send ${send.send_id}; ignorando mídia`);
    }

    const dmAttempts: Array<{ message: PrivateReplyMessage; kind: DmKind }> = [];
    if (media) {
      // Presign no envio; falha aqui é infra nossa (R2), nunca da Graph ->
      // trata como transient (retry com backoff), sem nenhum POST.
      let imageUrl: string;
      try {
        // A DM vive para sempre no inbox e a Meta pode re-buscar a imagem
        // bem depois do envio; o default de signGetUrl (1h) expiraria antes
        // disso, então usamos um TTL de 7 dias quando não há signMediaUrl
        // injetado (produção).
        imageUrl = ctx.signMediaUrl ? await ctx.signMediaUrl(media.key) : await signGetUrl(media.key, 7 * 24 * 3600);
      } catch (e) {
        console.error(`[instagram-webhook] presign da mídia falhou no send ${send.send_id}:`, errMessage(e));
        if (retriesExhausted()) {
          const { error } = await ctx.svc
            .from("instagram_automation_sends")
            .update({ status: "failed", error_code: "retry_exhausted" })
            .eq("id", send.send_id);
          if (error) throw new Error(`instagram_automation_sends (retry_exhausted): ${errMessage(error)}`);
        } else {
          const backoffSeconds = BACKOFF_SECONDS[send.attempts];
          const { error } = await ctx.svc
            .from("instagram_automation_sends")
            .update({
              status: "retry",
              next_attempt_at: new Date(nowDate.getTime() + backoffSeconds * 1000).toISOString(),
              attempts: send.attempts + 1,
            })
            .eq("id", send.send_id);
          if (error) throw new Error(`instagram_automation_sends (retry): ${errMessage(error)}`);
        }
        return;
      }
      const subtitle = typeof automation.dm_subtitle === "string" && automation.dm_subtitle.trim() !== ""
        ? automation.dm_subtitle.trim()
        : null;
      const cardText = buildCardText(automation.dm_message, subtitle);
      dmAttempts.push({
        message: buildCardMessage(automation.dm_message, subtitle, imageUrl, buttons),
        kind: "card",
      });
      if (buttons.length > 0) {
        dmAttempts.push({
          message: buildPrivateReplyMessage(cardText, buttons),
          kind: "card_fallback_buttons",
        });
        dmAttempts.push({
          message: { text: buildFallbackText(cardText, buttons) },
          kind: "card_fallback_text",
        });
      } else {
        dmAttempts.push({ message: { text: cardText }, kind: "card_fallback_text" });
      }
    } else {
      dmAttempts.push({
        message: buildPrivateReplyMessage(automation.dm_message, buttons),
        kind: buttons.length > 0 ? "buttons" : "text",
      });
      if (buttons.length > 0) {
        dmAttempts.push({
          message: { text: buildFallbackText(automation.dm_message, buttons) },
          kind: "buttons_fallback_text",
        });
      }
    }

    for (let i = 0; i < dmAttempts.length && !dmDelivered; i++) {
      try {
        const igUserId = apta.professional_account_id ?? send.instagram_user_id;
        const message = dmAttempts[i].message;
        if (isStory) {
          if (!send.commenter_id) throw new IgApiError("send de story sem destinatário", { kind: "permanent" });
          await sendDirectMessage(msgDeps, { igUserId, token, recipientId: send.commenter_id, message });
        } else {
          await sendPrivateReply(msgDeps, { igUserId, token, commentId: send.comment_id as string, message });
        }
        dmDelivered = true;
        deliveredKind = dmAttempts[i].kind;
      } catch (err) {
        const errorKind = classifyIgError(err);
        // "Já respondido" só existe na private reply; numa DM comum nada prova a entrega.
        const kind = isStory && errorKind === "already_replied" ? "permanent" : errorKind;

        if (kind === "permanent" && i + 1 < dmAttempts.length) {
          // A Meta recusou a forma atual (template de cartão ou de botão);
          // avança para a próxima tentativa da cadeia (pode ser outro
          // template ou, na última posição, texto puro).
          const graphCode = err instanceof IgApiError ? err.graphCode : undefined;
          console.warn(
            `[instagram-webhook] ${dmAttempts[i].kind} recusado (permanent, code ${
              graphCode ?? "?"
            }) no send ${send.send_id}; avançando para ${dmAttempts[i + 1].kind}`,
          );
          continue;
        }

        if (kind === "already_replied") {
          // Auto-correção: a Meta já tem uma private reply para este comentário
          // (só existe uma); registra como enviada e segue para a resposta pública.
          // Não sabemos QUAL forma foi aceita -> dm_kind fica NULL.
          dmDelivered = true;
          deliveredKind = null;
        } else if (kind === "token_expired") {
          const { error: acctErr } = await ctx.svc
            .from("instagram_accounts")
            .update({ authorization_status: "expired" })
            .eq("client_id", automation.client_id);
          if (acctErr) throw new Error(`instagram_accounts (expired): ${errMessage(acctErr)}`);
          await notifyAutomationFailure(ctx.svc, {
            contaId: send.conta_id,
            clientId: automation.client_id,
            reason: "token_expired",
          });
          const { error } = await ctx.svc
            .from("instagram_automation_sends")
            .update({ status: "failed", error_code: "token_expired" })
            .eq("id", send.send_id);
          if (error) throw new Error(`instagram_automation_sends (token_expired): ${errMessage(error)}`);
          return;
        } else if (kind === "transient" || kind === "timeout") {
          if (retriesExhausted()) {
            const { error } = await ctx.svc
              .from("instagram_automation_sends")
              .update({ status: "failed", error_code: "retry_exhausted" })
              .eq("id", send.send_id);
            if (error) throw new Error(`instagram_automation_sends (retry_exhausted): ${errMessage(error)}`);
          } else {
            const backoffSeconds = BACKOFF_SECONDS[send.attempts];
            const nextAttemptAt = new Date(nowDate.getTime() + backoffSeconds * 1000).toISOString();
            const { error } = await ctx.svc
              .from("instagram_automation_sends")
              .update({ status: "retry", next_attempt_at: nextAttemptAt, attempts: send.attempts + 1 })
              .eq("id", send.send_id);
            if (error) throw new Error(`instagram_automation_sends (retry): ${errMessage(error)}`);
          }
          return;
        } else {
          // permanent (sem próxima tentativa)
          const { error } = await ctx.svc
            .from("instagram_automation_sends")
            .update({ status: "failed", error_code: "dm_permanent" })
            .eq("id", send.send_id);
          if (error) throw new Error(`instagram_automation_sends (dm_permanent): ${errMessage(error)}`);
          return;
        }
      }
    }

    // FORA do catch/classify: a Meta já aceitou (ou "já respondeu") o DM neste
    // ponto; um erro AQUI é da nossa própria persistência, nunca da Graph.
    // Deixa subir com a linha ainda 'processing' -- o cron reclama depois da
    // janela de staleness e, na reentrada, `sendPrivateReply` bate em
    // "already_replied" (a Meta só aceita uma private reply por comentário):
    // self-heal automático, sem duplicar DM nem marcar failed indevidamente. Em
    // story a reentrada reenvia (duplicata rara aceita, ver acima).
    const { error } = await ctx.svc.rpc("mark_automation_dm_sent", {
      p_send_id: send.send_id,
      p_dm_kind: deliveredKind,
    });
    if (error) throw new Error(`mark_automation_dm_sent: ${errMessage(error)}`);
  }

  // 4. Resposta pública (opcional; NÃO idempotente -> nunca reposta às cegas).
  // Só para comentário: story não tem onde responder em público (`hadPlanned` falso).
  // A variação PLANEJADA é autoritativa: uma vez sorteada e persistida em
  // public_reply_text (no mesmo UPDATE do estado em voo 'unknown'), edições na
  // automação -- inclusive esvaziar o pool -- não mudam o que este send faz.
  const random = ctx.random ?? Math.random;
  const pool = parsePublicReplies(automation.public_replies, automation.public_reply);
  let finalPublicReplyStatus = send.public_reply_status;

  // Normaliza UMA vez: `send.public_reply_text` chega `undefined` (não
  // `null`) na janela de deploy em que a RPC de claim ainda não devolve a
  // coluna nova (schema antigo do cron) ou num rollback -- `!== null` sozinho
  // deixaria passar `undefined` como "tem texto persistido" e degeneraria os
  // guards abaixo. Os três pontos que consultam o snapshot usam `plannedText`.
  const plannedText = send.public_reply_text ?? null;

  // Reconciliador: com texto persistido, casa só contra ele; send legado em
  // voo (criado antes desta versão) casa contra qualquer item do pool atual.
  const matchesPlanned = (t: string | undefined): boolean =>
    plannedText !== null ? t === plannedText : t !== undefined && pool.includes(t);

  // "Havia resposta planejada" decide reconciliação e fechamento: texto
  // persistido, OU estado em voo/failed anterior, OU pool atual não-vazio.
  const hadPlanned = !isStory && (
    plannedText !== null ||
    send.public_reply_status === "unknown" ||
    send.public_reply_status === "failed" ||
    pool.length > 0
  );

  if (hadPlanned && send.public_reply_status !== "sent") {
    if (send.public_reply_status === "unknown") {
      // Reentrada: nunca reposta, só reconcilia via GET replies.
      let found: { id: string } | undefined;
      try {
        const replies = await fetchReplies(msgDeps, { commentId: send.comment_id as string, token });
        found = replies.find((r) => r.from?.id === send.instagram_user_id && matchesPlanned(r.text));
      } catch (reconcileErr) {
        console.error(
          `[instagram-webhook] fetchReplies falhou na reconciliação (reentrada) do send ${send.send_id}:`,
          errMessage(reconcileErr),
        );
      }
      if (found) {
        const { error } = await ctx.svc
          .from("instagram_automation_sends")
          .update({ public_reply_id: found.id, public_reply_status: "sent" })
          .eq("id", send.send_id);
        if (error) throw new Error(`instagram_automation_sends (public_reply reconciled): ${errMessage(error)}`);
        finalPublicReplyStatus = "sent";
      }
      // Não achou -> mantém 'unknown' (já é o valor persistido; nada a regravar).
    } else {
      // Primeira tentativa (ou 'failed' confirmado sem post). Sorteia UMA vez
      // (ou reusa o snapshot de uma rodada 'failed' anterior) e persiste o
      // texto JUNTO com o estado em voo, antes de qualquer chamada externa.
      // `plannedText === null` num retry 'failed' é o caso transicional de um
      // send legado (pré-migration, nunca chegou a persistir texto): nada foi
      // postado ainda, então sortear de novo aqui é inofensivo -- é o mesmo
      // sorteio que uma primeira tentativa faria.
      const planned = plannedText ?? pickPublicReply(pool, random);
      if (planned !== null) {
        const { error: markErr } = await ctx.svc
          .from("instagram_automation_sends")
          .update({ public_reply_status: "unknown", public_reply_text: planned })
          .eq("id", send.send_id);
        if (markErr) {
          throw new Error(`instagram_automation_sends (public_reply em voo): ${errMessage(markErr)}`);
        }
        finalPublicReplyStatus = "unknown";

        // O try/catch classifica SÓ o resultado de `replyToComment` (a chamada
        // externa) -- `replyId` só é atribuído quando a Graph aceita a reply.
        // O UPDATE que grava 'sent' roda DEPOIS, fora do catch: uma falha
        // transitória de banco nesse UPDATE não pode ser classificada como erro
        // permanente da Graph e sobrescrever o 'unknown' já persistido acima
        // (Finding 2, P2 -- isso fechava sent_partial com 'failed' e uma
        // reentrada reconhecia 'failed' como "nunca tentado", arriscando
        // repostar uma reply que a Graph já tinha aceitado).
        let replyId: string | undefined;
        try {
          const result = await replyToComment(msgDeps, {
            commentId: send.comment_id as string,
            token,
            text: planned,
          });
          replyId = result.replyId;
        } catch (err) {
          const kind = classifyIgError(err);
          if (kind === "timeout") {
            // Resultado ambíguo: reconcilia via GET replies procurando a nossa
            // própria reply com o texto planejado. Sem achar (ou erro na
            // reconciliação) -> fica 'unknown' (já gravado acima), nunca posta de novo.
            let found: { id: string } | undefined;
            try {
              const replies = await fetchReplies(msgDeps, { commentId: send.comment_id as string, token });
              found = replies.find((r) => r.from?.id === send.instagram_user_id && r.text === planned);
            } catch (reconcileErr) {
              console.error(
                `[instagram-webhook] fetchReplies falhou na reconciliação do send ${send.send_id}:`,
                errMessage(reconcileErr),
              );
            }
            if (found) {
              const { error } = await ctx.svc
                .from("instagram_automation_sends")
                .update({ public_reply_id: found.id, public_reply_status: "sent" })
                .eq("id", send.send_id);
              if (error) {
                throw new Error(`instagram_automation_sends (public_reply reconciled): ${errMessage(error)}`);
              }
              finalPublicReplyStatus = "sent";
            }
          } else {
            // Erro genuíno e não-ambíguo da PRÓPRIA chamada `replyToComment`
            // (nunca chega aqui por falha de UPDATE -- esse throw está fora
            // deste catch, ver abaixo).
            const { error } = await ctx.svc
              .from("instagram_automation_sends")
              .update({ public_reply_status: "failed" })
              .eq("id", send.send_id);
            if (error) throw new Error(`instagram_automation_sends (public_reply failed): ${errMessage(error)}`);
            finalPublicReplyStatus = "failed";
          }
        }

        if (replyId !== undefined) {
          const { error } = await ctx.svc
            .from("instagram_automation_sends")
            .update({ public_reply_id: replyId, public_reply_status: "sent" })
            .eq("id", send.send_id);
          if (error) throw new Error(`instagram_automation_sends (public_reply sent): ${errMessage(error)}`);
          finalPublicReplyStatus = "sent";
        }
      }
    }
  }

  // 5. Fechamento: 'sent' só quando não havia resposta planejada ou ela saiu.
  const closingStatus = !hadPlanned || finalPublicReplyStatus === "sent" ? "sent" : "sent_partial";
  const { error: closeErr } = await ctx.svc
    .from("instagram_automation_sends")
    .update({ status: closingStatus })
    .eq("id", send.send_id)
    .eq("status", "processing");
  if (closeErr) throw new Error(`instagram_automation_sends (fechamento): ${errMessage(closeErr)}`);
}
