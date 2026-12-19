import { assert, assertEquals } from "./assert.ts";
import { appsEnabledFor } from "../mcp/apps.ts";
import { loadSkills, skillsEnabledFor } from "../mcp/skills.ts";

Deno.test("mcp-skills-switch: only the exact value `on` enables every workspace", () => {
  assertEquals(skillsEnabledFor("a", { MCP_SKILLS: "on" }), true);
  for (const value of [undefined, "", "off", "ON", "true", "1", " on"]) {
    assertEquals(skillsEnabledFor("a", { MCP_SKILLS: value, MCP_SKILLS_PILOT_CONTAS: "a" }), false, String(value));
  }
});

Deno.test("mcp-skills-switch: pilot enables only the listed workspaces", () => {
  const env = { MCP_SKILLS: "pilot", MCP_SKILLS_PILOT_CONTAS: " a , b ,," };
  assertEquals(["a", "b", "c", ""].map((c) => skillsEnabledFor(c, env)), [true, true, false, false]);
  assertEquals(skillsEnabledFor("a", { MCP_SKILLS: "pilot" }), false);
});

Deno.test("mcp-skills-switch: independent from MCP_APPS", () => {
  const env = { MCP_APPS: "on", MCP_APPS_PILOT_CONTAS: "a" };
  assertEquals(appsEnabledFor("a", env), true);
  assertEquals(skillsEnabledFor("a", env as Record<string, string>), false);
  assertEquals(appsEnabledFor("a", { MCP_SKILLS: "on" } as Record<string, string>), false);
});

Deno.test("mcp-skills-switch: the catalog loads once, in strict mode, with one skill", async () => {
  const skills = await loadSkills();
  assertEquals(skills.entries.map((e) => e.uri), ["skill://pauta-to-post/SKILL.md"]);
  assert(skills === await loadSkills(), "cached");
});
