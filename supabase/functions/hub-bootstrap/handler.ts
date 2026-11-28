import { createJsonResponder } from "../_shared/http.ts";
import { HUB_SESSION_HEADER, hubAccessDenied, resolveHubAccess, sha256Hex } from "../_shared/hub-token.ts";
import { effectivePlanFeature } from "../_shared/entitlements-rpc.ts";

type DbClient = {
  from: (table: string) => any;
  rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

interface HubBootstrapHandlerDeps {
  buildCorsHeaders: (req: Request) => Record<string, string>;
  createDb: () => DbClient;
  now: () => string;
  /** Sliding-window renewal. MUST NOT throw — a renewal failure must never
   *  break the client's portal. See index.ts for the timeout + catch wrapper. */
  touchToken: (token: string) => Promise<void>;
  /** Client-login session renewal. Same contract as touchToken: MUST NOT throw. */
  touchSession: (sessionHash: string) => Promise<void>;
  rateLimit: (db: DbClient, key: string, max: number, windowSeconds: number) => Promise<boolean>;
  /** `hub_paused_viewed`, keyed on the workspace id only (no client or person).
   *  Best-effort and fire-and-forget (EdgeRuntime.waitUntil in index.ts); a throw
   *  here never changes the paused answer. */
  trackPaused?: (contaId: string) => void;
}

// Anything but 'en' reads as Portuguese (null or an unknown value). A missing column is not
// covered: the select errors and `conta` comes back null (404), so deploy the migration first.
const workspaceLanguage = (value: unknown): "pt" | "en" => (value === "en" ? "en" : "pt");

const NEUTRAL_HUB_THEME = {
  customized: false,
  surface: "neutral",
  font_display: "fraunces",
  font_body: "instrument-sans",
  radius: "soft",
  card_style: "filled",
  logo_style: "round",
  logo_dark_url: null,
  hide_branding: false,
  default_appearance: "light",
};

type ThemeWorkspace = {
  hub_surface_theme?: string | null; hub_font_display?: string | null;
  hub_font_body?: string | null; hub_radius?: string | null;
  hub_card_style?: string | null; hub_logo_style?: string | null;
  hub_logo_dark_url?: string | null; hub_hide_branding?: boolean | null;
  hub_default_appearance?: string | null;
};

// When the plan lacks the feature, stored hub_* columns are IGNORED and neutral
// defaults are served instead — hide_branding: true must never reach a client
// whose workspace isn't entitled, and a plan downgrade reverts the portal's look
// instantly without any destructive write to the stored columns.
function buildHubTheme(conta: ThemeWorkspace, brandCustomization: boolean) {
  return brandCustomization
    ? {
        customized: true,
        surface: conta.hub_surface_theme ?? "neutral",
        font_display: conta.hub_font_display ?? "fraunces",
        font_body: conta.hub_font_body ?? "instrument-sans",
        radius: conta.hub_radius ?? "soft",
        card_style: conta.hub_card_style ?? "filled",
        logo_style: conta.hub_logo_style ?? "round",
        logo_dark_url: conta.hub_logo_dark_url ?? null,
        hide_branding: conta.hub_hide_branding ?? false,
        default_appearance: conta.hub_default_appearance ?? "light",
      }
    : NEUTRAL_HUB_THEME;
}

export function createHubBootstrapHandler(deps: HubBootstrapHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = deps.buildCorsHeaders(req);
    const json = createJsonResponder(cors);

    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

    const url = new URL(req.url);
    const workspaceSlug = url.searchParams.get("workspace");
    const token = url.searchParams.get("token");

    if (!workspaceSlug || !token) return json({ error: "workspace and token are required" }, 400);

    const db = deps.createDb();

    const { data: conta, error: contaError } = await db
      .from("workspaces")
      .select(
        "id, name, logo_url, brand_color, hub_enabled, hub_surface_theme, hub_font_display, " +
          "hub_font_body, hub_radius, hub_card_style, hub_logo_style, hub_logo_dark_url, " +
          "hub_hide_branding, hub_default_appearance, language",
      )
      .eq("slug", workspaceSlug)
      .maybeSingle();

    // A failed lookup is not a missing workspace: 500, so the Hub offers a retry instead of
    // telling the client the link is invalid.
    if (contaError) {
      console.error("[hub-bootstrap] workspace lookup failed", (contaError as { code?: unknown }).code ?? "unknown");
      return json({ error: "Erro interno." }, 500);
    }
    if (!conta) return json({ error: "Workspace não encontrado." }, 404);
    if (!conta.hub_enabled) return json({ error: "Hub desativado." }, 403);

    // Fail closed: an entitlements RPC hiccup must never break the client's portal —
    // same defence-in-depth principle as touchToken below. A failed lookup reads as
    // "not entitled": it hides the Mensagens nav item, the briefing's audio recorder,
    // or serves the neutral theme, never an error.
    const feature = async (key: string): Promise<boolean> => {
      try {
        return await effectivePlanFeature(db as any, conta.id, key);
      } catch {
        return false;
      }
    };

    // Pass conta.id as expectedContaId to preserve the slug<->token binding:
    // a token from workspace A must never be served under workspace B's slug.
    // conta.name doubles as the agency name of a paused answer (403 hub_paused,
    // which the Hub renders as PortalPausado).
    const access = await resolveHubAccess(db as any, req, token, deps.now(), conta.id, conta.name ?? null);
    if (!access.ok) {
      if (access.reason === "paused") {
        try {
          deps.trackPaused?.(conta.id);
        } catch {
          // Measurement only.
        }
      }
      if (access.reason === "login_required") {
        // Workspace data only (the login screen's look): nothing about the
        // client, and `clientes` is not queried before access is granted.
        const brand = await feature("feature_brand_customization");
        return json({
          error: "Login necessário.",
          code: "login_required",
          login: {
            workspace: {
              name: conta.name,
              logo_url: conta.logo_url,
              brand_color: conta.brand_color ?? "#1a1a2e",
              language: workspaceLanguage(conta.language),
            },
            hub_theme: buildHubTheme(conta, brand),
          },
        }, 401);
      }
      return await hubAccessDenied(access.reason, { db, req, json, rateLimit: deps.rateLimit });
    }
    const hubToken = access.token;

    const okRead = await deps.rateLimit(
      db, `hub-read:${hubToken.conta_id}:${hubToken.cliente_id}`, 300, 300,
    );
    if (!okRead) return json({ error: "Muitas tentativas. Aguarde alguns minutos." }, 429);

    // Past the auth gate, every lookup below only needs the resolved token and
    // workspace, so they run concurrently: one round trip instead of six.
    // Each keeps its own fail-safe, so none can break the portal for the others.

    // Sliding window: keep an in-use link alive. Throttled inside the SQL function.
    // Defence in depth — index.ts already swallows errors, but a handler-level catch
    // guarantees no renewal fault can ever reach the client.
    // A staff view is not the client's visit: the link stays untouched.
    const touch = async () => {
      if (access.staff) return;
      try {
        await deps.touchToken(token);
      } catch {
        // intentionally ignored
      }
    };

    // Session renewal; only when the request carried a live person or staff session (the SQL
    // ignores staff_only sessions). The hash is the same value resolveHubAccess looked up (never logged).
    const touchSess = async () => {
      if (!access.person && !access.staff) return;
      try {
        const raw = req.headers.get(HUB_SESSION_HEADER);
        if (raw) await deps.touchSession(await sha256Hex(raw));
      } catch {
        // intentionally ignored
      }
    };

    // The client's photo: a manually-uploaded one (clientes.foto_url) takes
    // precedence, falling back to their connected Instagram avatar, cached to
    // the public `avatars` bucket by instagram-integration (the live CDN urls
    // expire). Clients with neither are normal, so the IG lookup is
    // best-effort: a miss just falls back to the initial, it must never fail
    // the whole bootstrap.
    const loadIgFotoUrl = async (): Promise<string | null> => {
      try {
        const { data: igAccount } = await db
          .from("instagram_accounts")
          .select("profile_picture_url")
          .eq("client_id", hubToken.cliente_id)
          .maybeSingle();
        return igAccount?.profile_picture_url || null;
      } catch {
        return null; // falls back to the client's initial
      }
    };

    const [
      ,
      ,
      { data: cliente },
      igFotoUrl,
      featureMensagens,
      featureBriefingAudio,
      brandCustomization,
      featureAgenda,
      featureHubPauta,
      featureLinhaEditorial,
    ] = await Promise.all([
        touch(),
        touchSess(),
        db
          .from("clientes")
          .select("nome, foto_url")
          .eq("id", hubToken.cliente_id)
          .single(),
        loadIgFotoUrl(),
        feature("feature_mensagens"),
        feature("feature_briefing_audio"),
        feature("feature_brand_customization"),
        feature("feature_agenda"),
        feature("feature_hub_pauta"),
        feature("feature_linha_editorial"),
      ]);
    const clienteFotoUrl = cliente?.foto_url || igFotoUrl || null;

    return json({
      // The portal opens in the workspace's language (an explicit toggle in the browser wins).
      language: workspaceLanguage(conta.language),
      workspace: {
        name: conta.name,
        logo_url: conta.logo_url,
        // brand_color keeps flowing at the top level as today — the calendar
        // accent is pre-existing, ungated behaviour, unrelated to hub_theme.
        brand_color: conta.brand_color ?? "#1a1a2e",
      },
      cliente_nome: cliente?.nome ?? "",
      cliente_foto_url: clienteFotoUrl,
      is_active: hubToken.is_active,
      cliente_id: hubToken.cliente_id,
      feature_mensagens: featureMensagens,
      feature_briefing_audio: featureBriefingAudio,
      // Optional on the wire: an older Hub bundle simply ignores it.
      feature_agenda: featureAgenda,
      // Visual identity "Pauta" (aparência apenas). Optional on the wire like
      // feature_agenda: an older Hub bundle ignores it.
      feature_hub_pauta: featureHubPauta,
      // Linha editorial (aba do Hub). Optional on the wire: an older Hub bundle ignores it.
      feature_linha_editorial: featureLinhaEditorial,
      hub_theme: buildHubTheme(conta, brandCustomization),
      // The wire person never carries the internal id.
      person: access.person ? { nome: access.person.nome, email: access.person.email } : null,
      // Who is looking. Never the staff user id: only the display name.
      viewer: access.staff ? { kind: "staff", nome: access.staff.nome } : { kind: "client" },
      require_login: access.requireLogin,
    });
  };
}
