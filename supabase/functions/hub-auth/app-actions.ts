import type { JsonResponder } from "../_shared/http.ts";
import { HUB_SESSION_HEADER, hubAccessDenied, sha256Hex } from "../_shared/hub-token.ts";
import { getClientIP } from "../_shared/rate-limit.ts";
import { resolveLang } from "../_shared/i18n/lang.ts";
import { hubLoginText } from "../_shared/i18n/catalogs/hub-login.ts";
import { CODE_RE, errorCode, MAX_SESSION_LENGTH, normalizeEmail, parseAppReviewLogin } from "./logic.ts";
import type { DbClient, HubAuthDeps } from "./handler.ts";
import { handlePushAction, isPushAction, PUSH_ACTIONS } from "./push-actions.ts";

// Login of the Mesaas Hub app: by e-mail, with no workspace or link. No workspace is known
// on these paths, so limits and errors speak pt (the code e-mail itself uses the language of
// the person's workspaces, resolved inside the deferred work).
// The push actions (device and switches) share the same gate: no workspace, the session header.
const APP_ACTIONS = ["app_request_code", "app_verify_code", "app_hubs", ...PUSH_ACTIONS] as const;
export type AppAction = (typeof APP_ACTIONS)[number];

export const isAppAction = (action: unknown): action is AppAction =>
  typeof action === "string" && (APP_ACTIONS as readonly string[]).includes(action);

/** Kill switch (edge secret HUB_APP_LOGIN): enabled only by the exact value "on". */
export const isAppLoginOn = (value: string | undefined | null): boolean => value === "on";

const text = hubLoginText("pt");

interface AppCtx {
  deps: HubAuthDeps;
  db: DbClient;
  req: Request;
  json: JsonResponder;
  body: Record<string, unknown>;
}

export function handleAppAction(action: AppAction, ctx: AppCtx): Promise<Response> {
  // Read on every request. Off: the same bytes as on, with no limit debit, RPC, e-mail or defer.
  if (!isAppLoginOn(ctx.deps.appLoginSwitch())) {
    if (action === "app_request_code") return Promise.resolve(ctx.json({ ok: true }));
    if (action === "app_verify_code") return Promise.resolve(ctx.json({ ok: false }));
    // The team's list outlives the client login switch: only staff entries, and the same 401
    // bytes as a missing session for anyone else.
    if (action === "app_hubs") return hubs(ctx, true);
    // login_required without a limit debit: no rateLimit and no db handed to hubAccessDenied.
    return hubAccessDenied("login_required", {
      db: ctx.db,
      req: ctx.req,
      json: ctx.json,
      rateLimit: () => Promise.resolve(true),
    });
  }
  if (isPushAction(action)) return handlePushAction(action, ctx);
  if (action === "app_request_code") return requestCode(ctx);
  if (action === "app_verify_code") return verifyCode(ctx);
  return hubs(ctx, false);
}

async function requestCode({ deps, db, req, json, body }: AppCtx): Promise<Response> {
  // Enumeration safety, as the web request_code: past the limits every outcome (eligible,
  // not eligible, capped, malformed, RPC or send failure) answers the same bytes, and the
  // IP limit is debited before the body's email is looked at.
  const ip = getClientIP(req);
  if (!(await deps.rateLimit(db, `hub-app-req:ip:${ip}`, 20, 3600))) return json({ error: text.tooMany }, 429);
  const email = normalizeEmail(body.email);
  if (!email) return json({ ok: true });
  if (!(await deps.rateLimit(db, `hub-app-req:email:${email}`, 5, 3600))) return json({ error: text.tooMany }, 429);

  // Issue and send run off the response path (timing would leak eligibility). Never rejects.
  deps.defer((async () => {
    try {
      // Apple's App Review address gets the fixed code from the secrets instead of a random
      // one, and no email (the reviewer has no inbox). The issue RPC still runs, so the
      // address must be a listed person and the per-row and daily attempt caps still apply.
      const s = deps.appReviewSecrets();
      const review = parseAppReviewLogin(s.email, s.code);
      if (review === null && (s.email?.trim() || s.code?.trim())) {
        // Set but unusable: the address would silently get a random code by email. No values.
        console.warn("[hub-auth] review login secrets set but malformed");
      }
      const isReview = review !== null && review.email === email;
      const code = isReview ? review.code : deps.generateCode();
      const { data, error } = await db.rpc("hub_app_login_issue", { p_email: email, p_code: code });
      if (error) {
        console.error("[hub-auth] hub_app_login_issue failed", errorCode(error));
        return;
      }
      if (data !== true) return; // not eligible, malformed or capped: no email
      if (isReview) return;

      let lang = resolveLang("pt");
      try {
        const res = await db.rpc("hub_app_email_lang", { p_email: email });
        if (res.error) console.error("[hub-auth] hub_app_email_lang failed", errorCode(res.error));
        else lang = resolveLang(res.data);
      } catch (err) {
        console.error("[hub-auth] hub_app_email_lang threw", errorCode(err));
      }
      try {
        await deps.sendAppCodeEmail({ to: email, code, lang });
      } catch {
        console.error("[hub-auth] app login code email failed");
      }
    } catch (err) {
      console.error("[hub-auth] app_request_code background work threw", errorCode(err));
    }
  })());
  return json({ ok: true });
}

async function verifyCode({ deps, db, req, json, body }: AppCtx): Promise<Response> {
  if (!(await deps.rateLimit(db, `hub-app-verify:ip:${getClientIP(req)}`, 10, 600))) {
    return json({ error: text.tooMany }, 429);
  }
  const email = normalizeEmail(body.email);
  const code = body.code;
  // The RPC raises on a NULL code, so a bad shape never reaches it.
  if (!email || typeof code !== "string" || !CODE_RE.test(code)) return json({ ok: false });

  const session = deps.generateSessionToken();
  try {
    const { data, error } = await db.rpc("hub_app_login_verify", {
      p_email: email,
      p_code: code,
      p_session_hash: await sha256Hex(session),
    });
    if (error) {
      console.error("[hub-auth] hub_app_login_verify failed", errorCode(error));
      return json({ error: text.internal }, 500);
    }
    const ok = typeof data === "object" && data !== null && (data as { ok?: unknown }).ok === true;
    return ok ? json({ ok: true, session }) : json({ ok: false });
  } catch (err) {
    console.error("[hub-auth] hub_app_login_verify threw", errorCode(err));
    return json({ error: text.internal }, 500);
  }
}

async function hubs({ deps, db, req, json }: AppCtx, staffEntriesOnly: boolean): Promise<Response> {
  // Switch off (staffEntriesOnly): a refusal never debits hub-badsession, like the old switch-off 401.
  const denied = () =>
    hubAccessDenied("login_required", {
      db,
      req,
      json,
      rateLimit: staffEntriesOnly ? () => Promise.resolve(true) : deps.rateLimit,
    });
  const raw = req.headers.get(HUB_SESSION_HEADER);
  if (!raw || raw.length > MAX_SESSION_LENGTH) return await denied();
  try {
    const { data, error } = await db.rpc("hub_app_hubs", {
      p_session_hash: await sha256Hex(raw),
      p_staff_entries_only: staffEntriesOnly,
    });
    if (error) {
      console.error("[hub-auth] hub_app_hubs failed", errorCode(error));
      // Switch off: a failure reads as no staff access, the same bytes as a missing session.
      return staffEntriesOnly ? await denied() : json({ error: text.internal }, 500);
    }
    if (data === null || typeof data !== "object") return await denied();
    return json(data);
  } catch (err) {
    console.error("[hub-auth] hub_app_hubs threw", errorCode(err));
    return staffEntriesOnly ? await denied() : json({ error: text.internal }, 500);
  }
}
