import { assertEquals, readJson } from "./assert.ts";
import { createSupabaseQueryMock as createBaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import { callsBeyondAccess, STAFF_ACCESS, withHubAccess } from "./hub-access-mock.ts";
import { createHubMensagensHandler } from "../hub-mensagens/handler.ts";

// Hub functions now resolve access through hub_access_context (client login).
const createSupabaseQueryMock = () => withHubAccess(createBaseQueryMock());

const buildCorsHeaders = () => ({ "Access-Control-Allow-Origin": "https://app.mesaas.com" });

function makeHandler(db: ReturnType<typeof createSupabaseQueryMock>) {
  return createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: async () => true,
  });
}

// resolveHubToken hits client_hub_tokens + effective_plan_feature (feature_hub_portal),
// then the handler checks effective_plan_feature (feature_mensagens) itself.
function setupToken(db: ReturnType<typeof createSupabaseQueryMock>, mensagensOn = true) {
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queueRpc("effective_plan_feature", { data: true, error: null });
  db.queueRpc("effective_plan_feature", { data: mensagensOn, error: null });
}

const FEED_ROW = {
  source: "post_feedback", item_id: 1, cliente_id: 14, cliente_nome: "ACME",
  post_id: 7, workflow_id: 3, post_titulo: "Post de julho",
  action: "mensagem", content: "Oi!", is_workspace_user: true,
  author_user_id: "u-1", author_name: "Ana", author_avatar_url: null,
  created_at: "2026-07-30T10:00:00.000Z",
};

Deno.test("hub-mensagens: invalid token returns 404", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=bad"));
  assertEquals(res.status, 404);
});

Deno.test("hub-mensagens: feature_mensagens off returns 403", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db, false);
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t"));
  assertEquals(res.status, 403);
});

Deno.test("hub-mensagens: GET returns feed items + unread", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("get_mensagens_feed", { data: [FEED_ROW], error: null });
  db.queueRpc("get_mensagens_unread", { data: [{ cliente_id: 14, unread_count: 2 }], error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t"));
  assertEquals(res.status, 200);
  const body = await readJson(res);
  assertEquals(body.items.length, 1);
  assertEquals(body.unread, 2);

  // Assert tenant scoping: verify RPC calls include correct account/client ids from token
  const feedCall = db.calls.find((c) => c.table === "rpc:get_mensagens_feed");
  assertEquals(feedCall?.payload?.p_conta_id, "conta-1");
  assertEquals(feedCall?.payload?.p_cliente_id, 14);

  const unreadCall = db.calls.find((c) => c.table === "rpc:get_mensagens_unread");
  assertEquals(unreadCall?.payload?.p_conta_id, "conta-1");
  assertEquals(unreadCall?.payload?.p_cliente_id, 14);
});

Deno.test("hub-mensagens: GET nulls author_avatar_url for every item", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("get_mensagens_feed", {
    data: [
      { ...FEED_ROW, author_avatar_url: "https://cdn.example.com/ana.jpg" },
      { ...FEED_ROW, item_id: 2, author_avatar_url: null },
      { ...FEED_ROW, item_id: 3, is_workspace_user: false, author_avatar_url: "https://cdn.example.com/cli.jpg" },
    ],
    error: null,
  });
  db.queueRpc("get_mensagens_unread", { data: [{ cliente_id: 14, unread_count: 0 }], error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t"));
  assertEquals(res.status, 200);
  const body = await readJson(res);
  assertEquals(body.items.length, 3);
  for (const item of body.items) assertEquals(item.author_avatar_url, null);
  assertEquals(body.items[0].author_name, "Ana");
  assertEquals(body.items[2].item_id, 3);
});

Deno.test("hub-mensagens: GET forwards the composite cursor to get_mensagens_feed", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("get_mensagens_feed", { data: [FEED_ROW], error: null });
  db.queueRpc("get_mensagens_unread", { data: [{ cliente_id: 14, unread_count: 2 }], error: null });
  const res = await makeHandler(db)(
    new Request(
      "https://x.test/hub-mensagens?token=t&before=2026-07-30T10:00:00.000Z&before_source=post_feedback&before_item_id=1",
    ),
  );
  assertEquals(res.status, 200);

  const feedCall = db.calls.find((c) => c.table === "rpc:get_mensagens_feed");
  assertEquals(feedCall?.payload?.p_before, "2026-07-30T10:00:00.000Z");
  assertEquals(feedCall?.payload?.p_before_source, "post_feedback");
  assertEquals(feedCall?.payload?.p_before_item_id, 1);
});

Deno.test("hub-mensagens: GET tolerates a non-integer before_item_id instead of 500ing", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("get_mensagens_feed", { data: [FEED_ROW], error: null });
  db.queueRpc("get_mensagens_unread", { data: [{ cliente_id: 14, unread_count: 2 }], error: null });
  const res = await makeHandler(db)(
    new Request(
      "https://x.test/hub-mensagens?token=t&before=2026-07-30T10:00:00.000Z&before_source=post_feedback&before_item_id=1.5",
    ),
  );
  assertEquals(res.status, 200);

  const feedCall = db.calls.find((c) => c.table === "rpc:get_mensagens_feed");
  assertEquals(feedCall?.payload?.p_before_item_id, 1);
});

Deno.test("hub-mensagens: GET with count=1 returns only unread", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("get_mensagens_unread", { data: [{ cliente_id: 14, unread_count: 5 }], error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t&count=1"));
  assertEquals(res.status, 200);
  const body = await readJson(res);
  assertEquals(body.unread, 5);
});

Deno.test("hub-mensagens: POST requires content", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t", content: "   " }),
  }));
  assertEquals(res.status, 400);
});

Deno.test("hub-mensagens: POST inserts a general message scoped to the token's cliente", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queue("mensagens", "insert", { data: { id: 9 }, error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t", content: "Olá equipe!" }),
  }));
  assertEquals(res.status, 200);
  const body = await readJson(res);
  assertEquals(body.ok, true);

  // Assert tenant scoping: verify insert payload uses token-resolved account/client ids, not request body
  const insertCall = db.calls.find((c) => c.table === "mensagens" && c.operation === "insert");
  assertEquals(insertCall?.payload, {
    conta_id: "conta-1",
    cliente_id: 14,
    content: "Olá equipe!",
    is_workspace_user: false,
    hub_person_id: null,
    hub_person_nome: null,
  });
});

Deno.test("hub-mensagens: POST records the logged-in person on the mensagens insert", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  const person = { id: "8d1b7c2e-0000-4000-8000-000000000001", nome: "Marina Souza", email: "marina@cliente.test" };
  db.queueRpc("hub_access_context", { data: { require_login: true, person }, error: null });
  db.queue("mensagens", "insert", { data: { id: 9 }, error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-hub-session": "sess-abc" },
    body: JSON.stringify({ token: "t", content: "Olá equipe!" }),
  }));
  assertEquals(res.status, 200);
  const insertCall = db.calls.find((c) => c.table === "mensagens" && c.operation === "insert");
  assertEquals(insertCall?.payload, {
    conta_id: "conta-1",
    cliente_id: 14,
    content: "Olá equipe!",
    is_workspace_user: false,
    hub_person_id: person.id,
    hub_person_nome: person.nome,
  });
});

Deno.test("hub-mensagens: a gated client without a session gets 401 login_required and nothing is inserted", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("hub_access_context", { data: { require_login: true, person: null }, error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t", content: "Olá equipe!" }),
  }));
  assertEquals(res.status, 401);
  assertEquals((await readJson(res)).code, "login_required");
  assertEquals(db.calls.some((c) => c.table === "mensagens" && c.operation === "insert"), false);
});

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------

function selectiveRateLimit(denyPrefix: string, calls: Array<{ key: string; max: number; windowSeconds: number }>) {
  return async (_db: unknown, key: string, max: number, windowSeconds: number) => {
    calls.push({ key, max, windowSeconds });
    return !key.startsWith(denyPrefix);
  };
}

Deno.test("hub-mensagens: invalid token with rateLimit denied returns 429, not 404", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });

  const handler = createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: selectiveRateLimit("hub-badtoken:", []),
  });
  const response = await handler(new Request("https://x.test/hub-mensagens?token=bad", {
    headers: { "x-forwarded-for": "9.9.9.9" },
  }));

  assertEquals(response.status, 429);
  assertEquals(await readJson(response), { error: "Muitas tentativas. Aguarde alguns minutos." });
});

Deno.test("hub-mensagens: invalid token still 404s when the badtoken limit is not exceeded", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });

  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=bad"));
  assertEquals(res.status, 404);
});

Deno.test("hub-mensagens: valid token over the hub-read budget returns 429 before the feature check", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });

  const handler = createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: selectiveRateLimit("hub-read:", []),
  });
  const response = await handler(new Request("https://x.test/hub-mensagens?token=t"));

  assertEquals(response.status, 429);
});

Deno.test("hub-mensagens: POST over the hub-write budget returns 429 and inserts nothing", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);

  const handler = createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: selectiveRateLimit("hub-write:", []),
  });
  const response = await handler(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t", content: "Olá equipe!" }),
  }));

  assertEquals(response.status, 429);
  assertEquals(await readJson(response), { error: "Muitas tentativas. Aguarde alguns minutos." });
  assertEquals(
    db.calls.some((c) => c.table === "mensagens" && c.operation === "insert"),
    false,
    "the write budget must be checked before the insert",
  );
});

Deno.test("hub-mensagens: POST content checks the hub-write key/limit scoped to the token's account+cliente", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queue("mensagens", "insert", { data: { id: 9 }, error: null });
  const calls: Array<{ key: string; max: number; windowSeconds: number }> = [];

  const handler = createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: selectiveRateLimit("__never__", calls),
  });
  const response = await handler(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t", content: "Olá equipe!" }),
  }));

  assertEquals(response.status, 200);
  const writeCall = calls.find((c) => c.key.startsWith("hub-write:"));
  assertEquals(writeCall, { key: "hub-write:hub-mensagens:conta-1:14", max: 30, windowSeconds: 3600 });
});

Deno.test("hub-mensagens: POST /seen does not check the hub-write budget", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("mark_mensagens_seen", { data: null, error: null });
  const calls: Array<{ key: string; max: number; windowSeconds: number }> = [];

  const handler = createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: selectiveRateLimit("__never__", calls),
  });
  const response = await handler(new Request("https://x.test/hub-mensagens/seen", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t" }),
  }));

  assertEquals(response.status, 200);
  assertEquals(calls.some((c) => c.key.startsWith("hub-write:")), false);
});

Deno.test("hub-mensagens: POST /seen marks the cliente marker", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("mark_mensagens_seen", { data: null, error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens/seen", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "t" }),
  }));
  assertEquals(res.status, 200);
});

const ME = { id: "8d1b7c2e-0000-4000-8000-000000000001", nome: "Marina Souza", email: "m@cliente.test" };

function personFeed() {
  return [
    { ...FEED_ROW, source: "mensagem", item_id: 10, is_workspace_user: false, client_person_name: "Marina Souza" },
    { ...FEED_ROW, source: "mensagem", item_id: 11, is_workspace_user: false, client_person_name: "Marina Souza" },
    { ...FEED_ROW, source: "post_feedback", item_id: 20, is_workspace_user: false, client_person_name: "Marina Souza" },
    { ...FEED_ROW, source: "post_feedback", item_id: 21, is_workspace_user: false, client_person_name: "Marina Souza" },
    { ...FEED_ROW, source: "mensagem", item_id: 12, is_workspace_user: true, client_person_name: null },
  ];
}

Deno.test("hub-mensagens: GET sets is_mine from the session person and never returns hub_person_id", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("hub_access_context", { data: { require_login: true, person: ME }, error: null });
  setupToken(db);
  db.queueRpc("get_mensagens_feed", { data: personFeed(), error: null });
  db.queueRpc("get_mensagens_unread", { data: [], error: null });
  db.queue("mensagens", "select", { data: [{ id: 10, hub_person_id: ME.id }, { id: 11, hub_person_id: "p-other" }], error: null });
  db.queue("post_approvals", "select", { data: [{ id: 20, hub_person_id: ME.id }, { id: 21, hub_person_id: "p-other" }], error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t"));
  const body = await readJson(res);
  assertEquals(res.status, 200);
  assertEquals(body.items.map((i: { is_mine: boolean }) => i.is_mine), [true, false, true, false, false]);
  assertEquals(JSON.stringify(body).includes("hub_person_id"), false);
});

Deno.test("hub-mensagens: GET without a session person has is_mine false and skips the lookups", async () => {
  const db = createSupabaseQueryMock();
  setupToken(db);
  db.queueRpc("get_mensagens_feed", { data: personFeed(), error: null });
  db.queueRpc("get_mensagens_unread", { data: [], error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t"));
  const body = await readJson(res);
  assertEquals(body.items.every((i: { is_mine: boolean }) => i.is_mine === false), true);
  assertEquals(db.calls.some((c) => c.table === "mensagens" || c.table === "post_approvals"), false);
});

Deno.test("hub-mensagens: a failed is_mine lookup falls back to false without failing the feed", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("hub_access_context", { data: { require_login: true, person: ME }, error: null });
  setupToken(db);
  db.queueRpc("get_mensagens_feed", { data: personFeed(), error: null });
  db.queueRpc("get_mensagens_unread", { data: [], error: null });
  db.queue("mensagens", "select", { data: null, error: { message: "boom" } });
  db.queue("post_approvals", "select", { data: [{ id: 20, hub_person_id: ME.id }], error: null });
  const res = await makeHandler(db)(new Request("https://x.test/hub-mensagens?token=t"));
  const body = await readJson(res);
  assertEquals(res.status, 200);
  assertEquals(body.items.map((i: { is_mine: boolean }) => i.is_mine), [false, false, true, false, false]);
});

Deno.test("hub-mensagens: a staff session POST gets 403 staff_read_only and reaches no write", async () => {
  const db = withHubAccess(createBaseQueryMock(), STAFF_ACCESS);
  setupToken(db);
  let rateLimitCalls = 0;
  const handler = createHubMensagensHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now: () => "2026-07-31T12:00:00.000Z",
    rateLimit: async () => { rateLimitCalls++; return true; },
  });
  const res = await handler(new Request("https://x.test/hub-mensagens", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-hub-session": "staff-sess" },
    body: JSON.stringify({ token: "t", content: "Olá equipe!" }),
  }));
  assertEquals(res.status, 403);
  assertEquals((await readJson(res)).code, "staff_read_only");
  assertEquals(callsBeyondAccess(db.calls), []);
  assertEquals(rateLimitCalls, 0);
});
