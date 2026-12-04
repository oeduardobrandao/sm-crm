// Every Rewind threshold in one place (spec: "Thresholds are a starting point; keep them in one
// constants module"). Pure values, no imports.

/** Under this many posts published in the year there is no rewind (generation: not_enough_data). */
export const MIN_POSTS = 12;

/** best_time needs this many of the year's Instagram posts with reach. */
export const BEST_TIME_MIN_POSTS = 20;
/** A weekday x hour cell needs this many posts to be the winner (one lucky post is not a pattern). */
export const BEST_TIME_MIN_CELL_POSTS = 3;

/** approvals.favourite_hour needs this many client approvals. */
export const APPROVALS_MIN_FOR_HOUR = 10;
/** median/fastest minutes need this many client-approved send cycles. */
export const APPROVALS_MIN_CYCLES = 5;
/** first_pass_pct needs this many posts with a client-closed cycle. */
export const APPROVALS_MIN_FIRST_PASS_POSTS = 5;

/** team[].on_time_pct needs this many tasks with a due date completed in the year. */
export const TEAM_MIN_ON_TIME_SAMPLES = 10;
export const TEAM_MAX = 8;

export const CLIENTS_GROWTH_MAX = 5;

/** top_post.title length cap (contract: <= 80 chars). */
export const TITLE_MAX = 80;

/** Persona rules (spec "Persona"), first match wins in the listed order. */
export const PERSONA = {
  cliente: {
    educadorSavesPerLike: 0.12,
    conversadorCommentsPerLike: 0.05,
    viralSharesPerLike: 0.10,
    constanteWeekStreak: 8,
  },
  workspace: {
    reelsSharePct: 40,
    carrosselSharePct: 40,
    approvalMedianMinutes: 120,
    weekStreak: 40,
  },
} as const;
