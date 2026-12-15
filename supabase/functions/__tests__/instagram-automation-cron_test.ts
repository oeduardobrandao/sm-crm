// instagram-automation-cron (Task 10) — cron de retry/manutenção: sends
// inelegíveis, sweep de eventos órfãos, sweep de convergência dos vínculos,
// retries via executeSend, re-check diário de assinaturas e purge. Estilo
// `instagram-webhook-process_test.ts`:
// DI via InstagramAutomationCronDeps contra o supabaseMock compartilhado,
// baseDeps com `unreachable` para asserção por omissão. `executeSend` e
// `createProcessDelivery` são consumidos DIRETO (não mockados) — as fases 5 e
// 6 são provadas observando as escritas que só eles produzem no mock de DB.
import { assert, assertEquals } from "./assert.ts";
import { createSupabaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import type { QueryCall } from "../../../test/shared/supabaseMock.ts";
import { createInstagramAutomationCronHandler, runUnlinkedPhase } from "../instagram-automation-cron/handler.ts";
import type { InstagramAutomationCronDeps } from "../instagram-automation-cron/handler.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type Db = ReturnType<typeof createSupabaseQueryMock>;

const CRON_SECRET = "segredo-cron";
const timingSafeEqual = (a: string, b: string) => a === b;

const FIXED_NOW = new Date("2026-08-14T12:00:00.000Z");

const CLIENT_ID = 501;
const CONTA_ID = "11111111-1111-1111-1111-111111111111";
const AUTOMATION_ID = "aaaaaaa1-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const SEND_ID = "55555555-5555-5555-5555-555555555555";
const ACCOUNT_ROW_ID = "acct-row-1";
const ENCRYPTED_TOKEN = "enc-token-1";
const MEDIA_ID = "media-1";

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

function callKey(c: QueryCall): string {
  return c.operation === "rpc" ? c.table : `${c.table}:${c.operation}`;
}

function hasModifier(call: QueryCall, method: string, args: unknown[]): boolean {
  return call.modifiers.some((m) => m.method === method && JSON.stringify(m.args) === JSON.stringify(args));
}

async function readJson(response: Response) {
  return await response.json();
}

function baseDeps(db: Db, overrides: Partial<InstagramAutomationCronDeps> = {}): InstagramAutomationCronDeps {
  return {
    cronSecret: CRON_SECRET,
    timingSafeEqual,
    createServiceDb: () => db as unknown as SupabaseClient,
    fetchFn: unreachable("fetchFn") as unknown as typeof fetch,
    decryptToken: unreachable("decryptToken") as unknown as (t: string) => Promise<string>,
    now: () => FIXED_NOW,
    ...overrides,
  };
}

// Fila padrão das 7 fases "vazias" (nada a fazer em nenhuma): usada pelo happy
// path e como base para os testes que só sobrescrevem UMA fase. `instagram_comment_automations:select`
// é consultada por DUAS fases (4, alvo órfão, e 7, re-check de assinaturas) --
// a fila é FIFO por chave `tabela:operação`, então precisa de uma entrada para
// cada uma, NESSA ordem.
function queueEmptyRun(db: Db) {
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queueRpc("reconcile_unlinked_automation_targets", { data: { marked: 0, cleared: 0 }, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });
}

function claimedSendFixture(overrides: Record<string, unknown> = {}) {
  return {
    send_id: SEND_ID,
    comment_id: "comment-1",
    automation_id: AUTOMATION_ID,
    conta_id: CONTA_ID,
    media_id: MEDIA_ID,
    commenter_id: "commenter-1",
    comment_created_at: "2026-08-14T11:00:00.000Z",
    dm_status: null,
    public_reply_status: null,
    public_reply_text: null,
    attempts: 0,
    encrypted_access_token: ENCRYPTED_TOKEN,
    instagram_user_id: "ig-user-1",
    ...overrides,
  };
}

function fetchSubscribedFieldsRoute(fields: string[]) {
  const calls: string[] = [];
  const fetchFn = (async (input: unknown) => {
    const url = String(input);
    calls.push(url);
    if (!url.includes("/me/subscribed_apps")) {
      throw new Error(`fetch não mapeado no teste: ${url}`);
    }
    return new Response(JSON.stringify({ data: [{ subscribed_fields: fields }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

// ══════════════════════════════ (a) Auth ═══════════════════════════════════

Deno.test("instagram-automation-cron: sem x-cron-secret -> 401 e nenhuma chamada de DB", async () => {
  const handler = createInstagramAutomationCronHandler(
    baseDeps(undefined as unknown as Db, {
      createServiceDb: unreachable("createServiceDb") as unknown as () => SupabaseClient,
    }),
  );

  const response = await handler(new Request("https://example.test/instagram-automation-cron"));
  assertEquals(response.status, 401);
});

Deno.test("instagram-automation-cron: x-cron-secret errado -> 401 e nenhuma chamada de DB", async () => {
  const handler = createInstagramAutomationCronHandler(
    baseDeps(undefined as unknown as Db, {
      createServiceDb: unreachable("createServiceDb") as unknown as () => SupabaseClient,
    }),
  );

  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": "errado" },
    }),
  );
  assertEquals(response.status, 401);
});

// ══════════════════════════════ (b) Happy path ═════════════════════════════

Deno.test("instagram-automation-cron: happy path chama as fases na ordem e retorna 200 { ok: true, failed: 0 }", async () => {
  const db = createSupabaseQueryMock();
  queueEmptyRun(db);

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  const expectedSequence = [
    "rpc:fail_ineligible_automation_sends",
    "rpc:sweep_pending_instagram_automation_links",
    "rpc:reconcile_unlinked_automation_targets",
    "instagram_comment_automations:select",
    "instagram_webhook_events:select",
    "rpc:claim_retryable_automation_sends",
    "instagram_comment_automations:select",
    "instagram_webhook_events:delete",
  ];
  const actualSequence = db.calls.map(callKey).filter((k: string) => expectedSequence.includes(k));
  assertEquals(actualSequence, expectedSequence);
});

Deno.test("instagram-automation-cron: happy path não chama reportCronFailure (nenhum cron_failures insert)", async () => {
  const db = createSupabaseQueryMock();
  queueEmptyRun(db);

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(callsFor(db, "cron_failures", "insert").length, 0);
});

// ══════════════════════════════ (c) Retries: executeSend ═══════════════════

Deno.test("instagram-automation-cron: claim devolve 1 send -> executeSend é chamado com ela", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  // 1ª resposta: query da fase 4 (alvo órfão), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [claimedSendFixture()], error: null });
  // 2ª resposta: revalidação da automação dentro de executeSend (não achou -> skipped/automation_inactive).
  db.queue("instagram_comment_automations", "select", { data: null, error: null });
  // 3ª resposta: query da fase 7 (re-check), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  // Prova que executeSend rodou com O send claimado: a revalidação lê
  // exatamente o automation_id do fixture. (A fase 4, alvo órfão, e a fase 7,
  // re-check, também consultam esta mesma tabela -- filtra pela modifier `eq
  // id` para achar a chamada certa em vez de assumir um índice fixo.)
  const automationLookups = callsFor(db, "instagram_comment_automations", "select");
  const revalidationLookup = automationLookups.find((c: QueryCall) => hasModifier(c, "eq", ["id", AUTOMATION_ID]));
  assert(revalidationLookup, "executeSend deveria ter consultado a automação pelo id");

  // E que o efeito (skipped/automation_inactive, automação não encontrada)
  // foi gravado no send_id correto.
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "automation_inactive" });
  assert(hasModifier(sendUpdates[0], "eq", ["id", SEND_ID]), "update deveria mirar o send_id claimado");
});

Deno.test("instagram-automation-cron: retries com 2 sends, 1 falha -> failed=1 e reportCronFailure dispara", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  // Fase 4 (alvo órfão), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", {
    data: [claimedSendFixture({ send_id: "send-a" }), claimedSendFixture({ send_id: "send-b" })],
    error: null,
  });
  // send-a: revalidação explode (erro de banco) -> executeSend lança, contado como falha.
  db.queue("instagram_comment_automations", "select", { data: null, error: { message: "db indisponível" } });
  // send-b: automação não encontrada -> skipped/automation_inactive (sucesso).
  db.queue("instagram_comment_automations", "select", { data: null, error: null });
  // Fase 7 (recheck), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });
  db.queue("cron_failures", "insert", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 1 });

  // Amarra a falha à fase de retries (send-a via executeSend), não só à
  // contagem agregada: `instagram_comment_automations` é consultada por MAIS
  // de uma fase (alvo órfão, revalidação de retries, re-check) através da
  // MESMA fila FIFO do mock -- se um erro futuro embaralhar essa fila e a
  // falha migrar pra outra fase, `failed` continua batendo em 1 e este teste
  // TEM que acusar mesmo assim.
  const failureInserts = callsFor(db, "cron_failures", "insert");
  assertEquals(failureInserts.length, 1);
  const payload = failureInserts[0].payload as Record<string, unknown>;
  assert(String(payload.error_message).includes("executeSend"));
  const detail = payload.error_detail as { errors: Array<{ accountId?: string; error: string }> };
  assertEquals(detail.errors.length, 1);
  assertEquals(detail.errors[0].accountId, "send-a");
  assert(detail.errors[0].error.includes("executeSend"));

  // send-a morreu na revalidação antes de qualquer update; só send-b (skip)
  // deveria ter chegado lá.
  assertEquals(callsFor(db, "instagram_automation_sends", "update").length, 1);
});

// ══════════════════════════════ (d) Re-check de assinaturas ════════════════

Deno.test("instagram-automation-cron: assinatura caiu (sem 'comments') -> comments_subscribed_at=NULL + notificação", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  // Fase 4 (alvo órfão), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  // Fase 7 (re-check): a MESMA tabela, automações ativas.
  db.queue("instagram_comment_automations", "select", {
    data: [{ client_id: CLIENT_ID, conta_id: CONTA_ID }],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: [{ id: ACCOUNT_ROW_ID, client_id: CLIENT_ID, encrypted_access_token: ENCRYPTED_TOKEN }],
    error: null,
  });
  db.queue("instagram_accounts", "update", { data: null, error: null });
  // notifyAutomationFailure: sem notificação prévia -> resolve targets -> insere.
  db.queue("notifications", "select", { data: [], error: null });
  db.queueRpc("resolve_notification_targets", { data: ["user-1"], error: null });
  db.queueRpc("insert_notification_batch", { data: null, error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const { fetchFn } = fetchSubscribedFieldsRoute(["messages"]); // sem "comments"
  const decryptToken = (t: string) => Promise.resolve(`plain:${t}`);

  const handler = createInstagramAutomationCronHandler(baseDeps(db, { fetchFn, decryptToken }));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  const acctUpdates = callsFor(db, "instagram_accounts", "update");
  assertEquals(acctUpdates.length, 1);
  assertEquals(acctUpdates[0].payload, { comments_subscribed_at: null });
  assert(hasModifier(acctUpdates[0], "eq", ["id", ACCOUNT_ROW_ID]));

  const notifyCalls = rpcCallsFor(db, "insert_notification_batch");
  assertEquals(notifyCalls.length, 1);
  const payload = notifyCalls[0].payload as Record<string, unknown>;
  assertEquals(payload.p_workspace_id, CONTA_ID);
  assertEquals((payload.p_metadata as Record<string, unknown>).reason, "subscription_lost");
});

Deno.test("instagram-automation-cron: assinatura confirmada ('comments' presente) -> comments_subscribed_at=now, sem notificar", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  // Fase 4 (alvo órfão), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  // Fase 7 (re-check): a MESMA tabela, automações ativas.
  db.queue("instagram_comment_automations", "select", {
    data: [{ client_id: CLIENT_ID, conta_id: CONTA_ID }],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: [{ id: ACCOUNT_ROW_ID, client_id: CLIENT_ID, encrypted_access_token: ENCRYPTED_TOKEN }],
    error: null,
  });
  db.queue("instagram_accounts", "update", { data: null, error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const { fetchFn } = fetchSubscribedFieldsRoute(["comments", "messages"]);
  const decryptToken = (t: string) => Promise.resolve(`plain:${t}`);

  const handler = createInstagramAutomationCronHandler(baseDeps(db, { fetchFn, decryptToken }));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  const acctUpdates = callsFor(db, "instagram_accounts", "update");
  assertEquals(acctUpdates.length, 1);
  assertEquals(acctUpdates[0].payload, { comments_subscribed_at: FIXED_NOW.toISOString() });

  assertEquals(callsFor(db, "notifications", "select").length, 0);
  assertEquals(rpcCallsFor(db, "insert_notification_batch").length, 0);
});

Deno.test("instagram-automation-cron: sem automações ativas -> fase de re-check nem consulta instagram_accounts", async () => {
  const db = createSupabaseQueryMock();
  queueEmptyRun(db);

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(callsFor(db, "instagram_accounts", "select").length, 0);
});

Deno.test("instagram-automation-cron: re-check filtra authorization_status='active' -- conta com token expirado não é buscada/reverificada", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  // Fase 4 (alvo órfão), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  // Fase 7 (re-check): a MESMA tabela, automações ativas.
  db.queue("instagram_comment_automations", "select", {
    data: [{ client_id: CLIENT_ID, conta_id: CONTA_ID }],
    error: null,
  });
  // Com o filtro authorization_status='active' aplicado, uma conta com token
  // expirado/revogado nunca volta nessa query -- mesmo tendo
  // comments_subscribed_at velho. baseDeps() já usa fetchFn/decryptToken
  // "unreachable": se o código tentasse reverificá-la mesmo assim, o teste
  // capturaria isso via failed=1 (fetchSubscribedFields nunca deve rodar).
  db.queue("instagram_accounts", "select", { data: [], error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  const acctSelects = callsFor(db, "instagram_accounts", "select");
  assertEquals(acctSelects.length, 1);
  assert(
    hasModifier(acctSelects[0], "eq", ["authorization_status", "active"]),
    "re-check deveria filtrar authorization_status='active' (consistente com a tripla de aptidão usada no resto do módulo)",
  );
});

// ══════════════════════════════ Fase 2: fail_ineligible ═══════════════════

Deno.test("instagram-automation-cron: fail_ineligible_automation_sends com erro não aborta as fases seguintes", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: null, error: { message: "rpc indisponível" } });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  // Fase 4 (alvo órfão), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  // Fase 7 (re-check), vazia.
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });
  db.queue("cron_failures", "insert", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assert(body.failed >= 1);

  // As fases seguintes rodaram mesmo com a fase 2 falhando.
  assertEquals(callsFor(db, "instagram_webhook_events", "select").length, 1);
  assertEquals(rpcCallsFor(db, "claim_retryable_automation_sends").length, 1);
  assertEquals(callsFor(db, "instagram_webhook_events", "delete").length, 1);
});

// Contraparte POSITIVA do teste acima: prova que o `media_id` devolvido por
// `claim_retryable_automation_sends` chega intacto até a revalidação de alvo.
// Se ele se perdesse no caminho (chegando `undefined`), todo retry de automação
// específica viraria skipped/target_changed sem nenhum teste ficar vermelho.
Deno.test("instagram-automation-cron: retry claimado cujo media_id CASA o alvo específico -> prossegue e manda a DM", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", {
    data: [claimedSendFixture({ media_id: MEDIA_ID })],
    error: null,
  });
  db.queue("instagram_comment_automations", "select", {
    data: {
      ativo: true,
      dm_message: "msg",
      public_reply: null,
      client_id: CLIENT_ID,
      ig_media_id: MEDIA_ID, // específica DO MESMO post do comentário
      workflow_post_id: null,
    },
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: ACCOUNT_ROW_ID }, error: null }); // aptidão
  db.queueRpc("mark_automation_dm_sent", { data: true, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null }); // fechamento
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const dmCalls: string[] = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? "GET").toUpperCase() !== "POST" || !url.includes("/messages")) {
      throw new Error(`fetch não mapeado no teste: ${url}`);
    }
    dmCalls.push(url);
    return new Response(JSON.stringify({ message_id: "m1" }), { status: 200 });
  }) as unknown as typeof fetch;

  const handler = createInstagramAutomationCronHandler(
    baseDeps(db, { fetchFn, decryptToken: (t: string) => Promise.resolve(`plain:${t}`) }),
  );
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  assertEquals(dmCalls.length, 1, "a DM do retry precisa sair quando o alvo casa");
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 1);
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "sent" });
});

// ═══════════════════ Fase 5: sweep de eventos órfãos ══════════════════════

Deno.test("instagram-automation-cron: sweep encontra evento órfão -> reprocessa via processDelivery (idempotente)", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", {
    data: [
      {
        id: "row-orfao-1",
        delivery_id: "delivery-1",
        ig_user_id: "ig-user-1",
        comment_id: "comment-orfao",
        raw: { field: "comments", value: { id: "comment-orfao", from: { id: "c1" }, text: "oi", created_time: 1755172800 } },
      },
    ],
    error: null,
  });
  // processDelivery: zero contas candidatas -> stamp processed direto.
  db.queue("instagram_accounts", "select", { data: [], error: null });
  db.queue("instagram_webhook_events", "update", { data: null, error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  // Prova que processDelivery rodou sobre a linha varrida: consultou candidatos
  // e carimbou processed_at (única forma de chegar nesse update com o mock
  // vazio de instagram_accounts).
  assertEquals(callsFor(db, "instagram_accounts", "select").length, 1);
  const stamps = callsFor(db, "instagram_webhook_events", "update");
  assertEquals(stamps.length, 1);
  assert("processed_at" in (stamps[0].payload as Record<string, unknown>));
});

Deno.test("instagram-automation-cron: sweep filtra processed_at IS NULL e received_at < now - 10min, limit 50", async () => {
  const db = createSupabaseQueryMock();
  queueEmptyRun(db);

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  const sweepCalls = callsFor(db, "instagram_webhook_events", "select");
  assertEquals(sweepCalls.length, 1);
  const cutoff = new Date(FIXED_NOW.getTime() - 10 * 60 * 1000).toISOString();
  assert(hasModifier(sweepCalls[0], "is", ["processed_at", null]));
  assert(hasModifier(sweepCalls[0], "lt", ["received_at", cutoff]));
  assert(hasModifier(sweepCalls[0], "limit", [50]));
});

// ═══════════════════ Fase 3: sweep de convergência dos vínculos ════════════

Deno.test("instagram-automation-cron: sweep de convergência chama a RPC de vínculo e loga o count", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 3, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });
  assertEquals(rpcCallsFor(db, "sweep_pending_instagram_automation_links").length, 1);
});

Deno.test("instagram-automation-cron: sweep de convergência com erro não aborta o run nem as fases seguintes", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: null, error: { message: "rpc indisponível" } });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });
  db.queue("cron_failures", "insert", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assert(body.failed >= 1);

  assertEquals(rpcCallsFor(db, "claim_retryable_automation_sends").length, 1);
  assertEquals(callsFor(db, "instagram_webhook_events", "delete").length, 1);
});

Deno.test("instagram-automation-cron: retry claimado cuja automação trocou de alvo -> skipped/target_changed", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  // O send foi claimado com a mídia do comentário original; a automação, nesse
  // meio tempo, virou específica de OUTRO post.
  db.queueRpc("claim_retryable_automation_sends", {
    data: [claimedSendFixture({ media_id: "media-antiga" })],
    error: null,
  });
  db.queue("instagram_comment_automations", "select", {
    data: {
      ativo: true,
      dm_message: "msg",
      public_reply: null,
      client_id: CLIENT_ID,
      ig_media_id: MEDIA_ID,
      workflow_post_id: null,
    },
    error: null,
  });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_automation_sends", "update", { data: null, error: null });
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  // fetchFn/decryptToken continuam `unreachable`: nenhuma DM pode sair aqui.
  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "target_changed" });
  assert(hasModifier(sendUpdates[0], "eq", ["id", SEND_ID]));
});

// ══════════════════ Fase 4: alvo órfão (reconciliação + notificação) ═══════

// Mock leve e DEDICADO a `runUnlinkedPhase`: diferente de `createSupabaseQueryMock`
// (fila de respostas enlatadas, sem avaliar os modificadores), este aqui PRECISA
// aplicar de verdade `eq`/`is`/`not`/`lt` sobre `rows` -- é o único jeito de provar,
// num teste unitário, que a fase manda os filtros certos (ativo=true, sem mídia,
// com marca, marca vencida) para o banco. `notified` captura o metadata que
// `notifyAutomationFailure` de fato empacota em `insert_notification_batch`.
function passesFilter(row: Record<string, unknown>, method: string, args: unknown[]): boolean {
  const col = args[0] as string;
  const val = row[col] ?? null;
  if (method === "eq") return val === args[1];
  if (method === "is") return val === args[1];
  if (method === "not") {
    const [, op, cmp] = args;
    return op === "is" ? val !== cmp : true;
  }
  if (method === "lt") return typeof val === "string" && val < (args[1] as string);
  return true;
}

function makeSvc(rows: Array<Record<string, unknown>>, notified: Record<string, unknown>[]): SupabaseClient {
  const svc = {
    rpc(name: string, params?: Record<string, unknown>) {
      let resultPromise: Promise<{ data: unknown; error: unknown }>;
      if (name === "reconcile_unlinked_automation_targets") {
        resultPromise = Promise.resolve({ data: { marked: 0, cleared: 0 }, error: null });
      } else if (name === "resolve_notification_targets") {
        resultPromise = Promise.resolve({ data: ["user-1"], error: null });
      } else if (name === "insert_notification_batch") {
        const metadata = (params?.p_metadata ?? {}) as Record<string, unknown>;
        notified.push({ clientId: metadata.client_id, reason: metadata.reason, ...metadata });
        resultPromise = Promise.resolve({ data: null, error: null });
      } else {
        resultPromise = Promise.reject(new Error(`rpc não mapeado no teste: ${name}`));
      }
      return {
        single: () => resultPromise,
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => resultPromise.then(res, rej),
      };
    },
    from(table: string) {
      if (table === "instagram_comment_automations") {
        const filters: Array<{ method: string; args: unknown[] }> = [];
        // deno-lint-ignore no-explicit-any
        const builder: any = {
          select: () => builder,
          eq: (...args: unknown[]) => (filters.push({ method: "eq", args }), builder),
          is: (...args: unknown[]) => (filters.push({ method: "is", args }), builder),
          not: (...args: unknown[]) => (filters.push({ method: "not", args }), builder),
          lt: (...args: unknown[]) => (filters.push({ method: "lt", args }), builder),
          // order/limit não filtram `rows` no mock (não há paginação real a
          // testar aqui) -- só precisam existir pra não quebrar a chain do
          // handler, que os chama depois do `lt`.
          order: () => builder,
          limit: () => builder,
          then: (res: (v: unknown) => unknown) =>
            res({ data: rows.filter((r) => filters.every((f) => passesFilter(r, f.method, f.args))), error: null }),
        };
        return builder;
      }
      if (table === "notifications") {
        // Dedupe de 24h: sempre "nada encontrado" -> notificação sempre prossegue.
        // deno-lint-ignore no-explicit-any
        const builder: any = {
          select: () => builder,
          eq: () => builder,
          gt: () => builder,
          limit: () => Promise.resolve({ data: [], error: null }),
        };
        return builder;
      }
      throw new Error(`from não mapeado no teste: ${table}`);
    },
    // deno-lint-ignore no-explicit-any
  } as any;
  return svc as SupabaseClient;
}

Deno.test("instagram-automation-cron: alvo orfao notifica so depois da carencia de 15 min", async () => {
  const notified: Record<string, unknown>[] = [];
  const agora = new Date("2026-09-07T12:00:00Z");
  const rows = [
    // 20 min: passou da carencia, ativa -> notifica
    { id: "a1", conta_id: "w1", client_id: 1, name: "Velha", ativo: true,
      target_unlinked_at: "2026-09-07T11:40:00Z" },
    // 5 min: dentro da carencia -> nao notifica
    { id: "a2", conta_id: "w1", client_id: 2, name: "Nova", ativo: true,
      target_unlinked_at: "2026-09-07T11:55:00Z" },
    // 20 min mas desligada -> nao notifica
    { id: "a3", conta_id: "w1", client_id: 3, name: "Desligada", ativo: false,
      target_unlinked_at: "2026-09-07T11:40:00Z" },
    // 20 min, ativa, marca vencida, MAS ja tem ig_media_id preenchido -> nao
    // deveria notificar. Prova o filtro `.is("ig_media_id", null)`: sem ele,
    // esta row (que TEM a chave, ao contrario das a1-a3) passaria direto.
    { id: "a4", conta_id: "w1", client_id: 4, name: "JaVinculada", ativo: true,
      target_unlinked_at: "2026-09-07T11:40:00Z", ig_media_id: "media-x" },
  ];

  await runUnlinkedPhase(makeSvc(rows, notified), agora);

  assertEquals(notified.length, 1);
  assertEquals(notified[0].clientId, 1);
  assertEquals(notified[0].reason, "target_never_published");
  // extraMetadata precisa chegar intacto em insert_notification_batch (Task 2).
  assertEquals(notified[0].automation_id, "a1");
  assertEquals(notified[0].automation_name, "Velha");
});

Deno.test("instagram-automation-cron: alvo orfao ordena por marca mais antiga e limita o backlog", async () => {
  const db = createSupabaseQueryMock();
  queueEmptyRun(db);

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  // A fase 4 é a PRIMEIRA das duas chamadas a `instagram_comment_automations:select`
  // (a fase 7/re-check é a outra) -- e é a única que filtra por `ig_media_id`.
  const orfaCalls = callsFor(db, "instagram_comment_automations", "select");
  const unlinkedCall = orfaCalls.find((c: QueryCall) => hasModifier(c, "is", ["ig_media_id", null]));
  assert(unlinkedCall, "fase de alvo órfão deveria ter consultado com o filtro is ig_media_id null");
  assert(
    hasModifier(unlinkedCall, "order", ["target_unlinked_at", { ascending: true }]),
    "sem ordenar pela marca mais antiga primeiro, o backlog do primeiro tick nunca drena",
  );
  assert(hasModifier(unlinkedCall, "limit", [50]), "sem limite, o primeiro tick pegaria o backfill inteiro de uma vez");
});

// Fase 4 (RPC de reconciliação) com erro: prova que uma RPC quebrada não
// impede as fases seguintes de rodar, incrementa `failed`, e que o erro
// empilhado nomeia a fase certa (não uma fase vizinha que também toca
// `instagram_comment_automations`).
Deno.test("instagram-automation-cron: reconcile_unlinked_automation_targets com erro não aborta as fases seguintes", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queueRpc("reconcile_unlinked_automation_targets", { data: null, error: { message: "rpc indisponível" } });
  // A RPC lança ANTES do select da fase 4 -- só a fase 7 (re-check) consulta a
  // tabela neste run, então só UMA entrada é enfileirada.
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });
  db.queue("cron_failures", "insert", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.failed, 1);

  // As fases seguintes rodaram mesmo com a RPC da fase 4 falhando.
  assertEquals(rpcCallsFor(db, "claim_retryable_automation_sends").length, 1);
  assertEquals(callsFor(db, "instagram_webhook_events", "delete").length, 1);

  // O erro empilhado nomeia a fase certa.
  const failureInserts = callsFor(db, "cron_failures", "insert");
  assertEquals(failureInserts.length, 1);
  const payload = failureInserts[0].payload as Record<string, unknown>;
  assert(String(payload.error_message).includes("unlinked_phase"));
});

// Fase 4 (select do alvo órfão) com erro: mesmo contrato, mas o RPC dá certo
// e é o `select` seguinte que quebra.
Deno.test("instagram-automation-cron: select de alvo orfao com erro não aborta as fases seguintes", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queueRpc("reconcile_unlinked_automation_targets", { data: { marked: 0, cleared: 0 }, error: null });
  // Fase 4: o select explode.
  db.queue("instagram_comment_automations", "select", { data: null, error: { message: "select indisponível" } });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });
  db.queue("cron_failures", "insert", { data: null, error: null });

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.failed, 1);

  // As fases seguintes rodaram mesmo com o select da fase 4 falhando.
  assertEquals(rpcCallsFor(db, "claim_retryable_automation_sends").length, 1);
  assertEquals(callsFor(db, "instagram_webhook_events", "delete").length, 1);

  const failureInserts = callsFor(db, "cron_failures", "insert");
  assertEquals(failureInserts.length, 1);
  const payload = failureInserts[0].payload as Record<string, unknown>;
  assert(String(payload.error_message).includes("unlinked_phase"));
});

// ══════════════════════════════ Fase 8: purge ══════════════════════════════

Deno.test("instagram-automation-cron: purge apaga processed_at IS NOT NULL e received_at < now - 30 dias", async () => {
  const db = createSupabaseQueryMock();
  queueEmptyRun(db);

  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  const purgeCalls = callsFor(db, "instagram_webhook_events", "delete");
  assertEquals(purgeCalls.length, 1);
  const cutoff = new Date(FIXED_NOW.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  assert(hasModifier(purgeCalls[0], "not", ["processed_at", "is", null]));
  assert(hasModifier(purgeCalls[0], "lt", ["received_at", cutoff]));
});

// ═══════════════ Plano sem automação (teste reverso, Task 9) ═══════════════

Deno.test("cron_skips_workspace_when_feature_off: retry de workspace sem o plano -> skipped, sem DM, automação intacta", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("fail_ineligible_automation_sends", { data: 0, error: null });
  db.queueRpc("sweep_pending_instagram_automation_links", { data: 0, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4 (alvo órfão), vazia
  db.queue("instagram_webhook_events", "select", { data: [], error: null });
  db.queueRpc("claim_retryable_automation_sends", {
    data: [claimedSendFixture({ media_id: MEDIA_ID })],
    error: null,
  });
  db.queue("instagram_comment_automations", "select", {
    data: {
      ativo: true,
      dm_message: "msg",
      public_reply: null,
      client_id: CLIENT_ID,
      ig_media_id: MEDIA_ID,
      workflow_post_id: null,
    },
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: ACCOUNT_ROW_ID }, error: null }); // aptidão
  db.queueRpc("effective_plan_feature", { data: false, error: null });
  db.queue("instagram_automation_sends", "update", { data: null, error: null });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 7 (re-check), vazia
  db.queue("instagram_webhook_events", "delete", { data: null, error: null });

  // fetchFn/decryptToken continuam `unreachable`: nenhuma DM pode sair aqui.
  const handler = createInstagramAutomationCronHandler(baseDeps(db));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, failed: 0 });

  const gate = rpcCallsFor(db, "effective_plan_feature");
  assertEquals(gate.length, 1);
  assertEquals(gate[0].payload, { ws_id: CONTA_ID, feature_key: "feature_instagram_automation" });
  const sendUpdates = callsFor(db, "instagram_automation_sends", "update");
  assertEquals(sendUpdates.length, 1);
  assertEquals(sendUpdates[0].payload, { status: "skipped", skip_reason: "plan_feature_off" });
  assert(hasModifier(sendUpdates[0], "eq", ["id", SEND_ID]));
  assertEquals(rpcCallsFor(db, "mark_automation_dm_sent").length, 0);
  assertEquals(callsFor(db, "instagram_comment_automations", "update").length, 0);
  assertEquals(callsFor(db, "cron_failures", "insert").length, 0);
});

// ══════════════ Resposta a story: sweep, retry, re-check, 7b, purge ══════════

const STORY_AUTOMATION_REF = { client_id: CLIENT_ID, conta_id: CONTA_ID, trigger_kind: "story_reply" };
const COMMENT_AUTOMATION_REF = { client_id: CLIENT_ID, conta_id: CONTA_ID, trigger_kind: "comment" };
const VELHO = "2026-08-13T11:00:00.000+00:00"; // 25 h antes de FIXED_NOW
const RECENTE = "2026-08-14T11:00:00.000+00:00"; // 1 h antes de FIXED_NOW
const TICK_MS = 5 * 60 * 1000;

async function runCron(db: Db, overrides: Partial<InstagramAutomationCronDeps> = {}) {
  const handler = createInstagramAutomationCronHandler(baseDeps(db, overrides));
  const response = await handler(
    new Request("https://example.test/instagram-automation-cron", {
      headers: { "x-cron-secret": CRON_SECRET },
    }),
  );
  assertEquals(response.status, 200);
  return await readJson(response);
}

// Fases 4, 7 e 7b (só as de story) leem a mesma tabela, nessa ordem.
function queueAutomations(db: Db, active: Array<{ trigger_kind: string }>) {
  db.queue("instagram_comment_automations", "select", { data: [], error: null });
  db.queue("instagram_comment_automations", "select", { data: active, error: null });
  db.queue("instagram_comment_automations", "select", {
    data: active.filter((a) => a.trigger_kind === "story_reply"),
    error: null,
  });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
}

const plainToken = (t: string) => Promise.resolve(`plain:${t}`);

// Graph falso das assinaturas: registra "METODO token" e deixa cada conta (pelo
// token) falhar no POST ou não confirmar `messages` no GET.
function subscriptionsGraph(opts: { failPost?: string[]; fieldsFor?: (token: string) => string[] } = {}) {
  const calls: Array<{ method: string; path: string; token: string }> = [];
  const fetchFn = ((input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const token = new Headers(init?.headers).get("Authorization")!.replace("Bearer plain:", "");
    if (!url.pathname.endsWith("/me/subscribed_apps")) throw new Error(`fetch não mapeado: ${url}`);
    calls.push({ method, path: `/me/subscribed_apps${url.search}`, token });
    if (method === "POST") {
      const body = opts.failPost?.includes(token) ? { error: { message: "graph recusou", code: 10 } } : { success: true };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }
    const fields = opts.fieldsFor?.(token) ?? ["comments", "messages"];
    return Promise.resolve(new Response(JSON.stringify({ data: [{ subscribed_fields: fields }] }), { status: 200 }));
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

function accountRow(n: number) {
  return { id: `acct-${String(n).padStart(2, "0")}`, client_id: CLIENT_ID + n, encrypted_access_token: `tok-${n}` };
}

function storyRefs(n: number) {
  return Array.from({ length: n }, (_, i) => ({ ...STORY_AUTOMATION_REF, client_id: CLIENT_ID + i }));
}

Deno.test("instagram-automation-cron: evento órfão de story é reprocessado pelo caminho de story, não carimbado em silêncio", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "select", {
    data: [{
      id: "row-story-1",
      delivery_id: "delivery-1",
      ig_user_id: "ig-user-1",
      kind: "story_reply",
      comment_id: null,
      message_mid: "mid-1",
      raw: {
        kind: "story_reply",
        sender_id: "igsid-1",
        mid: "mid-1",
        text: "quero",
        story_id: "story-1",
        timestamp: "2026-08-14T11:30:00.000Z",
      },
    }],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: [{ ...accountRow(0), instagram_user_id: "ig-user-1" }],
    error: null,
  });
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4
  db.queue("instagram_comment_automations", "select", {
    data: [{
      id: AUTOMATION_ID,
      ...STORY_AUTOMATION_REF,
      ig_media_id: null,
      workflow_post_id: null,
      story_media_ids: null,
      keywords: [],
      created_at: "2026-08-01T00:00:00.000Z",
    }],
    error: null,
  });
  db.queueRpc("claim_story_automation_send", { data: [{ send_id: null, outcome: "duplicate" }], error: null });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });

  assertEquals(await runCron(db), { ok: true, failed: 0 });

  const [sweep] = callsFor(db, "instagram_webhook_events", "select");
  const columns = String(sweep.selectArgs[0][0]).split(",").map((c) => c.trim());
  for (const column of ["kind", "comment_id", "message_mid"]) assert(columns.includes(column), `sweep sem ${column}`);
  assert(hasModifier(sweep, "order", ["received_at", { ascending: true }]));

  const claims = rpcCallsFor(db, "claim_story_automation_send");
  assertEquals(claims.length, 1);
  assertEquals((claims[0].payload as Record<string, unknown>).p_message_mid, "mid-1");
  assertEquals(rpcCallsFor(db, "claim_automation_send").length, 0);
  assertEquals(callsFor(db, "instagram_webhook_events", "update").length, 1);
});

Deno.test("instagram-automation-cron: retry de story manda a DM pelo IGSID, não como private reply", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4
  db.queueRpc("claim_retryable_automation_sends", {
    data: [claimedSendFixture({
      trigger_kind: "story_reply",
      comment_id: null,
      message_mid: "mid-1",
      media_id: "story-1",
      commenter_id: "igsid-1",
    })],
    error: null,
  });
  db.queue("instagram_comment_automations", "select", {
    data: {
      ativo: true,
      dm_message: "msg",
      public_reply: null,
      client_id: CLIENT_ID,
      ig_media_id: null,
      workflow_post_id: null,
      trigger_kind: "story_reply",
      story_media_ids: null,
    },
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: { id: ACCOUNT_ROW_ID }, error: null }); // aptidão

  const bodies: unknown[] = [];
  const fetchFn = ((_input: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response(JSON.stringify({ message_id: "m1" }), { status: 200 }));
  }) as unknown as typeof fetch;

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });
  assertEquals(bodies, [{ recipient: { id: "igsid-1" }, message: { text: "msg" } }]);
  assertEquals(callsFor(db, "instagram_automation_sends", "update")[0].payload, { status: "sent" });
});

Deno.test("instagram-automation-cron: re-check sem 'messages' -> limpa só messages_subscribed_at e notifica quem tem story ativa", async () => {
  const db = createSupabaseQueryMock();
  queueAutomations(db, [COMMENT_AUTOMATION_REF, STORY_AUTOMATION_REF]);
  db.queue("instagram_accounts", "select", {
    data: [{ ...accountRow(0), comments_subscribed_at: RECENTE, messages_subscribed_at: VELHO }],
    error: null,
  });
  db.queueRpc("resolve_notification_targets", { data: ["user-1"], error: null });
  const { fetchFn, calls } = subscriptionsGraph({ fieldsFor: () => ["comments"] });

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });

  const recheck = callsFor(db, "instagram_accounts", "select")[0];
  const cutoff = new Date(FIXED_NOW.getTime() - 24 * 60 * 60 * 1000).toISOString();
  assert(hasModifier(recheck, "or", [`comments_subscribed_at.lt.${cutoff},messages_subscribed_at.lt.${cutoff}`]));
  assertEquals(calls.length, 1);
  const updates = callsFor(db, "instagram_accounts", "update");
  assertEquals(updates.map((u: QueryCall) => u.payload), [{ messages_subscribed_at: null }]);
  const notified = rpcCallsFor(db, "insert_notification_batch");
  assertEquals(notified.length, 1);
  assertEquals(
    ((notified[0].payload as Record<string, unknown>).p_metadata as Record<string, unknown>).reason,
    "subscription_lost",
  );
});

Deno.test("instagram-automation-cron: re-check sem 'messages' não notifica cliente sem automação de story", async () => {
  const db = createSupabaseQueryMock();
  queueAutomations(db, [COMMENT_AUTOMATION_REF]);
  db.queue("instagram_accounts", "select", {
    data: [{ ...accountRow(0), comments_subscribed_at: null, messages_subscribed_at: VELHO }],
    error: null,
  });
  const { fetchFn } = subscriptionsGraph({ fieldsFor: () => [] });

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });

  // comments nulo continua nulo: o carimbo que não estava posto não entra no update.
  assertEquals(callsFor(db, "instagram_accounts", "update").map((u: QueryCall) => u.payload), [
    { messages_subscribed_at: null },
  ]);
  assertEquals(rpcCallsFor(db, "insert_notification_batch").length, 0);
});

Deno.test("instagram-automation-cron: re-check com os dois carimbos vencidos -> um GET, um update, um aviso", async () => {
  for (
    const [fields, payload, notices] of [
      [["comments", "messages"], {
        comments_subscribed_at: FIXED_NOW.toISOString(),
        messages_subscribed_at: FIXED_NOW.toISOString(),
      }, 0],
      [["messages"], { comments_subscribed_at: null, messages_subscribed_at: FIXED_NOW.toISOString() }, 1],
      [[], { comments_subscribed_at: null, messages_subscribed_at: null }, 1],
    ] as Array<[string[], Record<string, unknown>, number]>
  ) {
    const db = createSupabaseQueryMock();
    queueAutomations(db, [STORY_AUTOMATION_REF]);
    db.queue("instagram_accounts", "select", {
      data: [{ ...accountRow(0), comments_subscribed_at: VELHO, messages_subscribed_at: VELHO }],
      error: null,
    });
    db.queueRpc("resolve_notification_targets", { data: ["user-1"], error: null });
    const { fetchFn, calls } = subscriptionsGraph({ fieldsFor: () => fields });

    assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });
    assertEquals(calls.map((c) => c.method), ["GET"]);
    assertEquals(callsFor(db, "instagram_accounts", "update").map((u: QueryCall) => u.payload), [payload]);
    assertEquals(rpcCallsFor(db, "insert_notification_batch").length, notices);
  }
});

Deno.test("instagram-automation-cron: 7b assina messages na conta apta com story ativa e carimba só o que o GET confirma", async () => {
  const db = createSupabaseQueryMock();
  // Dois clientes: só o primeiro tem automação de story.
  queueAutomations(db, [STORY_AUTOMATION_REF, { ...COMMENT_AUTOMATION_REF, client_id: 999 }]);
  db.queue("instagram_accounts", "select", { data: [], error: null }); // fase 7
  db.queue("instagram_accounts", "select", { data: [accountRow(0)], error: null }); // fase 7b
  const { fetchFn, calls } = subscriptionsGraph();

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });

  const eligible = callsFor(db, "instagram_accounts", "select")[1];
  assert(hasModifier(eligible, "in", ["client_id", [CLIENT_ID]]), "conta sem automação de story não é tocada");
  assert(hasModifier(eligible, "eq", ["authorization_status", "active"]));
  assert(hasModifier(eligible, "contains", ["permissions", [
    "instagram_business_manage_comments",
    "instagram_business_manage_messages",
  ]]));
  assert(hasModifier(eligible, "not", ["encrypted_access_token", "is", null]));
  assert(hasModifier(eligible, "is", ["messages_subscribed_at", null]));
  assertEquals(calls, [
    { method: "POST", path: "/me/subscribed_apps?subscribed_fields=comments,messages", token: "tok-0" },
    { method: "GET", path: "/me/subscribed_apps", token: "tok-0" },
  ]);
  const updates = callsFor(db, "instagram_accounts", "update");
  assertEquals(updates.map((u: QueryCall) => u.payload), [{ messages_subscribed_at: FIXED_NOW.toISOString() }]);
  assert(hasModifier(updates[0], "eq", ["id", "acct-00"]));
});

Deno.test("instagram-automation-cron: 7b só assina clientes de workspace com as duas flags, lidas uma vez por workspace", async () => {
  const OTHER_CONTA = "22222222-2222-2222-2222-222222222222";
  const db = createSupabaseQueryMock();
  queueAutomations(db, [
    STORY_AUTOMATION_REF,
    { ...STORY_AUTOMATION_REF, client_id: CLIENT_ID + 1 },
    { ...STORY_AUTOMATION_REF, client_id: CLIENT_ID + 2, conta_id: OTHER_CONTA },
  ]);
  db.queue("instagram_accounts", "select", { data: [], error: null }); // fase 7
  db.queue("instagram_accounts", "select", { data: [accountRow(0)], error: null }); // fase 7b
  db.queueRpc(
    "effective_plan_feature",
    { data: true, error: null },
    { data: true, error: null },
    { data: true, error: null },
    { data: false, error: null },
  );
  const { fetchFn } = subscriptionsGraph();

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });
  assertEquals(rpcCallsFor(db, "effective_plan_feature").map((c: QueryCall) => c.payload), [
    { ws_id: CONTA_ID, feature_key: "feature_instagram_automation" },
    { ws_id: CONTA_ID, feature_key: "feature_instagram_story_automation" },
    { ws_id: OTHER_CONTA, feature_key: "feature_instagram_automation" },
    { ws_id: OTHER_CONTA, feature_key: "feature_instagram_story_automation" },
  ]);
  const eligible = callsFor(db, "instagram_accounts", "select")[1];
  assert(hasModifier(eligible, "in", ["client_id", [CLIENT_ID, CLIENT_ID + 1]]));
  assertEquals(callsFor(db, "instagram_accounts", "update").length, 1);
});

Deno.test("instagram-automation-cron: 7b sem uma das flags -> nem busca contas nem chama a Graph", async () => {
  for (const [flags, reads] of [[[false], 1], [[true, false], 2]] as Array<[boolean[], number]>) {
    const db = createSupabaseQueryMock();
    queueAutomations(db, [STORY_AUTOMATION_REF]);
    for (const data of flags) db.queueRpc("effective_plan_feature", { data, error: null });
    assertEquals(await runCron(db), { ok: true, failed: 0 });
    assertEquals(callsFor(db, "instagram_accounts", "select").length, 1); // só a fase 7
    assertEquals(rpcCallsFor(db, "effective_plan_feature").length, reads, "sem a de automação, nem lê a de story");
  }
});

Deno.test("instagram-automation-cron: 7b, falha ao ler a flag de um workspace conta uma falha e não para os outros", async () => {
  const OTHER_CONTA = "22222222-2222-2222-2222-222222222222";
  const db = createSupabaseQueryMock();
  queueAutomations(db, [
    { ...STORY_AUTOMATION_REF, client_id: CLIENT_ID + 1, conta_id: OTHER_CONTA },
    STORY_AUTOMATION_REF,
  ]);
  db.queue("instagram_accounts", "select", { data: [], error: null }); // fase 7
  db.queue("instagram_accounts", "select", { data: [accountRow(0)], error: null }); // fase 7b
  // effectivePlanFeature relança o erro do PostgREST como veio: objeto simples, não Error.
  db.queueRpc(
    "effective_plan_feature",
    { data: null, error: { message: "db indisponível", code: "57014" } },
    { data: true, error: null },
    { data: true, error: null },
  );
  const { fetchFn } = subscriptionsGraph();

  const logs: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 1 });
  } finally {
    console.error = originalError;
  }
  const eligible = callsFor(db, "instagram_accounts", "select")[1];
  assert(hasModifier(eligible, "in", ["client_id", [CLIENT_ID]]), "workspace sem flag lida fica de fora");
  assertEquals(callsFor(db, "instagram_accounts", "update").length, 1);
  const reports = callsFor(db, "cron_failures", "insert");
  assertEquals(reports.length, 1);
  assertEquals((reports[0].payload as Record<string, unknown>).error_message, "story flag: db indisponível");
  assert(
    logs.includes(`[instagram-automation-cron] flag de story ilegível (workspace ${OTHER_CONTA}): db indisponível`),
    logs.join("\n"),
  );
});

Deno.test("instagram-automation-cron: 7b sem confirmação no GET -> não carimba, não conta falha e não notifica", async () => {
  const db = createSupabaseQueryMock();
  queueAutomations(db, [STORY_AUTOMATION_REF]);
  db.queue("instagram_accounts", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: [accountRow(0)], error: null });
  const { fetchFn, calls } = subscriptionsGraph({ fieldsFor: () => ["comments"] });

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 0 });
  assertEquals(calls.map((c) => c.method), ["POST", "GET"]);
  assertEquals(callsFor(db, "instagram_accounts", "update").length, 0);
  assertEquals(rpcCallsFor(db, "insert_notification_batch").length, 0);
});

Deno.test("instagram-automation-cron: 7b não roda para quem só tem automação de comentário", async () => {
  const db = createSupabaseQueryMock();
  queueAutomations(db, [COMMENT_AUTOMATION_REF]);
  assertEquals(await runCron(db), { ok: true, failed: 0 });
  assertEquals(callsFor(db, "instagram_accounts", "select").length, 1); // só a fase 7
});

Deno.test("instagram-automation-cron: 7b, falha de uma conta não para as outras, não notifica o cliente nem vira alerta do cron", async () => {
  const db = createSupabaseQueryMock();
  queueAutomations(db, storyRefs(4));
  db.queue("instagram_accounts", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: [0, 1, 2, 3].map(accountRow), error: null });
  const { fetchFn } = subscriptionsGraph({ failPost: ["tok-1"] });
  // tok-1 é recusada pela Graph; tok-3 nem descriptografa.
  const decryptToken = (t: string) =>
    t === "tok-3" ? Promise.reject(new Error(`falha ao abrir ${t}`)) : plainToken(t);

  const logs: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    assertEquals(await runCron(db, { fetchFn, decryptToken }), { ok: true, failed: 0 });
  } finally {
    console.error = originalError;
  }

  const stamped = callsFor(db, "instagram_accounts", "update").map((u: QueryCall) => u.modifiers[0].args[1]);
  assertEquals([...stamped].sort(), ["acct-00", "acct-02"]);
  // Só o carimbo é gravado: authorization_status não muda por esta fase.
  for (const u of callsFor(db, "instagram_accounts", "update")) {
    assertEquals(u.payload, { messages_subscribed_at: FIXED_NOW.toISOString() });
  }
  assertEquals(rpcCallsFor(db, "insert_notification_batch").length, 0);
  assertEquals(callsFor(db, "cron_failures", "insert").length, 0);
  for (const id of ["acct-01", "acct-03"]) assert(logs.some((l) => l.includes(id)), `falha de ${id} sem log`);
  assert(!logs.some((l) => l.includes("tok-")), "token não pode ir para o log");
});

Deno.test("instagram-automation-cron: 7b, erro de banco (busca ou carimbo) conta como falha e é reportado", async () => {
  for (const failing of ["select", "update"] as const) {
    const db = createSupabaseQueryMock();
    queueAutomations(db, storyRefs(2));
    db.queue("instagram_accounts", "select", { data: [], error: null }); // fase 7
    db.queue(
      "instagram_accounts",
      "select",
      failing === "select"
        ? { data: null, error: { message: "db indisponível" } }
        : { data: [0, 1].map(accountRow), error: null },
    );
    if (failing === "update") {
      db.queue("instagram_accounts", "update", { data: null, error: { message: "db indisponível" } });
    }
    const { fetchFn } = subscriptionsGraph();

    assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 1 });

    // O carimbo que falhou não impede a conta seguinte.
    assertEquals(callsFor(db, "instagram_accounts", "update").length, failing === "select" ? 0 : 2);
    const reports = callsFor(db, "cron_failures", "insert");
    assertEquals(reports.length, 1);
    assert(String((reports[0].payload as Record<string, unknown>).error_message).includes("story subscription"));
  }
});

Deno.test("instagram-automation-cron: 7b roda mesmo com a busca de contas da fase 7 falhando", async () => {
  const db = createSupabaseQueryMock();
  queueAutomations(db, [STORY_AUTOMATION_REF]);
  db.queue("instagram_accounts", "select", { data: null, error: { message: "db indisponível" } });
  db.queue("instagram_accounts", "select", { data: [accountRow(0)], error: null });
  const { fetchFn } = subscriptionsGraph();

  assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed: 1 });
  assertEquals(callsFor(db, "instagram_accounts", "update").length, 1);
});

Deno.test("instagram-automation-cron: 7b busca as próprias automações de story e roda mesmo com a lista da fase 7 falhando ou cortada", async () => {
  for (
    const [phase7, failed] of [
      [{ data: null, error: { message: "db indisponível" } }, 1],
      [{ data: [COMMENT_AUTOMATION_REF], error: null }, 0], // cortada no teto de linhas, sem a de story
    ] as Array<[{ data: unknown; error: unknown }, number]>
  ) {
    const db = createSupabaseQueryMock();
    db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4
    db.queue("instagram_comment_automations", "select", phase7);
    db.queue("instagram_comment_automations", "select", {
      data: [STORY_AUTOMATION_REF, STORY_AUTOMATION_REF], // duas automações do mesmo cliente
      error: null,
    });
    db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });
    if (!failed) db.queue("instagram_accounts", "select", { data: [], error: null }); // fase 7
    db.queue("instagram_accounts", "select", { data: [accountRow(0)], error: null }); // fase 7b
    const { fetchFn } = subscriptionsGraph();

    assertEquals(await runCron(db, { fetchFn, decryptToken: plainToken }), { ok: true, failed });

    const own = callsFor(db, "instagram_comment_automations", "select")[2];
    assert(hasModifier(own, "eq", ["trigger_kind", "story_reply"]));
    assert(hasModifier(own, "eq", ["ativo", true]));
    const eligible = callsFor(db, "instagram_accounts", "select").at(-1)!;
    assert(hasModifier(eligible, "in", ["client_id", [CLIENT_ID]]));
    assertEquals(callsFor(db, "instagram_accounts", "update").map((u: QueryCall) => u.payload), [
      { messages_subscribed_at: FIXED_NOW.toISOString() },
    ]);
  }
});

Deno.test("instagram-automation-cron: 7b, busca das automações de story com erro conta uma falha e não toca em conta", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_comment_automations", "select", { data: [], error: null }); // fase 4
  db.queue("instagram_comment_automations", "select", { data: [STORY_AUTOMATION_REF], error: null }); // fase 7
  db.queue("instagram_comment_automations", "select", { data: null, error: { message: "db indisponível" } });
  db.queueRpc("claim_retryable_automation_sends", { data: [], error: null });

  assertEquals(await runCron(db), { ok: true, failed: 1 });

  assertEquals(callsFor(db, "instagram_accounts", "select").length, 1, "só a fase 7");
  const [report] = callsFor(db, "cron_failures", "insert");
  assert(String((report.payload as Record<string, unknown>).error_message).includes("story subscription"));
  assertEquals(callsFor(db, "instagram_webhook_events", "delete").length, 1, "o purge roda depois");
});

Deno.test("instagram-automation-cron: 7b tenta no máximo 10 contas por tick e gira: quem nunca confirma não trava as demais", async () => {
  const attempted = new Set<string>();
  for (const tick of [0, 1, 2]) {
    const db = createSupabaseQueryMock();
    queueAutomations(db, storyRefs(25));
    db.queue("instagram_accounts", "select", { data: [], error: null });
    db.queue("instagram_accounts", "select", { data: Array.from({ length: 25 }, (_, i) => accountRow(i)), error: null });
    const { fetchFn, calls } = subscriptionsGraph({ fieldsFor: () => [] }); // ninguém confirma
    await runCron(db, {
      fetchFn,
      decryptToken: plainToken,
      now: () => new Date(FIXED_NOW.getTime() + tick * TICK_MS),
    });

    assert(hasModifier(callsFor(db, "instagram_accounts", "select")[1], "order", ["id", { ascending: true }]));
    const posts = calls.filter((c) => c.method === "POST").map((c) => c.token);
    assertEquals(new Set(posts).size, 10);
    assertEquals(posts.length, 10);
    posts.forEach((t) => attempted.add(t));
  }
  assertEquals(attempted.size, 25, "em 3 ticks as 25 contas precisam ter sido tentadas");
});

Deno.test("instagram-automation-cron: purge apaga story com mais de 30 dias mesmo sem processed_at, e um delete não depende do outro", async () => {
  const cutoff = new Date(FIXED_NOW.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  for (const failing of [0, 1]) {
    const db = createSupabaseQueryMock();
    // Evento preso: a busca de contas falha, então a linha fica sem carimbo.
    db.queue("instagram_webhook_events", "select", {
      data: [{ id: "row-preso", ig_user_id: "ig-user-1", kind: "story_reply", comment_id: null, message_mid: "mid-1", raw: {} }],
      error: null,
    });
    db.queue("instagram_accounts", "select", { data: null, error: { message: "db indisponível" } });
    queueAutomations(db, []);
    for (const i of [0, 1]) {
      db.queue("instagram_webhook_events", "delete", {
        data: null,
        error: i === failing ? { message: "delete indisponível" } : null,
      });
    }

    assertEquals(await runCron(db), { ok: true, failed: 1 });

    const purges = callsFor(db, "instagram_webhook_events", "delete");
    assertEquals(purges.length, 2);
    assertEquals(purges[0].modifiers, [
      { method: "not", args: ["processed_at", "is", null] },
      { method: "lt", args: ["received_at", cutoff] },
    ]);
    assertEquals(purges[1].modifiers, [
      { method: "eq", args: ["kind", "story_reply"] },
      { method: "lt", args: ["received_at", cutoff] },
    ]);
  }
});

Deno.test("instagram-automation-cron: sweep com erro -> o purge de story roda mesmo assim", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "select", { data: null, error: { message: "select indisponível" } });
  queueAutomations(db, []);
  assertEquals(await runCron(db), { ok: true, failed: 1 });
  assertEquals(callsFor(db, "instagram_webhook_events", "delete").length, 2);
});
