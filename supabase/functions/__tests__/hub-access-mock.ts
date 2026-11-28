/** Shared mock for the `hub_access_context` RPC (and `hub_workspace_paused`,
 *  answered `false`: the reverse-trial pause is off). Returns null for any
 *  other function so the caller falls through to its own rpc mock. */
export function hubAccessRpc(
  fn: string,
  override?: unknown,
): { data: unknown; error: null } | null {
  if (fn === "hub_workspace_paused") return { data: false, error: null };
  if (fn !== "hub_access_context") return null;
  return { data: override ?? DEFAULT_ACCESS, error: null };
}

const DEFAULT_ACCESS = { require_login: false, person: null, staff: null, staff_denied: false };

type QueueableRpcMock = {
  // deno-lint-ignore no-explicit-any
  rpc: (name: string, params: Record<string, unknown>) => any;
  // deno-lint-ignore no-explicit-any
  queueRpc: (name: string, ...responses: any[]) => void;
};

/** Wraps a `createSupabaseQueryMock()` so `hub_access_context` answers the
 *  "switch off" context (or `defaultContext`) and `hub_workspace_paused`
 *  answers `false`, unless a test queued its own response with `queueRpc`.
 *  The calls are still recorded in `db.calls` as `rpc:<name>`. */
export function withHubAccess<M extends QueueableRpcMock>(db: M, defaultContext: unknown = DEFAULT_ACCESS): M {
  const queued: Record<string, number> = { hub_access_context: 0, hub_workspace_paused: 0 };
  const defaults: Record<string, unknown> = { hub_access_context: defaultContext, hub_workspace_paused: false };
  const origRpc = db.rpc.bind(db);
  const origQueueRpc = db.queueRpc.bind(db);
  db.queueRpc = (name, ...responses) => {
    if (name in queued) queued[name] += responses.length;
    origQueueRpc(name, ...responses);
  };
  db.rpc = (name, params) => {
    if (name in queued) {
      if (queued[name] > 0) queued[name]--;
      else origQueueRpc(name, { data: defaults[name], error: null });
    }
    return origRpc(name, params);
  };
  return db;
}

/** hub_access_context answer for a team member viewing the Hub (read only). */
export const STAFF_ACCESS = {
  require_login: false,
  person: null,
  staff: { user_id: "00000000-0000-4000-8000-0000000000aa", nome: "Ana Equipe" },
  staff_denied: false,
};

// Calls the access check itself makes (token lookup, plan feature, login context, pause).
const ACCESS_CALLS = new Set([
  "client_hub_tokens:select",
  "rpc:effective_plan_feature:rpc",
  "rpc:hub_access_context:rpc",
  "rpc:hub_workspace_paused:rpc",
]);

/** Every recorded call that is not part of resolving access: for a refused staff write, none. */
export function callsBeyondAccess(calls: Array<{ table: string; operation: string }>): string[] {
  return calls.map((c) => `${c.table}:${c.operation}`).filter((k) => !ACCESS_CALLS.has(k));
}
