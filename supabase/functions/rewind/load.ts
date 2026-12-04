// Fetches the rows a Rewind snapshot is computed from. Service role, so every query pins the
// workspace (and the client, for a client rewind) itself. Database only: never Meta, TikTok or
// Google. Every list is drained page by page (PostgREST truncates at db-max-rows with no error).

import { chunk, fetchAllRows } from "../_shared/paginate.ts";
import type {
  ApprovalRow,
  ClienteInput,
  ClienteRow,
  CommonInput,
  FollowerRow,
  GbpMetricRow,
  GbpRatingRow,
  GbpReviewRow,
  Horizons,
  IgMediaRow,
  MemberRow,
  PostRow,
  StatusEventRow,
  StepOwnerRow,
  TaskRow,
  TikTokVideoRow,
  WorkspaceInput,
  YoutubeDayRow,
} from "../_shared/rewind/inputs.ts";

// deno-lint-ignore no-explicit-any
export type Db = { from: (table: string) => any; rpc: (fn: string, params: Record<string, unknown>) => any };

export interface LoadWindow {
  year: number;
  dataThrough: string;
  generatedAt: string;
}

const PAGE = 1000;
const IN_CHUNK = 100;

/** First instant of the SP year. The compute modules apply the exact window. */
const yearFromIso = (year: number) => `${year}-01-01T03:00:00.000Z`;

// deno-lint-ignore no-explicit-any
async function drain<T>(build: () => any): Promise<T[]> {
  return await fetchAllRows<T>((from, to) => build().range(from, to), PAGE);
}

async function single<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T | null> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

/** Runs `fn` per chunk of ids and concatenates (an empty id list never reaches PostgREST). */
async function perChunk<I, T>(ids: I[], fn: (part: I[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunk(ids, IN_CHUNK)) out.push(...(await fn(part)));
  return out;
}

interface Subject {
  contaId: string;
  /** null = whole workspace */
  clienteId: number | null;
}

async function loadPosts(db: Db, s: Subject, w: LoadWindow): Promise<PostRow[]> {
  const from = yearFromIso(w.year);
  return await drain<PostRow>(() => {
    let q = db.from("workflow_posts")
      .select("id, tipo, status, published_at, scheduled_at, cliente_id, responsavel_id, workflow_id")
      .eq("conta_id", s.contaId)
      .eq("status", "postado")
      .gte("published_at", from);
    if (s.clienteId != null) q = q.eq("cliente_id", s.clienteId);
    return q.order("id", { ascending: true });
  });
}

/** account id -> cliente id, for one table keyed by `client_id` (Instagram, TikTok). */
async function accounts(db: Db, table: string, s: Subject): Promise<Map<string, number>> {
  const rows = await drain<{ id: string; client_id: number }>(() => {
    let q = db.from(table).select("id, client_id, clientes!inner(conta_id)").eq("clientes.conta_id", s.contaId);
    if (s.clienteId != null) q = q.eq("client_id", s.clienteId);
    return q.order("id", { ascending: true });
  });
  return new Map(rows.map((r) => [r.id, Number(r.client_id)]));
}

async function loadInstagram(db: Db, s: Subject, w: LoadWindow): Promise<{ media: IgMediaRow[]; followers: FollowerRow[] }> {
  const acc = await accounts(db, "instagram_accounts", s);
  const ids = [...acc.keys()];
  const media = await perChunk(ids, (part) =>
    drain<IgMediaRow & { instagram_account_id: string }>(() =>
      db.from("instagram_posts")
        .select(
          "id, instagram_account_id, caption, media_type, media_product_type, permalink, thumbnail_url, posted_at, likes, comments, reach, impressions, saved, shares",
        )
        .in("instagram_account_id", part)
        .gte("posted_at", yearFromIso(w.year))
        .order("id", { ascending: true })
    ));
  const followers = await perChunk(ids, (part) =>
    drain<{ instagram_account_id: string; date: string; follower_count: number }>(() =>
      db.from("instagram_follower_history")
        .select("id, instagram_account_id, date, follower_count")
        .in("instagram_account_id", part)
        .gte("date", `${w.year}-01-01`)
        .lte("date", w.dataThrough)
        .order("id", { ascending: true })
    ));
  return {
    media: media.map((m) => ({ ...m, cliente_id: acc.get(m.instagram_account_id)! })),
    followers: followers.map((f) => ({
      cliente_id: acc.get(f.instagram_account_id)!,
      date: String(f.date).slice(0, 10),
      follower_count: Number(f.follower_count),
    })),
  };
}

async function loadTikTok(db: Db, s: Subject, w: LoadWindow): Promise<TikTokVideoRow[]> {
  const acc = await accounts(db, "tiktok_accounts", s);
  const rows = await perChunk([...acc.keys()], (part) =>
    drain<{ tiktok_account_id: string; posted_at: string | null; views: number | null }>(() =>
      db.from("tiktok_posts")
        .select("id, tiktok_account_id, posted_at, views")
        .in("tiktok_account_id", part)
        .gte("posted_at", yearFromIso(w.year))
        .order("id", { ascending: true })
    ));
  return rows.map((r) => ({ cliente_id: acc.get(r.tiktok_account_id)!, posted_at: r.posted_at, views: r.views }));
}

async function loadYoutube(db: Db, s: Subject, w: LoadWindow): Promise<YoutubeDayRow[]> {
  const channels = await drain<{ channel_id: string }>(() => {
    let q = db.from("youtube_channels").select("id, channel_id").eq("conta_id", s.contaId);
    if (s.clienteId != null) q = q.eq("client_id", s.clienteId);
    return q.order("id", { ascending: true });
  });
  const ids = [...new Set(channels.map((c) => c.channel_id))];
  return await perChunk(ids, (part) =>
    drain<YoutubeDayRow>(() =>
      db.from("youtube_channel_daily")
        .select("channel_id, day, estimated_minutes_watched")
        .eq("conta_id", s.contaId)
        .eq("content_type", "all")
        .in("channel_id", part)
        .gte("day", `${w.year}-01-01`)
        .lte("day", w.dataThrough)
        .order("channel_id", { ascending: true })
        .order("day", { ascending: true })
    ));
}

async function loadGbp(db: Db, contaId: string, clienteId: number, w: LoadWindow): Promise<ClienteInput["gbp"]> {
  const locs = await drain<{ location_name: string }>(() =>
    db.from("gbp_locations").select("id, location_name").eq("conta_id", contaId).eq("client_id", clienteId)
      .order("id", { ascending: true })
  );
  const names = [...new Set(locs.map((l) => l.location_name))];
  const metrics = await perChunk(names, (part) =>
    drain<GbpMetricRow>(() =>
      db.from("gbp_metrics_daily")
        .select("location_name, day, call_clicks, business_direction_requests")
        .eq("conta_id", contaId).in("location_name", part)
        .gte("day", `${w.year}-01-01`).lte("day", w.dataThrough)
        .order("location_name", { ascending: true }).order("day", { ascending: true })
    ));
  const ratings = await perChunk(names, (part) =>
    drain<GbpRatingRow>(() =>
      db.from("gbp_rating_daily")
        .select("location_name, day, average_rating, total_review_count")
        .eq("conta_id", contaId).in("location_name", part)
        .gte("day", `${w.year}-01-01`).lte("day", w.dataThrough)
        .order("location_name", { ascending: true }).order("day", { ascending: true })
    ));
  const reviews = await perChunk(names, (part) =>
    drain<GbpReviewRow>(() =>
      db.from("gbp_reviews")
        .select("location_name, review_id, create_time")
        .eq("conta_id", contaId).in("location_name", part)
        .gte("create_time", yearFromIso(w.year))
        .order("location_name", { ascending: true }).order("review_id", { ascending: true })
    ));
  return { metrics, ratings, reviews };
}

async function loadApprovals(db: Db, s: Subject, w: LoadWindow): Promise<ApprovalRow[]> {
  const rows = await drain<{ post_id: number; created_at: string }>(() => {
    let q = db.from("post_approvals")
      .select("id, post_id, created_at, workflow_posts!inner(conta_id, cliente_id)")
      .eq("workflow_posts.conta_id", s.contaId)
      .eq("action", "aprovado")
      .eq("is_workspace_user", false)
      .gte("created_at", yearFromIso(w.year));
    if (s.clienteId != null) q = q.eq("workflow_posts.cliente_id", s.clienteId);
    return q.order("id", { ascending: true });
  });
  return rows.map((r) => ({ post_id: Number(r.post_id), created_at: r.created_at }));
}

async function loadStatusEvents(db: Db, s: Subject, w: LoadWindow): Promise<StatusEventRow[]> {
  // Unbounded after the year: a cycle opened in the window closes whenever it closes.
  const rows = await drain<StatusEventRow>(() => {
    let q = db.from("post_status_events")
      .select(
        "id, post_id, created_at, from_status, to_status, source, post_approval_id" +
          (s.clienteId != null ? ", workflow_posts!inner(cliente_id)" : ""),
      )
      .eq("conta_id", s.contaId)
      .gte("created_at", yearFromIso(w.year));
    if (s.clienteId != null) q = q.eq("workflow_posts.cliente_id", s.clienteId);
    return q.order("id", { ascending: true });
  });
  return rows.map((r) => ({
    id: Number(r.id),
    post_id: Number(r.post_id),
    created_at: r.created_at,
    from_status: r.from_status,
    to_status: r.to_status,
    source: r.source,
    post_approval_id: r.post_approval_id == null ? null : Number(r.post_approval_id),
  }));
}

/** Earliest event of the subject, no window (the same source as get_workflow_analytics'
 * horizonte, which reads get_my_conta_id() and so returns nothing for the service role). */
async function loadHorizons(db: Db, s: Subject): Promise<Horizons> {
  let evQ = db.from("post_status_events")
    .select("created_at" + (s.clienteId != null ? ", workflow_posts!inner(cliente_id)" : ""))
    .eq("conta_id", s.contaId);
  if (s.clienteId != null) evQ = evQ.eq("workflow_posts.cliente_id", s.clienteId);
  const ev = await single<{ created_at: string }>(
    evQ.order("created_at", { ascending: true }).limit(1).maybeSingle(),
  );
  let apQ = db.from("post_approvals").select("created_at, workflow_posts!inner(conta_id, cliente_id)")
    .eq("workflow_posts.conta_id", s.contaId);
  if (s.clienteId != null) apQ = apQ.eq("workflow_posts.cliente_id", s.clienteId);
  const ap = await single<{ created_at: string }>(
    apQ.order("created_at", { ascending: true }).limit(1).maybeSingle(),
  );
  return { postEventsSince: ev?.created_at ?? null, approvalsSince: ap?.created_at ?? null };
}

async function loadCommon(db: Db, s: Subject, w: LoadWindow, subjectCreatedAt: string | null): Promise<CommonInput> {
  const [posts, insta, tiktok, youtube, approvals, statusEvents, horizons] = await Promise.all([
    loadPosts(db, s, w),
    loadInstagram(db, s, w),
    loadTikTok(db, s, w),
    loadYoutube(db, s, w),
    loadApprovals(db, s, w),
    loadStatusEvents(db, s, w),
    loadHorizons(db, s),
  ]);
  return {
    year: w.year,
    generatedAt: w.generatedAt,
    dataThrough: w.dataThrough,
    subjectCreatedAt,
    posts,
    igMedia: insta.media,
    tiktok,
    followers: insta.followers,
    youtube,
    approvals,
    statusEvents,
    horizons,
  };
}

export async function loadClienteInput(db: Db, contaId: string, clienteId: number, w: LoadWindow): Promise<ClienteInput> {
  const cliente = await single<{ nome: string; sigla: string | null; foto_url: string | null; created_at: string | null }>(
    db.from("clientes").select("nome, sigla, foto_url, created_at").eq("id", clienteId).eq("conta_id", contaId)
      .maybeSingle(),
  );
  if (!cliente) throw new Error("rewind load: cliente not found");
  const ws = await single<{ name: string; brand_color: string | null; logo_url: string | null }>(
    db.from("workspaces").select("name, brand_color, logo_url").eq("id", contaId).maybeSingle(),
  );
  const s = { contaId, clienteId };
  const [common, gbp] = await Promise.all([loadCommon(db, s, w, cliente.created_at), loadGbp(db, contaId, clienteId, w)]);
  return {
    ...common,
    cliente: { nome: cliente.nome, sigla: cliente.sigla, foto_url: cliente.foto_url },
    agency: { name: ws?.name ?? "", brand_color: ws?.brand_color ?? null, logo_url: ws?.logo_url ?? null },
    gbp,
  };
}

/** The step owners of the workflows the year's posts belong to (team screen: posts worked on).
 * workflow_etapas has no conta_id, so the tenant filter goes through workflows. */
async function loadStepOwners(db: Db, contaId: string, posts: PostRow[]): Promise<StepOwnerRow[]> {
  const ids = [...new Set(posts.map((p) => p.workflow_id).filter((id): id is number => id != null))].sort(
    (a, b) => a - b,
  );
  return await perChunk(ids, (part) =>
    drain<StepOwnerRow>(() =>
      db.from("workflow_etapas")
        .select("id, workflow_id, responsavel_id, workflows!inner(conta_id)")
        .eq("workflows.conta_id", contaId)
        .in("workflow_id", part)
        .not("responsavel_id", "is", null)
        .order("id", { ascending: true })
    )
  );
}

export async function loadWorkspaceInput(db: Db, contaId: string, w: LoadWindow): Promise<WorkspaceInput> {
  const ws = await single<{ name: string; brand_color: string | null; logo_url: string | null; created_at: string | null }>(
    db.from("workspaces").select("name, brand_color, logo_url, created_at").eq("id", contaId).maybeSingle(),
  );
  if (!ws) throw new Error("rewind load: workspace not found");
  const [common, clientes, members, tasks] = await Promise.all([
    loadCommon(db, { contaId, clienteId: null }, w, ws.created_at),
    drain<ClienteRow>(() =>
      db.from("clientes").select("id, nome, status, created_at").eq("conta_id", contaId).order("id", { ascending: true })
    ),
    drain<MemberRow>(() => db.from("membros").select("id, nome").eq("conta_id", contaId).order("id", { ascending: true })),
    drain<TaskRow>(() =>
      db.from("tarefas").select("id, responsavel_id, data_limite, concluida_em").eq("conta_id", contaId)
        .gte("concluida_em", yearFromIso(w.year)).order("id", { ascending: true })
    ),
  ]);
  const stepOwners = await loadStepOwners(db, contaId, common.posts);
  return {
    ...common,
    workspace: { name: ws.name, brand_color: ws.brand_color, logo_url: ws.logo_url },
    clientes,
    members,
    tasks,
    stepOwners,
  };
}
