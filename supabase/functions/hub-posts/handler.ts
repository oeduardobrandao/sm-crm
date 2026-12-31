import { createJsonResponder } from "../_shared/http.ts";
import { hubAccessDenied, resolveHubAccess } from "../_shared/hub-token.ts";
import { isClientVisibleApproval } from "../_shared/hub-approvals.ts";
import { fetchAllRows } from "../_shared/paginate.ts";
import { isHiddenByArchivedFlow } from "../_shared/hub-archived-flow.ts";
import { PLATFORM_IDS } from "../_shared/platform-registry.ts";
import { type HubMediaNoteDTO, loadClientMediaNotes } from "../_shared/media-notes.ts";
import {
  computeEmProducaoByPost,
  INTERNAL_STATUSES,
  isHubVisiblePost,
  type EmProducaoReason,
  type StatusEventRow,
} from "./em-producao.ts";
import { cursorOf, HISTORY_PAGE_SIZE, parseGetMode, shellCutoff } from "./modes.ts";

function extractR2Keys(content: any): string[] {
  const keys: string[] = [];
  function walk(node: any) {
    if (node?.type === "inlineImage" && node.attrs?.r2Key) {
      keys.push(node.attrs.r2Key);
    }
    if (Array.isArray(node?.content)) node.content.forEach(walk);
  }
  walk(content);
  return keys;
}

function injectSignedUrls(content: any, urlMap: Record<string, string>): any {
  function walk(node: any): any {
    if (node?.type === "inlineImage" && node.attrs?.r2Key && urlMap[node.attrs.r2Key]) {
      return { ...node, attrs: { ...node.attrs, src: urlMap[node.attrs.r2Key] } };
    }
    if (Array.isArray(node?.content)) {
      return { ...node, content: node.content.map(walk) };
    }
    return node;
  }
  return walk(content);
}

// PostgREST truncates an unpaged select at db-max-rows (1000 on hosted Supabase) silently.
const ROW_CAP = 1000;

type PageFetcher<T> = (
  from: number,
  to: number,
) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** fetchAllRows with today's failure mode: a failed lookup logs and degrades to []. All-or-nothing per lookup: an error on any page discards the pages already read. */
async function pagedRows<T>(label: string, fetchPage: PageFetcher<T>): Promise<{ data: T[] }> {
  try {
    return { data: await fetchAllRows(fetchPage) };
  } catch (err) {
    console.error(`[hub-posts] ${label} lookup failed:`, err);
    return { data: [] };
  }
}

/** Unpaged lookups whose size is bounded per post or per workflow: never silent if that breaks. */
function warnIfCapped(table: string, rows: unknown[] | null | undefined) {
  if ((rows?.length ?? 0) >= ROW_CAP) console.warn(`[hub-posts] row cap reached: ${table}`);
}

type DbClient = {
  from: (table: string) => any;
  rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

interface HubPostsHandlerDeps {
  buildCorsHeaders: (req: Request) => Record<string, string>;
  createDb: () => DbClient;
  now: () => string;
  signGetUrl: (key: string, expiresSeconds?: number) => Promise<string>;
  signPlayback?: (uid: string) => Promise<{ hls: string; expires_at: string }>;
  rateLimit: (db: DbClient, key: string, max: number, windowSeconds: number) => Promise<boolean>;
}

export function createHubPostsHandler(deps: HubPostsHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = deps.buildCorsHeaders(req);
    const json = createJsonResponder(cors);

    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    if (req.method !== "GET" && req.method !== "PATCH") {
      return json({ error: "Method not allowed" }, 405);
    }

    const url = new URL(req.url);
    const token = url.searchParams.get("token")
      ?? (req.method === "PATCH" ? (await req.clone().json().catch(() => ({}))).token : null);
    if (!token) return json({ error: "token required" }, 400);

    const db = deps.createDb();
    const access = await resolveHubAccess(db as any, req, token, deps.now());
    if (!access.ok) return hubAccessDenied(access.reason, { db, req, json, rateLimit: deps.rateLimit });
    const hubToken = access.token;

    const okRead = await deps.rateLimit(
      db, `hub-read:${hubToken.conta_id}:${hubToken.cliente_id}`, 300, 300,
    );
    if (!okRead) return json({ error: "Muitas tentativas. Aguarde alguns minutos." }, 429);

    if (req.method === "PATCH") {
      const body = await req.json().catch(() => ({}));
      const updates = body.updates;
      if (!Array.isArray(updates) || updates.length === 0) {
        return json({ error: "updates array required" }, 400);
      }
      for (const u of updates) {
        if (!u || typeof u.post_id !== "number" || !("scheduled_at" in u)) {
          return json({ error: "malformed update" }, 400);
        }
      }

      // Ownership scoping, the status allowlist, and the atomic date swap (plus
      // publishing-safety for agendado rows) all live in one transactional RPC so
      // a swap can never half-apply or race the publish cron.
      const { data, error } = await db.rpc("hub_reorder_post_schedules", {
        p_cliente_id: hubToken.cliente_id,
        p_conta_id: hubToken.conta_id,
        p_updates: updates,
      });

      if (error) {
        const msg = String((error as { message?: string }).message ?? "");
        if (msg.includes("FORBIDDEN")) return json({ error: "Post não autorizado." }, 403);
        if (msg.includes("LOCKED")) {
          const lockedIds = (msg.match(/\{([\d,\s]+)\}/)?.[1] ?? "")
            .split(",")
            .map((s) => parseInt(s.trim(), 10))
            .filter((n) => Number.isFinite(n));
          return json(
            {
              error:
                "Não é possível reagendar posts em publicação ou já publicados. Atualize a página e tente novamente.",
              locked_post_ids: lockedIds,
            },
            409,
          );
        }
        if (msg.includes("BAD_REQUEST")) {
          return json({ error: "Datas inválidas para reagendamento." }, 400);
        }
        // Never leak raw internals to the client.
        return json({ error: "Falha ao reagendar." }, 500);
      }

      return json(data ?? { ok: true }, 200);
    }

    const mode = parseGetMode(url.searchParams);
    if (!mode) return json({ error: "Parâmetros inválidos." }, 400);
    const cutoff = shellCutoff(deps.now());

    // Every lookup below is batched by id and only depends on what came before
    // it, so the GET runs in three round-trip phases instead of one query at a
    // time: (1) posts plus the token-scoped rows, (2) everything keyed by the
    // post/workflow ids, (3) validating the R2 keys found in rich content.
    //
    // Spec: docs/superpowers/specs/2026-10-02-hub-posts-bounded-design.md. The shell holds
    // every post still in flight plus published posts with either date inside the window;
    // older published posts come through ?before= (Postagens) and ?from=&to= (calendar).
    let postsQuery = db
      .from("workflow_posts")
      .select("id, titulo, tipo, video_orientacao, status, ordem, conteudo, conteudo_plain, scheduled_at, ig_caption, tiktok_caption, instagram_permalink, published_at, publish_error, platform, ig_trial_strategy, ig_collaborators, media_autocleaned_at, workflow_id, targets_state:post_targets(platform, permalink, caption), workflows(titulo, created_at, status)")
      .eq("conta_id", hubToken.conta_id)
      .eq("cliente_id", hubToken.cliente_id);
    if (mode.kind === "shell") {
      postsQuery = postsQuery
        .or(`status.neq.postado,published_at.gte.${cutoff},scheduled_at.gte.${cutoff}`)
        .order("scheduled_at", { ascending: true });
    } else if (mode.kind === "history") {
      const { ts, id } = mode.before;
      postsQuery = postsQuery
        .eq("status", "postado")
        .or(`published_at.lt.${ts},and(published_at.eq.${ts},id.lt.${id})`)
        .order("published_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(HISTORY_PAGE_SIZE + 1);
    } else if (mode.kind === "range") {
      postsQuery = postsQuery
        .eq("status", "postado")
        .gte("scheduled_at", mode.from)
        .lt("scheduled_at", mode.to)
        .order("scheduled_at", { ascending: true })
        .order("id", { ascending: true });
    } else {
      postsQuery = postsQuery.eq("id", mode.postId);
    }

    // Placed LAST in the array: the test mock dequeues workflow_posts in call order, and an
    // unqueued select answers [] (read as "nothing older"). A non-empty array is the only
    // "older exists" signal; never .maybeSingle() or a truthiness check on data.
    const olderCheck = mode.kind === "shell"
      ? db
        .from("workflow_posts")
        .select("id")
        .eq("conta_id", hubToken.conta_id)
        .eq("cliente_id", hubToken.cliente_id)
        .eq("status", "postado")
        .lt("published_at", cutoff)
        .limit(1)
      : Promise.resolve({ data: [] as unknown[] });

    const [{ data: rawPosts }, { data: igAccount }, { data: clienteRow }, { data: olderRows }] =
      await Promise.all([
        postsQuery,
        db
          .from("instagram_accounts")
          .select("username, profile_picture_url")
          .eq("client_id", hubToken.cliente_id)
          .maybeSingle(),
        db
          .from("clientes")
          .select("auto_publish_on_approval")
          .eq("id", hubToken.cliente_id)
          .single(),
        olderCheck,
      ]);

    let posts = (rawPosts ?? []) as any[];
    let nextCursor: string | null = null;
    if (mode.kind === "history" && posts.length > HISTORY_PAGE_SIZE) {
      posts = posts.slice(0, HISTORY_PAGE_SIZE);
      nextCursor = cursorOf(posts[HISTORY_PAGE_SIZE - 1]);
    }
    const hasOlder = Array.isArray(olderRows) && olderRows.length > 0;
    warnIfCapped("workflow_posts", posts);
    const autoPublishOnApproval = clienteRow?.auto_publish_on_approval ?? false;

    // A post with no workflow_id is avulso (never attached to a flow): the embed
    // resolves to null and the flattened row carries null, not "", so the Hub
    // frontend can tell "no workflow" apart from "workflow with an empty titulo".
    // P4: the TikTok URL lives on the TikTok destination (post_targets.permalink); the
    // response keeps the legacy field name so the Hub frontend does not change.
    // `targets` + `geral_caption` let the Hub show each destination's caption (spec
    // 2026-10-30-hub-captions-per-platform-design.md). Only the Geral row's caption is
    // exposed: Instagram and TikTok captions still live on workflow_posts.
    // Archived flow: drafts and pending approvals leave the Hub (_shared/hub-archived-flow.ts).
    // Filtered here, after the query, because PostgREST cannot OR a column of the post with
    // one of an embedded row. history/range only ask for `postado`, never hidden.
    const flatPosts = (posts ?? []).filter((post: any) =>
      !isHiddenByArchivedFlow(post.status, post.workflows?.status)
    ).map((post: any) => {
      const { workflows: workflow, targets_state: targets, ...rest } = post;
      const rows: Array<{ platform?: string; permalink?: string | null; caption?: string | null }> =
        Array.isArray(targets) ? targets : [];
      const tiktokTarget = rows.find((t) => t?.platform === "tiktok");
      const geralTarget = rows.find((t) => t?.platform === "geral");
      return {
        ...rest,
        targets: PLATFORM_IDS.filter((id) => rows.some((t) => t?.platform === id)),
        geral_caption: geralTarget?.caption ?? null,
        tiktok_post_url: tiktokTarget?.permalink ?? null,
        workflow_titulo: workflow?.titulo ?? null,
        workflow_created_at: workflow?.created_at ?? null,
      };
    });

    const workflowIds = [...new Set<number>(flatPosts.map((post: any) => post.workflow_id).filter(Boolean))];

    const postIds = flatPosts.map((post: { id: number }) => post.id);

    // "Em produção": posts the client already saw that are back with the
    // agency. Only internal-status posts are looked up; on error the em-produção
    // set is empty, so every internal post is dropped server-side (fail closed).
    const internalPostIds = flatPosts
      .filter((post: { status: string }) => INTERNAL_STATUSES.has(post.status))
      .map((post: { id: number }) => post.id);
    const loadEmProducao = async (): Promise<Map<number, EmProducaoReason>> => {
      if (internalPostIds.length === 0) return new Map();
      try {
        const statusEvents = await fetchAllRows<StatusEventRow>((from, to) =>
          db
            .from("post_status_events")
            .select("id, post_id, from_status, to_status, created_at")
            .eq("conta_id", hubToken.conta_id)
            .in("post_id", internalPostIds)
            .in("to_status", ["enviado_cliente", ...INTERNAL_STATUSES])
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to)
        );
        return computeEmProducaoByPost(statusEvents);
      } catch (err) {
        console.error("[hub-posts] status events lookup failed:", err);
        return new Map();
      }
    };

    // Propriedades pertencem ao modelo do fluxo: um post avulso (detach preserva
    // os valores como dado inativo) NAO expoe propriedades no Hub, senao o
    // cliente veria valores obsoletos do fluxo antigo. So posts com workflow.
    const wiredPostIds = flatPosts
      .filter((post: any) => post.workflow_id != null)
      .map((post: { id: number }) => post.id);

    // Dual-approval fluxos: hub-approve only auto-schedules on the FINAL
    // client-approval etapa (see isFinalApprovalCycle there). Workflows with two
    // or more aprovacao_cliente etapas still open are reported so the portal
    // does not promise "aprovar = agendar" during an earlier approval cycle.
    // workflowIds can be [] for an avulso-only client (no posts attached to any
    // workflow): skip the query entirely rather than call .in() with an empty
    // array, matching the workflowSelectOptions guard below.
    const loadSuspendedWorkflowIds = async (): Promise<number[]> => {
      if (!autoPublishOnApproval || workflowIds.length === 0) return [];
      const { data: etapas, error: etapasError } = await db
        .from("workflow_etapas")
        .select("workflow_id, tipo, status")
        .in("workflow_id", workflowIds)
        .eq("tipo", "aprovacao_cliente");
      warnIfCapped("workflow_etapas", etapas);
      if (etapasError) {
        // Fail closed: without the etapa picture, suspend every workflow rather
        // than promise a scheduling that hub-approve's own guard may refuse.
        console.error("[hub-posts] etapa lookup failed:", etapasError);
        return workflowIds;
      }
      const openByWorkflow = new Map<number, number>();
      for (const e of (etapas ?? []) as { workflow_id: number; status?: string | null }[]) {
        if (e.status === "concluido") continue;
        openByWorkflow.set(e.workflow_id, (openByWorkflow.get(e.workflow_id) ?? 0) + 1);
      }
      return [...openByWorkflow.entries()]
        .filter(([, open]) => open >= 2)
        .map(([workflowId]) => workflowId);
    };

    // Avulsos com processo individual: a mesma promessa "aprovar = agendar"
    // nao vale enquanto a execucao tiver outra etapa de aprovacao adiante
    // (hub-approve.isFinalApprovalCycle, ramo sem fluxo). Chaveado por post,
    // aditivo ao array de fluxos.
    const avulsoIds = flatPosts
      .filter((post: { workflow_id: number | null }) => post.workflow_id == null)
      .map((post: { id: number }) => post.id);
    const loadSuspendedPostIds = async (): Promise<number[]> => {
      if (!autoPublishOnApproval || avulsoIds.length === 0) return [];
      const { data: procs, error: procsError } = await db
        .from("post_processes")
        .select("id, post_id")
        .in("post_id", avulsoIds)
        .eq("estado", "ativo");
      warnIfCapped("post_processes", procs);
      if (procsError) {
        console.error("[hub-posts] post_processes lookup failed:", procsError);
        return avulsoIds;
      }
      const procRows = (procs ?? []) as { id: number; post_id: number }[];
      if (procRows.length === 0) return [];
      const { data: steps, error: stepsError } = await db
        .from("post_process_steps")
        .select("process_id, estado")
        .in("process_id", procRows.map((p) => p.id))
        .eq("tipo", "aprovacao_cliente");
      warnIfCapped("post_process_steps", steps);
      if (stepsError) {
        console.error("[hub-posts] post_process_steps lookup failed:", stepsError);
        return procRows.map((p) => p.post_id);
      }
      const openByProcess = new Map<number, number>();
      for (const s of (steps ?? []) as { process_id: number; estado?: string | null }[]) {
        if (s.estado !== "pendente" && s.estado !== "ativo") continue;
        openByProcess.set(s.process_id, (openByProcess.get(s.process_id) ?? 0) + 1);
      }
      return procRows
        .filter((p) => (openByProcess.get(p.id) ?? 0) >= 2)
        .map((p) => p.post_id);
    };

    const none = Promise.resolve({ data: [] as any[] });
    const [
      emProducaoByPost,
      { data: rawPostApprovals },
      { data: pendingSuggestions },
      { data: rejectedSuggestions },
      { data: propertyValues },
      { data: workflowSelectOptions },
      { data: mediaLinks },
      autoPublishSuspendedWorkflowIds,
      autoPublishSuspendedPostIds,
      allMediaNotes,
    ] = await Promise.all([
      loadEmProducao(),
      postIds.length > 0
        ? pagedRows("post_approvals", (from, to) =>
            db
              .from("post_approvals")
              .select("id, post_id, action, comentario, is_workspace_user, hub_person_id, hub_person_nome, created_at")
              .in("post_id", postIds)
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to)
          )
        : none,
      postIds.length > 0
        ? pagedRows("pending suggestions", (from, to) =>
            db
              .from("post_edit_suggestions")
              .select(
                "id, post_id, suggested_conteudo, suggested_conteudo_plain, suggested_ig_caption, " +
                  "suggested_tiktok_caption, suggested_geral_caption, changed_fields, updated_at",
              )
              .in("post_id", postIds)
              .eq("status", "pending")
              .order("id", { ascending: true })
              .range(from, to)
          )
        : none,
      postIds.length > 0
        ? pagedRows("rejected suggestions", (from, to) =>
            db
              .from("post_edit_suggestions")
              .select("id, post_id, updated_at")
              .in("post_id", postIds)
              .eq("status", "rejected")
              .order("updated_at", { ascending: false })
              .order("id", { ascending: false })
              .range(from, to)
          )
        : none,
      wiredPostIds.length > 0
        ? pagedRows("post_property_values", (from, to) =>
            db
              .from("post_property_values")
              .select("id, post_id, value, template_property_definitions!inner(name, type, config, portal_visible, display_order)")
              .in("post_id", wiredPostIds)
              .eq("template_property_definitions.portal_visible", true)
              .order("template_property_definitions(display_order)", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to)
          )
        : none,
      postIds.length > 0 && workflowIds.length > 0
        ? db
            .from("workflow_select_options")
            .select("workflow_id, property_definition_id, option_id, label, color")
            .in("workflow_id", workflowIds)
        : none,
      postIds.length > 0
        ? pagedRows("post_file_links", (from, to) =>
            db
              .from("post_file_links")
              .select("id, post_id, is_cover, sort_order, files(id, kind, mime_type, r2_key, thumbnail_r2_key, width, height, duration_seconds, blur_data_url, stream_uid, stream_status, media_lost_at)")
              .in("post_id", postIds)
              .order("sort_order", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to)
          )
        : none,
      loadSuspendedWorkflowIds(),
      loadSuspendedPostIds(),
      // Client-visible notes only (the loader filters visibility twice). Queried with
      // every post id to stay in this round trip, then pruned to visibleIds below.
      // Like the other lookups, a failure logs and degrades to none.
      postIds.length > 0
        ? loadClientMediaNotes(db, hubToken.conta_id, postIds).catch((err): HubMediaNoteDTO[] => {
            console.error("[hub-posts] media notes lookup failed:", err);
            return [];
          })
        : Promise.resolve([] as HubMediaNoteDTO[]),
    ]);
    warnIfCapped("workflow_select_options", workflowSelectOptions);

    // Never-sent drafts stay on the server. Phase 2 queried with every post id (no extra
    // round trip); from here on, every field is pruned to the visible set so nothing tied
    // to a dropped post (approvals, properties, options, suspension ids, media) leaves.
    const visiblePosts = flatPosts.filter((post: { id: number; status: string }) =>
      isHubVisiblePost(post, emProducaoByPost),
    );
    const visibleIds = new Set<number>(visiblePosts.map((post: { id: number }) => post.id));
    const visibleWorkflowIds = new Set<number>(
      visiblePosts
        .map((post: { workflow_id: number | null }) => post.workflow_id)
        .filter((id: number | null): id is number => id != null),
    );

    // Internal team notes (replyToPostApproval) never leave the server; same
    // rule as hub-post-history. Filtered in code rather than with a PostgREST
    // .or() so the rule has exactly one definition (_shared/hub-approvals.ts).
    const postApprovals = (
      (rawPostApprovals ?? []) as {
        post_id: number;
        action: string;
        is_workspace_user: boolean | null;
        hub_person_id?: string | null;
      }[]
    )
      .filter((a) => visibleIds.has(a.post_id))
      .filter(isClientVisibleApproval)
      // Never the person id: only whether the row is the session person's.
      .map(({ hub_person_id, ...rest }) => ({
        ...rest,
        is_mine: access.person != null && hub_person_id != null && hub_person_id === access.person.id,
      }));

    const suggestionByPost: Record<number, any> = {};
    for (const s of (pendingSuggestions ?? [])) {
      if (!visibleIds.has(s.post_id)) continue;
      suggestionByPost[s.post_id] = s;
    }

    const rejectedAtByPost: Record<number, string> = {};
    for (const r of (rejectedSuggestions ?? [])) {
      if (!visibleIds.has(r.post_id)) continue;
      if (!rejectedAtByPost[r.post_id]) rejectedAtByPost[r.post_id] = r.updated_at;
    }

    const mediaWithUrls = await Promise.all((mediaLinks ?? [])
      .filter((link: { post_id: number }) => visibleIds.has(link.post_id))
      .map(async (link: any) => {
      const f = link.files;
      const lost = !!f.media_lost_at;
      return {
        id: link.id,
        post_id: link.post_id,
        kind: f.kind,
        mime_type: f.mime_type,
        width: f.width,
        height: f.height,
        duration_seconds: f.duration_seconds,
        is_cover: link.is_cover,
        sort_order: link.sort_order,
        blur_data_url: f.blur_data_url ?? null,
        url: lost ? null : await deps.signGetUrl(f.r2_key, 3600),
        thumbnail_url: lost || !f.thumbnail_r2_key ? null : await deps.signGetUrl(f.thumbnail_r2_key, 3600),
        media_lost_at: f.media_lost_at ?? null,
        playback: f.stream_uid && f.stream_status === "ready" && deps.signPlayback
          ? await deps.signPlayback(f.stream_uid)
          : null,
      };
    }));

    const mediaByPost: Record<number, typeof mediaWithUrls> = {};
    for (const media of mediaWithUrls) {
      (mediaByPost[media.post_id] ??= []).push(media);
    }

    const flatPostsWithMedia = visiblePosts.map((post: any) => {
      const mediaForPost = mediaByPost[post.id] ?? [];
      // First slide by sort_order: what Instagram shows in the feed. The is_cover
      // flag goes stale when a slide is moved to the front, so it is not consulted.
      const cover_media = mediaForPost[0] ?? null;
      return { ...post, media: mediaForPost, cover_media };
    });

    // Inline images in post content and in pending suggestions: only keys under
    // this workspace's prefix that still exist in `files` get a signed URL. Both
    // sources are validated in one query.
    const expectedKeyPrefix = `contas/${hubToken.conta_id}/`;
    const contentKeys = new Set<string>();
    for (const post of flatPostsWithMedia) {
      if (post.conteudo) extractR2Keys(post.conteudo).forEach((key) => contentKeys.add(key));
    }
    for (const s of Object.values(suggestionByPost)) {
      if ((s as any).suggested_conteudo) {
        extractR2Keys((s as any).suggested_conteudo).forEach((key) => contentKeys.add(key));
      }
    }

    const contentUrlMap: Record<string, string> = {};
    const safeKeys = [...contentKeys].filter((key) => key.startsWith(expectedKeyPrefix));
    if (safeKeys.length > 0) {
      const { data: validFiles } = await db.from("files")
        .select("r2_key")
        .eq("conta_id", hubToken.conta_id)
        .in("r2_key", safeKeys);
      const validKeySet = new Set((validFiles ?? []).map((f: any) => f.r2_key));
      await Promise.all(
        safeKeys.filter((key) => validKeySet.has(key)).map(async (key) => {
          contentUrlMap[key] = await deps.signGetUrl(key, 3600);
        })
      );
    }

    const postsWithResolvedContent = flatPostsWithMedia.map((post: any) => {
      const suggestion = suggestionByPost[post.id] ?? null;
      let resolvedPost = post;

      if (post.conteudo && extractR2Keys(post.conteudo).length > 0) {
        resolvedPost = { ...resolvedPost, conteudo: injectSignedUrls(post.conteudo, contentUrlMap) };
      }

      let resolvedSuggestion = suggestion;
      if (suggestion?.suggested_conteudo && extractR2Keys(suggestion.suggested_conteudo).length > 0) {
        resolvedSuggestion = {
          ...suggestion,
          suggested_conteudo: injectSignedUrls(suggestion.suggested_conteudo, contentUrlMap),
        };
      }

      return {
        ...resolvedPost,
        pending_suggestion: resolvedSuggestion,
        suggestion_rejected_at: !resolvedSuggestion ? (rejectedAtByPost[post.id] ?? null) : null,
        em_producao: emProducaoByPost.get(post.id) ?? null,
      };
    });

    if (mode.kind === "post" && postsWithResolvedContent.length === 0) {
      return json({ error: "Post não encontrado." }, 404);
    }

    return json({
      posts: postsWithResolvedContent,
      postApprovals,
      mediaNotes: allMediaNotes.filter((n) => visibleIds.has(n.post_id)),
      propertyValues: ((propertyValues ?? []) as { post_id: number }[])
        .filter((v) => visibleIds.has(v.post_id)),
      workflowSelectOptions: ((workflowSelectOptions ?? []) as { workflow_id: number }[])
        .filter((o) => visibleWorkflowIds.has(o.workflow_id)),
      instagramProfile: igAccount
        ? { username: igAccount.username, profilePictureUrl: igAccount.profile_picture_url }
        : null,
      autoPublishOnApproval,
      autoPublishSuspendedWorkflowIds: autoPublishSuspendedWorkflowIds
        .filter((id) => visibleWorkflowIds.has(id)),
      autoPublishSuspendedPostIds: autoPublishSuspendedPostIds
        .filter((id) => visibleIds.has(id)),
      ...(mode.kind === "shell"
        ? { olderCursor: hasOlder ? `${cutoff}|0` : null, historyCutoff: hasOlder ? cutoff : null }
        : {}),
      ...(mode.kind === "history" ? { nextCursor } : {}),
    });
  };
}
