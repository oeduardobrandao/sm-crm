// Client rewind snapshot from fetched rows. Pure. Every block here is client-safe by construction:
// never add agency-internal data (team, portfolio, other clients) to this snapshot.

import type { RewindSnapshot } from "./types.ts";
import type { ClienteInput } from "./inputs.ts";
import { initialsOf } from "./common.ts";
import {
  approvalsBlock,
  bestTimeBlock,
  countedPosts,
  engagementBlock,
  followersBlock,
  gbpBlock,
  igOfYear,
  postsBlock,
  subjectStart,
  tiktokOfYear,
  topPostBlock,
  topTipo,
  viewsBlock,
  watchBlock,
} from "./blocks.ts";
import { clientePersona } from "./persona.ts";

export function computeClienteSnapshot(input: ClienteInput): RewindSnapshot {
  const w = { year: input.year, dataThrough: input.dataThrough };
  const counted = countedPosts(input.posts, w);
  const start = subjectStart(input.subjectCreatedAt, counted);
  const posts = postsBlock(counted, w, start);
  const ig = igOfYear(input.igMedia, w);
  const views = viewsBlock(ig, tiktokOfYear(input.tiktok, w));
  const engagement = engagementBlock(ig);
  const sigla = (input.cliente.sigla ?? "").trim().slice(0, 2).toUpperCase();

  return {
    v: 1,
    scope: "cliente",
    year: input.year,
    generated_at: input.generatedAt,
    data_through: input.dataThrough,
    subject: {
      name: input.cliente.nome,
      initials: sigla || initialsOf(input.cliente.nome),
      agency_name: input.agency.name,
      brand_color: input.agency.brand_color ?? null,
      logo_url: input.cliente.foto_url ?? null,
      agency_logo_url: input.agency.logo_url ?? null,
    },
    posts,
    views,
    followers: followersBlock(input.followers, w),
    watch: watchBlock(input.youtube, w),
    top_post: topPostBlock(ig, views?.avg_per_post),
    engagement,
    best_time: bestTimeBlock(ig),
    gbp: gbpBlock(input.gbp.metrics, input.gbp.ratings, input.gbp.reviews, w),
    approvals: approvalsBlock(input.approvals, input.statusEvents, input.horizons, w, start, "cliente"),
    persona: clientePersona({
      likes: engagement?.likes ?? 0,
      comments: engagement?.comments ?? 0,
      saves: engagement?.saves ?? 0,
      shares: engagement?.shares ?? 0,
      weekStreak: posts.longest_week_streak,
      topTipo: topTipo(posts.by_tipo),
    }),
  };
}
