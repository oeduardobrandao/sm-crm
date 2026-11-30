import { createClient } from "npm:@supabase/supabase-js@2";
import { timingSafeEqual } from "../_shared/crypto.ts";
import { buildCorsHeaders } from "../_shared/cors.ts";
import { createJsonResponder } from "../_shared/http.ts";
import { createApnsClient } from "../_shared/apns.ts";
import { workspaceLang } from "../_shared/i18n/workspace-lang.ts";
import { reportCronFailure } from "../_shared/triage.ts";
import { createHubPushCronHandler, type HubPushCronDeps, HubPushCronError, runHubPushCron } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ??
  (() => {
    throw new Error("CRON_SECRET is required");
  })();

// Optional as a set: without all four the cron touches nothing and returns
// skipped. The Hub app has its own bundle id, so this reads APNS_HUB_BUNDLE_ID,
// never the staff app's APNS_BUNDLE_ID.
const APNS_KEY_ID = Deno.env.get("APNS_KEY_ID");
const APNS_TEAM_ID = Deno.env.get("APNS_TEAM_ID");
const APNS_PRIVATE_KEY = Deno.env.get("APNS_PRIVATE_KEY");
const APNS_HUB_BUNDLE_ID = Deno.env.get("APNS_HUB_BUNDLE_ID");

const apns = APNS_KEY_ID && APNS_TEAM_ID && APNS_PRIVATE_KEY && APNS_HUB_BUNDLE_ID
  ? createApnsClient({
    keyId: APNS_KEY_ID,
    teamId: APNS_TEAM_ID,
    privateKeyPem: APNS_PRIVATE_KEY,
    bundleId: APNS_HUB_BUNDLE_ID,
  })
  : null;

const CRON_NAME = "hub-push-cron";

Deno.serve(createHubPushCronHandler({
  cronSecret: CRON_SECRET,
  timingSafeEqual,
  run: async (req: Request): Promise<Response> => {
    const cors = buildCorsHeaders(req);
    const json = createJsonResponder(cors);

    // Bounded global fetch: a stalled PostgREST call must surface as a throw,
    // not hang until the runtime kills the isolate.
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
      const deps: HubPushCronDeps = {
        db: svc as unknown as HubPushCronDeps["db"],
        send: apns ? (token, environment, message) => apns.send(token, environment, message) : null,
        now: () => new Date(),
        workspaceLang: (contaId) => workspaceLang(svc, contaId),
        report: (detail) => reportCronFailure(svc, CRON_NAME, detail),
      };
      const result = await runHubPushCron(deps);
      return json({ success: true, ...result });
    } catch (e) {
      // Only our own errors carry a safe message; anything else (a DB or fetch error can name a
      // device token in the request URL) is logged and reported by name.
      const message = e instanceof HubPushCronError ? e.message : e instanceof Error ? e.name : "unknown";
      console.error(`[${CRON_NAME}] run failed:`, message);
      await reportCronFailure(svc, CRON_NAME, {
        failed: 1,
        errors: [{ error: message }],
      });
      return json({ error: "Internal server error" }, 500);
    }
  },
}));
