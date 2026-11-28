import { assertEquals, assertInstanceOf, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createHubBootstrapHandler } from "../hub-bootstrap/handler.ts";
import { makeTouchToken } from "../hub-bootstrap/touch.ts";
import { hubAccessRpc } from "./hub-access-mock.ts";
import { sha256Hex } from "../_shared/hub-token.ts";

const cors = () => ({});
const NOW = "2026-07-16T12:00:00.000Z";
const TOKEN = "49ded0d7-0c34-4b88-8a60-f9d459113f3c";

// Non-default hub_* values so gating (entitled vs unentitled) is actually
// observable — if the mock used the column defaults, a gating bug that leaked
// stored columns to an unentitled workspace would look identical to correct
// fail-closed behaviour.
const WORKSPACE_ROW = {
  id: "ws-1",
  name: "WS",
  logo_url: null,
  brand_color: "#111",
  hub_enabled: true,
  hub_surface_theme: "warm",
  hub_font_display: "sora",
  hub_font_body: "inter",
  hub_radius: "pill",
  hub_card_style: "outline",
  hub_logo_style: "wordmark",
  hub_logo_dark_url: "https://example.com/dark-logo.png",
  hub_hide_branding: true,
  hub_default_appearance: "dark",
};

const NEUTRAL_HUB_THEME = {
  customized: false,
  surface: "neutral",
  font_display: "fraunces",
  font_body: "instrument-sans",
  radius: "soft",
  card_style: "filled",
  logo_style: "round",
  logo_dark_url: null,
  hide_branding: false,
  default_appearance: "light",
};

function makeDb(
  tokenRow: unknown,
  clienteRow: { nome: string; foto_url?: string | null } = { nome: "Vanessa" },
  igRow: { profile_picture_url?: string | null } | null = null,
  access?: unknown,
  workspaceRow: Record<string, unknown> = WORKSPACE_ROW,
) {
  const tables: string[] = [];
  return {
    tables,
    from: (table: string) => (tables.push(table), {
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: tokenRow }) }),
          maybeSingle: async () => ({
            data:
              table === "workspaces" ? workspaceRow
              : table === "instagram_accounts" ? igRow
              : tokenRow,
          }),
          gt: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: tokenRow }) }),
            maybeSingle: async () => ({ data: tokenRow }),
          }),
          single: async () => ({ data: clienteRow }),
        }),
      }),
      // effective_plan_feature is reached through rpc, below
    }),
    rpc: async (fn: string) => hubAccessRpc(fn, access) ?? { data: true, error: null },
  };
}

// Discriminates by feature_key so feature_mensagens and
// feature_brand_customization can be granted/denied independently, mirroring
// how effectivePlanFeature actually calls the RPC.
function makeDbWithFeatureFlags(
  tokenRow: unknown,
  flags: Record<string, boolean>,
) {
  const db = makeDb(tokenRow);
  return {
    ...db,
    rpc: async (fn: string, params: Record<string, unknown>) => {
      const a = hubAccessRpc(fn);
      if (a) return a;
      const key = params.feature_key as string;
      return key in flags
        ? { data: flags[key], error: null }
        : { data: true, error: null };
    },
  };
}

function makeDbWithThrowingFeature(tokenRow: unknown, throwingKey: string) {
  const db = makeDb(tokenRow);
  return {
    ...db,
    rpc: async (fn: string, params: Record<string, unknown>) => {
      const a = hubAccessRpc(fn);
      if (a) return a;
      if (params.feature_key === throwingKey) {
        return { data: null, error: { message: "function does not exist" } };
      }
      return { data: true, error: null };
    },
  };
}

const req = () =>
  new Request(`https://x/?workspace=dk-marketing-medico&token=${TOKEN}`, { method: "GET" });

Deno.test("touchToken is called when the token resolves", async () => {
  const calls: string[] = [];
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => makeDb({ cliente_id: 15, conta_id: "ws-1", is_active: true }) as any,
    now: () => NOW,
    touchToken: async (t: string) => { calls.push(t); },
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  assertEquals(calls, [TOKEN]);
});

Deno.test("touchToken is NOT called when the token does not resolve", async () => {
  const calls: string[] = [];
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => makeDb(null) as any,
    now: () => NOW,
    touchToken: async (t: string) => { calls.push(t); },
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 404);
  assertEquals(calls, []);
});

Deno.test("a throwing touchToken must NOT break the client's portal", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => makeDb({ cliente_id: 15, conta_id: "ws-1", is_active: true }) as any,
    now: () => NOW,
    touchToken: async () => { throw new Error("renewal exploded"); },
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
});

Deno.test("post-auth lookups run alongside touchToken, not behind it", async () => {
  const db = makeDb({ cliente_id: 15, conta_id: "ws-1", is_active: true });
  // resolveHubToken's hub_workspace_paused check is RPC #1, its
  // feature_hub_portal check #2, hub_access_context #3; the six plan features
  // the bootstrap serves are #4-#9.
  let rpcCalls = 0;
  let allFeaturesStarted!: () => void;
  const featuresStarted = new Promise<void>((resolve) => (allFeaturesStarted = resolve));
  const rpc = db.rpc;
  db.rpc = async (fn: string) => {
    if (++rpcCalls === 9) allFeaturesStarted();
    return await rpc(fn);
  };

  let touchWaitedOut = false;
  let timer: number | undefined;
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => db as any,
    now: () => NOW,
    // Serial code would only start the feature RPCs after this resolves, so it
    // would sit out the full timeout.
    touchSession: async () => {},
    touchToken: () =>
      Promise.race([
        featuresStarted,
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            touchWaitedOut = true;
            resolve();
          }, 500);
        }),
      ]),
    rateLimit: async () => true,
  });

  const res = await handler(req());
  clearTimeout(timer);
  assertEquals(res.status, 200);
  assertEquals(touchWaitedOut, false);
  assertEquals(rpcCalls, 9);
});

Deno.test("feature_mensagens reflects the effective_plan_feature RPC result", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => makeDb({ cliente_id: 15, conta_id: "ws-1", is_active: true }) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  const body = await res.json();
  assertEquals(body.feature_mensagens, true);
});

Deno.test("feature_agenda reflects the effective_plan_feature RPC result", async () => {
  const make = (flags: Record<string, boolean>) =>
    createHubBootstrapHandler({
      buildCorsHeaders: cors,
      createDb: () =>
        makeDbWithFeatureFlags({ cliente_id: 15, conta_id: "ws-1", is_active: true }, flags) as any,
      now: () => NOW,
      touchToken: async () => {},
    touchSession: async () => {},
      rateLimit: async () => true,
    });
  const on = await (await make({ feature_agenda: true, feature_mensagens: false })(req())).json();
  assertEquals(on.feature_agenda, true);
  // Resolvida independentemente das demais.
  assertEquals(on.feature_mensagens, false);
  const off = await (await make({ feature_agenda: false })(req())).json();
  assertEquals(off.feature_agenda, false);
});

Deno.test("feature_agenda is false and does NOT break the response when its RPC errors", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithThrowingFeature(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        "feature_agenda",
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.feature_agenda, false);
  assertEquals(body.feature_mensagens, true);
});

Deno.test("feature_hub_pauta reflects the effective_plan_feature RPC result", async () => {
  const make = (flags: Record<string, boolean>) =>
    createHubBootstrapHandler({
      buildCorsHeaders: cors,
      createDb: () =>
        makeDbWithFeatureFlags({ cliente_id: 15, conta_id: "ws-1", is_active: true }, flags) as any,
      now: () => NOW,
      touchToken: async () => {},
    touchSession: async () => {},
      rateLimit: async () => true,
    });
  const on = await (await make({ feature_hub_pauta: true, feature_mensagens: false })(req())).json();
  assertEquals(on.feature_hub_pauta, true);
  assertEquals(on.feature_mensagens, false);
  const off = await (await make({ feature_hub_pauta: false })(req())).json();
  assertEquals(off.feature_hub_pauta, false);
});

Deno.test("feature_hub_pauta is false and does NOT break the response when its RPC errors", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithThrowingFeature(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        "feature_hub_pauta",
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.feature_hub_pauta, false);
  assertEquals(body.feature_mensagens, true);
});

Deno.test("returns feature_linha_editorial from effectivePlanFeature, false on error", async () => {
  const make = (flags: Record<string, boolean>) =>
    createHubBootstrapHandler({
      buildCorsHeaders: cors,
      createDb: () =>
        makeDbWithFeatureFlags({ cliente_id: 15, conta_id: "ws-1", is_active: true }, flags) as any,
      now: () => NOW,
      touchToken: async () => {},
    touchSession: async () => {},
      rateLimit: async () => true,
    });
  const on = await (await make({ feature_linha_editorial: true, feature_mensagens: false })(req())).json();
  assertEquals(on.feature_linha_editorial, true);
  assertEquals(on.feature_mensagens, false);
  const off = await (await make({ feature_linha_editorial: false })(req())).json();
  assertEquals(off.feature_linha_editorial, false);

  const broken = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithThrowingFeature(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        "feature_linha_editorial",
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await broken(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.feature_linha_editorial, false);
  assertEquals(body.feature_mensagens, true);
});

Deno.test("feature_briefing_audio reflects the effective_plan_feature RPC result", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithFeatureFlags(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { feature_briefing_audio: true, feature_mensagens: false },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const body = await (await handler(req())).json();
  assertEquals(body.feature_briefing_audio, true);
  // Resolvida independentemente da de mensagens.
  assertEquals(body.feature_mensagens, false);
});

Deno.test("feature_briefing_audio is false when the plan lacks it, and when its RPC errors", async () => {
  const off = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithFeatureFlags(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { feature_briefing_audio: false },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  assertEquals((await (await off(req())).json()).feature_briefing_audio, false);

  // Fail closed: um erro só nessa RPC não pode derrubar o portal.
  const broken = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithThrowingFeature(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        "feature_briefing_audio",
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await broken(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.feature_briefing_audio, false);
  assertEquals(body.feature_mensagens, true);
});

Deno.test("feature_mensagens defaults to false and does NOT break the response when the RPC errors", async () => {
  function makeDbWithFailingRpc(tokenRow: unknown) {
    const db = makeDb(tokenRow);
    // Only the feature_mensagens lookup fails — feature_hub_portal (checked earlier,
    // inside resolveHubToken) must keep succeeding so the token resolves and this test
    // actually reaches the code path it's meant to exercise.
    return {
      ...db,
      rpc: async (fn: string, params: Record<string, unknown>) =>
        hubAccessRpc(fn) ??
          (params.feature_key === "feature_mensagens"
            ? { data: null, error: { message: "function does not exist" } }
            : { data: true, error: null }),
    };
  }
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => makeDbWithFailingRpc({ cliente_id: 15, conta_id: "ws-1", is_active: true }) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.feature_mensagens, false);
});

// --- hub_theme (feature_brand_customization gate) ---------------------------------------

Deno.test("hub_theme reflects the workspace's stored columns when feature_brand_customization is entitled", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithFeatureFlags(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { feature_brand_customization: true },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.hub_theme, {
    customized: true,
    surface: "warm",
    font_display: "sora",
    font_body: "inter",
    radius: "pill",
    card_style: "outline",
    logo_style: "wordmark",
    logo_dark_url: "https://example.com/dark-logo.png",
    hide_branding: true,
    default_appearance: "dark",
  });
});

Deno.test("hub_theme falls back to neutral defaults (hide_branding: false) when feature_brand_customization is NOT entitled, even though the row says hide_branding true", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithFeatureFlags(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { feature_brand_customization: false },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.hub_theme, NEUTRAL_HUB_THEME);
});

Deno.test("hub_theme falls back to neutral defaults (fail closed) when the feature_brand_customization RPC throws", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithThrowingFeature(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        "feature_brand_customization",
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.hub_theme, NEUTRAL_HUB_THEME);
});

Deno.test("feature_mensagens and feature_brand_customization are resolved independently, and existing top-level fields are unchanged by hub_theme", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDbWithFeatureFlags(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { feature_brand_customization: true, feature_mensagens: false },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  assertEquals(res.status, 200);
  const body = await res.json();

  // feature_brand_customization: true, feature_mensagens: false — proves the two
  // flags are resolved independently, not from a single shared toggle.
  assertEquals(body.feature_mensagens, false);
  assertEquals(body.hub_theme.customized, true);

  // Every existing field, byte-identical — deployed frontends must not notice.
  assertEquals(body.workspace, { name: "WS", logo_url: null, brand_color: "#111" });
  assertEquals(body.cliente_nome, "Vanessa");
  assertEquals(body.cliente_foto_url, null);
  assertEquals(body.is_active, true);
  assertEquals(body.cliente_id, 15);
});

// --- cliente_foto_url precedence ------------------------------------------

Deno.test("cliente_foto_url uses the manual foto_url when set, ignoring a connected Instagram account", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDb(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { nome: "Vanessa", foto_url: "https://cdn.mesaas.com/avatars/clientes/15/foto.png" },
        { profile_picture_url: "https://scontent.cdninstagram.com/ig.jpg" },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  const body = await res.json();
  assertEquals(body.cliente_foto_url, "https://cdn.mesaas.com/avatars/clientes/15/foto.png");
});

Deno.test("cliente_foto_url falls back to the Instagram avatar when no manual photo is set", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDb(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { nome: "Vanessa", foto_url: null },
        { profile_picture_url: "https://scontent.cdninstagram.com/ig.jpg" },
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  const body = await res.json();
  assertEquals(body.cliente_foto_url, "https://scontent.cdninstagram.com/ig.jpg");
});

Deno.test("cliente_foto_url is null when neither a manual photo nor a connected Instagram account exists", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDb(
        { cliente_id: 15, conta_id: "ws-1", is_active: true },
        { nome: "Vanessa", foto_url: null },
        null,
      ) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const res = await handler(req());
  const body = await res.json();
  assertEquals(body.cliente_foto_url, null);
});

// --- client login (hub_access_context) -------------------------------------------------

const GATED_TOKEN_ROW = { cliente_id: 15, conta_id: "ws-1", is_active: true };
const PERSON = { id: "person-uuid", nome: "Ana", email: "ana@example.com" };
const GATED_THEME = {
  customized: true,
  surface: "warm",
  font_display: "sora",
  font_body: "inter",
  radius: "pill",
  card_style: "outline",
  logo_style: "wordmark",
  logo_dark_url: "https://example.com/dark-logo.png",
  hide_branding: true,
  default_appearance: "dark",
};

function loginHandler(
  db: ReturnType<typeof makeDb>,
  touches: { token: string[]; session: string[] },
) {
  return createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => db as any,
    now: () => NOW,
    touchToken: async (t: string) => { touches.token.push(t); },
    touchSession: async (h: string) => { touches.session.push(h); },
    rateLimit: async () => true,
  });
}

Deno.test("gated link without session -> 401 login_required carrying nothing about the client", async () => {
  const db = makeDb(GATED_TOKEN_ROW, { nome: "Vanessa", foto_url: "https://x/foto.png" }, null, {
    require_login: true,
    person: null,
  });
  const touches = { token: [] as string[], session: [] as string[] };
  const res = await loginHandler(db, touches)(req());
  assertEquals(res.status, 401);
  const body = await res.json();
  assertEquals(body.code, "login_required");
  assertEquals(body.error, "Login necessário.");
  assertEquals(body.login.workspace, { name: "WS", logo_url: null, brand_color: "#111", language: "pt" });
  assertEquals(body.login.hub_theme, GATED_THEME);
  const text = JSON.stringify(body);
  assert(!text.includes("Vanessa"));
  assert(!text.includes("cliente_"));
  assert(!text.includes("foto"));
  assertEquals(touches.token, []);
  assertEquals(touches.session, []);
  assert(!db.tables.includes("clientes"), "clientes must not be queried before access is granted");
});

Deno.test("paused workspace -> 403 hub_paused with the agency name, nothing about the client, session kept", async () => {
  const db = makeDb(GATED_TOKEN_ROW, { nome: "Vanessa" }, null, { require_login: true, person: PERSON });
  const base = db.rpc;
  const rpcs: string[] = [];
  db.rpc = async (fn: string) => {
    rpcs.push(fn);
    return fn === "hub_workspace_paused" ? { data: true, error: null } : await base(fn);
  };
  let limited = 0;
  const touches = { token: [] as string[], session: [] as string[] };
  const tracked: string[] = [];
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => db as any,
    now: () => NOW,
    touchToken: async (t: string) => { touches.token.push(t); },
    touchSession: async (h: string) => { touches.session.push(h); },
    rateLimit: async () => { limited++; return true; },
    trackPaused: (contaId: string) => { tracked.push(contaId); },
  });
  const res = await handler(
    new Request(`https://x/?workspace=dk-marketing-medico&token=${TOKEN}`, {
      method: "GET",
      headers: { "x-hub-session": "live-session" },
    }),
  );
  assertEquals(res.status, 403);
  assertEquals(await res.json(), { error: "Portal pausado.", code: "hub_paused", agency_name: "WS" });
  assertEquals(rpcs, ["hub_workspace_paused"]);
  assertEquals(limited, 0);
  assertEquals(touches, { token: [], session: [] });
  assert(!db.tables.includes("clientes"));
  // The name came from the slug lookup: no second workspaces read.
  assertEquals(db.tables.filter((t) => t === "workspaces").length, 1);
  // hub_paused_viewed: keyed on the workspace only.
  assertEquals(tracked, ["ws-1"]);
});

Deno.test("hub_paused_viewed: a throwing tracker never breaks the paused answer; invalid links are not tracked", async () => {
  const pausedDb = makeDb(GATED_TOKEN_ROW);
  const base = pausedDb.rpc;
  pausedDb.rpc = async (fn: string) =>
    fn === "hub_workspace_paused" ? { data: true, error: null } : await base(fn);
  const throwing = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => pausedDb as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
    trackPaused: () => { throw new Error("posthog down"); },
  });
  assertEquals((await throwing(req())).status, 403);

  const tracked: string[] = [];
  const invalid = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => makeDb(null) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
    trackPaused: (contaId: string) => { tracked.push(contaId); },
  });
  assertEquals((await invalid(req())).status, 404);
  assertEquals(tracked, []);
});

Deno.test("gated link in an unentitled workspace -> login hub_theme is NEUTRAL_HUB_THEME", async () => {
  const db = {
    ...makeDb(GATED_TOKEN_ROW, undefined, null, { require_login: true, person: null }),
  };
  const base = db.rpc;
  db.rpc = async (fn: string, params?: any) =>
    params?.feature_key === "feature_brand_customization"
      ? { data: false, error: null }
      : await base(fn);
  const res = await loginHandler(db, { token: [], session: [] })(req());
  assertEquals(res.status, 401);
  assertEquals((await res.json()).login.hub_theme, NEUTRAL_HUB_THEME);
});

Deno.test("valid session -> 200 with person { nome, email } (no id) and touchSession with the hash", async () => {
  const session = "session-token-abc";
  const db = makeDb(GATED_TOKEN_ROW, undefined, null, { require_login: true, person: PERSON });
  const touches = { token: [] as string[], session: [] as string[] };
  const r = new Request(`https://x/?workspace=dk-marketing-medico&token=${TOKEN}`, {
    method: "GET",
    headers: { "x-hub-session": session },
  });
  const res = await loginHandler(db, touches)(r);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.person, { nome: "Ana", email: "ana@example.com" });
  assertEquals(body.require_login, true);
  assertEquals(touches.token, [TOKEN]);
  assertEquals(touches.session, [await sha256Hex(session)]);
});

Deno.test("open link -> 200 with person null, require_login false, touchSession not called", async () => {
  const db = makeDb(GATED_TOKEN_ROW);
  const touches = { token: [] as string[], session: [] as string[] };
  const res = await loginHandler(db, touches)(req());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.person, null);
  assertEquals(body.require_login, false);
  assertEquals(touches.session, []);
});

Deno.test("a throwing touchSession must NOT break the portal", async () => {
  const db = makeDb(GATED_TOKEN_ROW, undefined, null, { require_login: false, person: PERSON });
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () => db as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => { throw new Error("boom"); },
    rateLimit: async () => true,
  });
  const r = new Request(`https://x/?workspace=w&token=${TOKEN}`, { headers: { "x-hub-session": "s" } });
  assertEquals((await handler(r)).status, 200);
});

Deno.test("access read failure -> 500 with a generic body", async () => {
  const db = makeDb(GATED_TOKEN_ROW);
  db.rpc = async (fn: string) =>
    fn === "hub_access_context"
      ? { data: null, error: { message: "boom detail" } } as any
      : { data: fn !== "hub_workspace_paused", error: null };
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await loginHandler(db, { token: [], session: [] })(req());
    assertEquals(res.status, 500);
    assertEquals(await res.json(), { error: "Erro interno." });
  } finally {
    console.error = orig;
  }
});

// --- makeTouchToken (the real factory wired in index.ts) -------------------------------
//
// The tests above inject a synthetic `touchToken` mock straight into `handler.ts`, so they
// never exercise the actual hang guard. These tests build a fake PostgREST-style builder
// that mimics how `abortSignal()` behaves for real: the request "hangs" (never settles on
// its own) until the bound AbortSignal fires, at which point it rejects — exactly what
// supabase-js does when a signal aborts a real in-flight fetch.

/** A `.rpc()` result that never resolves by itself. Only rejects once the AbortSignal
 *  passed to `.abortSignal()` actually fires, simulating a hung PostgREST request that
 *  gets cancelled. `capture.signal` lets a test inspect the exact signal that was bound. */
function makeHangingBuilder(capture: { signal?: AbortSignal }) {
  let rejectFn: ((reason?: unknown) => void) | undefined;
  const builder = {
    abortSignal(signal: AbortSignal) {
      capture.signal = signal;
      signal.addEventListener("abort", () => {
        rejectFn?.(new DOMException("The operation was aborted.", "AbortError"));
      });
      return builder;
    },
    then(resolve: (v: unknown) => void, reject: (reason?: unknown) => void) {
      rejectFn = reject;
      // Deliberately never calls resolve — this is the "hung request" being simulated.
    },
  };
  return builder;
}

Deno.test("makeTouchToken resolves within the timeout even when the RPC never settles (hang guard)", async () => {
  const capture: { signal?: AbortSignal } = {};
  const touchToken = makeTouchToken(
    () => ({ rpc: () => makeHangingBuilder(capture) as any }),
    50,
  );

  const start = performance.now();
  await touchToken("some-token"); // must neither hang nor throw
  const elapsed = performance.now() - start;

  assert(elapsed < 1000, `expected makeTouchToken to resolve well under 1s, took ${elapsed}ms`);
});

Deno.test("makeTouchToken actually applies an AbortSignal that fires by the deadline", async () => {
  const capture: { signal?: AbortSignal } = {};
  const touchToken = makeTouchToken(
    () => ({ rpc: () => makeHangingBuilder(capture) as any }),
    30,
  );

  await touchToken("some-token");

  assertInstanceOf(capture.signal, AbortSignal);
  assert(capture.signal!.aborted, "expected the bound AbortSignal to have fired by the deadline");
});

// This models the abort/cancel path specifically: a bound AbortSignal firing
// on a hung request rejects the underlying fetch (see makeHangingBuilder
// above). makeTouchToken must tolerate that without throwing.
Deno.test("makeTouchToken swallows a rejecting RPC without throwing", async () => {
  const touchToken = makeTouchToken(() => ({
    rpc: () => ({
      abortSignal: () => Promise.reject(new Error("rpc exploded")),
    }),
  }));

  await touchToken("some-token"); // must not throw
});

// --- faithful postgrest-js failure model ------------------------------------------------
//
// Real postgrest-js has `shouldThrowOnError = false` by default: a query/RPC error
// RESOLVES with `{ data: null, error }` — it does NOT reject. A fake builder that only
// simulates failure via rejection (above) models a failure mode that can't happen in
// production and misses the one that does: a missing function, a revoked grant, or a
// renamed RPC all surface as a *resolved* `{ error }`, not a thrown/rejected promise.
//
// This builder is faithful to that: `.abortSignal()` returns a thenable that RESOLVES
// with `{ data: null, error }`, exactly like a real supabase-js RPC call that failed.
function makeErrorResolvingBuilder(error: { message: string; code?: string }) {
  const builder = {
    abortSignal(_signal: AbortSignal) {
      return builder;
    },
    then(resolve: (v: { data: null; error: typeof error }) => void) {
      resolve({ data: null, error });
    },
  };
  return builder;
}

Deno.test("makeTouchToken never throws AND logs when the RPC resolves with a postgrest-style error", async () => {
  const originalConsoleError = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };

  try {
    const touchToken = makeTouchToken(() => ({
      rpc: () =>
        makeErrorResolvingBuilder({
          message: 'function hub_token_touch(p_token => text) does not exist',
          code: "PGRST202",
        }) as any,
    }));

    await touchToken("super-secret-token-value"); // must not throw

    assert(calls.length > 0, "expected the RPC error to be logged for diagnosis — a silent failure is the bug this test guards against");

    const loggedText = calls.map((args) => args.map(String).join(" ")).join(" | ");
    assert(loggedText.includes("hub_token_touch"), "expected the log to mention the failing RPC for diagnosis");
    assert(!loggedText.includes("super-secret-token-value"), "the bearer token value must NEVER be logged");
  } finally {
    console.error = originalConsoleError;
  }
});

Deno.test("bootstrap returns language for an en workspace", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders: cors,
    createDb: () =>
      makeDb({ cliente_id: 15, conta_id: "ws-1", is_active: true }, undefined, null, undefined,
        { ...WORKSPACE_ROW, language: "en" }) as any,
    now: () => NOW,
    touchToken: async () => {},
    touchSession: async () => {},
    rateLimit: async () => true,
  });
  const body = await (await handler(req())).json();
  assertEquals(body.language, "en");
});

Deno.test("login_required payload carries language", async () => {
  const db = makeDb(GATED_TOKEN_ROW, undefined, null, { require_login: true, person: null },
    { ...WORKSPACE_ROW, language: "en" });
  const res = await loginHandler(db, { token: [], session: [] })(req());
  assertEquals(res.status, 401);
  const body = await res.json();
  assertEquals(body.login.workspace.language, "en");
});

Deno.test("missing or unknown language value -> 'pt'", async () => {
  for (const language of [undefined, null, "fr"]) {
    const handler = createHubBootstrapHandler({
      buildCorsHeaders: cors,
      createDb: () =>
        makeDb({ cliente_id: 15, conta_id: "ws-1", is_active: true }, undefined, null, undefined,
          { ...WORKSPACE_ROW, language }) as any,
      now: () => NOW,
      touchToken: async () => {},
      touchSession: async () => {},
      rateLimit: async () => true,
    });
    const body = await (await handler(req())).json();
    assertEquals(body.language, "pt");
  }
});

// --- viewer (staff access to the Hub) -------------------------------------------------

const STAFF_SESSION = "staff-session-token";
const staffReq = () =>
  new Request(`https://x/?workspace=dk-marketing-medico&token=${TOKEN}`, {
    method: "GET",
    headers: { "x-hub-session": STAFF_SESSION },
  });

Deno.test("bootstrap as staff: viewer staff with the name, person null, touchToken not called, touchSession called", async () => {
  const db = makeDb(GATED_TOKEN_ROW, { nome: "Vanessa" }, null, {
    require_login: true,
    person: null,
    staff: { user_id: "user-uuid-secret", nome: "Bia" },
    staff_denied: false,
  });
  const touches = { token: [] as string[], session: [] as string[] };
  const res = await loginHandler(db, touches)(staffReq());
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.viewer, { kind: "staff", nome: "Bia" });
  assertEquals(body.person, null);
  assertEquals(body.cliente_nome, "Vanessa");
  assert(!JSON.stringify(body).includes("user-uuid-secret"), "the user id never reaches the wire");
  assertEquals(touches.token, [], "a staff view is not the client's visit");
  assertEquals(touches.session, [await sha256Hex(STAFF_SESSION)]);
});

Deno.test("bootstrap as a client person and as no session: viewer client, touchToken called as before", async () => {
  const personDb = makeDb(GATED_TOKEN_ROW, { nome: "Vanessa" }, null, {
    require_login: true,
    person: PERSON,
    staff: null,
    staff_denied: false,
  });
  const t1 = { token: [] as string[], session: [] as string[] };
  const r1 = await loginHandler(personDb, t1)(staffReq());
  assertEquals(r1.status, 200);
  const b1 = await r1.json();
  assertEquals(b1.viewer, { kind: "client" });
  assertEquals(b1.person, { nome: "Ana", email: "ana@example.com" });
  assertEquals(t1.token, [TOKEN]);
  assertEquals(t1.session, [await sha256Hex(STAFF_SESSION)]);

  const anonDb = makeDb(GATED_TOKEN_ROW, { nome: "Vanessa" });
  const t2 = { token: [] as string[], session: [] as string[] };
  const r2 = await loginHandler(anonDb, t2)(req());
  assertEquals(r2.status, 200);
  const b2 = await r2.json();
  assertEquals(b2.viewer, { kind: "client" });
  assertEquals(b2.person, null);
  assertEquals(t2.token, [TOKEN]);
  assertEquals(t2.session, []);
});
