/**
 * Drains the openai_ads_events outbox to the OpenAI Conversions API, one event per request.
 * Dependency-injected so tests run without a network. Never logs or stores contact data,
 * hashes or response bodies: last_error holds only a short code.
 */
import { buildCapiEvent, type ClaimedRow } from "../_shared/openai-ads.ts";
import type { CronFailureDetail } from "../_shared/notify.ts";

export const BATCH_LIMIT = 50;
export const MAX_ATTEMPTS = 20;
export const DEFAULT_DEADLINE_MS = 100_000;
const MAX_BACKOFF_MS = 6 * 3_600_000;

export interface RowPatch {
  status: "pending" | "sent" | "skipped" | "failed";
  attempts?: number;
  next_attempt_at?: string;
  last_error?: string | null;
  sent_at?: string;
  claimed_at: null;
}

export interface CapiDeps {
  claim(limit: number): Promise<ClaimedRow[]>;
  isGranted(userId: string): Promise<boolean>;
  mark(id: number, patch: RowPatch): Promise<void>;
  post(body: unknown): Promise<{ status: number; retryAfter: string | null }>;
  now(): Date;
  send: boolean;
  configured: boolean;
  /** Time budget of one run; past it the rest of the claim goes back to pending. Default 100s. */
  deadlineMs?: number;
}

export interface CapiReport {
  skipped?: "not_configured" | "switch_off";
  sent: number;
  failed: number;
  retried: number;
  deferred: number;
  /** Rows marked failed in this run, by short code (e.g. http_400, build_error). */
  failedByCode: Record<string, number>;
  /** Set when OpenAI answered 401/403: the run stopped and the row went back to pending. */
  authError?: "http_401" | "http_403";
}

/** Constant messages so the triage signature dedups across runs. */
export const AUTH_ERROR_MESSAGE = "openai-capi-cron: OpenAI rejected the API key (401/403)";
export const FAILED_ROWS_MESSAGE = "openai-capi-cron: conversions marked failed";

/**
 * Turns a run report into a triage alert, or null when nothing needs attention. Holds only
 * counts and short codes: never the key, a row id, an event key, a user id, contact data or a hash.
 */
export function alertFor(report: CapiReport): CronFailureDetail | null {
  if (!report.authError && report.failed === 0) return null;
  const errors: Array<{ error: string }> = [];
  if (report.authError) errors.push({ error: AUTH_ERROR_MESSAGE });
  if (report.failed > 0) errors.push({ error: FAILED_ROWS_MESSAGE });
  return {
    failed: report.failed,
    errors,
    context: {
      ...(report.authError ? { auth_error: report.authError } : {}),
      failed_by_code: { ...report.failedByCode },
      sent: report.sent,
      retried: report.retried,
      deferred: report.deferred,
    },
  };
}

function isAuthStatus(status: number): status is 401 | 403 {
  return status === 401 || status === 403;
}

function countFailed(report: CapiReport, code: string): void {
  report.failed++;
  report.failedByCode[code] = (report.failedByCode[code] ?? 0) + 1;
}

function backoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 60_000, MAX_BACKOFF_MS);
}

/** Retry-After as delta-seconds or an HTTP date; null when absent or unusable. */
function retryAfterMs(raw: string | null, now: Date): number | null {
  const v = raw?.trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now.getTime());
}

function errorCode(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
}

/** Hands unprocessed claims back to pending (best effort: the 10-minute lease is the backstop). */
async function release(deps: CapiDeps, rows: ClaimedRow[], report: CapiReport): Promise<void> {
  for (const rest of rows) {
    try {
      await deps.mark(rest.id, { status: "pending", claimed_at: null });
    } catch {
      // swallowed: the lease expiry returns it
    }
    report.deferred++;
  }
}

export async function runOpenAiCapiCron(deps: CapiDeps): Promise<CapiReport> {
  const report: CapiReport = { sent: 0, failed: 0, retried: 0, deferred: 0, failedByCode: {} };
  if (!deps.configured) return { ...report, skipped: "not_configured" };
  if (!deps.send) return { ...report, skipped: "switch_off" };

  const started = deps.now().getTime();
  const deadlineMs = deps.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const rows = await deps.claim(BATCH_LIMIT);
  let rowErrors = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (deps.now().getTime() - started > deadlineMs) {
      await release(deps, rows.slice(i), report);
      break;
    }
    try {
      const stop = await processRow(deps, row, report);
      if (stop) {
        // Rate limited or key rejected: stop and hand the unprocessed claims back instead of
        // waiting out the lease (with a bad key every further POST would fail the same way).
        await release(deps, rows.slice(i + 1), report);
        break;
      }
    } catch {
      // One row's DB failure must not strand the rest. Details stay out of logs and errors.
      rowErrors++;
      try {
        await deps.mark(row.id, { status: "pending", claimed_at: null });
      } catch {
        // swallowed: the lease expiry returns it
      }
    }
  }
  if (rowErrors > 0) throw new Error(`openai-capi-cron: ${rowErrors} row(s) hit a database error`);
  return report;
}

/** Returns true when the run must stop (429, 401, 403). */
async function processRow(deps: CapiDeps, row: ClaimedRow, report: CapiReport): Promise<boolean> {
  if (!(await deps.isGranted(row.user_id))) {
    await deps.mark(row.id, { status: "skipped", last_error: "consent_revoked", claimed_at: null });
    return false;
  }

  let event;
  try {
    event = await buildCapiEvent(row);
  } catch {
    await deps.mark(row.id, { status: "failed", last_error: "build_error", claimed_at: null });
    countFailed(report, "build_error");
    return false;
  }

  const attempts = row.attempts + 1;
  let status = 0;
  let retryAfter: string | null = null;
  let code: string | null = null;
  try {
    const res = await deps.post({ integration_source: "mesaas", events: [event] });
    status = res.status;
    retryAfter = res.retryAfter;
  } catch (e) {
    code = errorCode(e);
  }

  const now = deps.now();
  if (code === null && status >= 200 && status < 300) {
    // A re-send after a failed mark is safe: OpenAI dedups on the same event id.
    await deps.mark(row.id, {
      status: "sent",
      attempts,
      sent_at: now.toISOString(),
      last_error: null,
      claimed_at: null,
    });
    report.sent++;
    return false;
  }

  const lastError = code ?? `http_${status}`;
  if (code === null && isAuthStatus(status)) {
    // A rotated, revoked or mistyped key is an operator problem, not the event's: the row goes
    // back to pending without spending an attempt, so it retries until the claim's expiry.
    await deps.mark(row.id, {
      status: "pending",
      next_attempt_at: new Date(now.getTime() + backoffMs(row.attempts + 1)).toISOString(),
      last_error: lastError,
      claimed_at: null,
    });
    report.retried++;
    report.authError = lastError as "http_401" | "http_403";
    return true;
  }

  const retryable = code !== null || status === 429 || status === 408 || status >= 500;
  if (!retryable || attempts >= MAX_ATTEMPTS) {
    await deps.mark(row.id, { status: "failed", attempts, last_error: lastError, claimed_at: null });
    countFailed(report, lastError);
  } else {
    const wait = (status === 429 ? retryAfterMs(retryAfter, now) : null) ?? backoffMs(attempts);
    await deps.mark(row.id, {
      status: "pending",
      attempts,
      next_attempt_at: new Date(now.getTime() + wait).toISOString(),
      last_error: lastError,
      claimed_at: null,
    });
    report.retried++;
  }
  return status === 429;
}
