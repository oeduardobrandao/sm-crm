import { assert, assertEquals } from "./assert.ts";
import { SKILL_FILES } from "../mcp/skills/generated.ts";
import { TOOL_META } from "../mcp/tool-meta.ts";

const ROOT = new URL("../mcp/skills/", import.meta.url);

/** Changing a skill file changes what every connected workspace gets: update its line on purpose. */
const PINNED: Record<string, { digest: string; size: number }> = {
  "pauta-to-post/SKILL.md": {
    digest: "sha256:f383807ff3ead0ac4d719639e75ddfab42fa7db3d517c5fd24fdc34ab1ee133c",
    size: 16256,
  },
  "pauta-to-post/references/adaptar-link.md": {
    digest: "sha256:9f5bc12fe12f84beb1941980978cb484e165d471042fd269afc065a813f1bbfa",
    size: 4265,
  },
  "pauta-to-post/references/carrossel.md": {
    digest: "sha256:ad591d57520e048b1044d107421829706c55c4d5e483be5fc7f4b204e435b076",
    size: 2852,
  },
  "pauta-to-post/references/estatico.md": {
    digest: "sha256:4c6229df4eb27106793822a4dfce97d84987ad8e5dedff264a3c8ef5eb8e08cd",
    size: 1625,
  },
  "pauta-to-post/references/reels.md": {
    digest: "sha256:f0abc27914a2f9a4d695b08579ce2bd9e3196b4ffd56ea444e7e3c52e7e1b90a",
    size: 2895,
  },
};

async function readTree(dir = "pauta-to-post"): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for await (const entry of Deno.readDir(new URL(`${dir}/`, ROOT))) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory) Object.assign(out, await readTree(path));
    // ignoreBOM keeps a BOM in the text, so the test below can see it.
    else out[path] = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await Deno.readFile(new URL(path, ROOT)));
  }
  return out;
}

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

async function digestOf(text: string): Promise<{ digest: string; size: number }> {
  const bytes = new TextEncoder().encode(text);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return { digest: `sha256:${[...hash].map((b) => b.toString(16).padStart(2, "0")).join("")}`, size: bytes.length };
}

Deno.test("mcp-skill: generated.ts is in sync with the source files (npm run build:mcp-skills)", async () => {
  assertEquals(SKILL_FILES, sorted(await readTree()));
});

Deno.test("mcp-skill: files are .md with LF, no BOM and safe paths", () => {
  for (const [path, text] of Object.entries(SKILL_FILES)) {
    assert(/^pauta-to-post\/(SKILL|references\/[a-z-]+)\.md$/.test(path), path);
    assert(!text.includes("\r"), `${path}: CRLF`);
    assert(!text.includes("\uFEFF"), `${path}: BOM`);
  }
});

Deno.test("mcp-skill: digest and size of every file are pinned", async () => {
  const actual: Record<string, { digest: string; size: number }> = {};
  for (const [path, text] of Object.entries(SKILL_FILES)) actual[path] = await digestOf(text);
  assertEquals(actual, PINNED);
});

Deno.test("mcp-skill: frontmatter name matches the folder, description fits 1024 characters", () => {
  const skill = SKILL_FILES["pauta-to-post/SKILL.md"];
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? "";
  assert(/^name: pauta-to-post$/m.test(frontmatter), "name");
  const description = (/^description: >-\n((?: {2}.*\n?)+)/m.exec(frontmatter)?.[1] ?? "").split(/\s+/).join(" ").trim();
  assert(description.length >= 1 && description.length <= 1024, `description: ${description.length}`);
});

Deno.test("mcp-skill: every tool named in the skill exists", () => {
  const named = Object.values(SKILL_FILES).flatMap((text) =>
    [...text.matchAll(/\b(?:list|get|create|update|show|set)_[a-z_]+/g)].map((m) => m[0])
  );
  assert(named.length > 0, "no tool found");
  for (const name of named) assert(name in TOOL_META, `unknown tool ${name}`);
});

Deno.test("mcp-skill: every relative file named in the skill is served", () => {
  for (const [path, text] of Object.entries(SKILL_FILES)) {
    for (const m of text.matchAll(/references\/[a-z-]+\.md/g)) {
      assert(`pauta-to-post/${m[0]}` in SKILL_FILES, `${path}: ${m[0]}`);
    }
  }
});

// Real names are checked in review, never listed here: the list itself would leak them.
Deno.test("mcp-skill: no real registration number, e-mail, URL, handle or phone", () => {
  for (const [path, text] of Object.entries(SKILL_FILES)) {
    for (const m of text.matchAll(/\b(?:CRM|CRO|CRP|CRN|CREFITO|CREMEC|CREMESP|RQE)(?:[-/ ][A-Z]{2})?\s+(\d[\d.]*)/g)) {
      assertEquals(m[1], "00000", `${path}: registro profissional`);
    }
    assert(!/[\w.+-]+@[\w-]+\.\w+/.test(text), `${path}: e-mail`);
    assert(!/https?:\/\//.test(text), `${path}: URL`);
    assert(!/(^|\s)@[a-z0-9._]{3,}/i.test(text), `${path}: @perfil`);
    assert(!/\(?\d{2}\)?\s?9?\d{4}-?\d{4}/.test(text), `${path}: telefone`);
  }
});
