import type { JsonResponder } from "../_shared/http.ts";
import { HUB_SESSION_HEADER, hubAccessDenied, sha256Hex } from "../_shared/hub-token.ts";
import { getClientIP } from "../_shared/rate-limit.ts";
import { hubLoginText } from "../_shared/i18n/catalogs/hub-login.ts";
import { errorCode, MAX_SESSION_LENGTH } from "./logic.ts";
import type { DbClient, HubAuthDeps } from "./handler.ts";

// Push of the Mesaas Hub app: the device registers under the person's session and reads or
// writes its own switches. The session is resolved in SQL (the RPCs take its hash); a device
// token, a session or an e-mail is never logged or echoed.
export const PUSH_ACTIONS = ["register_device", "unregister_device", "get_push_prefs", "set_push_pref"] as const;
export type PushAction = (typeof PUSH_ACTIONS)[number];

export const isPushAction = (action: unknown): action is PushAction =>
  typeof action === "string" && (PUSH_ACTIONS as readonly string[]).includes(action);

const text = hubLoginText("pt");

const MAX_TOKEN = 512;
const MAX_VERSION = 32;

interface PushCtx {
  deps: HubAuthDeps;
  db: DbClient;
  req: Request;
  json: JsonResponder;
  body: Record<string, unknown>;
}

const validToken = (v: unknown): v is string => typeof v === "string" && v.length >= 1 && v.length <= MAX_TOKEN;

export async function handlePushAction(action: PushAction, ctx: PushCtx): Promise<Response> {
  const { deps, db, req, json, body } = ctx;
  const bad = () => json({ error: text.badRequest }, 400);

  // 1. Shape of the body (400) before the session or any limit is touched.
  let rpc: string;
  let params: Record<string, unknown>;
  let limit: { key: string; max: number; win: number };
  const ip = getClientIP(req);
  if (action === "register_device") {
    const { token, platform, environment, app_version: version } = body;
    if (!validToken(token)) return bad();
    if (platform !== "ios" && platform !== "android") return bad();
    if (environment !== "sandbox" && environment !== "production") return bad();
    if (version !== undefined && version !== null && (typeof version !== "string" || version.length > MAX_VERSION)) {
      return bad();
    }
    rpc = "hub_push_register_device";
    params = {
      p_token: token,
      p_platform: platform,
      p_environment: environment,
      p_app_version: typeof version === "string" ? version : null,
    };
    limit = { key: `hub-app-device:ip:${ip}`, max: 30, win: 600 };
  } else if (action === "unregister_device") {
    if (!validToken(body.token)) return bad();
    rpc = "hub_push_unregister_device";
    params = { p_token: body.token };
    limit = { key: `hub-app-device:ip:${ip}`, max: 30, win: 600 };
  } else if (action === "get_push_prefs") {
    rpc = "hub_push_prefs_get";
    params = {};
    limit = { key: `hub-app-prefs:ip:${ip}`, max: 60, win: 600 };
  } else {
    if (typeof body.type !== "string" || body.type.length === 0 || typeof body.enabled !== "boolean") return bad();
    rpc = "hub_push_pref_set";
    params = { p_type: body.type, p_enabled: body.enabled };
    limit = { key: `hub-app-prefs:ip:${ip}`, max: 60, win: 600 };
  }

  // 2. Session header, exactly as app_hubs answers a missing or oversized one.
  const loginRequired = () => hubAccessDenied("login_required", { db, req, json, rateLimit: deps.rateLimit });
  const raw = req.headers.get(HUB_SESSION_HEADER);
  if (!raw || raw.length > MAX_SESSION_LENGTH) return await loginRequired();

  // 3. Rate limit, then 4. the RPC.
  if (!(await deps.rateLimit(db, limit.key, limit.max, limit.win))) return json({ error: text.tooMany }, 429);
  try {
    const { data, error } = await db.rpc(rpc, { p_session_hash: await sha256Hex(raw), ...params });
    if (error) {
      console.error(`[hub-auth] ${rpc} failed`, errorCode(error));
      return json({ error: text.internal }, 500);
    }
    if (action === "unregister_device") return json({ ok: true });
    if (action === "get_push_prefs") {
      const prefs = typeof data === "object" && data !== null ? (data as { prefs?: unknown }).prefs : undefined;
      if (data === null) return await loginRequired();
      if (typeof prefs !== "object" || prefs === null) return json({ error: text.internal }, 500);
      return json({ ok: true, prefs });
    }
    if (data === "ok") return json({ ok: true });
    if (data === "no_session") return await loginRequired();
    if (data === "staff") {
      // A staff session never writes: no debit (a client bug, not a guess).
      return await hubAccessDenied("staff_read_only", {
        db,
        req,
        json,
        rateLimit: () => Promise.resolve(true),
      });
    }
    if (data === "bad_type" && action === "set_push_pref") return bad();
    console.error(`[hub-auth] ${rpc} unexpected answer`);
    return json({ error: text.internal }, 500);
  } catch (err) {
    console.error(`[hub-auth] ${rpc} threw`, errorCode(err));
    return json({ error: text.internal }, 500);
  }
}
