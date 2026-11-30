import { assert, assertEquals } from "./assert.ts";
import {
  alertFor,
  AUTH_ERROR_MESSAGE,
  type CapiDeps,
  FAILED_ROWS_MESSAGE,
  runOpenAiCapiCron,
  type RowPatch,
} from "../openai-capi-cron/handler.ts";
import type { ClaimedRow } from "../_shared/openai-ads.ts";

const NOW = new Date("2026-11-28T12:00:00.000Z");

function row(id: number, attempts = 0): ClaimedRow {
  return {
    id,
    event_key: `registration:u${id}`,
    event_type: "registration_completed",
    user_id: `00000000-0000-0000-0000-00000000000${id}`,
    amount_cents: null,
    currency: null,
    occurred_at: "2026-11-28T11:00:00.000Z",
    attempts,
    oppref: null,
    obref: null,
    email: "a@b.co",
    nome: "Ana Silva",
    telefone: null,
  };
}

function harness(rows: ClaimedRow[], over: Partial<CapiDeps> = {}) {
  const marks: Array<{ id: number; patch: RowPatch }> = [];
  const posts: unknown[] = [];
  const calls = { claim: 0, limit: 0 };
  const order: string[] = [];
  const deps: CapiDeps = {
    claim: (limit) => {
      calls.claim++;
      calls.limit = limit;
      return Promise.resolve(rows);
    },
    reserve: (id) => {
      order.push(`reserve:${id}`);
      return Promise.resolve(true);
    },
    mark: (id, patch) => {
      marks.push({ id, patch });
      return Promise.resolve(true);
    },
    post: (body) => {
      order.push("post");
      posts.push(body);
      return Promise.resolve({ status: 200, retryAfter: null });
    },
    now: () => NOW,
    send: true,
    configured: true,
    ...over,
  };
  return { deps, marks, posts, calls, order };
}

Deno.test("not configured: skipped, never claims", async () => {
  const h = harness([row(1)], { configured: false });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(r.skipped, "not_configured");
  assertEquals(h.calls.claim, 0);
});

Deno.test("switch off: skipped, never claims", async () => {
  const h = harness([row(1)], { send: false });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(r.skipped, "switch_off");
  assertEquals(h.calls.claim, 0);
});

Deno.test("2xx marks sent with the batch envelope", async () => {
  const h = harness([row(1)]);
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(h.calls.limit, 50);
  assertEquals(r.sent, 1);
  const body = h.posts[0] as { integration_source: string; events: unknown[] };
  assertEquals(body.integration_source, "mesaas");
  assertEquals(body.events.length, 1);
  assertEquals(h.marks[0].patch, {
    status: "sent",
    attempts: 1,
    sent_at: NOW.toISOString(),
    last_error: null,
    claimed_at: null,
  });
});

Deno.test("revoked between claim and POST: no post, skipped consent_revoked", async () => {
  const h = harness([row(1)], { reserve: () => Promise.resolve(false) });
  await runOpenAiCapiCron(h.deps);
  assertEquals(h.posts.length, 0);
  assertEquals(h.marks[0].patch.status, "skipped");
  assertEquals(h.marks[0].patch.last_error, "consent_revoked");
  assertEquals(h.marks[0].patch.claimed_at, null);
});

Deno.test("429 with Retry-After seconds: pending, stops, releases the rest", async () => {
  const h = harness([row(1), row(2), row(3)], {
    post: (b) => {
      h.posts.push(b);
      return Promise.resolve({ status: 429, retryAfter: "120" });
    },
  });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(h.posts.length, 1);
  assertEquals(h.marks[0], {
    id: 1,
    patch: {
      status: "pending",
      attempts: 1,
      next_attempt_at: new Date(NOW.getTime() + 120_000).toISOString(),
      last_error: "http_429",
      claimed_at: null,
    },
  });
  // The whole released batch waits out the Retry-After, not only the row that got the 429.
  const until = new Date(NOW.getTime() + 120_000).toISOString();
  assertEquals(h.marks.slice(1), [
    { id: 2, patch: { status: "pending", next_attempt_at: until, claimed_at: null } },
    { id: 3, patch: { status: "pending", next_attempt_at: until, claimed_at: null } },
  ]);
  assertEquals(r.retried, 1);
  assertEquals(r.deferred, 2);
});

Deno.test("429 without Retry-After: the released rows take the same backoff as the row", async () => {
  const h = harness([row(1, 2), row(2)], {
    post: () => Promise.resolve({ status: 429, retryAfter: null }),
  });
  await runOpenAiCapiCron(h.deps);
  const until = new Date(NOW.getTime() + 8 * 60_000).toISOString();
  assertEquals(h.marks[0].patch.next_attempt_at, until);
  assertEquals(h.marks[1], { id: 2, patch: { status: "pending", next_attempt_at: until, claimed_at: null } });
});

Deno.test("429 on the last attempt fails the row and still defers the released rows", async () => {
  const h = harness([row(1, 19), row(2)], {
    post: () => Promise.resolve({ status: 429, retryAfter: "300" }),
  });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(h.marks[0].patch.status, "failed");
  assertEquals(h.marks[1], {
    id: 2,
    patch: {
      status: "pending",
      next_attempt_at: new Date(NOW.getTime() + 300_000).toISOString(),
      claimed_at: null,
    },
  });
  assertEquals(r.deferred, 1);
});

Deno.test("reserve runs after the build, right before each POST", async () => {
  const h = harness([row(1), row(2)]);
  await runOpenAiCapiCron(h.deps);
  assertEquals(h.order, ["reserve:1", "post", "reserve:2", "post"]);
});

Deno.test("sent but the row was no longer processing: counted as unrecorded, not as sent", async () => {
  const h = harness([row(1), row(2)], {
    mark: (id, patch) => {
      h.marks.push({ id, patch });
      return Promise.resolve(id !== 1);
    },
  });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(h.posts.length, 2);
  assertEquals(r.sent, 1);
  assertEquals(r.unrecorded, 1);
  // Never a second write that would overwrite what the revoke or the expiry recorded.
  assertEquals(h.marks.length, 2);
});

Deno.test("429 with an HTTP date Retry-After", async () => {
  const when = new Date(NOW.getTime() + 90_000);
  const h = harness([row(1)], {
    post: () => Promise.resolve({ status: 429, retryAfter: when.toUTCString() }),
  });
  await runOpenAiCapiCron(h.deps);
  assertEquals(h.marks[0].patch.next_attempt_at, when.toISOString());
});

Deno.test("429 with unparseable Retry-After falls back to backoff", async () => {
  const h = harness([row(1, 2)], {
    post: () => Promise.resolve({ status: 429, retryAfter: "soon" }),
  });
  await runOpenAiCapiCron(h.deps);
  // attempts becomes 3 -> 2^3 minutes
  assertEquals(h.marks[0].patch.next_attempt_at, new Date(NOW.getTime() + 8 * 60_000).toISOString());
});

Deno.test("400 fails with http_400", async () => {
  const h = harness([row(1)], { post: () => Promise.resolve({ status: 400, retryAfter: null }) });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(r.failed, 1);
  assertEquals(h.marks[0].patch.status, "failed");
  assertEquals(h.marks[0].patch.last_error, "http_400");
  assertEquals(h.marks[0].patch.claimed_at, null);
});

Deno.test("503 goes back to pending with backoff and attempts+1", async () => {
  const h = harness([row(1, 3)], { post: () => Promise.resolve({ status: 503, retryAfter: null }) });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(r.retried, 1);
  assertEquals(h.marks[0].patch, {
    status: "pending",
    attempts: 4,
    next_attempt_at: new Date(NOW.getTime() + 16 * 60_000).toISOString(),
    last_error: "http_503",
    claimed_at: null,
  });
});

Deno.test("backoff is capped at 6 hours", async () => {
  const h = harness([row(1, 18)], { post: () => Promise.resolve({ status: 500, retryAfter: null }) });
  await runOpenAiCapiCron(h.deps);
  assertEquals(h.marks[0].patch.next_attempt_at, new Date(NOW.getTime() + 6 * 3_600_000).toISOString());
});

Deno.test("503 at attempts 19 fails", async () => {
  const h = harness([row(1, 19)], { post: () => Promise.resolve({ status: 503, retryAfter: null }) });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(r.failed, 1);
  assertEquals(h.marks[0].patch.status, "failed");
  assertEquals(h.marks[0].patch.attempts, 20);
  assertEquals(h.marks[0].patch.last_error, "http_503");
});

Deno.test("thrown timeout goes back to pending; other throws are network", async () => {
  const t = harness([row(1)], {
    post: () => Promise.reject(new DOMException("t", "TimeoutError")),
  });
  await runOpenAiCapiCron(t.deps);
  assertEquals(t.marks[0].patch.status, "pending");
  assertEquals(t.marks[0].patch.last_error, "timeout");
  assertEquals(t.marks[0].patch.attempts, 1);

  const n = harness([row(1)], { post: () => Promise.reject(new TypeError("boom: a@b.co")) });
  await runOpenAiCapiCron(n.deps);
  assertEquals(n.marks[0].patch.last_error, "network");
  assert(!JSON.stringify(n.marks).includes("a@b.co"));
});

Deno.test("deadline: stops and releases the remaining claims", async () => {
  let t = NOW.getTime();
  const h = harness([row(1), row(2), row(3)], {
    deadlineMs: 1000,
    now: () => new Date(t),
    post: (b) => {
      h.posts.push(b);
      t += 2000;
      return Promise.resolve({ status: 200, retryAfter: null });
    },
  });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(h.posts.length, 1);
  assertEquals(r.sent, 1);
  assertEquals(r.deferred, 2);
  assertEquals(h.marks.slice(1), [
    { id: 2, patch: { status: "pending", claimed_at: null } },
    { id: 3, patch: { status: "pending", claimed_at: null } },
  ]);
});

Deno.test("isolation: a throwing reserve does not strand the next row; run reports failure", async () => {
  const h = harness([row(1), row(2)], {
    reserve: (id) => (id === 1 ? Promise.reject(new Error("db")) : Promise.resolve(true)),
  });
  let threw = false;
  try {
    await runOpenAiCapiCron(h.deps);
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(h.posts.length, 1);
  assertEquals(h.marks[0], { id: 1, patch: { status: "pending", claimed_at: null } });
  assertEquals(h.marks[1].patch.status, "sent");
});

Deno.test("isolation: a throwing mark is swallowed on the fallback too", async () => {
  const h = harness([row(1), row(2)], {
    mark: (id) => (id === 1 ? Promise.reject(new Error("db")) : Promise.resolve(true)),
  });
  let threw = false;
  try {
    await runOpenAiCapiCron(h.deps);
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(h.posts.length, 2);
});

Deno.test("build error: failed build_error, never posted", async () => {
  const bad = { ...row(1), nome: 5 as unknown as string };
  const h = harness([bad]);
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(h.posts.length, 0);
  assertEquals(h.order, []);
  assertEquals(r.failed, 1);
  assertEquals(h.marks[0].patch.last_error, "build_error");
  assertEquals(h.marks[0].patch.status, "failed");
});

for (const status of [401, 403]) {
  Deno.test(`${status}: pending without spending an attempt, stops, releases the rest`, async () => {
    const h = harness([row(1, 2), row(2), row(3)], {
      post: (b) => {
        h.posts.push(b);
        return Promise.resolve({ status, retryAfter: null });
      },
    });
    const r = await runOpenAiCapiCron(h.deps);
    assertEquals(h.posts.length, 1);
    assertEquals(h.marks[0], {
      id: 1,
      patch: {
        status: "pending",
        next_attempt_at: new Date(NOW.getTime() + 8 * 60_000).toISOString(),
        last_error: `http_${status}`,
        claimed_at: null,
      },
    });
    assertEquals(h.marks.slice(1), [
      { id: 2, patch: { status: "pending", claimed_at: null } },
      { id: 3, patch: { status: "pending", claimed_at: null } },
    ]);
    assertEquals(r.failed, 0);
    assertEquals(r.retried, 1);
    assertEquals(r.deferred, 2);
    assertEquals(r.authError, `http_${status}`);
  });

  Deno.test(`${status} at attempts 19 never fails the row`, async () => {
    const h = harness([row(1, 19)], { post: () => Promise.resolve({ status, retryAfter: null }) });
    const r = await runOpenAiCapiCron(h.deps);
    assertEquals(r.failed, 0);
    assertEquals(h.marks[0].patch.status, "pending");
    assertEquals(h.marks[0].patch.attempts, undefined);
  });
}

Deno.test("408 is retried, not failed", async () => {
  const h = harness([row(1)], { post: () => Promise.resolve({ status: 408, retryAfter: null }) });
  const r = await runOpenAiCapiCron(h.deps);
  assertEquals(r.failed, 0);
  assertEquals(h.marks[0].patch.status, "pending");
  assertEquals(h.marks[0].patch.last_error, "http_408");
});

Deno.test("alert: none for a clean run", async () => {
  const h = harness([row(1)]);
  assertEquals(alertFor(await runOpenAiCapiCron(h.deps)), null);
  assertEquals(alertFor({ sent: 0, failed: 0, retried: 0, deferred: 0, unrecorded: 0, failedByCode: {}, skipped: "switch_off" }), null);
});

Deno.test("alert: auth error is reported with a constant message", async () => {
  const h = harness([row(1), row(2)], { post: () => Promise.resolve({ status: 401, retryAfter: null }) });
  const alert = alertFor(await runOpenAiCapiCron(h.deps));
  assert(alert !== null);
  assertEquals(alert.errors, [{ error: AUTH_ERROR_MESSAGE }]);
  assertEquals(alert.failed, 0);
  assertEquals(alert.context?.auth_error, "http_401");
});

Deno.test("alert: failed rows are counted by code", async () => {
  let n = 0;
  const h = harness([row(1), row(2), row(3)], {
    post: () => Promise.resolve({ status: n++ === 2 ? 200 : 400, retryAfter: null }),
  });
  const r = await runOpenAiCapiCron(h.deps);
  const alert = alertFor(r);
  assert(alert !== null);
  assertEquals(alert.errors, [{ error: FAILED_ROWS_MESSAGE }]);
  assertEquals(alert.failed, 2);
  assertEquals(alert.context?.failed_by_code, { http_400: 2 });
  assertEquals(alert.context?.sent, 1);
});

Deno.test("alert: holds no contact data, ids, event keys or hashes", async () => {
  const rows = [row(1), row(2)];
  rows[0].telefone = "+5511999990000";
  let n = 0;
  const h = harness(rows, {
    post: () => Promise.resolve({ status: n++ === 0 ? 400 : 403, retryAfter: null }),
  });
  const alert = alertFor(await runOpenAiCapiCron(h.deps));
  const text = JSON.stringify(alert);
  for (const needle of ["a@b.co", "Ana", "5511999990000", "registration:", rows[0].user_id, rows[1].user_id]) {
    assert(!text.includes(needle), `alert leaked ${needle}`);
  }
  assert(!/[0-9a-f]{32,}/.test(text), "alert holds a hash");
});
