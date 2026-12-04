// hub-rewind: GET only, through resolveHubAccess, published client rewind with hidden data removed.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createSupabaseQueryMock as createBaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import { STAFF_ACCESS, withHubAccess } from "./hub-access-mock.ts";
import { createHubRewindHandler } from "../hub-rewind/handler.ts";

const createDbMock = () => withHubAccess(createBaseQueryMock());
const now = () => "2026-12-20T12:00:00.000Z";
const buildCorsHeaders = () => ({ "Access-Control-Allow-Origin": "https://hub.mesaas.com" });

const snapshot = {
  v: 1,
  scope: "cliente",
  year: 2026,
  generated_at: "2026-12-04T12:00:00Z",
  data_through: "2026-12-03",
  subject: { name: "Clínica", initials: "CL", agency_name: "Aurora" },
  posts: { total: 40 },
  top_post: { title: "x", views: 10 },
  followers: { start: 1, end: 2 },
};

function setup(opts: { switchOn?: boolean; switchValue?: unknown; contaId?: string; row?: unknown; staff?: boolean } = {}) {
  const db = createDbMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: opts.contaId ?? "conta-1", is_active: true }, error: null });
  if (opts.staff) db.queueRpc("hub_access_context", { data: STAFF_ACCESS, error: null });
  db.queue("platform_settings", "select", {
    data: { value: opts.switchValue ?? { enabled: opts.switchOn ?? true, year: 2026 } },
    error: null,
  });
  if (opts.row !== undefined) db.queue("rewinds", "select", { data: opts.row, error: null });
  const handler = createHubRewindHandler({ buildCorsHeaders, createDb: () => db as never, now, rateLimit: async () => true });
  return { db, handler };
}
const get = (method = "GET") => new Request("https://example.test/hub-rewind?token=hub-123", { method });

Deno.test("hub-rewind: non-GET methods are refused", async () => {
  for (const m of ["POST", "PATCH", "DELETE"]) assertEquals((await setup().handler(get(m))).status, 405);
});

Deno.test("hub-rewind: a missing token is 400; a refused token goes through hubAccessDenied", async () => {
  const { handler } = setup();
  assertEquals((await handler(new Request("https://example.test/hub-rewind"))).status, 400);
  const db = createDbMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });
  const res = await createHubRewindHandler({ buildCorsHeaders, createDb: () => db as never, now, rateLimit: async () => true })(get());
  assert(res.status >= 400 && res.status < 500);
  assertEquals(db.calls.filter((c) => c.table === "rewinds").length, 0);
});

Deno.test("hub-rewind: switch off is rewind_disabled", async () => {
  const { db, handler } = setup({ switchOn: false });
  const res = await handler(get());
  assertEquals(res.status, 404);
  assertEquals(await res.json(), { error: "rewind_disabled" });
  assertEquals(db.calls.filter((c) => c.table === "rewinds").length, 0);
});

Deno.test("hub-rewind: nothing published answers rewind null", async () => {
  const { handler } = setup({ row: null });
  const res = await handler(get());
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { rewind: null });
});

Deno.test("hub-rewind: the published copy without the data of its hidden slides; query pinned to the token's client", async () => {
  const { db, handler } = setup({
    row: { id: "r1", year: 2026, published_at: "2026-12-10T12:00:00Z", published_hidden_slides: ["top_post"], published_snapshot: snapshot },
  });
  const res = await handler(get());
  assertEquals(res.status, 200);
  const b = await res.json();
  assertEquals(b.rewind.hidden_slides, ["top_post"]);
  assertEquals("top_post" in b.rewind.snapshot, false);
  assert(b.rewind.snapshot.posts && b.rewind.snapshot.followers);
  const q = db.calls.find((c) => c.table === "rewinds")!;
  const eqs = Object.fromEntries(q.modifiers.filter((m) => m.method === "eq").map((m) => m.args));
  assertEquals(eqs, { conta_id: "conta-1", cliente_id: 14, scope: "cliente", year: 2026 });
  assert(q.modifiers.some((m) => m.method === "not" && m.args[0] === "published_at" && m.args[1] === "is"));
  const cols = String(q.selectArgs[0][0]);
  assert(cols.includes("published_snapshot") && !/(^|[ ,])data_snapshot/.test(cols), "never reads the working copy");
});

Deno.test("hub-rewind: staff can view (GET)", async () => {
  const { handler } = setup({
    staff: true,
    row: { id: "r1", year: 2026, published_at: "2026-12-10T12:00:00Z", published_hidden_slides: [], published_snapshot: snapshot },
  });
  const res = await handler(get());
  assertEquals(res.status, 200);
  assert((await res.json()).rewind.snapshot.top_post);
});

Deno.test("hub-rewind: a stored non-client snapshot is never served", async () => {
  const { handler } = setup({
    row: { id: "r1", year: 2026, published_at: "x", published_hidden_slides: [], published_snapshot: { ...snapshot, scope: "workspace" } },
  });
  assertEquals(await (await handler(get())).json(), { rewind: null });
});

const PILOT = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";

Deno.test("hub-rewind pilot: a pilot workspace's client gets its published rewind while the switch is off", async () => {
  const { handler } = setup({
    contaId: PILOT,
    switchValue: { enabled: false, year: 2026, pilot_contas: [PILOT] },
    row: { id: "r1", year: 2026, published_at: "2026-12-10T12:00:00Z", published_hidden_slides: [], published_snapshot: snapshot },
  });
  const res = await handler(get());
  assertEquals(res.status, 200);
  assertEquals((await res.json()).rewind.id, "r1");
});

Deno.test("hub-rewind pilot: a client of a workspace outside the list answers rewind_disabled", async () => {
  const { db, handler } = setup({ contaId: OTHER, switchValue: { enabled: false, year: 2026, pilot_contas: [PILOT] } });
  const res = await handler(get());
  assertEquals(res.status, 404);
  assertEquals(await res.json(), { error: "rewind_disabled" });
  assertEquals(db.calls.filter((c) => c.table === "rewinds").length, 0);
});
