// Rewind persona rules (spec "Persona"): thresholds from _shared/rewind/constants.ts, first match wins.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { clientePersona, workspacePersona } from "../_shared/rewind/persona.ts";

const base = { likes: 1000, comments: 0, saves: 0, shares: 0, weekStreak: 0, topTipo: "reels" as const };

Deno.test("persona cliente: educador at saves/like >= 0.12, before every other rule", () => {
  assertEquals(clientePersona({ ...base, saves: 120, comments: 900, shares: 900, weekStreak: 50 })!.id, "educador");
  assertEquals(clientePersona({ ...base, saves: 119 }), null);
});

Deno.test("persona cliente: conversador at comments/like >= 0.05", () => {
  const p = clientePersona({ ...base, comments: 50, shares: 500 })!;
  assertEquals(p.id, "conversador");
  assertEquals(p.traits, [
    { key: "comments_per_like", value: 0.05 },
    { key: "top_tipo", value: "reels" },
    { key: "week_streak", value: 0 },
  ]);
  assertEquals(clientePersona({ ...base, comments: 49 }), null);
});

Deno.test("persona cliente: viral at shares/like >= 0.10", () => {
  assertEquals(clientePersona({ ...base, shares: 100 })!.id, "viral");
  assertEquals(clientePersona({ ...base, shares: 99 }), null);
});

Deno.test("persona cliente: constante at a week streak >= 8, also with no likes", () => {
  const p = clientePersona({ ...base, likes: 0, weekStreak: 8, topTipo: null })!;
  assertEquals(p, { id: "constante", traits: [{ key: "week_streak", value: 8 }] });
  assertEquals(clientePersona({ ...base, weekStreak: 7 }), null);
  // the thin fixture's 6-week streak does not qualify under the spec rule
  assertEquals(clientePersona({ ...base, weekStreak: 6 }), null);
});

const ws = { total: 100, byTipo: {}, approvalMedianMinutes: null, weekStreak: 0 };

Deno.test("persona workspace: maquina_de_reels at reels >= 40%, then carrossel_lovers", () => {
  assertEquals(workspacePersona({ ...ws, byTipo: { reels: 40, carrossel: 60 } })!.id, "maquina_de_reels");
  assertEquals(workspacePersona({ ...ws, byTipo: { reels: 39, carrossel: 40 } })!.id, "carrossel_lovers");
  assertEquals(workspacePersona({ ...ws, byTipo: { reels: 39, carrossel: 39 } }), null);
});

Deno.test("persona workspace: aprovacao_relampago at median <= 120 min, then ritmo_constante at 40 weeks", () => {
  const p = workspacePersona({ ...ws, approvalMedianMinutes: 120, weekStreak: 48 })!;
  assertEquals(p, {
    id: "aprovacao_relampago",
    traits: [{ key: "approval_median_minutes", value: 120 }, { key: "week_streak", value: 48 }],
  });
  assertEquals(workspacePersona({ ...ws, approvalMedianMinutes: 121, weekStreak: 40 })!.id, "ritmo_constante");
  assertEquals(workspacePersona({ ...ws, approvalMedianMinutes: 121, weekStreak: 39 }), null);
  assertEquals(workspacePersona({ ...ws, total: 0, weekStreak: 39 }), null);
});

Deno.test("persona workspace: traits carry the matching rule first, no duplicates", () => {
  const p = workspacePersona({ ...ws, byTipo: { reels: 41 }, approvalMedianMinutes: 400, weekStreak: 48 })!;
  assertEquals(p.traits, [
    { key: "video_share_pct", value: 41 },
    { key: "week_streak", value: 48 },
    { key: "approval_median_minutes", value: 400 },
  ]);
});
