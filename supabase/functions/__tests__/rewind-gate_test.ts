// _shared/rewind/gate.ts: released, pilot and malformed values of platform_settings.rewind_enabled.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseRewindGate, readRewindGate, rewindMayBeOn, rewindYearFor } from "../_shared/rewind/gate.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "99999999-9999-4999-8999-999999999999";

Deno.test("rewind gate: released is on for every workspace, whatever the list", () => {
  const g = parseRewindGate({ enabled: true, year: 2026, pilot_contas: [A] });
  assertEquals(rewindYearFor(g, B), 2026);
  assertEquals(rewindYearFor(g, null), 2026);
});

Deno.test("rewind gate: not released, only pilot workspaces (case-insensitive, trimmed) are on", () => {
  const g = parseRewindGate({ enabled: false, year: 2026, pilot_contas: [` ${A.toUpperCase()} `] });
  assert(rewindMayBeOn(g));
  assertEquals(rewindYearFor(g, A), 2026);
  assertEquals(rewindYearFor(g, B), null);
  assertEquals(rewindYearFor(g, null), null);
});

Deno.test("rewind gate: malformed list or entries count as empty", () => {
  for (const pilot of [undefined, null, A, { 0: A }, [1, null, "x", {}]]) {
    const g = parseRewindGate({ enabled: false, year: 2026, pilot_contas: pilot });
    assertEquals(g.pilot.size, 0);
    assertEquals(rewindMayBeOn(g), false);
  }
  assertEquals(parseRewindGate({ enabled: false, year: 2026, pilot_contas: [A, "nope"] }).pilot.size, 1);
});

Deno.test("rewind gate: no integer year, or a value that is not an object, is off everywhere", () => {
  for (const v of [null, "on", [], { enabled: true }, { enabled: true, year: "2026" }, { enabled: false, year: 2026.5, pilot_contas: [A] }]) {
    const g = parseRewindGate(v);
    assertEquals(rewindMayBeOn(g), false);
    assertEquals(rewindYearFor(g, A), null);
  }
});

Deno.test("rewind gate: a failed read is off", async () => {
  const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: "x" } }) }) }) }) };
  assertEquals(rewindMayBeOn(await readRewindGate(db, "t")), false);
  const throwing = { from: () => { throw new Error("boom"); } };
  assertEquals(rewindMayBeOn(await readRewindGate(throwing, "t")), false);
});

function assert(v: boolean) {
  assertEquals(v, true);
}
