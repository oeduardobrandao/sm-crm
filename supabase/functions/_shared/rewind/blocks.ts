// One pure function per Rewind block. Each returns null when the block cannot be computed from
// stored data: a block is never zero-filled (contract rule). Dates are SP calendar dates.

import type { PostTipo, RewindSnapshot } from "./types.ts";
import type {
  ApprovalRow,
  ClienteRow,
  FollowerRow,
  GbpMetricRow,
  GbpRatingRow,
  GbpReviewRow,
  Horizons,
  IgMediaRow,
  MemberRow,
  StepOwnerRow,
  PostRow,
  StatusEventRow,
  TaskRow,
  TikTokVideoRow,
  YoutubeDayRow,
} from "./inputs.ts";
import {
  APPROVALS_MIN_CYCLES,
  APPROVALS_MIN_FIRST_PASS_POSTS,
  APPROVALS_MIN_FOR_HOUR,
  BEST_TIME_MIN_CELL_POSTS,
  BEST_TIME_MIN_POSTS,
  CLIENTS_GROWTH_MAX,
  TEAM_MAX,
  TEAM_MIN_ON_TIME_SAMPLES,
} from "./constants.ts";
import {
  igTipo,
  inWindow,
  longestWeekStreak,
  median,
  monthOf,
  num,
  POST_TIPOS,
  round1,
  sinceOf,
  spDate,
  spWeekdayHour,
  titleFromCaption,
  yearFirstDay,
} from "./common.ts";

type Block<K extends keyof RewindSnapshot> = NonNullable<RewindSnapshot[K]>;

export interface Window {
  year: number;
  dataThrough: string;
}

// ---- posts ---------------------------------------------------------------------------------

export interface CountedPost {
  row: PostRow;
  date: string;
}

/** Posts published in the year: status 'postado' and published_at inside the window. The
 * workflow_posts_set_published_at trigger (20260601000001) fills published_at whenever a post
 * becomes 'postado', so a NULL there is a corrupt row: left out, never read from scheduled_at. */
export function countedPosts(posts: PostRow[], w: Window): CountedPost[] {
  const out: CountedPost[] = [];
  for (const row of posts) {
    if (row.status !== "postado") continue;
    const date = spDate(row.published_at);
    if (inWindow(date, w.year, w.dataThrough)) out.push({ row, date });
  }
  return out;
}

/** The subject's data horizon: the earlier of its creation and its first counted post. */
export function subjectStart(createdAt: string | null, counted: CountedPost[]): string | null {
  let start = spDate(createdAt);
  for (const p of counted) if (start == null || p.date < start) start = p.date;
  return start;
}

/** 12 month slots: null before `since` and after data_through, else the value (0 when none). */
function monthSlots(values: number[], w: Window, since: string | undefined): (number | null)[] {
  const first = since ? monthOf(since) : 0;
  const last = monthOf(w.dataThrough);
  return values.map((v, m) => (m < first || m > last ? null : v));
}

function argmax(values: (number | null)[]): number {
  let best = -1;
  for (let m = 0; m < values.length; m++) {
    const v = values[m];
    if (v != null && (best < 0 || v > (values[best] as number))) best = m;
  }
  return Math.max(best, 0);
}

/** Always computed (contract: posts is never null). Under MIN_POSTS the generation refuses with
 * not_enough_data and stores nothing, so an empty block never reaches a viewer. */
export function postsBlock(counted: CountedPost[], w: Window, start: string | null): RewindSnapshot["posts"] {
  const since = sinceOf(w.year, start);
  const months = new Array(12).fill(0);
  const byTipo: Partial<Record<PostTipo, number>> = {};
  for (const p of counted) {
    months[monthOf(p.date)]++;
    const tipo = POST_TIPOS.includes(p.row.tipo as PostTipo) ? (p.row.tipo as PostTipo) : "feed";
    byTipo[tipo] = (byTipo[tipo] ?? 0) + 1;
  }
  const by_month = monthSlots(months, w, since);
  return {
    total: counted.length,
    by_month,
    busiest_month: argmax(by_month),
    by_tipo: byTipo,
    longest_week_streak: longestWeekStreak(counted.map((p) => p.date)),
    ...(since ? { since } : {}),
  };
}

/** Most common tipo among counted posts (ties: contract order feed, reels, stories, carrossel). */
export function topTipo(byTipo: Partial<Record<PostTipo, number>>): PostTipo | null {
  let best: PostTipo | null = null;
  for (const t of POST_TIPOS) if ((byTipo[t] ?? 0) > 0 && (best == null || byTipo[t]! > byTipo[best]!)) best = t;
  return best;
}

// ---- Instagram media of the year -----------------------------------------------------------

export function igOfYear(rows: IgMediaRow[], w: Window): IgMediaRow[] {
  return rows.filter((r) => inWindow(spDate(r.posted_at), w.year, w.dataThrough));
}

export function tiktokOfYear(rows: TikTokVideoRow[], w: Window): TikTokVideoRow[] {
  return rows.filter((r) => inWindow(spDate(r.posted_at), w.year, w.dataThrough));
}

/** Summed lifetime views of the year's media (Instagram `views`, plus TikTok videos posted in the
 * year). The average divides by the media that carry views, the same population as the sum. */
export function viewsBlock(ig: IgMediaRow[], tiktok: TikTokVideoRow[]): Block<"views"> | null {
  const values = [...ig.map((r) => num(r.impressions)), ...tiktok.map((r) => num(r.views))].filter((v) => v > 0);
  if (values.length === 0) return null;
  const total = values.reduce((a, b) => a + b, 0);
  return { total, best_post_views: Math.max(...values), avg_per_post: Math.round(total / values.length) };
}

const EPHEMERAL_IG_URL = /cdninstagram\.com|fbcdn\.net/i;

export function topPostBlock(
  ig: IgMediaRow[],
  avgViews: number | undefined,
  clienteName?: (clienteId: number) => string | undefined,
): Block<"top_post"> | null {
  let best: IgMediaRow | null = null;
  for (const r of ig) if (num(r.impressions) > 0 && (best == null || num(r.impressions) > num(best.impressions))) best = r;
  if (!best || !best.posted_at) return null;
  const views = num(best.impressions);
  const thumb = best.thumbnail_url && !EPHEMERAL_IG_URL.test(best.thumbnail_url) ? best.thumbnail_url : null;
  const name = clienteName?.(best.cliente_id);
  return {
    title: titleFromCaption(best.caption),
    tipo: igTipo(best.media_type, best.media_product_type),
    thumbnail_url: thumb,
    permalink: best.permalink ?? null,
    views,
    likes: num(best.likes),
    saves: num(best.saved),
    ...(avgViews && avgViews > 0 ? { multiple_of_avg: round1(views / avgViews) } : {}),
    ...(name ? { cliente_name: name } : {}),
    posted_at: new Date(Date.parse(best.posted_at)).toISOString(),
  };
}

export function engagementBlock(ig: IgMediaRow[]): Block<"engagement"> | null {
  const e = { likes: 0, comments: 0, saves: 0, shares: 0 };
  for (const r of ig) {
    e.likes += num(r.likes);
    e.comments += num(r.comments);
    e.saves += num(r.saved);
    e.shares += num(r.shares);
  }
  return e.likes + e.comments + e.saves + e.shares > 0 ? e : null;
}

/** Weekday x hour with the highest average reach over the year (not best-times.ts' 90-day grid). */
export function bestTimeBlock(ig: IgMediaRow[]): Block<"best_time"> | null {
  const posts = ig.filter((r) => num(r.reach) > 0 && r.posted_at);
  if (posts.length < BEST_TIME_MIN_POSTS) return null;
  const overall = posts.reduce((a, r) => a + num(r.reach), 0) / posts.length;
  const cells = new Map<string, { weekday: number; hour: number; sum: number; n: number }>();
  for (const r of posts) {
    const wh = spWeekdayHour(r.posted_at!);
    if (!wh) continue;
    const k = `${wh.weekday}:${wh.hour}`;
    const c = cells.get(k) ?? { ...wh, sum: 0, n: 0 };
    c.sum += num(r.reach);
    c.n++;
    cells.set(k, c);
  }
  let best: { weekday: number; hour: number; avg: number } | null = null;
  for (const c of cells.values()) {
    if (c.n < BEST_TIME_MIN_CELL_POSTS) continue;
    const avg = c.sum / c.n;
    if (!best || avg > best.avg) best = { weekday: c.weekday, hour: c.hour, avg };
  }
  if (!best || overall <= 0) return null;
  const lift = round1(best.avg / overall);
  return lift > 1 ? { weekday: best.weekday, hour: best.hour, lift } : null;
}

// ---- followers -----------------------------------------------------------------------------

interface Series {
  first: number;
  firstDate: string;
  last: number;
  /** Month-end value per month that has data. */
  monthEnd: Map<number, number>;
}

function seriesOf(rows: FollowerRow[], w: Window): Series | null {
  const inYear = rows
    .filter((r) => inWindow(r.date, w.year, w.dataThrough) && Number.isFinite(Number(r.follower_count)))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (inYear.length < 2) return null;
  const monthEnd = new Map<number, number>();
  for (const r of inYear) monthEnd.set(monthOf(r.date), Number(r.follower_count));
  return {
    first: Number(inYear[0].follower_count),
    firstDate: inYear[0].date,
    last: Number(inYear[inYear.length - 1].follower_count),
    monthEnd,
  };
}

function bestMonth(byMonth: (number | null)[], start: number): number {
  let prev = start;
  let best = -1;
  let bestGain = -Infinity;
  for (let m = 0; m < 12; m++) {
    const v = byMonth[m];
    if (v == null) continue;
    if (v - prev > bestGain) {
      bestGain = v - prev;
      best = m;
    }
    prev = v;
  }
  return Math.max(best, 0);
}

/** One account's year. Null under two data points or a zero start. */
export function followersBlock(rows: FollowerRow[], w: Window): Block<"followers"> | null {
  const s = seriesOf(rows, w);
  if (!s || s.first <= 0) return null;
  const since = sinceOf(w.year, s.firstDate);
  const by_month = Array.from({ length: 12 }, (_, m) => s.monthEnd.get(m) ?? null);
  const gained = s.last - s.first;
  return {
    start: s.first,
    end: s.last,
    gained,
    pct: round1((gained / s.first) * 100),
    by_month,
    best_month: bestMonth(by_month, s.first),
    ...(since ? { since } : {}),
  };
}

function seriesByCliente(rows: FollowerRow[], w: Window): Map<number, Series> {
  const grouped = new Map<number, FollowerRow[]>();
  for (const r of rows) grouped.set(r.cliente_id, [...(grouped.get(r.cliente_id) ?? []), r]);
  const out = new Map<number, Series>();
  for (const [id, list] of grouped) {
    const s = seriesOf(list, w);
    if (s && s.first > 0) out.set(id, s);
  }
  return out;
}

/** Workspace followers as a cohort of per-account deltas: an account connected mid-year adds its
 * growth since it was connected, never its whole follower count as "gained". */
export function workspaceFollowersBlock(rows: FollowerRow[], w: Window): Block<"followers"> | null {
  const series = [...seriesByCliente(rows, w).values()];
  if (series.length === 0) return null;
  const start = series.reduce((a, s) => a + s.first, 0);
  const gained = series.reduce((a, s) => a + (s.last - s.first), 0);
  const firstDate = series.map((s) => s.firstDate).sort()[0];
  const since = sinceOf(w.year, firstDate);
  const firstMonth = monthOf(firstDate);
  const by_month: (number | null)[] = [];
  for (let m = 0; m < 12; m++) {
    if (m < firstMonth || m > monthOf(w.dataThrough)) {
      by_month.push(null);
      continue;
    }
    let delta = 0;
    for (const s of series) {
      let latest: number | null = null;
      for (let k = m; k >= 0 && latest == null; k--) latest = s.monthEnd.get(k) ?? null;
      if (latest != null) delta += latest - s.first;
    }
    by_month.push(start + delta);
  }
  return {
    start,
    end: start + gained,
    gained,
    pct: round1((gained / start) * 100),
    by_month,
    best_month: bestMonth(by_month, start),
    ...(since ? { since } : {}),
  };
}

/** Top clients by Instagram follower growth (%). The frontend drops pct <= 0 rows. */
export function clientsGrowthBlock(
  rows: FollowerRow[],
  clientes: ClienteRow[],
  w: Window,
): NonNullable<RewindSnapshot["clients_growth"]> | null {
  const names = new Map(clientes.map((c) => [Number(c.id), c.nome]));
  const out: { name: string; pct: number }[] = [];
  for (const [id, s] of seriesByCliente(rows, w)) {
    const name = names.get(id);
    if (name) out.push({ name, pct: round1(((s.last - s.first) / s.first) * 100) });
  }
  out.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
  return out.length ? out.slice(0, CLIENTS_GROWTH_MAX) : null;
}

// ---- watch, gbp ----------------------------------------------------------------------------

/** YouTube minutes watched (content_type 'all'). Reels watch time is not stored. */
export function watchBlock(rows: YoutubeDayRow[], w: Window): Block<"watch"> | null {
  const days = rows.filter((r) => inWindow(r.day, w.year, w.dataThrough) && r.estimated_minutes_watched != null);
  const minutes = days.reduce((a, r) => a + num(r.estimated_minutes_watched), 0);
  if (minutes <= 0) return null;
  const since = sinceOf(w.year, days.map((r) => r.day).sort()[0]);
  return { minutes, sources: ["youtube"], ...(since ? { since } : {}) };
}

export function gbpBlock(
  metrics: GbpMetricRow[],
  ratings: GbpRatingRow[],
  reviews: GbpReviewRow[],
  w: Window,
): Block<"gbp"> | null {
  const days = metrics.filter((r) => inWindow(r.day, w.year, w.dataThrough));
  if (days.length === 0) return null;
  const direction_requests = days.reduce((a, r) => a + num(r.business_direction_requests), 0);
  const calls = days.reduce((a, r) => a + num(r.call_clicks), 0);
  if (direction_requests + calls === 0) return null;

  // rating: latest known rating per location, weighted by its review count
  const latest = new Map<string, GbpRatingRow>();
  for (const r of ratings) {
    if (r.average_rating == null || r.day > w.dataThrough) continue;
    const cur = latest.get(r.location_name);
    if (!cur || r.day > cur.day) latest.set(r.location_name, r);
  }
  let weight = 0;
  let sum = 0;
  for (const r of latest.values()) {
    const wgt = num(r.total_review_count) || 1;
    weight += wgt;
    sum += Number(r.average_rating) * wgt;
  }
  const newReviews = reviews.filter((r) => inWindow(spDate(r.create_time), w.year, w.dataThrough)).length;
  const since = sinceOf(w.year, days.map((r) => r.day).sort()[0]);
  return {
    direction_requests,
    calls,
    ...(weight > 0 ? { rating: round1(sum / weight) } : {}),
    ...(newReviews > 0 ? { new_reviews: newReviews } : {}),
    ...(since ? { since } : {}),
  };
}

// ---- approvals -----------------------------------------------------------------------------

interface Cycle {
  postId: number;
  openedAt: number;
  closedAt: number | null;
  byClient: boolean;
  approved: boolean;
}

/** Send-to-client cycles, paired exactly like get_workflow_analytics (20260903000030): open on a
 * real transition into 'enviado_cliente', close on the next real transition out of it (unbounded
 * after the window); closed by the client when source = 'client' or post_approval_id is set. */
export function approvalCycles(events: StatusEventRow[], fromIso: string, toIso: string): Cycle[] {
  const byPost = new Map<number, StatusEventRow[]>();
  for (const e of events) {
    if (e.from_status === e.to_status) continue;
    byPost.set(e.post_id, [...(byPost.get(e.post_id) ?? []), e]);
  }
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  const out: Cycle[] = [];
  for (const [postId, list] of byPost) {
    list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);
    for (let i = 0; i < list.length; i++) {
      const open = list[i];
      const t = Date.parse(open.created_at);
      if (open.to_status !== "enviado_cliente" || t < from || t >= to) continue;
      const close = list.slice(i + 1).find((e) => e.from_status === "enviado_cliente");
      const byClient = !!close && (close.source === "client" || close.post_approval_id != null);
      out.push({
        postId,
        openedAt: t,
        closedAt: close ? Date.parse(close.created_at) : null,
        byClient,
        approved: byClient && close!.to_status !== "correcao_cliente",
      });
    }
  }
  return out;
}

export function approvalsBlock(
  approvals: ApprovalRow[],
  events: StatusEventRow[],
  horizons: Horizons,
  w: Window,
  start: string | null,
  scope: "workspace" | "cliente",
): Block<"approvals"> | null {
  // One horizon for the whole block, so a single "desde" line is true for every number in it.
  const floor = sinceOf(w.year, spDate(horizons.postEventsSince), spDate(horizons.approvalsSince), start) ??
    yearFirstDay(w.year);
  const inRange = (iso: string) => {
    const d = spDate(iso);
    return d != null && d >= floor && d <= w.dataThrough;
  };

  const approvedRows = approvals.filter((a) => inRange(a.created_at));
  const approved = new Set(approvedRows.map((a) => a.post_id)).size;

  const fromIso = `${floor}T03:00:00.000Z`;
  const toIso = new Date(Date.parse(`${w.dataThrough}T03:00:00.000Z`) + 86_400_000).toISOString();
  const cycles = approvalCycles(events, fromIso, toIso);
  const approvedCycles = cycles.filter((c) => c.approved && c.closedAt != null);
  const minutes = approvedCycles.map((c) => Math.max(0, (c.closedAt! - c.openedAt) / 60_000));

  const firstByPost = new Map<number, Cycle>();
  for (const c of cycles.filter((c) => c.byClient).sort((a, b) => a.openedAt - b.openedAt)) {
    if (!firstByPost.has(c.postId)) firstByPost.set(c.postId, c);
  }

  const block: Block<"approvals"> = { approved };
  if (firstByPost.size >= APPROVALS_MIN_FIRST_PASS_POSTS) {
    const pass = [...firstByPost.values()].filter((c) => c.approved).length;
    block.first_pass_pct = Math.round((100 * pass) / firstByPost.size);
  }
  if (minutes.length >= APPROVALS_MIN_CYCLES) {
    block.median_minutes = Math.round(median(minutes)!);
    if (scope === "workspace") block.fastest_minutes = Math.round(Math.min(...minutes));
  }
  if (scope === "cliente" && approvedRows.length >= APPROVALS_MIN_FOR_HOUR) {
    const hours = new Array(24).fill(0);
    for (const a of approvedRows) {
      const wh = spWeekdayHour(a.created_at);
      if (wh) hours[wh.hour]++;
    }
    block.favourite_hour = hours.indexOf(Math.max(...hours));
  }
  if (approved === 0 && block.median_minutes == null && block.first_pass_pct == null) return null;
  if (floor > yearFirstDay(w.year)) block.since = floor;
  return block;
}

// ---- workspace only ------------------------------------------------------------------------

/** Posts worked on: a counted post credits its own responsavel and every member who owns a step
 * of its workflow, each at most once per post (totals overlap across members by design). A post
 * outside any workflow credits its responsavel only. Only members of the workspace count. */
export function teamBlock(
  counted: CountedPost[],
  members: MemberRow[],
  tasks: TaskRow[],
  w: Window,
  stepOwners: StepOwnerRow[] = [],
): NonNullable<RewindSnapshot["team"]> | null {
  const names = new Map(members.map((m) => [Number(m.id), m.nome]));
  const ownersByWorkflow = new Map<number, Set<number>>();
  for (const s of stepOwners) {
    if (s.responsavel_id == null || s.workflow_id == null) continue;
    const set = ownersByWorkflow.get(Number(s.workflow_id)) ?? new Set<number>();
    set.add(Number(s.responsavel_id));
    ownersByWorkflow.set(Number(s.workflow_id), set);
  }
  const posts = new Map<number, number>();
  for (const p of counted) {
    const credited = new Set<number>();
    if (p.row.responsavel_id != null) credited.add(Number(p.row.responsavel_id));
    if (p.row.workflow_id != null) {
      for (const id of ownersByWorkflow.get(Number(p.row.workflow_id)) ?? []) credited.add(id);
    }
    for (const id of credited) {
      if (names.has(id)) posts.set(id, (posts.get(id) ?? 0) + 1);
    }
  }
  const onTime = new Map<number, { ok: number; n: number }>();
  for (const t of tasks) {
    const done = spDate(t.concluida_em);
    if (t.responsavel_id == null || !t.data_limite || !inWindow(done, w.year, w.dataThrough)) continue;
    const c = onTime.get(Number(t.responsavel_id)) ?? { ok: 0, n: 0 };
    c.n++;
    if (done! <= t.data_limite.slice(0, 10)) c.ok++;
    onTime.set(Number(t.responsavel_id), c);
  }
  const out = [...posts.entries()].map(([id, n]) => {
    const t = onTime.get(id);
    return {
      name: names.get(id)!,
      posts: n,
      ...(t && t.n >= TEAM_MIN_ON_TIME_SAMPLES ? { on_time_pct: Math.round((100 * t.ok) / t.n) } : {}),
    };
  });
  out.sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name));
  return out.length ? out.slice(0, TEAM_MAX) : null;
}

function minusMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 - months, 1));
  const lastDay = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, lastDay));
  return t.toISOString().slice(0, 10);
}

/** No status history exists, so "new in year" is by created_at and "over 6 months" by created_at
 * among the active ones. */
export function portfolioBlock(clientes: ClienteRow[], w: Window): Block<"portfolio"> | null {
  if (clientes.length === 0) return null;
  const sixMonthsAgo = minusMonths(w.dataThrough, 6);
  let active = 0;
  let newInYear = 0;
  let over6 = 0;
  for (const c of clientes) {
    const created = spDate(c.created_at);
    const isActive = c.status === "ativo";
    if (isActive) active++;
    if (inWindow(created, w.year, w.dataThrough)) newInYear++;
    if (isActive && created != null && created <= sixMonthsAgo) over6++;
  }
  if (active === 0 && newInYear === 0) return null;
  return { active, new_in_year: newInYear, over_6_months: over6 };
}
