import { assert, assertEquals } from "./assert.ts";
import {
  buildHubPushes,
  type ClaimedRow,
  createHubPushCronHandler,
  type HubPushCronDeps,
  type HubPushDb,
  runHubPushCron,
} from "../hub-push-cron/handler.ts";
import { type ApnsResult, buildApnsPayload } from "../_shared/apns.ts";
import type { ApnsEnvironment, ApnsMessage } from "../_shared/apns.ts";

const NOW = new Date("2026-11-28T12:00:00.000Z");
const HUB_TOKEN = "hubtok_9f8e7d6c5b4a";
const SLUG = "agencia-sol";
const SESSION = "sess_abcdef123456";
const EMAIL = "cliente@exemplo.com";
const PATH_RE = /^[a-z]+(\/[A-Za-z0-9_-]+)?(\?[a-z]+=[A-Za-z0-9_-]+(&[a-z]+=[A-Za-z0-9_-]+)*)?$/;

let seq = 0;
/** One claimed event (one row per event). `device_token`/`environment` build a one-device list. */
type RowOver = Partial<ClaimedRow> & { device_token?: string; environment?: ApnsEnvironment };
function row(over: RowOver = {}): ClaimedRow {
  seq++;
  const { device_token, environment, ...rest } = over;
  return {
    event_id: seq,
    conta_id: "w1",
    cliente_id: 7,
    client_name: "Clínica Sol",
    type: "post_approval",
    ref_id: String(40 + seq),
    payload: { post_id: 40 + seq, title: "Post" },
    created_at: new Date(Date.UTC(2026, 10, 28, 11, 50, seq)).toISOString(),
    devices: [{ token: device_token ?? "devtokA", environment: environment ?? "production" }],
    ...rest,
  };
}

interface FakeDbOpts {
  claim: ClaimedRow[];
  claimError?: string;
  remindersError?: string;
  remindersThrow?: boolean;
  reminders?: number;
  disableError?: string;
  releaseError?: string;
}

function makeFakeDb(o: FakeDbOpts) {
  const calls = {
    order: [] as string[],
    claimArgs: [] as unknown[],
    remindersArgs: [] as unknown[],
    released: [] as number[][],
    disabled: [] as string[][],
  };
  const db = {
    calls,
    rpc(fn: string, args: unknown) {
      calls.order.push(fn);
      if (fn === "hub_push_enqueue_agenda_reminders") {
        calls.remindersArgs.push(args);
        if (o.remindersThrow) return Promise.reject(new Error("network down"));
        return Promise.resolve(
          o.remindersError ? { data: null, error: { message: o.remindersError, code: "57014" } } : { data: o.reminders ?? 0, error: null },
        );
      }
      calls.claimArgs.push(args);
      return Promise.resolve(
        o.claimError ? { data: null, error: { message: o.claimError, code: "57014" } } : { data: o.claim, error: null },
      );
    },
    from(table: string) {
      if (table === "hub_push_devices") {
        return {
          update(_p: { disabled_at: string }) {
            return {
              in(_c: string, tokens: string[]) {
                calls.disabled.push(tokens);
                return Promise.resolve({ error: o.disableError ? { message: o.disableError } : null });
              },
            };
          },
        };
      }
      return {
        update(_p: { pushed_at: null }) {
          return {
            in(_c: string, ids: number[]) {
              calls.released.push(ids);
              return Promise.resolve({ error: o.releaseError ? { message: o.releaseError, code: "PGRST000" } : null });
            },
          };
        },
      };
    },
  };
  return db;
}

function makeDeps(
  db: ReturnType<typeof makeFakeDb>,
  sendImpl: (token: string) => ApnsResult | Promise<ApnsResult> = () => ({ ok: true }),
  over?: Partial<HubPushCronDeps>,
) {
  const sent: Array<{ token: string; environment: string; message: ApnsMessage }> = [];
  const reports: unknown[] = [];
  const deps: HubPushCronDeps = {
    db: db as unknown as HubPushDb,
    send: async (token, environment, message) => {
      sent.push({ token, environment, message });
      return await sendImpl(token);
    },
    now: () => NOW,
    report: (d) => { reports.push(d); return Promise.resolve(); },
    ...over,
  };
  return { deps, sent, reports };
}

const pt = () => "pt" as const;

Deno.test("without APNs configured the run is skipped and calls nothing", async () => {
  const db = makeFakeDb({ claim: [row()] });
  const { deps } = makeDeps(db, undefined, { send: null });
  const res = await runHubPushCron(deps);
  assertEquals(res.skipped, true);
  assertEquals(db.calls.order, []);
});

Deno.test("reminders run first, then the claim with a 15-minute window and a bounded batch", async () => {
  const db = makeFakeDb({ claim: [], reminders: 3 });
  const { deps } = makeDeps(db);
  const res = await runHubPushCron(deps);
  assertEquals(db.calls.order, ["hub_push_enqueue_agenda_reminders", "claim_hub_client_pushes"]);
  assertEquals(db.calls.remindersArgs[0], {});
  assertEquals(db.calls.claimArgs[0], { p_after: "2026-11-28T11:45:00.000Z", p_limit: 200 });
  assertEquals(res, { reminders: 3, claimed: 0, devices: 0, sent: 0, failed: 0, disabled: 0, released: 0, skipped: false });
});

Deno.test("a reminders error (returned or thrown) is reported and does not stop the claim", async () => {
  for (const o of [{ remindersError: "boom" }, { remindersThrow: true }]) {
    const db = makeFakeDb({ claim: [row()], ...o });
    const { deps, sent, reports } = makeDeps(db);
    const res = await runHubPushCron(deps);
    assertEquals(db.calls.claimArgs.length, 1);
    assertEquals(sent.length, 1);
    assertEquals(res.reminders, 0);
    assertEquals(reports.length, 1);
  }
});

Deno.test("a claim error throws", async () => {
  const db = makeFakeDb({ claim: [], claimError: "timeout" });
  const { deps } = makeDeps(db);
  let threw = false;
  try { await runHubPushCron(deps); } catch { threw = true; }
  assert(threw);
});

Deno.test("one post_approval: specific body, post path, client name as title", async () => {
  const db = makeFakeDb({
    claim: [row({ event_id: 501, ref_id: "42", payload: { post_id: 42, title: "Reels de terça" } })],
  });
  const { deps, sent } = makeDeps(db);
  const res = await runHubPushCron(deps);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].token, "devtokA");
  assertEquals(sent[0].environment, "production");
  assertEquals(sent[0].message, {
    alert: { title: "Clínica Sol", body: "Novo post para aprovar: Reels de terça" },
    threadId: "cliente-7",
    data: { cliente_id: 7, path: "aprovacoes/42", event_id: 501 },
  });
  assertEquals(sent[0].message.badge, undefined);
  assertEquals([res.claimed, res.devices, res.sent], [1, 1, 1]);
});

Deno.test("twelve post_approval rows for one device and client: one push with the count", async () => {
  const rows = Array.from({ length: 12 }, () => row());
  const db = makeFakeDb({ claim: rows });
  const { deps, sent } = makeDeps(db);
  await runHubPushCron(deps);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].message.alert.body, "12 posts aguardando sua aprovação");
  assertEquals(sent[0].message.data!.path, "aprovacoes");
  assertEquals(sent[0].message.data!.event_id, rows[11].event_id);
});

Deno.test("two events with the same ref_id count once (Review Focus 1)", () => {
  const a = row({ ref_id: "42", payload: { post_id: 42, title: "Antigo" } });
  const b = row({ ref_id: "42", payload: { post_id: 42, title: "Carrossel" } });
  const pushes = buildHubPushes([a, b], pt);
  assertEquals(pushes.length, 1);
  assertEquals(pushes[0].message.alert.body, "Novo post para aprovar: Carrossel");
  assertEquals(pushes[0].message.data!.path, "aprovacoes/42");
  assertEquals(pushes[0].eventIds.sort(), [a.event_id, b.event_id].sort());
});

Deno.test("one device, two clients: two pushes with their own titles (Review Focus 2)", () => {
  const pushes = buildHubPushes([
    row({ cliente_id: 7, client_name: "Clínica Sol" }),
    row({ cliente_id: 8, client_name: "Padaria Lua" }),
  ], pt);
  assertEquals(pushes.length, 2);
  assertEquals(pushes.map((p) => p.message.alert.title).sort(), ["Clínica Sol", "Padaria Lua"]);
  assertEquals(pushes.map((p) => p.message.threadId).sort(), ["cliente-7", "cliente-8"]);
});

Deno.test("two devices of one person each get the push", async () => {
  const db = makeFakeDb({
    claim: [
      row({
        event_id: 900,
        devices: [{ token: "phone", environment: "production" }, { token: "ipad", environment: "sandbox" }],
      }),
    ],
  });
  const { deps, sent } = makeDeps(db);
  const res = await runHubPushCron(deps);
  assertEquals(sent.map((s) => [s.token, s.environment]).sort(), [["ipad", "sandbox"], ["phone", "production"]]);
  assertEquals([res.claimed, res.devices, res.sent], [1, 2, 2]);
});

function agenda(tipo: string, ref = "evt9", titulo = "Reunião de pauta") {
  return row({
    type: "agenda_event",
    ref_id: ref,
    payload: { tipo, ocorrencia_id: 555, titulo, inicio: "2026-11-30T13:00:00Z" },
  });
}

Deno.test("agenda_event: three alteracao of one event become one 'Compromisso alterado'", () => {
  const pushes = buildHubPushes([agenda("alteracao"), agenda("alteracao"), agenda("alteracao")], pt);
  assertEquals(pushes.length, 1);
  assertEquals(pushes[0].message.alert.body, "Compromisso alterado: Reunião de pauta");
  assertEquals(pushes[0].message.data!.path, "agenda?ocorrencia=555");
});

Deno.test("agenda_event: convite then cancelamento of one event sends nothing", () => {
  assertEquals(buildHubPushes([agenda("convite"), agenda("cancelamento")], pt), []);
});

Deno.test("agenda_event: alteracao then cancelamento (no convite) sends the cancellation", () => {
  const pushes = buildHubPushes([agenda("alteracao"), agenda("cancelamento")], pt);
  assertEquals(pushes.length, 1);
  assertEquals(pushes[0].message.alert.body, "Compromisso cancelado: Reunião de pauta");
});

Deno.test("agenda_event: two events collapse to the agenda count; unknown tipo is skipped", () => {
  const many = buildHubPushes([agenda("convite", "e1"), agenda("alteracao", "e2")], pt);
  assertEquals(many[0].message.alert.body, "2 atualizações na sua agenda");
  assertEquals(many[0].message.data!.path, "agenda");
  assertEquals(buildHubPushes([agenda("bogus")], pt), []);
});

Deno.test("message: ids from different sources never collapse, the same source and id does", () => {
  const two = buildHubPushes([
    row({ type: "message", ref_id: "15", payload: { source: "mensagens" } }),
    row({ type: "message", ref_id: "15", payload: { source: "post_approvals", post_id: 3 } }),
  ], pt);
  assertEquals(two.length, 1);
  assertEquals(two[0].message.alert.body, "2 novas mensagens da sua agência");
  const one = buildHubPushes([
    row({ type: "message", ref_id: "15", payload: { source: "mensagens" } }),
    row({ type: "message", ref_id: "15", payload: { source: "mensagens" } }),
  ], pt);
  assertEquals(one[0].message.alert.body, "Nova mensagem da sua agência");
});

Deno.test("malformed devices are skipped, never a throw", () => {
  const bad = [null, "x", 5, {}, [{ token: 5, environment: "production" }], [{ environment: "production" }]];
  for (const devices of bad) {
    assertEquals(buildHubPushes([row({ devices: devices as unknown as ClaimedRow["devices"] })], pt), [], JSON.stringify(devices));
  }
  const mixed = buildHubPushes([
    row({
      devices: [
        null,
        { token: "", environment: "production" },
        { token: 7, environment: "production" },
        { token: "odd", environment: "staging" },
        { token: "ok", environment: "sandbox" },
      ] as unknown as ClaimedRow["devices"],
    }),
  ], pt);
  assertEquals(mixed.map((p) => [p.token, p.environment]), [["ok", "sandbox"]]);
});

Deno.test("message with and without post_id: post path or mensagens", () => {
  const withPost = buildHubPushes([row({ type: "message", payload: { source: "post_approvals", post_id: 42 } })], pt);
  assertEquals(withPost[0].message.alert.body, "Nova mensagem da sua agência");
  assertEquals(withPost[0].message.data!.path, "postagens/42");
  const plain = buildHubPushes([row({ type: "message", payload: { source: "mensagens" } })], pt);
  assertEquals(plain[0].message.data!.path, "mensagens");
  const many = buildHubPushes([
    row({ type: "message", payload: { source: "mensagens" } }),
    row({ type: "message", payload: { source: "mensagens" } }),
  ], pt);
  assertEquals(many[0].message.alert.body, "2 novas mensagens da sua agência");
  assertEquals(many[0].message.data!.path, "mensagens");
});

Deno.test("every type: one and many bodies and paths", () => {
  const cases: Array<[Partial<ClaimedRow>, string, string, string, string]> = [
    [{ type: "post_published", payload: { post_id: 3, title: "Feed" } }, "Post publicado: Feed", "postagens/3", "2 posts publicados", "postagens"],
    [{ type: "linha_sent", payload: { periodo: "2026-12", titulo: "Dezembro" } }, "Sua linha editorial está pronta para revisão", "aprovacoes?aba=linha", "Sua linha editorial está pronta para revisão", "aprovacoes?aba=linha"],
    [{ type: "material_request", payload: { post_id: 9, title: "Vídeo" } }, "Precisamos de material para o post: Vídeo", "aprovacoes?aba=material&pedido=9", "2 posts aguardando material", "aprovacoes?aba=material"],
    [{ type: "briefing_question", payload: {} }, "Novas perguntas no seu briefing", "briefing", "Novas perguntas no seu briefing", "briefing"],
    [{ type: "agenda_reminder", payload: { ocorrencia_id: 77, titulo: "Gravação", inicio: "2026-11-29T13:00:00Z", tz: "America/Sao_Paulo", dia_inteiro: false } }, "Amanhã: Gravação", "agenda?ocorrencia=77", "2 compromissos amanhã", "agenda"],
    [{ type: "report_ready", payload: { month: "2026-10" } }, "Seu relatório está disponível", "relatorios/2026-10", "2 relatórios disponíveis", "relatorios"],
  ];
  for (const [over, one, pathOne, many, pathMany] of cases) {
    const single = buildHubPushes([row(over)], pt);
    assertEquals(single[0].message.alert.body, one, over.type);
    assertEquals(single[0].message.data!.path, pathOne, over.type);
    const multi = buildHubPushes([row(over), row(over)], pt);
    assertEquals(multi[0].message.alert.body, many, over.type);
    assertEquals(multi[0].message.data!.path, pathMany, over.type);
  }
});

Deno.test("missing or blank titles use the generic body; bad ids fall back to the list path", () => {
  const blank = buildHubPushes([row({ ref_id: "1", payload: { post_id: 1, title: "   " } })], pt);
  assertEquals(blank[0].message.alert.body, "Novo post para aprovar");
  const missing = buildHubPushes([row({ type: "material_request", payload: {} })], pt);
  assertEquals(missing[0].message.alert.body, "Precisamos de material para um post");
  assertEquals(missing[0].message.data!.path, "aprovacoes?aba=material");
  const evil = buildHubPushes([row({ payload: { post_id: "../x?y=1", title: "T" } })], pt);
  assertEquals(evil[0].message.data!.path, "aprovacoes");
  const evilMonth = buildHubPushes([row({ type: "report_ready", payload: { month: "https://evil" } })], pt);
  assertEquals(evilMonth[0].message.data!.path, "relatorios");
  const reminder = buildHubPushes([row({ type: "agenda_reminder", payload: null as unknown as Record<string, unknown> })], pt);
  assertEquals(reminder[0].message.alert.body, "Você tem um compromisso amanhã");
  assertEquals(reminder[0].message.data!.path, "agenda");
  assertEquals(buildHubPushes([row({ type: "unknown_type" })], pt), []);
});

Deno.test("a workspace resolving en gets the en body", async () => {
  const db = makeFakeDb({ claim: [row({ conta_id: "wen", payload: { post_id: 1, title: "Reel" } })] });
  const { deps, sent } = makeDeps(db, undefined, {
    workspaceLang: (id) => Promise.resolve(id === "wen" ? "en" : "pt"),
  });
  await runHubPushCron(deps);
  assertEquals(sent[0].message.alert.body, "New post to approve: Reel");
});

Deno.test("a failing language lookup falls back to pt", async () => {
  const db = makeFakeDb({ claim: [row({ payload: { post_id: 1, title: "Reel" } })] });
  const { deps, sent } = makeDeps(db, undefined, { workspaceLang: () => Promise.reject(new Error("x")) });
  await runHubPushCron(deps);
  assertEquals(sent[0].message.alert.body, "Novo post para aprovar: Reel");
});

const ALL_TYPES: Array<Partial<ClaimedRow>> = [
  { type: "post_approval", payload: { post_id: 1, title: "T" } },
  { type: "post_published", payload: { post_id: 1, title: "T" } },
  { type: "linha_sent", payload: { periodo: "2026-12", titulo: "T" } },
  { type: "message", payload: { source: "post_approvals", post_id: 1 } },
  { type: "message", payload: { source: "mensagens" } },
  { type: "material_request", payload: { post_id: 1, title: "T" } },
  { type: "briefing_question", payload: {} },
  ...["convite", "alteracao", "cancelamento", "remarcacao_aceita", "remarcacao_recusada"].map((tipo) => ({
    type: "agenda_event",
    payload: { tipo, ocorrencia_id: 5, titulo: "T", inicio: "2026-11-30T13:00:00Z" },
  })),
  { type: "agenda_reminder", payload: { ocorrencia_id: 5, titulo: "T", inicio: "2026-11-30T13:00:00Z", tz: "UTC", dia_inteiro: true } },
  { type: "report_ready", payload: { month: "2026-10" } },
];

Deno.test("payload: no Hub token, slug, session, device token or e-mail; data has exactly three keys; paths are relative", () => {
  for (const over of ALL_TYPES) {
    for (const n of [1, 2]) {
      // Every secret kind is fed in (extra payload keys, conta_id, device token), so a handler that
      // copied the payload or the row into the push would fail here.
      const rows = Array.from({ length: n }, () =>
        row({
          ...over,
          conta_id: SLUG,
          payload: { ...over.payload, hub_token: HUB_TOKEN, slug: SLUG, session: SESSION, email: EMAIL },
          device_token: "devtok_secret_ABC",
        })
      );
      const pushes = buildHubPushes(rows, pt);
      assertEquals(pushes.length, 1, `${over.type} x${n}`);
      const json = JSON.stringify(buildApnsPayload(pushes[0].message));
      for (const secret of [HUB_TOKEN, SLUG, SESSION, "devtok_secret_ABC", EMAIL]) {
        assert(!json.includes(secret), `${over.type}: payload contains ${secret}`);
      }
      assertEquals(Object.keys(pushes[0].message.data!).sort(), ["cliente_id", "event_id", "path"]);
      const path = String(pushes[0].message.data!.path);
      assert(PATH_RE.test(path), `${over.type} x${n}: bad path ${path}`);
    }
  }
});

Deno.test("bodies longer than 180 characters are clamped", () => {
  const pushes = buildHubPushes([row({ payload: { post_id: 1, title: "x".repeat(400) } })], pt);
  assert(pushes[0].message.alert.body!.length <= 181, "clamped to 180 + ellipsis");
  assert(pushes[0].message.alert.body!.endsWith("…"));
});

Deno.test("bodies are clamped by code points: an emoji at the cut is never split", () => {
  // "Novo post para aprovar: " is 24 code points; the emoji is the 180th.
  const title = "x".repeat(155) + "😀" + "y".repeat(50);
  const body = buildHubPushes([row({ payload: { post_id: 1, title } })], pt)[0].message.alert.body!;
  assert(body.endsWith("😀…"), `cut keeps the whole emoji: ${body.slice(-4)}`);
  assertEquals(Array.from(body).length, 181);
  assert(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(body), "no lone surrogate");
});

Deno.test("unregistered tokens are disabled and not failures; other failures are reported, not retried", async () => {
  const db = makeFakeDb({
    claim: [
      row({
        event_id: 1,
        devices: ["dead", "busy", "boom", "live"].map((token) => ({ token, environment: "production" as const })),
      }),
    ],
  });
  const { deps, reports } = makeDeps(db, (t) => {
    if (t === "dead") return { ok: false, status: 410, reason: "Unregistered", unregistered: true };
    if (t === "busy") return { ok: false, status: 429, reason: "TooManyRequests", unregistered: false };
    if (t === "boom") throw new Error("request to https://api.push.apple.com/3/device/boom failed");
    return { ok: true };
  });
  const res = await runHubPushCron(deps);
  assertEquals(db.calls.disabled, [["dead"]]);
  assertEquals([res.sent, res.failed, res.disabled], [1, 2, 1]);
  assertEquals(db.calls.released.length, 0, "failed sends are not released for retry");
  assertEquals(reports.length, 1);
  const json = JSON.stringify(reports);
  assert(json.includes("429 TooManyRequests"));
  assert(!json.includes("boom") && !json.includes("dead") && !json.includes("busy"), "no device token in the report");
});

Deno.test("past the soft deadline, events no device was reached for are released", async () => {
  const db = makeFakeDb({
    claim: [
      // Event 10 reaches phone before the deadline; tablet is never reached: not released.
      row({
        event_id: 10,
        cliente_id: 1,
        devices: [{ token: "phone", environment: "production" }, { token: "tablet", environment: "production" }],
      }),
      // Event 20 only on tablet: released.
      row({ event_id: 20, cliente_id: 2, device_token: "tablet" }),
    ],
  });
  let clock = 0;
  const { deps, sent } = makeDeps(db, () => { clock += 41_000; return { ok: true }; }, { nowMs: () => clock });
  const res = await runHubPushCron(deps);
  assertEquals(sent.map((s) => s.token), ["phone"]);
  assertEquals(db.calls.released, [[20]]);
  assertEquals(res.released, 1);
});

const LEAKY = "devtok_LEAK_0123456789abcdef";

/** Runs fn with console.error captured; returns everything it printed. */
async function captureErrors(fn: () => Promise<unknown>): Promise<string> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => { lines.push(args.map((a) => String(a)).join(" ")); };
  try { await fn().catch(() => {}); } finally { console.error = original; }
  return lines.join("\n");
}

Deno.test("claim, reminders, disable and release errors log a code, never the error message", async () => {
  const msg = `request to https://x.supabase.co/rest/v1/hub_push_devices?token=in.(${LEAKY}) failed`;

  // reminders + claim: the thrown error carries a code too
  {
    const db = makeFakeDb({ claim: [], claimError: msg, remindersError: msg });
    const { deps, reports } = makeDeps(db);
    let thrown = "";
    const logged = await captureErrors(async () => {
      try { await runHubPushCron(deps); } catch (e) { thrown = e instanceof Error ? e.message : String(e); throw e; }
    });
    assert(thrown.length > 0, "claim error throws");
    assert(!thrown.includes(LEAKY) && !thrown.includes("supabase.co"), `thrown message: ${thrown}`);
    assert(thrown.includes("57014"), `thrown message carries the code: ${thrown}`);
    assert(!logged.includes(LEAKY) && !logged.includes("supabase.co"), `logged: ${logged}`);
    assert(logged.includes("57014"), `logged the code: ${logged}`);
    assert(!JSON.stringify(reports).includes(LEAKY));
  }

  // disable of dead tokens
  {
    const db = makeFakeDb({ claim: [row({ device_token: "dead" })], disableError: msg });
    const { deps, reports } = makeDeps(db, () => ({ ok: false, status: 410, reason: "Unregistered", unregistered: true }));
    const logged = await captureErrors(() => runHubPushCron(deps));
    assertEquals(db.calls.disabled, [["dead"]]);
    assert(logged.includes("disabling dead tokens failed"), `logged: ${logged}`);
    assert(!logged.includes(LEAKY) && !logged.includes("supabase.co"), `logged: ${logged}`);
    assert(!JSON.stringify(reports).includes(LEAKY));
  }

  // release at the soft deadline
  {
    const db = makeFakeDb({
      claim: [row({ event_id: 1, cliente_id: 1, device_token: "a" }), row({ event_id: 2, cliente_id: 2, device_token: "b" })],
      releaseError: msg,
    });
    let clock = 0;
    const { deps } = makeDeps(db, () => { clock += 41_000; return { ok: true }; }, { nowMs: () => clock });
    const logged = await captureErrors(() => runHubPushCron(deps));
    assertEquals(db.calls.released, [[2]]);
    assert(logged.includes("release failed") && logged.includes("PGRST000"), `logged: ${logged}`);
    assert(!logged.includes(LEAKY) && !logged.includes("supabase.co"), `logged: ${logged}`);
  }
});

Deno.test("the auth wrapper rejects a missing or wrong cron secret before running", async () => {
  let ran = false;
  const handler = createHubPushCronHandler({
    cronSecret: "s3cret",
    timingSafeEqual: (a, b) => a === b,
    run: () => { ran = true; return Promise.resolve(new Response("ok")); },
  });
  const bad = await handler(new Request("http://x", { method: "POST", headers: { "x-cron-secret": "nope" } }));
  assertEquals(bad.status, 401);
  const missing = await handler(new Request("http://x", { method: "POST" }));
  assertEquals(missing.status, 401);
  assertEquals(ran, false);
  const good = await handler(new Request("http://x", { method: "POST", headers: { "x-cron-secret": "s3cret" } }));
  assertEquals(good.status, 200);
});
