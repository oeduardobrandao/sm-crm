import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createHubAuthHandler } from "../hub-auth/handler.ts";
import { isAppLoginOn } from "../hub-auth/app-actions.ts";
import { CODE_RE, generateLoginCode, normalizeEmail, parseAppReviewLogin } from "../hub-auth/logic.ts";
import { buildAppLoginCodeEmail, buildLoginCodeEmail } from "../hub-auth/email.ts";
import { sha256Hex } from "../_shared/hub-token.ts";

const NOW = "2026-11-23T12:00:00.000Z";
const TOKEN = "49ded0d7-0c34-4b88-8a60-f9d459113f3c";
const CODE = "482913";
const SESSION = "sess_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
const IP = "203.0.113.7";

const WORKSPACE_ROW = {
  id: "ws-1",
  name: "Agência Sol",
  logo_url: "https://cdn.example.com/logo.png",
  brand_color: "#ff6600",
  hub_enabled: true,
};
const TOKEN_ROW = { cliente_id: 15, conta_id: "ws-1", is_active: true };

type RpcCall = { fn: string; params: Record<string, unknown> };

interface DbOpts {
  workspace?: unknown;
  tokenRow?: unknown;
  issue?: { data: unknown; error: unknown };
  verify?: { data: unknown; error: unknown };
  sessionDelete?: { data: unknown; error: unknown };
  paused?: boolean;
  appIssue?: { data: unknown; error: unknown };
  appVerify?: { data: unknown; error: unknown };
  appHubs?: { data: unknown; error: unknown };
  appLang?: { data: unknown; error: unknown };
  pushRegister?: { data: unknown; error: unknown };
  pushUnregister?: { data: unknown; error: unknown };
  prefsGet?: { data: unknown; error: unknown };
  prefSet?: { data: unknown; error: unknown };
  /** hub_app_login_issue waits for this before answering. */
  appIssueGate?: Promise<void>;
}

function makeDb(opts: DbOpts = {}) {
  const rpcCalls: RpcCall[] = [];
  const fromCalls: string[] = [];
  const workspace = "workspace" in opts ? opts.workspace : WORKSPACE_ROW;
  const tokenRow = "tokenRow" in opts ? opts.tokenRow : TOKEN_ROW;
  const tokenQuery = {
    eq: () => tokenQuery,
    gt: () => tokenQuery,
    maybeSingle: async () => ({ data: tokenRow }),
  };
  return {
    rpcCalls,
    fromCalls,
    from: (table: string) => (fromCalls.push(table), {
      select: () =>
        table === "workspaces"
          ? {
            eq: () => ({
              maybeSingle: async () => ({ data: workspace }),
            }),
          }
          : tokenQuery,
    }),
    rpc: async (fn: string, params: Record<string, unknown>) => {
      if (fn === "effective_plan_feature") return { data: true, error: null };
      if (fn === "hub_workspace_paused") return { data: opts.paused === true, error: null };
      rpcCalls.push({ fn, params });
      if (fn === "hub_login_issue") return opts.issue ?? { data: true, error: null };
      if (fn === "hub_login_verify") return opts.verify ?? { data: { ok: true }, error: null };
      if (fn === "hub_session_delete") return opts.sessionDelete ?? { data: null, error: null };
      if (fn === "hub_app_login_issue") {
        if (opts.appIssueGate) await opts.appIssueGate;
        return opts.appIssue ?? { data: true, error: null };
      }
      if (fn === "hub_app_login_verify") return opts.appVerify ?? { data: { ok: true }, error: null };
      if (fn === "hub_app_hubs") {
        return opts.appHubs ?? { data: { person_email: "ana@h.com", hubs: [] }, error: null };
      }
      if (fn === "hub_app_email_lang") return opts.appLang ?? { data: "pt", error: null };
      if (fn === "hub_push_register_device") return opts.pushRegister ?? { data: "ok", error: null };
      if (fn === "hub_push_unregister_device") return opts.pushUnregister ?? { data: null, error: null };
      if (fn === "hub_push_prefs_get") return opts.prefsGet ?? { data: { prefs: { message: false } }, error: null };
      if (fn === "hub_push_pref_set") return opts.prefSet ?? { data: "ok", error: null };
      return { data: null, error: { message: `unexpected rpc ${fn}` } };
    },
  };
}

type Db = ReturnType<typeof makeDb>;
type AppSendInput = { to: string; code: string; lang: string };
type SendInput = {
  to: string;
  code: string;
  workspaceName: string;
  brandColor: string | null;
  logoUrl: string | null;
  lang?: string;
};

function setup(
  opts: DbOpts & {
    rateLimit?: (key: string) => boolean;
    sendCodeEmail?: (input: SendInput) => Promise<void>;
    sendAppCodeEmail?: (input: AppSendInput) => Promise<void>;
    /** Value of the HUB_APP_LOGIN secret; defaults to "on" so the app tests run with the switch on. */
    appLogin?: string | undefined;
    /** HUB_APP_REVIEW_EMAIL / HUB_APP_REVIEW_CODE secrets; both unset by default (review path off). */
    review?: { email?: string; code?: string };
  } = {},
) {
  const db = makeDb(opts);
  const limits: Array<{ key: string; max: number; win: number }> = [];
  const sent: SendInput[] = [];
  const appSent: AppSendInput[] = [];
  const deferred: Promise<unknown>[] = [];
  const generated = { count: 0 };
  const handler = createHubAuthHandler({
    buildCorsHeaders: () => ({}),
    createDb: () => db as any,
    now: () => NOW,
    rateLimit: async (_db, key, max, win) => {
      limits.push({ key, max, win });
      return opts.rateLimit ? opts.rateLimit(key) : true;
    },
    generateCode: () => (generated.count++, CODE),
    generateSessionToken: () => SESSION,
    sendCodeEmail: opts.sendCodeEmail ?? (async (input) => {
      sent.push(input);
    }),
    sendAppCodeEmail: opts.sendAppCodeEmail ?? (async (input) => {
      appSent.push(input);
    }),
    defer: (work) => {
      deferred.push(work);
    },
    appLoginSwitch: () => ("appLogin" in opts ? opts.appLogin : "on"),
    appReviewSecrets: () => ({ email: opts.review?.email, code: opts.review?.code }),
  });
  const flush = () => Promise.all(deferred);
  return { db, limits, sent, appSent, deferred, flush, handler, generated };
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://x/hub-auth", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": IP, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const reqCode = (email: unknown, extra: Record<string, unknown> = {}) =>
  post({ action: "request_code", workspace: "agencia-sol", token: TOKEN, email, ...extra });
const verify = (code: unknown, email: unknown = "marina@clinica.com") =>
  post({ action: "verify_code", workspace: "agencia-sol", token: TOKEN, email, code });

const issueCalls = (db: Db) => db.rpcCalls.filter((c) => c.fn === "hub_login_issue");

// ---------------------------------------------------------------- logic

Deno.test("generateLoginCode: rejects draws above the unbiased limit, then uses the next", () => {
  const draws = [
    new Uint8Array([0xff, 0xff, 0xff, 0xff]), // 4294967295 >= 4294000000: rejected
    new Uint8Array([0x00, 0x01, 0xe2, 0x40]), // 123456
  ];
  const sizes: number[] = [];
  const code = generateLoginCode((n) => {
    sizes.push(n);
    return draws.shift()!;
  });
  assertEquals(code, "123456");
  assertEquals(sizes, [4, 4]);
});

Deno.test("generateLoginCode: boundary of the unbiased range, zero-padded output", () => {
  // 4293999999 is the last accepted value: 4293999999 % 1e6 = 999999.
  const big = new Uint8Array(4);
  new DataView(big.buffer).setUint32(0, 4293999999);
  assertEquals(generateLoginCode(() => big), "999999");
  // 4294000000 is the first rejected value.
  const rejected = new Uint8Array(4);
  new DataView(rejected.buffer).setUint32(0, 4294000000);
  const queue = [rejected, new Uint8Array([0, 0, 0, 42])];
  assertEquals(generateLoginCode(() => queue.shift()!), "000042");
  assertEquals(queue.length, 0);
});

Deno.test("generateLoginCode with real randomness always matches CODE_RE", () => {
  for (let i = 0; i < 200; i++) {
    assert(CODE_RE.test(generateLoginCode((n) => crypto.getRandomValues(new Uint8Array(n)))));
  }
  assert(!CODE_RE.test("12345"));
  assert(!CODE_RE.test("1234567"));
  assert(!CODE_RE.test("12a456"));
});

Deno.test("normalizeEmail matches the SQL side (lower(btrim)) and rejects malformed input", () => {
  assertEquals(normalizeEmail(" Marina@Clinica.com "), "marina@clinica.com");
  assertEquals(normalizeEmail("a@b"), null);
  assertEquals(normalizeEmail("a b@c.com"), null);
  assertEquals(normalizeEmail(42), null);
  assertEquals(normalizeEmail(`${"a".repeat(250)}@b.co`), null);
});

Deno.test("buildLoginCodeEmail: subject, copy and code", () => {
  const { subject, html } = buildLoginCodeEmail({
    code: "123456",
    workspaceName: "Agência <Sol>",
    brandColor: "#ff6600",
    logoUrl: null,
    lang: "pt",
  });
  assertEquals(subject, "Seu código de acesso");
  assert(!subject.includes("123456"), "o código não vai no assunto");
  assert(html.includes("Use este código para entrar no portal da Agência &lt;Sol&gt;."));
  assert(html.includes("123456"));
  assert(html.includes("O código vale por 10 minutos."));
  assert(html.includes("Se você não pediu este código, ignore este e-mail."));
  assert(!html.includes("Agência <Sol>"));
  assert(!html.includes("—"), "no em dashes");
});

// ---------------------------------------------------------------- request_code

Deno.test("request_code, listed email: { ok: true }, normalized email + code, email sent through defer", async () => {
  const t = setup();
  const res = await t.handler(reqCode(" Marina@Clinica.com "));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true });
  assertEquals(t.deferred.length, 1);
  await t.flush();
  assertEquals(issueCalls(t.db), [{
    fn: "hub_login_issue",
    params: { p_cliente_id: 15, p_email: "marina@clinica.com", p_code: CODE },
  }]);
  assertEquals(t.sent, [{
    to: "marina@clinica.com",
    code: CODE,
    workspaceName: "Agência Sol",
    brandColor: "#ff6600",
    logoUrl: "https://cdn.example.com/logo.png",
    lang: "pt",
  }]);
});

Deno.test("request_code, unlisted email: same status and same body bytes, no email", async () => {
  const listed = setup();
  const resListed = await listed.handler(reqCode("marina@clinica.com"));
  await listed.flush();

  const unlisted = setup({ issue: { data: false, error: null } });
  const resUnlisted = await unlisted.handler(reqCode("ninguem@clinica.com"));
  await unlisted.flush();

  assertEquals(resUnlisted.status, resListed.status);
  assertEquals(await resUnlisted.text(), await resListed.text());
  assertEquals(issueCalls(unlisted.db).length, 1);
  assertEquals(unlisted.sent.length, 0);
});

Deno.test("request_code, sendCodeEmail rejects: still { ok: true }", async () => {
  const t = setup({ sendCodeEmail: () => Promise.reject(new Error("RESEND_API_KEY not configured")) });
  const errors: unknown[][] = [];
  const orig = console.error;
  console.error = (...args: unknown[]) => errors.push(args);
  try {
    const res = await t.handler(reqCode("marina@clinica.com"));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true });
    await t.flush(); // the deferred work never rejects
  } finally {
    console.error = orig;
  }
  assertEquals(errors.length, 1);
});

Deno.test("request_code, hub_login_issue fails: same response, generic log", async () => {
  const listed = setup();
  const okText = await (await listed.handler(reqCode("marina@clinica.com"))).text();
  await listed.flush();

  const t = setup({ issue: { data: null, error: { code: "XX000", message: "boom" } } });
  const errors: unknown[][] = [];
  const orig = console.error;
  console.error = (...args: unknown[]) => errors.push(args);
  try {
    const res = await t.handler(reqCode("marina@clinica.com"));
    assertEquals(res.status, 200);
    assertEquals(await res.text(), okText);
    await t.flush();
  } finally {
    console.error = orig;
  }
  assertEquals(t.sent.length, 0);
  assertEquals(errors.length, 1);
});

Deno.test("request_code, malformed email: { ok: true }, same bytes, no RPC, no defer", async () => {
  const listed = setup();
  const okText = await (await listed.handler(reqCode("marina@clinica.com"))).text();
  await listed.flush();

  for (const bad of ["not-an-email", "", 42, null]) {
    const t = setup();
    const res = await t.handler(reqCode(bad));
    assertEquals(res.status, 200);
    assertEquals(await res.text(), okText);
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.deferred.length, 0);
  }
});

Deno.test("request_code rate limits: email (5, 3600) and ip (20, 3600) keys", async () => {
  const t = setup();
  await t.handler(reqCode(" Marina@Clinica.com "));
  await t.flush();
  assertEquals(t.limits, [
    { key: `hub-auth-req:ip:${IP}`, max: 20, win: 3600 },
    { key: "hub-auth-req:email:15:marina@clinica.com", max: 5, win: 3600 },
  ]);
});

Deno.test("request_code: either limit false -> 429, nothing issued", async () => {
  for (const prefix of ["hub-auth-req:ip:", "hub-auth-req:email:"]) {
    const t = setup({ rateLimit: (key) => !key.startsWith(prefix) });
    const res = await t.handler(reqCode("marina@clinica.com"));
    assertEquals(res.status, 429);
    assertEquals(await res.json(), { error: "Muitas tentativas. Aguarde alguns minutos." });
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.deferred.length, 0);
  }
});

Deno.test("request_code: the email limit applies to unlisted emails too (no 429 oracle)", async () => {
  const t = setup({
    issue: { data: false, error: null },
    rateLimit: (key) => !key.startsWith("hub-auth-req:email:"),
  });
  const res = await t.handler(reqCode("ninguem@clinica.com"));
  assertEquals(res.status, 429);
  await res.body?.cancel();
});

// ---------------------------------------------------------------- verify_code

Deno.test("verify_code happy path: 200 with the session token, RPC gets only its hash", async () => {
  const t = setup();
  const res = await t.handler(verify(CODE, " Marina@Clinica.com "));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { session_token: SESSION });
  assertEquals(t.db.rpcCalls, [{
    fn: "hub_login_verify",
    params: {
      p_cliente_id: 15,
      p_email: "marina@clinica.com",
      p_code: CODE,
      p_session_hash: await sha256Hex(SESSION),
    },
  }]);
  assert(!JSON.stringify(t.db.rpcCalls).includes(SESSION));
});

Deno.test("verify_code, RPC ok:false -> 400 invalid_code", async () => {
  const t = setup({ verify: { data: { ok: false }, error: null } });
  const res = await t.handler(verify(CODE));
  assertEquals(res.status, 400);
  assertEquals(await res.json(), { error: "Código inválido ou expirado.", code: "invalid_code" });
});

Deno.test("verify_code, code not matching CODE_RE -> 400 without calling the RPC", async () => {
  for (const bad of ["12345", "1234567", "12a456", 123456, null]) {
    const t = setup();
    const res = await t.handler(verify(bad));
    assertEquals(res.status, 400);
    assertEquals(await res.json(), { error: "Código inválido ou expirado.", code: "invalid_code" });
    assertEquals(t.db.rpcCalls.length, 0);
  }
});

Deno.test("verify_code, malformed email -> 400 invalid_code without calling the RPC", async () => {
  const t = setup();
  const res = await t.handler(verify(CODE, "nope"));
  assertEquals(res.status, 400);
  assertEquals(await res.json(), { error: "Código inválido ou expirado.", code: "invalid_code" });
  assertEquals(t.db.rpcCalls.length, 0);
});

Deno.test("verify_code, RPC error -> 500 generic", async () => {
  const t = setup({ verify: { data: null, error: { code: "XX000", message: "boom" } } });
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await t.handler(verify(CODE));
    assertEquals(res.status, 500);
    assertEquals(await res.json(), { error: "Erro interno." });
  } finally {
    console.error = orig;
  }
});

Deno.test("verify_code rate limit: key hub-auth-verify:ip:<ip> (10, 600); false -> 429", async () => {
  const t = setup();
  const ok = await t.handler(verify(CODE));
  await ok.body?.cancel();
  assertEquals(t.limits, [{ key: `hub-auth-verify:ip:${IP}`, max: 10, win: 600 }]);

  const limited = setup({ rateLimit: () => false });
  const res = await limited.handler(verify(CODE));
  assertEquals(res.status, 429);
  assertEquals(await res.json(), { error: "Muitas tentativas. Aguarde alguns minutos." });
  assertEquals(limited.db.rpcCalls.length, 0);
});

// ---------------------------------------------------------------- link resolution

Deno.test("invalid token or slug mismatch -> 404 for both actions, hub-badtoken debited", async () => {
  for (const make of [() => reqCode("marina@clinica.com"), () => verify(CODE)]) {
    const t = setup({ tokenRow: null });
    const res = await t.handler(make());
    assertEquals(res.status, 404);
    assertEquals(await res.json(), { error: "Link inválido." });
    assertEquals(t.limits, [{ key: `hub-badtoken:${IP}`, max: 30, win: 600 }]);
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.deferred.length, 0);
  }
});

Deno.test("hub_auth_paused_returns_hub_paused: both actions -> 403 with the agency name, nothing issued", async () => {
  for (const make of [() => reqCode("marina@clinica.com"), () => verify(CODE)]) {
    const t = setup({ paused: true });
    const res = await t.handler(make());
    assertEquals(res.status, 403);
    assertEquals(await res.json(), { error: "Portal pausado.", code: "hub_paused", agency_name: "Agência Sol" });
    assertEquals(t.limits, []);
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.deferred.length, 0);
    assertEquals(t.sent.length, 0);
  }
});

Deno.test("invalid token with hub-badtoken exhausted -> 429", async () => {
  const t = setup({ tokenRow: null, rateLimit: () => false });
  const res = await t.handler(verify(CODE));
  assertEquals(res.status, 429);
  await res.body?.cancel();
});

Deno.test("unknown workspace slug -> 404 like bootstrap; hub disabled -> 403", async () => {
  const missing = setup({ workspace: null });
  const res = await missing.handler(reqCode("marina@clinica.com"));
  assertEquals(res.status, 404);
  await res.body?.cancel();
  assertEquals(missing.db.rpcCalls.length, 0);

  const disabled = setup({ workspace: { ...WORKSPACE_ROW, hub_enabled: false } });
  const res2 = await disabled.handler(verify(CODE));
  assertEquals(res2.status, 403);
  await res2.body?.cancel();
  assertEquals(disabled.db.rpcCalls.length, 0);
});

// ---------------------------------------------------------------- logout

Deno.test("logout: hub_session_delete called with the header's hash", async () => {
  const t = setup();
  const res = await t.handler(post({ action: "logout" }, { "x-hub-session": SESSION }));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true });
  assertEquals(t.db.rpcCalls, [{
    fn: "hub_session_delete",
    params: { p_session_hash: await sha256Hex(SESSION) },
  }]);
});

Deno.test("logout without the header (or an oversized one): { ok: true }, no RPC", async () => {
  const cases: Record<string, string>[] = [{}, { "x-hub-session": "x".repeat(201) }];
  for (const headers of cases) {
    const t = setup();
    const res = await t.handler(post({ action: "logout" }, headers));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true });
    assertEquals(t.db.rpcCalls.length, 0);
  }
});

Deno.test("logout, RPC error: still { ok: true }", async () => {
  const t = setup({ sessionDelete: { data: null, error: { code: "XX000", message: "boom" } } });
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await t.handler(post({ action: "logout" }, { "x-hub-session": SESSION }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true });
  } finally {
    console.error = orig;
  }
});

// ---------------------------------------------------------------- logging

Deno.test("nothing sensitive is logged", async () => {
  const logged: unknown[] = [];
  const origErr = console.error;
  const origLog = console.log;
  const origWarn = console.warn;
  console.error = (...a: unknown[]) => logged.push(...a);
  console.log = (...a: unknown[]) => logged.push(...a);
  console.warn = (...a: unknown[]) => logged.push(...a);
  const hash = await sha256Hex(SESSION);
  try {
    // Failing verify (RPC error whose message echoes the inputs).
    const v = setup({
      verify: { data: null, error: { code: "23505", message: `dup ${hash} ${CODE}`, details: hash } },
    });
    await (await v.handler(verify(CODE))).body?.cancel();
    // Failing issue, same.
    const i = setup({ issue: { data: null, error: { code: "XX000", message: `bad ${CODE}` } } });
    await (await i.handler(reqCode("marina@clinica.com"))).body?.cancel();
    await i.flush();
    // Failing send whose error carries the code.
    const s = setup({ sendCodeEmail: () => Promise.reject(new Error(`subject: Seu código de acesso: ${CODE}`)) });
    await (await s.handler(reqCode("marina@clinica.com"))).body?.cancel();
    await s.flush();
    // Failing logout.
    const l = setup({ sessionDelete: { data: null, error: { code: "XX000", message: `bad ${hash}` } } });
    await (await l.handler(post({ action: "logout" }, { "x-hub-session": SESSION }))).body?.cancel();
  } finally {
    console.error = origErr;
    console.log = origLog;
    console.warn = origWarn;
  }
  assert(logged.length > 0, "the failures were logged");
  const text = logged.map((a) => {
    if (a instanceof Error) return `${a.message} ${a.stack}`;
    return typeof a === "string" ? a : JSON.stringify(a);
  }).join("\n");
  assert(!text.includes(CODE), "code logged");
  assert(!text.includes(SESSION), "session token logged");
  assert(!text.includes(hash), "session hash logged");
});

// ---------------------------------------------------------------- method / action

Deno.test("OPTIONS -> 200; GET -> 405; unknown action -> 400; bad JSON -> 400", async () => {
  const t = setup();
  const opt = await t.handler(new Request("https://x/hub-auth", { method: "OPTIONS" }));
  assertEquals(opt.status, 200);
  await opt.body?.cancel();
  const get = await t.handler(new Request("https://x/hub-auth", { method: "GET" }));
  assertEquals(get.status, 405);
  await get.body?.cancel();
  const unknown = await t.handler(post({ action: "nope" }));
  assertEquals(unknown.status, 400);
  await unknown.body?.cancel();
  const bad = await t.handler(post("{not json"));
  assertEquals(bad.status, 400);
  await bad.body?.cancel();
  assertEquals(t.db.rpcCalls.length, 0);
});

Deno.test("request_code / verify_code without workspace or token -> 400", async () => {
  const t = setup();
  const res = await t.handler(post({ action: "request_code", email: "a@b.co" }));
  assertEquals(res.status, 400);
  await res.body?.cancel();
  const res2 = await t.handler(post({ action: "verify_code", workspace: "x", code: CODE }));
  assertEquals(res2.status, 400);
  await res2.body?.cancel();
});


// ---------------------------------------------------------------- language

Deno.test("language: an en workspace gets English messages and the code e-mail lang; codes and statuses stay", async () => {
  const t = setup({ workspace: { ...WORKSPACE_ROW, language: "en" } });
  await t.handler(reqCode("marina@clinica.com"));
  await t.flush();
  assertEquals(t.sent.length, 1);
  assertEquals((t.sent[0] as { lang?: string }).lang, "en");

  const bad = await t.handler(verify("12"));
  assertEquals(bad.status, 400);
  assertEquals(await bad.json(), { error: "Invalid or expired code.", code: "invalid_code" });

  const limited = setup({ workspace: { ...WORKSPACE_ROW, language: "en" }, rateLimit: () => false });
  const res = await limited.handler(reqCode("marina@clinica.com"));
  assertEquals(res.status, 429);
  assertEquals(await res.json(), { error: "Too many attempts. Please wait a few minutes." });

  const off = setup({ workspace: { ...WORKSPACE_ROW, language: "en", hub_enabled: false } });
  const r2 = await off.handler(reqCode("a@b.co"));
  assertEquals(r2.status, 403);
  assertEquals(await r2.json(), { error: "This portal is unavailable." });
});

Deno.test("language: missing or unknown workspace language, and an unknown workspace, stay pt", async () => {
  const t = setup({ workspace: { ...WORKSPACE_ROW, language: "fr" } });
  await t.handler(reqCode("marina@clinica.com"));
  await t.flush();
  assertEquals((t.sent[0] as { lang?: string }).lang, "pt");
  const bad = await t.handler(verify("12"));
  assertEquals(await bad.json(), { error: "Código inválido ou expirado.", code: "invalid_code" });
  const none = setup({ workspace: null });
  const r = await none.handler(reqCode("a@b.co"));
  assertEquals(r.status, 404);
  assertEquals(await r.json(), { error: "Workspace não encontrado." });
  const malformed = await t.handler(post("not json"));
  assertEquals(await malformed.json(), { error: "Requisição inválida." });
});


// ---------------------------------------------------------------- app actions

const appReq = (email: unknown) => post({ action: "app_request_code", email });
const appVerify = (code: unknown, email: unknown = "ana@h.com") =>
  post({ action: "app_verify_code", email, code });
const appHubs = (headers: Record<string, string> = { "x-hub-session": SESSION }) =>
  post({ action: "app_hubs" }, headers);
const appCalls = (db: Db, fn: string) => db.rpcCalls.filter((c) => c.fn === fn);

async function bytes(res: Response) {
  return { status: res.status, body: await res.text(), ct: res.headers.get("content-type") };
}

function silenceErrors<T>(fn: (logged: unknown[][]) => Promise<T>): Promise<T> {
  const logged: unknown[][] = [];
  const orig = console.error;
  console.error = (...args: unknown[]) => logged.push(args);
  return fn(logged).finally(() => {
    console.error = orig;
  });
}

Deno.test("app_request_code, eligible email: { ok: true }, issue called with normalized email, app email sent through defer", async () => {
  const t = setup({ appLang: { data: "en", error: null } });
  const res = await t.handler(appReq(" Ana@H.com "));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true });
  assertEquals(t.deferred.length, 1);
  await t.flush();
  assertEquals(appCalls(t.db, "hub_app_login_issue"), [{
    fn: "hub_app_login_issue",
    params: { p_email: "ana@h.com", p_code: CODE },
  }]);
  assertEquals(t.appSent, [{ to: "ana@h.com", code: CODE, lang: "en" }]);
  assertEquals(t.sent.length, 0);
});

Deno.test("app_request_code, ineligible email: byte-identical status and body, no email", async () => {
  const listed = setup();
  const a = await bytes(await listed.handler(appReq("ana@h.com")));
  await listed.flush();
  const ineligible = setup({ appIssue: { data: false, error: null } });
  const b = await bytes(await ineligible.handler(appReq("ninguem@h.com")));
  await ineligible.flush();
  assertEquals(b, a);
  // The issue RPC runs inside defer (timing would leak eligibility): exactly one deferred item
  // exists for this case too (the next test proves the response does not wait for the RPC).
  assertEquals(ineligible.deferred.length, 1, "the ineligible case registers one deferred item");
  assertEquals(listed.deferred.length, 1);
  assertEquals(appCalls(ineligible.db, "hub_app_login_issue").length, 1);
  assertEquals(ineligible.appSent.length, 0);
  assertEquals(appCalls(ineligible.db, "hub_app_email_lang").length, 0, "no lang lookup when nothing is sent");
});

Deno.test("app_request_code answers without waiting for hub_app_login_issue (it runs inside defer)", async () => {
  for (const data of [true, false]) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const t = setup({ appIssueGate: gate, appIssue: { data, error: null } });
    const answered = t.handler(appReq("ana@h.com")).then((r) => r.status);
    let timer: number | undefined;
    const winner = await Promise.race([
      answered,
      new Promise<string>((r) => (timer = setTimeout(() => r("blocked"), 300))),
    ]);
    clearTimeout(timer);
    assertEquals(winner, 200, "the response waited for the issue RPC");
    assertEquals(t.deferred.length, 1);
    release();
    await t.flush();
    assertEquals(appCalls(t.db, "hub_app_login_issue").length, 1);
  }
});

Deno.test("app_request_code, malformed email: same bytes, no RPC call", async () => {
  const ok = setup();
  const a = await bytes(await ok.handler(appReq("ana@h.com")));
  await ok.flush();
  for (const bad of ["nope", "", 42, null, undefined, "a@b"]) {
    const t = setup();
    const b = await bytes(await t.handler(appReq(bad)));
    await t.flush();
    assertEquals(b, a);
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.appSent.length, 0);
  }
});

Deno.test("app_request_code, issue RPC error and send failure: same bytes, nothing thrown", async () => {
  const ok = setup();
  const a = await bytes(await ok.handler(appReq("ana@h.com")));
  await ok.flush();
  await silenceErrors(async (logged) => {
    const rpcErr = setup({ appIssue: { data: null, error: { code: "42P01", message: `boom ${CODE}` } } });
    assertEquals(await bytes(await rpcErr.handler(appReq("ana@h.com"))), a);
    await rpcErr.flush();
    assertEquals(rpcErr.appSent.length, 0);

    const sendErr = setup({ sendAppCodeEmail: () => Promise.reject(new Error(`resend ${CODE}`)) });
    assertEquals(await bytes(await sendErr.handler(appReq("ana@h.com"))), a);
    await sendErr.flush();

    const langErr = setup({ appLang: { data: null, error: { code: "XX000", message: "x" } } });
    assertEquals(await bytes(await langErr.handler(appReq("ana@h.com"))), a);
    await langErr.flush();
    assertEquals(langErr.appSent, [{ to: "ana@h.com", code: CODE, lang: "pt" }], "lang failure falls back to pt");

    const text = JSON.stringify(logged);
    assert(!text.includes(CODE), "the code never reaches a log call");
    assert(!text.includes("ana@h.com"));
  });
});

Deno.test("app_request_code needs no workspace or token and never calls resolveHubToken", async () => {
  const t = setup({ workspace: null, tokenRow: null });
  const res = await t.handler(appReq("ana@h.com"));
  assertEquals(res.status, 200);
  await t.flush();
  assertEquals(t.db.fromCalls, [], "no workspace or token table read");
  assertEquals(t.appSent.length, 1);
});

Deno.test("app_request_code: IP limit then email limit answer 429; the IP limit is debited before the email is read", async () => {
  const byIp = setup({ rateLimit: (k) => !k.startsWith("hub-app-req:ip:") });
  const r1 = await byIp.handler(appReq("not an email"));
  assertEquals(r1.status, 429);
  assertEquals(byIp.limits, [{ key: `hub-app-req:ip:${IP}`, max: 20, win: 3600 }]);
  assertEquals(byIp.db.rpcCalls.length, 0);

  const byEmail = setup({ rateLimit: (k) => !k.startsWith("hub-app-req:email:") });
  const r2 = await byEmail.handler(appReq("Ana@H.com"));
  assertEquals(r2.status, 429);
  assertEquals(byEmail.limits, [
    { key: `hub-app-req:ip:${IP}`, max: 20, win: 3600 },
    { key: "hub-app-req:email:ana@h.com", max: 5, win: 3600 },
  ]);
  assertEquals(byEmail.deferred.length, 0);
  assertEquals(byEmail.db.rpcCalls.length, 0);
});

Deno.test("app_verify_code, right code: 200 { ok: true, session } and the RPC got sha256Hex(session)", async () => {
  const t = setup();
  const res = await t.handler(appVerify(CODE, " Ana@H.com "));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, session: SESSION });
  assertEquals(appCalls(t.db, "hub_app_login_verify"), [{
    fn: "hub_app_login_verify",
    params: { p_email: "ana@h.com", p_code: CODE, p_session_hash: await sha256Hex(SESSION) },
  }]);
  assertEquals(t.limits, [{ key: `hub-app-verify:ip:${IP}`, max: 10, win: 600 }]);
  assertEquals(t.db.fromCalls, []);
});

Deno.test("app_verify_code, wrong code and bad shape (5 digits, letters): 200 { ok: false }, no session key", async () => {
  const wrong = setup({ appVerify: { data: { ok: false }, error: null } });
  const r = await wrong.handler(appVerify(CODE));
  assertEquals(r.status, 200);
  assertEquals(await r.text(), JSON.stringify({ ok: false }));
  assertEquals(appCalls(wrong.db, "hub_app_login_verify").length, 1);

  for (const [code, email] of [["12345", "ana@h.com"], ["12345a", "ana@h.com"], [123456, "ana@h.com"], [null, "ana@h.com"], [CODE, "nope"]]) {
    const t = setup();
    const res = await t.handler(appVerify(code, email));
    assertEquals(res.status, 200);
    assertEquals(await res.text(), JSON.stringify({ ok: false }));
    assertEquals(t.db.rpcCalls.length, 0, "no RPC for a bad shape");
  }

  const limited = setup({ rateLimit: () => false });
  assertEquals((await limited.handler(appVerify(CODE))).status, 429);
});

Deno.test("app_verify_code, RPC error: 500 generic, nothing about the code in the log arguments", async () => {
  await silenceErrors(async (logged) => {
    const t = setup({ appVerify: { data: null, error: { code: "XX000", message: `bad ${CODE} ${SESSION}`, details: CODE } } });
    const res = await t.handler(appVerify(CODE));
    assertEquals(res.status, 500);
    assertEquals(await res.json(), { error: "Erro interno." });
    const text = JSON.stringify(logged);
    assert(logged.length > 0);
    assert(!text.includes(CODE) && !text.includes(SESSION) && !text.includes(await sha256Hex(SESSION)));
    assert(!text.includes("ana@h.com"));
  });
});

Deno.test("app_hubs, valid session: returns the RPC's object unchanged", async () => {
  const payload = { person_email: "ana@h.com", hubs: [{ cliente_id: 1, state: "open", token: "t" }] };
  const t = setup({ appHubs: { data: payload, error: null } });
  const res = await t.handler(appHubs());
  assertEquals(res.status, 200);
  assertEquals(await res.json(), payload);
  assertEquals(appCalls(t.db, "hub_app_hubs"), [{
    fn: "hub_app_hubs",
    params: { p_session_hash: await sha256Hex(SESSION), p_staff_entries_only: false },
  }]);
});

Deno.test("app_hubs, no header / header over 200 chars / RPC null: 401 login_required; with a header the hub-badsession limit is debited", async () => {
  const none = setup();
  const r1 = await none.handler(appHubs({}));
  assertEquals(r1.status, 401);
  assertEquals((await r1.json()).code, "login_required");
  assertEquals(none.limits, []);
  assertEquals(none.db.rpcCalls.length, 0);

  const long = setup();
  const r2 = await long.handler(appHubs({ "x-hub-session": "a".repeat(201) }));
  assertEquals(r2.status, 401);
  assertEquals(long.db.rpcCalls.length, 0);
  assertEquals(long.limits, [{ key: `hub-badsession:${IP}`, max: 30, win: 600 }]);

  const nul = setup({ appHubs: { data: null, error: null } });
  const r3 = await nul.handler(appHubs());
  assertEquals(r3.status, 401);
  assertEquals((await r3.json()).code, "login_required");
  assertEquals(nul.limits, [{ key: `hub-badsession:${IP}`, max: 30, win: 600 }]);

  const limited = setup({ appHubs: { data: null, error: null }, rateLimit: () => false });
  assertEquals((await limited.handler(appHubs())).status, 429);

  await silenceErrors(async () => {
    const err = setup({ appHubs: { data: null, error: { code: "XX000", message: "x" } } });
    assertEquals((await err.handler(appHubs())).status, 500);
  });
});

Deno.test("the three web actions still require workspace and token", async () => {
  for (const action of ["request_code", "verify_code"]) {
    const t = setup();
    const res = await t.handler(post({ action, email: "ana@h.com", code: CODE }));
    assertEquals(res.status, 400, action);
    assertEquals(t.db.rpcCalls.length, 0);
  }
  const t = setup();
  assertEquals((await t.handler(post({ action: "bogus" }))).status, 400);
  assertEquals((await t.handler(post({ action: "logout" }))).status, 200);
});

Deno.test("buildAppLoginCodeEmail: subject and body say Mesaas Hub, contain the code, name no agency, pt and en", () => {
  for (const lang of ["pt", "en"] as const) {
    const { subject, html } = buildAppLoginCodeEmail({ code: "123456", lang });
    assertEquals(subject, lang === "pt" ? "Seu código do Mesaas Hub" : "Your Mesaas Hub code");
    assert(!subject.includes("123456"));
    assert(html.includes("Mesaas Hub"));
    assert(html.includes("123456"));
    assert(!html.includes("Agência Sol"));
    assert(!html.includes("—"), "no em dashes");
    assert(!html.includes("portal da"), "not the agency-branded copy");
  }
  assert(buildAppLoginCodeEmail({ code: "1", lang: "pt" }).html.includes("10 minutos"));
  assert(buildAppLoginCodeEmail({ code: "1", lang: "en" }).html.includes("10 minutes"));
});

Deno.test("isAppLoginOn: only the exact value on enables the app login", () => {
  assertEquals(isAppLoginOn("on"), true);
  for (const v of [undefined, "", "off", "ON", "On", "true", "1", " on", "on "]) assertEquals(isAppLoginOn(v), false, String(v));
});

const OFF_VALUES: Array<string | undefined> = [undefined, "off", "ON", "true", ""];

Deno.test("HUB_APP_LOGIN off: app_request_code answers the same bytes, no limit, no RPC, no defer, no email", async () => {
  const on = setup();
  const a = await bytes(await on.handler(appReq("ana@h.com")));
  await on.flush();
  for (const appLogin of OFF_VALUES) {
    const t = setup({ appLogin });
    const b = await bytes(await t.handler(appReq("ana@h.com")));
    await t.flush();
    assertEquals(b, a, String(appLogin));
    assertEquals(t.limits, [], "no rate-limit debit");
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.deferred.length, 0);
    assertEquals(t.appSent.length, 0);
  }
});

Deno.test("HUB_APP_LOGIN off: app_verify_code answers { ok: false }, no limit, no RPC", async () => {
  for (const appLogin of OFF_VALUES) {
    const t = setup({ appLogin });
    const res = await t.handler(appVerify(CODE));
    assertEquals(res.status, 200, String(appLogin));
    assertEquals(await res.text(), JSON.stringify({ ok: false }));
    assertEquals(t.limits, []);
    assertEquals(t.db.rpcCalls.length, 0);
  }
});

Deno.test("app_hubs, switch off, staff session: 200 with the RPC object; the RPC got p_staff_entries_only true", async () => {
  const payload = { person_email: "bia@agencia.com", hubs: [{ cliente_id: 1, state: "open", token: "t", kind: "staff" }] };
  for (const appLogin of OFF_VALUES) {
    const t = setup({ appLogin, appHubs: { data: payload, error: null } });
    const res = await t.handler(appHubs());
    assertEquals(res.status, 200, String(appLogin));
    assertEquals(await res.json(), payload);
    assertEquals(appCalls(t.db, "hub_app_hubs"), [{
      fn: "hub_app_hubs",
      params: { p_session_hash: await sha256Hex(SESSION), p_staff_entries_only: true },
    }]);
    assertEquals(t.db.rpcCalls.length, 1);
    assertEquals(t.limits, [], "no rate-limit debit on the staff path either");
  }
});

Deno.test("app_hubs, switch off, client session (RPC null) or no header: the 401 bytes of a missing session, no rate-limit debit", async () => {
  const none = setup();
  const expected = await bytes(await none.handler(appHubs({})));
  assertEquals(expected.status, 401);
  assertEquals(JSON.parse(expected.body).code, "login_required");
  for (const appLogin of OFF_VALUES) {
    // Client session: the RPC answers null for staff-only mode.
    const t = setup({ appLogin, appHubs: { data: null, error: null } });
    const b = await bytes(await t.handler(appHubs()));
    assertEquals(b, expected, `null: ${String(appLogin)}`);
    assertEquals(t.limits, []);
    assertEquals(appCalls(t.db, "hub_app_hubs").length, 1);

    // RPC error: same bytes, nothing logged that carries the token or hash.
    await silenceErrors(async (logged) => {
      const e = setup({ appLogin, appHubs: { data: null, error: { code: "XX000", message: "x" } } });
      const be = await bytes(await e.handler(appHubs()));
      assertEquals(be, expected, `error: ${String(appLogin)}`);
      assertEquals(e.limits, []);
      const text = JSON.stringify(logged);
      assert(!text.includes(SESSION) && !text.includes(await sha256Hex(SESSION)));
    });

    // No header, or one over the length cap: no RPC.
    for (const headers of [{}, { "x-hub-session": "a".repeat(201) }]) {
      const n = setup({ appLogin });
      assertEquals(await bytes(await n.handler(appHubs(headers))), expected);
      assertEquals(n.limits, []);
      assertEquals(n.db.rpcCalls.length, 0);
    }
  }
});

Deno.test("app_hubs, switch on: RPC called with p_staff_entries_only false", async () => {
  const t = setup();
  assertEquals((await t.handler(appHubs())).status, 200);
  assertEquals(appCalls(t.db, "hub_app_hubs")[0].params.p_staff_entries_only, false);
});

Deno.test("HUB_APP_LOGIN off does not affect the web actions", async () => {
  const t = setup({ appLogin: undefined });
  const res = await t.handler(reqCode("marina@clinica.com"));
  assertEquals(res.status, 200);
  await t.flush();
  assertEquals(issueCalls(t.db).length, 1);
  assertEquals(t.sent.length, 1);
  const v = setup({ appLogin: "off" });
  assertEquals((await v.handler(verify(CODE))).status, 200);
  const l = setup({ appLogin: "off" });
  assertEquals((await l.handler(post({ action: "logout" }))).status, 200);
});


// ---------------------------------------------------------------- push actions

const PUSH_TOKEN = "apns-device-token-0123456789abcdef";
const SH = { "x-hub-session": SESSION };
const regBody = (extra: Record<string, unknown> = {}) => ({
  action: "register_device",
  token: PUSH_TOKEN,
  platform: "ios",
  environment: "sandbox",
  app_version: "1.2.3",
  ...extra,
});
const DEVICE_LIMIT = { key: `hub-app-device:ip:${IP}`, max: 30, win: 600 };
const PREFS_LIMIT = { key: `hub-app-prefs:ip:${IP}`, max: 60, win: 600 };
const BADSESSION = { key: `hub-badsession:${IP}`, max: 30, win: 600 };

Deno.test("register_device: calls the RPC with sha256Hex(session) and the validated fields, answers { ok: true }", async () => {
  const t = setup();
  const res = await t.handler(post(regBody(), SH));
  assertEquals(res.status, 200);
  const text = await res.text();
  assertEquals(JSON.parse(text), { ok: true });
  assert(!text.includes(PUSH_TOKEN) && !text.includes(SESSION));
  assertEquals(appCalls(t.db, "hub_push_register_device"), [{
    fn: "hub_push_register_device",
    params: {
      p_session_hash: await sha256Hex(SESSION),
      p_token: PUSH_TOKEN,
      p_platform: "ios",
      p_environment: "sandbox",
      p_app_version: "1.2.3",
    },
  }]);
  assertEquals(t.limits, [DEVICE_LIMIT]);
  assertEquals(t.db.fromCalls, []);
});

Deno.test("register_device: app_version is optional (null to the RPC)", async () => {
  const t = setup();
  const b = regBody();
  delete (b as Record<string, unknown>).app_version;
  assertEquals((await t.handler(post(b, SH))).status, 200);
  assertEquals(appCalls(t.db, "hub_push_register_device")[0].params.p_app_version, null);
});

Deno.test("register_device: bad input answers 400 with no RPC and no rate limit", async () => {
  const bad: Record<string, unknown>[] = [
    { platform: "windows" },
    { platform: 1 },
    { environment: "staging" },
    { token: "" },
    { token: 42 },
    { token: "x".repeat(513) },
    { app_version: "v".repeat(33) },
    { app_version: 3 },
  ];
  for (const extra of bad) {
    const t = setup();
    const res = await t.handler(post(regBody(extra), SH));
    assertEquals(res.status, 400, JSON.stringify(extra).slice(0, 40));
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.limits.length, 0);
  }
  // 512 chars and a 32-char version are the accepted edges
  const edge = setup();
  assertEquals((await edge.handler(post(regBody({ token: "x".repeat(512), app_version: "v".repeat(32) }), SH))).status, 200);
});

Deno.test("register_device: missing or over-long session header answers 401 login_required with no RPC", async () => {
  const none = setup();
  const r1 = await none.handler(post(regBody()));
  assertEquals(r1.status, 401);
  assertEquals((await r1.json()).code, "login_required");
  assertEquals(none.db.rpcCalls.length, 0);
  assertEquals(none.limits, [], "no header: no debit");

  const long = setup();
  const r2 = await long.handler(post(regBody(), { "x-hub-session": "s".repeat(201) }));
  assertEquals(r2.status, 401);
  assertEquals(long.db.rpcCalls.length, 0);
  assertEquals(long.limits, [BADSESSION]);
});

Deno.test("register_device: no_session -> 401 login_required (debits hub-badsession); staff -> 403 staff_read_only with no debit", async () => {
  const ns = setup({ pushRegister: { data: "no_session", error: null } });
  const r1 = await ns.handler(post(regBody(), SH));
  assertEquals(r1.status, 401);
  assertEquals((await r1.json()).code, "login_required");
  assertEquals(ns.limits, [DEVICE_LIMIT, BADSESSION]);

  const st = setup({ pushRegister: { data: "staff", error: null } });
  const r2 = await st.handler(post(regBody(), SH));
  assertEquals(r2.status, 403);
  const body = await r2.text();
  assertEquals(JSON.parse(body).code, "staff_read_only");
  assert(!body.includes(PUSH_TOKEN) && !body.includes(SESSION));
  assertEquals(st.limits, [DEVICE_LIMIT], "the staff refusal debits nothing more");
});

Deno.test("register_device: unexpected RPC answer and RPC error -> 500 generic, log carries only the code", async () => {
  await silenceErrors(async (logged) => {
    const odd = setup({ pushRegister: { data: "weird", error: null } });
    assertEquals((await odd.handler(post(regBody(), SH))).status, 500);
    const err = setup({ pushRegister: { data: null, error: { code: "XX000", message: `bad ${PUSH_TOKEN} ${SESSION} ana@h.com` } } });
    const res = await err.handler(post(regBody(), SH));
    assertEquals(res.status, 500);
    assertEquals(await res.json(), { error: "Erro interno." });
    const text = JSON.stringify(logged);
    assert(!text.includes(PUSH_TOKEN) && !text.includes(SESSION) && !text.includes("ana@h.com"));
  });
});

Deno.test("register_device: device rate limit hit answers 429 with no RPC", async () => {
  const t = setup({ rateLimit: (k) => !k.startsWith("hub-app-device:") });
  assertEquals((await t.handler(post(regBody(), SH))).status, 429);
  assertEquals(t.db.rpcCalls.length, 0);
});

Deno.test("unregister_device: RPC with the hash and token, { ok: true }, device limit", async () => {
  const t = setup();
  const res = await t.handler(post({ action: "unregister_device", token: PUSH_TOKEN }, SH));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true });
  assertEquals(appCalls(t.db, "hub_push_unregister_device"), [{
    fn: "hub_push_unregister_device",
    params: { p_session_hash: await sha256Hex(SESSION), p_token: PUSH_TOKEN },
  }]);
  assertEquals(t.limits, [DEVICE_LIMIT]);
});

Deno.test("unregister_device: bad token 400 no RPC; no header 401; RPC error 500", async () => {
  for (const token of ["", 5, "x".repeat(513), undefined]) {
    const t = setup();
    assertEquals((await t.handler(post({ action: "unregister_device", token }, SH))).status, 400);
    assertEquals(t.db.rpcCalls.length, 0);
  }
  const none = setup();
  const r = await none.handler(post({ action: "unregister_device", token: PUSH_TOKEN }));
  assertEquals(r.status, 401);
  assertEquals((await r.json()).code, "login_required");
  assertEquals(none.db.rpcCalls.length, 0);
  await silenceErrors(async () => {
    const e = setup({ pushUnregister: { data: null, error: { code: "XX000", message: "x" } } });
    assertEquals((await e.handler(post({ action: "unregister_device", token: PUSH_TOKEN }, SH))).status, 500);
  });
});

Deno.test("get_push_prefs: returns { ok: true, prefs }, prefs limit; null RPC -> 401; no header -> 401", async () => {
  const t = setup();
  const res = await t.handler(post({ action: "get_push_prefs" }, SH));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, prefs: { message: false } });
  assertEquals(appCalls(t.db, "hub_push_prefs_get"), [{
    fn: "hub_push_prefs_get",
    params: { p_session_hash: await sha256Hex(SESSION) },
  }]);
  assertEquals(t.limits, [PREFS_LIMIT]);

  const nul = setup({ prefsGet: { data: null, error: null } });
  const r = await nul.handler(post({ action: "get_push_prefs" }, SH));
  assertEquals(r.status, 401);
  assertEquals((await r.json()).code, "login_required");
  assertEquals(nul.limits, [PREFS_LIMIT, BADSESSION]);

  const none = setup();
  assertEquals((await none.handler(post({ action: "get_push_prefs" }))).status, 401);
  assertEquals(none.db.rpcCalls.length, 0);
});

Deno.test("set_push_pref: RPC with type and enabled; { ok: true }", async () => {
  const t = setup();
  const res = await t.handler(post({ action: "set_push_pref", type: "message", enabled: false }, SH));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true });
  assertEquals(appCalls(t.db, "hub_push_pref_set"), [{
    fn: "hub_push_pref_set",
    params: { p_session_hash: await sha256Hex(SESSION), p_type: "message", p_enabled: false },
  }]);
  assertEquals(t.limits, [PREFS_LIMIT]);
});

Deno.test("set_push_pref: non-boolean enabled or non-string type -> 400 no RPC; bad_type -> 400; staff -> 403; no_session -> 401", async () => {
  for (const b of [{ type: "message", enabled: "yes" }, { type: "message" }, { type: 3, enabled: true }, { enabled: true }]) {
    const t = setup();
    assertEquals((await t.handler(post({ action: "set_push_pref", ...b }, SH))).status, 400);
    assertEquals(t.db.rpcCalls.length, 0);
    assertEquals(t.limits.length, 0);
  }
  const bt = setup({ prefSet: { data: "bad_type", error: null } });
  assertEquals((await bt.handler(post({ action: "set_push_pref", type: "nope", enabled: true }, SH))).status, 400);

  const st = setup({ prefSet: { data: "staff", error: null } });
  const r = await st.handler(post({ action: "set_push_pref", type: "message", enabled: true }, SH));
  assertEquals(r.status, 403);
  assertEquals((await r.json()).code, "staff_read_only");
  assertEquals(st.limits, [PREFS_LIMIT]);

  const ns = setup({ prefSet: { data: "no_session", error: null } });
  const r2 = await ns.handler(post({ action: "set_push_pref", type: "message", enabled: true }, SH));
  assertEquals(r2.status, 401);
  assertEquals(ns.limits, [PREFS_LIMIT, BADSESSION]);

  const none = setup();
  assertEquals((await none.handler(post({ action: "set_push_pref", type: "message", enabled: true }))).status, 401);
  assertEquals(none.db.rpcCalls.length, 0);
});

Deno.test("push actions with HUB_APP_LOGIN off: 401 login_required for all four, no RPC, no debit", async () => {
  const bodies = [
    regBody(),
    { action: "unregister_device", token: PUSH_TOKEN },
    { action: "get_push_prefs" },
    { action: "set_push_pref", type: "message", enabled: true },
  ];
  for (const appLogin of [undefined, "off"]) {
    for (const b of bodies) {
      const t = setup({ appLogin });
      const res = await t.handler(post(b, SH));
      assertEquals(res.status, 401);
      assertEquals((await res.json()).code, "login_required");
      assertEquals(t.db.rpcCalls.length, 0);
      assertEquals(t.limits.length, 0);
    }
  }
});

// ---------------------------------------------------------------- app review login (Apple)

// Fixture values only: never the real review address or code.
const REVIEW_EMAIL = "review@example.test";
const REVIEW_CODE = "123456";
const REVIEW = { email: REVIEW_EMAIL, code: REVIEW_CODE };

/** Captures every argument of console.log/info/warn/error while fn runs. */
async function captureConsole(fn: () => Promise<void>): Promise<string> {
  const logged: unknown[] = [];
  const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const grab = (...a: unknown[]) => void logged.push(...a);
  console.log = grab;
  console.info = grab;
  console.warn = grab;
  console.error = grab;
  try {
    await fn();
  } finally {
    console.log = orig.log;
    console.info = orig.info;
    console.warn = orig.warn;
    console.error = orig.error;
  }
  return logged.map((a) => {
    if (a instanceof Error) return `${a.message} ${a.stack}`;
    return typeof a === "string" ? a : JSON.stringify(a);
  }).join("\n");
}

Deno.test("parseAppReviewLogin: normalises like normalizeEmail; null when unset, empty, malformed email or code", () => {
  assertEquals(parseAppReviewLogin(" Review@X.com ", REVIEW_CODE), { email: "review@x.com", code: REVIEW_CODE });
  assertEquals(parseAppReviewLogin(" Review@X.com ", REVIEW_CODE)?.email, normalizeEmail(" Review@X.com "));
  assertEquals(parseAppReviewLogin(REVIEW_EMAIL, ` ${REVIEW_CODE} `), REVIEW, "the code is trimmed");
  assertEquals(parseAppReviewLogin(undefined, REVIEW_CODE), null);
  assertEquals(parseAppReviewLogin(REVIEW_EMAIL, undefined), null);
  assertEquals(parseAppReviewLogin(undefined, undefined), null);
  assertEquals(parseAppReviewLogin("", REVIEW_CODE), null);
  assertEquals(parseAppReviewLogin(REVIEW_EMAIL, ""), null);
  assertEquals(parseAppReviewLogin("nope", REVIEW_CODE), null);
  assertEquals(parseAppReviewLogin("a@b", REVIEW_CODE), null);
  for (const bad of ["12345", "1234567", "abcdef", "12 3456"]) {
    assertEquals(parseAppReviewLogin(REVIEW_EMAIL, bad), null, `code ${JSON.stringify(bad)}`);
  }
});

Deno.test("app_request_code, review email: bytes identical to an eligible and to an ineligible email; fixed code, no generateCode, no lang, no email", async () => {
  const eligible = setup({ review: REVIEW });
  const a = await bytes(await eligible.handler(appReq("ana@h.com")));
  await eligible.flush();
  const ineligible = setup({ review: REVIEW, appIssue: { data: false, error: null } });
  const b = await bytes(await ineligible.handler(appReq("ninguem@h.com")));
  await ineligible.flush();

  const t = setup({ review: REVIEW });
  const r = await bytes(await t.handler(appReq(REVIEW_EMAIL)));
  assertEquals(t.deferred.length, 1, "the review path also runs inside defer");
  await t.flush();
  assertEquals(r, a);
  assertEquals(r, b);
  assertEquals(r.body, JSON.stringify({ ok: true }));
  assertEquals(appCalls(t.db, "hub_app_login_issue"), [{
    fn: "hub_app_login_issue",
    params: { p_email: REVIEW_EMAIL, p_code: REVIEW_CODE },
  }]);
  assertEquals(t.generated.count, 0, "generateCode not called");
  assertEquals(appCalls(t.db, "hub_app_email_lang").length, 0);
  assertEquals(t.appSent.length, 0);
  assertEquals(t.sent.length, 0);
});

Deno.test("app_request_code, review email typed ' REVIEW@example.test ': still the review path", async () => {
  const t = setup({ review: REVIEW });
  const res = await t.handler(appReq(" REVIEW@example.test "));
  assertEquals(await res.text(), JSON.stringify({ ok: true }));
  await t.flush();
  assertEquals(appCalls(t.db, "hub_app_login_issue"), [{
    fn: "hub_app_login_issue",
    params: { p_email: REVIEW_EMAIL, p_code: REVIEW_CODE },
  }]);
  assertEquals(t.generated.count, 0);
  assertEquals(t.appSent.length, 0);

  // The secret itself may carry case and spaces too.
  const s = setup({ review: { email: " Review@Example.TEST ", code: ` ${REVIEW_CODE}\n` } });
  await (await s.handler(appReq(REVIEW_EMAIL))).body?.cancel();
  await s.flush();
  assertEquals(appCalls(s.db, "hub_app_login_issue")[0].params, { p_email: REVIEW_EMAIL, p_code: REVIEW_CODE });
  assertEquals(s.appSent.length, 0);
});

Deno.test("app_request_code, review path on, another email: generated code and the email as today", async () => {
  const t = setup({ review: REVIEW });
  await (await t.handler(appReq("ana@h.com"))).body?.cancel();
  await t.flush();
  assertEquals(appCalls(t.db, "hub_app_login_issue"), [{
    fn: "hub_app_login_issue",
    params: { p_email: "ana@h.com", p_code: CODE },
  }]);
  assertEquals(t.generated.count, 1);
  assertEquals(appCalls(t.db, "hub_app_email_lang").length, 1);
  assertEquals(t.appSent, [{ to: "ana@h.com", code: CODE, lang: "pt" }]);
});

Deno.test("app_request_code, review email, issue answers false or errors: nothing else runs, same bytes", async () => {
  const ok = setup();
  const a = await bytes(await ok.handler(appReq("ana@h.com")));
  await ok.flush();
  await silenceErrors(async () => {
    for (const appIssue of [{ data: false, error: null }, { data: null, error: { code: "XX000", message: "boom" } }]) {
      const t = setup({ review: REVIEW, appIssue });
      assertEquals(await bytes(await t.handler(appReq(REVIEW_EMAIL))), a);
      await t.flush();
      assertEquals(appCalls(t.db, "hub_app_login_issue").length, 1);
      assertEquals(t.db.rpcCalls.length, 1, "no RPC after the issue");
      assertEquals(t.generated.count, 0);
      assertEquals(t.appSent.length, 0);
    }
  });
});

Deno.test("review path off (either secret unset, or malformed code): the review address gets a generated code and the email", async () => {
  for (const review of [
    undefined,
    { email: REVIEW_EMAIL },
    { code: REVIEW_CODE },
    { email: REVIEW_EMAIL, code: "" },
    { email: REVIEW_EMAIL, code: "12345" },
    { email: REVIEW_EMAIL, code: "abcdef" },
    { email: "not-an-email", code: REVIEW_CODE },
  ]) {
    const t = setup({ review });
    await (await t.handler(appReq(REVIEW_EMAIL))).body?.cancel();
    await t.flush();
    const label = JSON.stringify(review ?? null);
    assertEquals(appCalls(t.db, "hub_app_login_issue")[0].params, { p_email: REVIEW_EMAIL, p_code: CODE }, label);
    assertEquals(t.generated.count, 1, label);
    assertEquals(t.appSent, [{ to: REVIEW_EMAIL, code: CODE, lang: "pt" }], label);
  }
});

Deno.test("HUB_APP_LOGIN off: the review email gets the off bytes, no limit, no RPC, no defer", async () => {
  const offOther = setup({ appLogin: "off", review: REVIEW });
  const a = await bytes(await offOther.handler(appReq("ana@h.com")));
  for (const appLogin of ["off", undefined, "ON"]) {
    const t = setup({ appLogin, review: REVIEW });
    assertEquals(await bytes(await t.handler(appReq(REVIEW_EMAIL))), a);
    assertEquals(t.limits, []);
    assertEquals(t.db.rpcCalls, []);
    assertEquals(t.deferred.length, 0);
    assertEquals(t.generated.count, 0);
  }
});

Deno.test("review email still debits hub-app-req:ip and hub-app-req:email; a tripped limit answers 429 and issues nothing", async () => {
  const t = setup({ review: REVIEW });
  await (await t.handler(appReq(REVIEW_EMAIL))).body?.cancel();
  assertEquals(t.limits, [
    { key: `hub-app-req:ip:${IP}`, max: 20, win: 3600 },
    { key: `hub-app-req:email:${REVIEW_EMAIL}`, max: 5, win: 3600 },
  ]);
  for (const prefix of ["hub-app-req:ip:", "hub-app-req:email:"]) {
    const l = setup({ review: REVIEW, rateLimit: (k) => !k.startsWith(prefix) });
    assertEquals((await l.handler(appReq(REVIEW_EMAIL))).status, 429, prefix);
    assertEquals(l.deferred.length, 0, prefix);
    assertEquals(l.db.rpcCalls.length, 0, prefix);
  }
});

Deno.test("app_verify_code for the review email: the RPC gets the typed code like any email; RPC ok:false -> { ok: false }", async () => {
  const t = setup({ review: REVIEW });
  const res = await t.handler(appVerify(REVIEW_CODE, REVIEW_EMAIL));
  assertEquals(await res.json(), { ok: true, session: SESSION });
  assertEquals(appCalls(t.db, "hub_app_login_verify"), [{
    fn: "hub_app_login_verify",
    params: { p_email: REVIEW_EMAIL, p_code: REVIEW_CODE, p_session_hash: await sha256Hex(SESSION) },
  }]);

  // A different typed code is still forwarded: the function never compares codes itself.
  const wrong = setup({ review: REVIEW, appVerify: { data: { ok: false }, error: null } });
  const r = await wrong.handler(appVerify("000000", REVIEW_EMAIL));
  assertEquals(r.status, 200);
  assertEquals(await r.text(), JSON.stringify({ ok: false }));
  assertEquals(appCalls(wrong.db, "hub_app_login_verify")[0].params.p_code, "000000");

  // And the right code with RPC ok:false is { ok: false } too.
  const refused = setup({ review: REVIEW, appVerify: { data: { ok: false }, error: null } });
  const r2 = await refused.handler(appVerify(REVIEW_CODE, REVIEW_EMAIL));
  assertEquals(await r2.text(), JSON.stringify({ ok: false }));
});

Deno.test("review secrets set but malformed: one warn without values; unset or valid: silent", async () => {
  const WARN = "[hub-auth] review login secrets set but malformed";
  const run = async (review: { email?: string; code?: string } | undefined) => {
    const logged: unknown[][] = [];
    const orig = console.warn;
    console.warn = (...a: unknown[]) => void logged.push(a);
    try {
      const t = setup({ review });
      await (await t.handler(appReq(REVIEW_EMAIL))).body?.cancel();
      await t.flush();
    } finally {
      console.warn = orig;
    }
    return logged;
  };
  const noValues = (logged: unknown[][]) => {
    const text = logged.flat().map(String).join(" ");
    assert(!text.includes(REVIEW_EMAIL), "email logged");
    assert(!text.includes(REVIEW_CODE), "code logged");
    assert(!text.includes("12345"), "code logged");
  };
  // (a) only the email set
  const a = await run({ email: REVIEW_EMAIL });
  assertEquals(a, [[WARN]]);
  noValues(a);
  // (b) malformed code
  const b = await run({ email: REVIEW_EMAIL, code: "12345" });
  assertEquals(b, [[WARN]]);
  noValues(b);
  // (c) both unset or empty
  assertEquals(await run(undefined), []);
  assertEquals(await run({ email: "", code: " " }), []);
  // (d) valid pair
  assertEquals(await run(REVIEW), []);
});

Deno.test("nothing logs the review email or code, also when issue fails", async () => {
  const text = await captureConsole(async () => {
    const echo = `bad ${REVIEW_EMAIL} ${REVIEW_CODE}`;
    for (const appIssue of [
      { data: true, error: null },
      { data: false, error: null },
      { data: null, error: { code: "XX000", message: echo, details: echo } },
    ]) {
      const t = setup({ review: REVIEW, appIssue });
      await (await t.handler(appReq(REVIEW_EMAIL))).body?.cancel();
      await t.flush();
    }
    const v = setup({ review: REVIEW, appVerify: { data: null, error: { code: "XX000", message: echo } } });
    await (await v.handler(appVerify(REVIEW_CODE, REVIEW_EMAIL))).body?.cancel();
  });
  assert(text.length > 0, "the failures were logged");
  assert(!text.includes(REVIEW_EMAIL), "review email logged");
  assert(!text.includes(REVIEW_CODE), "review code logged");
});
