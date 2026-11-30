/**
 * hub-push-cron: push notifications to the Mesaas Hub client app, every minute.
 *
 * Sibling of notification-push-cron (the staff app), same two layers:
 *  - `createHubPushCronHandler`: checks `x-cron-secret` before any work.
 *  - `runHubPushCron`: dependency-injected logic, testable without a network
 *    or a database.
 *
 * One run: insert due agenda reminders (`hub_push_enqueue_agenda_reminders`),
 * claim settled events with their recipients (`claim_hub_client_pushes`, one row
 * per event with a `devices` array, gates and opt-outs already applied,
 * `pushed_at` already stamped), flatten to (event, device), collapse bursts per
 * (device, client, type) and send through APNs
 * with the Hub bundle id. At-most-once: a failed send is logged and not
 * retried. Past the soft deadline, events no device was reached for are
 * released so the next run picks them up (still inside the window).
 *
 * The push carries `{ cliente_id, path, event_id }` only: never a Hub token,
 * workspace slug, session or message text. Logs carry codes, never a device
 * token, e-mail or payload: a DB or fetch error message can hold a token (the
 * dead-token update puts them in the request URL), so only its code is logged.
 */
import type { ApnsEnvironment, ApnsMessage, ApnsResult } from "../_shared/apns.ts";
import { hubPushText } from "../_shared/i18n/catalogs/hub-push.ts";
import type { Lang } from "../_shared/i18n/lang.ts";

interface DbError { message: string; code?: string }
type Result<T> = PromiseLike<{ data: T | null; error: DbError | null }>;

/** One claimed event; `devices` is the JSON array the claim built (validated before use). */
export interface ClaimedRow {
  event_id: number;
  conta_id: string;
  cliente_id: number;
  client_name: string;
  type: string;
  ref_id: string;
  payload: Record<string, unknown> | null;
  created_at: string;
  devices: Array<{ token: string; environment: string }> | null;
}

/** One (event, device) pair, after flattening. */
interface PushRow extends Omit<ClaimedRow, "devices"> {
  device_token: string;
  environment: ApnsEnvironment;
}

/** An error whose message is safe to log (codes only, never a DB or fetch message). */
export class HubPushCronError extends Error {
  override name = "HubPushCronError";
}

const SAFE_CODE = /^[A-Za-z0-9_.-]{1,40}$/;
/** The error's code when it looks like one, else a fixed word: never its message. */
function errCode(e: unknown): string {
  if (e && typeof e === "object") {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && SAFE_CODE.test(code)) return code;
    if (e instanceof Error && SAFE_CODE.test(e.name)) return e.name;
  }
  return "unknown";
}

export interface HubPush {
  token: string;
  environment: ApnsEnvironment;
  /** Every claimed event this push covers (duplicates of one ref included). */
  eventIds: number[];
  message: ApnsMessage;
}

export interface HubPushDb {
  rpc(fn: "hub_push_enqueue_agenda_reminders", args: Record<string, never>): Result<number>;
  rpc(fn: "claim_hub_client_pushes", args: { p_after: string; p_limit: number }): Result<ClaimedRow[]>;
  from(table: "hub_push_devices"): {
    update(patch: { disabled_at: string }): {
      in(column: "token", tokens: string[]): PromiseLike<{ error: DbError | null }>;
    };
  };
  from(table: "hub_client_events"): {
    update(patch: { pushed_at: null }): {
      in(column: "id", ids: number[]): PromiseLike<{ error: DbError | null }>;
    };
  };
}

export interface HubPushCronDeps {
  db: HubPushDb;
  /** Null when the APNs secrets are missing: the run is a no-op (dark deploy). */
  send: ((token: string, environment: ApnsEnvironment, message: ApnsMessage) => Promise<ApnsResult>) | null;
  now: () => Date;
  nowMs?: () => number;
  /** Language of a workspace (workspaces.language). Absent or failing resolves to "pt". */
  workspaceLang?: (contaId: string) => Promise<Lang>;
  report?: (detail: { failed: number; errors: Array<{ accountId?: string; error: string }> }) => Promise<void>;
}

export interface HubPushCronResult {
  /** Agenda reminder events inserted this run. */
  reminders: number;
  /** Distinct events claimed. */
  claimed: number;
  /** Distinct device tokens among the claimed rows. */
  devices: number;
  sent: number;
  failed: number;
  disabled: number;
  /** Distinct events released at the soft deadline. */
  released: number;
  skipped: boolean;
}

const WINDOW_MS = 15 * 60 * 1000;
const CLAIM_BATCH_SIZE = 200;
const SEND_DEADLINE_MS = 40_000;
const BODY_MAX = 180;
const LOG = "[hub-push-cron]";

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const AGENDA_TIPOS = new Set(["convite", "alteracao", "cancelamento", "remarcacao_aceita", "remarcacao_recusada"]);
const KNOWN_TYPES = new Set([
  "post_approval",
  "post_published",
  "linha_sent",
  "message",
  "material_request",
  "briefing_question",
  "agenda_event",
  "agenda_reminder",
  "report_ready",
]);

/** Cuts by code points, so an emoji at the cut is never split into a lone surrogate. */
function clamp(t: string): string {
  const cps = Array.from(t);
  return cps.length > BODY_MAX ? `${cps.slice(0, BODY_MAX).join("").trimEnd()}…` : t;
}

/**
 * (event, device) pairs from the claim's rows. A missing or non-array `devices`,
 * or an entry without a non-empty string token or a known environment, is skipped.
 */
export function flattenClaimed(rows: ClaimedRow[]): PushRow[] {
  const out: PushRow[] = [];
  for (const r of rows) {
    if (!Array.isArray(r.devices)) continue;
    const { devices, ...event } = r;
    for (const d of devices as unknown[]) {
      if (!d || typeof d !== "object") continue;
      const { token, environment } = d as { token?: unknown; environment?: unknown };
      if (typeof token !== "string" || token.length === 0) continue;
      if (environment !== "sandbox" && environment !== "production") continue;
      out.push({ ...event, device_token: token, environment });
    }
  }
  return out;
}

/** Collapse identity of an event: message ids come from three tables, so the source is part of it. */
function refKey(r: PushRow): string {
  if (r.type !== "message") return r.ref_id;
  const source = field(r.payload, "source");
  return `${typeof source === "string" ? source : ""}:${r.ref_id}`;
}

function field(payload: Record<string, unknown> | null, key: string): unknown {
  return payload && typeof payload === "object" ? payload[key] : undefined;
}

/** A trimmed non-empty string, or null. */
function text(payload: Record<string, unknown> | null, key: string): string | null {
  const v = field(payload, key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

/** An id safe to put in a Hub path (numbers coerced), or null. */
function safeId(payload: Record<string, unknown> | null, key: string): string | null {
  const v = field(payload, key);
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v);
  return SAFE_ID.test(s) ? s : null;
}

/** Later created_at wins; event_id breaks ties. */
function isLater(a: PushRow, b: PushRow): boolean {
  const ta = Date.parse(a.created_at), tb = Date.parse(b.created_at);
  if (ta !== tb) return ta > tb;
  return a.event_id > b.event_id;
}

function latestOf(rows: PushRow[]): PushRow {
  return rows.reduce((best, r) => (isLater(r, best) ? r : best));
}

function oneMessage(item: PushRow, lang: Lang): { body: string; path: string } | null {
  const t = hubPushText(lang);
  const p = item.payload;
  switch (item.type) {
    case "post_approval": {
      const title = text(p, "title"), id = safeId(p, "post_id");
      return { body: title ? t.postApprovalOne(title) : t.postApprovalGeneric, path: id ? `aprovacoes/${id}` : "aprovacoes" };
    }
    case "post_published": {
      const title = text(p, "title"), id = safeId(p, "post_id");
      return { body: title ? t.postPublishedOne(title) : t.postPublishedGeneric, path: id ? `postagens/${id}` : "postagens" };
    }
    case "linha_sent":
      return { body: t.linhaSent, path: "aprovacoes?aba=linha" };
    case "message": {
      const id = safeId(p, "post_id");
      return { body: t.messageOne, path: id ? `postagens/${id}` : "mensagens" };
    }
    case "material_request": {
      const title = text(p, "title"), id = safeId(p, "post_id");
      return {
        body: title ? t.materialOne(title) : t.materialGeneric,
        path: id ? `aprovacoes?aba=material&pedido=${id}` : "aprovacoes?aba=material",
      };
    }
    case "briefing_question":
      return { body: t.briefingQuestion, path: "briefing" };
    case "agenda_event": {
      const title = text(p, "titulo"), id = safeId(p, "ocorrencia_id");
      const path = id ? `agenda?ocorrencia=${id}` : "agenda";
      switch (field(p, "tipo")) {
        case "convite":
          return { body: title ? t.agendaConvite(title) : t.agendaConviteGeneric, path };
        case "alteracao":
          return { body: title ? t.agendaAlteracao(title) : t.agendaAlteracaoGeneric, path };
        case "cancelamento":
          return { body: title ? t.agendaCancelamento(title) : t.agendaCancelamentoGeneric, path };
        case "remarcacao_aceita":
          return { body: title ? t.agendaRemarcacaoAceita(title) : t.agendaRemarcacaoAceitaGeneric, path };
        case "remarcacao_recusada":
          return { body: title ? t.agendaRemarcacaoRecusada(title) : t.agendaRemarcacaoRecusadaGeneric, path };
        default:
          return null;
      }
    }
    case "agenda_reminder": {
      const title = text(p, "titulo"), id = safeId(p, "ocorrencia_id");
      return { body: title ? t.reminderOne(title) : t.reminderGeneric, path: id ? `agenda?ocorrencia=${id}` : "agenda" };
    }
    case "report_ready": {
      const month = safeId(p, "month");
      return { body: t.reportOne, path: month ? `relatorios/${month}` : "relatorios" };
    }
    default:
      return null;
  }
}

function manyMessage(type: string, n: number, lang: Lang): { body: string; path: string } | null {
  const t = hubPushText(lang);
  switch (type) {
    case "post_approval":
      return { body: t.postApprovalMany(n), path: "aprovacoes" };
    case "post_published":
      return { body: t.postPublishedMany(n), path: "postagens" };
    case "linha_sent":
      return { body: t.linhaSent, path: "aprovacoes?aba=linha" };
    case "message":
      return { body: t.messageMany(n), path: "mensagens" };
    case "material_request":
      return { body: t.materialMany(n), path: "aprovacoes?aba=material" };
    case "briefing_question":
      return { body: t.briefingQuestion, path: "briefing" };
    case "agenda_event":
      return { body: t.agendaMany(n), path: "agenda" };
    case "agenda_reminder":
      return { body: t.reminderMany(n), path: "agenda" };
    case "report_ready":
      return { body: t.reportMany(n), path: "relatorios" };
    default:
      return null;
  }
}

/**
 * Collapse claimed rows into one push per (device, client, type). Pure.
 * Rows are flattened to (event, device) first (malformed devices skipped).
 * Within a group, events with the same ref_id count once (the latest is kept);
 * for `message` the identity is source + ref_id.
 * `agenda_event` drops a ref entirely when it was invited and cancelled in the
 * same group. Unknown types and unknown agenda tipos are skipped.
 */
export function buildHubPushes(rows: ClaimedRow[], lang: (contaId: string) => Lang): HubPush[] {
  const groups = new Map<string, PushRow[]>();
  for (const r of flattenClaimed(rows)) {
    if (!KNOWN_TYPES.has(r.type)) continue;
    if (r.type === "agenda_event" && !AGENDA_TIPOS.has(field(r.payload, "tipo") as string)) continue;
    const key = JSON.stringify([r.device_token, r.cliente_id, r.type]);
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }

  const out: HubPush[] = [];
  for (const group of groups.values()) {
    const byRef = new Map<string, PushRow[]>();
    for (const r of group) {
      const key = refKey(r);
      const list = byRef.get(key);
      if (list) list.push(r);
      else byRef.set(key, [r]);
    }
    const items: PushRow[] = [];
    for (const refRows of byRef.values()) {
      const latest = latestOf(refRows);
      if (
        latest.type === "agenda_event" &&
        field(latest.payload, "tipo") === "cancelamento" &&
        refRows.some((r) => field(r.payload, "tipo") === "convite")
      ) continue;
      items.push(latest);
    }
    if (items.length === 0) continue;

    const first = group[0];
    const l = lang(first.conta_id);
    const latest = latestOf(items);
    const msg = items.length === 1 ? oneMessage(items[0], l) : manyMessage(first.type, items.length, l);
    if (!msg) continue;
    const title = typeof first.client_name === "string" && first.client_name.trim() ? first.client_name : "Mesaas";
    out.push({
      token: first.device_token,
      environment: first.environment,
      eventIds: [...new Set(group.map((r) => r.event_id))],
      message: {
        alert: { title, body: clamp(msg.body) },
        threadId: `cliente-${first.cliente_id}`,
        data: { cliente_id: first.cliente_id, path: msg.path, event_id: latest.event_id },
      },
    });
  }
  return out;
}

async function releaseEvents(db: HubPushDb, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await db.from("hub_client_events").update({ pushed_at: null }).in("id", ids);
  if (error) console.error(`${LOG} release failed for ${ids.length} events:`, errCode(error));
}

export async function runHubPushCron(deps: HubPushCronDeps): Promise<HubPushCronResult> {
  const empty = { reminders: 0, claimed: 0, devices: 0, sent: 0, failed: 0, disabled: 0, released: 0 };
  if (!deps.send) return { ...empty, skipped: true };
  const send = deps.send;

  const clockNow = deps.nowMs ?? Date.now;
  const startedAt = clockNow();
  const errors: Array<{ accountId?: string; error: string }> = [];

  // Reminders are best effort: a failure is logged and reported, the claim still runs.
  let reminders = 0;
  try {
    const { data, error } = await deps.db.rpc("hub_push_enqueue_agenda_reminders", {});
    if (error) {
      console.error(`${LOG} reminders failed:`, errCode(error));
      errors.push({ error: "reminders_failed" });
    } else reminders = typeof data === "number" ? data : 0;
  } catch (e) {
    console.error(`${LOG} reminders threw:`, errCode(e));
    errors.push({ error: "reminders_failed" });
  }

  const after = new Date(deps.now().getTime() - WINDOW_MS).toISOString();
  const { data, error } = await deps.db.rpc("claim_hub_client_pushes", { p_after: after, p_limit: CLAIM_BATCH_SIZE });
  if (error) {
    if (errors.length > 0 && deps.report) await deps.report({ failed: errors.length, errors });
    throw new HubPushCronError(`claim_hub_client_pushes failed: ${errCode(error)}`);
  }
  const rows = Array.isArray(data) ? data : [];
  const claimed = new Set(rows.map((r) => r.event_id)).size;
  const devices = new Set(flattenClaimed(rows).map((r) => r.device_token)).size;

  // Language per workspace, looked up once per run; any failure is pt.
  const langs = new Map<string, Lang>();
  if (deps.workspaceLang) {
    const lookup = deps.workspaceLang;
    const ids = [...new Set(rows.map((r) => r.conta_id))];
    const resolved = await Promise.all(ids.map((id) => lookup(id).catch(() => "pt" as Lang)));
    ids.forEach((id, i) => langs.set(id, resolved[i] === "en" ? "en" : "pt"));
  }
  const pushes = buildHubPushes(rows, (id) => langs.get(id) ?? "pt");

  let sent = 0, failed = 0, released = 0;
  const deadTokens = new Set<string>();
  const attempted = new Set<number>();

  for (let i = 0; i < pushes.length; i++) {
    if (clockNow() - startedAt > SEND_DEADLINE_MS) {
      // Only events no device was reached for: a device that already buzzed
      // must not get the same event again next minute.
      const ids = [...new Set(pushes.slice(i).flatMap((p) => p.eventIds))].filter((id) => !attempted.has(id));
      released = ids.length;
      await releaseEvents(deps.db, ids);
      break;
    }
    const push = pushes[i];
    for (const id of push.eventIds) attempted.add(id);
    const clienteId = String(push.message.data?.cliente_id ?? "");
    let detail: string;
    try {
      const res = await send(push.token, push.environment, push.message);
      if (res.ok) {
        sent++;
        continue;
      }
      if (res.unregistered) {
        deadTokens.add(push.token);
        continue;
      }
      detail = `${res.status} ${res.reason}`;
    } catch (e) {
      // A thrown fetch error can embed the request URL, which holds the token.
      detail = `send_threw ${e instanceof Error ? e.name : "unknown"}`;
    }
    failed++;
    errors.push({ accountId: clienteId, error: detail });
    console.error(`${LOG} send failed for cliente=${clienteId}:`, detail);
  }

  if (deadTokens.size > 0) {
    const { error: disErr } = await deps.db
      .from("hub_push_devices")
      .update({ disabled_at: deps.now().toISOString() })
      .in("token", [...deadTokens]);
    if (disErr) console.error(`${LOG} disabling dead tokens failed:`, errCode(disErr));
  }

  if (errors.length > 0 && deps.report) await deps.report({ failed: errors.length, errors });
  return { reminders, claimed, devices, sent, failed, disabled: deadTokens.size, released, skipped: false };
}

interface HubPushCronHandlerDeps {
  cronSecret: string;
  run: (req: Request) => Promise<Response>;
  timingSafeEqual: (a: string, b: string) => boolean;
}

export function createHubPushCronHandler(deps: HubPushCronHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    if (!deps.timingSafeEqual(req.headers.get("x-cron-secret") ?? "", deps.cronSecret)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    return deps.run(req);
  };
}
