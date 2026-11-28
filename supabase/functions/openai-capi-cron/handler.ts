/**
 * Drains the openai_ads_events outbox to the OpenAI Conversions API, one event per request.
 * Dependency-injected so tests run without a network. Never logs or stores contact data,
 * hashes or response bodies: last_error holds only a short code.
 */
import { buildCapiEvent, type ClaimedRow } from "../_shared/openai-ads.ts";

export const BATCH_LIMIT = 50;
export const MAX_ATTEMPTS = 20;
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
}

export interface CapiReport {
  skipped?: "not_configured" | "switch_off";
  sent: number;
  failed: number;
  retried: number;
  deferred: number;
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

export async function runOpenAiCapiCron(deps: CapiDeps): Promise<CapiReport> {
  const report: CapiReport = { sent: 0, failed: 0, retried: 0, deferred: 0 };
  if (!deps.configured) return { ...report, skipped: "not_configured" };
  if (!deps.send) return { ...report, skipped: "switch_off" };

  const rows = await deps.claim(BATCH_LIMIT);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!(await deps.isGranted(row.user_id))) {
      await deps.mark(row.id, { status: "skipped", last_error: "consent_revoked", claimed_at: null });
      continue;
    }

    const attempts = row.attempts + 1;
    let status = 0;
    let retryAfter: string | null = null;
    let code: string | null = null;
    try {
      const event = await buildCapiEvent(row);
      const res = await deps.post({ integration_source: "mesaas", events: [event] });
      status = res.status;
      retryAfter = res.retryAfter;
    } catch (e) {
      code = errorCode(e);
    }

    const now = deps.now();
    if (code === null && status >= 200 && status < 300) {
      await deps.mark(row.id, {
        status: "sent",
        attempts,
        sent_at: now.toISOString(),
        last_error: null,
        claimed_at: null,
      });
      report.sent++;
      continue;
    }

    const retryable = code !== null || status === 429 || status >= 500;
    const lastError = code ?? `http_${status}`;
    if (!retryable || attempts >= MAX_ATTEMPTS) {
      await deps.mark(row.id, { status: "failed", attempts, last_error: lastError, claimed_at: null });
      report.failed++;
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

    if (status === 429) {
      // Rate limited: stop and hand the unprocessed claims back instead of waiting out the lease.
      for (const rest of rows.slice(i + 1)) {
        await deps.mark(rest.id, { status: "pending", claimed_at: null });
        report.deferred++;
      }
      break;
    }
  }
  return report;
}
