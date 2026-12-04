// Mesaas Rewind, Hub side (spec docs/superpowers/specs/2026-12-04-rewind-design.md, PR A).
// GET only: the published copy of the token's client rewind for the switch year (on when released
// or when the token's workspace is in the pilot list, `_shared/rewind/gate.ts`), with the data of
// its hidden slides removed server-side. The working copy is never served. Staff ("Ver como cliente") can view: GET is read only.

import { createJsonResponder } from "../_shared/http.ts";
import { hubAccessDenied, resolveHubAccess } from "../_shared/hub-token.ts";
import type { RewindSnapshot } from "../_shared/rewind/types.ts";
import { readRewindGate, rewindYearFor } from "../_shared/rewind/gate.ts";
import { removeHiddenSlides } from "../_shared/rewind/visibility.ts";

type DbClient = {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
  rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

export interface HubRewindHandlerDeps {
  buildCorsHeaders: (req: Request) => Record<string, string>;
  createDb: () => DbClient;
  now: () => string;
  rateLimit: (db: DbClient, key: string, max: number, windowSeconds: number) => Promise<boolean>;
}

export function createHubRewindHandler(deps: HubRewindHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = deps.buildCorsHeaders(req);
    const json = createJsonResponder(cors);

    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

    const token = new URL(req.url).searchParams.get("token");
    if (!token) return json({ error: "token required" }, 400);

    const db = deps.createDb();
    try {
      const access = await resolveHubAccess(db as never, req, token, deps.now());
      if (!access.ok) return hubAccessDenied(access.reason, { db, req, json, rateLimit: deps.rateLimit });
      const hubToken = access.token;

      const okRead = await deps.rateLimit(db, `hub-read:${hubToken.conta_id}:${hubToken.cliente_id}`, 300, 300);
      if (!okRead) return json({ error: "Muitas tentativas. Aguarde alguns minutos." }, 429);

      // Same gate as the CRM side (released, or the token's workspace is a pilot).
      const year = rewindYearFor(await readRewindGate(db, "hub-rewind"), hubToken.conta_id);
      if (year == null) return json({ error: "rewind_disabled" }, 404);

      // Only the published copy: the working copy (regenerated, screens toggled) is the agency's draft.
      const { data, error } = await db.from("rewinds")
        .select("id, year, published_at, published_hidden_slides, published_snapshot")
        .eq("conta_id", hubToken.conta_id)
        .eq("cliente_id", hubToken.cliente_id)
        .eq("scope", "cliente")
        .eq("year", year)
        .not("published_at", "is", null)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data || !data.published_snapshot) return json({ rewind: null });

      const hidden = (data.published_hidden_slides ?? []) as string[];
      const snapshot = data.published_snapshot as RewindSnapshot;
      // Never trust a stored row to be client-safe: only a client snapshot is ever served.
      if (snapshot?.scope !== "cliente") return json({ rewind: null });
      return json({
        rewind: {
          id: data.id,
          year: data.year,
          published_at: data.published_at,
          hidden_slides: hidden,
          snapshot: removeHiddenSlides(snapshot, hidden),
        },
      });
    } catch (err) {
      console.error("[hub-rewind] unexpected:", err instanceof Error ? err.message : String(err));
      return json({ error: "internal" }, 500);
    }
  };
}
