// Mesaas Rewind, CRM side (spec docs/superpowers/specs/2026-12-04-rewind-design.md, PR A).
//
// Auth: service role + auth.getUser(token) (verify_jwt = false). Workspace = the caller's
// profiles.active_workspace_id, with a workspace_members row there (role and client scope come
// from that row, never from profiles). Every route answers 404 rewind_disabled while the
// rewind is off for the caller's workspace (`_shared/rewind/gate.ts`: released with
// `enabled: true`, or the workspace is in `pilot_contas`). While it is not released, any auth or
// membership failure also answers rewind_disabled, so a non-pilot caller cannot tell a pilot exists.
//
// Two copies per row: the working copy (data_snapshot, hidden_slides) that generate and PATCH
// write, and the published copy (published_snapshot, published_hidden_slides, published_at) that
// only publish writes and unpublish clears. The client (hub-rewind) only ever sees the published
// copy, so regenerating or hiding screens changes nothing for the client until the next publish.
//
// Access:
// - agency rewind (scope 'workspace'): owner or admin with an unrestricted client scope;
//   `portfolio` is stripped for admins (stripForViewer).
// - client rewind: any member with access to the client (any role) generates, hides screens,
//   publishes and unpublishes (spec decision 6). Publishing needs the Hub (feature_hub_portal);
//   generating and reviewing do not (decision 3).
// A row the caller may not see answers exactly like a missing one.

import { createJsonResponder } from "../_shared/http.ts";
import { insertAuditLog } from "../_shared/audit.ts";
import {
  type ClientScope,
  type ClientScopeLoader,
  hasClientAccess,
  loadClientScope as realLoadClientScope,
} from "../_shared/client-scope.ts";
import { computeClienteSnapshot } from "../_shared/rewind/compute-cliente.ts";
import { computeWorkspaceSnapshot } from "../_shared/rewind/compute-workspace.ts";
import { dataThroughFor, generationOpen } from "../_shared/rewind/common.ts";
import { MIN_POSTS } from "../_shared/rewind/constants.ts";
import { readRewindGate, rewindMayBeOn, rewindYearFor } from "../_shared/rewind/gate.ts";
import type { ClienteInput, WorkspaceInput } from "../_shared/rewind/inputs.ts";
import type { RewindScope, RewindSnapshot } from "../_shared/rewind/types.ts";
import { stripForViewer, validHiddenSlides, type ViewerRole } from "../_shared/rewind/visibility.ts";
import type { Db, LoadWindow } from "./load.ts";

type DbClient = Db & {
  // deno-lint-ignore no-explicit-any
  auth: { getUser: (token: string) => Promise<{ data: { user: any }; error: any }> };
};

export interface RewindHandlerDeps {
  buildCorsHeaders: (req: Request) => Record<string, string>;
  createDb: () => DbClient;
  now: () => Date;
  loadClienteInput: (db: Db, contaId: string, clienteId: number, w: LoadWindow) => Promise<ClienteInput>;
  loadWorkspaceInput: (db: Db, contaId: string, w: LoadWindow) => Promise<WorkspaceInput>;
  rateLimit: (db: Db, key: string, max: number, windowSeconds: number) => Promise<boolean>;
  planFeature: (db: Db, workspaceId: string, feature: string) => Promise<boolean>;
  loadClientScope?: ClientScopeLoader;
}

interface RewindRow {
  id: string;
  conta_id: string;
  scope: RewindScope;
  cliente_id: number | null;
  year: number;
  data_snapshot: RewindSnapshot;
  hidden_slides: string[] | null;
  generated_at: string;
  published_snapshot: RewindSnapshot | null;
  published_hidden_slides: string[] | null;
  published_at: string | null;
}
type SummaryRow = Pick<RewindRow, "id" | "conta_id" | "scope" | "cliente_id" | "year" | "hidden_slides" | "generated_at" | "published_at">;

const ROW_COLUMNS =
  "id, conta_id, scope, cliente_id, year, data_snapshot, hidden_slides, generated_at, published_snapshot, published_hidden_slides, published_at";
const SUMMARY_COLUMNS = "id, conta_id, scope, cliente_id, year, hidden_slides, generated_at, published_at";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERATE_LIMIT = 20;
const GENERATE_WINDOW_S = 600;
// "Opened" only feeds the audit trail (Admin > workspace > Eventos): its own budget, so it can
// neither flood audit_log nor eat the generate budget.
const OPENED_LIMIT = 30;
const OPENED_WINDOW_S = 600;

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

function asRole(role: unknown): ViewerRole {
  return role === "owner" || role === "admin" ? role : "agent";
}

/** JSON with object keys sorted, so two equal snapshots compare equal whatever the key order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** A published copy exists and the working copy (snapshot or hidden slides) has moved on. */
export function hasUnpublishedChanges(r: Pick<RewindRow, "data_snapshot" | "hidden_slides" | "published_snapshot" | "published_hidden_slides" | "published_at">): boolean {
  if (r.published_at == null) return false;
  const hidden = (x: string[] | null) => canonical([...(x ?? [])].sort());
  return canonical(r.data_snapshot) !== canonical(r.published_snapshot) ||
    hidden(r.hidden_slides) !== hidden(r.published_hidden_slides);
}

function positiveInt(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function createRewindHandler(deps: RewindHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = { ...deps.buildCorsHeaders(req), "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    const json = createJsonResponder(cors);
    const fail = (status: number, code: string) => json({ error: code }, status);
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

    const db = deps.createDb();
    const gate = await readRewindGate(db, "rewind");
    if (!rewindMayBeOn(gate)) return fail(404, "rewind_disabled");
    // Not released: only a pilot workspace gets past here, and every refusal before the gate
    // check looks like the switch being off.
    const deny = (status: number, code: string) => gate.enabled ? fail(status, code) : fail(404, "rewind_disabled");

    try {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return deny(401, "unauthorized");
      const { data: { user }, error: authErr } = await db.auth.getUser(authHeader.replace("Bearer ", ""));
      if (authErr || !user) return deny(401, "unauthorized");

      const { data: profile } = await db.from("profiles").select("active_workspace_id").eq("id", user.id).maybeSingle();
      const contaId = profile?.active_workspace_id as string | null | undefined;
      if (!contaId) return deny(403, "forbidden");
      const { data: member } = await db.from("workspace_members").select("role")
        .eq("user_id", user.id).eq("workspace_id", contaId).maybeSingle();
      if (!member) return deny(403, "forbidden");
      const year = rewindYearFor(gate, contaId);
      if (year == null) return fail(404, "rewind_disabled");
      const role = asRole(member.role);

      let scope: ClientScope;
      try {
        scope = await (deps.loadClientScope ?? realLoadClientScope)(db, user.id, contaId);
      } catch (err) {
        console.error("[rewind] client scope:", err);
        return fail(500, "internal");
      }
      const canAgency = (role === "owner" || role === "admin") && scope.all;
      const canSee = (r: { scope: RewindScope; cliente_id: number | null }) =>
        r.scope === "workspace" ? canAgency : hasClientAccess(scope, r.cliente_id, false);

      const summary = (r: SummaryRow, clienteNome: string | null) => ({
        id: r.id,
        scope: r.scope,
        cliente_id: r.cliente_id,
        cliente_nome: clienteNome,
        year: r.year,
        hidden_slides: r.hidden_slides ?? [],
        generated_at: r.generated_at,
        published: r.published_at != null,
        published_at: r.published_at,
      });
      const clienteName = async (id: number | null): Promise<string | null> => {
        if (id == null) return null;
        const { data } = await db.from("clientes").select("nome").eq("id", id).eq("conta_id", contaId).maybeSingle();
        return (data?.nome as string | undefined) ?? null;
      };
      /** Client rewind only: whether the client has an active Hub link (the review screen warns
       * when it does not, spec decision 3). Null for the agency rewind. */
      const hubLinkActive = async (r: RewindRow): Promise<boolean | null> => {
        if (r.scope !== "cliente") return null;
        const { data, error } = await db.from("client_hub_tokens").select("cliente_id")
          .eq("conta_id", contaId).eq("cliente_id", r.cliente_id).eq("is_active", true).limit(1);
        if (error) throw new Error(`hub link read failed: ${error.message}`);
        return Array.isArray(data) && data.length > 0;
      };
      const detail = async (r: RewindRow) => ({
        ...summary(r, await clienteName(r.cliente_id)),
        has_unpublished_changes: hasUnpublishedChanges(r),
        hub_link_active: await hubLinkActive(r),
        snapshot: stripForViewer(r.data_snapshot, role),
      });

      /** Audit trail entry (never the snapshot): what the Admin's event history shows. */
      const audit = async (action: string, r: Pick<RewindRow, "id" | "scope" | "cliente_id" | "year">) =>
        await insertAuditLog(db, {
          conta_id: contaId,
          actor_user_id: user.id,
          action,
          resource_type: "rewind",
          resource_id: r.id,
          metadata: {
            scope: r.scope,
            cliente_id: r.cliente_id,
            cliente_nome: await clienteName(r.cliente_id).catch(() => null),
            year: r.year,
          },
        });

      const loadRow = async (id: string): Promise<RewindRow> => {
        if (!UUID_RE.test(id)) throw new HttpError(404, "not_found");
        const { data, error } = await db.from("rewinds").select(ROW_COLUMNS).eq("id", id).eq("conta_id", contaId)
          .maybeSingle();
        if (error) throw new Error(`rewind read failed: ${error.message}`);
        if (!data || !canSee(data)) throw new HttpError(404, "not_found");
        return data as RewindRow;
      };

      const readBody = async (): Promise<Record<string, unknown>> => {
        try {
          const b = await req.json();
          if (b && typeof b === "object" && !Array.isArray(b)) return b as Record<string, unknown>;
        } catch { /* fallthrough */ }
        throw new HttpError(400, "invalid_request");
      };

      const parts = new URL(req.url).pathname.split("/").filter(Boolean);
      const idx = parts.lastIndexOf("rewind");
      const seg = idx >= 0 ? parts.slice(idx + 1) : parts;

      // GET / -> this year's rewinds the caller may see
      if (req.method === "GET" && seg.length === 0) {
        const { data, error } = await db.from("rewinds").select(SUMMARY_COLUMNS).eq("conta_id", contaId)
          .eq("year", year).order("generated_at", { ascending: false });
        if (error) throw new Error(`rewind list failed: ${error.message}`);
        const rows = ((data ?? []) as SummaryRow[]).filter(canSee);
        const ids = [...new Set(rows.map((r) => r.cliente_id).filter((v): v is number => v != null))];
        const names = new Map<number, string>();
        if (ids.length > 0) {
          const { data: cs, error: cErr } = await db.from("clientes").select("id, nome").eq("conta_id", contaId)
            .in("id", ids);
          if (cErr) throw new Error(`rewind list names failed: ${cErr.message}`);
          for (const c of (cs ?? []) as { id: number; nome: string }[]) names.set(Number(c.id), c.nome);
        }
        return json({
          year,
          rewinds: rows.map((r) => summary(r, r.cliente_id == null ? null : names.get(Number(r.cliente_id)) ?? null)),
        });
      }

      // POST /generate {scope, cliente_id?}
      if (req.method === "POST" && seg.length === 1 && seg[0] === "generate") {
        const body = await readBody();
        const subjectScope = body.scope;
        let clienteId: number | null = null;
        if (subjectScope === "workspace") {
          if (!canAgency) return fail(403, "forbidden");
        } else if (subjectScope === "cliente") {
          clienteId = positiveInt(body.cliente_id);
          if (clienteId == null) return fail(400, "invalid_request");
          const { data: cli } = await db.from("clientes").select("id").eq("id", clienteId).eq("conta_id", contaId)
            .maybeSingle();
          if (!cli || !hasClientAccess(scope, clienteId, false)) return fail(404, "not_found");
        } else {
          return fail(400, "invalid_request");
        }

        const now = deps.now();
        const dataThrough = dataThroughFor(now, year);
        if (!generationOpen(now, year) || dataThrough == null) return fail(409, "rewind_not_open");
        if (!(await deps.rateLimit(db, `rewind-generate:${user.id}`, GENERATE_LIMIT, GENERATE_WINDOW_S))) {
          return fail(429, "rate_limited");
        }

        const w: LoadWindow = { year, dataThrough, generatedAt: now.toISOString() };
        const snapshot = clienteId != null
          ? computeClienteSnapshot(await deps.loadClienteInput(db, contaId, clienteId, w))
          : computeWorkspaceSnapshot(await deps.loadWorkspaceInput(db, contaId, w));
        if (snapshot.posts.total < MIN_POSTS) return fail(422, "not_enough_data");

        const { data: row, error } = await db.rpc("rewind_upsert", {
          p_conta: contaId,
          p_scope: subjectScope,
          p_cliente: clienteId,
          p_year: year,
          p_snapshot: snapshot,
          p_user: user.id,
        });
        if (error || !row) throw new Error(`rewind upsert failed: ${error?.message ?? "no row"}`);
        await audit("rewind_generated", row as RewindRow);
        return json({ rewind: await detail(row as RewindRow) });
      }

      if (seg.length >= 1 && seg[0] !== "generate") {
        const id = seg[0];

        // GET /:id
        if (req.method === "GET" && seg.length === 1) {
          return json({ rewind: await detail(await loadRow(id)) });
        }

        // PATCH /:id {hidden_slides}
        if (req.method === "PATCH" && seg.length === 1) {
          const row = await loadRow(id);
          const body = await readBody();
          const hidden = validHiddenSlides(row.scope, body.hidden_slides);
          if (hidden == null) return fail(400, "invalid_request");
          const { data, error } = await db.from("rewinds")
            .update({ hidden_slides: hidden, updated_at: deps.now().toISOString() })
            .eq("id", row.id).eq("conta_id", contaId).select(ROW_COLUMNS).maybeSingle();
          if (error || !data) throw new Error(`rewind update failed: ${error?.message ?? "no row"}`);
          return json({ rewind: await detail(data as RewindRow) });
        }

        // POST /:id/opened -> audit only: someone on the team watched this rewind in the CRM.
        // Over the budget it still answers ok and writes nothing.
        if (req.method === "POST" && seg.length === 2 && seg[1] === "opened") {
          const row = await loadRow(id);
          if (await deps.rateLimit(db, `rewind-opened:${user.id}`, OPENED_LIMIT, OPENED_WINDOW_S)) {
            await audit("rewind_opened", row);
          }
          return json({ ok: true });
        }

        // POST /:id/publish | /:id/unpublish (client rewind only)
        if (req.method === "POST" && seg.length === 2 && (seg[1] === "publish" || seg[1] === "unpublish")) {
          const row = await loadRow(id);
          if (row.scope !== "cliente") return fail(400, "invalid_scope");
          const publish = seg[1] === "publish";
          if (publish && !(await deps.planFeature(db, contaId, "feature_hub_portal"))) return fail(403, "hub_required");
          const now = deps.now().toISOString();
          // Publish copies the working copy the caller reviewed; unpublish clears the published copy.
          const patch = publish
            ? {
              published_snapshot: row.data_snapshot,
              published_hidden_slides: row.hidden_slides ?? [],
              published_at: now,
              published_by: user.id,
              updated_at: now,
            }
            : { published_snapshot: null, published_hidden_slides: null, published_at: null, published_by: null, updated_at: now };
          const { data, error } = await db.from("rewinds").update(patch).eq("id", row.id).eq("conta_id", contaId)
            .select(ROW_COLUMNS).maybeSingle();
          if (error || !data) throw new Error(`rewind ${seg[1]} failed: ${error?.message ?? "no row"}`);
          if (publish || row.published_at != null) {
            await audit(publish ? "rewind_published" : "rewind_unpublished", row);
          }
          return json({ rewind: await detail(data as RewindRow) });
        }
      }

      return fail(404, "not_found");
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.code);
      console.error("[rewind] unexpected:", err instanceof Error ? err.message : String(err));
      return fail(500, "internal");
    }
  };
}
