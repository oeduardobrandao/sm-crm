// Every threshold the slide builder applies, in one place (spec: "keep them in one constants
// module"). Persona thresholds live in the backend; these are the frontend skip rules.
export const REWIND_THRESHOLDS = {
  /** top_post is skipped when its views are under this multiple of the average. */
  topPostMinMultiple: 2,
  /** approvals is skipped under this many approved posts. */
  approvalsMinApproved: 10,
  /** clients_growth needs at least this many rows with a positive pct. */
  clientsGrowthMinRows: 3,
  /** team is skipped with fewer members. */
  teamMinMembers: 2,
  /** watch is skipped under this many minutes. */
  watchMinMinutes: 60,
  /** best_time is skipped when the lift is not above this. */
  bestTimeMinLift: 1,
  /** summary shows at most this many stats... */
  summaryMaxStats: 6,
  /** ...and is skipped under this many. */
  summaryMinStats: 3,
  /** posts per day below this switch the line to "per week". */
  postsPerDayMin: 1,
  /** comparison: Maracanã's capacity, for the agency followers line. */
  stadiumCapacity: 78_838,
} as const;

/** Display names keep at most this many characters before an ellipsis. */
export const NAME_MAX_CHARS = 48;

/** How long a screen stays up before the player advances by itself (full screen only). */
export const STORY_MS = 7000;
/** A press on the tap zones longer than this is a hold (pause), not a tap (skip). */
export const HOLD_MS = 250;
