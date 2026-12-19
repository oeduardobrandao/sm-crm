// deno-lint-ignore-file no-explicit-any
// One request in, one response out, for the two protocol eras:
// - up to 2025-11-25 (`initialize`): SDK v1, exactly as before. ChatGPT, API keys, older clients.
// - 2026-07-28 (`server/discover`, skills): SDK v2, only when MCP_SKILLS is on for the workspace.
// Both run the same registerTools, so scopes, audit and cards have a single implementation.
import { McpServer } from "npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js";
import {
  createMcpHandler,
  isLegacyRequest,
  McpServer as McpServerV2,
  type ServerExtension,
} from "npm:@modelcontextprotocol/server@2.6.0";
import { z } from "npm:zod@3";
import { zodToJsonSchema } from "npm:zod-to-json-schema@3.25.2";
import { insertAuditLog } from "../_shared/audit.ts";
import type { Deps } from "./queries.ts";
import { loadSkills } from "./skills.ts";
import { registerTools } from "./tools.ts";

// serverInfo metadata (MCP spec): title + icons let clients show a branded connector.
const SERVER_INFO = {
  name: "mesaas",
  version: "0.1.0",
  title: "Mesaas",
  websiteUrl: "https://www.mesaas.com.br",
  icons: [
    { src: "https://www.mesaas.com.br/icon.svg", mimeType: "image/svg+xml", sizes: ["any"] },
    {
      src: "https://www.mesaas.com.br/mesaas-icon-192.png",
      mimeType: "image/png",
      sizes: ["192x192"],
    },
  ],
};

export async function serveMcp(req: Request, deps: Deps, opts: { skills: boolean }): Promise<Response> {
  if (!opts.skills) return serveLegacy(req, deps);
  const legacy = await isLegacyRequest(req);
  console.log(`[mcp] era: ${legacy ? "legacy" : "modern"}`);
  return legacy ? serveLegacy(req, deps) : serveModern(req, deps);
}

async function serveLegacy(req: Request, deps: Deps): Promise<Response> {
  const server = new McpServer(SERVER_INFO);
  registerTools(server, deps);
  const transport = new WebStandardStreamableHTTPServerTransport();
  await server.connect(transport);
  return transport.handleRequest(req);
}

async function serveModern(req: Request, deps: Deps): Promise<Response> {
  const skills = await loadSkills();
  const handler = createMcpHandler(
    () => {
      const server = new McpServerV2(SERVER_INFO, {
        extensions: [skills, skillAudit(deps)],
        // Nothing is ever pushed: a `subscriptions/listen` stream would only hold the function open
        // (the reason GET answers 405 in index.ts). maxSubscriptions refuses one anyway.
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      });
      registerTools(v2ToolServer(server), deps);
      return server;
    },
    {
      legacy: "reject",
      maxSubscriptions: 0,
      onerror: (e) => console.error("[mcp] modern request error:", e),
    },
  );
  return handler.fetch(req);
}

/** The slice of McpServer that registerTools uses, over SDK v2. */
export function v2ToolServer(server: McpServerV2) {
  return {
    registerTool: (name: string, config: any, cb: any) =>
      server.registerTool(name, { ...config, inputSchema: zod3Schema(config.inputSchema) }, cb),
    registerResource: (name: string, uri: string, config: any, read: any) =>
      server.registerResource(name, uri, config, read),
  };
}

/** SDK v2 refuses zod 3 shapes because zod 3 cannot emit JSON Schema itself. Validation stays with
 * zod 3; the JSON Schema uses the options SDK v1 uses, so both eras list the same arguments. */
function zod3Schema(shape: z.ZodRawShape) {
  const schema = z.object(shape);
  // `as any`: the conditional types of the two packages recurse past the checker's limit (TS2589).
  const toJson = () => zodToJsonSchema(schema as any, { strictUnions: true, pipeStrategy: "input" }) as Record<string, unknown>;
  return {
    "~standard": {
      version: 1 as const,
      vendor: "zod",
      validate: schema["~standard"].validate,
      jsonSchema: { input: toJson, output: toJson },
    },
  };
}

/** Claude calls `skills/get` on every load: the only usage record the skill has. insertAuditLog never
 * throws, so a failed audit does not stop the load. */
function skillAudit(deps: Deps): ServerExtension {
  return {
    id: "br.com.mesaas/skill-audit",
    setup(ctx) {
      ctx.use("skills/get", async (request, requestCtx, next) => {
        const result = await next(request, requestCtx);
        const skill = (result as any)?.skill?.frontmatter?.name;
        if (typeof skill === "string") {
          await insertAuditLog(deps.db as any, {
            conta_id: deps.ctx.conta_id,
            actor_user_id: deps.ctx.created_by,
            action: "mcp.skill_get",
            resource_type: "mcp",
            resource_id: skill,
            metadata: { key_id: deps.ctx.key_id, skill },
          });
        }
        return result;
      });
    },
  };
}
