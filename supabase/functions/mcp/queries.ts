// deno-lint-ignore-file no-explicit-any
import { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { signGetUrl } from "../_shared/r2.ts";
import { McpKeyContext, McpInputError } from "../_shared/mcp-token.ts";
import type { VideoOrientacao } from "../_shared/platform-registry.ts";
import { MCP_PROP_MODO, MCP_PROP_ANOTACAO } from "./seed.ts";
import { throwTaskWriteError } from "./task-errors.ts";
import {
  assertClientAccess,
  type ClientScope,
  ClientScopeError,
  hasClientAccess,
  isOwnItem,
  loadClientScope,
  visibleClientIds,
} from "../_shared/client-scope.ts";
import { chunk, fetchAllRows } from "../_shared/paginate.ts";
import {
  allowlistClient,
  allowlistMember,
  buildPostFeedback,
  buildPropertyDefinitions,
  buildTiptapDoc,
  CLIENT_PUBLIC_FIELDS,
  computeRates,
  deriveFormatMeta,
  extractTemplateOptionIds,
  FeedbackRow,
  firstLine,
  igAlignedScore,
  IG_RATE_WEIGHTS,
  instantiateTemplateEtapas,
  isPlanLimitExceeded,
  MediaNoteRow,
  MEMBER_PUBLIC_FIELDS,
  MIN_SAMPLE,
  normalizeTemplateEtapas,
  pageContentToMarkdown,
  performanceTier,
  PostMeta,
  projectTemplateEtapas,
  quartiles,
  Quartiles,
  type RateKey,
  StatusEventRow,
  topDistinctPostIds,
  validatePropertyValue,
} from "./content.ts";

const METRIC_KEYS = ["reach", "saved", "shares", "comments", "likes"] as const;
type MetricKey = (typeof METRIC_KEYS)[number];
export type Metrics = Record<MetricKey, number>;

const DERIVED_SORT_KEYS = ["share_rate", "like_rate", "save_rate", "comment_rate", "ig_score"] as const;
type DerivedSortKey = (typeof DERIVED_SORT_KEYS)[number];
type SortKey = MetricKey | DerivedSortKey;

const DERIVED_SORT_CAP = 500;

export interface PostMetricRow {
  reach: number; saved: number; shares: number; comments: number; likes: number;
  impressions: number; unavailable: string[]; media_type: string;
}

/** One tool as `register` saw it (name, scope, ownerOnly), for the structural tests. */
export interface RegisteredTool {
  name: string;
  scope: string;
  ownerOnly: boolean;
}

export interface Deps {
  db: SupabaseClient;
  ctx: McpKeyContext;
  signUrl?: (key: string) => Promise<string>;
  now?: () => string;
  genId?: () => string;
  randomUUID?: () => string;
  /** Presigned R2 PUT URL for direct client upload (create_media_upload). */
  signPutUrl?: (key: string, mimeType: string, sizeBytes: number) => Promise<string>;
  /** R2 object HEAD for finalize integrity check (set_post_media). */
  headObject?: (key: string) => Promise<{ contentLength: number; contentType: string | null } | null>;
  /** Plan storage quota in bytes (null = unlimited). */
  storageQuota?: (contaId: string) => Promise<number | null>;
  /** Opt-in collector: `register` pushes every tool here when set. Only the structural tests pass
   * one; production leaves it unset, so concurrent requests in one isolate share no state. */
  registry?: RegisteredTool[];
  /** Cards (MCP Apps): `enabled` from MCP_APPS for this workspace, `oauth` when the connection is an
   * OAuth grant (widget-only tools register only then), `r2Origin` for the resource CSP. */
  apps?: { enabled: boolean; oauth: boolean; r2Origin: string | null };
  /** DNS lookup for fetchImageSafely (same shape as mcp-admin/deps.ts). */
  resolveDns?: (hostname: string, recordType: "A" | "AAAA") => Promise<string[]>;
  /** Outbound fetch for fetchImageSafely. */
  fetchUrl?: (url: string, init: RequestInit) => Promise<Response>;
  /** Client scope ("acesso por cliente") of the key/grant's user, lazy and memoized per request.
   * index.ts wires it; when absent, {@link scopeOf} loads it from `db` (never "all" by default). */
  clientScope?: () => Promise<ClientScope>;
}

const sign = (d: Deps) => d.signUrl ?? ((key: string) => signGetUrl(key, 3600));

// ---- client scope (acesso por cliente) ---------------------------------------

/** Lazy, memoized scope getter for one request. `role` is the ctx role read in the same request
 * (resolveCtx), so an owner skips the extra read; anyone else loads the scope (fail closed). */
export function clientScopeGetter(db: SupabaseClient, ctx: McpKeyContext): () => Promise<ClientScope> {
  let memo: Promise<ClientScope> | null = null;
  return () => {
    memo ??= ctx.role === "owner"
      ? Promise.resolve({ all: true, ids: new Set<number>(), membroIds: new Set<number>() })
      : loadClientScope(db, ctx.created_by, ctx.conta_id);
    return memo;
  };
}

const fallbackScopes = new WeakMap<Deps, Promise<ClientScope>>();

/** The request's client scope. Without an injected getter it is loaded from `d.db` (memoized per
 * Deps object), so a missing getter never silently means "all clients". */
export function scopeOf(d: Deps): Promise<ClientScope> {
  if (d.clientScope) return d.clientScope();
  let p = fallbackScopes.get(d);
  if (!p) {
    p = loadClientScope(d.db, d.ctx.created_by, d.ctx.conta_id);
    fallbackScopes.set(d, p);
  }
  return p;
}

/** Throws ClientScopeError unless the request may WRITE rows of `clienteId` (no "é dele"). */
export async function assertClientWrite(d: Deps, clienteId: number | null | undefined): Promise<void> {
  assertClientAccess(await scopeOf(d), clienteId ?? null, false);
}

/** True when the request may READ a post: its client is visible, or the post is the user's
 * (`workflow_posts.responsavel_id` in the user's membros; the table has no author uuid column). */
export async function canReadPost(
  d: Deps,
  post: { cliente_id?: number | null; responsavel_id?: number | null },
): Promise<boolean> {
  const scope = await scopeOf(d);
  return hasClientAccess(
    scope,
    post.cliente_id ?? null,
    isOwnItem(scope, { responsavelId: post.responsavel_id ?? null }, d.ctx.created_by),
  );
}

/** Write gate for a row already fetched by id. A row the request cannot even READ answers exactly
 * like a missing one (`notFound`), so sequential ids cannot be probed. A readable row whose client
 * is not assigned (the user's own post in a hidden client) is refused with ClientScopeError: writes
 * never use "é dele". Pass `isOwn = false` for tables without an "é dele" read in the MCP. */
export async function assertRowWritable(
  d: Deps,
  row: { cliente_id?: number | null; responsavel_id?: number | null },
  notFound: string,
  isOwn?: boolean,
): Promise<void> {
  const readable = isOwn === false ? await canReadClientOrNull(d, row.cliente_id) : await canReadPost(d, row);
  if (!readable) throw new McpInputError(notFound);
  await assertClientWrite(d, row.cliente_id ?? null);
}

async function canReadClientOrNull(d: Deps, clienteId: number | null | undefined): Promise<boolean> {
  return hasClientAccess(await scopeOf(d), clienteId ?? null, false);
}

/** True when the request may read the client itself (no "é dele" for a client in v1). */
export async function canReadClient(d: Deps, clienteId: number): Promise<boolean> {
  return hasClientAccess(await scopeOf(d), clienteId, false);
}

/** Ids for list filters: `null` = no filter; `[]` = nothing visible (callers return empty). */
export async function listClientIds(d: Deps): Promise<number[] | null> {
  return visibleClientIds(await scopeOf(d));
}

// ---- clients -----------------------------------------------------------------

export async function listClients(d: Deps, args: { status?: string }): Promise<any[]> {
  const visible = await listClientIds(d);
  if (visible?.length === 0) return [];
  let q = d.db.from("clientes").select(CLIENT_PUBLIC_FIELDS.join(",")).eq("conta_id", d.ctx.conta_id);
  if (visible) q = q.in("id", visible);
  if (args.status) q = q.eq("status", args.status);
  const { data } = await q.order("nome");
  return ((data ?? []) as any[]).map(allowlistClient);
}

export async function getClient(d: Deps, args: { client_id: number }): Promise<any | null> {
  if (!(await canReadClient(d, args.client_id))) return null;
  const { data } = await d.db
    .from("clientes")
    .select(CLIENT_PUBLIC_FIELDS.join(","))
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.client_id)
    .maybeSingle();
  return data ? allowlistClient(data as any) : null;
}

/** Verify a client belongs to this workspace AND is visible to the request's client scope;
 * returns its row or null (a hidden client reads exactly like a missing one). */
async function visibleClient(d: Deps, clientId: number): Promise<any | null> {
  if (!(await canReadClient(d, clientId))) return null;
  return await verifyClient(d, clientId);
}

/** Verify a client belongs to this workspace; returns its row (public fields) or null. */
async function verifyClient(d: Deps, clientId: number): Promise<any | null> {
  const { data } = await d.db
    .from("clientes")
    .select("id, especialidade, cor")
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", clientId)
    .maybeSingle();
  return data ?? null;
}

export async function getBrandProfile(d: Deps, args: { client_id: number }): Promise<any | null> {
  const client = await visibleClient(d, args.client_id);
  if (!client) return null;

  const { data: brand } = await d.db
    .from("hub_brand")
    .select("logo_url, primary_color, secondary_color, font_primary, font_secondary")
    .eq("cliente_id", args.client_id)
    .maybeSingle();

  const { data: briefings } = await d.db
    .from("briefings")
    .select("id, title, display_order")
    .eq("conta_id", d.ctx.conta_id)
    .eq("cliente_id", args.client_id)
    .order("display_order");
  const titleById = new Map<string, string>((briefings ?? []).map((b: any) => [b.id, b.title]));

  const { data: questions } = await d.db
    .from("hub_briefing_questions")
    .select("question, answer, display_order, briefing_id")
    .eq("conta_id", d.ctx.conta_id)
    .eq("cliente_id", args.client_id)
    .order("display_order");

  return {
    especialidade: client.especialidade ?? null,
    cor: client.cor ?? null,
    visual: brand ?? null,
    briefing: (questions ?? [])
      .filter((qn: any) => qn.answer && String(qn.answer).trim().length > 0)
      .map((qn: any) => ({
        section: qn.briefing_id ? titleById.get(qn.briefing_id) ?? null : null,
        question: qn.question,
        answer: qn.answer,
      })),
  };
}

// ---- import assistant (create/find clients & members) ------------------------

/** True for null/undefined and blank/whitespace-only strings. */
export function isBlank(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "");
}

/**
 * Sigla rule from the CSV import (migration 20260729000004): strip non-ASCII
 * letters, pad with 'XX', take two chars, uppercase. A fully non-alphabetic nome
 * (e.g. "123") still yields a valid 'XX' instead of an empty sigla.
 */
export function deriveSigla(nome: string): string {
  return (nome.replace(/[^a-zA-Z]/g, "") + "XX").slice(0, 2).toUpperCase();
}

const CLIENT_MERGE_FIELDS = "id, nome, sigla, especialidade, cor, status, email, telefone, valor_mensal";

/**
 * Pages through a conta-scoped table ordered by id asc and returns the first row
 * whose trimmed, lowercased `nome` equals `nome` (the oldest match, deterministically).
 * PostgREST caps un-ranged selects at 1000 rows, so an unpaged scan goes blind past
 * the first page and a matching row there would be re-created as a duplicate.
 */
const NOME_SCAN_PAGE = 1000;
export async function findByNome(d: Deps, table: string, fields: string, nome: string): Promise<any | null> {
  const target = nome.trim().toLowerCase();
  for (let from = 0; ; from += NOME_SCAN_PAGE) {
    const { data, error } = await d.db
      .from(table)
      .select(fields)
      .eq("conta_id", d.ctx.conta_id)
      .order("id", { ascending: true })
      .range(from, from + NOME_SCAN_PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as any[];
    const match = rows.find((r) => typeof r.nome === "string" && r.nome.trim().toLowerCase() === target);
    if (match) return match;
    if (rows.length < NOME_SCAN_PAGE) return null;
  }
}

export async function createClient(
  d: Deps,
  args: {
    nome: string;
    email?: string;
    telefone?: string;
    especialidade?: string;
    valor_mensal?: number;
    status?: string;
  },
): Promise<any> {
  // A restricted member never creates clients, and the find-or-create below would otherwise
  // hand back (and fill) an existing client outside their assignments.
  if (!(await scopeOf(d)).all) throw new ClientScopeError();
  const nome = args.nome.trim();
  // Find-or-create: clientes.nome has no unique constraint, so scan the workspace's
  // rows ordered by id and match lower(trim()) in code. The FIRST match of the
  // id-ascending scan is the canonical row, deterministically, on every retry.
  const match = await findByNome(d, "clientes", CLIENT_MERGE_FIELDS, nome);

  if (match) {
    // Fill-empty merge: never overwrite. Text fields fill when blank; valor_mensal
    // fills only when SQL NULL (an explicit 0 is real data, mirroring the CSV wizard).
    const patch: Record<string, unknown> = {};
    for (const f of ["email", "telefone", "especialidade"] as const) {
      const v = args[f];
      if (!isBlank(v) && isBlank(match[f])) patch[f] = (v as string).trim();
    }
    if (args.valor_mensal != null && match.valor_mensal == null) patch.valor_mensal = args.valor_mensal;
    if (Object.keys(patch).length > 0) {
      // WITH CHECK da RLS nao protege writes service-role: conta_id explicito aqui.
      const { error: updErr } = await d.db
        .from("clientes")
        .update(patch)
        .eq("id", match.id)
        .eq("conta_id", d.ctx.conta_id);
      if (updErr) throw updErr;
    }
    return {
      ...allowlistClient({ ...match, ...patch }),
      already_existed: true,
      filled_fields: Object.keys(patch),
    };
  }

  const { data: created, error: insErr } = await d.db
    .from("clientes")
    .insert({
      conta_id: d.ctx.conta_id,
      user_id: d.ctx.created_by,
      nome,
      sigla: deriveSigla(nome),
      cor: "#eab308",
      plano: "",
      email: args.email?.trim() ?? "",
      telefone: args.telefone?.trim() ?? "",
      status: args.status ?? "ativo",
      especialidade: isBlank(args.especialidade) ? null : args.especialidade!.trim(),
      valor_mensal: args.valor_mensal ?? null,
    })
    .select(CLIENT_PUBLIC_FIELDS.join(","))
    .single();
  if (insErr) {
    if (isPlanLimitExceeded(insErr, "max_clients")) {
      throw new McpInputError("Limite de clientes do plano foi atingido.");
    }
    throw insErr;
  }
  return { ...allowlistClient(created as any), already_existed: false, filled_fields: [] };
}

const MEMBER_MERGE_FIELDS = "id, nome, cargo, tipo, custo_mensal, data_pagamento, crm_user_id, created_at";

export async function createMember(
  d: Deps,
  args: { nome: string; cargo?: string; tipo?: string; custo_mensal?: number; data_pagamento?: number },
): Promise<any> {
  const nome = args.nome.trim();
  // Same find-or-create contract as createClient: paginated id-ordered scan via
  // findByNome (Task 2's helper), oldest match wins, immune to the 1000-row
  // PostgREST page cap.
  const match = await findByNome(d, "membros", MEMBER_MERGE_FIELDS, nome);

  if (match) {
    const patch: Record<string, unknown> = {};
    if (!isBlank(args.cargo) && isBlank(match.cargo)) patch.cargo = args.cargo!.trim();
    // 0 is real data: only SQL NULL counts as empty.
    if (args.custo_mensal != null && match.custo_mensal == null) patch.custo_mensal = args.custo_mensal;
    if (Object.keys(patch).length > 0) {
      // WITH CHECK da RLS nao protege writes service-role: conta_id explicito aqui.
      const { error: updErr } = await d.db
        .from("membros")
        .update(patch)
        .eq("id", match.id)
        .eq("conta_id", d.ctx.conta_id);
      if (updErr) throw updErr;
    }
    return {
      ...allowlistMember({ ...match, ...patch }),
      already_existed: true,
      filled_fields: Object.keys(patch),
    };
  }

  const { data: created, error: insErr } = await d.db
    .from("membros")
    .insert({
      conta_id: d.ctx.conta_id,
      user_id: d.ctx.created_by,
      nome,
      cargo: args.cargo?.trim() ?? "",
      tipo: args.tipo ?? "clt",
      custo_mensal: args.custo_mensal ?? null,
      data_pagamento: args.data_pagamento ?? null,
    })
    .select(MEMBER_PUBLIC_FIELDS.join(","))
    .single();
  if (insErr) throw insErr;
  return { ...allowlistMember(created as any), already_existed: false, filled_fields: [] };
}

export async function listMembers(d: Deps): Promise<any[]> {
  const { data, error } = await d.db
    .from("membros")
    .select(MEMBER_PUBLIC_FIELDS.join(","))
    .eq("conta_id", d.ctx.conta_id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as any[]).map(allowlistMember);
}

// ---- post enrichment helpers -------------------------------------------------

/** modo + anotacao for a set of posts, read from the seeded custom properties. */
async function loadPostProps(
  d: Deps,
  postIds: number[],
): Promise<Map<number, { modo: string | null; anotacao: string | null }>> {
  const out = new Map<number, { modo: string | null; anotacao: string | null }>();
  if (postIds.length === 0) return out;
  const { data } = await d.db
    .from("post_property_values")
    .select("post_id, value, template_property_definitions!inner(name, conta_id)")
    .in("post_id", postIds)
    .eq("template_property_definitions.conta_id", d.ctx.conta_id)
    .in("template_property_definitions.name", [MCP_PROP_MODO, MCP_PROP_ANOTACAO]);
  for (const row of data ?? []) {
    const name = (row as any).template_property_definitions?.name as string;
    const v = coercePropValue((row as any).value);
    const entry = out.get((row as any).post_id) ?? { modo: null, anotacao: null };
    if (name === MCP_PROP_MODO) entry.modo = v;
    else if (name === MCP_PROP_ANOTACAO) entry.anotacao = v;
    out.set((row as any).post_id, entry);
  }
  return out;
}

function coercePropValue(value: any): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && typeof value.value === "string") return value.value;
  return JSON.stringify(value);
}

/** Per-post media kinds/durations (NOT signed) — enough for format/slide derivation. */
async function loadMediaLite(
  d: Deps,
  postIds: number[],
): Promise<Map<number, { kind: string; duration_seconds: number | null }[]>> {
  const out = new Map<number, { kind: string; duration_seconds: number | null }[]>();
  if (postIds.length === 0) return out;
  const { data } = await d.db
    .from("post_file_links")
    .select("post_id, sort_order, files!inner(kind, duration_seconds)")
    .eq("conta_id", d.ctx.conta_id)
    .in("post_id", postIds)
    .order("sort_order");
  for (const row of data ?? []) {
    const arr = out.get((row as any).post_id) ?? [];
    arr.push({
      kind: (row as any).files.kind,
      duration_seconds: (row as any).files.duration_seconds ?? null,
    });
    out.set((row as any).post_id, arr);
  }
  return out;
}

/** Published metrics keyed by media id AND permalink, for the given posts. */
async function loadMetrics(
  d: Deps,
  posts: { instagram_media_id: string | null; instagram_permalink: string | null }[],
): Promise<{ byMediaId: Map<string, PostMetricRow>; byPermalink: Map<string, PostMetricRow> }> {
  const mediaIds = posts.map((p) => p.instagram_media_id).filter((x): x is string => !!x);
  const permalinks = posts.map((p) => p.instagram_permalink).filter((x): x is string => !!x);
  const byMediaId = new Map<string, PostMetricRow>();
  const byPermalink = new Map<string, PostMetricRow>();
  if (mediaIds.length === 0 && permalinks.length === 0) return { byMediaId, byPermalink };

  // Tenant scope: instagram_posts has no conta_id column, so scope through the
  // account chain (instagram_posts -> instagram_accounts -> clientes.conta_id)
  // via inner joins. Defense-in-depth: the media-id path is already airtight
  // (UNIQUE(instagram_post_id)), but the permalink path has no DB-level
  // uniqueness, so this closes any cross-tenant permalink collision.
  const cols =
    "instagram_post_id, permalink, reach, saved, shares, comments, likes, impressions, unavailable_metrics, media_type, " +
    "instagram_accounts!inner(clientes!inner(conta_id))";
  const collect = (rows: any[]) => {
    for (const r of rows ?? []) {
      const m: PostMetricRow = {
        reach: r.reach ?? 0, saved: r.saved ?? 0, shares: r.shares ?? 0,
        comments: r.comments ?? 0, likes: r.likes ?? 0, impressions: r.impressions ?? 0,
        unavailable: Array.isArray(r.unavailable_metrics) ? r.unavailable_metrics : [],
        media_type: r.media_type ?? "UNKNOWN",
      };
      if (r.instagram_post_id) byMediaId.set(r.instagram_post_id, m);
      if (r.permalink) byPermalink.set(r.permalink, m);
    }
  };
  if (mediaIds.length) {
    const { data } = await d.db
      .from("instagram_posts")
      .select(cols)
      .in("instagram_post_id", mediaIds)
      .eq("instagram_accounts.clientes.conta_id", d.ctx.conta_id);
    collect(data ?? []);
  }
  if (permalinks.length) {
    const { data } = await d.db
      .from("instagram_posts")
      .select(cols)
      .in("permalink", permalinks)
      .eq("instagram_accounts.clientes.conta_id", d.ctx.conta_id);
    collect(data ?? []);
  }
  return { byMediaId, byPermalink };
}

function metricsFor(
  post: { instagram_media_id: string | null; instagram_permalink: string | null },
  maps: { byMediaId: Map<string, PostMetricRow>; byPermalink: Map<string, PostMetricRow> },
): PostMetricRow | null {
  if (post.instagram_media_id && maps.byMediaId.has(post.instagram_media_id)) {
    return maps.byMediaId.get(post.instagram_media_id)!;
  }
  if (post.instagram_permalink && maps.byPermalink.has(post.instagram_permalink)) {
    return maps.byPermalink.get(post.instagram_permalink)!;
  }
  return null;
}

// ---- posts -------------------------------------------------------------------

const HORIZONTAL_SO_REELS = "video_orientacao 'horizontal' só vale para posts do tipo reels.";

/** Orientação gravada; ausente vale vertical. */
function orientacaoOf(row: { video_orientacao?: string | null }): VideoOrientacao {
  return row.video_orientacao === "horizontal" ? "horizontal" : "vertical";
}

const POST_COLS =
  "id, workflow_id, cliente_id, titulo, tipo, status, ig_caption, conteudo_plain, created_via, " +
  "instagram_media_id, instagram_permalink, scheduled_at, published_at, created_at, video_orientacao";

export async function listPosts(
  d: Deps,
  args: {
    client_id?: number;
    formato?: string;
    modo?: string;
    published_since?: string;
    sort_by_metric?: SortKey;
    limit?: number;
  },
): Promise<any[] | { posts: any[]; truncated: boolean; cap: number }> {
  const limit = Math.min(Math.max(1, args.limit ?? 50), 200);

  // Derived sort = a rate key or ig_score (requires in-memory sort after fetching a larger cap).
  const derived = args.sort_by_metric !== undefined &&
    (DERIVED_SORT_KEYS as readonly string[]).includes(args.sort_by_metric);

  if (args.sort_by_metric === "ig_score" && args.client_id === undefined) {
    throw new McpInputError("ig_score sort requires client_id");
  }

  const visible = await listClientIds(d);
  if (visible?.length === 0) return derived ? { posts: [], truncated: false, cap: DERIVED_SORT_CAP } : [];

  let q = d.db.from("workflow_posts").select(POST_COLS).eq("conta_id", d.ctx.conta_id);
  // Acesso por cliente: lists show only the assigned clients' posts (no "é dele" in lists).
  if (visible) q = q.in("cliente_id", visible);

  // cliente_id e sempre igual ao cliente do workflow para posts anexados (invariante
  // da Task 1), entao filtrar direto por ele preserva o comportamento anterior e
  // inclui os avulsos do cliente de graca.
  if (args.client_id !== undefined) q = q.eq("cliente_id", args.client_id);
  if (args.formato) q = q.eq("tipo", args.formato);
  if (args.published_since) q = q.gte("published_at", args.published_since);

  if (derived) {
    // Skip the early published_at order+limit; fetch up to the cap for in-memory sort.
    q = q.limit(DERIVED_SORT_CAP);
  } else {
    q = q.order("published_at", { ascending: false, nullsFirst: false }).limit(limit);
  }

  const { data: posts } = await q;
  const rows = (posts ?? []) as any[];
  const truncated = derived && rows.length >= DERIVED_SORT_CAP;

  if (rows.length === 0) return derived ? { posts: [], truncated: false, cap: DERIVED_SORT_CAP } : [];

  const ids = rows.map((p) => p.id);
  const [props, media, metricMaps] = await Promise.all([
    loadPostProps(d, ids),
    loadMediaLite(d, ids),
    loadMetrics(d, rows),
  ]);

  // Load distributions once if client_id is provided (needed for ig_score).
  const dists = args.client_id !== undefined
    ? await loadClientRateDistributions(d, args.client_id)
    : null;

  let result = rows.map((p) => {
    const pm = props.get(p.id) ?? { modo: null, anotacao: null };
    const fmt = deriveFormatMeta(p.tipo, media.get(p.id) ?? []);
    const mrow = metricsFor(p, metricMaps);
    const rates = mrow
      ? computeRates(mrow, mrow.unavailable)
      : { share_rate: null, like_rate: null, save_rate: null, comment_rate: null };
    let ig_score: number | null = null;
    if (dists && mrow) {
      const samples = selectRateSamples(mrow.media_type, dists);
      ig_score = igAlignedScore(rates, samples);
    }
    return {
      id: p.id,
      workflow_id: p.workflow_id,
      cliente_id: p.cliente_id,
      titulo: p.titulo,
      tipo: p.tipo,
      video_orientacao: orientacaoOf(p),
      status: p.status,
      ig_caption: p.ig_caption ?? null,
      slide_1_text: firstLine(p.conteudo_plain),
      modo: pm.modo,
      anotacao: pm.anotacao,
      num_slides: fmt.num_slides,
      duration_seconds: fmt.duration_seconds,
      published: p.published_at !== null,
      published_at: p.published_at,
      instagram_permalink: p.instagram_permalink ?? null,
      created_via: p.created_via,
      metrics: mrow,
      views: mrow?.impressions ?? null,
      ...rates,
      ig_score,
    };
  });

  if (args.modo) result = result.filter((r) => r.modo === args.modo);

  if (args.sort_by_metric) {
    const k = args.sort_by_metric;
    const val = (r: any): number => {
      if ((METRIC_KEYS as readonly string[]).includes(k)) return r.metrics?.[k] ?? -Infinity;
      if (k === "ig_score") return r.ig_score ?? -Infinity;
      // rate key
      return r[k] ?? -Infinity;
    };
    result.sort((a, b) => val(b) - val(a));
  }

  if (derived) {
    result = result.slice(0, limit);
    return { posts: result, truncated, cap: DERIVED_SORT_CAP };
  }
  return result;
}

export async function getPost(d: Deps, args: { post_id: number }): Promise<any | null> {
  const { data: post } = await d.db
    .from("workflow_posts")
    .select(`${POST_COLS}, responsavel_id`)
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.post_id)
    .maybeSingle();
  if (!post) return null;
  const p = post as any;
  // Hidden client and not the user's post: same answer as a missing post.
  if (!(await canReadPost(d, p))) return null;

  const [props, metricMaps] = await Promise.all([
    loadPostProps(d, [p.id]),
    loadMetrics(d, [p]),
  ]);

  // Signed media (1h) for the single post.
  const { data: links } = await d.db
    .from("post_file_links")
    .select("id, is_cover, sort_order, files!inner(id, r2_key, thumbnail_r2_key, kind, mime_type, width, height, duration_seconds)")
    .eq("conta_id", d.ctx.conta_id)
    .eq("post_id", p.id)
    .order("sort_order");
  const signUrl = sign(d);
  const media = await Promise.all(
    (links ?? []).map(async (l: any) => ({
      link_id: l.id,
      file_id: l.files.id,
      sort_order: l.sort_order,
      kind: l.files.kind,
      mime_type: l.files.mime_type,
      width: l.files.width,
      height: l.files.height,
      duration_seconds: l.files.duration_seconds ?? null,
      is_cover: l.is_cover,
      url: await signUrl(l.files.r2_key),
      thumbnail_url: l.files.thumbnail_r2_key ? await signUrl(l.files.thumbnail_r2_key) : null,
    })),
  );

  const pm = props.get(p.id) ?? { modo: null, anotacao: null };
  const fmt = deriveFormatMeta(p.tipo, media.map((m) => ({ kind: m.kind, duration_seconds: m.duration_seconds })));
  const mrow = metricsFor(p, metricMaps);
  const rates = mrow
    ? computeRates(mrow, mrow.unavailable)
    : { share_rate: null, like_rate: null, save_rate: null, comment_rate: null };

  let ig_score: number | null = null;
  let tiers: Record<RateKey, ReturnType<typeof performanceTier>> | null = null;
  {
    // cliente_id vem direto do post (sempre presente, anexado ou avulso); nao ha
    // mais necessidade de buscar o workflow so para achar o cliente.
    const clientId = p.cliente_id;
    if (clientId && mrow) {
      const dists = await loadClientRateDistributions(d, clientId);
      const samples = selectRateSamples(mrow.media_type, dists);
      ig_score = igAlignedScore(rates, samples);
      tiers = {} as Record<RateKey, ReturnType<typeof performanceTier>>;
      for (const key of Object.keys(IG_RATE_WEIGHTS) as RateKey[]) {
        const s = samples[key];
        tiers[key] = s.length >= MIN_SAMPLE ? performanceTier(rates[key], quartiles(s)) : null;
      }
    }
  }

  return {
    id: p.id,
    workflow_id: p.workflow_id,
    cliente_id: p.cliente_id,
    titulo: p.titulo,
    tipo: p.tipo,
    video_orientacao: orientacaoOf(p),
    status: p.status,
    ig_caption: p.ig_caption ?? null,
    conteudo_plain: p.conteudo_plain ?? null,
    slide_1_text: firstLine(p.conteudo_plain),
    modo: pm.modo,
    anotacao: pm.anotacao,
    num_slides: fmt.num_slides,
    duration_seconds: fmt.duration_seconds,
    media,
    published: p.published_at !== null,
    published_at: p.published_at,
    scheduled_at: p.scheduled_at,
    instagram_permalink: p.instagram_permalink ?? null,
    created_via: p.created_via,
    metrics: mrow,
    views: mrow?.impressions ?? null,
    ...rates,
    ig_score,
    tiers,
  };
}

// ---- performance baseline ----------------------------------------------------

export async function getPerformanceBaseline(
  d: Deps,
  args: { client_id: number },
): Promise<any | null> {
  const client = await visibleClient(d, args.client_id);
  if (!client) return null;

  const dists = await loadClientRateDistributions(d, args.client_id);
  const METRICS: (RateKey | "reach")[] = ["share_rate", "like_rate", "save_rate", "comment_rate", "reach"];
  const bucketStats = (b: DistBuckets) => {
    const out: Record<string, { n: number; quartiles: ReturnType<typeof quartiles> }> = {};
    for (const m of METRICS) {
      const xs = b[m] ?? [];
      out[m] = { n: xs.length, quartiles: xs.length >= MIN_SAMPLE ? quartiles(xs) : null };
    }
    return out;
  };
  const by_format: Record<string, ReturnType<typeof bucketStats>> = {};
  for (const [fmt, b] of Object.entries(dists.byFormat)) by_format[fmt] = bucketStats(b);

  return {
    sample_size: dists.sampleSize,
    weights: IG_RATE_WEIGHTS,
    weights_note: "Internal IG-aligned heuristic (shares>likes>saves>comments), not Instagram's published weights.",
    overall: bucketStats(dists.overall),
    by_format,
  };
}

// ---- rate distributions ------------------------------------------------------

export type DistBuckets = Record<RateKey, number[]> & { reach: number[] };

function emptyBuckets(): DistBuckets {
  return { share_rate: [], like_rate: [], save_rate: [], comment_rate: [], reach: [] };
}

/** Load a client's per-format and overall rate (+raw reach) distributions. */
export async function loadClientRateDistributions(
  d: Deps,
  clientId: number,
): Promise<{ sampleSize: number; overall: DistBuckets; byFormat: Record<string, DistBuckets> }> {
  // Workspace-ownership guard: callers pass an agent-supplied client_id, so a
  // non-owned/unknown client must yield empty buckets (no cross-tenant leak). A client hidden by
  // the request's client scope also yields empty buckets (its analytics are not "context").
  const client = await visibleClient(d, clientId);
  if (!client) return { sampleSize: 0, overall: emptyBuckets(), byFormat: {} };

  const { data: accounts } = await d.db
    .from("instagram_accounts").select("id").eq("client_id", clientId);
  const accountIds = (accounts ?? []).map((a: any) => a.id);
  const overall = emptyBuckets();
  const byFormat: Record<string, DistBuckets> = {};
  if (accountIds.length === 0) return { sampleSize: 0, overall, byFormat };

  const { data: posts } = await d.db
    .from("instagram_posts")
    .select("media_type, reach, impressions, saved, shares, likes, comments, unavailable_metrics")
    .in("instagram_account_id", accountIds);
  const rows = (posts ?? []) as any[];

  for (const p of rows) {
    const unavailable = Array.isArray(p.unavailable_metrics) ? p.unavailable_metrics : [];
    const rates = computeRates(
      { shares: p.shares ?? 0, likes: p.likes ?? 0, saved: p.saved ?? 0, comments: p.comments ?? 0, impressions: p.impressions ?? 0 },
      unavailable,
    );
    const fmt = p.media_type ?? "UNKNOWN";
    byFormat[fmt] ??= emptyBuckets();
    for (const key of Object.keys(IG_RATE_WEIGHTS) as RateKey[]) {
      const v = rates[key];
      if (v !== null) { overall[key].push(v); byFormat[fmt][key].push(v); }
    }
    if (!unavailable.includes("reach") && typeof p.reach === "number") {
      overall.reach.push(p.reach); byFormat[fmt].reach.push(p.reach);
    }
  }
  return { sampleSize: rows.length, overall, byFormat };
}

/** Pick, per rate, the format sample if it has >= MIN_SAMPLE, else the overall sample. */
export function selectRateSamples(
  format: string,
  dists: { overall: DistBuckets; byFormat: Record<string, DistBuckets> },
): Record<RateKey, number[]> {
  const fmt = dists.byFormat[format];
  const out = {} as Record<RateKey, number[]>;
  for (const key of Object.keys(IG_RATE_WEIGHTS) as RateKey[]) {
    const f = fmt?.[key] ?? [];
    out[key] = f.length >= MIN_SAMPLE ? f : (dists.overall[key] ?? []);
  }
  return out;
}

/** Tier a post's `saved` metric against its client's baseline (for that format). */
export function tierForPost(
  saved: number | null,
  baseline: Quartiles | null,
): ReturnType<typeof performanceTier> {
  return performanceTier(saved, baseline);
}

// ---- workflows & ideas -------------------------------------------------------

export async function listWorkflows(
  d: Deps,
  args: { client_id?: number; status?: string },
): Promise<any[]> {
  const visible = await listClientIds(d);
  if (visible?.length === 0) return [];
  let q = d.db
    .from("workflows")
    .select("id, cliente_id, titulo, status, etapa_atual, created_via, created_at")
    .eq("conta_id", d.ctx.conta_id);
  if (visible) q = q.in("cliente_id", visible);
  if (args.client_id !== undefined) q = q.eq("cliente_id", args.client_id);
  if (args.status) q = q.eq("status", args.status);
  const { data } = await q.order("created_at", { ascending: false });
  return data ?? [];
}

export async function listIdeas(
  d: Deps,
  args: { client_id?: number; status?: string; tipo?: string },
): Promise<any[]> {
  const visible = await listClientIds(d);
  if (visible?.length === 0) return [];
  let q = d.db
    .from("ideias")
    .select("id, cliente_id, titulo, descricao, status, tipo, tarefa_id, links, created_at, origem, visivel_no_hub, audio_transcript")
    .eq("workspace_id", d.ctx.conta_id);
  if (visible) q = q.in("cliente_id", visible);
  if (args.client_id !== undefined) q = q.eq("cliente_id", args.client_id);
  if (args.status) q = q.eq("status", args.status);
  if (args.tipo) q = q.eq("tipo", args.tipo);
  const { data } = await q.order("created_at", { ascending: false });
  return data ?? [];
}

// ---- tarefas -----------------------------------------------------------------

export const TASK_STATUSES: string[] = ["pendente", "em_andamento", "concluida"];

// deno-lint-ignore no-explicit-any
function flattenTaskRow(row: any) {
  const { clientes, tarefa_tag_links, subtarefas, ...t } = row;
  const subs = subtarefas ?? [];
  return {
    ...t,
    cliente_nome: clientes?.nome ?? null,
    // deno-lint-ignore no-explicit-any
    tags: (tarefa_tag_links ?? []).map((l: any) => l.tarefa_tags).filter(Boolean),
    subtarefas_total: subs.length,
    // deno-lint-ignore no-explicit-any
    subtarefas_concluidas: subs.filter((s: any) => s.concluida).length,
  };
}

const TASK_SELECT =
  "id, titulo, descricao, status, responsavel_id, cliente_id, data_limite, concluida_em, serie_id, created_at, updated_at";

async function assertMembroInWorkspace(d: Deps, membroId: number): Promise<void> {
  const { data } = await d.db
    .from("membros").select("id")
    .eq("conta_id", d.ctx.conta_id).eq("id", membroId).maybeSingle();
  if (!data) throw new McpInputError("Responsável não encontrado neste workspace.");
}

async function assertClienteInWorkspace(d: Deps, clienteId: number): Promise<void> {
  const { data } = await d.db
    .from("clientes").select("id")
    .eq("conta_id", d.ctx.conta_id).eq("id", clienteId).maybeSingle();
  if (!data) throw new McpInputError("Cliente não encontrado neste workspace.");
}

export async function listTasks(
  d: Deps,
  args: { status?: string; responsavel_id?: number; cliente_id?: number; limit?: number },
): Promise<any[]> {
  const limit = Math.min(Math.max(1, args.limit ?? 50), 200);
  const visible = await listClientIds(d);
  if (visible?.length === 0) return [];
  let q = d.db
    .from("tarefas")
    .select(`${TASK_SELECT}, clientes(nome), tarefa_tag_links(tarefa_tags(id, nome, cor)), subtarefas(id, concluida)`)
    .eq("conta_id", d.ctx.conta_id);
  // Restricted: only tasks of assigned clients (tasks without a client are left out, even the user's).
  if (visible) q = q.in("cliente_id", visible);
  if (args.status) q = q.eq("status", args.status);
  if (args.responsavel_id !== undefined) q = q.eq("responsavel_id", args.responsavel_id);
  if (args.cliente_id !== undefined) q = q.eq("cliente_id", args.cliente_id);
  const { data, error } = await q
    .order("data_limite", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as any[]).map(flattenTaskRow);
}

export async function createTask(
  d: Deps,
  args: { titulo: string; descricao?: string; responsavel_id?: number; cliente_id?: number; data_limite?: string },
): Promise<any> {
  // WITH CHECK da RLS nao protege writes service-role: validacao explicita aqui.
  // Acesso por cliente: a restricted member only writes tasks of assigned clients (never a task
  // without a client); no "é dele" exception on writes.
  await assertClientWrite(d, args.cliente_id ?? null);
  if (args.responsavel_id != null) await assertMembroInWorkspace(d, args.responsavel_id);
  if (args.cliente_id != null) await assertClienteInWorkspace(d, args.cliente_id);
  const { data, error } = await d.db
    .from("tarefas")
    .insert({
      conta_id: d.ctx.conta_id,
      user_id: d.ctx.created_by, // uuid do criador da key; NUNCA ctx.key_id (pode nao ser uuid em OAuth)
      titulo: args.titulo,
      descricao: args.descricao ?? null,
      status: "pendente",
      responsavel_id: args.responsavel_id ?? null,
      cliente_id: args.cliente_id ?? null,
      data_limite: args.data_limite ?? null,
    })
    .select(TASK_SELECT)
    .single();
  if (error) throw error;
  return data;
}

export async function updateTask(
  d: Deps,
  args: {
    task_id: number;
    titulo?: string;
    descricao?: string | null;
    status?: string;
    responsavel_id?: number | null;
    data_limite?: string | null;
  },
): Promise<any> {
  const FIELDS = ["titulo", "descricao", "status", "responsavel_id", "data_limite"];
  if (!FIELDS.some((f) => Object.hasOwn(args, f))) {
    throw new McpInputError("Informe ao menos um campo para atualizar.");
  }
  if (Object.hasOwn(args, "status") && !TASK_STATUSES.includes(args.status as string)) {
    throw new McpInputError("Status inválido.");
  }

  const { data: existing } = await d.db
    .from("tarefas").select("id, cliente_id")
    .eq("conta_id", d.ctx.conta_id).eq("id", args.task_id).maybeSingle();
  if (!existing) throw new McpInputError("Tarefa não encontrada neste workspace.");
  // No "é dele" read for tasks in the MCP: a hidden task answers like a missing one.
  await assertRowWritable(d, existing as any, "Tarefa não encontrada neste workspace.", false);

  if (Object.hasOwn(args, "responsavel_id") && args.responsavel_id != null) {
    await assertMembroInWorkspace(d, args.responsavel_id);
  }

  // null limpa, omitido preserva (Object.hasOwn distingue os dois).
  const payload: Record<string, unknown> = {};
  if (Object.hasOwn(args, "titulo")) payload.titulo = args.titulo;
  if (Object.hasOwn(args, "descricao")) {
    payload.descricao = args.descricao;
    // MCP descriptions are plain text. Clear any previous TipTap document so the
    // CRM does not prefer stale rich content over this update.
    payload.descricao_rich = null;
  }
  if (Object.hasOwn(args, "status")) payload.status = args.status; // concluida_em: trigger do banco
  if (Object.hasOwn(args, "responsavel_id")) payload.responsavel_id = args.responsavel_id;
  if (Object.hasOwn(args, "data_limite")) payload.data_limite = args.data_limite;

  const { data, error } = await d.db
    .from("tarefas")
    .update(payload)
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.task_id)
    .select(TASK_SELECT)
    .maybeSingle();
  if (error) throwTaskWriteError(error);
  if (!data) throw new McpInputError("Tarefa não encontrada neste workspace.");
  return data;
}

// ---- pages -------------------------------------------------------------------

export async function listPages(
  d: Deps,
  args: { client_id?: number },
): Promise<any[]> {
  const visible = await listClientIds(d);
  if (visible?.length === 0) return [];
  let q = d.db
    .from("hub_pages")
    .select("id, cliente_id, title, content, display_order, created_at")
    .eq("conta_id", d.ctx.conta_id);
  if (visible) q = q.in("cliente_id", visible);
  if (args.client_id !== undefined) q = q.eq("cliente_id", args.client_id);
  const { data, error } = await q
    .order("cliente_id")
    .order("display_order")
    .order("created_at");
  if (error) throw error;
  return ((data ?? []) as any[]).map((row) => ({
    ...row,
    content: pageContentToMarkdown(row.content),
  }));
}

// ---- workflow templates ------------------------------------------------------

export async function listWorkflowTemplates(d: Deps, _args: Record<string, never>): Promise<any[]> {
  const { data: templates, error } = await d.db
    .from("workflow_templates")
    .select("id, nome, modo_prazo, etapas")
    .eq("conta_id", d.ctx.conta_id)
    .order("nome", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw error;
  const rows = (templates ?? []) as any[];
  if (rows.length === 0) return [];

  const templateIds = rows.map((t) => t.id);
  const { data: defs, error: defErr } = await d.db
    .from("template_property_definitions")
    .select("id, template_id, name, type, config, portal_visible, display_order")
    .eq("conta_id", d.ctx.conta_id)
    .in("template_id", templateIds)
    .order("display_order", { ascending: true })
    .order("id", { ascending: true });
  if (defErr) throw defErr;

  const propsByTemplate = new Map<number, any[]>();
  for (const def of (defs ?? []) as any[]) {
    const list = propsByTemplate.get(def.template_id) ?? [];
    list.push({
      id: def.id,
      name: def.name,
      type: def.type,
      config: def.config && typeof def.config === "object" && !Array.isArray(def.config) ? def.config : {},
      portal_visible: def.portal_visible,
      display_order: def.display_order,
    });
    propsByTemplate.set(def.template_id, list);
  }

  return rows.map((t) => ({
    id: t.id,
    nome: t.nome,
    modo_prazo: t.modo_prazo ?? null,
    etapas: projectTemplateEtapas(t.etapas),
    properties: propsByTemplate.get(t.id) ?? [],
  }));
}

// ---- post feedback -----------------------------------------------------------

const FEEDBACK_SCAN_CAP = 2000;

export async function listPostFeedback(
  d: Deps,
  args: { post_id?: number; client_id?: number; action?: string; since?: string; limit?: number },
): Promise<any[]> {
  const limit = Math.min(Math.max(1, args.limit ?? 25), 100);

  // Acesso por cliente. One post: read by id, with the "é dele" rule (a hidden post answers like
  // a post without feedback). Otherwise: only the assigned clients' posts.
  let visible = await listClientIds(d);
  if (args.post_id !== undefined) {
    if (visible) {
      const { data: post, error } = await d.db
        .from("workflow_posts")
        .select("id, cliente_id, responsavel_id")
        .eq("conta_id", d.ctx.conta_id)
        .eq("id", args.post_id)
        .maybeSingle();
      if (error) throw error;
      if (!post || !(await canReadPost(d, post as any))) return [];
    }
    visible = null; // the post itself is the filter
  }
  if (visible?.length === 0) return [];

  // Shared tenant + content filters, applied to BOTH post_approvals reads.
  // client_id filtra direto por workflow_posts.cliente_id: cobre anexados e
  // avulsos igualmente, sem precisar resolver workflow_id -> cliente antes.
  const applyFilters = (q: any) => {
    q = q.eq("workflow_posts.conta_id", d.ctx.conta_id); // never read post_approvals by bare post_id
    if (args.post_id !== undefined) q = q.eq("post_id", args.post_id);
    if (args.client_id !== undefined) q = q.eq("workflow_posts.cliente_id", args.client_id);
    if (visible) q = q.in("workflow_posts.cliente_id", visible);
    if (args.action) q = q.eq("action", args.action);
    if (args.since) q = q.gte("created_at", args.since);
    return q;
  };

  // Same tenant + filters for the client-note scan. Notes are not approvals, so an
  // `action` filter (which only approvals carry) turns the note SCAN off: notes never
  // make a post qualify then. The notes of the posts the approvals picked are still
  // loaded in phase 2. `since` filters on the note's own created_at only (replies and
  // later activity on an older note do not requalify it).
  // Internal notes are never read: list_post_feedback is the client-feedback view.
  const scanNotes = async (): Promise<any[]> => {
    if (args.action) return [];
    let q = d.db.from("post_media_notes")
      .select("post_id, created_at, workflow_posts!inner(titulo, status, conta_id, cliente_id)")
      .eq("conta_id", d.ctx.conta_id)
      .eq("visibility", "client");
    if (args.post_id !== undefined) q = q.eq("post_id", args.post_id);
    if (args.client_id !== undefined) q = q.eq("workflow_posts.cliente_id", args.client_id);
    if (visible) q = q.in("workflow_posts.cliente_id", visible);
    if (args.since) q = q.gte("created_at", args.since);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(FEEDBACK_SCAN_CAP);
    // Notes are additive: a failed scan (e.g. this function deployed before migration
    // 20261026000001) leaves the approvals feed working instead of failing the tool.
    if (error) {
      console.error("[mcp] list_post_feedback note scan failed:", error);
      return [];
    }
    return (data ?? []) as any[];
  };

  // Phase 1 — pick post ids (capped scans of approvals and client notes, newest first).
  const [{ data: scanData, error: scanErr }, noteScanRows] = await Promise.all([
    applyFilters(
      d.db.from("post_approvals").select("post_id, created_at, workflow_posts!inner(conta_id)"),
    ).order("created_at", { ascending: false }).limit(FEEDBACK_SCAN_CAP),
    scanNotes(),
  ]);
  if (scanErr) throw scanErr;
  const scanRows = (scanData ?? []) as any[];
  if (scanRows.length === FEEDBACK_SCAN_CAP || noteScanRows.length === FEEDBACK_SCAN_CAP) {
    console.warn(`[mcp] list_post_feedback hit SCAN_CAP=${FEEDBACK_SCAN_CAP} for conta ${d.ctx.conta_id}`);
  }
  const postMeta = new Map<number, PostMeta>();
  for (const r of noteScanRows) {
    if (!r.workflow_posts || postMeta.has(r.post_id)) continue;
    postMeta.set(r.post_id, {
      titulo: r.workflow_posts.titulo,
      status: r.workflow_posts.status,
      cliente_id: r.workflow_posts.cliente_id,
    });
  }
  const merged = [...scanRows, ...noteScanRows]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const chosenIds = topDistinctPostIds(merged, limit);
  if (chosenIds.length === 0) return [];

  // Phase 2a (feedback) + 2b (timeline), in parallel.
  const feedbackP = applyFilters(
    d.db.from("post_approvals").select(
      "post_id, action, comentario, is_workspace_user, created_at, " +
      "workflow_posts!inner(workflow_id, titulo, status, conta_id, cliente_id)",
    ),
  ).in("post_id", chosenIds);
  const eventsP = d.db.from("post_status_events")
    .select("post_id, from_status, to_status, source, actor_name, created_at")
    .eq("conta_id", d.ctx.conta_id)
    .in("post_id", chosenIds)
    .order("created_at", { ascending: true });
  const [{ data: fbData, error: fbErr }, { data: evData, error: evErr }, mediaNotes] = await Promise.all([
    feedbackP,
    eventsP,
    loadClientMediaNotesForPosts(d, chosenIds).catch((e) => {
      // Same degrade as the scan: the feedback and timeline still answer.
      console.error("[mcp] list_post_feedback note load failed:", e);
      return [] as MediaNoteRow[];
    }),
  ]);
  if (fbErr) throw fbErr;
  if (evErr) throw evErr;

  // cliente_id vem direto do embed (sempre presente, anexado ou avulso); nao ha
  // mais resolucao workflow_id -> cliente, entao nenhuma linha e descartada.
  const feedbackRows: FeedbackRow[] = ((fbData ?? []) as any[]).map((r) => ({
    post_id: r.post_id,
    titulo: r.workflow_posts.titulo,
    status: r.workflow_posts.status,
    cliente_id: r.workflow_posts.cliente_id,
    action: r.action,
    comentario: r.comentario ?? null,
    is_workspace_user: r.is_workspace_user,
    created_at: r.created_at,
  }));

  const statusEvents: StatusEventRow[] = ((evData ?? []) as any[]).map((e) => ({
    post_id: e.post_id,
    from_status: e.from_status ?? null,
    to_status: e.to_status,
    source: e.source,
    actor_name: e.actor_name ?? null,
    created_at: e.created_at,
  }));

  return buildPostFeedback(feedbackRows, statusEvents, mediaNotes, postMeta);
}

/**
 * Client-visible notes of the chosen posts with their replies. Complete threads: the
 * `since` filter only picks which posts qualify, it never cuts a thread. The tenant
 * filter is on every read (service role bypasses RLS). `file_id` and `hub_token` are
 * never selected. Paginated, so the 1000-row PostgREST cap cannot truncate silently.
 */
async function loadClientMediaNotesForPosts(
  d: Deps,
  postIds: number[],
): Promise<MediaNoteRow[]> {
  if (postIds.length === 0) return [];
  const notes = await fetchAllRows<any>((from, to) =>
    d.db.from("post_media_notes_v")
      .select(
        "id, post_id, media_kind, slide_index_at_creation, current_slide_index, is_previous_version, " +
        "t_seconds, x, visibility, author_kind, body, status, created_at",
      )
      .eq("conta_id", d.ctx.conta_id)
      .eq("visibility", "client")
      .in("post_id", postIds)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (notes.length === 0) return [];

  const replyChunks = await Promise.all(
    chunk(notes.map((n) => n.id as number)).map((ids) =>
      fetchAllRows<any>((from, to) =>
        d.db.from("post_media_note_replies")
          .select("note_id, author_kind, body, created_at")
          .eq("conta_id", d.ctx.conta_id)
          .in("note_id", ids)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)
      )
    ),
  );
  const repliesByNote = new Map<number, NonNullable<MediaNoteRow["replies"]>>();
  for (const r of replyChunks.flat()) {
    const arr = repliesByNote.get(r.note_id) ?? [];
    arr.push({ author_kind: r.author_kind, body: r.body, created_at: r.created_at });
    repliesByNote.set(r.note_id, arr);
  }
  return notes.map((n) => ({
    id: n.id,
    post_id: n.post_id,
    media_kind: n.media_kind,
    slide_index_at_creation: n.slide_index_at_creation,
    current_slide_index: n.current_slide_index ?? null,
    is_previous_version: n.is_previous_version === true,
    t_seconds: n.t_seconds == null ? null : Number(n.t_seconds),
    x: n.x ?? null,
    visibility: n.visibility,
    author_kind: n.author_kind,
    body: n.body,
    status: n.status,
    created_at: n.created_at,
    replies: repliesByNote.get(n.id) ?? [],
  }));
}

// ---- writes ------------------------------------------------------------------

async function verifyActiveWorkflow(d: Deps, workflowId: number): Promise<any | null> {
  const { data } = await d.db
    .from("workflows")
    .select("id, cliente_id")
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", workflowId)
    .eq("status", "ativo")
    .maybeSingle();
  return data ?? null;
}

function defaultEtapa(now: string) {
  return {
    ordem: 0, nome: "Conteúdo", prazo_dias: 0, tipo_prazo: "corridos", tipo: "padrao",
    status: "ativo", iniciado_em: now, responsavel_id: null, concluido_em: null, data_limite: null,
  };
}

export async function createWorkflow(
  d: Deps,
  args: { client_id: number; titulo: string; template_id?: number },
): Promise<any> {
  // Scope first: a restricted member gets the same refusal whether the client exists or not.
  await assertClientWrite(d, args.client_id);
  const client = await verifyClient(d, args.client_id);
  if (!client) throw new McpInputError("Cliente não encontrado neste workspace.");

  // Optional template (tenant-scoped); DB error re-thrown before the not-found check.
  let template: any = null;
  if (args.template_id !== undefined) {
    const { data, error } = await d.db
      .from("workflow_templates")
      .select("id, etapas")
      .eq("conta_id", d.ctx.conta_id)
      .eq("id", args.template_id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new McpInputError("Modelo (template) não encontrado neste workspace.");
    template = data;
  }

  const { data: wf, error: wfErr } = await d.db
    .from("workflows")
    .insert({
      conta_id: d.ctx.conta_id,
      user_id: d.ctx.created_by,
      cliente_id: args.client_id,
      titulo: args.titulo,
      status: "ativo",
      etapa_atual: 0,
      recorrente: false,
      modo_prazo: "padrao",
      created_via: "agent",
      template_id: args.template_id ?? null,
    })
    .select("id, cliente_id, titulo, status, etapa_atual, template_id, created_via, created_at")
    .single();
  if (wfErr) throw wfErr;

  const now = d.now?.() ?? new Date().toISOString();
  const base = template ? instantiateTemplateEtapas(template.etapas, now) : [];
  const source = base.length > 0 ? base : [defaultEtapa(now)];
  const rows = source.map((e) => ({ ...e, workflow_id: wf.id }));
  const { error: etErr } = await d.db.from("workflow_etapas").insert(rows);
  if (etErr) {
    // Compensating cleanup: a zero-etapa fluxo renders broken on the board.
    await d.db.from("workflows").delete().eq("conta_id", d.ctx.conta_id).eq("id", wf.id);
    throw etErr;
  }
  return wf;
}

const CREATE_POST_SELECT = "id, workflow_id, cliente_id, titulo, tipo, video_orientacao, status, ig_caption, created_via, created_at";

export async function createPost(
  d: Deps,
  args: {
    workflow_id?: number;
    cliente_id?: number;
    titulo: string;
    tipo?: string;
    video_orientacao?: VideoOrientacao;
    body?: string;
    ig_caption?: string;
  },
): Promise<any> {
  const hasWorkflow = args.workflow_id !== undefined;
  const hasCliente = args.cliente_id !== undefined;
  if (hasWorkflow === hasCliente) {
    throw new McpInputError(
      "Informe exatamente um entre workflow_id (fluxo) ou cliente_id (post avulso).",
    );
  }
  // O banco voltaria a vertical em silêncio para qualquer outro tipo.
  if (args.video_orientacao === "horizontal" && args.tipo !== "reels") {
    throw new McpInputError(HORIZONTAL_SO_REELS);
  }

  if (hasWorkflow) {
    const wf = await verifyActiveWorkflow(d, args.workflow_id!);
    if (!wf) throw new McpInputError("Fluxo não encontrado, ou inativo, neste workspace.");
    // A workflow of a hidden client answers like a missing one.
    await assertRowWritable(d, wf as any, "Fluxo não encontrado, ou inativo, neste workspace.", false);

    const { data: last } = await d.db
      .from("workflow_posts")
      .select("ordem")
      .eq("conta_id", d.ctx.conta_id)
      .eq("workflow_id", args.workflow_id!)
      .order("ordem", { ascending: false })
      .limit(1)
      .maybeSingle();
    const ordem = ((last?.ordem as number | undefined) ?? -1) + 1;

    const { data: post, error } = await d.db
      .from("workflow_posts")
      .insert({
        workflow_id: args.workflow_id,
        conta_id: d.ctx.conta_id,
        titulo: args.titulo,
        tipo: args.tipo ?? "feed",
        video_orientacao: args.video_orientacao ?? "vertical",
        conteudo: buildTiptapDoc(args.body),
        conteudo_plain: args.body ?? "",
        ig_caption: args.ig_caption ?? null,
        ordem,
        status: "rascunho",
        created_via: "agent",
      })
      .select(CREATE_POST_SELECT)
      .single();
    if (error) throw error;
    return { ...post, video_orientacao: orientacaoOf(post) };
  }

  // Post avulso: sem fluxo, preso direto ao cliente. ordem conta so entre os
  // avulsos deste cliente (workflow_id is null), nunca entre posts ja anexados
  // a um fluxo do mesmo cliente.
  await assertClientWrite(d, args.cliente_id!);
  const client = await verifyClient(d, args.cliente_id!);
  if (!client) throw new McpInputError("Cliente não encontrado neste workspace.");

  const { data: last } = await d.db
    .from("workflow_posts")
    .select("ordem")
    .eq("conta_id", d.ctx.conta_id)
    .eq("cliente_id", args.cliente_id!)
    .is("workflow_id", null)
    .order("ordem", { ascending: false })
    .limit(1)
    .maybeSingle();
  const ordem = ((last?.ordem as number | undefined) ?? -1) + 1;

  const { data: post, error } = await d.db
    .from("workflow_posts")
    .insert({
      workflow_id: null,
      cliente_id: args.cliente_id,
      conta_id: d.ctx.conta_id,
      titulo: args.titulo,
      tipo: args.tipo ?? "feed",
      video_orientacao: args.video_orientacao ?? "vertical",
      conteudo: buildTiptapDoc(args.body),
      conteudo_plain: args.body ?? "",
      ig_caption: args.ig_caption ?? null,
      ordem,
      status: "rascunho",
      created_via: "agent",
    })
    .select(CREATE_POST_SELECT)
    .single();
  if (error) throw error;
  return { ...post, video_orientacao: orientacaoOf(post) };
}

// Text/caption edits by agents stay off client-facing posts (enviado_cliente is live in
// the portal).
export const EDITABLE_STATUSES: string[] = ["rascunho", "revisao_interna", "correcao_cliente"];
const AGENT_SETTABLE_STATUSES: string[] = ["rascunho", "revisao_interna"];

export async function updatePost(
  d: Deps,
  args: {
    post_id: number;
    titulo?: string;
    tipo?: string;
    video_orientacao?: VideoOrientacao;
    body?: string;
    ig_caption?: string;
    status?: string;
  },
): Promise<any> {
  // At least one updatable field.
  const FIELDS = ["titulo", "tipo", "video_orientacao", "body", "ig_caption", "status"];
  if (!FIELDS.some((f) => Object.hasOwn(args, f))) {
    throw new McpInputError("Informe ao menos um campo para atualizar.");
  }

  // Defensive destination-status validation (the zod enum is the first line; this guards
  // any caller that bypasses it, e.g. tests).
  if (Object.hasOwn(args, "status") && !AGENT_SETTABLE_STATUSES.includes(args.status as string)) {
    throw new McpInputError("Status inválido para edição pelo agente.");
  }

  // Prefetch for granular errors (distinguish not-found from not-editable).
  const { data: existing } = await d.db
    .from("workflow_posts")
    .select("id, status, tipo, cliente_id, responsavel_id")
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.post_id)
    .maybeSingle();
  if (!existing) {
    throw new McpInputError("Post não encontrado neste workspace.");
  }
  // Hidden post -> same not-found; own post in a hidden client -> "limitado" (writes have no é dele).
  await assertRowWritable(d, existing as any, "Post não encontrado neste workspace.");
  const currentStatus = (existing as any).status as string;
  if (!EDITABLE_STATUSES.includes(currentStatus)) {
    throw new McpInputError(`Post em estado '${currentStatus}' não pode ser editado pelo agente.`);
  }
  if (args.video_orientacao === "horizontal" && (args.tipo ?? (existing as any).tipo) !== "reels") {
    throw new McpInputError(HORIZONTAL_SO_REELS);
  }

  // Build payload with presence checks so "" clears (never ignored).
  const payload: Record<string, unknown> = {};
  if (Object.hasOwn(args, "titulo")) payload.titulo = args.titulo;
  if (Object.hasOwn(args, "tipo")) payload.tipo = args.tipo;
  if (Object.hasOwn(args, "video_orientacao")) payload.video_orientacao = args.video_orientacao;
  if (Object.hasOwn(args, "body")) {
    payload.conteudo = buildTiptapDoc(args.body); // "" -> valid empty doc
    payload.conteudo_plain = args.body ?? "";
  }
  if (Object.hasOwn(args, "ig_caption")) payload.ig_caption = args.ig_caption;
  if (Object.hasOwn(args, "status")) payload.status = args.status;

  // correcao_cliente is live in the client portal — an edit with no explicit status
  // must pull the post out of the client's view.
  if (currentStatus === "correcao_cliente" && !Object.hasOwn(args, "status")) {
    payload.status = "revisao_interna";
  }

  // Atomic guarded update: re-check tenant + editability so a status race between
  // the prefetch and the write cannot slip a now-client-facing post through.
  let guarded = d.db
    .from("workflow_posts")
    .update(payload)
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.post_id)
    .in("status", EDITABLE_STATUSES);
  // Horizontal was accepted on the prefetched tipo. If the post left reels since, miss instead
  // of letting the trigger turn it back to vertical in silence.
  if (payload.video_orientacao === "horizontal" && payload.tipo === undefined) {
    guarded = guarded.eq("tipo", "reels");
  }
  const { data, error } = await guarded
    .select("id, workflow_id, titulo, tipo, video_orientacao, status, ig_caption, created_via, updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new McpInputError("Post não pôde ser atualizado (estado alterado). Tente novamente.");
  }
  return { ...data, video_orientacao: orientacaoOf(data) };
}

const OPTION_TYPES = ["select", "status", "multiselect"];

export async function setPostProperty(
  d: Deps,
  args: { post_id: number; property_id: number; value: unknown },
): Promise<{ post_id: number; property_id: number; value: unknown; status: string }> {
  // 1. Fetch post + its template. workflows e um left embed (nao mais !inner):
  // um post avulso tem workflow_id null, entao um inner join o excluiria da
  // consulta antes mesmo de chegarmos na checagem de avulso abaixo. O tenant
  // check do post em si ja vem do conta_id da propria linha (a mesma coluna
  // que a trigger sync_workflow_post_cliente garante bater com o workflow
  // quando ha um); nao precisamos mais do .eq("workflows.conta_id", ...), que
  // so funcionava com o inner join (e quebraria o left join, voltando a
  // excluir avulsos).
  const { data: post, error: postErr } = await d.db
    .from("workflow_posts")
    .select("id, status, workflow_id, cliente_id, responsavel_id, workflows(template_id, conta_id)")
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.post_id)
    .maybeSingle();
  if (postErr) throw postErr;
  if (!post) throw new McpInputError("Post não encontrado neste workspace.");
  const p = post as any;
  await assertRowWritable(d, p, "Post não encontrado neste workspace.");
  if (!EDITABLE_STATUSES.includes(p.status)) {
    throw new McpInputError(`Post em estado '${p.status}' não pode ser editado pelo agente.`);
  }
  if (p.workflow_id === null) {
    throw new McpInputError(
      "Post avulso não pertence a um fluxo; propriedades personalizadas pertencem ao modelo do fluxo.",
    );
  }
  const templateId = p.workflows?.template_id ?? null;
  if (templateId === null) {
    throw new McpInputError("O fluxo deste post não usa um modelo, então não há propriedades para definir.");
  }

  // 2. Fetch the definition + verify it belongs to the post's template.
  const { data: def, error: defErr } = await d.db
    .from("template_property_definitions")
    .select("id, template_id, name, type, config")
    .eq("conta_id", d.ctx.conta_id)
    .eq("id", args.property_id)
    .maybeSingle();
  if (defErr) throw defErr;
  if (!def) throw new McpInputError("Propriedade não encontrada neste workspace.");
  const dfn = def as any;
  if (dfn.template_id !== templateId) {
    throw new McpInputError("Esta propriedade não pertence ao modelo do fluxo deste post.");
  }

  // 3. Build allowed option ids (only for option types).
  const allowed = new Set(extractTemplateOptionIds(dfn.config));
  if (OPTION_TYPES.includes(dfn.type)) {
    const { data: wso, error: wsoErr } = await d.db
      .from("workflow_select_options")
      .select("option_id")
      .eq("conta_id", d.ctx.conta_id)
      .eq("workflow_id", p.workflow_id)
      .eq("property_definition_id", args.property_id);
    if (wsoErr) throw wsoErr;
    for (const o of (wso ?? []) as any[]) allowed.add(o.option_id);
  }

  // 4. Validate the value against the definition type.
  const verr = validatePropertyValue(dfn.type, args.value, allowed);
  if (verr) throw new McpInputError(verr);

  // 5. Write — status-first for correcao_cliente (pull out of client view), then upsert.
  let status = p.status as string;
  if (status === "correcao_cliente") {
    const { data: moved, error: moveErr } = await d.db
      .from("workflow_posts")
      .update({ status: "revisao_interna" })
      .eq("conta_id", d.ctx.conta_id)
      .eq("id", args.post_id)
      .eq("status", "correcao_cliente")
      .select("id")
      .maybeSingle();
    if (moveErr) throw moveErr;
    if (!moved) throw new McpInputError("O status do post mudou; tente novamente.");
    status = "revisao_interna";
  }

  const { error: upErr } = await d.db
    .from("post_property_values")
    .upsert(
      {
        post_id: args.post_id,
        property_definition_id: args.property_id,
        value: args.value,
        updated_at: d.now?.() ?? new Date().toISOString(),
      },
      { onConflict: "post_id,property_definition_id" },
    );
  if (upErr) throw upErr;

  return { post_id: args.post_id, property_id: args.property_id, value: args.value, status };
}

export async function createWorkflowTemplate(
  d: Deps,
  args: {
    nome: string;
    modo_prazo?: string;
    etapas: Array<{ nome: string; prazo_dias?: number; tipo_prazo?: string; tipo?: string }>;
    properties?: Array<{ name: string; type: string; portal_visible?: boolean; options?: string[] }>;
  },
): Promise<any> {
  const etapas = normalizeTemplateEtapas(args.etapas);

  let defs: { name: string; type: string; config: Record<string, unknown>; portal_visible: boolean; display_order: number }[] = [];
  if (args.properties && args.properties.length > 0) {
    const genId = d.genId ?? (() => crypto.randomUUID());
    const built = buildPropertyDefinitions(args.properties, genId);
    if ("error" in built) throw new McpInputError(built.error);
    defs = built.defs;
  }

  const { data: tpl, error: tErr } = await d.db
    .from("workflow_templates")
    .insert({
      conta_id: d.ctx.conta_id,
      user_id: d.ctx.created_by,
      nome: args.nome,
      etapas,
      modo_prazo: args.modo_prazo ?? "padrao",
    })
    .select("id, nome, modo_prazo")
    .single();
  if (tErr) {
    if (isPlanLimitExceeded(tErr, "max_workflow_templates")) {
      throw new McpInputError("Limite de modelos (templates) do plano foi atingido.");
    }
    throw tErr;
  }

  let properties: any[] = [];
  if (defs.length > 0) {
    const rows = defs.map((p) => ({ ...p, template_id: tpl.id, conta_id: d.ctx.conta_id }));
    const { data: inserted, error: pErr } = await d.db
      .from("template_property_definitions")
      .insert(rows)
      .select("id, name, type, config, portal_visible, display_order");
    if (pErr) {
      // Best-effort compensating cleanup — must NOT mask the original insert error.
      try {
        await d.db.from("workflow_templates").delete().eq("id", tpl.id).eq("conta_id", d.ctx.conta_id);
      } catch (_) { /* swallow: the original pErr is the response */ }
      if (isPlanLimitExceeded(pErr, "max_custom_properties_per_template")) {
        throw new McpInputError("Limite de propriedades personalizadas do plano foi atingido.");
      }
      throw pErr;
    }
    properties = ((inserted ?? []) as any[]).sort((a, b) => a.display_order - b.display_order);
  }

  return { id: tpl.id, nome: tpl.nome, modo_prazo: tpl.modo_prazo ?? null, etapas, properties };
}
