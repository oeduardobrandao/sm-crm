import { createClient } from "npm:@supabase/supabase-js@2";
import { buildCorsHeaders } from "../_shared/cors.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { hasPermissionFor } from "../_shared/permissions.ts";
import { effectivePlanFeature } from "../_shared/entitlements-rpc.ts";
import { createRewindHandler } from "./handler.ts";
import { loadClienteInput, loadWorkspaceInput } from "./load.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(createRewindHandler({
  buildCorsHeaders,
  // Service role; auth.getUser(token) validates the caller's JWT (verify_jwt = false in config.toml).
  createDb: () => createClient(SUPABASE_URL, SERVICE_ROLE_KEY),
  now: () => new Date(),
  loadClienteInput,
  loadWorkspaceInput,
  // deno-lint-ignore no-explicit-any
  rateLimit: (db, key, max, win) => checkRateLimit(db as any, key, max, win),
  hasPermission: (db, userId, ws, module, action) => hasPermissionFor(db, userId, ws, module, action),
  planFeature: async (db, ws, feature) => {
    try {
      // deno-lint-ignore no-explicit-any
      return await effectivePlanFeature(db as any, ws, feature);
    } catch (err) {
      console.error("[rewind] plan feature read failed:", err);
      return false;
    }
  },
}));
