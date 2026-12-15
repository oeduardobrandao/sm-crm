// instagram-webhook/process (Task 9) — processador de eventos + máquina de
// estados do envio. Estilo `tiktok-webhook_test.ts`/`instagram-webhook_test.ts`:
// DI via ProcessDeps/SendContext contra o supabaseMock compartilhado,
// baseDeps com `unreachable` para asserção por omissão. Chamadas de rede
// (Graph API) são roteadas por URL/método via `routedFetch`, já que o único
// ponto de injeção exposto por ProcessDeps é `fetchFn` (o cliente de
// messaging já embute Bearer + AbortSignal.timeout — Task 6).
//
// `processDelivery` (rotina: candidatos -> automações -> matching -> claim ->
// throttle) e `executeSend` (máquina de estados do envio, reusada pelo cron
// da Task 10) são exercitados separadamente: (c) é o único teste que atravessa
// as duas em conjunto, ponta a ponta; os cenários de estado do envio (f)-(i) e
// extras chamam `executeSend` direto com um `ClaimedSend` construído à mão —
// mais simples e isola a máquina de estados da lógica de roteamento.
import { assert, assertEquals } from "./assert.ts";
import { createSupabaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import type { QueryCall } from "../../../test/shared/supabaseMock.ts";
import {
  BACKOFF_SECONDS,
  createProcessDelivery,
  executeSend,
  STORY_RETRY_WINDOW_MS,
} from "../instagram-webhook/process.ts";
import type { ClaimedSend, ProcessDeps } from "../instagram-webhook/process.ts";
import type { EventRow } from "../instagram-webhook/handler.ts";

type Db = ReturnType<typeof createSupabaseQueryMock>;

const IG_USER_ID = "ig-user-1";
const COMMENT_ID = "comment-1";
const MEDIA_ID = "media-1";
const CLIENT_ID = 501;
const CONTA_ID = "11111111-1111-1111-1111-111111111111";
const AUTOMATION_ID = "aaaaaaa1-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const SEND_ID = "55555555-5555-5555-5555-555555555555";
const ENCRYPTED_TOKEN = "enc-token-1";

const FIXED_NOW = new Date("2026-08-14T12:00:00.000Z");
const COMMENT_EPOCH = Math.floor(FIXED_NOW.getTime() / 1000) - 60;
const COMMENT_ISO = new Date(COMMENT_EPOCH * 1000).toISOString();

function unreachable(label: string) {
  return () => {
    throw new Error(`must not be called: ${label}`);
  };
}

function callsFor(db: Db, table: string, operation: string) {
  return db.calls.filter((c: QueryCall) => c.table === table && c.operation === operation);
}

function rpcCallsFor(db: Db, name: string) {
  return db.calls.filter((c: QueryCall) => c.table === `rpc:${name}`);
}

// ── Fetch roteado por URL/método (o único hook de rede exposto é fetchFn) ──

type RouteResult = { status?: number; ok?: boolean; body: unknown } | { timeout: true };
type RouteHandler = () => RouteResult;

function routedFetch(handlers: {
  privateReply?: RouteHandler;
  publicReply?: RouteHandler;
  fetchComment?: RouteHandler;
  fetchReplies?: RouteHandler;
  username?: RouteHandler;
}) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });

    let handler: RouteHandler | undefined;
    if (method === "POST" && url.includes("/messages")) handler = handlers.privateReply;
    else if (method === "GET" && url.includes("/replies?")) handler = handlers.fetchReplies;
    else if (method === "POST" && url.includes("/replies")) handler = handlers.publicReply;
    else if (method === "GET" && url.endsWith("?fields=username")) handler = handlers.username;
    else if (method === "GET") handler = handlers.fetchComment;

    if (!handler) throw new Error(`fetch não mapeado no teste: ${method} ${url}`);
    const result = handler();
    if ("timeout" in result) throw new DOMException("tempo esgotado (teste)", "TimeoutError");
    const { status = 200, ok = status < 400, body } = result;
    return new Response(JSON.stringify(body), { status, statusText: ok ? "OK" : "Erro" });
  }) as unknown as typeof fetch;

  return { fetchFn, calls };
}

const okDecrypt = (t: string) => Promise.resolve(`plain:${t}`);

// ── Fixtures ─────────────────────────────────────────────────────────────

function commentValue(overrides: Record<string, unknown> = {}) {
  return {
    id: COMMENT_ID,
    from: { id: "commenter-1", username: "fulano" },
    media: { id: MEDIA_ID },
    text: "quero a promo",
    created_time: COMMENT_EPOCH,
    ...overrides,
  };
}

function eventRow(valueOverrides: Record<string, unknown> = {}, rowOverrides: Partial<EventRow> = {}): EventRow {
  return {
    id: "row-1",
    delivery_id: "delivery-1",
    ig_user_id: IG_USER_ID,
    comment_id: COMMENT_ID,
    raw: { field: "comments", value: commentValue(valueOverrides) },
    ...rowOverrides,
  };
}

function accountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "acct-row-1",
    client_id: CLIENT_ID,
    instagram_user_id: IG_USER_ID,
    encrypted_access_token: ENCRYPTED_TOKEN,
    ...overrides,
  };
}

function automationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: AUTOMATION_ID,
    conta_id: CONTA_ID,
    client_id: CLIENT_ID,
    ig_media_id: null,
    workflow_post_id: null,
    keywords: ["promo"],
    dm_message: "Aqui está o link da promo!",
    public_reply: "Verifique sua DM!",
    created_at: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

// Shape do SELECT de revalidação de `executeSend` (inclui o ALVO: ig_media_id +
// workflow_post_id). O default é "todos os posts" (ambos nulos), que casa
// qualquer mídia -- inclusive `media_id` nulo.
function revalidatedAutomation(overrides: Record<string, unknown> = {}) {
  return {
    ativo: true,
    dm_message: "msg",
    public_reply: null,
    public_replies: [],
    client_id: CLIENT_ID,
    ig_media_id: null,
    workflow_post_id: null,
    dm_media: null,
    dm_subtitle: null,
    ...overrides,
  };
}

function baseProcessDeps(overrides: Partial<ProcessDeps> = {}): ProcessDeps {
  return {
    fetchFn: unreachable("fetchFn") as unknown as typeof fetch,
    decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string>,
    now: () => FIXED_NOW,
    hourlyCap: 700,
    ...overrides,
  };
}

function baseClaimedSend(overrides: Partial<ClaimedSend> = {}): ClaimedSend {
  return {
    send_id: SEND_ID,
    comment_id: COMMENT_ID,
    automation_id: AUTOMATION_ID,
    conta_id: CONTA_ID,
    media_id: MEDIA_ID,
    commenter_id: "commenter-1",
    comment_created_at: COMMENT_ISO,
    dm_status: null,
    public_reply_status: null,
    public_reply_text: null,
    attempts: 0,
    encrypted_access_token: ENCRYPTED_TOKEN,
    instagram_user_id: IG_USER_ID,
    ...overrides,
  };
}

function baseSendCtx(
  db: Db,
  overrides: Partial<
    {
      fetchFn: typeof fetch;
      decryptToken: (t: string) => Promise<string>;
      now: () => Date;
      random: () => number;
      signMediaUrl: (key: string) => Promise<string>;
    }
  > = {},
) {
  return {
    svc: db as never,
    fetchFn: overrides.fetchFn ?? (unreachable("fetchFn") as unknown as typeof fetch),
    decryptToken: overrides.decryptToken ?? okDecrypt,
    now: overrides.now ?? (() => FIXED_NOW),
    random: overrides.random ?? (() => 0),
    ...(overrides.signMediaUrl !== undefined ? { signMediaUrl: overrides.signMediaUrl } : {}),
  };
}

// ══════════════════════════════ processDelivery ═══════════════════════════

Deno.test("processDelivery: zero contas candidatas -> stamp processed, nada mais é consultado", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  assertEquals(callsFor(db, "instagram_comment_automations", "select").length, 0);
  const stamps = callsFor(db, "instagram_webhook_events", "update");
  assertEquals(stamps.length, 1);
  assert("processed_at" in (stamps[0].payload as Record<string, unknown>));
});

Deno.test("processDelivery: lookup de candidatos casa professional_account_id OU instagram_user_id", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  const [candidates] = callsFor(db, "instagram_accounts", "select");
  const or = candidates.modifiers.find((m) => m.method === "or");
  assertEquals(
    or?.args[0],
    `professional_account_id.eq.${IG_USER_ID},instagram_user_id.eq.${IG_USER_ID}`,
  );
});

Deno.test("processDelivery: ig_user_id fora do conjunto seguro -> stamp direto, sem query de contas", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const row = eventRow({}, { ig_user_id: "1,2)(injeta" });
  await createProcessDelivery(baseProcessDeps())(db as never, [row]);

  assertEquals(callsFor(db, "instagram_accounts", "select").length, 0);
  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery (a): comentário da própria conta -> nenhuma claim RPC", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const row = eventRow({ from: { id: IG_USER_ID, username: "agencia" } });
  await createProcessDelivery(baseProcessDeps())(db as never, [row]);

  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_automation_sends", "update").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery (b): reply (parent_id presente) -> nenhuma claim RPC", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const row = eventRow({ parent_id: "parent-comment-1" });
  await createProcessDelivery(baseProcessDeps())(db as never, [row]);

  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery: nenhuma automação casa a keyword -> stamp, sem claim", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const row = eventRow({ text: "oi tudo bem" });
  await createProcessDelivery(baseProcessDeps())(db as never, [row]);

  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery (c): match feliz -> claim, DM, mark_automation_dm_sent, reply pública, update final sent", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null }); // candidatos
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null }); // passo 2
  db.queueRpc("claim_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  db.queue("instagram_comment_automations", "select", { data: [{ id: AUTOMATION_ID }], error: null }); // throttle: ids do cliente (sem filtro ativo)
  db.queue("instagram_automation_sends", "select", { data: null, error: null, count: 0 }); // throttle: contagem
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ dm_message: "Aqui está o link da promo!", public_reply: "Verifique sua DM!" }),
    error: null,
  }); // revalidação (executeSend)
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null }); // aptidão (executeSend)
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento
  db.queue("instagram_webhook_events", "update", { data: null, error: null }); // stamp

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ body: { message_id: "m1" } }),
    publicReply: () => ({ body: { id: "reply-99" } }),
  });

  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(db as never, [eventRow()]);

  const claimCalls = rpcCallsFor(db, "claim_automation_send");
  assertEquals(claimCalls.length, 1);
  assertEquals(claimCalls[0].payload, {
    p_comment_id: COMMENT_ID,
    p_automation_id: AUTOMATION_ID,
    p_conta_id: CONTA_ID,
    p_media_id: MEDIA_ID,
    p_commenter_id: "commenter-1",
    p_commenter_username: "fulano",
    p_comment_text: "quero a promo",
    p_comment_created_at: COMMENT_ISO,
  });

  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.endsWith("/messages")).length, 1);
  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 1);
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 1);

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 3);
  assertEquals(
    sendUpdates[0].payload,
    { public_reply_status: "unknown", public_reply_text: "Verifique sua DM!" },
    "estado em voo gravado ANTES do POST, com o texto sorteado",
  );
  assertEquals(sendUpdates[1].payload, { public_reply_id: "reply-99", public_reply_status: "sent" });
  assertEquals(sendUpdates[2].payload, { status: "sent" });

  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery (d): outcome cooldown -> stamp, nenhum send tocado além do claim", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "cooldown" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  assertEquals(callsFor(db, "instagram_automation_sends", "select").length, 0, "não deve nem checar o throttle");
  assertEquals(callsFor(db, "instagram_automation_sends", "update").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery: outcome duplicate -> mesmo tratamento que cooldown", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  assertEquals(callsFor(db, "instagram_automation_sends", "select").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery (e): conflito cross-workspace -> nenhuma claim + 2 notificações, fail-closed", async () => {
  const db = createSupabaseQueryMock();
  const CLIENT_ID_2 = 502;
  const CONTA_ID_2 = "22222222-2222-2222-2222-222222222222";
  const AUTOMATION_ID_2 = "aaaaaaa2-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  db.queue("instagram_accounts", "select", {
    data: [accountRow(), accountRow({ id: "acct-row-2", client_id: CLIENT_ID_2 })],
    error: null,
  });
  db.queue("instagram_comment_automations", "select", {
    data: [
      automationRow(),
      automationRow({ id: AUTOMATION_ID_2, conta_id: CONTA_ID_2, client_id: CLIENT_ID_2 }),
    ],
    error: null,
  });
  // notifyAutomationFailure roda 2x (uma por workspace envolvida)
  db.queue("notifications", "select", { data: [], error: null }, { data: [], error: null });
  db.queueRpc(
    "resolve_notification_targets",
    { data: ["user-1"], error: null },
    { data: ["user-2"], error: null },
  );
  db.queueRpc("insert_notification_batch", { data: null, error: null }, { data: null, error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0, "conflito é fail-closed: ninguém envia");
  assertEquals(callsFor(db, "notifications", "select").length, 2);
  assertEquals(rpcCallsFor(db, "resolve_notification_targets").length, 2);
  const inserts = rpcCallsFor(db, "insert_notification_batch");
  assertEquals(inserts.length, 2);
  const contaIdsNotified = inserts.map((c) => (c.payload as Record<string, unknown>).p_workspace_id).sort();
  assertEquals(contaIdsNotified, [CONTA_ID, CONTA_ID_2].sort());
  for (const call of inserts) {
    const payload = call.payload as Record<string, unknown>;
    assertEquals(payload.p_type, "instagram_automation_failed");
    assertEquals((payload.p_metadata as Record<string, unknown>).reason, "duplicate_account_conflict");
  }
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery: throttle horário excedido -> retry sem incrementar attempts, sem executeSend", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null }); // passo 2
  db.queueRpc("claim_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  db.queue("instagram_comment_automations", "select", { data: [{ id: AUTOMATION_ID }], error: null }); // throttle: ids do cliente
  db.queue("instagram_automation_sends", "select", { data: null, error: null, count: 700 });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps({ hourlyCap: 700 }))(db as never, [eventRow()]);

  // executeSend nunca deve rodar: só as duas queries de automações (passo 2 + throttle) tocam essa tabela.
  assertEquals(callsFor(db, "instagram_comment_automations", "select").length, 2);
  assertEquals(callsFor(db, "instagram_accounts", "select").length, 1);

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  const payload = sendUpdates[0].payload as Record<string, unknown>;
  assert(!("attempts" in payload), "throttle não deve incrementar attempts");
  assertEquals(payload.status, "retry");
  assertEquals(payload.next_attempt_at, new Date(FIXED_NOW.getTime() + 10 * 60 * 1000).toISOString());

  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery: throttle inclui automações PAUSADAS do mesmo cliente na contagem (Finding 1)", async () => {
  const db = createSupabaseQueryMock();
  const PAUSED_AUTOMATION_ID = "aaaaaaa9-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null }); // passo 2: só a ativa casa a keyword
  db.queueRpc("claim_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  // Consulta DEDICADA do throttle, sem filtro de `ativo`: devolve a automação
  // ativa que casou (AUTOMATION_ID) E uma PAUSADA do MESMO client_id que já
  // disparou DMs recentes antes de ser pausada. Se a consulta estivesse
  // filtrando por ativo=true (o bug do Finding 1), a pausada nunca apareceria.
  db.queue("instagram_comment_automations", "select", {
    data: [{ id: AUTOMATION_ID }, { id: PAUSED_AUTOMATION_ID }],
    error: null,
  });
  db.queue("instagram_automation_sends", "select", { data: null, error: null, count: 700 });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // throttle retry
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps({ hourlyCap: 700 }))(db as never, [eventRow()]);

  const countCalls = callsFor(db, "instagram_automation_sends", "select");
  assertEquals(countCalls.length, 1);
  const inModifier = countCalls[0].modifiers.find((m) => m.method === "in" && m.args[0] === "automation_id");
  assert(inModifier, "a contagem do throttle precisa filtrar por automation_id");
  const filteredIds = inModifier!.args[1] as string[];
  assert(filteredIds.includes(AUTOMATION_ID), "inclui a automação ativa que casou");
  assert(
    filteredIds.includes(PAUSED_AUTOMATION_ID),
    "inclui a automação PAUSADA do mesmo cliente -- exatamente o bypass do Finding 1",
  );

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals((sendUpdates[0].payload as Record<string, unknown>).status, "retry");
});

Deno.test("processDelivery: from/text faltando -> fetchComment reconcilia e o fluxo segue até o claim", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    fetchComment: () => ({ body: { id: COMMENT_ID, from: { id: "commenter-9", username: "nove" }, text: "quero a promo" } }),
  });

  const row = eventRow({ from: undefined, text: undefined });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(db as never, [row]);

  const claimCalls = rpcCallsFor(db, "claim_automation_send");
  assertEquals(claimCalls.length, 1);
  const payload = claimCalls[0].payload as Record<string, unknown>;
  assertEquals(payload.p_commenter_id, "commenter-9");
  assertEquals(payload.p_comment_text, "quero a promo");
});

Deno.test("processDelivery: from/text ainda indeterminados após o GET -> skip seguro, sem claim", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    fetchComment: () => ({ body: { id: COMMENT_ID } }), // sem from, sem text
  });

  const row = eventRow({ from: undefined, text: undefined });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(db as never, [row]);

  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

// ── media.id ausente no payload (P2, external review) ──────────────────────
// `from`/`text` sozinhos não bastam para pular o GET: `media.id` também entra
// no gatilho, porque alimenta o filtro de automação específica de post e o
// `p_media_id` do claim. Sem isso, um comentário assinado que só omite
// `value.media.id` excluiria silenciosamente toda automação de post específico
// do matching e deixaria uma regra "todos os posts" vencer no lugar dela.

Deno.test("processDelivery: media.id ausente no payload mas presente no GET -> filtro por post usa o valor enriquecido", async () => {
  const db = createSupabaseQueryMock();
  const POST_SPECIFIC_AUTOMATION_ID = "aaaaaaa8-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [
      automationRow(), // "todos os posts" (ig_media_id: null)
      automationRow({ id: POST_SPECIFIC_AUTOMATION_ID, ig_media_id: MEDIA_ID }), // específica do post
    ],
    error: null,
  });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    fetchComment: () => ({ body: { id: COMMENT_ID, media: { id: MEDIA_ID } } }),
  });

  // from/text presentes no payload (não acionariam o GET sozinhos); só media.id falta.
  const row = eventRow({ media: undefined });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(db as never, [row]);

  const claimCalls = rpcCallsFor(db, "claim_automation_send");
  assertEquals(claimCalls.length, 1);
  const payload = claimCalls[0].payload as Record<string, unknown>;
  assertEquals(payload.p_media_id, MEDIA_ID, "media.id do GET alimenta o claim");
  assertEquals(
    payload.p_automation_id,
    POST_SPECIFIC_AUTOMATION_ID,
    "a automação específica do post vence -- sem o fix ela seria excluída do matching e a 'todos os posts' venceria no lugar dela",
  );
});

Deno.test("processDelivery: media.id ausente também no GET -> automação específica de post fica de fora, 'todos os posts' casa (comportamento atual, agora explícito)", async () => {
  const db = createSupabaseQueryMock();
  const POST_SPECIFIC_AUTOMATION_ID = "aaaaaaa8-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [
      automationRow(), // "todos os posts"
      automationRow({ id: POST_SPECIFIC_AUTOMATION_ID, ig_media_id: MEDIA_ID }),
    ],
    error: null,
  });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    fetchComment: () => ({ body: { id: COMMENT_ID } }), // sem media também
  });

  const row = eventRow({ media: undefined });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(db as never, [row]);

  const claimCalls = rpcCallsFor(db, "claim_automation_send");
  assertEquals(claimCalls.length, 1);
  const payload = claimCalls[0].payload as Record<string, unknown>;
  assertEquals(payload.p_media_id, null, "sem media.id em lugar nenhum -> segue com null, não trava o evento");
  assertEquals(payload.p_automation_id, AUTOMATION_ID, "só a automação 'todos os posts' sobra no matching");
});

// ── Alvo em post interno: pendente nunca casa, ligada casa como específica ──

Deno.test("processDelivery: automação pendente (workflow_post_id, sem ig_media_id) NÃO casa nem como 'todos os posts'", async () => {
  const db = createSupabaseQueryMock();
  const PENDING_AUTOMATION_ID = "aaaaaaa0-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [
      // Pendente E mais antiga E com id menor: venceria o desempate se
      // entrasse no matching. Só fica de fora porque o alvo não casa.
      automationRow({
        id: PENDING_AUTOMATION_ID,
        ig_media_id: null,
        workflow_post_id: 77,
        created_at: "2026-07-01T00:00:00.000Z",
      }),
      automationRow(), // "todos os posts" (ambos nulos)
    ],
    error: null,
  });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  const claimCalls = rpcCallsFor(db, "claim_automation_send");
  assertEquals(claimCalls.length, 1);
  assertEquals(
    (claimCalls[0].payload as Record<string, unknown>).p_automation_id,
    AUTOMATION_ID,
    "a pendente aguarda a publicação do post interno; quem dispara é a 'todos os posts'",
  );
});

Deno.test("processDelivery: automação pendente é a ÚNICA candidata -> nenhuma claim", async () => {
  const db = createSupabaseQueryMock();

  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [automationRow({ ig_media_id: null, workflow_post_id: 77 })],
    error: null,
  });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("processDelivery: automação LIGADA (workflow_post_id + ig_media_id) vence a 'todos os posts' na mesma mídia", async () => {
  const db = createSupabaseQueryMock();
  const LINKED_AUTOMATION_ID = "aaaaaaa7-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [
      automationRow(), // "todos os posts", mais antiga
      // Ligada na publicação: ig_media_id preenchido pelo trigger, ponteiro
      // para o post interno preservado. Vale como específica no desempate.
      automationRow({
        id: LINKED_AUTOMATION_ID,
        ig_media_id: MEDIA_ID,
        workflow_post_id: 77,
        created_at: "2026-08-05T00:00:00.000Z",
      }),
    ],
    error: null,
  });
  db.queueRpc("claim_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  const claimCalls = rpcCallsFor(db, "claim_automation_send");
  assertEquals(claimCalls.length, 1);
  assertEquals((claimCalls[0].payload as Record<string, unknown>).p_automation_id, LINKED_AUTOMATION_ID);
});

// ══════════════════════════════ executeSend ════════════════════════════════

Deno.test("executeSend (f): token_expired -> conta marcada expired + notificação + failed, sem reply pública", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ dm_message: "Aqui está o link!", public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_accounts", "update", { data: null, error: null });
  db.queue("notifications", "select", { data: [], error: null });
  db.queueRpc("resolve_notification_targets", { data: ["user-1"], error: null });
  db.queueRpc("insert_notification_batch", { data: null, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ status: 400, ok: false, body: { error: { message: "Error validating access token", code: 190 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const acctUpdates = callsFor(db, "instagram_accounts", "update");
  assertEquals(acctUpdates.length, 1);
  assertEquals(acctUpdates[0].payload, { authorization_status: "expired" });
  assertEquals(
    acctUpdates[0].modifiers.some((m) => m.method === "eq" && m.args[0] === "client_id" && m.args[1] === CLIENT_ID),
    true,
  );

  assertEquals(rpcCallsFor(db, "resolve_notification_targets").length, 1);
  const insertCalls = rpcCallsFor(db, "insert_notification_batch");
  assertEquals(insertCalls.length, 1);
  assertEquals((insertCalls[0].payload as Record<string, unknown>).p_metadata, {
    client_id: CLIENT_ID,
    reason: "token_expired",
  });

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "failed", error_code: "token_expired" });

  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
  assertEquals(fetchCalls.length, 1, "não deve tentar a resposta pública depois de token_expired");
});

Deno.test("executeSend: DM usa professional_account_id no path quando presente (app-scoped só como fallback)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: { id: "acct-row-1", professional_account_id: "17841400000000099" },
    error: null,
  });
  db.queueRpc("mark_automation_dm_sent", { data: null, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ body: { recipient_id: "r1", message_id: "m1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const dmCalls = fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/messages"));
  assertEquals(dmCalls.length, 1);
  assert(
    dmCalls[0].url.includes("/17841400000000099/messages"),
    `path do DM deve usar o ID profissional, não o app-scoped: ${dmCalls[0].url}`,
  );
});

Deno.test("executeSend (g): erro transiente com attempts=0 -> retry com next_attempt_at +60s", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "resposta" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    privateReply: () => ({ status: 500, ok: false, body: { error: { message: "temporary", code: 4 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ attempts: 0 }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, {
    status: "retry",
    next_attempt_at: new Date(FIXED_NOW.getTime() + BACKOFF_SECONDS[0] * 1000).toISOString(),
    attempts: 1,
  });
});

Deno.test("executeSend (h): retry com dm_status='sent' -> NÃO chama sendPrivateReply, só a reply pública", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls: fetchCalls } = routedFetch({
    publicReply: () => ({ body: { id: "reply-1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));

  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
  assertEquals(fetchCalls.filter((c) => c.url.endsWith("/messages")).length, 0);
  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 1);

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 3);
  assertEquals(
    sendUpdates[0].payload,
    { public_reply_status: "unknown", public_reply_text: "Verifique sua DM!" },
    "estado em voo gravado ANTES do POST, com o texto sorteado",
  );
  assertEquals(sendUpdates[1].payload, { public_reply_id: "reply-1", public_reply_status: "sent" });
  assertEquals(sendUpdates[2].payload, { status: "sent" });
});

Deno.test("executeSend (i-1): reply pública timeout + fetchReplies encontra -> sent com id, nunca reposta", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // reconciled sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls: fetchCalls } = routedFetch({
    publicReply: () => ({ timeout: true }),
    fetchReplies: () => ({
      body: { data: [{ id: "reply-found", text: "Verifique sua DM!", from: { id: IG_USER_ID } }] },
    }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 3);
  assertEquals(
    sendUpdates[0].payload,
    { public_reply_status: "unknown", public_reply_text: "Verifique sua DM!" },
    "estado em voo gravado ANTES do POST, com o texto sorteado",
  );
  assertEquals(sendUpdates[1].payload, { public_reply_id: "reply-found", public_reply_status: "sent" });
  assertEquals(sendUpdates[2].payload, { status: "sent" });
  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 1, "nunca reposta");
});

Deno.test("executeSend (i-2): reply pública timeout + fetchReplies NÃO encontra -> unknown, sent_partial, nunca reposta", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo, ANTES do POST)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls: fetchCalls } = routedFetch({
    publicReply: () => ({ timeout: true }),
    fetchReplies: () => ({ body: { data: [] } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 2);
  assertEquals(sendUpdates[0].payload, {
    public_reply_status: "unknown",
    public_reply_text: "Verifique sua DM!",
  });
  assertEquals(sendUpdates[1].payload, { status: "sent_partial" });
  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 1, "nunca reposta");
});

// ── Finding 2 (external review): estado em voo da resposta pública ─────────
// 'unknown' é gravado ANTES da chamada à Graph API (nunca depois), então uma
// reentrada após crash/falha de persistência sempre encontra 'unknown' já
// persistido e NUNCA chama replyToComment de novo -- só reconcilia.

Deno.test("executeSend: grava public_reply_status='unknown' ANTES de chamar replyToComment (ordem verificada)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });

  const sequence: string[] = [];
  db.queue("instagram_automation_sends", "update", () => {
    sequence.push("db:public_reply_status=unknown");
    return { data: null, error: null };
  });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn } = routedFetch({
    publicReply: () => {
      sequence.push("fetch:replyToComment");
      return { body: { id: "reply-1" } };
    },
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));

  assertEquals(
    sequence,
    ["db:public_reply_status=unknown", "fetch:replyToComment"],
    "o estado em voo precisa estar gravado ANTES da chamada externa, nunca depois",
  );
});

Deno.test("executeSend: reentrada com public_reply_status='unknown' -> NÃO chama replyToComment, só reconcilia; achou -> sent", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // reconciled sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  // Sem handler `publicReply`: se o código chamar replyToComment na reentrada,
  // routedFetch lança "fetch não mapeado" e o teste falha -- é a asserção por
  // omissão para "nunca reposta".
  const { fetchFn, calls: fetchCalls } = routedFetch({
    fetchReplies: () => ({
      body: { data: [{ id: "reply-found", text: "Verifique sua DM!", from: { id: IG_USER_ID } }] },
    }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn }),
    baseClaimedSend({ dm_status: "sent", public_reply_status: "unknown" }),
  );

  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 0, "nunca reposta");
  assertEquals(fetchCalls.filter((c) => c.method === "GET" && c.url.includes("/replies?")).length, 1);

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 2);
  assertEquals(sendUpdates[0].payload, { public_reply_id: "reply-found", public_reply_status: "sent" });
  assertEquals(sendUpdates[1].payload, { status: "sent" });
});

Deno.test("executeSend: reentrada com 'unknown' e fetchReplies não encontra -> mantém unknown sem regravar, nunca reposta", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento (único update)

  const { fetchFn, calls: fetchCalls } = routedFetch({
    fetchReplies: () => ({ body: { data: [] } }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn }),
    baseClaimedSend({ dm_status: "sent", public_reply_status: "unknown" }),
  );

  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 0, "nunca reposta");
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1, "não achou -> mantém 'unknown', nada a regravar além do fechamento");
  assertEquals(sendUpdates[0].payload, { status: "sent_partial" });
});

Deno.test("executeSend: erro permanente no DM -> failed/dm_permanent, sem retry", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    privateReply: () => ({ status: 400, ok: false, body: { error: { message: "comment deleted", code: 100 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "failed", error_code: "dm_permanent" });
});

Deno.test("executeSend: transiente com attempts>=5 -> failed/retry_exhausted em vez de retry", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    privateReply: () => ({ status: 500, ok: false, body: { error: { message: "temporary", code: 4 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ attempts: 5 }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "failed", error_code: "retry_exhausted" });
});

Deno.test("executeSend: transiente com comentário criado há mais de 7 dias -> failed/retry_exhausted mesmo com attempts=0", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn } = routedFetch({
    privateReply: () => ({ status: 500, ok: false, body: { error: { message: "temporary", code: 4 } } }),
  });

  const oldComment = new Date(FIXED_NOW.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString();
  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ attempts: 0, comment_created_at: oldComment }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "failed", error_code: "retry_exhausted" });
});

Deno.test("executeSend: automação excluída (sumiu) -> skipped/automation_inactive, sem tocar em conta ou token", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: null, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend(),
  );

  assertEquals(callsFor(db, "instagram_accounts", "select").length, 0);
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "automation_inactive" });
});

Deno.test("executeSend: automação pausada (ativo=false) -> skipped/automation_inactive", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ ativo: false }),
    error: null,
  });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend(),
  );

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "automation_inactive" });
});

// ── Revalidação de ALVO no envio ───────────────────────────────────────────
// O matching roda ANTES do claim: uma automação "todos os posts" que ganhou um
// send em retry e depois foi trocada para um alvo específico (ou para um post
// interno ainda não publicado) mandaria a DM assim mesmo sem esta checagem.

Deno.test("executeSend: alvo virou específico de OUTRA mídia e o DM não saiu -> skipped/target_changed", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ ig_media_id: "media-outra" }),
    error: null,
  });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend(), // media_id = MEDIA_ID
  );

  assertEquals(callsFor(db, "instagram_accounts", "select").length, 0, "nem chega a checar aptidão da conta");
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "target_changed" });
});

// Caso POSITIVO, e não é redundante com os de mismatch: sem ele, um
// `send.media_id` chegando `undefined` (regressão na claim RPC ou no caminho
// que monta o ClaimedSend) faria `targetMatches` devolver false para TODA
// automação específica -- todo retry viraria skipped/target_changed em
// silêncio, com a suíte inteira verde, porque os demais casos ou esperam skip
// ou usam o default global (que casa qualquer coisa, inclusive undefined).
Deno.test("executeSend: alvo específico que CASA o media_id do send -> prossegue e manda a DM", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ ig_media_id: MEDIA_ID }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ body: { message_id: "m1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ media_id: MEDIA_ID }));

  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.endsWith("/messages")).length, 1);
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 1);

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(
    sendUpdates.filter((c) => (c.payload as Record<string, unknown>).skip_reason === "target_changed").length,
    0,
    "alvo que casa NUNCA pode pular",
  );
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

Deno.test("executeSend: alvo virou PENDENTE (post interno não publicado) -> skipped/target_changed", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ ig_media_id: null, workflow_post_id: 77 }),
    error: null,
  });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend(),
  );

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "target_changed" });
});

Deno.test("executeSend: send com media_id nulo + alvo específico -> skipped/target_changed", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ ig_media_id: MEDIA_ID }),
    error: null,
  });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend({ media_id: null }),
  );

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "target_changed" });
});

Deno.test("executeSend: DM JÁ entregue (dm_status='sent') -> alvo trocado NÃO pula; completa a resposta pública", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ ig_media_id: "media-outra", public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls: fetchCalls } = routedFetch({
    publicReply: () => ({ body: { id: "reply-1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(
    sendUpdates.filter((c) => (c.payload as Record<string, unknown>).skip_reason === "target_changed").length,
    0,
    "um DM já entregue não é des-entregável: o retry só completa o que falta",
  );
  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 1);
  assertEquals(sendUpdates.length, 3);
  assertEquals(sendUpdates[2].payload, { status: "sent" });
});

Deno.test("executeSend: conta ficou inapta entre o claim e o envio -> failed/account_unauthorized", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: null, error: null }); // não apta mais
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend(),
  );

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "failed", error_code: "account_unauthorized" });
});

Deno.test("executeSend: sem resposta pública configurada -> fecha 'sent' logo após a DM, sem chamar replyToComment", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento (único update)

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ body: { message_id: "m1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  assertEquals(fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/replies")).length, 0);
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

Deno.test("executeSend: erro não-timeout na resposta pública -> public_reply_status=failed, fecha sent_partial", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // failed
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn } = routedFetch({
    publicReply: () => ({ status: 400, ok: false, body: { error: { message: "comment deleted", code: 100 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 3);
  assertEquals(
    sendUpdates[0].payload,
    { public_reply_status: "unknown", public_reply_text: "Verifique sua DM!" },
    "estado em voo gravado ANTES do POST, com o texto sorteado",
  );
  assertEquals(sendUpdates[1].payload, { public_reply_status: "failed" });
  assertEquals(sendUpdates[2].payload, { status: "sent_partial" });
});

// ── Sorteio persistido e texto autoritativo (Task 3) ────────────────────────

Deno.test("executeSend (pr-1): sorteia do pool, persiste texto+unknown ANTES do POST e posta o sorteado", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: null, public_replies: ["opção A", "opção B"] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // em voo
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls } = routedFetch({
    privateReply: () => ({ body: {} }),
    publicReply: () => ({ body: { id: "reply-1" } }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn, random: () => 0.9 }),
    baseClaimedSend({}),
  );

  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[0].payload, {
    public_reply_status: "unknown",
    public_reply_text: "opção B",
  });
  const publicPost = calls.find((c) => c.method === "POST" && c.url.includes("/replies"));
  assertEquals(JSON.parse(publicPost?.body ?? "null"), { message: "opção B" });
  assertEquals(updates[1].payload, { public_reply_id: "reply-1", public_reply_status: "sent" });
});

Deno.test("executeSend (pr-2): reentrada com texto persistido não re-sorteia e reconcilia por ele", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: null, public_replies: ["outra coisa"] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // reconciled
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls } = routedFetch({
    fetchReplies: () => ({
      body: { data: [{ id: "r-77", text: "texto sorteado antes", from: { id: IG_USER_ID } }] },
    }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn }),
    baseClaimedSend({
      dm_status: "sent",
      public_reply_status: "unknown",
      public_reply_text: "texto sorteado antes",
    }),
  );

  assertEquals(calls.filter((c) => c.method === "POST").length, 0);
  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[0].payload, { public_reply_id: "r-77", public_reply_status: "sent" });
});

Deno.test("executeSend (pr-3): unknown com pool esvaziado ainda reconcilia pelo texto persistido e nunca fecha sent sem achar", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: null, public_replies: [] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls } = routedFetch({
    fetchReplies: () => ({ body: { data: [] } }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn }),
    baseClaimedSend({
      dm_status: "sent",
      public_reply_status: "unknown",
      public_reply_text: "texto sorteado antes",
    }),
  );

  // Reconciliação RODOU (GET replies) mesmo com pool vazio...
  assertEquals(calls.filter((c) => c.method === "GET" && c.url.includes("/replies?")).length, 1);
  // ...não achou, então fecha sent_partial (nunca 'sent').
  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[updates.length - 1].payload, { status: "sent_partial" });
});

Deno.test("executeSend (pr-4): send legado unknown sem texto persistido reconcilia contra o pool", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "legado", public_replies: [] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // reconciled
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn } = routedFetch({
    fetchReplies: () => ({
      body: { data: [{ id: "r-88", text: "legado", from: { id: IG_USER_ID } }] },
    }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn }),
    baseClaimedSend({ dm_status: "sent", public_reply_status: "unknown", public_reply_text: null }),
  );

  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[0].payload, { public_reply_id: "r-88", public_reply_status: "sent" });
});

Deno.test("executeSend (pr-5): retry a partir de 'failed' reusa o texto persistido, nunca re-sorteia do pool atual", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: null, public_replies: ["outra"] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // em voo (regrava o mesmo texto)
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // sent
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls } = routedFetch({
    publicReply: () => ({ body: { id: "reply-5" } }),
  });

  // random aponta para "outra" (o único item do pool atual, distinto do texto
  // persistido) -- se `pickPublicReply` fosse chamado em vez de reusar o
  // snapshot de `send.public_reply_text`, o texto postado seria "outra".
  await executeSend(
    baseSendCtx(db, { fetchFn, random: () => 0 }),
    baseClaimedSend({
      dm_status: "sent",
      public_reply_status: "failed",
      public_reply_text: "texto sorteado antes",
    }),
  );

  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[0].payload, {
    public_reply_status: "unknown",
    public_reply_text: "texto sorteado antes",
  });
  const publicPost = calls.find((c) => c.method === "POST" && c.url.includes("/replies"));
  assertEquals(JSON.parse(publicPost?.body ?? "null"), { message: "texto sorteado antes" });
  assertEquals(updates[1].payload, { public_reply_id: "reply-5", public_reply_status: "sent" });
});

// Blindagem do review de branch (Important #1): `send.public_reply_text`
// chega `undefined` (não `null`) na janela de deploy em que a RPC de claim
// ainda usa o schema antigo (ou num rollback) -- sem normalizar para `null`
// antes dos guards, `undefined !== null` degenera `hadPlanned`/`matchesPlanned`
// e um send SEM resposta pública configurada fecharia 'sent_partial' à toa.
Deno.test("executeSend (pr-6): public_reply_text undefined (RPC antiga) sem automação configurada -> fecha 'sent', não sent_partial", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: null, public_replies: [] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento (único update)

  await executeSend(
    baseSendCtx(db),
    baseClaimedSend({ dm_status: "sent", public_reply_text: undefined as never }),
  );

  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates.length, 1);
  assertEquals(updates[0].payload, { status: "sent" });
});

Deno.test("executeSend: 'já existe private reply' (already_replied) -> auto-correção, mark_automation_dm_sent chamado", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn } = routedFetch({
    privateReply: () => ({
      status: 400,
      ok: false,
      body: { error: { message: "The comment has already received a private reply", code: 10 } },
    }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 1);
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

// ── Persistência pós-envio-aceito NUNCA vira erro permanente da Graph ──────
// (external review, on-PR): o classify-catch tem que embrulhar SÓ a chamada
// externa, nunca a escrita de banco que registra o resultado dela.

Deno.test(
  "executeSend: sendPrivateReply aceito + mark_automation_dm_sent falha -> LANÇA, sem marcar failed (Finding 1, P1)",
  async () => {
    const db = createSupabaseQueryMock();
    db.queue("instagram_comment_automations", "select", {
      data: revalidatedAutomation(),
      error: null,
    });
    db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
    db.queueRpc("mark_automation_dm_sent", { data: null, error: { message: "connection reset" } });

    const { fetchFn } = routedFetch({
      privateReply: () => ({ body: { message_id: "m1" } }),
    });

    let threw = false;
    try {
      await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());
    } catch {
      threw = true;
    }
    assert(threw, "uma falha de persistência da RPC precisa propagar, não ser engolida e reclassificada");

    assertEquals(
      callsFor(db, "instagram_automation_sends", "update").length,
      0,
      "nenhum UPDATE deve rodar -- em especial, NUNCA status='failed' para um DM que a Graph já aceitou; " +
        "a linha fica 'processing' para o cron reclamar e self-heal via already_replied",
    );
  },
);

Deno.test(
  "executeSend: replyToComment aceito + UPDATE 'sent' falha -> LANÇA, public_reply_status permanece 'unknown' (Finding 2, P2)",
  async () => {
    const db = createSupabaseQueryMock();
    db.queue("instagram_comment_automations", "select", {
      data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
      error: null,
    });
    db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
    db.queue("instagram_automation_sends", "update", { data: null, error: null }); // public_reply_status='unknown' (em voo) -- ok
    db.queue("instagram_automation_sends", "update", { data: null, error: { message: "connection reset" } }); // grava 'sent' -- falha

    const { fetchFn } = routedFetch({
      publicReply: () => ({ body: { id: "reply-1" } }),
    });

    let threw = false;
    try {
      await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ dm_status: "sent" }));
    } catch {
      threw = true;
    }
    assert(threw, "uma falha de persistência do UPDATE 'sent' precisa propagar, não ser engolida e reclassificada");

    const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
    assertEquals(sendUpdates.length, 2, "só o pre-write 'unknown' e a tentativa falha de 'sent'");
    assertEquals(sendUpdates[0].payload, {
      public_reply_status: "unknown",
      public_reply_text: "Verifique sua DM!",
    });
    assertEquals(sendUpdates[1].payload, { public_reply_id: "reply-1", public_reply_status: "sent" });
    assertEquals(
      sendUpdates.filter((c) => (c.payload as Record<string, unknown>).public_reply_status === "failed").length,
      0,
      "NUNCA deve sobrescrever com 'failed' -- 'unknown' é o que fica persistido de fato; " +
        "a reentrada reconcilia via GET replies em vez de arriscar repostar",
    );
  },
);

// ══════════════════════ executeSend: dm_buttons (button template) ═════════

const BUTTONS_FIXTURE = [{ title: "Agendar", url: "https://agenda.x" }];
const TEMPLATE_BODY = {
  recipient: { comment_id: COMMENT_ID },
  message: {
    attachment: {
      type: "template",
      payload: {
        template_type: "button",
        text: "Escolha:",
        buttons: [{ type: "web_url", url: "https://agenda.x", title: "Agendar" }],
      },
    },
  },
};

// Reusa `revalidatedAutomation` de propósito: o SELECT de revalidação traz o
// ALVO junto (ig_media_id + workflow_post_id), e sem ele o send pararia em
// `target_changed` antes de qualquer POST -- os botões nunca chegariam à Meta.
function buttonsAutomationSelect(db: Db) {
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ dm_message: "Escolha:", dm_buttons: BUTTONS_FIXTURE }),
    error: null,
  });
}

Deno.test("executeSend: dm_buttons -> POST com button template exato e p_dm_kind='buttons'", async () => {
  const db = createSupabaseQueryMock();
  buttonsAutomationSelect(db);
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ body: { message_id: "m1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const dmCalls = fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/messages"));
  assertEquals(dmCalls.length, 1);
  assertEquals(JSON.parse(dmCalls[0].body ?? "null"), TEMPLATE_BODY);

  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks.length, 1);
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "buttons" });

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

Deno.test("executeSend: template recusado (permanent) -> fallback texto no 2º POST, p_dm_kind='buttons_fallback_text'", async () => {
  const db = createSupabaseQueryMock();
  buttonsAutomationSelect(db);
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  let attempt = 0;
  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () =>
      ++attempt === 1
        ? { status: 400, ok: false, body: { error: { message: "unsupported message payload", code: 100 } } }
        : { body: { message_id: "m2" } },
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const dmCalls = fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/messages"));
  assertEquals(dmCalls.length, 2);
  assertEquals(JSON.parse(dmCalls[0].body ?? "null"), TEMPLATE_BODY);
  assertEquals(JSON.parse(dmCalls[1].body ?? "null"), {
    recipient: { comment_id: COMMENT_ID },
    message: { text: "Escolha:\n\nAgendar: https://agenda.x" },
  });

  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks.length, 1);
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "buttons_fallback_text" });

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

Deno.test("executeSend: permanent no template E no fallback -> failed/dm_permanent com exatamente 2 POSTs", async () => {
  const db = createSupabaseQueryMock();
  buttonsAutomationSelect(db);
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ status: 400, ok: false, body: { error: { message: "no can do", code: 100 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const dmCalls = fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/messages"));
  assertEquals(dmCalls.length, 2, "template + fallback, nada além");

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "failed", error_code: "dm_permanent" });
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
});

Deno.test("executeSend: transient no template -> retry SEM tentar o fallback (1 POST)", async () => {
  const db = createSupabaseQueryMock();
  buttonsAutomationSelect(db);
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ status: 500, ok: false, body: { error: { message: "temporary", code: 4 } } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ attempts: 0 }));

  const dmCalls = fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/messages"));
  assertEquals(dmCalls.length, 1, "transient NÃO dispara o fallback; o retry recomeça do template");

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, {
    status: "retry",
    next_attempt_at: new Date(FIXED_NOW.getTime() + BACKOFF_SECONDS[0] * 1000).toISOString(),
    attempts: 1,
  });
});

Deno.test("executeSend: sem dm_buttons -> body de texto puro e p_dm_kind='text'", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation(),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn, calls: fetchCalls } = routedFetch({
    privateReply: () => ({ body: { message_id: "m1" } }),
  });

  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend());

  const dmCalls = fetchCalls.filter((c) => c.method === "POST" && c.url.includes("/messages"));
  assertEquals(dmCalls.length, 1);
  assertEquals(JSON.parse(dmCalls[0].body ?? "null"), {
    recipient: { comment_id: COMMENT_ID },
    message: { text: "msg" },
  });

  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks.length, 1);
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "text" });
});

// ══════════════════════ executeSend: dm_media (cartão com imagem) ═════════

// A key precisa cair sob o prefixo do próprio tenant (`automation-media/<conta_id>/`)
// -- `baseClaimedSend` usa CONTA_ID como conta_id do send, então a key do
// fixture usa o MESMO CONTA_ID, não um placeholder.
const CARD_MEDIA = {
  key: `automation-media/${CONTA_ID}/img.jpg`,
  content_type: "image/jpeg",
  size_bytes: 5000,
};

const CARD_BODY = {
  recipient: { comment_id: COMMENT_ID },
  message: {
    attachment: {
      type: "template",
      payload: {
        template_type: "generic",
        elements: [{
          title: "msg",
          subtitle: "sub",
          image_url: `https://signed.example.com/${CARD_MEDIA.key}`,
          buttons: [{ type: "web_url", url: "https://a.b", title: "Abrir" }],
        }],
      },
    },
  },
};

Deno.test("executeSend (card-1): com dm_media envia generic template e grava dm_kind card", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({
      dm_media: CARD_MEDIA,
      dm_subtitle: "sub",
      dm_buttons: [{ title: "Abrir", url: "https://a.b" }],
      public_reply: null,
    }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: {} }) });

  await executeSend(
    baseSendCtx(db, { fetchFn, signMediaUrl: (k: string) => Promise.resolve(`https://signed.example.com/${k}`) }),
    baseClaimedSend({}),
  );

  const dmCalls = calls.filter((c) => c.url.includes("/messages"));
  assertEquals(JSON.parse(dmCalls[0].body ?? "null"), CARD_BODY);
  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "card" });
});

Deno.test("executeSend (card-1b): permanent no cartão entrega no button template (dm_kind card_fallback_buttons)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({
      dm_media: CARD_MEDIA,
      dm_subtitle: "sub",
      dm_buttons: [{ title: "Abrir", url: "https://a.b" }],
      public_reply: null,
    }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento

  let attempt = 0;
  const { fetchFn, calls } = routedFetch({
    privateReply: () => {
      attempt++;
      if (attempt <= 1) return { status: 400, ok: false, body: { error: { message: "no", code: 100 } } };
      return { body: {} };
    },
  });

  await executeSend(
    baseSendCtx(db, { fetchFn, signMediaUrl: (k: string) => Promise.resolve(`https://s/${k}`) }),
    baseClaimedSend({}),
  );

  const dmCalls = calls.filter((c) => c.url.includes("/messages"));
  assertEquals(dmCalls.length, 2);
  // 2ª tentativa (a que entrega): button template com o texto do cartão
  const second = JSON.parse(dmCalls[1].body ?? "null");
  assertEquals(second.message.attachment.payload.template_type, "button");
  assertEquals(second.message.attachment.payload.text, "msg\n\nsub");
  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "card_fallback_buttons" });
});

Deno.test("executeSend (card-2): permanent no cartão cai para button template; permanent de novo cai para texto", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({
      dm_media: CARD_MEDIA,
      dm_subtitle: "sub",
      dm_buttons: [{ title: "Abrir", url: "https://a.b" }],
      public_reply: null,
    }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  let attempt = 0;
  const { fetchFn, calls } = routedFetch({
    privateReply: () => {
      attempt++;
      if (attempt <= 2) return { status: 400, ok: false, body: { error: { message: "no", code: 100 } } };
      return { body: {} };
    },
  });

  await executeSend(
    baseSendCtx(db, { fetchFn, signMediaUrl: (k: string) => Promise.resolve(`https://s/${k}`) }),
    baseClaimedSend({}),
  );

  const dmCalls = calls.filter((c) => c.url.includes("/messages"));
  assertEquals(dmCalls.length, 3);
  // 2ª tentativa: button template com o texto do cartão
  const second = JSON.parse(dmCalls[1].body ?? "null");
  assertEquals(second.message.attachment.payload.template_type, "button");
  assertEquals(second.message.attachment.payload.text, "msg\n\nsub");
  // 3ª tentativa: texto puro com links
  const third = JSON.parse(dmCalls[2].body ?? "null");
  assertEquals(typeof third.message.text, "string");
  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "card_fallback_text" });
});

Deno.test("executeSend (card-3): sem botões a cadeia é cartão -> texto (2 POSTs) e permanent duplo falha dm_permanent", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ dm_media: CARD_MEDIA, dm_subtitle: null, public_reply: null }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // failed

  const { fetchFn, calls } = routedFetch({
    privateReply: () => ({ status: 400, ok: false, body: { error: { message: "no", code: 100 } } }),
  });

  await executeSend(
    baseSendCtx(db, { fetchFn, signMediaUrl: (k: string) => Promise.resolve(`https://s/${k}`) }),
    baseClaimedSend({}),
  );

  assertEquals(calls.filter((c) => c.url.includes("/messages")).length, 2);
  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[0].payload, { status: "failed", error_code: "dm_permanent" });
});

Deno.test("executeSend (card-4): falha ao pré-assinar a mídia agenda retry (transient), sem POST", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ dm_media: CARD_MEDIA, dm_subtitle: null, public_reply: null }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // retry

  const { fetchFn, calls } = routedFetch({ privateReply: unreachable("privateReply") });

  await executeSend(
    baseSendCtx(db, { fetchFn, signMediaUrl: () => Promise.reject(new Error("r2 down")) }),
    baseClaimedSend({ attempts: 0 }),
  );

  assertEquals(calls.length, 0);
  const updates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(updates[0].payload, {
    status: "retry",
    next_attempt_at: new Date(FIXED_NOW.getTime() + BACKOFF_SECONDS[0] * 1000).toISOString(),
    attempts: 1,
  });
});

Deno.test("executeSend (card-5): key fora do prefixo do tenant ignora a mídia e envia como hoje", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({
      dm_media: { ...CARD_MEDIA, key: "automation-media/OUTRA-CONTA/img.jpg" },
      dm_subtitle: null,
      public_reply: null,
    }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: {} }) });

  await executeSend(
    baseSendCtx(db, { fetchFn, signMediaUrl: unreachable("signMediaUrl") as never }),
    baseClaimedSend({}),
  );

  const dmCalls = calls.filter((c) => c.url.includes("/messages"));
  assertEquals(JSON.parse(dmCalls[0].body ?? "null").message, { text: "msg" });
  const marks = rpcCallsFor(db, "mark_automation_dm_sent");
  assertEquals(marks[0].payload, { p_send_id: SEND_ID, p_dm_kind: "text" });
});

// ═══════════════ Plano sem automação (teste reverso, Task 9) ═══════════════
// Sem `feature_instagram_automation` no plano efetivo do workspace (fim do
// teste reverso, cliente que deixou de pagar), nenhuma resposta automática
// sai. A regra fica guardada como está e volta a valer no upgrade.

Deno.test("webhook_skips_send_when_feature_off: plano sem automação -> claim, skipped/plan_feature_off, sem DM nem reply", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null }); // candidatos
  db.queue("instagram_comment_automations", "select", { data: [automationRow()], error: null }); // passo 2
  db.queueRpc("claim_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  db.queue("instagram_comment_automations", "select", { data: [{ id: AUTOMATION_ID }], error: null }); // throttle
  db.queue("instagram_automation_sends", "select", { data: null, error: null, count: 0 }); // throttle
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ dm_message: "Aqui está o link da promo!", public_reply: "Verifique sua DM!" }),
    error: null,
  }); // revalidação
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null }); // aptidão
  db.queueRpc("effective_plan_feature", { data: false, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // skipped
  db.queue("instagram_webhook_events", "update", { data: null, error: null }); // stamp

  // fetchFn/decryptToken `unreachable`: nenhuma chamada à Graph pode sair.
  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);

  const gate = rpcCallsFor(db, "effective_plan_feature");
  assertEquals(gate.length, 1);
  assertEquals(gate[0].payload, { ws_id: CONTA_ID, feature_key: "feature_instagram_automation" });

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "plan_feature_off" });
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
  // O evento é carimbado: não pode ficar voltando no sweep de órfãos.
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("rules_untouched_when_feature_off: a automação não é desativada nem editada", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: revalidatedAutomation(), error: null });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("effective_plan_feature", { data: false, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(
    baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
    baseClaimedSend(),
  );

  assertEquals(callsFor(db, "instagram_comment_automations", "update").length, 0);
  assertEquals(callsFor(db, "instagram_comment_automations", "delete").length, 0);
  assertEquals(callsFor(db, "instagram_comment_automations", "upsert").length, 0);
  assertEquals(rpcCallsFor(db, "insert_notification_batch").length, 0);
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "plan_feature_off" });
});

Deno.test("executeSend: retry com DM já enviada e plano sem automação -> fecha sent_partial (nunca relabela a DM entregue como skipped)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: "Verifique sua DM!" }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("effective_plan_feature", { data: false, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  // fetchFn `unreachable` (baseSendCtx): a resposta pública também não sai.
  await executeSend(baseSendCtx(db), baseClaimedSend({ dm_status: "sent", attempts: 1 }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent_partial", skip_reason: "plan_feature_off" });
  assert(sendUpdates[0].modifiers.some((m) => m.method === "eq" && m.args[0] === "id" && m.args[1] === SEND_ID));
});

Deno.test("executeSend: retry com DM já enviada, sem resposta pública planejada e plano sem automação -> fecha sent", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", {
    data: revalidatedAutomation({ public_reply: null, public_replies: [] }),
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("effective_plan_feature", { data: false, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });

  await executeSend(baseSendCtx(db), baseClaimedSend({ dm_status: "sent", attempts: 1 }));

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

Deno.test("executeSend: erro ao ler o plano -> lança (o webhook deixa para o sweep), nada é enviado", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: revalidatedAutomation(), error: null });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  db.queueRpc("effective_plan_feature", { data: null, error: { message: "boom" } });

  let threw = false;
  try {
    await executeSend(baseSendCtx(db), baseClaimedSend());
  } catch {
    threw = true;
  }
  assert(threw, "falha transitória ao ler o plano precisa subir, sem enviar nem gravar skipped");
  assertEquals(callsFor(db, "instagram_automation_sends", "update").length, 0);
});

// ═════════════════════════ Resposta a story -> DM ═════════════════════════
// Mesma máquina do comentário, com destinatário por IGSID, janela de 24 h e sem
// resposta pública. O mock do banco ignora filtros: o que depende de `.eq`/`.not`
// é conferido nos modifiers gravados.

const STORY_SENDER = "igsid-sender-1";
const STORY_MID = "mid-1";
const STORY_ID = "s1";
const PRO_ID = "pro-id-1";
const STORY_AT = new Date(FIXED_NOW.getTime() - 60_000).toISOString();
const HOUR_MS = 60 * 60 * 1000;
const hoursAgo = (h: number) => new Date(FIXED_NOW.getTime() - h * HOUR_MS).toISOString();

function storyRow(rawOverrides: Record<string, unknown> = {}, rowOverrides: Partial<EventRow> = {}): EventRow {
  const raw = {
    kind: "story_reply",
    mid: STORY_MID,
    sender_id: STORY_SENDER,
    story_id: STORY_ID,
    text: "quero",
    timestamp: STORY_AT,
    ...rawOverrides,
  };
  return {
    id: "story-row-1",
    delivery_id: "delivery-1",
    ig_user_id: IG_USER_ID,
    kind: "story_reply",
    comment_id: null,
    message_mid: raw.mid,
    raw,
    ...rowOverrides,
  };
}

function storyAutomation(overrides: Record<string, unknown> = {}) {
  return automationRow({
    trigger_kind: "story_reply",
    story_media_ids: null,
    keywords: [],
    public_reply: null,
    ...overrides,
  });
}

function revalidatedStoryAutomation(overrides: Record<string, unknown> = {}) {
  return revalidatedAutomation({ trigger_kind: "story_reply", story_media_ids: null, ...overrides });
}

function storySend(overrides: Partial<ClaimedSend> = {}): ClaimedSend {
  return baseClaimedSend({
    comment_id: null,
    message_mid: STORY_MID,
    trigger_kind: "story_reply",
    media_id: STORY_ID,
    commenter_id: STORY_SENDER,
    comment_created_at: STORY_AT,
    ...overrides,
  });
}

// Enfileira candidatos + automações; o resto do caminho feliz é opcional.
function queueStoryMatch(db: Db, automations: unknown[], accounts: unknown[] = [accountRow()]) {
  db.queue("instagram_accounts", "select", { data: accounts, error: null });
  db.queue("instagram_comment_automations", "select", { data: automations, error: null });
}

function queueStorySend(db: Db, revalidated: unknown = revalidatedStoryAutomation()) {
  db.queue("instagram_comment_automations", "select", { data: [{ id: AUTOMATION_ID }], error: null }); // teto
  db.queue("instagram_automation_sends", "select", { data: null, error: null, count: 0 }); // teto
  queueStoryRevalidation(db, revalidated);
}

function queueStoryRevalidation(db: Db, revalidated: unknown = revalidatedStoryAutomation()) {
  db.queue("instagram_comment_automations", "select", { data: revalidated, error: null });
  db.queue("instagram_accounts", "select", {
    data: { id: "acct-row-1", professional_account_id: PRO_ID },
    error: null,
  });
}

const hasModifier = (call: QueryCall, method: string, ...args: unknown[]) =>
  call.modifiers.some((m) => m.method === method && JSON.stringify(m.args) === JSON.stringify(args));

const eventStamps = (db: Db) => callsFor(db, "instagram_webhook_events", "update");
const eventDeletes = (db: Db) => callsFor(db, "instagram_webhook_events", "delete");
const storyClaims = (db: Db) => rpcCallsFor(db, "claim_story_automation_send");
const sendUpdatePayloads = (db: Db) => callsFor(db, "instagram_automation_sends", "update").map((c) => c.payload);

Deno.test("story: 'todos os stories' sem keywords + foto sem texto -> claim e DM por IGSID, evento carimbado", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  queueStorySend(db);

  const { fetchFn, calls } = routedFetch({
    username: () => ({ body: { username: "fulana", id: STORY_SENDER } }),
    privateReply: () => ({ body: { message_id: "m1" } }),
  });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(
    db as never,
    [storyRow({ text: null })],
  );

  const claims = storyClaims(db);
  assertEquals(claims.length, 1);
  assertEquals(claims[0].payload, {
    p_message_mid: STORY_MID,
    p_automation_id: AUTOMATION_ID,
    p_conta_id: CONTA_ID,
    p_story_media_id: STORY_ID,
    p_sender_id: STORY_SENDER,
    p_sender_username: "fulana",
    p_text: null,
    p_message_at: STORY_AT,
  });
  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);

  assertEquals(calls.length, 2, "só o username e a DM: nem GET de comentário nem resposta pública");
  assertEquals(calls[0].method, "GET");
  assert(calls[0].url.endsWith(`/${STORY_SENDER}?fields=username`), calls[0].url);
  assert(calls[1].url.endsWith(`/${PRO_ID}/messages`), calls[1].url);
  assertEquals(JSON.parse(calls[1].body!), { recipient: { id: STORY_SENDER }, message: { text: "msg" } });

  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent")[0].payload, { p_send_id: SEND_ID, p_dm_kind: "text" });
  assertEquals(sendUpdatePayloads(db), [{ status: "sent" }]);
  assertEquals(eventStamps(db).length, 1);
  assertEquals(eventDeletes(db).length, 0);

  // Aptidão de story = assinatura de `messages`, nos candidatos e na revalidação.
  const accountSelects = callsFor(db, "instagram_accounts", "select");
  assertEquals(accountSelects.length, 2);
  for (const call of accountSelects) {
    assert(hasModifier(call, "not", "messages_subscribed_at", "is", null));
    assert(!hasModifier(call, "not", "comments_subscribed_at", "is", null));
  }
  const [automationSelect] = callsFor(db, "instagram_comment_automations", "select");
  assert(hasModifier(automationSelect, "eq", "trigger_kind", "story_reply"));
  assert(hasModifier(automationSelect, "eq", "ativo", true));
  assert(hasModifier(automationSelect, "in", "client_id", [CLIENT_ID]));
});

Deno.test("story: automação específica vence 'todos' mais antiga no story dela; em outro story vence 'todos'", async () => {
  const SPECIFIC_ID = "aaaaaaa5-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  for (const [storyId, expected] of [["s2", SPECIFIC_ID], ["s9", AUTOMATION_ID]]) {
    const db = createSupabaseQueryMock();
    queueStoryMatch(db, [
      storyAutomation({ created_at: "2026-01-01T00:00:00.000Z" }),
      storyAutomation({ id: SPECIFIC_ID, story_media_ids: ["s2"], created_at: "2026-08-10T00:00:00.000Z" }),
    ]);
    db.queueRpc("claim_story_automation_send", { data: [{ send_id: null, outcome: "cooldown" }], error: null });

    await createProcessDelivery(baseProcessDeps())(db as never, [storyRow({ story_id: storyId })]);

    const claims = storyClaims(db);
    assertEquals(claims.length, 1);
    assertEquals((claims[0].payload as Record<string, unknown>).p_automation_id, expected, storyId);
    assertEquals((claims[0].payload as Record<string, unknown>).p_story_media_id, storyId);
  }
});

Deno.test("story: alvo pendente, keyword que não casa e foto com keywords -> carimbo sem claim", async () => {
  const cases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    ["pendente", { workflow_post_id: 77 }, {}],
    ["outro story", { story_media_ids: ["s2"] }, {}],
    ["keyword não casa", { keywords: ["promo"] }, { text: "oi" }],
    ["foto com keywords", { keywords: ["promo"] }, { text: null }],
  ];
  for (const [label, automation, raw] of cases) {
    const db = createSupabaseQueryMock();
    queueStoryMatch(db, [storyAutomation(automation)]);
    await createProcessDelivery(baseProcessDeps())(db as never, [storyRow(raw)]);
    assertEquals(storyClaims(db).length, 0, label);
    assertEquals(eventStamps(db).length, 1, label);
    assertEquals(eventDeletes(db).length, 0, label);
  }
});

Deno.test("story: mensagem da própria conta (anti-loop) -> carimbo sem claim", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  await createProcessDelivery(baseProcessDeps())(db as never, [storyRow({ sender_id: IG_USER_ID })]);
  assertEquals(storyClaims(db).length, 0);
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("comentário: automação de story 'todos' com keyword que casa nunca responde comentário", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_accounts", "select", { data: [accountRow()], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [storyAutomation({ keywords: ["quero"] })],
    error: null,
  });

  await createProcessDelivery(baseProcessDeps())(db as never, [eventRow({ text: "quero" })]);

  const [automationSelect] = callsFor(db, "instagram_comment_automations", "select");
  assert(hasModifier(automationSelect, "eq", "trigger_kind", "comment"), "o SELECT também filtra o gatilho");
  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(storyClaims(db).length, 0);
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("story: automação de comentário (explícita ou sem trigger_kind) nunca responde story", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [
    automationRow({ keywords: ["quero"] }),
    automationRow({ id: "x", keywords: ["quero"], trigger_kind: "comment", story_media_ids: null }),
  ]);
  await createProcessDelivery(baseProcessDeps())(db as never, [storyRow()]);
  assertEquals(storyClaims(db).length, 0);
  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  // Só automações de comentário = cliente sem automação de story: o evento é apagado.
  assertEquals(eventDeletes(db).length, 1);
});

Deno.test("story: sem conta apta ou sem automação de story ativa -> APAGA o evento, sem carimbo", async () => {
  const noAccount = createSupabaseQueryMock();
  noAccount.queue("instagram_accounts", "select", { data: [], error: null });
  await createProcessDelivery(baseProcessDeps())(noAccount as never, [storyRow()]);
  assertEquals(callsFor(noAccount, "instagram_comment_automations", "select").length, 0);

  const unsafeId = createSupabaseQueryMock();
  await createProcessDelivery(baseProcessDeps())(unsafeId as never, [storyRow({}, { ig_user_id: "1,2)(injeta" })]);
  assertEquals(callsFor(unsafeId, "instagram_accounts", "select").length, 0);

  const noAutomation = createSupabaseQueryMock();
  queueStoryMatch(noAutomation, []);
  await createProcessDelivery(baseProcessDeps())(noAutomation as never, [storyRow()]);

  for (const db of [noAccount, unsafeId, noAutomation]) {
    const deletes = eventDeletes(db);
    assertEquals(deletes.length, 1);
    assertEquals(deletes[0].modifiers, [{ method: "eq", args: ["id", "story-row-1"] }]);
    assertEquals(eventStamps(db).length, 0);
    assertEquals(storyClaims(db).length, 0);
  }
});

Deno.test("comentário: sem conta apta ou sem automação segue carimbado, nunca apagado", async () => {
  const noAccount = createSupabaseQueryMock();
  noAccount.queue("instagram_accounts", "select", { data: [], error: null });
  const noAutomation = createSupabaseQueryMock();
  queueStoryMatch(noAutomation, []);
  for (const db of [noAccount, noAutomation]) {
    await createProcessDelivery(baseProcessDeps())(db as never, [eventRow()]);
    assertEquals(eventStamps(db).length, 1);
    assertEquals(eventDeletes(db).length, 0);
  }
});

Deno.test("story: mensagem com 24 h ou mais -> carimbo sem claim; um instante antes ainda dispara", async () => {
  assertEquals(STORY_RETRY_WINDOW_MS, 24 * HOUR_MS);
  const cases: Array<[string, number]> = [
    [hoursAgo(25), 0],
    [hoursAgo(24), 0],
    [new Date(FIXED_NOW.getTime() - 24 * HOUR_MS + 1).toISOString(), 1],
  ];
  for (const [timestamp, claims] of cases) {
    const db = createSupabaseQueryMock();
    queueStoryMatch(db, [storyAutomation()]);
    db.queueRpc("claim_story_automation_send", { data: [{ send_id: null, outcome: "cooldown" }], error: null });
    await createProcessDelivery(baseProcessDeps())(db as never, [storyRow({ timestamp })]);
    assertEquals(storyClaims(db).length, claims, timestamp);
    assertEquals(eventStamps(db).length, 1, timestamp);
  }
});

Deno.test("story: sem timestamp -> usa o instante do processamento, como o comentário", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  await createProcessDelivery(baseProcessDeps())(db as never, [storyRow({ timestamp: null })]);
  assertEquals((storyClaims(db)[0].payload as Record<string, unknown>).p_message_at, FIXED_NOW.toISOString());
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("story: raw que não reparseia -> carimbo sem claim", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  await createProcessDelivery(baseProcessDeps())(db as never, [storyRow({}, { raw: { lixo: true } })]);
  assertEquals(storyClaims(db).length, 0);
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("story: conflito entre dois workspaces -> nenhum claim, notifica os dois", async () => {
  const db = createSupabaseQueryMock();
  const CONTA_ID_2 = "22222222-2222-2222-2222-222222222222";
  queueStoryMatch(
    db,
    [storyAutomation(), storyAutomation({ id: "auto-2", conta_id: CONTA_ID_2, client_id: 502 })],
    [accountRow(), accountRow({ id: "acct-row-2", client_id: 502 })],
  );
  db.queue("notifications", "select", { data: [], error: null }, { data: [], error: null });
  db.queueRpc("resolve_notification_targets", { data: ["user-1"], error: null }, { data: ["user-2"], error: null });
  db.queueRpc("insert_notification_batch", { data: null, error: null }, { data: null, error: null });

  await createProcessDelivery(baseProcessDeps())(db as never, [storyRow()]);

  assertEquals(storyClaims(db).length, 0);
  const inserts = rpcCallsFor(db, "insert_notification_batch").map((c) => c.payload as Record<string, unknown>);
  assertEquals(inserts.map((p) => p.p_workspace_id).sort(), [CONTA_ID, CONTA_ID_2].sort());
  for (const p of inserts) {
    assertEquals((p.p_metadata as Record<string, unknown>).reason, "duplicate_account_conflict");
  }
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("story: três respostas seguidas da mesma pessoa (claimed, cooldown, cooldown) -> uma DM só", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc(
    "claim_story_automation_send",
    { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null },
    { data: [{ send_id: null, outcome: "cooldown" }], error: null },
    { data: [{ send_id: null, outcome: "cooldown" }], error: null },
  );
  queueStoryMatch(db, [storyAutomation()]);
  queueStorySend(db);
  queueStoryMatch(db, [storyAutomation()]);
  queueStoryMatch(db, [storyAutomation()]);

  const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: { message_id: "m1" } }) });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(
    db as never,
    ["mid-a", "mid-b", "mid-c"].map((mid) => storyRow({ mid }, { id: `row-${mid}` })),
  );

  assertEquals(storyClaims(db).map((c) => (c.payload as Record<string, unknown>).p_message_mid), ["mid-a", "mid-b", "mid-c"]);
  assertEquals(calls.filter((c) => c.method === "POST").length, 1);
  assertEquals(eventStamps(db).length, 3);
});

Deno.test("story: teto por hora soma comentário e story do cliente -> retry em 10 min, sem DM", async () => {
  const db = createSupabaseQueryMock();
  const COMMENT_AUTOMATION_ID = "aaaaaaa7-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  queueStoryMatch(db, [storyAutomation()]);
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  db.queue("instagram_comment_automations", "select", {
    data: [{ id: AUTOMATION_ID }, { id: COMMENT_AUTOMATION_ID }],
    error: null,
  });
  db.queue("instagram_automation_sends", "select", { data: null, error: null, count: 700 });

  await createProcessDelivery(baseProcessDeps({ hourlyCap: 700 }))(db as never, [storyRow()]);

  const idsQuery = callsFor(db, "instagram_comment_automations", "select")[1];
  assertEquals(idsQuery.modifiers, [{ method: "eq", args: ["client_id", CLIENT_ID] }], "sem filtro de gatilho nem de ativo");
  const [countQuery] = callsFor(db, "instagram_automation_sends", "select");
  assert(hasModifier(countQuery, "in", "automation_id", [AUTOMATION_ID, COMMENT_AUTOMATION_ID]));
  assert(!countQuery.modifiers.some((m) => m.args[0] === "trigger_kind"));
  assertEquals(sendUpdatePayloads(db), [
    { status: "retry", next_attempt_at: new Date(FIXED_NOW.getTime() + 10 * 60 * 1000).toISOString() },
  ]);
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("story: falha de banco deixa o evento para o sweep, não derruba a próxima linha e não loga texto nem remetente", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  db.queueRpc("claim_story_automation_send", { data: null, error: { message: "boom" } });
  db.queue("instagram_accounts", "select", { data: [], error: null }); // comentário seguinte

  const logged: string[] = [];
  const original = { log: console.log, error: console.error, warn: console.warn };
  const capture = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  Object.assign(console, { log: capture, error: capture, warn: capture });
  try {
    await createProcessDelivery(baseProcessDeps())(db as never, [storyRow({ text: "segredo da pessoa" }), eventRow()]);
  } finally {
    Object.assign(console, original);
  }

  const stamps = eventStamps(db);
  assertEquals(stamps.length, 1);
  assert(hasModifier(stamps[0], "eq", "id", "row-1"), "só o comentário é carimbado");
  assertEquals(eventDeletes(db).length, 0);
  const output = logged.join("\n");
  assert(output.includes("story-row-1"), output);
  assert(!output.includes("segredo"), output);
  assert(!output.includes(STORY_SENDER), output);
});

Deno.test("linha sem kind e sem comment_id (SELECT antigo do sweep) não é carimbada nem apagada em silêncio", async () => {
  const db = createSupabaseQueryMock();
  const { kind: _kind, message_mid: _mid, ...oldShape } = storyRow();
  await createProcessDelivery(baseProcessDeps())(db as never, [oldShape as EventRow]);
  assertEquals(eventStamps(db).length, 0);
  assertEquals(eventDeletes(db).length, 0);
  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
});

Deno.test("story: username é melhor esforço: erro da Graph, timeout e decrypt falho seguem com null e uma DM", async () => {
  const failures: Array<[string, RouteHandler, boolean]> = [
    ["sem consentimento", () => ({
      status: 400,
      ok: false,
      body: { error: { message: `User consent is required to access user profile ${STORY_SENDER}`, code: 230 } },
    }), false],
    ["token recusado", () => ({
      status: 400,
      ok: false,
      body: { error: { message: "Error validating access token", code: 190 } },
    }), false],
    ["timeout", () => ({ timeout: true }), false],
    ["sem o campo", () => ({ body: { id: STORY_SENDER } }), false],
    ["decrypt", () => ({ body: { username: "nunca" } }), true],
  ];
  for (const [label, username, decryptFails] of failures) {
    const db = createSupabaseQueryMock();
    queueStoryMatch(db, [storyAutomation()]);
    db.queueRpc("claim_story_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
    queueStorySend(db);
    const { fetchFn, calls } = routedFetch({ username, privateReply: () => ({ body: { message_id: "m1" } }) });
    // Só a primeira abertura do token (a do username) falha; a do envio funciona.
    let opened = 0;
    const decryptToken = (t: string) =>
      opened++ === 0 && decryptFails ? Promise.reject(new Error(`não abriu ${t}`)) : okDecrypt(t);

    const logged: string[] = [];
    const original = { log: console.log, error: console.error, warn: console.warn };
    const capture = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
    Object.assign(console, { log: capture, error: capture, warn: capture });
    try {
      await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken }))(db as never, [storyRow()]);
    } finally {
      Object.assign(console, original);
    }

    const claims = storyClaims(db);
    assertEquals(claims.length, 1, label);
    assertEquals((claims[0].payload as Record<string, unknown>).p_sender_username, null, label);
    assertEquals(calls.filter((c) => c.method === "POST").length, 1, label);
    assertEquals(sendUpdatePayloads(db), [{ status: "sent" }], label);
    assertEquals(eventStamps(db).length, 1, label);
    assertEquals(callsFor(db, "instagram_accounts", "update").length, 0, `${label}: conta não vira expired`);
    assertEquals(callsFor(db, "notifications", "select").length, 0, `${label}: sem notificação`);
    const output = logged.join("\n");
    assertEquals(logged.length, label === "sem o campo" ? 0 : 1, `${label}: ${output}`);
    for (const secret of [STORY_SENDER, ENCRYPTED_TOKEN]) assert(!output.includes(secret), `${label}: ${output}`);
  }
});

Deno.test("story: username não é buscado quando nada casa nem em conflito entre workspaces", async () => {
  const cases: Array<[string, unknown[], unknown[]]> = [
    ["nada casa", [storyAutomation({ keywords: ["promo"] })], [accountRow()]],
    [
      "conflito",
      [storyAutomation(), storyAutomation({ id: "auto-2", conta_id: "conta-2", client_id: 502 })],
      [accountRow(), accountRow({ id: "acct-row-2", client_id: 502 })],
    ],
  ];
  for (const [label, automations, accounts] of cases) {
    const db = createSupabaseQueryMock();
    queueStoryMatch(db, automations, accounts);
    let opened = 0;
    const { fetchFn, calls } = routedFetch({});
    const decryptToken = (t: string) => (opened++, okDecrypt(t));
    await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken }))(db as never, [storyRow()]);
    assertEquals([opened, calls.length, storyClaims(db).length], [0, 0, 0], label);
    assertEquals(eventStamps(db).length, 1, label);
  }
});

Deno.test("story: username sai com o token da conta da automação vencedora", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(
    db,
    [storyAutomation({ client_id: 502 })],
    [accountRow(), accountRow({ id: "acct-row-2", client_id: 502, encrypted_access_token: "enc-2" })],
  );
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: null, outcome: "cooldown" }], error: null });
  const { fetchFn } = routedFetch({ username: () => ({ body: { username: "fulana" } }) });
  const opened: string[] = [];
  const decryptToken = (t: string) => (opened.push(t), okDecrypt(t));
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken }))(db as never, [storyRow()]);
  assertEquals(opened, ["enc-2"]);
  assertEquals((storyClaims(db)[0].payload as Record<string, unknown>).p_sender_username, "fulana");
});

// ── executeSend de story ─────────────────────────────────────────────────

Deno.test("executeSend story: transient e timeout -> retry com BACKOFF_SECONDS[attempts]", async () => {
  const failures: Array<[string, RouteHandler]> = [
    ["transient", () => ({ status: 400, ok: false, body: { error: { message: "rate limited", code: 4 } } })],
    ["timeout", () => ({ timeout: true })],
  ];
  for (const [label, privateReply] of failures) {
    for (const attempts of [0, 2]) {
      const db = createSupabaseQueryMock();
      queueStoryRevalidation(db);
      const { fetchFn, calls } = routedFetch({ privateReply });
      await executeSend(baseSendCtx(db, { fetchFn }), storySend({ attempts }));
      assertEquals(calls.length, 1, label);
      assertEquals(sendUpdatePayloads(db), [{
        status: "retry",
        next_attempt_at: new Date(FIXED_NOW.getTime() + BACKOFF_SECONDS[attempts] * 1000).toISOString(),
        attempts: attempts + 1,
      }], label);
      assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0, label);
    }
  }
});

Deno.test("executeSend story: attempts esgotados -> failed/retry_exhausted", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  const { fetchFn } = routedFetch({ privateReply: () => ({ timeout: true }) });
  await executeSend(baseSendCtx(db, { fetchFn }), storySend({ attempts: 5 }));
  assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "retry_exhausted" }]);
});

Deno.test("executeSend story: erro 'já existe private reply' é permanente, nunca vira DM enviada", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  const { fetchFn } = routedFetch({
    privateReply: () => ({
      status: 400,
      ok: false,
      body: { error: { message: "Only one private reply is allowed per comment", code: 10900 } },
    }),
  });
  await executeSend(baseSendCtx(db, { fetchFn }), storySend());
  assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "dm_permanent" }]);
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
});

Deno.test("executeSend story: mensagem fora da janela de 24 h -> failed/reply_window_expired, sem Graph nem token", async () => {
  for (const comment_created_at of [hoursAgo(25), hoursAgo(24)]) {
    const db = createSupabaseQueryMock();
    queueStoryRevalidation(db);
    await executeSend(
      baseSendCtx(db, { decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string> }),
      storySend({ comment_created_at }),
    );
    assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "reply_window_expired" }]);
    assertEquals(callsFor(db, "instagram_automation_sends", "update")[0].modifiers, [
      { method: "eq", args: ["id", SEND_ID] },
    ]);
  }
});

Deno.test("executeSend story: a janela vence durante a chamada que falhou -> failed/retry_exhausted, sem retry", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  let clock = FIXED_NOW;
  const { fetchFn } = routedFetch({
    privateReply: () => {
      clock = new Date(FIXED_NOW.getTime() + 10_000);
      return { timeout: true };
    },
  });
  await executeSend(
    baseSendCtx(db, { fetchFn, now: () => clock }),
    storySend({ comment_created_at: new Date(FIXED_NOW.getTime() - 24 * HOUR_MS + 5_000).toISOString() }),
  );
  assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "retry_exhausted" }]);
});

Deno.test("executeSend: presign da mídia falha e a janela vence no meio -> story esgota, comentário segue com o relógio da entrada", async () => {
  const cases: Array<[string, unknown, ClaimedSend, number]> = [
    ["story", revalidatedStoryAutomation({ dm_media: CARD_MEDIA }), storySend(), 24],
    ["comment", revalidatedAutomation({ dm_media: CARD_MEDIA }), baseClaimedSend(), 7 * 24],
  ];
  for (const [kind, automation, send, windowHours] of cases) {
    const db = createSupabaseQueryMock();
    queueStoryRevalidation(db, automation);
    let clock = FIXED_NOW;
    await executeSend(
      baseSendCtx(db, {
        now: () => clock,
        signMediaUrl: () => {
          clock = new Date(FIXED_NOW.getTime() + 10_000);
          return Promise.reject(new Error("r2 down"));
        },
      }),
      { ...send, comment_created_at: new Date(FIXED_NOW.getTime() - windowHours * HOUR_MS + 5_000).toISOString() },
    );
    assertEquals(
      sendUpdatePayloads(db),
      [
        kind === "story" ? { status: "failed", error_code: "retry_exhausted" } : {
          status: "retry",
          next_attempt_at: new Date(FIXED_NOW.getTime() + BACKOFF_SECONDS[0] * 1000).toISOString(),
          attempts: 1,
        },
      ],
      kind,
    );
  }
});

Deno.test("executeSend comentário: 25 h atrás + transient continua em retry (janela de 7 dias intacta)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: revalidatedAutomation(), error: null });
  db.queue("instagram_accounts", "select", { data: { id: "acct-row-1" }, error: null });
  const { fetchFn } = routedFetch({ privateReply: () => ({ timeout: true }) });
  await executeSend(baseSendCtx(db, { fetchFn }), baseClaimedSend({ comment_created_at: hoursAgo(25) }));
  assertEquals((sendUpdatePayloads(db)[0] as Record<string, unknown>).status, "retry");
  assert(hasModifier(callsFor(db, "instagram_accounts", "select")[0], "not", "comments_subscribed_at", "is", null));
});

Deno.test("executeSend story: revalida o alvo com a regra de story", async () => {
  const cases: Array<[string, Record<string, unknown>, Partial<ClaimedSend>, boolean]> = [
    ["todos", {}, {}, true],
    ["específico que casa", { story_media_ids: ["s0", STORY_ID] }, {}, true],
    ["específico de outro story", { story_media_ids: ["s2"] }, {}, false],
    ["pendente", { workflow_post_id: 9 }, {}, false],
    ["específico, send sem media_id", { story_media_ids: ["s2"] }, { media_id: null }, false],
    ["automação de comentário", { trigger_kind: "comment" }, {}, false],
  ];
  for (const [label, automation, send, goes] of cases) {
    const db = createSupabaseQueryMock();
    queueStoryRevalidation(db, revalidatedStoryAutomation(automation));
    const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: { message_id: "m1" } }) });
    await executeSend(baseSendCtx(db, { fetchFn }), storySend(send));
    const columns = String(callsFor(db, "instagram_comment_automations", "select")[0].selectArgs[0][0]);
    assert(columns.includes("trigger_kind") && columns.includes("story_media_ids"), columns);
    assertEquals(calls.length, goes ? 1 : 0, label);
    assertEquals(
      sendUpdatePayloads(db),
      [goes ? { status: "sent" } : { status: "skipped", skip_reason: "target_changed" }],
      label,
    );
  }
});

Deno.test("executeSend comentário: send preso a uma automação de story -> skipped, sem DM", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  await executeSend(baseSendCtx(db), baseClaimedSend());
  assertEquals(sendUpdatePayloads(db), [{ status: "skipped", skip_reason: "target_changed" }]);
});

Deno.test("executeSend story: nunca posta nem lê resposta pública, mesmo com pool e estado herdados", async () => {
  for (const send of [{}, { public_reply_status: "unknown", public_reply_text: "oi" }, { public_reply_status: "failed" }]) {
    const db = createSupabaseQueryMock();
    queueStoryRevalidation(
      db,
      revalidatedStoryAutomation({ public_reply: "Verifique sua DM!", public_replies: ["Verifique sua DM!"] }),
    );
    // Só a rota da DM é mapeada: qualquer /replies lança no fetch do teste.
    const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: { message_id: "m1" } }) });
    await executeSend(baseSendCtx(db, { fetchFn }), storySend(send));
    assertEquals(calls.map((c) => c.url.split("/").pop()), ["messages"]);
    assertEquals(sendUpdatePayloads(db), [{ status: "sent" }]);
  }
});

Deno.test("executeSend story: DM já enviada -> fecha sent sem nova DM, mesmo fora da janela ou sem o plano", async () => {
  for (const planAllows of [true, false]) {
    const db = createSupabaseQueryMock();
    queueStoryRevalidation(db, revalidatedStoryAutomation({ public_reply: "Verifique sua DM!" }));
    db.queueRpc("effective_plan_feature", { data: planAllows, error: null });
    await executeSend(baseSendCtx(db), storySend({ dm_status: "sent", comment_created_at: hoursAgo(25) }));
    assertEquals(sendUpdatePayloads(db), [{ status: "sent" }]);
    assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
  }
});

const planReads = (db: Db) => rpcCallsFor(db, "effective_plan_feature").map((c) => (c.payload as Record<string, unknown>).feature_key);
const BASE_FLAG = "feature_instagram_automation";
const STORY_FLAG = "feature_instagram_story_automation";

Deno.test("executeSend: story exige a flag de automação E a de story; comentário lê só a de automação", async () => {
  const cases: Array<[string, ClaimedSend, unknown, boolean[], string[], boolean]> = [
    ["story, as duas", storySend(), revalidatedStoryAutomation(), [true, true], [BASE_FLAG, STORY_FLAG], true],
    ["story sem a de story", storySend(), revalidatedStoryAutomation(), [true, false], [BASE_FLAG, STORY_FLAG], false],
    ["story sem a de automação", storySend(), revalidatedStoryAutomation(), [false], [BASE_FLAG], false],
    ["comentário", baseClaimedSend(), revalidatedAutomation(), [true, false], [BASE_FLAG], true],
  ];
  for (const [label, send, revalidated, flags, reads, sends] of cases) {
    const db = createSupabaseQueryMock();
    queueStoryRevalidation(db, revalidated);
    for (const data of flags) db.queueRpc("effective_plan_feature", { data, error: null });
    const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: { message_id: "m1" } }) });
    await executeSend(baseSendCtx(db, { fetchFn }), send);

    assertEquals(planReads(db), reads, label);
    assertEquals((rpcCallsFor(db, "effective_plan_feature")[0].payload as Record<string, unknown>).ws_id, CONTA_ID);
    assertEquals(calls.length, sends ? 1 : 0, label);
    assertEquals(
      sendUpdatePayloads(db).at(-1),
      sends ? { status: "sent" } : { status: "skipped", skip_reason: "plan_feature_off" },
      label,
    );
  }
});

Deno.test("executeSend story: erro ao ler a flag de story -> lança, sem DM nem skipped", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  db.queueRpc("effective_plan_feature", { data: true, error: null }, { data: null, error: { message: "boom" } });
  let threw = false;
  try {
    await executeSend(baseSendCtx(db), storySend());
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(sendUpdatePayloads(db), []);
});

Deno.test("story: workspace sem a flag de story -> claim fechado em plan_feature_off, sem username nem DM", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  queueStorySend(db);
  for (const data of [true, false, true, false]) db.queueRpc("effective_plan_feature", { data, error: null });

  // fetchFn/decryptToken `unreachable`: nada pode ir à Graph.
  await createProcessDelivery(baseProcessDeps())(db as never, [storyRow()]);

  assertEquals(planReads(db), [BASE_FLAG, STORY_FLAG, BASE_FLAG, STORY_FLAG]);
  assertEquals((storyClaims(db)[0].payload as Record<string, unknown>).p_sender_username, null);
  assertEquals(sendUpdatePayloads(db), [{ status: "skipped", skip_reason: "plan_feature_off" }]);
  assertEquals(eventStamps(db).length, 1);
});

Deno.test("story: falha ao ler o plano antes do claim só custa o username; a DM sai se o envio conseguir ler", async () => {
  const db = createSupabaseQueryMock();
  queueStoryMatch(db, [storyAutomation()]);
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: SEND_ID, outcome: "claimed" }], error: null });
  queueStorySend(db);
  db.queueRpc("effective_plan_feature", { data: null, error: { message: "boom" } });
  const { fetchFn, calls } = routedFetch({ privateReply: () => ({ body: { message_id: "m1" } }) });
  await createProcessDelivery(baseProcessDeps({ fetchFn, decryptToken: okDecrypt }))(db as never, [storyRow()]);
  assertEquals((storyClaims(db)[0].payload as Record<string, unknown>).p_sender_username, null);
  assertEquals(calls.map((c) => c.method), ["POST"]);
  assertEquals(sendUpdatePayloads(db), [{ status: "sent" }]);
});

Deno.test("executeSend story: template recusado -> fallback em texto para o mesmo IGSID", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db, revalidatedStoryAutomation({ dm_buttons: BUTTONS_FIXTURE }));
  let n = 0;
  const { fetchFn, calls } = routedFetch({
    privateReply: () =>
      n++ === 0
        ? { status: 400, ok: false, body: { error: { message: "invalid template", code: 100 } } }
        : { body: { message_id: "m1" } },
  });
  await executeSend(baseSendCtx(db, { fetchFn }), storySend());
  assertEquals(calls.map((c) => JSON.parse(c.body!).recipient), [{ id: STORY_SENDER }, { id: STORY_SENDER }]);
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent")[0].payload, {
    p_send_id: SEND_ID,
    p_dm_kind: "buttons_fallback_text",
  });
});

Deno.test("executeSend story: send sem commenter_id -> failed/dm_permanent sem chamar a Graph", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  await executeSend(baseSendCtx(db), storySend({ commenter_id: null }));
  assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "dm_permanent" }]);
});

Deno.test("executeSend story: conta sem assinatura de messages -> failed/account_unauthorized", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: revalidatedStoryAutomation(), error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  await executeSend(baseSendCtx(db), storySend());
  assert(hasModifier(callsFor(db, "instagram_accounts", "select")[0], "not", "messages_subscribed_at", "is", null));
  assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "account_unauthorized" }]);
});

Deno.test("executeSend story: token expirado -> conta expired, notificação e failed, como no comentário", async () => {
  const db = createSupabaseQueryMock();
  queueStoryRevalidation(db);
  db.queue("notifications", "select", { data: [], error: null });
  db.queueRpc("resolve_notification_targets", { data: ["user-1"], error: null });
  const { fetchFn } = routedFetch({
    privateReply: () => ({ status: 400, ok: false, body: { error: { message: "Error validating access token", code: 190 } } }),
  });
  await executeSend(baseSendCtx(db, { fetchFn }), storySend());
  assertEquals(callsFor(db, "instagram_accounts", "update")[0].payload, { authorization_status: "expired" });
  assertEquals(rpcCallsFor(db, "insert_notification_batch").length, 1);
  assertEquals(sendUpdatePayloads(db), [{ status: "failed", error_code: "token_expired" }]);
});

Deno.test("story: evento apagado loga só o id da nossa linha e o motivo, sem conteúdo nem ids da Meta", async () => {
  const secrets = {
    sender_id: "igsid-apagado-81",
    mid: "mid-apagado-82",
    story_id: "story-apagado-83",
    text: "texto-apagado-84",
  };
  const row = (over: Partial<EventRow> = {}) => storyRow(secrets, { ig_user_id: "ig-apagado-85", ...over });
  const cases: Array<[string, Db, EventRow, string]> = [];

  const noAccount = createSupabaseQueryMock();
  noAccount.queue("instagram_accounts", "select", { data: [], error: null });
  cases.push(["sem conta", noAccount, row(), "no_account"]);

  cases.push(["id inseguro", createSupabaseQueryMock(), row({ ig_user_id: "1,2)(injeta" }), "no_account"]);

  const noAutomation = createSupabaseQueryMock();
  queueStoryMatch(noAutomation, []);
  cases.push(["sem automação", noAutomation, row(), "no_story_automation"]);

  for (const [label, db, eventRow, reason] of cases) {
    const logged: string[] = [];
    const original = { log: console.log, error: console.error, warn: console.warn };
    const capture = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
    Object.assign(console, { log: capture, error: capture, warn: capture });
    try {
      await createProcessDelivery(baseProcessDeps())(db as never, [eventRow]);
    } finally {
      Object.assign(console, original);
    }
    assertEquals(eventDeletes(db).length, 1, label);
    assertEquals(logged, [`[instagram-webhook] resposta a story story-row-1 apagada: ${reason}`], label);
    const output = logged.join("\n");
    for (const secret of [...Object.values(secrets), "ig-apagado-85", "injeta"]) {
      assert(!output.includes(secret), `${label}: ${output}`);
    }
  }
});
