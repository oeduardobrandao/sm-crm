// Who sees which part of a stored snapshot. Pure.

import { CLIENTE_SLIDES, type RewindScope, type RewindSnapshot, WORKSPACE_SLIDES } from "./types.ts";

export type ViewerRole = "owner" | "admin" | "agent";

/** Server-side stripping by role (spec decision 5): `portfolio` only for the owner, `team` only
 * for owner and admins. A client snapshot never carries either. */
export function stripForViewer(snapshot: RewindSnapshot, role: ViewerRole): RewindSnapshot {
  const out: RewindSnapshot = { ...snapshot };
  if (snapshot.scope === "cliente" || role !== "owner") delete out.portfolio;
  if (snapshot.scope === "cliente" || (role !== "owner" && role !== "admin")) delete out.team;
  return out;
}

/** The blocks a hidden slide takes with it. A block that feeds other slides (posts feeds formats,
 * persona and summary on the agency rewind) is not removed by hiding one of them. */
const SLIDE_BLOCKS: Record<RewindScope, Record<string, (keyof RewindSnapshot)[]>> = {
  cliente: {
    posts: ["posts"],
    followers: ["followers"],
    views: ["views"],
    watch: ["watch"],
    top_post: ["top_post"],
    engagement: ["engagement"],
    gbp: ["gbp"],
    best_time: ["best_time"],
    approvals: ["approvals"],
    persona: ["persona"],
  },
  workspace: {
    views: ["views"],
    watch: ["watch"],
    followers: ["followers"],
    clients_growth: ["clients_growth"],
    approvals: ["approvals"],
    top_post: ["top_post"],
    team: ["team"],
    portfolio: ["portfolio"],
    persona: ["persona"],
  },
};

/** Removes the data of hidden slides, for the audience that must not receive it (the Hub). */
export function removeHiddenSlides(snapshot: RewindSnapshot, hidden: string[]): RewindSnapshot {
  const out: RewindSnapshot = { ...snapshot };
  const map = SLIDE_BLOCKS[snapshot.scope];
  for (const slide of hidden) for (const key of map[slide] ?? []) delete out[key];
  return out;
}

/** Validated, de-duplicated hidden_slides for the scope; null when any entry is not a slide id. */
export function validHiddenSlides(scope: RewindScope, raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const allowed: readonly string[] = scope === "cliente" ? CLIENTE_SLIDES : WORKSPACE_SLIDES;
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string" || !allowed.includes(v)) return null;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}
