// Mesaas Rewind compute modules (spec docs/superpowers/specs/2026-12-04-rewind-design.md, PR A).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeClienteSnapshot } from "../_shared/rewind/compute-cliente.ts";
import { computeWorkspaceSnapshot } from "../_shared/rewind/compute-workspace.ts";
import {
  approvalsBlock,
  bestTimeBlock,
  clientsGrowthBlock,
  countedPosts,
  followersBlock,
  gbpBlock,
  portfolioBlock,
  postsBlock,
  subjectStart,
  teamBlock,
  topPostBlock,
  viewsBlock,
  watchBlock,
  workspaceFollowersBlock,
} from "../_shared/rewind/blocks.ts";
import {
  dataThroughFor,
  generationOpen,
  initialsOf,
  longestWeekStreak,
  titleFromCaption,
} from "../_shared/rewind/common.ts";
import { removeHiddenSlides, stripForViewer, validHiddenSlides } from "../_shared/rewind/visibility.ts";
import type {
  ClienteInput,
  FollowerRow,
  IgMediaRow,
  PostRow,
  StatusEventRow,
  WorkspaceInput,
} from "../_shared/rewind/inputs.ts";
import type { RewindSnapshot } from "../_shared/rewind/types.ts";

const W = { year: 2026, dataThrough: "2026-12-03" };

let nextId = 1;
function post(date: string | null, over: Partial<PostRow> = {}): PostRow {
  return {
    id: nextId++,
    tipo: "feed",
    status: "postado",
    published_at: date,
    scheduled_at: null,
    cliente_id: 1,
    responsavel_id: null,
    ...over,
  };
}
function ig(postedAt: string, views: number, over: Partial<IgMediaRow> = {}): IgMediaRow {
  return {
    cliente_id: 1,
    caption: "Legenda",
    media_type: "IMAGE",
    media_product_type: "FEED",
    permalink: "https://instagram.com/p/x",
    thumbnail_url: null,
    posted_at: postedAt,
    likes: 10,
    comments: 1,
    reach: 100,
    impressions: views,
    saved: 2,
    shares: 1,
    ...over,
  };
}
function weekly(fromMonth: number, n: number, over: Partial<PostRow> = {}): PostRow[] {
  const start = Date.UTC(2026, fromMonth, 5, 15);
  return Array.from({ length: n }, (_, i) => post(new Date(start + i * 7 * 86_400_000).toISOString(), over));
}
function followers(clienteId: number, from: string, to: string, startCount: number, perDay: number): FollowerRow[] {
  const out: FollowerRow[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  let c = startCount;
  while (t <= Date.parse(`${to}T00:00:00Z`)) {
    out.push({ cliente_id: clienteId, date: new Date(t).toISOString().slice(0, 10), follower_count: c });
    c += perDay;
    t += 86_400_000;
  }
  return out;
}

// ---- calendar ------------------------------------------------------------------------------

Deno.test("rewind: data_through is São Paulo yesterday, capped at 31 Dec", () => {
  assertEquals(dataThroughFor(new Date("2026-12-04T12:00:00Z"), 2026), "2026-12-03");
  // 02:00 UTC on 4 Dec is still 3 Dec in São Paulo
  assertEquals(dataThroughFor(new Date("2026-12-04T02:00:00Z"), 2026), "2026-12-02");
  assertEquals(dataThroughFor(new Date("2027-01-10T12:00:00Z"), 2026), "2026-12-31");
  assertEquals(dataThroughFor(new Date("2025-06-01T12:00:00Z"), 2026), null);
});

Deno.test("rewind: generation opens on 1 December, São Paulo", () => {
  assertEquals(generationOpen(new Date("2026-12-01T02:59:00Z"), 2026), false);
  assertEquals(generationOpen(new Date("2026-12-01T03:00:00Z"), 2026), true);
  assertEquals(generationOpen(new Date("2026-11-20T12:00:00Z"), 2026), false);
});

Deno.test("rewind: longest week streak counts consecutive Monday-Sunday weeks", () => {
  // 2026-01-05 is a Monday; Sun 11th still week 1; 12th week 2; 26th week 4 (gap at 3)
  assertEquals(longestWeekStreak(["2026-01-05", "2026-01-11", "2026-01-12", "2026-01-26"]), 2);
  assertEquals(longestWeekStreak([]), 0);
  assertEquals(longestWeekStreak(["2026-12-28", "2027-01-04"]), 2);
});

Deno.test("rewind: initials and titles", () => {
  assertEquals(initialsOf("Clínica Vila Verde"), "CV");
  assertEquals(initialsOf("Aurora"), "AU");
  assertEquals(titleFromCaption("\n  3 sinais de que sua postura pede ajuda\n#saude"), "3 sinais de que sua postura pede ajuda");
  const long = titleFromCaption("palavra ".repeat(30));
  assert([...long].length <= 80, "title capped at 80 chars");
  assert(long.endsWith("…"));
  assertEquals(titleFromCaption(null), "");
});

// ---- posts ---------------------------------------------------------------------------------

Deno.test("rewind posts: postado with published_at in the SP year only, never scheduled_at", () => {
  const rows = [
    post("2026-03-10T15:00:00Z"),
    post(null, { scheduled_at: "2026-03-11T15:00:00Z" }), // corrupt row (the trigger fills published_at): excluded
    post(null), // no date: excluded
    post("2026-03-12T15:00:00Z", { status: "aprovado_cliente" }),
    post("2026-01-01T02:00:00Z"), // 31 Dec 2025 23:00 in SP
    post("2027-01-01T02:00:00Z"), // 31 Dec 2026 in SP, but after data_through
    post("2026-12-03T23:00:00Z"), // 3 Dec 20:00 SP, inside
  ];
  const counted = countedPosts(rows, W);
  assertEquals(counted.map((c) => c.date), ["2026-03-10", "2026-12-03"]);
});

Deno.test("rewind posts: block totals, by_tipo, busiest month, null months after data_through", () => {
  const rows = [
    ...weekly(0, 10, { tipo: "reels" }),
    post("2026-05-20T15:00:00Z", { tipo: "carrossel" }),
    post("2026-05-21T15:00:00Z", { tipo: "carrossel" }),
    post("2026-05-22T15:00:00Z", { tipo: "bogus" }),
  ];
  const counted = countedPosts(rows, { year: 2026, dataThrough: "2026-11-30" });
  const b = postsBlock(counted, { year: 2026, dataThrough: "2026-11-30" }, "2025-04-01")!;
  assertEquals(b.total, 13);
  assertEquals(b.by_tipo, { reels: 10, carrossel: 2, feed: 1 });
  assertEquals(b.by_month[11], null, "December has not happened yet");
  assertEquals(b.by_month[6], 0, "an empty month inside the window is 0, not null");
  assertEquals(b.busiest_month, 0);
  assertEquals(b.longest_week_streak, 10);
  assertEquals("since" in b, false, "a subject older than the year has no since");
});

Deno.test("rewind posts: since from the subject start nulls the months before it", () => {
  const rows = weekly(8, 12); // from September
  const counted = countedPosts(rows, W);
  const start = subjectStart("2026-09-03T12:00:00Z", counted);
  assertEquals(start, "2026-09-03");
  const b = postsBlock(counted, W, start)!;
  assertEquals(b.since, "2026-09-03");
  assertEquals(b.by_month.slice(0, 8), [null, null, null, null, null, null, null, null]);
  assert(b.by_month[8] != null);
});

Deno.test("rewind posts: a post imported from before the client was created moves since back", () => {
  const rows = [post("2026-03-02T15:00:00Z"), ...weekly(8, 11)];
  const counted = countedPosts(rows, W);
  assertEquals(subjectStart("2026-09-03T12:00:00Z", counted), "2026-03-02");
});

Deno.test("rewind posts: always computed; no posts is total 0 (generation refuses it)", () => {
  const b = postsBlock([], W, null);
  assertEquals(b.total, 0);
  assertEquals(b.by_tipo, {});
  assertEquals(b.longest_week_streak, 0);
});

// ---- views / top post / best time ----------------------------------------------------------

Deno.test("rewind views: Instagram plus TikTok of the year, average over media with views", () => {
  const b = viewsBlock(
    [ig("2026-02-01T15:00:00Z", 1000), ig("2026-02-02T15:00:00Z", 3000), ig("2026-02-03T15:00:00Z", 0)],
    [{ cliente_id: 1, posted_at: "2026-02-04T15:00:00Z", views: 2000 }],
  )!;
  assertEquals(b, { total: 6000, best_post_views: 3000, avg_per_post: 2000 });
  assertEquals(viewsBlock([ig("2026-02-01T15:00:00Z", 0)], []), null);
});

Deno.test("rewind top post: highest views, multiple of average, no expiring CDN thumbnail", () => {
  const rows = [
    ig("2026-02-01T15:00:00Z", 1000),
    ig("2026-08-11T22:00:00Z", 9000, {
      caption: "3 sinais de que sua postura pede ajuda",
      media_type: "VIDEO",
      media_product_type: "REELS",
      thumbnail_url: "https://scontent.cdninstagram.com/v/abc.jpg",
      likes: 480,
      saved: 93,
      cliente_id: 7,
    }),
  ];
  const t = topPostBlock(rows, 2000, (id) => (id === 7 ? "Clínica Vila Verde" : undefined))!;
  assertEquals(t.title, "3 sinais de que sua postura pede ajuda");
  assertEquals(t.tipo, "reels");
  assertEquals(t.thumbnail_url, null);
  assertEquals(t.views, 9000);
  assertEquals(t.saves, 93);
  assertEquals(t.multiple_of_avg, 4.5);
  assertEquals(t.cliente_name, "Clínica Vila Verde");
  assertEquals(t.posted_at, "2026-08-11T22:00:00.000Z");
  const cached = topPostBlock([ig("2026-02-01T15:00:00Z", 10, { thumbnail_url: "https://x.supabase.co/storage/v1/t.jpg" })], 10)!;
  assertEquals(cached.thumbnail_url, "https://x.supabase.co/storage/v1/t.jpg");
  assertEquals(topPostBlock([], 0), null);
});

Deno.test("rewind best time: null under 20 posts, weekday 0 = domingo, lift over the average", () => {
  assertEquals(bestTimeBlock(Array.from({ length: 19 }, () => ig("2026-02-01T15:00:00Z", 1))), null);
  // 2026-02-03 is a Tuesday. 22:00 UTC = 19:00 SP.
  const rows = [
    ...Array.from({ length: 4 }, (_, i) => ig(`2026-02-${String(3 + i * 7).padStart(2, "0")}T22:00:00Z`, 1, { reach: 600 })),
    ...Array.from({ length: 16 }, (_, i) => ig(`2026-03-${String(1 + i).padStart(2, "0")}T13:00:00Z`, 1, { reach: 100 })),
  ];
  const b = bestTimeBlock(rows)!;
  assertEquals(b.weekday, 2);
  assertEquals(b.hour, 19);
  assertEquals(b.lift, 3); // 600 / ((4*600+16*100)/20 = 200)
});

// ---- followers -----------------------------------------------------------------------------

Deno.test("rewind followers: start, end, pct, month-end values and best month", () => {
  const rows = followers(1, "2026-01-01", "2026-12-03", 1000, 1);
  const b = followersBlock(rows, W)!;
  assertEquals(b.start, 1000);
  assertEquals(b.end, 1000 + 336);
  assertEquals(b.gained, 336);
  assertEquals(b.pct, 33.6);
  assertEquals(b.by_month[0], 1030);
  assertEquals(b.by_month[11], 1336);
  assertEquals("since" in b, false);
});

Deno.test("rewind followers: losing followers keeps a negative block with since", () => {
  const b = followersBlock(followers(1, "2026-09-03", "2026-12-03", 2140, -0.5).map((r) => ({
    ...r,
    follower_count: Math.round(r.follower_count),
  })), W)!;
  assert(b.gained < 0);
  assert(b.pct < 0);
  assertEquals(b.since, "2026-09-03");
  assertEquals(b.by_month.slice(0, 8).every((v) => v === null), true);
});

Deno.test("rewind followers: under two data points is null", () => {
  assertEquals(followersBlock([{ cliente_id: 1, date: "2026-05-01", follower_count: 10 }], W), null);
  assertEquals(followersBlock([], W), null);
});

Deno.test("rewind workspace followers: a mid-year connection adds its growth, not its size", () => {
  const rows = [
    ...followers(1, "2026-01-01", "2026-12-03", 1000, 1), // +336
    ...followers(2, "2026-10-01", "2026-12-03", 50_000, 10), // connected in October: +630 (63 days)
  ];
  const b = workspaceFollowersBlock(rows, W)!;
  assertEquals(b.start, 51_000);
  assertEquals(b.gained, 336 + 630);
  assertEquals(b.end, 51_000 + 966);
  assertEquals(b.by_month[0], 51_000 + 30, "January has only account 1's growth");
  assertEquals(b.best_month, 9, "October, not a jump from the connection");
});

Deno.test("rewind clients growth: ranked by pct, top five, names from clientes", () => {
  const rows = [1, 2, 3, 4, 5, 6].flatMap((id) => followers(id, "2026-01-01", "2026-12-03", 1000, id));
  const clientes = [1, 2, 3, 4, 5, 6].map((id) => ({ id, nome: `C${id}`, status: "ativo", created_at: null }));
  const b = clientsGrowthBlock(rows, clientes, W)!;
  assertEquals(b.map((r) => r.name), ["C6", "C5", "C4", "C3", "C2"]);
  assertEquals(clientsGrowthBlock([], clientes, W), null);
});

// ---- watch / gbp ---------------------------------------------------------------------------

Deno.test("rewind watch: YouTube minutes with since, null without data", () => {
  const b = watchBlock([
    { day: "2026-03-01", estimated_minutes_watched: 100 },
    { day: "2026-03-02", estimated_minutes_watched: 50 },
    { day: "2025-12-31", estimated_minutes_watched: 999 },
  ], W)!;
  assertEquals(b, { minutes: 150, sources: ["youtube"], since: "2026-03-01" });
  assertEquals(watchBlock([], W), null);
  assertEquals(watchBlock([{ day: "2026-03-01", estimated_minutes_watched: 0 }], W), null);
});

Deno.test("rewind gbp: calls and directions summed, rating weighted by reviews, new reviews", () => {
  const b = gbpBlock(
    [
      { location_name: "a", day: "2026-01-01", call_clicks: 10, business_direction_requests: 5 },
      { location_name: "b", day: "2026-06-01", call_clicks: 2, business_direction_requests: 1 },
    ],
    [
      { location_name: "a", day: "2026-11-01", average_rating: 4, total_review_count: 10 },
      { location_name: "a", day: "2026-12-01", average_rating: 5, total_review_count: 30 },
      { location_name: "b", day: "2026-12-01", average_rating: 3, total_review_count: 10 },
    ],
    [{ create_time: "2026-04-01T12:00:00Z" }, { create_time: "2025-04-01T12:00:00Z" }],
    W,
  )!;
  assertEquals(b, { direction_requests: 6, calls: 12, rating: 4.5, new_reviews: 1 });
  assertEquals(gbpBlock([], [], [], W), null);
});

// ---- approvals -----------------------------------------------------------------------------

function ev(id: number, postId: number, at: string, from: string | null, to: string, source = "workspace_user", approvalId: number | null = null): StatusEventRow {
  return { id, post_id: postId, created_at: at, from_status: from, to_status: to, source, post_approval_id: approvalId };
}

Deno.test("rewind approvals: cycles paired like get_workflow_analytics, since from the horizon", () => {
  const events: StatusEventRow[] = [];
  let id = 1;
  // posts 1-5: sent, approved by the client 60 min later (first pass)
  for (let p = 1; p <= 5; p++) {
    events.push(ev(id++, p, `2026-07-0${p}T12:00:00Z`, "aprovado_interno", "enviado_cliente"));
    events.push(ev(id++, p, `2026-07-0${p}T13:00:00Z`, "enviado_cliente", "aprovado_cliente", "client", 100 + p));
  }
  // post 6: correction first, then approved after 120 min
  events.push(ev(id++, 6, "2026-07-10T12:00:00Z", "aprovado_interno", "enviado_cliente"));
  events.push(ev(id++, 6, "2026-07-10T12:30:00Z", "enviado_cliente", "correcao_cliente", "client"));
  events.push(ev(id++, 6, "2026-07-11T12:00:00Z", "correcao_cliente", "enviado_cliente"));
  events.push(ev(id++, 6, "2026-07-11T14:00:00Z", "enviado_cliente", "aprovado_cliente", "client"));
  // post 7: pulled back by the agency (not a client close), and a same-status no-op
  events.push(ev(id++, 7, "2026-07-12T12:00:00Z", "aprovado_interno", "enviado_cliente"));
  events.push(ev(id++, 7, "2026-07-12T12:05:00Z", "enviado_cliente", "enviado_cliente"));
  events.push(ev(id++, 7, "2026-07-12T13:00:00Z", "enviado_cliente", "aprovado_interno"));
  // post 8: sent before the horizon floor -> ignored
  events.push(ev(id++, 8, "2026-05-01T12:00:00Z", "aprovado_interno", "enviado_cliente"));
  events.push(ev(id++, 8, "2026-05-01T12:10:00Z", "enviado_cliente", "aprovado_cliente", "client"));

  const approvals = [1, 2, 3, 4, 5, 6].map((p) => ({ post_id: p, created_at: `2026-07-0${Math.min(p, 9)}T13:00:00Z` }));
  approvals.push({ post_id: 8, created_at: "2026-05-01T12:10:00Z" }); // before the floor

  const b = approvalsBlock(
    approvals,
    events,
    { postEventsSince: "2026-06-06T15:00:00Z", approvalsSince: "2026-04-02T12:00:00Z" },
    W,
    "2025-01-01",
    "workspace",
  )!;
  assertEquals(b.since, "2026-06-06");
  assertEquals(b.approved, 6);
  assertEquals(b.first_pass_pct, 83); // 5 of 6 posts approved at the first client close
  assertEquals(b.median_minutes, 60);
  assertEquals(b.fastest_minutes, 60);
  assertEquals(b.favourite_hour, undefined, "workspace scope has no favourite hour");
});

Deno.test("rewind approvals: favourite hour for a client with enough approvals; null with nothing", () => {
  const approvals = Array.from({ length: 10 }, (_, i) => ({
    post_id: i + 1,
    created_at: `2026-03-${String(i + 1).padStart(2, "0")}T${i < 7 ? "01" : "15"}:00:00Z`,
  }));
  const b = approvalsBlock(approvals, [], { postEventsSince: null, approvalsSince: null }, W, null, "cliente")!;
  assertEquals(b.approved, 10);
  assertEquals(b.favourite_hour, 22, "01:00 UTC is 22:00 in São Paulo");
  assertEquals(b.median_minutes, undefined, "no cycles, no median");
  assertEquals("since" in b, false);
  assertEquals(approvalsBlock([], [], { postEventsSince: null, approvalsSince: null }, W, null, "cliente"), null);
});

// ---- workspace only ------------------------------------------------------------------------

Deno.test("rewind team: posts per responsible member, on-time only with enough tasks", () => {
  const counted = countedPosts([
    ...weekly(0, 5, { responsavel_id: 1 }),
    ...weekly(0, 3, { responsavel_id: 2 }),
    ...weekly(0, 2, { responsavel_id: 99 }), // not a member any more
    ...weekly(0, 2),
  ], W);
  const tasks = Array.from({ length: 10 }, (_, i) => ({
    responsavel_id: 1,
    data_limite: "2026-05-10",
    concluida_em: i < 9 ? "2026-05-10T23:00:00Z" : "2026-05-12T12:00:00Z", // 20:00 SP on the due day counts
  }));
  const b = teamBlock(counted, [{ id: 1, nome: "Marina" }, { id: 2, nome: "Rafa" }], tasks, W)!;
  assertEquals(b, [{ name: "Marina", posts: 5, on_time_pct: 90 }, { name: "Rafa", posts: 3 }]);
  assertEquals(teamBlock(countedPosts(weekly(0, 3), W), [], [], W), null);
});

Deno.test("rewind team: posts worked on (step owners + direct responsavel, once per post)", () => {
  const members = [{ id: 1, nome: "Marina" }, { id: 2, nome: "Rafa" }, { id: 3, nome: "Lu" }];
  const counted = countedPosts([
    // workflow 10: Rafa owns two steps, Lu one; the post is assigned to Marina
    ...weekly(0, 4, { workflow_id: 10, responsavel_id: 1 }),
    // workflow 11: no direct responsavel, Rafa owns a step, a member of another workspace too
    ...weekly(0, 2, { workflow_id: 11 }),
    // post avulso (no workflow): its responsavel only
    ...weekly(0, 1, { workflow_id: null, responsavel_id: 3 }),
    // a workflow whose steps nobody owns, no responsavel: credits no one
    ...weekly(0, 3, { workflow_id: 12 }),
  ], W);
  const stepOwners = [
    { workflow_id: 10, responsavel_id: 2 },
    { workflow_id: 10, responsavel_id: 2 }, // a second step of the same member counts once
    { workflow_id: 10, responsavel_id: 3 },
    { workflow_id: 10, responsavel_id: 1 }, // the direct responsavel also owns a step: still once
    { workflow_id: 11, responsavel_id: 2 },
    { workflow_id: 11, responsavel_id: 77 }, // not a member of this workspace: ignored
  ];
  const b = teamBlock(counted, members, [], W, stepOwners)!;
  assertEquals(b, [
    { name: "Rafa", posts: 6 },
    { name: "Lu", posts: 5 },
    { name: "Marina", posts: 4 },
  ]);
  // Without step owners it is the direct responsavel alone (posts avulsos and old behaviour).
  assertEquals(teamBlock(counted, members, [], W), [{ name: "Marina", posts: 4 }, { name: "Lu", posts: 1 }]);
});

Deno.test("rewind workspace snapshot: the team counts step owners from the input", () => {
  const s = computeWorkspaceSnapshot(workspaceInput({
    posts: weekly(0, 20, { tipo: "reels", workflow_id: 5 }),
    stepOwners: [{ workflow_id: 5, responsavel_id: 1 }, { workflow_id: 5, responsavel_id: 2 }],
  }));
  assertEquals(s.team, [{ name: "Marina", posts: 20 }, { name: "Rafa", posts: 20 }]);
});

Deno.test("rewind portfolio: active, new in the year, over six months", () => {
  const b = portfolioBlock([
    { id: 1, nome: "a", status: "ativo", created_at: "2024-01-01T12:00:00Z" },
    { id: 2, nome: "b", status: "ativo", created_at: "2026-03-01T12:00:00Z" },
    { id: 3, nome: "c", status: "ativo", created_at: "2026-10-01T12:00:00Z" },
    { id: 4, nome: "d", status: "encerrado", created_at: "2026-02-01T12:00:00Z" },
  ], W)!;
  assertEquals(b, { active: 3, new_in_year: 3, over_6_months: 2 });
  assertEquals(portfolioBlock([], W), null);
});

// ---- full snapshots ------------------------------------------------------------------------

function clienteInput(over: Partial<ClienteInput> = {}): ClienteInput {
  return {
    year: 2026,
    generatedAt: "2026-12-04T12:00:00.000Z",
    dataThrough: "2026-12-03",
    subjectCreatedAt: "2025-02-01T12:00:00Z",
    posts: weekly(0, 40, { tipo: "reels" }),
    igMedia: Array.from({ length: 30 }, (_, i) => ig(new Date(Date.UTC(2026, 0, 5 + i * 7, 15)).toISOString(), 1000 + i, { likes: 100, saved: 20 })),
    tiktok: [],
    followers: followers(1, "2026-01-01", "2026-12-03", 1000, 2),
    youtube: [],
    approvals: [],
    statusEvents: [],
    horizons: { postEventsSince: null, approvalsSince: null },
    cliente: { nome: "Clínica Vila Verde", sigla: "vv", foto_url: null },
    agency: { name: "Estúdio Aurora", brand_color: "#1a1a2e", logo_url: "https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png" },
    gbp: { metrics: [], ratings: [], reviews: [] },
    ...over,
  };
}

Deno.test("rewind cliente snapshot: shape, subject, persona, never agency blocks", () => {
  const s = computeClienteSnapshot(clienteInput());
  assertEquals(s.v, 1);
  assertEquals(s.scope, "cliente");
  assertEquals(s.data_through, "2026-12-03");
  assertEquals(s.subject, {
    name: "Clínica Vila Verde",
    initials: "VV",
    agency_name: "Estúdio Aurora",
    brand_color: "#1a1a2e",
    logo_url: null,
    agency_logo_url: "https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png",
  });
  assertEquals(s.posts!.total, 40);
  assertEquals(s.persona!.id, "educador");
  assertEquals(s.persona!.traits[0], { key: "saves_per_like", value: 0.2 });
  assertEquals(s.persona!.traits[1], { key: "top_tipo", value: "reels" });
  for (const k of ["team", "portfolio", "clients_growth"]) assertEquals(k in s, false, `${k} must never be in a client snapshot`);
  assertEquals(s.top_post!.cliente_name, undefined, "no client name on the client rewind");
});

Deno.test("rewind cliente snapshot: thin client skips watch, gbp and best_time with null, not zeros", () => {
  const s = computeClienteSnapshot(clienteInput({
    subjectCreatedAt: "2026-09-03T12:00:00Z",
    posts: weekly(8, 23, { tipo: "feed" }),
    igMedia: Array.from({ length: 10 }, (_, i) => ig(new Date(Date.UTC(2026, 8, 5 + i * 7, 15)).toISOString(), 800, { likes: 100, saved: 1, comments: 1, shares: 1 })),
    followers: followers(1, "2026-09-03", "2026-12-03", 2140, -0.5).map((r) => ({ ...r, follower_count: Math.round(r.follower_count) })),
  }));
  assertEquals(s.watch, null);
  assertEquals(s.gbp, null);
  assertEquals(s.best_time, null);
  assertEquals(s.approvals, null);
  assertEquals(s.posts!.since, "2026-09-03");
  assert(s.followers!.gained <= 0, "the frontend skips followers on gained <= 0");
  assertEquals(s.followers!.since, "2026-09-03");
  // low ratios, 13 consecutive weeks of posting (>= 8): constante
  assertEquals(s.persona!.id, "constante");
});

function workspaceInput(over: Partial<WorkspaceInput> = {}): WorkspaceInput {
  return {
    year: 2026,
    generatedAt: "2026-12-04T12:00:00.000Z",
    dataThrough: "2026-12-03",
    subjectCreatedAt: "2024-01-01T12:00:00Z",
    posts: [...weekly(0, 30, { tipo: "reels", responsavel_id: 1 }), ...weekly(0, 20, { tipo: "feed", responsavel_id: 2, cliente_id: 2 })],
    igMedia: [ig("2026-03-01T15:00:00Z", 100, { cliente_id: 2 }), ig("2026-04-01T15:00:00Z", 900, { cliente_id: 1 })],
    tiktok: [],
    followers: [...followers(1, "2026-01-01", "2026-12-03", 1000, 1), ...followers(2, "2026-01-01", "2026-12-03", 2000, 1)],
    youtube: [],
    approvals: [],
    statusEvents: [],
    horizons: { postEventsSince: null, approvalsSince: null },
    workspace: { name: "Estúdio Aurora", brand_color: "#1a1a2e", logo_url: null },
    clientes: [
      { id: 1, nome: "Clínica Vila Verde", status: "ativo", created_at: "2025-01-01T12:00:00Z" },
      { id: 2, nome: "Padaria Dona Lia", status: "ativo", created_at: "2026-02-01T12:00:00Z" },
    ],
    members: [{ id: 1, nome: "Marina" }, { id: 2, nome: "Rafa" }],
    tasks: [],
    stepOwners: [],
    ...over,
  };
}

Deno.test("rewind workspace snapshot: agency blocks, client name on top post, persona", () => {
  const s = computeWorkspaceSnapshot(workspaceInput());
  assertEquals(s.scope, "workspace");
  assertEquals(s.subject, { name: "Estúdio Aurora", initials: "EA", brand_color: "#1a1a2e", logo_url: null });
  assertEquals(s.posts!.total, 50);
  assertEquals(s.top_post!.cliente_name, "Clínica Vila Verde");
  assertEquals(s.team!.map((t) => t.name), ["Marina", "Rafa"]);
  assertEquals(s.portfolio, { active: 2, new_in_year: 1, over_6_months: 2 });
  assertEquals(s.clients_growth!.map((c) => c.name), ["Clínica Vila Verde", "Padaria Dona Lia"]);
  assertEquals(s.persona!.id, "maquina_de_reels");
  assertEquals(s.persona!.traits[0], { key: "video_share_pct", value: 60 });
  assertEquals("engagement" in s, false);
});

// ---- visibility ----------------------------------------------------------------------------

Deno.test("rewind visibility: portfolio owner only, team owner and admin", () => {
  const s = computeWorkspaceSnapshot(workspaceInput());
  const owner = stripForViewer(s, "owner");
  const admin = stripForViewer(s, "admin");
  const agent = stripForViewer(s, "agent");
  assert(owner.portfolio && owner.team);
  assertEquals("portfolio" in admin, false);
  assert(admin.team);
  assertEquals("portfolio" in agent || "team" in agent, false);
  assert(s.portfolio, "stripping never mutates the stored snapshot");
});

Deno.test("rewind visibility: hidden slides remove their data; formats keeps posts", () => {
  const c = computeClienteSnapshot(clienteInput());
  const hidden = removeHiddenSlides(c, ["top_post", "followers", "summary", "intro"]);
  assertEquals("top_post" in hidden, false);
  assertEquals("followers" in hidden, false);
  assert(hidden.posts && hidden.subject, "intro and summary remove nothing");
  const ws = computeWorkspaceSnapshot(workspaceInput());
  assert(removeHiddenSlides(ws, ["formats"]).posts, "formats shares the posts block");
});

Deno.test("rewind visibility: hidden_slides validated per scope", () => {
  assertEquals(validHiddenSlides("cliente", ["top_post", "top_post", "gbp"]), ["top_post", "gbp"]);
  assertEquals(validHiddenSlides("cliente", ["team"]), null, "team is not a client slide");
  assertEquals(validHiddenSlides("workspace", ["portfolio"]), ["portfolio"]);
  assertEquals(validHiddenSlides("cliente", "top_post"), null);
  assertEquals(validHiddenSlides("cliente", [1]), null);
  assertEquals(validHiddenSlides("cliente", []), []);
});

// ---- contract mirror -----------------------------------------------------------------------

Deno.test("rewind types.ts mirrors the spec contract exactly", async () => {
  const contract = await Deno.readTextFile(
    new URL("../../../docs/superpowers/specs/assets/2026-12-04-rewind/rewind-snapshot.ts", import.meta.url),
  );
  const mirror = await Deno.readTextFile(new URL("../_shared/rewind/types.ts", import.meta.url));
  const body = (src: string) => src.slice(src.indexOf("export type RewindScope"));
  assertEquals(body(mirror), body(contract));
});

Deno.test("rewind snapshots match the fixtures' key sets", async () => {
  const fixture = async (name: string) =>
    JSON.parse(
      await Deno.readTextFile(
        new URL(`../../../docs/superpowers/specs/assets/2026-12-04-rewind/fixtures/${name}`, import.meta.url),
      ),
    ) as RewindSnapshot;
  const keysOf = (o: object) => Object.keys(o).sort();
  const ws = computeWorkspaceSnapshot(workspaceInput({
    youtube: [{ day: "2026-03-01", estimated_minutes_watched: 10 }],
    approvals: [{ post_id: 1, created_at: "2026-03-01T12:00:00Z" }],
  }));
  assertEquals(keysOf(ws), keysOf(await fixture("workspace.json")));
  const cl = computeClienteSnapshot(clienteInput({
    youtube: [{ day: "2026-03-01", estimated_minutes_watched: 10 }],
    approvals: [{ post_id: 1, created_at: "2026-03-01T12:00:00Z" }],
    gbp: { metrics: [{ location_name: "a", day: "2026-03-01", call_clicks: 1, business_direction_requests: 1 }], ratings: [], reviews: [] },
  }));
  assertEquals(keysOf(cl), keysOf(await fixture("cliente.json")));
  assertEquals(keysOf(cl.subject), keysOf((await fixture("cliente.json")).subject));
  assertEquals(keysOf(cl.posts!), keysOf((await fixture("cliente.json")).posts!));
});
