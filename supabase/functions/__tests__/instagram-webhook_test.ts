// instagram-webhook (Task 8) — HTTP handler tests: Meta handshake, HMAC signature,
// durable-ack (mirrors tiktok-webhook_test.ts's DI/baseDeps-with-unreachable style against the
// shared supabaseMock). Two invariants get dedicated coverage: (1) the raw event insert is
// AWAITED and durably persisted BEFORE the 200 is returned; (2) processing runs strictly AFTER
// the 200, via the injected waitUntil, never inline.
import { assert, assertEquals } from "./assert.ts";
import { createInstagramWebhookHandler } from "../instagram-webhook/handler.ts";
import type { EventRow, InstagramWebhookDeps } from "../instagram-webhook/handler.ts";
import { createProcessDelivery } from "../instagram-webhook/process.ts";
import { createSupabaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import type { QueryCall } from "../../../test/shared/supabaseMock.ts";

type Db = ReturnType<typeof createSupabaseQueryMock>;

const SECRET = "app-secret";
const VERIFY = "verify-token";

async function sign(body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hex}`;
}

function callsFor(db: Db, table: string, operation: string) {
  return db.calls.filter((c: QueryCall) => c.table === table && c.operation === operation);
}

function unreachable(label: string) {
  return () => {
    throw new Error(`must not be called: ${label}`);
  };
}

// Mirrors tiktok-webhook_test.ts's baseDeps: db-touching/background deps default to
// `unreachable` so a test that doesn't expect them to fire gets a loud failure instead of a
// silently-passing assertion on a call count.
function baseDeps(db: Db, overrides: Partial<InstagramWebhookDeps> = {}): InstagramWebhookDeps {
  return {
    createServiceDb: () => db as never,
    metaAppSecret: SECRET,
    verifyToken: VERIFY,
    waitUntil: (unreachable("waitUntil") as unknown) as InstagramWebhookDeps["waitUntil"],
    processDelivery: (unreachable("processDelivery") as unknown) as InstagramWebhookDeps["processDelivery"],
    randomUUID: () => "fixed-id",
    ...overrides,
  };
}

const BODY = JSON.stringify({
  object: "instagram",
  entry: [{ id: "acc1", time: 1, changes: [{ field: "comments", value: { id: "c1", text: "promo" } }] }],
});

Deno.test("GET handshake: verify_token certo ecoa hub.challenge", async () => {
  const db = createSupabaseQueryMock();
  const handler = createInstagramWebhookHandler(baseDeps(db));

  const res = await handler(
    new Request(`https://x/instagram-webhook?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=42`),
  );

  assertEquals(res.status, 200);
  assertEquals(await res.text(), "42");
  assertEquals(db.calls.length, 0, "the handshake must never touch the database");
});

Deno.test("GET handshake: verify_token errado -> 403 sem corpo", async () => {
  const db = createSupabaseQueryMock();
  const handler = createInstagramWebhookHandler(baseDeps(db));

  const res = await handler(
    new Request("https://x/instagram-webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"),
  );

  assertEquals(res.status, 403);
  assertEquals(await res.text(), "");
  assertEquals(db.calls.length, 0);
});

Deno.test("POST com assinatura válida: insere linhas normalizadas, 200 vazio, processa depois", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "insert", { data: null, error: null });

  let bg: Promise<void> | null = null;
  const processed: EventRow[] = [];
  // A macrotask gap (setTimeout, not just a bare Promise.resolve microtask) so the assertion
  // right after `handler()` returns can prove processing genuinely hasn't run yet — mirrors
  // tiktok-webhook_test.ts's "the insert is awaited before the 200" trick.
  const handler = createInstagramWebhookHandler(baseDeps(db, {
    waitUntil: (p: Promise<void>) => {
      bg = p;
    },
    processDelivery: async (_svc, rows) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      processed.push(...rows);
    },
  }));

  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(BODY) },
      body: BODY,
    }),
  );

  assertEquals(res.status, 200);
  assertEquals(await res.text(), "");

  const inserts = callsFor(db, "instagram_webhook_events", "insert");
  assertEquals(inserts.length, 1);
  const rows = inserts[0].payload as EventRow[];
  assertEquals(rows.length, 1);
  assertEquals(rows[0].ig_user_id, "acc1");
  assertEquals(rows[0].comment_id, "c1");

  assertEquals(processed.length, 0, "processing must not have run yet — it's still awaiting the setTimeout gap");
  if (bg) await bg;
  assertEquals(processed.length, 1);
  assertEquals(processed[0].comment_id, "c1");
});

Deno.test("POST com assinatura inválida: 401, sem insert, sem processamento", async () => {
  const db = createSupabaseQueryMock();
  const handler = createInstagramWebhookHandler(baseDeps(db)); // waitUntil/processDelivery stay unreachable

  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": "sha256=deadbeef" },
      body: BODY,
    }),
  );

  assertEquals(res.status, 401);
  assertEquals(await res.text(), "");
  assertEquals(db.calls.length, 0, "an invalid signature must never touch the database");
});

Deno.test("POST sem eventos de comentário: 200, sem insert", async () => {
  const db = createSupabaseQueryMock();
  const handler = createInstagramWebhookHandler(baseDeps(db)); // waitUntil/processDelivery stay unreachable

  const body = JSON.stringify({ object: "instagram", entry: [] });
  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(body) },
      body,
    }),
  );

  assertEquals(res.status, 200);
  assertEquals(await res.text(), "");
  assertEquals(db.calls.length, 0);
});

Deno.test("falha no insert -> 500 (Meta reentrega), sem processamento", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "insert", { data: null, error: { message: "connection reset" } });
  const handler = createInstagramWebhookHandler(baseDeps(db)); // waitUntil/processDelivery stay unreachable

  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(BODY) },
      body: BODY,
    }),
  );

  assertEquals(res.status, 500);
  assertEquals(await res.text(), "");
  assertEquals(callsFor(db, "instagram_webhook_events", "insert").length, 1, "the insert attempt itself must still run");
});

Deno.test("instagram-webhook: método não suportado (PUT) -> 405 sem tocar o banco", async () => {
  const db = createSupabaseQueryMock();
  const handler = createInstagramWebhookHandler(baseDeps(db));

  const res = await handler(new Request("https://x/instagram-webhook", { method: "PUT" }));

  assertEquals(res.status, 405);
  assertEquals(db.calls.length, 0);
});

Deno.test("instagram-webhook: JSON malformado com assinatura válida -> 200, sem insert", async () => {
  const db = createSupabaseQueryMock();
  const malformed = "{not json";
  const handler = createInstagramWebhookHandler(baseDeps(db));

  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(malformed) },
      body: malformed,
    }),
  );

  assertEquals(res.status, 200);
  assertEquals(db.calls.length, 0);
});

const DM_SECRET_TEXT = "texto privado de DM comum";
const MIXED_BODY = JSON.stringify({
  object: "instagram",
  entry: [{
    id: "acc1",
    time: 1,
    changes: [{ field: "comments", value: { id: "c1", text: "promo" } }],
    messaging: [
      { sender: { id: "u1" }, recipient: { id: "acc1" }, timestamp: 1723640400000, message: { mid: "dm1", text: DM_SECRET_TEXT } },
      {
        sender: { id: "u2" },
        recipient: { id: "acc1" },
        timestamp: 1723640400000,
        message: { mid: "sr1", text: "adorei", reply_to: { story: { id: "st1", url: "https://cdn/x" } } },
      },
    ],
  }],
});

Deno.test("POST misto: comentário + DM comum + resposta a story grava 2 linhas, sem a DM comum", async () => {
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "insert", { data: null, error: null });
  const processed: EventRow[] = [];
  const handler = createInstagramWebhookHandler(baseDeps(db, {
    waitUntil: () => {},
    processDelivery: (_svc, rows) => {
      processed.push(...rows);
      return Promise.resolve();
    },
  }));
  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(MIXED_BODY) },
      body: MIXED_BODY,
    }),
  );
  assertEquals(res.status, 200);
  const inserts = callsFor(db, "instagram_webhook_events", "insert");
  assertEquals(inserts.length, 1);
  const rows = inserts[0].payload as EventRow[];
  assertEquals(rows.length, 2);
  assertEquals(rows.map((r) => r.kind), ["comment", "story_reply"]);
  assertEquals(rows.map((r) => [r.comment_id, r.message_mid]), [["c1", null], [null, "sr1"]]);
  assertEquals(JSON.stringify(rows).includes(DM_SECRET_TEXT), false);
  assertEquals(JSON.stringify(rows).includes("dm1"), false);
  assertEquals(processed.length, 2);
});

Deno.test("POST só com DMs comuns: 200, sem insert nem processamento", async () => {
  const db = createSupabaseQueryMock();
  const body = JSON.stringify({
    object: "instagram",
    entry: [{ id: "acc1", time: 1, messaging: [
      { sender: { id: "u1" }, recipient: { id: "acc1" }, timestamp: 1, message: { mid: "dm1", text: DM_SECRET_TEXT } },
    ] }],
  });
  const handler = createInstagramWebhookHandler(baseDeps(db));
  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(body) },
      body,
    }),
  );
  assertEquals(res.status, 200);
  assertEquals(callsFor(db, "instagram_webhook_events", "insert").length, 0);
});

Deno.test("caixa de DMs da conta: nada que não seja resposta a story é gravado, processado ou logado", async () => {
  const PRIVATE = "conteudo-privado";
  const item = (extra: Record<string, unknown>) => ({
    sender: { id: "igsid-privado" },
    recipient: { id: "acc1" },
    timestamp: 1723640400000,
    ...extra,
  });
  const story = { story: { id: "st1", url: `https://cdn/${PRIVATE}` } };
  const inbox: Record<string, unknown> = {
    "DM comum": item({ message: { mid: "dm1", text: PRIVATE } }),
    "resposta a outra DM": item({ message: { mid: "dm2", text: PRIVATE, reply_to: { mid: "dm1" } } }),
    "eco de resposta a story": item({ message: { mid: "dm3", text: PRIVATE, is_echo: true, reply_to: story } }),
    "reação": item({ reaction: { mid: "dm1", action: "react", reaction: "love", emoji: PRIVATE } }),
    "lida": item({ read: { mid: PRIVATE } }),
    "menção em story": item({
      message: { mid: "dm4", attachments: [{ type: "story_mention", payload: { url: `https://cdn/${PRIVATE}` } }] },
    }),
    "postback": item({ postback: { mid: "dm5", title: PRIVATE, payload: PRIVATE } }),
    "DM apagada": item({ message: { mid: "dm6", is_deleted: true } }),
  };
  const value = item({ message: { mid: "dm7", text: PRIVATE } });
  const entries: Array<[string, Record<string, unknown>]> = [
    ...Object.entries(inbox).map(([label, m]): [string, Record<string, unknown>] => [label, { messaging: [m] }]),
    ["todas juntas", { messaging: Object.values(inbox) }],
    ["DM na forma changes[]", { changes: [{ field: "messages", value }] }],
  ];

  const logs: string[] = [];
  const original = { ...console };
  const capture = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
  Object.assign(console, { log: capture, info: capture, warn: capture, error: capture, debug: capture });
  try {
    for (const [label, entry] of entries) {
      const db = createSupabaseQueryMock();
      const body = JSON.stringify({ object: "instagram", entry: [{ id: "acc1", time: 1, ...entry }] });
      const res = await createInstagramWebhookHandler(baseDeps(db))(
        new Request("https://x/instagram-webhook", {
          method: "POST",
          headers: { "X-Hub-Signature-256": await sign(body) },
          body,
        }),
      );
      assertEquals(res.status, 200, label);
      assertEquals(db.calls.length, 0, label);
    }
  } finally {
    Object.assign(console, original);
  }
  // Só a linha de contagem do diagnóstico, uma por entrega com messaging[] (a forma
  // changes[] não tem messaging e segue sem log), e nada do conteúdo da caixa.
  const withMessaging = entries.filter(([, entry]) => "messaging" in entry).length;
  assertEquals(logs.length, withMessaging);
  for (const line of logs) {
    assert(/^\[instagram-webhook\] messaging: \d+ item\(s\) recebido\(s\), 0 resposta\(s\) a story reconhecida\(s\)$/.test(line), line);
  }
  const output = logs.join("\n");
  for (const secret of [PRIVATE, "igsid-privado", "acc1", "st1", "dm1", "dm2", "dm3", "dm4", "dm5", "dm6", "dm7"]) {
    assertEquals(output.includes(secret), false, secret);
  }
});

Deno.test("resposta a story sem timestamp utilizável grava o instante da ingestão; a com timestamp e o comentário ficam como vieram", async () => {
  const INGESTED_AT = new Date("2026-08-14T12:00:00.000Z");
  const story = (mid: string, timestamp?: unknown) => ({
    sender: { id: "u2" },
    recipient: { id: "acc1" },
    ...(timestamp === undefined ? {} : { timestamp }),
    message: { mid, text: "quero", reply_to: { story: { id: "st1" } } },
  });
  const commentChange = { field: "comments", value: { id: "c1", text: "promo" } };
  const body = JSON.stringify({
    object: "instagram",
    entry: [{
      id: "acc1",
      time: 1,
      changes: [commentChange],
      messaging: [story("sem"), story("ilegivel", "not-a-date"), story("segundos", 1723640400), story("ok", 1723640400000)],
    }],
  });

  const db = createSupabaseQueryMock();
  const processed: EventRow[] = [];
  const handler = createInstagramWebhookHandler(baseDeps(db, {
    now: () => INGESTED_AT,
    waitUntil: () => {},
    processDelivery: (_svc, rows) => {
      processed.push(...rows);
      return Promise.resolve();
    },
  }));
  const res = await handler(
    new Request("https://x/instagram-webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await sign(body) },
      body,
    }),
  );
  assertEquals(res.status, 200);

  const rows = callsFor(db, "instagram_webhook_events", "insert")[0].payload as EventRow[];
  assertEquals(rows[0].raw, commentChange);
  assertEquals(
    rows.slice(1).map((r) => [r.message_mid, (r.raw as Record<string, unknown>).timestamp]),
    [
      ["sem", INGESTED_AT.toISOString()],
      ["ilegivel", INGESTED_AT.toISOString()],
      ["segundos", INGESTED_AT.toISOString()],
      ["ok", "2024-08-14T13:00:00.000Z"],
    ],
  );
  assertEquals(processed, rows);

  // Com a idade gravada, o sweep que só a alcança 24 h depois carimba sem claim.
  for (const [hours, claims] of [[23, 1], [24, 0]]) {
    const later = createSupabaseQueryMock();
    later.queue("instagram_accounts", "select", {
      data: [{ id: "a1", client_id: 1, instagram_user_id: "acc1", encrypted_access_token: "enc" }],
      error: null,
    });
    later.queue("instagram_comment_automations", "select", {
      data: [{
        id: "auto-1",
        conta_id: "conta-1",
        client_id: 1,
        ig_media_id: null,
        workflow_post_id: null,
        story_media_ids: null,
        keywords: [],
        trigger_kind: "story_reply",
        created_at: "2026-08-01T00:00:00.000Z",
      }],
      error: null,
    });
    later.queueRpc("claim_story_automation_send", { data: [{ send_id: null, outcome: "cooldown" }], error: null });
    await createProcessDelivery({
      now: () => new Date(INGESTED_AT.getTime() + hours * 60 * 60 * 1000),
      decryptToken: () => Promise.reject(new Error("sem token no teste")),
    })(later as never, [rows[1]]);
    assertEquals(callsFor(later, "rpc:claim_story_automation_send", "rpc").length, claims, `${hours} h`);
    assertEquals(callsFor(later, "instagram_webhook_events", "update").length, 1, `${hours} h`);
  }
});

// Diagnóstico do piloto: por entrega com `messaging[]`, uma linha só com contagens (o que a
// Meta entregou e quantas viraram resposta a story), para separar "a Meta não entregou" de
// "não reconhecemos". Nenhum id da Meta, texto ou remetente na saída.
async function captureLogs(fn: () => Promise<void>): Promise<string[]> {
  const logs: string[] = [];
  const original = { ...console };
  const capture = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
  Object.assign(console, { log: capture, info: capture, warn: capture, error: capture, debug: capture });
  try {
    await fn();
  } finally {
    Object.assign(console, original);
  }
  return logs;
}

const DIAG_SECRETS = [
  "acc-diag-77",
  "igsid-diag-dm-91",
  "igsid-diag-story-92",
  "mid-diag-dm-93",
  "mid-diag-story-94",
  "story-diag-95",
  "texto-diag-dm-96",
  "texto-diag-story-97",
];

Deno.test("diagnóstico: entrega com messaging loga só as contagens (itens recebidos, respostas a story reconhecidas)", async () => {
  const body = JSON.stringify({
    object: "instagram",
    entry: [{
      id: "acc-diag-77",
      time: 1,
      changes: [{ field: "comments", value: { id: "c-diag-98", text: "promo" } }],
      messaging: [
        {
          sender: { id: "igsid-diag-dm-91" },
          recipient: { id: "acc-diag-77" },
          timestamp: 1723640400000,
          message: { mid: "mid-diag-dm-93", text: "texto-diag-dm-96" },
        },
        {
          sender: { id: "igsid-diag-story-92" },
          recipient: { id: "acc-diag-77" },
          timestamp: 1723640400000,
          message: {
            mid: "mid-diag-story-94",
            text: "texto-diag-story-97",
            reply_to: { story: { id: "story-diag-95", url: "https://cdn/story-diag-95" } },
          },
        },
      ],
    }],
  });
  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "insert", { data: null, error: null });
  const handler = createInstagramWebhookHandler(baseDeps(db, {
    waitUntil: () => {},
    processDelivery: () => Promise.resolve(),
  }));
  const logs = await captureLogs(async () => {
    const res = await handler(
      new Request("https://x/instagram-webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": await sign(body) },
        body,
      }),
    );
    assertEquals(res.status, 200);
  });
  assertEquals(logs, ["[instagram-webhook] messaging: 2 item(s) recebido(s), 1 resposta(s) a story reconhecida(s)"]);
  const output = logs.join("\n");
  for (const secret of [...DIAG_SECRETS, "c-diag-98"]) assertEquals(output.includes(secret), false, secret);
});

Deno.test("diagnóstico: messaging sem resposta a story loga 0 reconhecidas; entrega só de comentário não loga nada", async () => {
  const onlyDm = JSON.stringify({
    object: "instagram",
    entry: [
      {
        id: "acc-diag-77",
        time: 1,
        messaging: [{
          sender: { id: "igsid-diag-dm-91" },
          recipient: { id: "acc-diag-77" },
          timestamp: 1723640400000,
          message: { mid: "mid-diag-dm-93", text: "texto-diag-dm-96" },
        }],
      },
      { id: "acc-diag-77", time: 2, messaging: [{ sender: { id: "igsid-diag-dm-91" }, read: { mid: "mid-diag-dm-93" } }] },
    ],
  });
  const dmLogs = await captureLogs(async () => {
    const res = await createInstagramWebhookHandler(baseDeps(createSupabaseQueryMock()))(
      new Request("https://x/instagram-webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": await sign(onlyDm) },
        body: onlyDm,
      }),
    );
    assertEquals(res.status, 200);
  });
  assertEquals(dmLogs, ["[instagram-webhook] messaging: 2 item(s) recebido(s), 0 resposta(s) a story reconhecida(s)"]);
  for (const secret of DIAG_SECRETS) assertEquals(dmLogs.join("\n").includes(secret), false, secret);

  const db = createSupabaseQueryMock();
  db.queue("instagram_webhook_events", "insert", { data: null, error: null });
  const commentLogs = await captureLogs(async () => {
    const res = await createInstagramWebhookHandler(baseDeps(db, {
      waitUntil: () => {},
      processDelivery: () => Promise.resolve(),
    }))(
      new Request("https://x/instagram-webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": await sign(BODY) },
        body: BODY,
      }),
    );
    assertEquals(res.status, 200);
  });
  assertEquals(commentLogs, []);
});
