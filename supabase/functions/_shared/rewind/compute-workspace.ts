// Agency rewind snapshot from fetched rows. Pure. Holds agency-internal blocks (clients_growth,
// team, portfolio, client names on top_post): it is never shown to a client or exported whole.

import type { RewindSnapshot } from "./types.ts";
import type { WorkspaceInput } from "./inputs.ts";
import { initialsOf } from "./common.ts";
import {
  approvalsBlock,
  clientsGrowthBlock,
  countedPosts,
  igOfYear,
  portfolioBlock,
  postsBlock,
  subjectStart,
  teamBlock,
  tiktokOfYear,
  topPostBlock,
  viewsBlock,
  watchBlock,
  workspaceFollowersBlock,
} from "./blocks.ts";
import { workspacePersona } from "./persona.ts";

export function computeWorkspaceSnapshot(input: WorkspaceInput): RewindSnapshot {
  const w = { year: input.year, dataThrough: input.dataThrough };
  const counted = countedPosts(input.posts, w);
  const start = subjectStart(input.subjectCreatedAt, counted);
  const posts = postsBlock(counted, w, start);
  const ig = igOfYear(input.igMedia, w);
  const views = viewsBlock(ig, tiktokOfYear(input.tiktok, w));
  const names = new Map(input.clientes.map((c) => [Number(c.id), c.nome]));
  const approvals = approvalsBlock(input.approvals, input.statusEvents, input.horizons, w, start, "workspace");

  return {
    v: 1,
    scope: "workspace",
    year: input.year,
    generated_at: input.generatedAt,
    data_through: input.dataThrough,
    subject: {
      name: input.workspace.name,
      initials: initialsOf(input.workspace.name),
      brand_color: input.workspace.brand_color ?? null,
      logo_url: input.workspace.logo_url ?? null,
    },
    posts,
    views,
    followers: workspaceFollowersBlock(input.followers, w),
    watch: watchBlock(input.youtube, w),
    top_post: topPostBlock(ig, views?.avg_per_post, (id) => names.get(Number(id))),
    approvals,
    clients_growth: clientsGrowthBlock(input.followers, input.clientes, w),
    team: teamBlock(counted, input.members, input.tasks, w),
    portfolio: portfolioBlock(input.clientes, w),
    persona: workspacePersona({
      total: posts?.total ?? 0,
      byTipo: posts?.by_tipo ?? {},
      approvalMedianMinutes: approvals?.median_minutes ?? null,
      weekStreak: posts?.longest_week_streak ?? 0,
    }),
  };
}
