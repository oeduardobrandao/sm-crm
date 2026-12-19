// deno-lint-ignore-file no-explicit-any
// Real requests through serveMcp (both SDKs, no recording fakes), for the two protocol eras.
import { assert, assertEquals } from "./assert.ts";
import { makeDeps, makeFakeDb } from "./mcp-financeiro-helpers.ts";
import type { Resp } from "./mcp-financeiro-helpers.ts";
import { MCP_ALLOWED_SCOPES } from "../_shared/mcp-token.ts";
import { CARDS_URI } from "../mcp/apps.ts";
import { serveMcp } from "../mcp/serve.ts";
import { SKILL_FILES } from "../mcp/skills/generated.ts";

const MODERN = "2026-07-28";
const SKILL_URI = "skill://pauta-to-post/SKILL.md";
const CARDS_ON = { enabled: true, oauth: true, r2Origin: "https://x.r2.cloudflarestorage.com" };

type Setup = {
  skills?: boolean;
  responses?: Record<string, Resp[]>;
  scopes?: string[];
  key_id?: string;
  breakAudit?: boolean;
};

function client(setup: Setup = {}) {
  Deno.env.set("TOKEN_ENCRYPTION_KEY", "test-secret-key-for-send-nonce-32chars!");
  const { db, calls } = makeFakeDb(setup.responses ?? {});
  const brokenDb = {
    ...db,
    from: (t: string) => {
      if (t === "audit_log") throw new Error("audit_log down");
      return db.from(t);
    },
  };
  const deps = {
    ...makeDeps(setup.breakAudit ? brokenDb : db, {
      scopes: (setup.scopes ?? [...MCP_ALLOWED_SCOPES]) as any,
      role: "owner",
      key_id: setup.key_id ?? "oauth:client-x",
    }),
    apps: CARDS_ON,
  };
  const send = async (headers: Record<string, string>, method: string, params: unknown) => {
    const res = await serveMcp(
      new Request("https://x.test/functions/v1/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
      deps as any,
      { skills: setup.skills ?? true },
    );
    const text = await res.text();
    const body: any = JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text);
    return { status: res.status, type: res.headers.get("content-type") ?? "", body };
  };
  return {
    calls,
    legacy: (method: string, params: any = {}) => send({ "MCP-Protocol-Version": "2025-06-18" }, method, params),
    modern: (method: string, params: any = {}) =>
      send(
        {
          "MCP-Protocol-Version": MODERN,
          "Mcp-Method": method,
          ...(params.name || params.uri ? { "Mcp-Name": params.name ?? params.uri } : {}),
        },
        method,
        {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": MODERN,
            "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      ),
  };
}

const auditsOf = (calls: any[]) =>
  calls.filter((c) => c.table === "audit_log" && c.method === "insert").map((c) => c.args[0]);

/** Key order is not part of a JSON Schema. */
const canonical = (v: any): any =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
    : v;

Deno.test("mcp-serve: switch off, a 2026-07-28 request gets the same 400 as before (client falls back)", async () => {
  const c = client({ skills: false });
  for (const method of ["server/discover", "tools/list", "skills/list"]) {
    const res = await c.modern(method);
    assertEquals(res.status, 400, method);
    assertEquals(res.body.error.code, -32000, method);
  }
});

Deno.test("mcp-serve: older clients get byte-identical answers with the switch on and off", async () => {
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } };
  for (const [method, params] of [["initialize", init], ["tools/list", {}], ["resources/list", {}]] as const) {
    const off = await client({ skills: false }).legacy(method, params);
    const on = await client({ skills: true }).legacy(method, params);
    assertEquals(off.status, 200, method);
    assertEquals(on, off, method);
  }
});

Deno.test("mcp-serve: serverInfo keeps title, site and icons in both eras", async () => {
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } };
  const old = (await client().legacy("initialize", init)).body.result.serverInfo;
  const now = (await client().modern("server/discover")).body.result._meta["io.modelcontextprotocol/serverInfo"];
  assertEquals(old.title, "Mesaas");
  assertEquals(old.icons.length, 2);
  assertEquals(canonical(now), canonical(old));
});

Deno.test("mcp-serve: both eras list the same tools, metadata and argument schemas", async () => {
  const old = (await client().legacy("tools/list")).body.result.tools;
  const now = (await client().modern("tools/list")).body.result.tools;
  assertEquals(now.map((t: any) => t.name), old.map((t: any) => t.name));
  assert(now.length >= 60, `tools: ${now.length}`);
  old.forEach((tool: any, i: number) => {
    const pick = ({ title, description, annotations, _meta }: any) => canonical({ title, description, annotations, _meta });
    assertEquals(pick(now[i]), pick(tool), tool.name);
    const schema = (t: any) => {
      // A tool without arguments is listed by SDK v1 as a bare empty object.
      const { $schema: _s, additionalProperties: _a, ...rest } = t.inputSchema;
      return canonical(Object.keys(t.inputSchema.properties).length === 0 ? rest : { ...rest, additionalProperties: _a });
    };
    assertEquals(schema(now[i]), schema(tool), tool.name);
  });
});

Deno.test("mcp-serve: create_post in 2026-07-28 keeps the send nonce and audits no text", async () => {
  const c = client({
    responses: {
      clientes: [{ data: { id: 5, nome: "Ana" }, error: null }],
      workflow_posts: [
        { data: null, error: null },
        { data: { id: 77, workflow_id: null, cliente_id: 5, titulo: "T", tipo: "feed", status: "rascunho" }, error: null },
      ],
    },
  });
  const { body } = await c.modern("tools/call", {
    name: "create_post",
    arguments: { cliente_id: 5, titulo: "T", body: "segredo-corpo", ig_caption: "segredo-legenda" },
  });
  assert(!body.result.isError, JSON.stringify(body.result));
  assert(typeof body.result._meta["mesaas/sendNonce"] === "string", "nonce");
  const audits = auditsOf(c.calls);
  assertEquals(audits.map((a) => a.action), ["mcp.create_post"]);
  assert(!JSON.stringify(audits).includes("segredo-"), "audit carries text");
});

Deno.test("mcp-serve: card tool and card resource survive in 2026-07-28", async () => {
  const c = client({ responses: { clientes: [{ data: { id: 5, nome: "Ana" }, error: null }] } });
  const options = [{ label: "a", text: "x" }, { label: "b", text: "y" }];
  const card = await c.modern("tools/call", { name: "show_caption_options", arguments: { client_id: 5, options } });
  assertEquals(card.body.result.structuredContent.card, "caption_options");
  assertEquals(card.body.result.structuredContent.v, 1);
  const { contents } = (await c.modern("resources/read", { uri: CARDS_URI })).body.result;
  const before = (await c.legacy("resources/read", { uri: CARDS_URI })).body.result.contents;
  assertEquals(canonical(contents), canonical(before));
  assert(contents[0]._meta.ui.csp.resourceDomains.includes(CARDS_ON.r2Origin), "csp");
  assert(contents[0].text.length > 1000, "card html");
});

Deno.test("mcp-serve: scopes, bad arguments and zod defaults behave the same in 2026-07-28", async () => {
  const denied = await client({ scopes: [] }).modern("tools/call", { name: "list_clients", arguments: {} });
  assertEquals(denied.body.result.isError, true);
  assert(denied.body.result.content[0].text.includes("missing scope 'clientes:read'"), "scope");
  const bad = client();
  const refused = await bad.modern("tools/call", { name: "get_client", arguments: { client_id: "x" } });
  assertEquals(refused.body.result.isError, true);
  assertEquals(bad.calls.length, 0);
  const c = client();
  await c.modern("tools/call", { name: "list_lancamentos", arguments: {} });
  assert(c.calls.some((x) => x.table === "transacoes" && x.method === "limit" && x.args[0] === 100), "default limit");
});

Deno.test("mcp-serve: discover declares the skills extension and no change notifications", async () => {
  const { result } = (await client().modern("server/discover")).body;
  assertEquals(result.supportedVersions, [MODERN]);
  assert("io.modelcontextprotocol/skills" in result.capabilities.extensions, "extension");
  assertEquals(result.capabilities.resources, { listChanged: false });
  assertEquals(result.capabilities.tools, { listChanged: false });
});

Deno.test("mcp-serve: subscriptions/listen is refused instead of holding a stream open", async () => {
  const res = await client().modern("subscriptions/listen", { notifications: { toolsListChanged: true } });
  assert(res.type.startsWith("application/json"), res.type);
  assert(typeof res.body.error.code === "number", "error");
});

Deno.test("mcp-serve: skills/list publishes the digest and size of the bytes that are served", async () => {
  const c = client();
  const { result } = (await c.modern("skills/list")).body;
  assertEquals(result.resultType, "complete");
  assert(Number.isInteger(result.ttlMs) && ["public", "private"].includes(result.cacheScope), "cache fields");
  assertEquals(result.skills.map((s: any) => [s.uri, s.frontmatter.name]), [[SKILL_URI, "pauta-to-post"]]);
  const { resources } = result.skills[0];
  assertEquals(resources.map((r: any) => r.uri.replace("skill://", "")).sort(), Object.keys(SKILL_FILES));
  for (const r of resources) {
    const { contents } = (await c.modern("resources/read", { uri: r.uri })).body.result;
    const bytes = new TextEncoder().encode(contents[0].text);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    assertEquals(r.size, bytes.length, r.uri);
    assertEquals(r.digest, `sha256:${[...hash].map((b) => b.toString(16).padStart(2, "0")).join("")}`, r.uri);
  }
  assertEquals((await c.modern("skills/get", { uri: SKILL_URI })).body.result.skill, result.skills[0]);
});

Deno.test("mcp-serve: unknown skill or file is a JSON-RPC error and is not audited", async () => {
  const c = client();
  assertEquals((await c.modern("skills/get", { uri: "skill://outra/SKILL.md" })).body.error.code, -32602);
  const file = await c.modern("resources/read", { uri: "skill://pauta-to-post/references/nao-existe.md" });
  assert(file.status < 500 && typeof file.body.error.code === "number", `${file.status}`);
  assertEquals(auditsOf(c.calls).length, 0);
});

Deno.test("mcp-serve: loading a skill audits key and skill only; listing does not", async () => {
  const c = client({ key_id: "key-1" });
  await c.modern("skills/list");
  assertEquals(auditsOf(c.calls).length, 0);
  await c.modern("skills/get", { uri: SKILL_URI });
  const audits = auditsOf(c.calls);
  assertEquals(audits.length, 1);
  assertEquals(audits[0].action, "mcp.skill_get");
  assertEquals(audits[0].resource_id, "pauta-to-post");
  assertEquals(audits[0].metadata, { key_id: "key-1", skill: "pauta-to-post" });
  assert(typeof audits[0].conta_id === "string" && typeof audits[0].actor_user_id === "string", "actor");
});

Deno.test("mcp-serve: the skill still loads when audit_log is down", async () => {
  const { body } = await client({ breakAudit: true }).modern("skills/get", { uri: SKILL_URI });
  assertEquals(body.result.skill.uri, SKILL_URI);
});
