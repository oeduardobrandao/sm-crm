import { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { effectivePlanFeature } from "./entitlements-rpc.ts";
import { getClientIP } from "./rate-limit.ts";

export interface HubToken { cliente_id: number; conta_id: string; is_active: boolean; }

/** Pure gate: active token AND feature enabled. */
export function hubTokenActive(tok: { is_active: boolean }, featureEnabled: boolean): boolean {
  return tok.is_active === true && featureEnabled === true;
}

export type HubTokenResult =
  | { ok: true; token: HubToken }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "paused"; agencyName: string | null };

/**
 * true only when hub_workspace_paused answers exactly `true` (reverse trial
 * ended at least 7 days ago and the workspace is still on Free). An RPC error
 * reads as "not paused" (logged): the pause is commercial enforcement, and a
 * broken RPC must never take every agency's portal down with it.
 * Shared with resolveHubUrl, so an email never links to a paused portal.
 */
export async function hubWorkspacePaused(db: SupabaseClient, contaId: string): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("hub_workspace_paused", { p_conta: contaId });
    if (error) {
      const code = (error as { code?: unknown }).code;
      console.error("[hub-token] hub_workspace_paused failed", typeof code === "string" ? code : "unknown");
      return false;
    }
    return data === true;
  } catch {
    console.error("[hub-token] hub_workspace_paused threw");
    return false;
  }
}

async function agencyNameOf(db: SupabaseClient, contaId: string): Promise<string | null> {
  try {
    const { data } = await db.from("workspaces").select("name").eq("id", contaId).maybeSingle();
    const name = (data as { name?: unknown } | null)?.name;
    return typeof name === "string" && name.trim() ? name : null;
  } catch {
    return null;
  }
}

/**
 * Resolves a hub token to its workspace, in this order:
 *   missing, expired or inactive token -> invalid
 *   workspace paused (reverse trial ended, hub_workspace_paused) -> paused + agency name
 *   feature_hub_portal off -> invalid
 * The pause comes before the feature gate on purpose: a paused workspace is on
 * Free, which may lack the feature, and must still get the paused page. An
 * inactive link stays "invalid": the paused page promises the same link works
 * again later.
 * Pass expectedContaId when the caller already resolved the workspace
 * (hub-bootstrap resolves by slug) to preserve the slug<->token binding, and
 * knownAgencyName when it already holds workspaces.name (saves a lookup).
 * Throws when the token lookup itself fails (callers answer 500, never "invalid").
 */
export async function resolveHubToken(
  db: SupabaseClient,
  token: string,
  now: string,
  expectedContaId?: string,
  knownAgencyName?: string | null,
): Promise<HubTokenResult> {
  let q = db.from("client_hub_tokens")
    .select("cliente_id, conta_id, is_active")
    .eq("token", token).gt("expires_at", now);
  if (expectedContaId) q = q.eq("conta_id", expectedContaId);
  const { data, error } = await q.maybeSingle();
  // A failed lookup is not an invalid link: thrown, so resolveHubAccess answers 500 (the Hub
  // then offers a retry) instead of a 404 that tells the client their link is gone.
  // 22P02: the token column is a uuid, so a mistyped or truncated link fails the cast. That
  // one IS an invalid link (404 plus the bad-token limit), as it always was.
  if (error) {
    if ((error as { code?: unknown }).code === "22P02") return { ok: false, reason: "invalid" };
    throw new Error("hub token lookup failed");
  }
  if (!data || data.is_active !== true) return { ok: false, reason: "invalid" };
  const contaId = data.conta_id as string;
  if (await hubWorkspacePaused(db, contaId)) {
    const agencyName = knownAgencyName !== undefined ? knownAgencyName : await agencyNameOf(db, contaId);
    return { ok: false, reason: "paused", agencyName };
  }
  const featureOn = await effectivePlanFeature(db, contaId, "feature_hub_portal");
  if (!hubTokenActive(data, featureOn)) return { ok: false, reason: "invalid" };
  return { ok: true, token: data as HubToken };
}

export const HUB_SESSION_HEADER = "x-hub-session";
/** The Hub app sends `x-hub-app: 1` on every request: a logged-in person is then required, whatever the per-client switch says. */
export const HUB_APP_HEADER = "x-hub-app";
const MAX_SESSION_LENGTH = 200;

export interface HubPerson { id: string; nome: string; email: string }

/** An agency team member opening the Hub under their own identity (read only). */
export interface HubStaff { userId: string; nome: string }

/** Failure reason of a staff session that tried to write. Staff are read only. */
export const STAFF_READ_ONLY = "staff_read_only";

export type HubAccess =
  | { ok: true; token: HubToken; person: HubPerson | null; staff: HubStaff | null; requireLogin: boolean }
  | { ok: false; reason: "invalid" | "login_required" | "error" | typeof STAFF_READ_ONLY }
  | { ok: false; reason: "paused"; agencyName: string | null };

export type HubAccessDeniedReason = "invalid" | "login_required" | "error" | "paused" | typeof STAFF_READ_ONLY;

// Methods a staff session may send. Everything else is refused before the handler runs.
const STAFF_SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Hand-off of a paused workspace's agency name from resolveHubAccess to
// hubAccessDenied. Every hub-* handler calls
// hubAccessDenied(access.reason, { req, ... }) with the same Request object it
// gave resolveHubAccess, so the name rides on the request with no handler change.
const pausedAgencyByRequest = new WeakMap<Request, string | null>();

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function parseHubPerson(v: unknown): HubPerson | null | undefined {
  if (v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const p = v as Record<string, unknown>;
  if (typeof p.id !== "string" || typeof p.nome !== "string" || typeof p.email !== "string") return undefined;
  return { id: p.id, nome: p.nome, email: p.email };
}

// undefined = malformed. A missing key (database older than the staff migration) is null.
function parseHubStaff(v: unknown): HubStaff | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const p = v as Record<string, unknown>;
  if (typeof p.user_id !== "string" || typeof p.nome !== "string") return undefined;
  return { userId: p.user_id, nome: p.nome };
}

/**
 * Resolves the hub token (unchanged rules) and then the client login state via
 * hub_access_context. Fails closed: any unexpected RPC outcome is "error".
 * The session token and its hash are never logged.
 */
export async function resolveHubAccess(
  db: SupabaseClient,
  req: Request,
  token: string,
  now: string,
  expectedContaId?: string,
  knownAgencyName?: string | null,
): Promise<HubAccess> {
  try {
    const resolved = await resolveHubToken(db, token, now, expectedContaId, knownAgencyName);
    if (!resolved.ok) {
      if (resolved.reason === "paused") {
        pausedAgencyByRequest.set(req, resolved.agencyName);
        return { ok: false, reason: "paused", agencyName: resolved.agencyName };
      }
      return { ok: false, reason: "invalid" };
    }
    const hubToken = resolved.token;

    const raw = req.headers.get(HUB_SESSION_HEADER);
    const session = raw && raw.length <= MAX_SESSION_LENGTH ? raw : null;
    const sessionHash = session ? await sha256Hex(session) : null;

    const { data, error } = await db.rpc("hub_access_context", {
      p_cliente_id: hubToken.cliente_id,
      p_session_hash: sessionHash,
    });
    if (error) {
      console.error("[hub-access] hub_access_context failed", error);
      return { ok: false, reason: "error" };
    }
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      console.error("[hub-access] hub_access_context returned unexpected data");
      return { ok: false, reason: "error" };
    }
    const d = data as Record<string, unknown>;
    const person = parseHubPerson(d.person);
    const staff = parseHubStaff(d.staff);
    const staffDenied = d.staff_denied === undefined ? false : d.staff_denied;
    if (typeof d.require_login !== "boolean" || person === undefined || staff === undefined || typeof staffDenied !== "boolean") {
      console.error("[hub-access] hub_access_context returned malformed data");
      return { ok: false, reason: "error" };
    }
    const appMode = req.headers.get(HUB_APP_HEADER) === "1";
    // A staff session the database refused (no access to this client) is a logged-out visitor,
    // even with "Exigir login" off and no app header.
    if (staffDenied) return { ok: false, reason: "login_required" };
    // Staff only read. Decided here, by method, so no hub-* handler can forget it.
    if (staff && !STAFF_SAFE_METHODS.has(req.method.toUpperCase())) return { ok: false, reason: STAFF_READ_ONLY };
    if ((d.require_login || appMode) && !person && !staff) return { ok: false, reason: "login_required" };
    return { ok: true, token: hubToken, person, staff, requireLogin: d.require_login };
  } catch (err) {
    console.error("[hub-access] unexpected failure", err);
    return { ok: false, reason: "error" };
  }
}

/** Body of the paused answer. It never carries a session-clearing signal. */
export function hubPausedBody(agencyName: string | null) {
  return { error: "Portal pausado.", code: "hub_paused" as const, agency_name: agencyName };
}

/**
 * Response for a failed access. `invalid` keeps the pre-login behaviour.
 * `paused` answers 403 hub_paused without touching the bad-token rate limit;
 * the agency name is `agencyName` when given, else the one resolveHubAccess
 * found for the same `req`.
 */
export async function hubAccessDenied(
  reason: HubAccessDeniedReason,
  ctx: {
    db: unknown; req: Request;
    json: (body: unknown, status?: number) => Response;
    // deno-lint-ignore no-explicit-any
    rateLimit: (db: any, key: string, max: number, windowSeconds: number) => Promise<boolean>;
  },
  agencyName?: string | null,
): Promise<Response> {
  if (reason === "paused") {
    const name = agencyName !== undefined ? agencyName : (pausedAgencyByRequest.get(ctx.req) ?? null);
    return ctx.json(hubPausedBody(name), 403);
  }
  if (reason === "login_required") {
    // A session that was sent and refused is the only guessable input here, so only that case
    // is limited (per IP, same budget as a bad token). A visitor with no session is simply
    // logged out and always gets the 401. hub-bootstrap answers its own 401 (it carries the
    // login screen's branding) and is never limited: a 429 there would hide the login screen
    // and keep a stale session stored. An honest stale tab spends a handful of these before
    // the Hub drops the session.
    if (ctx.req.headers.get(HUB_SESSION_HEADER)) {
      const ok = await ctx.rateLimit(ctx.db, `hub-badsession:${getClientIP(ctx.req)}`, 30, 600);
      if (!ok) return ctx.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, 429);
    }
    return ctx.json({ error: "Login necessário.", code: "login_required" }, 401);
  }
  if (reason === "error") return ctx.json({ error: "Erro interno." }, 500);
  // No rate-limit debit: a staff member hitting a write is a client bug, not a guessing attempt.
  if (reason === STAFF_READ_ONLY) {
    return ctx.json({ error: "Acesso da equipe é somente leitura.", code: STAFF_READ_ONLY }, 403);
  }
  const ok = await ctx.rateLimit(ctx.db, `hub-badtoken:${getClientIP(ctx.req)}`, 30, 600);
  if (!ok) return ctx.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, 429);
  return ctx.json({ error: "Link inválido." }, 404);
}
