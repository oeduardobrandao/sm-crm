// rewind edge function: switch, auth, role and client-access rules (spec decisions 4-6).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createSupabaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import { createRewindHandler, type RewindHandlerDeps } from "../rewind/handler.ts";
import { loadWorkspaceInput } from "../rewind/load.ts";
import { allClientsScope, type ClientScope } from "../_shared/client-scope.ts";
import type { ClienteInput, PostRow, WorkspaceInput } from "../_shared/rewind/inputs.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const RID = "33333333-3333-4333-8333-333333333333";
const SWITCH_ON = { data: { value: { enabled: true, year: 2026 } }, error: null };
const DEC_4 = new Date("2026-12-04T12:00:00Z");

const cors = () => ({ "Access-Control-Allow-Origin": "https://app.test" });
const restricted = (ids: number[]): ClientScope => ({ all: false, ids: new Set(ids), membroIds: new Set() });

function posts(n: number): PostRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    tipo: "reels",
    status: "postado",
    published_at: new Date(Date.UTC(2026, 0, 5 + i * 7, 15)).toISOString(),
    scheduled_at: null,
    cliente_id: 5,
    responsavel_id: null,
  }));
}
function common(n: number) {
  return {
    year: 2026,
    generatedAt: DEC_4.toISOString(),
    dataThrough: "2026-12-03",
    subjectCreatedAt: "2025-01-01T12:00:00Z",
    posts: posts(n),
    igMedia: [],
    tiktok: [],
    followers: [],
    youtube: [],
    approvals: [],
    statusEvents: [],
    horizons: { postEventsSince: null, approvalsSince: null },
  };
}
const clienteInput = (n = 20): ClienteInput => ({
  ...common(n),
  cliente: { nome: "Clínica", sigla: "CL", foto_url: null },
  agency: { name: "Aurora", brand_color: null, logo_url: null },
  gbp: { metrics: [], ratings: [], reviews: [] },
});
const workspaceInput = (n = 20): WorkspaceInput => ({
  ...common(n),
  workspace: { name: "Aurora", brand_color: null, logo_url: null },
  clientes: [{ id: 5, nome: "Clínica", status: "ativo", created_at: "2025-01-01T12:00:00Z" }],
  members: [{ id: 1, nome: "Marina" }, { id: 2, nome: "Rafa" }],
  tasks: [],
  stepOwners: [],
});

const workspaceSnapshot = {
  v: 1,
  scope: "workspace",
  year: 2026,
  generated_at: "x",
  data_through: "2026-12-03",
  subject: { name: "Aurora", initials: "AU" },
  posts: { total: 20 },
  team: [{ name: "Marina", posts: 10 }, { name: "Rafa", posts: 10 }],
  portfolio: { active: 1, new_in_year: 0, over_6_months: 1 },
};
const workspaceRow = (over: Record<string, unknown> = {}) => ({
  id: RID,
  conta_id: WS,
  scope: "workspace",
  cliente_id: null,
  year: 2026,
  data_snapshot: workspaceSnapshot,
  hidden_slides: [],
  generated_at: "2026-12-04T12:00:00Z",
  published_snapshot: null,
  published_hidden_slides: null,
  published_at: null,
  ...over,
});
const clienteRow = (over: Record<string, unknown> = {}) => workspaceRow({
  scope: "cliente",
  cliente_id: 5,
  data_snapshot: { ...workspaceSnapshot, scope: "cliente", team: undefined, portfolio: undefined },
  ...over,
});

interface Setup {
  role?: string;
  scope?: ClientScope;
  switchOn?: boolean;
  /** Raw `platform_settings.rewind_enabled` value; overrides switchOn. */
  switchValue?: unknown;
  noAuth?: boolean;
  member?: boolean;
  hub?: boolean;
  /** False: the "opened" audit budget is spent. */
  openedBudget?: boolean;
  now?: Date;
  inputs?: { cliente?: ClienteInput; workspace?: WorkspaceInput };
}

function setup(s: Setup = {}) {
  const db = createSupabaseQueryMock();
  db.queue(
    "platform_settings",
    "select",
    s.switchValue !== undefined
      ? { data: { value: s.switchValue }, error: null }
      : s.switchOn === false
      ? { data: { value: { enabled: false, year: 2026 } }, error: null }
      : SWITCH_ON,
  );
  if (!s.noAuth) db.withAuth({ id: USER });
  db.queue("profiles", "select", { data: { active_workspace_id: WS }, error: null });
  db.queue("workspace_members", "select", { data: s.member === false ? null : { role: s.role ?? "owner" }, error: null });
  const loaded: string[] = [];
  const deps: RewindHandlerDeps = {
    buildCorsHeaders: cors,
    createDb: () => db as never,
    now: () => s.now ?? DEC_4,
    loadClienteInput: () => {
      loaded.push("cliente");
      return Promise.resolve(s.inputs?.cliente ?? clienteInput());
    },
    loadWorkspaceInput: () => {
      loaded.push("workspace");
      return Promise.resolve(s.inputs?.workspace ?? workspaceInput());
    },
    rateLimit: (_db, key) => Promise.resolve(key.startsWith("rewind-opened:") ? s.openedBudget ?? true : true),
    planFeature: () => Promise.resolve(s.hub ?? true),
    loadClientScope: () => Promise.resolve(s.scope ?? allClientsScope()),
  };
  return { db, handler: createRewindHandler(deps), loaded };
}

const req = (method: string, path: string, body?: unknown, auth = true) =>
  new Request(`https://x.supabase.co/functions/v1/rewind${path}`, {
    method,
    headers: { ...(auth ? { Authorization: "Bearer jwt" } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const body = async (r: Response) => await r.json();

// ---- switch, auth --------------------------------------------------------------------------

for (const [method, path] of [["GET", ""], ["POST", "/generate"], ["GET", `/${RID}`], ["PATCH", `/${RID}`], ["POST", `/${RID}/publish`], ["POST", `/${RID}/unpublish`]]) {
  Deno.test(`rewind: ${method} ${path || "/"} answers rewind_disabled while the switch is off, before auth`, async () => {
    const { db, handler } = setup({ switchOn: false, noAuth: true });
    const res = await handler(req(method, path, method === "GET" ? undefined : {}, false));
    assertEquals(res.status, 404);
    assertEquals(await body(res), { error: "rewind_disabled" });
    assertEquals(db.calls.filter((c) => c.table !== "platform_settings").length, 0);
  });
}

Deno.test("rewind: a switch without a year is off", async () => {
  const { db, handler } = setup();
  db.reset();
  db.queue("platform_settings", "select", { data: { value: { enabled: true } }, error: null });
  assertEquals((await handler(req("GET", ""))).status, 404);
});

Deno.test("rewind: OPTIONS answers CORS with PATCH before the switch", async () => {
  const { db, handler } = setup({ switchOn: false });
  const res = await handler(req("OPTIONS", ""));
  assertEquals(res.status, 200);
  assert(res.headers.get("Access-Control-Allow-Methods")!.includes("PATCH"));
  assertEquals(db.calls.length, 0);
});

Deno.test("rewind: no JWT is 401, a non-member 403", async () => {
  assertEquals((await setup().handler(req("GET", "", undefined, false))).status, 401);
  assertEquals((await setup({ member: false }).handler(req("GET", ""))).status, 403);
});

// ---- pilot gate (pilot_contas) -------------------------------------------------------------

const OTHER_WS = "99999999-9999-4999-8999-999999999999";
const listOk = (db: ReturnType<typeof createSupabaseQueryMock>) => db.queue("rewinds", "select", { data: [], error: null });

Deno.test("rewind pilot: a pilot workspace is on while the switch is off globally", async () => {
  const { db, handler } = setup({ switchValue: { enabled: false, year: 2026, pilot_contas: [WS.toUpperCase()] } });
  listOk(db);
  const res = await handler(req("GET", ""));
  assertEquals(res.status, 200);
  assertEquals((await body(res)).year, 2026);
});

Deno.test("rewind pilot: a workspace outside the list answers rewind_disabled, with the same bytes", async () => {
  const off = await setup({ switchOn: false }).handler(req("GET", ""));
  const { db, handler } = setup({ switchValue: { enabled: false, year: 2026, pilot_contas: [OTHER_WS] } });
  const res = await handler(req("GET", ""));
  assertEquals(res.status, 404);
  assertEquals(await res.text(), await off.text());
  assertEquals(db.calls.filter((c) => c.table === "rewinds").length, 0);
});

Deno.test("rewind pilot: with a pilot but no release, auth and membership failures look like the switch being off", async () => {
  const v = { enabled: false, year: 2026, pilot_contas: [OTHER_WS] };
  for (const res of [
    await setup({ switchValue: v }).handler(req("GET", "", undefined, false)),
    await setup({ switchValue: v, member: false }).handler(req("GET", "")),
  ]) {
    assertEquals(res.status, 404);
    assertEquals(await body(res), { error: "rewind_disabled" });
  }
});

Deno.test("rewind pilot: released (enabled true) ignores the list", async () => {
  const { db, handler } = setup({ switchValue: { enabled: true, year: 2026, pilot_contas: [OTHER_WS] } });
  listOk(db);
  assertEquals((await handler(req("GET", ""))).status, 200);
  // and released keeps the usual auth codes
  assertEquals((await setup({ switchValue: { enabled: true, year: 2026, pilot_contas: [] } }).handler(req("GET", "", undefined, false))).status, 401);
});

Deno.test("rewind pilot: a malformed list is empty", async () => {
  for (const pilot of ["11111111-1111-4111-8111-111111111111", { a: WS }, [42, null, "not-a-uuid"], null]) {
    const { db, handler } = setup({ switchValue: { enabled: false, year: 2026, pilot_contas: pilot } });
    const res = await handler(req("GET", "", undefined, false));
    assertEquals(res.status, 404);
    assertEquals(await body(res), { error: "rewind_disabled" });
    // nothing can be on, so the answer comes before any auth work
    assertEquals(db.calls.filter((c) => c.table !== "platform_settings").length, 0);
  }
});

Deno.test("rewind pilot: a pilot without a year is off", async () => {
  const res = await setup({ switchValue: { enabled: false, pilot_contas: [WS] } }).handler(req("GET", ""));
  assertEquals(res.status, 404);
});

// ---- list ----------------------------------------------------------------------------------

Deno.test("rewind list: agency row hidden from agents and restricted admins, client rows by scope", async () => {
  const rows = [workspaceRow(), clienteRow(), clienteRow({ id: "44444444-4444-4444-8444-444444444444", cliente_id: 6 })];
  for (const [role, scope, expected] of [
    ["owner", allClientsScope(), 3],
    ["admin", allClientsScope(), 3],
    ["admin", restricted([5]), 1],
    ["agent", allClientsScope(), 2],
    ["agent", restricted([6]), 1],
  ] as const) {
    const { db, handler } = setup({ role, scope });
    db.queue("rewinds", "select", { data: rows, error: null });
    db.queue("clientes", "select", { data: [{ id: 5, nome: "Clínica" }, { id: 6, nome: "Padaria" }], error: null });
    const res = await handler(req("GET", ""));
    const b = await body(res);
    assertEquals(res.status, 200);
    assertEquals(b.year, 2026);
    assertEquals(b.rewinds.length, expected, `${role} ${scope.all ? "todos" : "atribuidos"}`);
    assertEquals("snapshot" in b.rewinds[0], false, "the list never carries snapshots");
  }
});

// ---- read ----------------------------------------------------------------------------------

Deno.test("rewind read: owner gets team and portfolio; admin loses portfolio", async () => {
  const owner = setup({ role: "owner" });
  owner.db.queue("rewinds", "select", { data: workspaceRow(), error: null });
  const ob = await body(await owner.handler(req("GET", `/${RID}`)));
  assert(ob.rewind.snapshot.portfolio && ob.rewind.snapshot.team);

  const admin = setup({ role: "admin" });
  admin.db.queue("rewinds", "select", { data: workspaceRow(), error: null });
  const ab = await body(await admin.handler(req("GET", `/${RID}`)));
  assertEquals("portfolio" in ab.rewind.snapshot, false);
  assert(ab.rewind.snapshot.team);
});

Deno.test("rewind read: the agency rewind is not found for an agent or a restricted admin", async () => {
  for (const s of [{ role: "agent" }, { role: "admin", scope: restricted([5]) }]) {
    const { db, handler } = setup(s);
    db.queue("rewinds", "select", { data: workspaceRow(), error: null });
    const res = await handler(req("GET", `/${RID}`));
    assertEquals(res.status, 404);
    assertEquals(await body(res), { error: "not_found" });
  }
});

Deno.test("rewind read: a client rewind outside the caller's clients is not found", async () => {
  const { db, handler } = setup({ role: "agent", scope: restricted([6]) });
  db.queue("rewinds", "select", { data: clienteRow(), error: null });
  assertEquals((await handler(req("GET", `/${RID}`))).status, 404);
});

Deno.test("rewind read: a malformed id is not found without a query", async () => {
  const { db, handler } = setup();
  assertEquals((await handler(req("GET", "/not-a-uuid"))).status, 404);
  assertEquals(db.calls.filter((c) => c.table === "rewinds").length, 0);
});

// ---- generate ------------------------------------------------------------------------------

Deno.test("rewind generate: agency rewind for the owner upserts the computed snapshot", async () => {
  const { db, handler, loaded } = setup();
  db.queueRpc("rewind_upsert", { data: workspaceRow(), error: null });
  const res = await handler(req("POST", "/generate", { scope: "workspace" }));
  assertEquals(res.status, 200);
  assertEquals(loaded, ["workspace"]);
  const call = db.calls.find((c) => c.table === "rpc:rewind_upsert")!;
  const p = call.payload as Record<string, unknown>;
  assertEquals(p.p_conta, WS);
  assertEquals(p.p_scope, "workspace");
  assertEquals(p.p_cliente, null);
  assertEquals(p.p_year, 2026);
  assertEquals((p.p_snapshot as { data_through: string }).data_through, "2026-12-03");
  assertEquals(p.p_user, USER);
  const audit = db.calls.find((c) => c.table === "audit_log" && c.operation === "insert")!;
  assertEquals(audit.payload, {
    conta_id: WS,
    actor_user_id: USER,
    action: "rewind_generated",
    resource_type: "rewind",
    resource_id: RID,
    metadata: { scope: "workspace", cliente_id: null, cliente_nome: null, year: 2026 },
  });
});

// ---- opened (audit only) -------------------------------------------------------------------

const audits = (db: { calls: { table: string; operation: string; payload?: unknown }[] }) =>
  db.calls.filter((c) => c.table === "audit_log" && c.operation === "insert").map((c) => c.payload as Record<string, unknown>);

Deno.test("rewind opened: writes one audit entry with the client name and answers ok", async () => {
  const { db, handler } = setup({ role: "agent", scope: restricted([5]) });
  db.queue("rewinds", "select", { data: clienteRow(), error: null });
  db.queue("clientes", "select", { data: { nome: "Clínica" }, error: null });
  const res = await handler(req("POST", `/${RID}/opened`));
  assertEquals(res.status, 200);
  assertEquals(await body(res), { ok: true });
  assertEquals(audits(db), [{
    conta_id: WS,
    actor_user_id: USER,
    action: "rewind_opened",
    resource_type: "rewind",
    resource_id: RID,
    metadata: { scope: "cliente", cliente_id: 5, cliente_nome: "Clínica", year: 2026 },
  }]);
});

Deno.test("rewind opened: a row the caller may not see is not found and writes nothing", async () => {
  const outside = setup({ role: "agent", scope: restricted([6]) });
  outside.db.queue("rewinds", "select", { data: clienteRow(), error: null });
  assertEquals((await outside.handler(req("POST", `/${RID}/opened`))).status, 404);
  assertEquals(audits(outside.db), []);

  const agency = setup({ role: "agent" });
  agency.db.queue("rewinds", "select", { data: workspaceRow(), error: null });
  assertEquals((await agency.handler(req("POST", `/${RID}/opened`))).status, 404);
  assertEquals(audits(agency.db), []);

  const bad = setup();
  assertEquals((await bad.handler(req("POST", "/not-a-uuid/opened"))).status, 404);
  assertEquals(audits(bad.db), []);
});

Deno.test("rewind opened: over its budget it still answers ok and writes nothing", async () => {
  const { db, handler } = setup({ openedBudget: false });
  db.queue("rewinds", "select", { data: workspaceRow(), error: null });
  const res = await handler(req("POST", `/${RID}/opened`));
  assertEquals(res.status, 200);
  assertEquals(await body(res), { ok: true });
  assertEquals(audits(db), []);
});

Deno.test("rewind generate: agents and restricted admins cannot generate the agency rewind", async () => {
  for (const s of [{ role: "agent" }, { role: "admin", scope: restricted([5]) }]) {
    const { handler, loaded } = setup(s);
    assertEquals((await handler(req("POST", "/generate", { scope: "workspace" }))).status, 403);
    assertEquals(loaded, []);
  }
});

Deno.test("rewind generate: client rewind needs client access, not the Hub (decision 3)", async () => {
  const outside = setup({ role: "agent", scope: restricted([6]) });
  outside.db.queue("clientes", "select", { data: { id: 5 }, error: null });
  assertEquals((await outside.handler(req("POST", "/generate", { scope: "cliente", cliente_id: 5 }))).status, 404);

  const other = setup();
  other.db.queue("clientes", "select", { data: null, error: null }); // not in this workspace
  assertEquals((await other.handler(req("POST", "/generate", { scope: "cliente", cliente_id: 5 }))).status, 404);

  const noHub = setup({ hub: false });
  noHub.db.queue("clientes", "select", { data: { id: 5 }, error: null });
  noHub.db.queueRpc("rewind_upsert", { data: clienteRow(), error: null });
  const r = await noHub.handler(req("POST", "/generate", { scope: "cliente", cliente_id: 5 }));
  assertEquals(r.status, 200, "a workspace without the Hub can still generate and review");
  assertEquals((await body(r)).rewind.hub_link_active, false);

  const ok = setup({ role: "agent", scope: restricted([5]) });
  ok.db.queue("clientes", "select", { data: { id: 5 }, error: null });
  ok.db.queueRpc("rewind_upsert", { data: clienteRow(), error: null });
  assertEquals((await ok.handler(req("POST", "/generate", { scope: "cliente", cliente_id: 5 }))).status, 200);
  assertEquals(ok.loaded, ["cliente"]);
});

Deno.test("rewind generate: under 12 posts is not_enough_data and stores nothing", async () => {
  const { db, handler } = setup({ inputs: { workspace: workspaceInput(11) } });
  const res = await handler(req("POST", "/generate", { scope: "workspace" }));
  assertEquals(res.status, 422);
  assertEquals(await body(res), { error: "not_enough_data" });
  assertEquals(db.calls.filter((c) => c.table === "rpc:rewind_upsert").length, 0);
});

Deno.test("rewind generate: before 1 December is rewind_not_open", async () => {
  const { handler, loaded } = setup({ now: new Date("2026-11-30T12:00:00Z") });
  const res = await handler(req("POST", "/generate", { scope: "workspace" }));
  assertEquals(res.status, 409);
  assertEquals(await body(res), { error: "rewind_not_open" });
  assertEquals(loaded, []);
});

Deno.test("rewind generate: bad bodies are invalid_request", async () => {
  for (const b of [{ scope: "x" }, { scope: "cliente" }, { scope: "cliente", cliente_id: -1 }, []]) {
    assertEquals((await setup().handler(req("POST", "/generate", b))).status, 400);
  }
});

Deno.test("rewind generate: a loader failure is a generic 500", async () => {
  const res = await createRewindHandler({
    buildCorsHeaders: cors,
    createDb: () => {
      const db = createSupabaseQueryMock();
      db.queue("platform_settings", "select", SWITCH_ON);
      db.withAuth({ id: USER });
      db.queue("profiles", "select", { data: { active_workspace_id: WS }, error: null });
      db.queue("workspace_members", "select", { data: { role: "owner" }, error: null });
      return db as never;
    },
    now: () => DEC_4,
    loadClienteInput: () => Promise.reject(new Error("boom: secret detail")),
    loadWorkspaceInput: () => Promise.reject(new Error("boom: secret detail")),
    rateLimit: () => Promise.resolve(true),
    planFeature: () => Promise.resolve(true),
    loadClientScope: () => Promise.resolve(allClientsScope()),
  })(req("POST", "/generate", { scope: "workspace" }));
  assertEquals(res.status, 500);
  assertEquals(await body(res), { error: "internal" });
});

// ---- hide, publish -------------------------------------------------------------------------

Deno.test("rewind patch: hidden_slides validated against the scope's slide ids", async () => {
  const bad = setup();
  bad.db.queue("rewinds", "select", { data: clienteRow(), error: null });
  assertEquals((await bad.handler(req("PATCH", `/${RID}`, { hidden_slides: ["team"] }))).status, 400);

  const ok = setup();
  ok.db.queue("rewinds", "select", { data: clienteRow(), error: null });
  ok.db.queue("rewinds", "update", { data: clienteRow({ hidden_slides: ["top_post"] }), error: null });
  const res = await ok.handler(req("PATCH", `/${RID}`, { hidden_slides: ["top_post", "top_post"] }));
  assertEquals(res.status, 200);
  const upd = ok.db.calls.find((c) => c.table === "rewinds" && c.operation === "update")!;
  assertEquals((upd.payload as { hidden_slides: string[] }).hidden_slides, ["top_post"]);
});

Deno.test("rewind publish: client scope only, any member with client access, needs the Hub", async () => {
  const ws = setup();
  ws.db.queue("rewinds", "select", { data: workspaceRow(), error: null });
  const r1 = await ws.handler(req("POST", `/${RID}/publish`));
  assertEquals(r1.status, 400);
  assertEquals(await body(r1), { error: "invalid_scope" });

  const noHub = setup({ hub: false });
  noHub.db.queue("rewinds", "select", { data: clienteRow(), error: null });
  const r2 = await noHub.handler(req("POST", `/${RID}/publish`));
  assertEquals(r2.status, 403);
  assertEquals(await body(r2), { error: "hub_required" });

  // an agent restricted to this client publishes: no separate publish permission (decision 6)
  const ok = setup({ role: "agent", scope: restricted([5]) });
  const working = clienteRow({ hidden_slides: ["gbp"] });
  ok.db.queue("rewinds", "select", { data: working, error: null });
  ok.db.queue("rewinds", "update", {
    data: clienteRow({
      hidden_slides: ["gbp"],
      published_snapshot: working.data_snapshot,
      published_hidden_slides: ["gbp"],
      published_at: DEC_4.toISOString(),
    }),
    error: null,
  });
  const r = await ok.handler(req("POST", `/${RID}/publish`));
  assertEquals(r.status, 200);
  const b = (await body(r)).rewind;
  assertEquals(b.published, true);
  assertEquals(b.has_unpublished_changes, false);
  const upd = ok.db.calls.find((c) => c.table === "rewinds" && c.operation === "update")!;
  assertEquals(upd.payload, {
    published_snapshot: working.data_snapshot,
    published_hidden_slides: ["gbp"],
    published_at: DEC_4.toISOString(),
    published_by: USER,
    updated_at: DEC_4.toISOString(),
  });
  assert(ok.db.calls.some((c) => c.table === "audit_log" && c.operation === "insert"));
});

Deno.test("rewind read: has_unpublished_changes when the working copy moved after publishing", async () => {
  const published = clienteRow({
    published_snapshot: { ...clienteRow().data_snapshot, posts: { total: 18 } },
    published_hidden_slides: [],
    published_at: "2026-12-04T00:00:00Z",
  });
  const { db, handler } = setup();
  db.queue("rewinds", "select", { data: published, error: null });
  db.queue("client_hub_tokens", "select", { data: [{ cliente_id: 5 }], error: null });
  const b = (await body(await handler(req("GET", `/${RID}`)))).rewind;
  assertEquals(b.published, true);
  assertEquals(b.has_unpublished_changes, true);
  assertEquals(b.hub_link_active, true);
  assertEquals(b.snapshot.posts.total, 20, "the review screen reads the working copy");

  const hiddenOnly = setup();
  hiddenOnly.db.queue("rewinds", "select", {
    data: clienteRow({ hidden_slides: ["top_post"], published_snapshot: clienteRow().data_snapshot, published_hidden_slides: [], published_at: "x" }),
    error: null,
  });
  assertEquals((await body(await hiddenOnly.handler(req("GET", `/${RID}`)))).rewind.has_unpublished_changes, true);
});

Deno.test("rewind unpublish: clears the published copy; outside the scope is not found", async () => {
  const ok = setup();
  ok.db.queue("rewinds", "select", {
    data: clienteRow({ published_snapshot: clienteRow().data_snapshot, published_hidden_slides: [], published_at: "2026-12-04T00:00:00Z" }),
    error: null,
  });
  ok.db.queue("rewinds", "update", { data: clienteRow(), error: null });
  assertEquals((await ok.handler(req("POST", `/${RID}/unpublish`))).status, 200);
  const upd = ok.db.calls.find((c) => c.table === "rewinds" && c.operation === "update")!;
  assertEquals(upd.payload, {
    published_snapshot: null,
    published_hidden_slides: null,
    published_at: null,
    published_by: null,
    updated_at: DEC_4.toISOString(),
  });

  const outside = setup({ role: "agent", scope: restricted([6]) });
  outside.db.queue("rewinds", "select", { data: clienteRow(), error: null });
  assertEquals((await outside.handler(req("POST", `/${RID}/unpublish`))).status, 404);
});

// ---- loader --------------------------------------------------------------------------------


Deno.test("rewind loader: drains every page and pins the workspace on each query", async () => {
  const db = createSupabaseQueryMock();
  db.queue("workspaces", "select", { data: { name: "Aurora", brand_color: null, logo_url: null, created_at: null }, error: null });
  const page = (n: number, offset: number) => ({ data: posts(n).map((p) => ({ ...p, id: p.id + offset })), error: null });
  db.queue("workflow_posts", "select", page(1000, 0), page(5, 1000));
  const input = await loadWorkspaceInput(db as never, WS, { year: 2026, dataThrough: "2026-12-03", generatedAt: DEC_4.toISOString() });
  assertEquals(input.posts.length, 1005);
  const postCalls = db.calls.filter((c) => c.table === "workflow_posts");
  assertEquals(postCalls.length, 3, "two full pages and the empty one that ends the drain");
  for (const c of postCalls) {
    assert(c.modifiers.some((m) => m.method === "eq" && m.args[0] === "conta_id" && m.args[1] === WS));
    assert(c.modifiers.some((m) => m.method === "eq" && m.args[0] === "status" && m.args[1] === "postado"));
  }
  for (const t of ["clientes", "membros", "tarefas", "post_status_events"]) {
    for (const c of db.calls.filter((c) => c.table === t)) {
      assert(c.modifiers.some((m) => m.method === "eq" && m.args[1] === WS), `${t} pinned to the workspace`);
    }
  }
  for (const c of db.calls.filter((c) => c.table === "post_approvals")) {
    assert(c.modifiers.some((m) => m.method === "eq" && m.args[0] === "workflow_posts.conta_id" && m.args[1] === WS));
  }
});
