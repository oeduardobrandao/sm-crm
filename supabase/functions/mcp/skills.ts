// Skills served with the connector (MCP Skills extension) and their rollout switch.
// Spec: docs/superpowers/specs/2026-12-19-mcp-skill-pauta-to-post-design.md.
import { memorySkillFiles, SkillsExtension } from "npm:@modelcontextprotocol/server@2.6.0/ext/skills";
import { rolloutEnabled } from "./apps.ts";
import { SKILL_FILES } from "./skills/generated.ts";

/** `MCP_SKILLS` turns on protocol revision 2026-07-28 AND the skills, together (spec §4.3). */
export function skillsEnabledFor(
  contaId: string,
  env: { MCP_SKILLS?: string; MCP_SKILLS_PILOT_CONTAS?: string },
): boolean {
  return rolloutEnabled(contaId, env.MCP_SKILLS, env.MCP_SKILLS_PILOT_CONTAS);
}

let catalog: Promise<SkillsExtension> | undefined;

/** The catalog holds no workspace data, so one per isolate serves every request. `strict`: a broken
 * skill fails here instead of silently disappearing from the list. */
export function loadSkills(): Promise<SkillsExtension> {
  catalog ??= SkillsExtension.load(memorySkillFiles(SKILL_FILES), { strict: true }).catch((e) => {
    catalog = undefined;
    throw e;
  });
  return catalog;
}
