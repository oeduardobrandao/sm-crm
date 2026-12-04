// Structural guard for the Hub client login: every hub-* function resolves its
// token through resolveHubAccess (which enforces the client's login switch).
// Only hub-auth calls resolveHubToken directly, because it runs before login.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const FUNCTIONS_DIR = new URL("../", import.meta.url);
const RESOLVE_TOKEN_ALLOWLIST = new Set(["hub-auth/handler.ts"]);
const NO_ACCESS_CALL = new Set(["hub-auth", "hub-push-cron"]);

async function hubEntryFiles(): Promise<{ fn: string; rel: string; src: string }[]> {
  const out: { fn: string; rel: string; src: string }[] = [];
  for await (const entry of Deno.readDir(FUNCTIONS_DIR)) {
    if (!entry.isDirectory || !entry.name.startsWith("hub-")) continue;
    for (const file of ["handler.ts", "index.ts"]) {
      const rel = `${entry.name}/${file}`;
      try {
        const src = await Deno.readTextFile(new URL(rel, FUNCTIONS_DIR));
        out.push({ fn: entry.name, rel, src });
      } catch (err) {
        if (!(err instanceof Deno.errors.NotFound)) throw err;
      }
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

Deno.test("hub functions never call resolveHubToken directly (except hub-auth)", async () => {
  const files = await hubEntryFiles();
  assert(files.length > 0, "no hub-* entry files found");
  const offenders = files
    .filter((f) => !RESOLVE_TOKEN_ALLOWLIST.has(f.rel) && f.src.includes("resolveHubToken("))
    .map((f) => f.rel);
  assertEquals(offenders, [], `resolveHubToken( still called in: ${offenders.join(", ")}`);
});

Deno.test("every hub function resolves access through resolveHubAccess (except hub-auth)", async () => {
  const files = await hubEntryFiles();
  const byFn = new Map<string, string>();
  for (const f of files) byFn.set(f.fn, (byFn.get(f.fn) ?? "") + f.src);
  const missing = [...byFn.entries()]
    .filter(([fn, src]) => !NO_ACCESS_CALL.has(fn) && !src.includes("resolveHubAccess("))
    .map(([fn]) => fn)
    .sort();
  assertEquals(missing, [], `resolveHubAccess( missing in: ${missing.join(", ")}`);
});

Deno.test("hub-report-docs: /print-doc/ is handled before any resolveHubAccess( call", async () => {
  const src = await Deno.readTextFile(new URL("hub-report-docs/index.ts", FUNCTIONS_DIR));
  const printIdx = src.indexOf('path.startsWith("/print-doc/")');
  const accessIdx = src.indexOf("resolveHubAccess(");
  assert(printIdx >= 0, "/print-doc/ branch not found");
  assert(accessIdx >= 0, "resolveHubAccess( not found in hub-report-docs/index.ts");
  assert(printIdx < accessIdx, "/print-doc/ must be reached before resolveHubAccess(");
});

// ── Staff are read only, enforced by HTTP method in resolveHubAccess ──
//
// resolveHubAccess refuses every non-GET/HEAD/OPTIONS request from a staff session
// (reason staff_read_only). That is only sound if no hub-* function writes on a GET.
// This guard pins, per function, what a reviewer must re-read when it changes. It is a
// tripwire, not a proof: it scans each function's own .ts files (tests excluded) for
// direct writes (.insert( .update( .upsert( .delete() and for literal rpc("name"
// calls, which must be classified below. Writes hidden in _shared helpers (for
// example the audio upload helpers of hub-briefing / hub-ideias, and
// _shared/ideia-media.ts: image presign, finalize and remove, POST/DELETE only; all only
// reachable from POST/DELETE routes) are NOT seen by it.

const READ_RPCS = new Set([
  "agenda_hub_listar",
  "agenda_hub_ocorrencia",
  "agenda_hub_periodo",
  "get_mensagens_feed",
  "get_mensagens_unread",
]);
const WRITE_RPCS = new Set([
  "agenda_hub_responder",
  "agenda_hub_remarcar",
  "agenda_hub_cancelar_remarcacao",
  "create_post_approval_notification",
  "record_post_status_change",
  "record_client_approval_with_notes",
  "create_edit_suggestion_notification",
  "upsert_edit_suggestion",
  "create_linha_notification",
  "record_linha_decision",
  "record_linha_item_decision",
  "record_linha_comment",
  "hub_add_media_note_reply",
  "hub_create_media_note",
  "mark_mensagens_seen",
  "create_post_reference_notification",
  "post_reference_client_delete",
  "post_reference_client_update",
  "post_material_client_close",
  "hub_reorder_post_schedules",
]);
// The only writes allowed on a GET: hub-bootstrap renews the link and the session.
const GET_WRITE_ALLOWLIST: Record<string, Set<string>> = {
  "hub-bootstrap": new Set(["hub_token_touch", "hub_session_touch"]),
};
const TOUCH_RPCS = new Set(["hub_token_touch", "hub_session_touch"]);

type Shape =
  | { kind: "get-only" }
  | { kind: "post-only" }
  // Mixed: GET routes read by hand on 2026-11-28 (see the comment per function);
  // `writes` pins how many write call sites exist, so a new one forces a re-read.
  | { kind: "mixed"; writes: number };

const SHAPES: Record<string, Shape> = {
  "hub-bootstrap": { kind: "get-only" },
  "hub-brand": { kind: "get-only" },
  "hub-pages": { kind: "get-only" },
  "hub-dashboard": { kind: "get-only" },
  "hub-instagram-feed": { kind: "get-only" },
  "hub-post-history": { kind: "get-only" },
  "hub-reports": { kind: "get-only" },
  "hub-report-docs": { kind: "get-only" },
  "hub-rewind": { kind: "get-only" },
  "hub-approve": { kind: "post-only" },
  "hub-edit-suggestion": { kind: "post-only" },
  "hub-media-notes": { kind: "post-only" },
  // GET: agenda_hub_periodo / _ocorrencia / _listar (and the .ics route) only.
  "hub-agenda": { kind: "mixed", writes: 3 },
  // GET: briefing list (selects); audio routes answer 405 to GET.
  "hub-briefing": { kind: "mixed", writes: 1 },
  // GET: ideas list (selects); audio routes answer 405 to GET.
  "hub-ideias": { kind: "mixed", writes: 3 },
  // GET: loadLinhas (selects).
  "hub-linha-editorial": { kind: "mixed", writes: 4 },
  // GET: get_mensagens_unread + get_mensagens_feed.
  "hub-mensagens": { kind: "mixed", writes: 2 },
  // GET routes: "list" and "requests" only (resolveRoute); every write route is POST/PATCH/DELETE.
  "hub-post-references": { kind: "mixed", writes: 4 },
  // GET: posts list; the only write is the PATCH reorder.
  "hub-posts": { kind: "mixed", writes: 1 },
};

const COMMENT_RE = /\/\*[\s\S]*?\*\/|(^|[^:"'`])\/\/[^\n]*/g;

async function hubFunctionSources(fn: string): Promise<string> {
  let out = "";
  for await (const entry of Deno.readDir(new URL(`${fn}/`, FUNCTIONS_DIR))) {
    if (!entry.isFile || !entry.name.endsWith(".ts") || entry.name.includes("test")) continue;
    out += await Deno.readTextFile(new URL(`${fn}/${entry.name}`, FUNCTIONS_DIR)) + "\n";
  }
  return out.replace(COMMENT_RE, "$1");
}

function writeSites(src: string): { direct: number; rpcs: string[]; unknownRpcs: string[] } {
  const direct = (src.match(/\.(insert|update|upsert|delete)\(/g) ?? []).length;
  const names = [...src.matchAll(/\brpc\(\s*"([a-z_0-9]+)"/g)].map((m) => m[1]);
  const unknownRpcs = names.filter((n) => !READ_RPCS.has(n) && !WRITE_RPCS.has(n) && !TOUCH_RPCS.has(n));
  return { direct, rpcs: names.filter((n) => WRITE_RPCS.has(n) || TOUCH_RPCS.has(n)), unknownRpcs };
}

Deno.test("staff read-only guard: every hub-* function (except hub-auth) is classified", async () => {
  const names: string[] = [];
  for await (const e of Deno.readDir(FUNCTIONS_DIR)) {
    if (e.isDirectory && e.name.startsWith("hub-") && e.name !== "hub-auth" && e.name !== "hub-push-cron") names.push(e.name);
  }
  assertEquals(names.sort(), Object.keys(SHAPES).sort());
});

Deno.test("staff read-only guard: GET-only functions reject other methods and write nothing (hub-bootstrap: touches only)", async () => {
  for (const [fn, shape] of Object.entries(SHAPES)) {
    if (shape.kind !== "get-only") continue;
    const src = await hubFunctionSources(fn);
    assert(/req\.method !== "GET"/.test(src), `${fn}: no 'req.method !== "GET"' guard`);
    const sites = writeSites(src);
    assertEquals(sites.unknownRpcs, [], `${fn}: unclassified rpc, add it to READ_RPCS or WRITE_RPCS`);
    assertEquals(sites.direct, 0, `${fn}: direct write on a GET-only function`);
    const allowed = GET_WRITE_ALLOWLIST[fn] ?? new Set<string>();
    const offending = sites.rpcs.filter((n) => !allowed.has(n));
    assertEquals(offending, [], `${fn}: write rpc on a GET-only function: ${offending.join(", ")}`);
  }
});

Deno.test("staff read-only guard: POST-only functions reject every other method", async () => {
  for (const [fn, shape] of Object.entries(SHAPES)) {
    if (shape.kind !== "post-only") continue;
    const src = await hubFunctionSources(fn);
    assert(/req\.method !== "POST"/.test(src), `${fn}: no 'req.method !== "POST"' guard`);
  }
});

Deno.test("staff read-only guard: mixed functions keep the write call sites somebody read by hand", async () => {
  for (const [fn, shape] of Object.entries(SHAPES)) {
    if (shape.kind !== "mixed") continue;
    const src = await hubFunctionSources(fn);
    const sites = writeSites(src);
    assertEquals(sites.unknownRpcs, [], `${fn}: unclassified rpc, add it to READ_RPCS or WRITE_RPCS`);
    assertEquals(
      sites.direct + sites.rpcs.length,
      shape.writes,
      `${fn}: write call sites changed. Read every GET route of ${fn}, confirm none reaches the new write, then update SHAPES.`,
    );
    assert(/req\.method/.test(src), `${fn}: no method branching found`);
  }
});

Deno.test("staff read-only guard: only hub-bootstrap may write on a GET", () => {
  assertEquals(Object.keys(GET_WRITE_ALLOWLIST), ["hub-bootstrap"]);
  assertEquals([...GET_WRITE_ALLOWLIST["hub-bootstrap"]].sort(), ["hub_session_touch", "hub_token_touch"]);
});
