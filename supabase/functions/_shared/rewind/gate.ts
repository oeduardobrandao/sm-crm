// The Rewind switch, `platform_settings.rewind_enabled`, read per request by `rewind` and
// `hub-rewind` (the only two readers, so they can never disagree).
//
// Value: `{"enabled": boolean, "year": number, "pilot_contas"?: string[]}`.
// Rewind is on for a workspace when `enabled === true`, or when its conta_id is in
// `pilot_contas`. Missing or malformed `pilot_contas` (or entries that are not UUIDs) count as an
// empty list. No integer `year`, a malformed value or a failed read = off everywhere (fail closed).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RewindGate {
  /** Year of the rewind, when the value has one; null means off everywhere. */
  year: number | null;
  /** Released for every workspace. */
  enabled: boolean;
  /** Pilot workspaces (lower-cased conta UUIDs). */
  pilot: ReadonlySet<string>;
}

export const REWIND_OFF: RewindGate = { year: null, enabled: false, pilot: new Set() };

export function parseRewindGate(value: unknown): RewindGate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return REWIND_OFF;
  const v = value as { enabled?: unknown; year?: unknown; pilot_contas?: unknown };
  if (!Number.isInteger(v.year)) return REWIND_OFF;
  const pilot = new Set<string>();
  if (Array.isArray(v.pilot_contas)) {
    for (const c of v.pilot_contas) {
      if (typeof c === "string" && UUID_RE.test(c.trim())) pilot.add(c.trim().toLowerCase());
    }
  }
  return { year: Number(v.year), enabled: v.enabled === true, pilot };
}

/** True when the rewind could be on for some workspace (released, or a pilot exists). False
 * means every request can be answered `rewind_disabled` before any auth work. */
export function rewindMayBeOn(g: RewindGate): boolean {
  return g.year != null && (g.enabled || g.pilot.size > 0);
}

/** The year when the rewind is on for this workspace, else null. */
export function rewindYearFor(g: RewindGate, contaId: string | null | undefined): number | null {
  if (g.year == null) return null;
  if (g.enabled) return g.year;
  return contaId && g.pilot.has(contaId.toLowerCase()) ? g.year : null;
}

type GateDb = {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
};

/** Reads the switch. A read error or a throw is logged and answers REWIND_OFF. */
export async function readRewindGate(db: GateDb, tag: string): Promise<RewindGate> {
  try {
    const { data, error } = await db.from("platform_settings").select("value").eq("key", "rewind_enabled")
      .maybeSingle();
    if (error) {
      console.error(`[${tag}] switch read failed:`, error.message ?? error);
      return REWIND_OFF;
    }
    return parseRewindGate(data?.value);
  } catch (err) {
    console.error(`[${tag}] switch read failed:`, err);
    return REWIND_OFF;
  }
}
