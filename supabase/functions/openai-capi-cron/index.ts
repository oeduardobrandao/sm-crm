import { createClient } from "npm:@supabase/supabase-js@2";
import { buildCorsHeaders } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/crypto.ts";
import { createJsonResponder } from "../_shared/http.ts";
import { reportCronFailure } from "../_shared/triage.ts";
import { alertFor, type CapiDeps, runOpenAiCapiCron } from "./handler.ts";
import type { ClaimedRow } from "../_shared/openai-ads.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ??
  (() => {
    throw new Error("CRON_SECRET is required");
  })();

const CRON_NAME = "openai-capi-cron";
const ENDPOINT = "https://bzr.openai.com/v1/events";

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = buildCorsHeaders(req);
  const json = createJsonResponder(cors);

  if (!timingSafeEqual(req.headers.get("x-cron-secret") ?? "", CRON_SECRET)) {
    return json({ error: "Unauthorized" }, 401);
  }

  const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    global: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(input, {
          ...init,
          signal: init?.signal
            ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)])
            : AbortSignal.timeout(10_000),
        }),
    },
  });

  try {
    // Read per run: flipping a secret needs no deploy. Only the exact string "on" sends.
    const apiKey = Deno.env.get("OPENAI_CAPI_KEY");
    const pixelId = Deno.env.get("OPENAI_PIXEL_ID");
    const deps: CapiDeps = {
      configured: !!apiKey && !!pixelId,
      send: Deno.env.get("OPENAI_CAPI_SEND") === "on",
      now: () => new Date(),
      claim: async (limit) => {
        const { data, error } = await svc.rpc("openai_ads_claim", { p_limit: limit });
        if (error) throw new Error("openai_ads_claim failed");
        return (data ?? []) as ClaimedRow[];
      },
      reserve: async (id) => {
        const { data, error } = await svc.rpc("openai_ads_reserve", { p_id: id });
        if (error) throw new Error("openai_ads_reserve failed");
        return data === true;
      },
      mark: async (id, patch) => {
        // 0 rows matched is not an error (a revoke or the claim's expiry step made the row
        // terminal), but the caller needs to know: a send it could not record is counted.
        const { data, error } = await svc
          .from("openai_ads_events")
          .update(patch)
          .eq("id", id)
          .eq("status", "processing")
          .select("id");
        if (error) throw new Error("openai_ads_events update failed");
        return (data?.length ?? 0) > 0;
      },
      post: async (body) => {
        const res = await fetch(`${ENDPOINT}?pid=${encodeURIComponent(pixelId!)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        });
        // Body is never read, logged or stored.
        await res.body?.cancel();
        return { status: res.status, retryAfter: res.headers.get("retry-after") };
      },
    };
    const result = await runOpenAiCapiCron(deps);
    // A rejected key or rows marked failed still answer 200 (the run itself worked), but are
    // logged and triaged. The alert carries counts and short codes only.
    const alert = alertFor(result);
    if (alert) {
      console.error(`[${CRON_NAME}] ${alert.errors?.map((e) => e.error).join("; ")}`, alert.context);
      await reportCronFailure(svc, CRON_NAME, alert);
    }
    if (result.unrecorded > 0) {
      // Not an operator problem (nothing to fix), so no triage: a count in the log only.
      console.warn(`[${CRON_NAME}] ${result.unrecorded} send(s) landed after the row left processing`);
    }
    return json({ success: true, ...result });
  } catch (e) {
    console.error(`[${CRON_NAME}] run failed:`, e instanceof Error ? e.message : String(e));
    await reportCronFailure(svc, CRON_NAME, {
      failed: 1,
      errors: [{ error: e instanceof Error ? e.message : String(e) }],
    });
    return json({ error: "Cron run failed" }, 500);
  }
});
