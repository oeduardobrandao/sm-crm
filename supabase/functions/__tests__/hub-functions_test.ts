import { assert, assertEquals, readJson } from "./assert.ts";
import { createSupabaseQueryMock as createBaseQueryMock } from "../../../test/shared/supabaseMock.ts";
import { callsBeyondAccess, STAFF_ACCESS, withHubAccess } from "./hub-access-mock.ts";
import { createHubApproveHandler } from "../hub-approve/handler.ts";
import { createHubBootstrapHandler } from "../hub-bootstrap/handler.ts";
import { createHubBrandHandler } from "../hub-brand/handler.ts";
import { createHubBriefingHandler } from "../hub-briefing/handler.ts";
import { createHubEditSuggestionHandler } from "../hub-edit-suggestion/handler.ts";
import { createHubIdeiasHandler } from "../hub-ideias/handler.ts";
import { createHubPagesHandler } from "../hub-pages/handler.ts";
import { createHubPostsHandler } from "../hub-posts/handler.ts";
import { createHubInstagramFeedHandler } from "../hub-instagram-feed/handler.ts";

// Hub functions now resolve access through hub_access_context (client login).
const createSupabaseQueryMock = () => withHubAccess(createBaseQueryMock());

const now = () => "2026-04-17T12:00:00.000Z";
const buildCorsHeaders = () => ({ "Access-Control-Allow-Origin": "https://hub.mesaas.com" });
// hub-bootstrap now requires a touchToken dep (sliding-window renewal). These tests don't
// exercise renewal behavior, so a no-op stub keeps the handler wired without changing any
// assertions in this file.
const noopTouchToken = async () => {};
const noopTouchSession = async () => {};

Deno.test("hub-bootstrap returns workspace metadata for a valid workspace token", async () => {
  const db = createSupabaseQueryMock();
  db.queue("workspaces", "select", {
    data: { id: "conta-1", name: "Mesaas", logo_url: null, brand_color: null, hub_enabled: true },
    error: null,
  });
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true },
    error: null,
  });
  db.queueRpc("hub_access_context", { data: { require_login: false, person: null }, error: null });
  db.queue("clientes", "select", {
    data: { nome: "Clínica Aurora" },
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: { profile_picture_url: "https://cdn.test/avatars/14.jpg" },
    error: null,
  });

  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=mesaas&token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.cliente_nome, "Clínica Aurora");
  assertEquals(body.cliente_foto_url, "https://cdn.test/avatars/14.jpg");
  assertEquals(body.workspace.brand_color, "#1a1a2e");
});

Deno.test("hub-bootstrap serves a null client photo when no Instagram account is linked", async () => {
  const db = createSupabaseQueryMock();
  db.queue("workspaces", "select", {
    data: { id: "conta-1", name: "Mesaas", logo_url: null, brand_color: null, hub_enabled: true },
    error: null,
  });
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true },
    error: null,
  });
  db.queueRpc("hub_access_context", { data: { require_login: false, person: null }, error: null });
  db.queue("clientes", "select", { data: { nome: "Clínica Aurora" }, error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });

  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=mesaas&token=hub-123"));
  const body = await readJson(response);

  // A client with no connected account is normal — the portal still loads.
  assertEquals(response.status, 200);
  assertEquals(body.cliente_foto_url, null);
  assertEquals(body.cliente_nome, "Clínica Aurora");
});

Deno.test("hub-bootstrap rejects missing query params", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=mesaas"));
  assertEquals(response.status, 400);
});

Deno.test("hub-posts returns flattened post data with signed media URLs", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 99,
        titulo: "Post principal",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "Legenda aprovada",
        scheduled_at: "2026-04-20T10:00:00.000Z",
        platform: "tiktok",
        workflow_id: 7,
        workflows: { titulo: "Calendário Abril" },
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  db.queue("post_file_links", "select", {
    data: [
      {
        id: 1,
        post_id: 99,
        is_cover: true,
        sort_order: 0,
        files: {
          id: 10,
          kind: "image",
          mime_type: "image/png",
          r2_key: "contas/1/post.png",
          thumbnail_r2_key: null,
          width: 1080,
          height: 1350,
          duration_seconds: null,
          blur_data_url: null,
        },
      },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: { username: "studio_marca", profile_picture_url: "https://cdn.ig/pic.jpg" },
    error: null,
  });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts[0].workflow_titulo, "Calendário Abril");
  assertEquals(body.posts[0].cover_media.url, "https://signed.mesaas.com/contas/1/post.png");
  assertEquals(body.posts[0].platform, "tiktok");
  assertEquals(body.posts[0].cover_media.playback, null);
});

Deno.test("hub-posts hides drafts and pending posts of an archived flow, keeps its publications", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      { id: 1, titulo: "Pendente arquivado", status: "enviado_cliente", workflow_id: 7, workflows: { titulo: "F", status: "arquivado" } },
      { id: 2, titulo: "Agendado arquivado", status: "agendado", workflow_id: 7, workflows: { titulo: "F", status: "arquivado" } },
      { id: 3, titulo: "Pendente ativo", status: "enviado_cliente", workflow_id: 8, workflows: { titulo: "G", status: "ativo" } },
      { id: 4, titulo: "Pendente concluído", status: "enviado_cliente", workflow_id: 9, workflows: { titulo: "H", status: "concluido" } },
      { id: 5, titulo: "Avulso", status: "enviado_cliente", workflow_id: null, workflows: null },
    ],
    error: null,
  });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts.map((p: { id: number }) => p.id).sort(), [2, 3, 4, 5]);
  assert(!JSON.stringify(body).includes("Pendente arquivado"), "hidden post must not leave the server");
});

Deno.test("hub-posts takes tiktok_post_url from the TikTok destination's permalink (P4)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 99,
        titulo: "Publicado no TikTok",
        tipo: "reels",
        status: "postado",
        ordem: 0,
        scheduled_at: "2026-04-16T10:00:00.000Z",
        published_at: "2026-04-16T10:01:00.000Z",
        platform: "both",
        workflow_id: 7,
        workflows: { titulo: "Calendário Abril" },
        ig_caption: "Legenda IG",
        tiktok_caption: "Legenda TikTok",
        targets_state: [
          { platform: "tiktok", permalink: "https://www.tiktok.com/@marca/video/123", caption: "nunca exposta" },
          { platform: "geral", permalink: null, caption: "Legenda Geral" },
          { platform: "instagram", permalink: "https://instagram.com/p/x", caption: null },
        ],
      },
      {
        id: 100,
        titulo: "Só Instagram",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 1,
        scheduled_at: "2026-04-20T10:00:00.000Z",
        platform: "instagram",
        workflow_id: 7,
        workflows: { titulo: "Calendário Abril" },
        targets_state: [{ platform: "instagram", permalink: null }],
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_file_links", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  const byId = new Map((body.posts as Array<Record<string, unknown>>).map((p) => [p.id, p]));
  assertEquals(byId.get(99)?.tiktok_post_url, "https://www.tiktok.com/@marca/video/123");
  assertEquals(byId.get(100)?.tiktok_post_url, null);
  assert(!("targets_state" in byId.get(99)!), "the embed must not leak into the response");
  // Destinations come back in PLATFORM_IDS order, and only the Geral row's caption is exposed.
  assertEquals(byId.get(99)?.targets, ["instagram", "tiktok", "geral"]);
  assertEquals(byId.get(99)?.tiktok_caption, "Legenda TikTok");
  assertEquals(byId.get(99)?.geral_caption, "Legenda Geral");
  assert(!JSON.stringify(body).includes("nunca exposta"), "other rows' caption must not leak");
  assertEquals(byId.get(100)?.targets, ["instagram"]);
  assertEquals(byId.get(100)?.geral_caption, null);

  const postsSelect = db.calls.find((c) =>
    c.table === "workflow_posts" && c.operation === "select" && String(c.selectArgs[0]?.[0]).includes("titulo")
  )!;
  const select = String(postsSelect.selectArgs[0][0]);
  assert(select.includes("targets_state:post_targets(platform, permalink, caption)"), select);
  assert(select.includes("tiktok_caption"), select);
  assert(!/(^|[ ,])tiktok_post_url/.test(select), "the frozen column is no longer selected");
});

Deno.test("hub-posts selects ig_collaborators but never the refused list", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 99,
        titulo: "Post",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        scheduled_at: "2026-04-20T10:00:00.000Z",
        platform: "instagram",
        workflow_id: 7,
        ig_collaborators: ["dra.julia", "clinicaviva"],
        workflows: { titulo: "Calendário Abril" },
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_file_links", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);
  assertEquals(response.status, 200);

  const postsSelect = db.calls.find((c) =>
    c.table === "workflow_posts" && c.operation === "select" && String(c.selectArgs[0]?.[0]).includes("titulo")
  )!;
  const select = String(postsSelect.selectArgs[0][0]);
  assert(/(^|[ ,])ig_collaborators(,|$)/.test(select), select);
  assert(!select.includes("ig_collaborators_refused"), select);
  const first = (body.posts as Array<Record<string, unknown>>)[0];
  assertEquals(first.ig_collaborators, ["dra.julia", "clinicaviva"]);
});

Deno.test("hub-posts cover_media is the first slide by sort_order, not a stale is_cover flag", async () => {
  // Instagram shows a carousel's first slide in the feed. A slide moved to the
  // front keeps is_cover=false while the old first slide keeps the flag.
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 99,
        titulo: "Carrossel",
        tipo: "carrossel",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "",
        scheduled_at: null,
        workflow_id: 7,
        workflows: { titulo: "Calendário Abril" },
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  const file = (id: number, key: string) => ({
    id,
    kind: "image",
    mime_type: "image/jpeg",
    r2_key: key,
    thumbnail_r2_key: null,
    width: 1080,
    height: 1350,
    duration_seconds: null,
    blur_data_url: null,
  });
  db.queue("post_file_links", "select", {
    data: [
      { id: 2, post_id: 99, is_cover: false, sort_order: 0, files: file(20, "contas/1/first.jpg") },
      { id: 1, post_id: 99, is_cover: true, sort_order: 1, files: file(10, "contas/1/old-cover.jpg") },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: null, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts[0].cover_media.url, "https://signed.mesaas.com/contas/1/first.jpg");
});

Deno.test("hub-posts never ships team-authored mensagem rows in postApprovals", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      { id: 99, titulo: "Post principal", tipo: "feed", status: "enviado_cliente", ordem: 0, conteudo_plain: "x", scheduled_at: "2026-04-20T10:00:00.000Z", platform: "instagram", workflow_id: 7, workflows: { titulo: "Calendário Abril" } },
    ],
    error: null,
  });
  db.queueRpc("hub_access_context", { data: { require_login: true, person: { id: "p-marina", nome: "Marina Souza", email: "m@x.test" } }, error: null });
  db.queue("post_approvals", "select", {
    data: [
      // internal note from the CRM Mensagens page (replyToPostApproval): must be dropped
      { id: 1, post_id: 99, action: "mensagem", comentario: "Ana, o CTA está fraco", is_workspace_user: true, created_at: "2026-04-10T10:00:00.000Z" },
      { id: 2, post_id: 99, action: "correcao", comentario: "Trocar a foto", is_workspace_user: false, created_at: "2026-04-11T10:00:00.000Z" },
      { id: 3, post_id: 99, action: "mensagem", comentario: "Ficou ótimo", is_workspace_user: false, hub_person_id: "p-marina", hub_person_nome: "Marina Souza", created_at: "2026-04-12T10:00:00.000Z" },
      { id: 5, post_id: 99, action: "mensagem", comentario: "Concordo", is_workspace_user: false, hub_person_id: "p-outra", hub_person_nome: "Marina Souza", created_at: "2026-04-12T11:00:00.000Z" },
      // team-authored approval rows do not exist in practice (hub-approve hardcodes false) but are not messages: kept
      { id: 4, post_id: 99, action: "aprovado", comentario: null, is_workspace_user: true, created_at: "2026-04-13T10:00:00.000Z" },
    ],
    error: null,
  });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  db.queue("post_file_links", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.postApprovals.map((a: { id: number }) => a.id), [2, 3, 5, 4]);
  assert(
    !body.postApprovals.some((a: { action: string; is_workspace_user: boolean }) => a.action === "mensagem" && a.is_workspace_user),
    "team mensagem rows must not leave hub-posts",
  );
  // Client login: the approval DTO carries who acted by name, never the person id.
  assertEquals(body.postApprovals[1].hub_person_nome, "Marina Souza");
  // is_mine is decided server-side: the session person's row only, even with a same-name colleague.
  assertEquals(body.postApprovals.map((a: { is_mine: boolean }) => a.is_mine), [false, true, false, false]);
  assert(!body.postApprovals.some((a: Record<string, unknown>) => "hub_person_id" in a), "hub_person_id must not leak");
  const approvalsQuery = db.calls.find((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "select");
  assert(approvalsQuery);
  assertEquals(approvalsQuery.selectArgs[0], ["id, post_id, action, comentario, is_workspace_user, hub_person_id, hub_person_nome, created_at"]);
});

function hubPostsNotesDb(noteRows: Record<string, unknown>[]) {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: [
      { id: 99, titulo: "Visível", tipo: "feed", status: "enviado_cliente", ordem: 0, conteudo_plain: "x", scheduled_at: "2026-04-20T10:00:00.000Z", platform: "instagram", workflow_id: 7, workflows: { titulo: "Calendário Abril" } },
      { id: 100, titulo: "Rascunho", tipo: "feed", status: "rascunho", ordem: 1, conteudo_plain: "y", scheduled_at: "2026-04-21T10:00:00.000Z", platform: "instagram", workflow_id: 7, workflows: { titulo: "Calendário Abril" } },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  db.queue("post_file_links", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("post_media_notes_v", "select", { data: noteRows, error: null });
  return db;
}

const hubNoteRow = (over: Record<string, unknown> = {}) => ({
  id: 1, post_id: 99, media_kind: "image", slide_index_at_creation: 0, t_seconds: null, x: 0.2, y: 0.4,
  visibility: "client", author_kind: "client", author_user_id: null, body: "Trocar a cor", status: "open",
  resolved_at: null, created_at: "2026-04-11T10:00:00.000Z", current_link_id: 41, current_slide_index: 0,
  is_previous_version: false, ...over,
});

Deno.test("hub-posts mediaNotes only for visible posts and only client visibility", async () => {
  const db = hubPostsNotesDb([hubNoteRow({ id: 1, post_id: 99 }), hubNoteRow({ id: 2, post_id: 100 })]);
  const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);
  assertEquals(response.status, 200);
  assertEquals(body.mediaNotes.map((n: { id: number }) => n.id), [1]);
  const view = db.calls.find((c) => c.table === "post_media_notes_v")!;
  assert(view.modifiers.some((m) => m.method === "eq" && m.args[0] === "visibility" && m.args[1] === "client"));
  assert(view.modifiers.some((m) => m.method === "eq" && m.args[0] === "conta_id" && m.args[1] === "conta-1"));
});

Deno.test("hub-posts payload never contains internal notes", async () => {
  const db = hubPostsNotesDb([
    hubNoteRow({ id: 1 }),
    hubNoteRow({ id: 2, visibility: "internal", body: "so equipe" }),
  ]);
  const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);
  assertEquals(body.mediaNotes.map((n: { id: number }) => n.id), [1]);
  assert(!JSON.stringify(body).includes("so equipe"), "internal note body leaked");
});

Deno.test("hub-posts still answers with empty mediaNotes when the notes lookup fails", async () => {
  const db = hubPostsNotesDb([]);
  db.reset();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: [
      { id: 99, titulo: "Visível", tipo: "feed", status: "enviado_cliente", ordem: 0, conteudo_plain: "x", scheduled_at: "2026-04-20T10:00:00.000Z", platform: "instagram", workflow_id: 7, workflows: { titulo: "Calendário Abril" } },
    ],
    error: null,
  });
  db.queue("post_media_notes_v", "select", { data: null, error: { message: "boom" } });
  const original = console.error;
  console.error = () => {};
  try {
    const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
    const body = await readJson(response);
    assertEquals(response.status, 200);
    assertEquals(body.mediaNotes, []);
    assertEquals(body.posts.length, 1);
  } finally {
    console.error = original;
  }
});

Deno.test("hub-posts omits signed URLs and returns media_lost_at for a permanently lost file", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 99,
        titulo: "Post com mídia perdida",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "Legenda",
        scheduled_at: "2026-04-20T10:00:00.000Z",
        platform: "instagram",
        workflow_id: 7,
        workflows: { titulo: "Calendário Abril" },
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  db.queue("post_file_links", "select", {
    data: [
      {
        id: 1,
        post_id: 99,
        is_cover: true,
        sort_order: 0,
        files: {
          id: 10,
          kind: "image",
          mime_type: "image/png",
          r2_key: "contas/1/lost.png",
          thumbnail_r2_key: "contas/1/lost.thumb.webp",
          width: 1080,
          height: 1350,
          duration_seconds: null,
          blur_data_url: null,
          media_lost_at: "2026-08-14T03:00:00.000Z",
        },
      },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: { username: "studio_marca", profile_picture_url: "https://cdn.ig/pic.jpg" },
    error: null,
  });

  let signCalls = 0;
  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => {
      signCalls++;
      return `https://signed.mesaas.com/${key}`;
    },
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts[0].cover_media.url, null);
  assertEquals(body.posts[0].cover_media.thumbnail_url, null);
  assertEquals(body.posts[0].cover_media.media_lost_at, "2026-08-14T03:00:00.000Z");
  assertEquals(signCalls, 0);
});

function queueHubPostsVideoFixture(
  db: ReturnType<typeof createSupabaseQueryMock>,
  file: { stream_uid: string | null; stream_status: string | null },
) {
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 99,
        titulo: "Post em vídeo",
        tipo: "reels",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "Legenda",
        scheduled_at: "2026-04-20T10:00:00.000Z",
        platform: "instagram",
        workflow_id: 7,
        workflows: { titulo: "Calendário Abril" },
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  db.queue("post_file_links", "select", {
    data: [
      {
        id: 1,
        post_id: 99,
        is_cover: true,
        sort_order: 0,
        files: {
          id: 10,
          kind: "video",
          mime_type: "video/mp4",
          r2_key: "contas/1/post.mp4",
          thumbnail_r2_key: null,
          width: 1080,
          height: 1920,
          duration_seconds: 12,
          blur_data_url: null,
          stream_uid: file.stream_uid,
          stream_status: file.stream_status,
        },
      },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: { username: "studio_marca", profile_picture_url: "https://cdn.ig/pic.jpg" },
    error: null,
  });
}

Deno.test("hub-posts includes signed playback for a ready video when signPlayback is configured", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsVideoFixture(db, { stream_uid: "stream-uid-1", stream_status: "ready" });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    signPlayback: async (uid) => ({
      hls: `https://stream.example/${uid}.m3u8`,
      expires_at: "2026-04-20T22:00:00.000Z",
    }),
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  const media = body.posts[0].cover_media;
  assertEquals(media.playback, {
    hls: "https://stream.example/stream-uid-1.m3u8",
    expires_at: "2026-04-20T22:00:00.000Z",
  });
  assert(!("stream_uid" in media), "stream_uid must not leak to the client");
  assert(!("stream_status" in media), "stream_status must not leak to the client");
});

Deno.test("hub-posts returns playback: null for a video that has not finished processing", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsVideoFixture(db, { stream_uid: "stream-uid-1", stream_status: "pending" });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    signPlayback: async (uid) => ({
      hls: `https://stream.example/${uid}.m3u8`,
      expires_at: "2026-04-20T22:00:00.000Z",
    }),
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts[0].cover_media.playback, null);
});

Deno.test("hub-posts returns playback: null when signPlayback is not configured (Stream disabled)", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsVideoFixture(db, { stream_uid: "stream-uid-1", stream_status: "ready" });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts[0].cover_media.playback, null);
});

function queueHubPostsBase(
  db: ReturnType<typeof createSupabaseQueryMock>,
  posts: Record<string, unknown>[],
) {
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", { data: posts, error: null });
}

function hubPostsHandlerFor(db: ReturnType<typeof createSupabaseQueryMock>) {
  return createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed.mesaas.com/${key}`,
    rateLimit: async () => true,
  });
}

const basePost = {
  titulo: "P", tipo: "feed", ordem: 0, conteudo_plain: "x",
  scheduled_at: "2026-09-30T10:00:00.000Z", platform: "instagram",
  workflow_id: 7, workflows: { titulo: "Setembro" },
};

Deno.test("hub-posts flags a re-armed rascunho post as em_producao and drops a never-sent draft", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [
    { ...basePost, id: 1, status: "rascunho" },
    { ...basePost, id: 2, status: "rascunho" },
    { ...basePost, id: 3, status: "enviado_cliente" },
  ]);
  db.queue("post_status_events", "select", {
    data: [
      { id: 1, post_id: 1, from_status: "aprovado_interno", to_status: "enviado_cliente", created_at: "2026-09-20T10:00:00.000Z" },
      { id: 2, post_id: 1, from_status: "aprovado_cliente", to_status: "rascunho", created_at: "2026-09-21T10:00:00.000Z" },
    ],
    error: null,
  });

  const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  const byId = Object.fromEntries(body.posts.map((p: { id: number; em_producao: unknown }) => [p.id, p.em_producao]));
  assertEquals(byId, { 1: "proxima_aprovacao", 3: null });

  const call = db.calls.find((c) => c.table === "post_status_events");
  assert(call, "status events must be queried");
  const inPostIds = call!.modifiers.find((m) => m.method === "in" && m.args[0] === "post_id");
  assertEquals(inPostIds?.args[1], [1, 2], "only posts currently in an internal status are looked up");
  assert(
    call!.modifiers.some((m) => m.method === "eq" && m.args[0] === "conta_id" && m.args[1] === "conta-1"),
    "events are scoped to the token's workspace",
  );
});

Deno.test("hub-posts skips the status-events query when no post is internal", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [{ ...basePost, id: 3, status: "enviado_cliente" }]);

  const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(body.posts[0].em_producao, null);
  assertEquals(db.calls.some((c) => c.table === "post_status_events"), false);
});

Deno.test("hub-posts hides internal posts when the status-events query fails", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [{ ...basePost, id: 1, status: "rascunho" }]);
  db.queue("post_status_events", "select", { data: null, error: { message: "boom" } });

  const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts, []);
});

Deno.test("hub-posts paginates the post_status_events lookup past a full page", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [{ ...basePost, id: 1, status: "rascunho" }]);
  db.queue("post_status_events", "select", {
    data: [
      { id: 1, post_id: 1, from_status: "aprovado_interno", to_status: "enviado_cliente", created_at: "2026-09-20T10:00:00.000Z" },
    ],
    error: null,
  });
  db.queue("post_status_events", "select", {
    data: [
      { id: 2, post_id: 1, from_status: "aprovado_cliente", to_status: "rascunho", created_at: "2026-09-21T10:00:00.000Z" },
    ],
    error: null,
  });

  const response = await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts[0].em_producao, "proxima_aprovacao");

  const statusEventCalls = db.calls.filter((c) => c.table === "post_status_events");
  // fetchAllRows advances by rows received and stops only on an empty page:
  // the two queued 1-row pages are followed by a third, unqueued call that
  // the mock answers with [] (its select default), which is what ends the loop.
  assertEquals(statusEventCalls.length, 3, "fetchAllRows must page until it sees an empty page");
  assert(
    statusEventCalls.every((c) => c.modifiers.some((m) => m.method === "range")),
    "every post_status_events call must use .range()",
  );
});

Deno.test("hub-posts never returns a never-sent draft or anything tied to it", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [
    { ...basePost, id: 1, status: "enviado_cliente", workflow_id: 7 },
    {
      ...basePost,
      id: 2,
      status: "rascunho",
      workflow_id: 8,
      workflows: { titulo: "Só rascunho" },
    },
  ]);
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // No enviado_cliente event for post 2: it was never sent, so it is not em produção.
  db.queue("post_status_events", "select", { data: [], error: null });
  db.queue("post_approvals", "select", {
    data: [
      {
        id: 10,
        post_id: 1,
        action: "aprovado",
        comentario: null,
        is_workspace_user: false,
        created_at: "2026-09-01T10:00:00.000Z",
      },
      {
        id: 11,
        post_id: 2,
        action: "correcao",
        comentario: "x",
        is_workspace_user: false,
        created_at: "2026-09-01T10:00:00.000Z",
      },
    ],
    error: null,
  });
  db.queue("post_property_values", "select", {
    data: [
      {
        post_id: 1,
        value: "a",
        template_property_definitions: {
          name: "P",
          type: "text",
          config: {},
          portal_visible: true,
          display_order: 0,
        },
      },
      {
        post_id: 2,
        value: "b",
        template_property_definitions: {
          name: "P",
          type: "text",
          config: {},
          portal_visible: true,
          display_order: 0,
        },
      },
    ],
    error: null,
  });
  db.queue("workflow_select_options", "select", {
    data: [
      { workflow_id: 7, property_definition_id: 1, option_id: "o1", label: "A", color: "#000" },
      { workflow_id: 8, property_definition_id: 1, option_id: "o2", label: "B", color: "#000" },
    ],
    error: null,
  });
  db.queue("post_file_links", "select", {
    data: [
      {
        id: 100,
        post_id: 1,
        is_cover: false,
        sort_order: 0,
        files: {
          id: 1,
          kind: "image",
          mime_type: "image/png",
          r2_key: "contas/conta-1/a.png",
          thumbnail_r2_key: null,
          width: 1,
          height: 1,
          duration_seconds: null,
          blur_data_url: null,
          stream_uid: null,
          stream_status: null,
          media_lost_at: null,
        },
      },
      {
        id: 101,
        post_id: 2,
        is_cover: false,
        sort_order: 0,
        files: {
          id: 2,
          kind: "image",
          mime_type: "image/png",
          r2_key: "contas/conta-1/draft.png",
          thumbnail_r2_key: null,
          width: 1,
          height: 1,
          duration_seconds: null,
          blur_data_url: null,
          stream_uid: null,
          stream_status: null,
          media_lost_at: null,
        },
      },
    ],
    error: null,
  });
  // Workflow 8 (only the draft) has two open approval etapas: suspended, but must not leak.
  db.queue("workflow_etapas", "select", {
    data: [
      { workflow_id: 8, tipo: "aprovacao_cliente", status: "ativo" },
      { workflow_id: 8, tipo: "aprovacao_cliente", status: "pendente" },
    ],
    error: null,
  });

  const signed: string[] = [];
  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => {
      signed.push(key);
      return `https://signed/${key}`;
    },
    rateLimit: async () => true,
  });
  const body = await readJson(
    await handler(new Request("https://example.test/hub-posts?token=hub-123")),
  );

  assertEquals(
    body.posts.map((p: { id: number }) => p.id),
    [1],
  );
  assertEquals(
    body.postApprovals.map((a: { id: number }) => a.id),
    [10],
  );
  assertEquals(
    body.propertyValues.map((v: { post_id: number }) => v.post_id),
    [1],
  );
  assertEquals(
    body.workflowSelectOptions.map((o: { workflow_id: number }) => o.workflow_id),
    [7],
  );
  assertEquals(body.autoPublishSuspendedWorkflowIds, []);
  assertEquals(signed, ["contas/conta-1/a.png"], "a dropped draft's media is never signed");
});

Deno.test(
  "hub-posts drops a suspended avulso id when the avulso is a never-sent draft",
  async () => {
    const db = createSupabaseQueryMock();
    queueHubPostsBase(db, [
      { ...basePost, id: 1, status: "enviado_cliente", workflow_id: null, workflows: null },
      { ...basePost, id: 2, status: "rascunho", workflow_id: null, workflows: null },
    ]);
    db.queue("instagram_accounts", "select", { data: null, error: null });
    db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
    db.queue("post_status_events", "select", { data: [], error: null });
    db.queue("post_processes", "select", {
      data: [
        { id: 10, post_id: 1 },
        { id: 11, post_id: 2 },
      ],
      error: null,
    });
    db.queue("post_process_steps", "select", {
      data: [
        { process_id: 10, estado: "ativo" },
        { process_id: 10, estado: "pendente" },
        { process_id: 11, estado: "ativo" },
        { process_id: 11, estado: "pendente" },
      ],
      error: null,
    });

    const body = await readJson(
      await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123")),
    );
    assertEquals(body.autoPublishSuspendedPostIds, [1]);
  },
);

Deno.test(
  "hub-posts pages approvals, media, property values and suggestions with a total order",
  async () => {
    const db = createSupabaseQueryMock();
    queueHubPostsBase(db, [{ ...basePost, id: 1, status: "enviado_cliente" }]);
    db.queue(
      "post_approvals",
      "select",
      {
        data: [
          {
            id: 10,
            post_id: 1,
            action: "aprovado",
            comentario: null,
            is_workspace_user: false,
            created_at: "2026-09-01T10:00:00.000Z",
          },
        ],
        error: null,
      },
      {
        data: [
          {
            id: 11,
            post_id: 1,
            action: "correcao",
            comentario: "y",
            is_workspace_user: false,
            created_at: "2026-09-02T10:00:00.000Z",
          },
        ],
        error: null,
      },
    );

    const body = await readJson(
      await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123")),
    );

    assertEquals(
      body.postApprovals.map((a: { id: number }) => a.id),
      [10, 11],
    );
    // Unqueued tables answer [] on the first page, which already ends fetchAllRows (one call);
    // what matters for them is .range() and a total order ending in id.
    for (const table of [
      "post_approvals",
      "post_file_links",
      "post_property_values",
      "post_edit_suggestions",
    ]) {
      const calls = db.calls.filter((c) => c.table === table);
      assert(calls.length >= 1, `${table} must be queried`);
      assert(
        calls.every((c) => c.modifiers.some((m) => m.method === "range")),
        `${table} must use .range()`,
      );
      const orders = calls[0].modifiers.filter((m) => m.method === "order").map((m) => m.args[0]);
      assertEquals(orders[orders.length - 1], "id", `${table} order must end in id`);
    }
    assertEquals(
      db.calls.filter((c) => c.table === "post_approvals").length,
      3,
      "two queued pages, then the empty page that ends the loop",
    );
  },
);

Deno.test("hub-posts keeps going with [] when a paged lookup errors", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [{ ...basePost, id: 1, status: "enviado_cliente" }]);
  db.queue("post_approvals", "select", { data: null, error: { message: "boom" } });

  const response = await hubPostsHandlerFor(db)(
    new Request("https://example.test/hub-posts?token=hub-123"),
  );
  const body = await readJson(response);
  assertEquals(response.status, 200);
  assertEquals(body.postApprovals, []);
  assertEquals(body.posts.length, 1);
});

const CUTOFF = "2026-01-17T00:00:00.000Z";
const orArgs = (db: ReturnType<typeof createSupabaseQueryMock>, nth = 0) =>
  db.calls
    .filter((c) => c.table === "workflow_posts")
    [nth].modifiers.filter((m) => m.method === "or")
    .map((m) => m.args[0]);

Deno.test(
  "hub-posts shell: bounded filter, older check after the posts query, cursor when older exist",
  async () => {
    const db = createSupabaseQueryMock();
    queueHubPostsBase(db, [{ ...basePost, id: 1, status: "enviado_cliente" }]);
    db.queue("workflow_posts", "select", { data: [{ id: 77 }], error: null }); // older check
    const body = await readJson(
      await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123")),
    );

    assertEquals(orArgs(db), [
      `status.neq.postado,published_at.gte.${CUTOFF},scheduled_at.gte.${CUTOFF}`,
    ]);
    const older = db.calls.filter((c) => c.table === "workflow_posts")[1];
    assert(
      older.modifiers.some(
        (m) => m.method === "eq" && m.args[0] === "status" && m.args[1] === "postado",
      ),
    );
    assert(
      older.modifiers.some(
        (m) => m.method === "lt" && m.args[0] === "published_at" && m.args[1] === CUTOFF,
      ),
    );
    assert(older.modifiers.some((m) => m.method === "limit" && m.args[0] === 1));
    assert(!older.modifiers.some((m) => m.method === "maybeSingle" || m.method === "single"));
    assertEquals(body.olderCursor, `${CUTOFF}|0`);
    assertEquals(body.historyCutoff, CUTOFF);
    assertEquals("nextCursor" in body, false);
  },
);

Deno.test(
  "hub-posts shell: no older posts means null cursor (an unqueued older check returns [])",
  async () => {
    const db = createSupabaseQueryMock();
    queueHubPostsBase(db, [{ ...basePost, id: 1, status: "enviado_cliente" }]);
    const body = await readJson(
      await hubPostsHandlerFor(db)(new Request("https://example.test/hub-posts?token=hub-123")),
    );
    assertEquals(body.olderCursor, null);
    assertEquals(body.historyCutoff, null);
  },
);

Deno.test(
  "hub-posts history: postado older than the cursor, 30 per page, cursor verbatim",
  async () => {
    const ts = "2026-01-10T10:00:00.123456+00:00";
    const rows = Array.from({ length: 31 }, (_, i) => ({
      ...basePost,
      id: 500 - i,
      status: "postado",
      published_at: `2026-01-0${(i % 9) + 1}T10:00:00.12345${i % 10}+00:00`,
    }));
    const db = createSupabaseQueryMock();
    queueHubPostsBase(db, rows);
    const before = encodeURIComponent(`${ts}|900`);
    const body = await readJson(
      await hubPostsHandlerFor(db)(
        new Request(`https://example.test/hub-posts?token=hub-123&before=${before}`),
      ),
    );

    const call = db.calls.filter((c) => c.table === "workflow_posts")[0];
    assertEquals(orArgs(db), [`published_at.lt.${ts},and(published_at.eq.${ts},id.lt.900)`]);
    assert(
      call.modifiers.some(
        (m) => m.method === "eq" && m.args[0] === "status" && m.args[1] === "postado",
      ),
    );
    assert(call.modifiers.some((m) => m.method === "limit" && m.args[0] === 31));
    assertEquals(
      call.modifiers.filter((m) => m.method === "order").map((m) => m.args[0]),
      ["published_at", "id"],
    );
    assertEquals(body.posts.length, 30);
    assertEquals(body.nextCursor, `${rows[29].published_at}|${rows[29].id}`);
    assertEquals(
      db.calls.filter((c) => c.table === "workflow_posts").length,
      1,
      "no older check in history mode",
    );
    assertEquals("olderCursor" in body, false);
  },
);

Deno.test("hub-posts history: last page has nextCursor null", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [
    { ...basePost, id: 3, status: "postado", published_at: "2026-01-01T10:00:00+00:00" },
  ]);
  const before = encodeURIComponent("2026-01-17T00:00:00.000Z|0");
  const body = await readJson(
    await hubPostsHandlerFor(db)(
      new Request(`https://example.test/hub-posts?token=hub-123&before=${before}`),
    ),
  );
  assertEquals(body.posts.length, 1);
  assertEquals(body.nextCursor, null);
});

Deno.test("hub-posts range: postado by scheduled_at in [from, to)", async () => {
  const db = createSupabaseQueryMock();
  // Published 60 days after its scheduled date: still in its scheduled month.
  queueHubPostsBase(db, [
    {
      ...basePost,
      id: 4,
      status: "postado",
      scheduled_at: "2025-11-10T12:00:00.000Z",
      published_at: "2026-01-09T12:00:00+00:00",
    },
  ]);
  const url =
    "https://example.test/hub-posts?token=hub-123&from=2025-11-01T03:00:00.000Z&to=2025-12-01T03:00:00.000Z";
  const body = await readJson(await hubPostsHandlerFor(db)(new Request(url)));

  const call = db.calls.filter((c) => c.table === "workflow_posts")[0];
  assert(
    call.modifiers.some(
      (m) =>
        m.method === "gte" &&
        m.args[0] === "scheduled_at" &&
        m.args[1] === "2025-11-01T03:00:00.000Z",
    ),
  );
  assert(
    call.modifiers.some(
      (m) =>
        m.method === "lt" &&
        m.args[0] === "scheduled_at" &&
        m.args[1] === "2025-12-01T03:00:00.000Z",
    ),
  );
  assert(
    call.modifiers.some(
      (m) => m.method === "eq" && m.args[0] === "status" && m.args[1] === "postado",
    ),
  );
  assertEquals(
    body.posts.map((p: { id: number }) => p.id),
    [4],
  );
  assertEquals("olderCursor" in body || "nextCursor" in body, false);
});

Deno.test("hub-posts post mode: returns a visible post, scoped to the token's client", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [{ ...basePost, id: 5061, status: "postado" }]);
  const body = await readJson(
    await hubPostsHandlerFor(db)(
      new Request("https://example.test/hub-posts?token=hub-123&post_id=5061"),
    ),
  );
  const call = db.calls.filter((c) => c.table === "workflow_posts")[0];
  assert(call.modifiers.some((m) => m.method === "eq" && m.args[0] === "id" && m.args[1] === 5061));
  assert(
    call.modifiers.some((m) => m.method === "eq" && m.args[0] === "cliente_id" && m.args[1] === 14),
  );
  assert(
    call.modifiers.some(
      (m) => m.method === "eq" && m.args[0] === "conta_id" && m.args[1] === "conta-1",
    ),
  );
  assertEquals(
    body.posts.map((p: { id: number }) => p.id),
    [5061],
  );
});

Deno.test("hub-posts post mode: an em-produção post comes back", async () => {
  const db = createSupabaseQueryMock();
  queueHubPostsBase(db, [{ ...basePost, id: 9, status: "rascunho" }]);
  db.queue("post_status_events", "select", {
    data: [
      {
        id: 1,
        post_id: 9,
        from_status: "aprovado_interno",
        to_status: "enviado_cliente",
        created_at: "2026-03-01T10:00:00.000Z",
      },
      {
        id: 2,
        post_id: 9,
        from_status: "correcao_cliente",
        to_status: "rascunho",
        created_at: "2026-03-02T10:00:00.000Z",
      },
    ],
    error: null,
  });
  const response = await hubPostsHandlerFor(db)(
    new Request("https://example.test/hub-posts?token=hub-123&post_id=9"),
  );
  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).posts[0].em_producao, "correcao");
});

Deno.test(
  "hub-posts post mode: a never-sent draft, or a post outside the client, is 404",
  async () => {
    const draftDb = createSupabaseQueryMock();
    queueHubPostsBase(draftDb, [{ ...basePost, id: 9, status: "rascunho" }]);
    const draft = await hubPostsHandlerFor(draftDb)(
      new Request("https://example.test/hub-posts?token=hub-123&post_id=9"),
    );
    assertEquals(draft.status, 404);
    assertEquals(await readJson(draft), { error: "Post não encontrado." });

    const otherDb = createSupabaseQueryMock();
    queueHubPostsBase(otherDb, []); // the conta/cliente filter matched nothing
    const other = await hubPostsHandlerFor(otherDb)(
      new Request("https://example.test/hub-posts?token=hub-123&post_id=1234"),
    );
    assertEquals(other.status, 404);
  },
);

Deno.test(
  "hub-posts rejects malformed or combined modes with 400 before reading posts",
  async () => {
    for (const qs of [
      "before=2026-01-01T00:00:00Z,status.neq.x|1",
      "post_id=abc",
      "post_id=1&before=2026-01-17T00:00:00.000Z|0",
      "from=2026-01-01T00:00:00.000Z&to=2026-03-01T00:00:00.000Z",
    ]) {
      const db = createSupabaseQueryMock();
      queueHubPostsBase(db, []);
      const response = await hubPostsHandlerFor(db)(
        new Request(`https://example.test/hub-posts?token=hub-123&${qs.replace("|", "%7C")}`),
      );
      assertEquals(response.status, 400, qs);
      assertEquals(await readJson(response), { error: "Parâmetros inválidos." });
      assertEquals(
        db.calls.some((c) => c.table === "workflow_posts"),
        false,
        qs,
      );
    }
  },
);

Deno.test("hub-posts rejects missing tokens", async () => {
  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts"));
  assertEquals(response.status, 400);
});

function hubPostsPatchHandler(db: ReturnType<typeof createSupabaseQueryMock>) {
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  return createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
}

function patchRequest(updates: unknown) {
  return new Request("https://example.test/hub-posts", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "hub-123", updates }),
  });
}

Deno.test("hub-posts PATCH rejects a malformed updates payload before calling the RPC", async () => {
  const db = createSupabaseQueryMock();
  const handler = hubPostsPatchHandler(db);

  const response = await handler(patchRequest([{ post_id: "not-a-number", scheduled_at: null }]));

  assertEquals(response.status, 400);
  assert(
    !db.calls.some((c: { table: string }) => c.table === "rpc:hub_reorder_post_schedules"),
    "RPC must not run for a malformed payload",
  );
});

Deno.test("hub-posts PATCH maps an RPC ownership error to 403", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("hub_reorder_post_schedules", {
    data: null,
    error: { message: "FORBIDDEN: post outside token scope" },
  });
  const handler = hubPostsPatchHandler(db);

  const response = await handler(patchRequest([{ post_id: 1, scheduled_at: "2026-05-01T10:00:00Z" }]));

  assertEquals(response.status, 403);
});

Deno.test("hub-posts PATCH maps an RPC lock error to 409 with the locked ids", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("hub_reorder_post_schedules", {
    data: null,
    error: { message: "LOCKED: forbidden status: {5,7}" },
  });
  const handler = hubPostsPatchHandler(db);

  const response = await handler(
    patchRequest([
      { post_id: 5, scheduled_at: null },
      { post_id: 7, scheduled_at: null },
    ]),
  );
  const body = await readJson(response);

  assertEquals(response.status, 409);
  assertEquals(body.locked_post_ids, [5, 7]);
});

Deno.test("hub-posts PATCH maps an RPC validation error to 400", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("hub_reorder_post_schedules", {
    data: null,
    error: { message: "BAD_REQUEST: agendado needs a future date" },
  });
  const handler = hubPostsPatchHandler(db);

  const response = await handler(patchRequest([{ post_id: 5, scheduled_at: "2020-01-01T00:00:00Z" }]));

  assertEquals(response.status, 400);
});

Deno.test("hub-posts PATCH swaps dates through the RPC scoped to the token's client/account", async () => {
  const db = createSupabaseQueryMock();
  db.queueRpc("hub_reorder_post_schedules", { data: { ok: true, updated: 2 }, error: null });
  const handler = hubPostsPatchHandler(db);

  const updates = [
    { post_id: 5, scheduled_at: "2026-05-02T10:00:00Z" },
    { post_id: 7, scheduled_at: "2026-05-01T10:00:00Z" },
  ];
  const response = await handler(patchRequest(updates));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.updated, 2);
  const rpcCall = db.calls.find(
    (c: { table: string }) => c.table === "rpc:hub_reorder_post_schedules",
  );
  assert(rpcCall, "reorder RPC should be called");
  assertEquals(rpcCall.payload, {
    p_cliente_id: 14,
    p_conta_id: "conta-1",
    p_updates: updates,
  });
});

Deno.test("hub-approve stores an approval for a valid client post", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("post_approvals", "insert", { data: null, error: null });
  db.queue("workflow_posts", "update", { data: null, error: null });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).ok, true);

  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:create_post_approval_notification");
  assert(rpcCall, "notification RPC should be called");
  assertEquals(rpcCall.payload, { p_post_id: 99, p_action: "aprovado", p_comentario: null });
});

Deno.test("hub-approve answers 404 for a pending post of an archived flow", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: {
      id: 99, workflow_id: 7, status: "enviado_cliente", cliente_id: 14, conta_id: "conta-1",
      workflows: { status: "arquivado" },
    },
    error: null,
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 404);
  assert(!db.calls.some((c: { table: string }) => c.table === "rpc:create_post_approval_notification"));
  assert(!db.calls.some((c: { table: string; op?: string }) => c.table === "post_approvals"));
});

Deno.test("hub-approve calls notification RPC with comentario for corrections", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("post_approvals", "insert", { data: null, error: null });
  db.queue("workflow_posts", "update", { data: null, error: null });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", comentario: "Trocar imagem", motivo: "midia" }),
  }));

  assertEquals(response.status, 200);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:create_post_approval_notification");
  assert(rpcCall, "notification RPC should be called for corrections");
  assertEquals(rpcCall.payload, { p_post_id: 99, p_action: "correcao", p_comentario: "Trocar imagem" });
  const approvalRpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(approvalRpc, "record_client_approval_with_notes should be called");
  assertEquals((approvalRpc.payload as { p_motivo: unknown }).p_motivo, "midia");
});

Deno.test("hub-approve rejects invalid approval actions", async () => {
  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "deletar" }),
  }));

  assertEquals(response.status, 400);
});

// validateForScheduling internals (fed through the same queue, in call order):
// workflow_posts → post_file_links → instagram_accounts (by the post's own
// cliente_id — no workflow join). An empty encrypted_access_token skips the
// decrypt step, so no crypto env is needed.
function queueValidateForScheduling(
  db: ReturnType<typeof createSupabaseQueryMock>,
  post: Record<string, unknown>,
) {
  db.queue("workflow_posts", "select", { data: post, error: null });
  db.queue("post_file_links", "select", {
    data: [{
      sort_order: 0,
      files: {
        id: 2,
        kind: "image",
        mime_type: "image/jpeg",
        size_bytes: 1000,
        width: 1080,
        height: 1080,
        duration_seconds: null,
        r2_key: "img/2.jpg",
      },
    }],
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: {
      encrypted_access_token: "",
      instagram_user_id: "ig-1",
      token_expires_at: null,
      authorization_status: "connected",
    },
    error: null,
  });
}

function hubApproveDbForPost(status = "enviado_cliente") {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  return db;
}

function hubApproveHandlerFor(db: ReturnType<typeof createSupabaseQueryMock>) {
  return createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
}

Deno.test("hub-approve accepts a correcao without motivo and sends p_motivo: null", async () => {
  const db = hubApproveDbForPost();
  db.queue("workflow_posts", "update", { data: null, error: null });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", comentario: "Trocar imagem" }),
  }));
  assertEquals(response.status, 200);
  const approvalRpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(approvalRpc, "record_client_approval_with_notes should be called");
  assertEquals((approvalRpc.payload as { p_motivo: unknown }).p_motivo, null);
});

Deno.test("hub-approve accepts a correcao with no comentario and sends p_comentario: null", async () => {
  const db = hubApproveDbForPost();
  db.queue("workflow_posts", "update", { data: null, error: null });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", motivo: "midia" }),
  }));
  assertEquals(response.status, 200);
  const approvalRpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(approvalRpc, "record_client_approval_with_notes should be called");
  assertEquals((approvalRpc.payload as { p_comentario: unknown }).p_comentario, null);
  const notif = db.calls.find((c: { table: string }) => c.table === "rpc:create_post_approval_notification");
  assert(notif);
  assertEquals((notif.payload as { p_comentario: unknown }).p_comentario, null);
});

Deno.test("hub-approve rejects a correcao whose motivo is outside the four allowed values", async () => {
  const db = hubApproveDbForPost();
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", comentario: "x", motivo: "preco" }),
  }));
  assertEquals(response.status, 400);
});

Deno.test("hub-approve rejects a correcao comentario longer than 4000 characters", async () => {
  const db = hubApproveDbForPost();
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", comentario: "a".repeat(4001), motivo: "midia" }),
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Comentário muito longo.");
  assert(!db.calls.some((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes"));
});

Deno.test("hub-approve rejects an aprovado comentario longer than 4000 characters", async () => {
  const db = hubApproveDbForPost();
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado", comentario: "a".repeat(4001) }),
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Comentário muito longo.");
  assert(!db.calls.some((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes"));
});

Deno.test("hub-approve trims an aprovado comentario and nulls a blank one", async () => {
  for (const [input, expected] of [["  ótimo  ", "ótimo"], ["   ", null]] as const) {
    const db = hubApproveDbForPost();
    db.queue("workflow_posts", "update", { data: null, error: null });
    const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
      method: "POST",
      body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado", comentario: input }),
    }));
    assertEquals(response.status, 200);
    const rpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
    assert(rpc);
    assertEquals((rpc.payload as { p_comentario: unknown }).p_comentario, expected);
  }
});

Deno.test("hub-approve sends p_motivo: null for an approval", async () => {
  const db = hubApproveDbForPost();
  db.queue("workflow_posts", "update", { data: null, error: null });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado", motivo: "legenda" }),
  }));
  assertEquals(response.status, 200);
  const approvalRpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(approvalRpc);
  assertEquals((approvalRpc.payload as { p_motivo: unknown }).p_motivo, null);
});

Deno.test("hub-approve rejects an empty or whitespace-only mensagem with 400", async () => {
  for (const comentario of [undefined, "", "   \n"]) {
    const db = hubApproveDbForPost("aprovado_cliente");
    const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
      method: "POST",
      body: JSON.stringify({ token: "hub-123", post_id: 99, action: "mensagem", comentario }),
    }));
    assertEquals(response.status, 400);
    assertEquals((await readJson(response)).error, "Escreva um comentário.");
    assert(!db.calls.some((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "insert"));
  }
});

Deno.test("hub-approve rejects a mensagem longer than 4000 characters", async () => {
  const db = hubApproveDbForPost("aprovado_cliente");
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "mensagem", comentario: "a".repeat(4001) }),
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Comentário muito longo.");
});

Deno.test("hub-approve stores a trimmed mensagem in any client-visible status and notifies with the trimmed text", async () => {
  const db = hubApproveDbForPost("postado");
  db.queue("post_approvals", "insert", { data: null, error: null });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "mensagem", comentario: "  Ficou ótimo!  " }),
  }));
  assertEquals(response.status, 200);
  const insert = db.calls.find((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "insert");
  assert(insert);
  assertEquals(insert.payload, {
    post_id: 99, token: "hub-123", action: "mensagem", comentario: "Ficou ótimo!", is_workspace_user: false,
    hub_person_id: null, hub_person_nome: null,
  });
  const notif = db.calls.find((c: { table: string }) => c.table === "rpc:create_post_approval_notification");
  assert(notif);
  assertEquals(notif.payload, { p_post_id: 99, p_action: "mensagem", p_comentario: "Ficou ótimo!" });
});

Deno.test("hub-approve returns a generic message when the mensagem insert fails", async () => {
  const db = hubApproveDbForPost("aprovado_cliente");
  db.queue("post_approvals", "insert", { data: null, error: { message: "duplicate key value violates unique constraint" } });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "mensagem", comentario: "oi" }),
  }));
  assertEquals(response.status, 500);
  assertEquals((await readJson(response)).error, "Erro ao registrar comentário.");
});

// ── Client login: who acted (hub_person_id / hub_person_nome) ──────────────
const HUB_PERSON = { id: "8d1b7c2e-0000-4000-8000-000000000001", nome: "Marina Souza", email: "marina@cliente.test" };

function hubApproveRequest(body: Record<string, unknown>) {
  return new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, ...body }),
  });
}

Deno.test("hub-approve passes the logged-in person to record_client_approval_with_notes", async () => {
  const db = hubApproveDbForPost();
  db.queueRpc("hub_access_context", { data: { require_login: true, person: HUB_PERSON }, error: null });
  const response = await hubApproveHandlerFor(db)(hubApproveRequest({ action: "aprovado" }));
  assertEquals(response.status, 200);
  const approvalRpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(approvalRpc);
  const payload = approvalRpc.payload as Record<string, unknown>;
  assertEquals(payload.p_hub_person_id, HUB_PERSON.id);
  assertEquals(payload.p_hub_person_nome, HUB_PERSON.nome);
  assert(!JSON.stringify(payload).includes(HUB_PERSON.email), "the person's email never reaches the RPC");
});

Deno.test("hub-approve stores the logged-in person on a mensagem insert", async () => {
  const db = hubApproveDbForPost("postado");
  db.queueRpc("hub_access_context", { data: { require_login: false, person: HUB_PERSON }, error: null });
  db.queue("post_approvals", "insert", { data: null, error: null });
  const response = await hubApproveHandlerFor(db)(hubApproveRequest({ action: "mensagem", comentario: "Amei" }));
  assertEquals(response.status, 200);
  const insert = db.calls.find((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "insert");
  assert(insert);
  const payload = insert.payload as Record<string, unknown>;
  assertEquals(payload.hub_person_id, HUB_PERSON.id);
  assertEquals(payload.hub_person_nome, HUB_PERSON.nome);
  assert(!JSON.stringify(payload).includes(HUB_PERSON.email), "the person's email is never stored");
});

Deno.test("hub-approve with no person sends null attribution to the RPC and the insert", async () => {
  const db = hubApproveDbForPost();
  const response = await hubApproveHandlerFor(db)(hubApproveRequest({ action: "aprovado" }));
  assertEquals(response.status, 200);
  const approvalRpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(approvalRpc);
  const rpcPayload = approvalRpc.payload as Record<string, unknown>;
  assertEquals(rpcPayload.p_hub_person_id, null);
  assertEquals(rpcPayload.p_hub_person_nome, null);

  const db2 = hubApproveDbForPost("postado");
  db2.queue("post_approvals", "insert", { data: null, error: null });
  const response2 = await hubApproveHandlerFor(db2)(hubApproveRequest({ action: "mensagem", comentario: "oi" }));
  assertEquals(response2.status, 200);
  const insert = db2.calls.find((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "insert");
  assert(insert);
  const insertPayload = insert.payload as Record<string, unknown>;
  assertEquals(insertPayload.hub_person_id, null);
  assertEquals(insertPayload.hub_person_nome, null);
});

Deno.test("hub-approve answers 401 login_required for a gated client and writes nothing", async () => {
  for (const action of ["aprovado", "mensagem"]) {
    const db = hubApproveDbForPost("postado");
    db.queueRpc("hub_access_context", { data: { require_login: true, person: null }, error: null });
    const response = await hubApproveHandlerFor(db)(hubApproveRequest({ action, comentario: "oi" }));
    assertEquals(response.status, 401, action);
    const body = await readJson(response);
    assertEquals(body.code, "login_required");
    assert(!db.calls.some((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "insert"));
    assert(!db.calls.some((c: { table: string }) => c.table === "workflow_posts"), "post is never read before access");
    assert(!db.calls.some((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes"));
  }
});

Deno.test("hub-approve rejects a mensagem on a post the client has not received yet and never inserts", async () => {
  for (const status of ["rascunho", "revisao_interna", "aprovado_interno"]) {
    const db = hubApproveDbForPost(status);
    const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
      method: "POST",
      body: JSON.stringify({ token: "hub-123", post_id: 99, action: "mensagem", comentario: "Posso ver esse post?" }),
    }));
    assertEquals(response.status, 400, `status ${status}`);
    assertEquals((await readJson(response)).error, "Post ainda não foi enviado para o cliente.");
    assert(!db.calls.some((c: { table: string; operation: string }) => c.table === "post_approvals" && c.operation === "insert"));
    assert(!db.calls.some((c: { table: string }) => c.table === "rpc:create_post_approval_notification"));
  }
});

Deno.test("hub-approve auto-schedules an approved express post despite the missing date", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: true, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // The queued scheduled_at: null passing validation proves skipDateCheck was applied.
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).scheduled, true);

  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assert(rpcCall, "status change RPC should be called");
  assertEquals(rpcCall.payload, {
    p_post_id: 99,
    p_new_status: "agendado",
    p_source: "system",
    p_fields: { scheduled_at: now() },
  });
});

Deno.test("hub-approve reports scheduled: false when the status RPC fails", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: true, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
  });
  db.queueRpc("record_post_status_change", { data: null, error: { message: "db offline" } });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  // The approval itself still succeeds; only the auto-publish must not be
  // reported as scheduled when the transition never happened.
  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.scheduled, false);
});

Deno.test("hub-approve does not schedule an approved express post when auto-publish is off", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: true, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).scheduled, false);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assertEquals(rpcCall, undefined);
});

Deno.test("hub-approve still skips auto-publish for a non-express post without a date", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // Non-express keeps the date check: a null scheduled_at fails validation.
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).scheduled, false);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assertEquals(rpcCall, undefined);
});

Deno.test("hub-approve approves an avulso post (workflow_id null) via cliente_id/conta_id authz and auto-publishes it", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: null, status: "enviado_cliente", is_express: true, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // No active process: this is the only branch that runs in production today
  // (phase 2 writes no post_processes rows yet), so it must be exercised
  // explicitly rather than falling through the mock's unqueued-select default.
  db.queue("post_processes", "select", { data: null, error: null });
  // Same skipDateCheck express fixture as the attached-post case above; an avulso
  // post has no workflow_id but authorizes and auto-publishes identically.
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: null,
    cliente_id: 14,
    tipo: "feed",
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).scheduled, true);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assert(rpcCall, "status change RPC should be called for an avulso post too");
});

// --- Auto-publish per destination (Post Express TikTok, spec 2026-12-09 "Approval mode") ---

function tiktokApproveDb(platform: string, isExpress = true) {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: isExpress, platform, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  return db;
}

type TikTokValidateCall = { postId: number; opts: { skipDateCheck?: boolean } | undefined };

function tiktokApproveHandler(
  db: ReturnType<typeof createSupabaseQueryMock>,
  opts: {
    validate?: () => Promise<{ ok: boolean; errors: string[] }>;
    features?: Record<string, boolean>;
    planFeature?: (feature: string) => Promise<boolean>;
  } = {},
) {
  const validateCalls: TikTokValidateCall[] = [];
  const featureCalls: { contaId: string; feature: string }[] = [];
  const features = opts.features ?? { feature_post_scheduling: true, feature_tiktok: true };
  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
    validateTikTok: (async (_db: unknown, postId: number, validateOpts?: { skipDateCheck?: boolean }) => {
      validateCalls.push({ postId, opts: validateOpts });
      return opts.validate ? await opts.validate() : { ok: true, errors: [] };
    }) as never,
    planFeature: async (_db, contaId, feature) => {
      featureCalls.push({ contaId, feature });
      return opts.planFeature ? await opts.planFeature(feature) : features[feature] === true;
    },
  });
  return { handler, validateCalls, featureCalls };
}

function approveRequest() {
  return new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  });
}

function statusRpc(db: ReturnType<typeof createSupabaseQueryMock>) {
  return db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
}

Deno.test("hub-approve auto-publish schedules a TikTok-only Express post", async () => {
  const db = tiktokApproveDb("tiktok");
  const { handler, validateCalls, featureCalls } = tiktokApproveHandler(db);

  const response = await handler(approveRequest());

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, scheduled: true });
  assertEquals(validateCalls, [{ postId: 99, opts: { skipDateCheck: true } }]);
  assertEquals(featureCalls, [
    { contaId: "conta-1", feature: "feature_post_scheduling" },
    { contaId: "conta-1", feature: "feature_tiktok" },
  ]);
  const rpcCall = statusRpc(db);
  assert(rpcCall, "status change RPC should be called");
  assertEquals(rpcCall.payload, {
    p_post_id: 99,
    p_new_status: "agendado",
    p_source: "system",
    p_fields: { scheduled_at: now() },
  });
});

Deno.test("hub-approve TikTok-only post never runs the Instagram validator", async () => {
  const db = tiktokApproveDb("tiktok");
  const { handler } = tiktokApproveHandler(db);

  const response = await handler(approveRequest());

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).scheduled, true);
  // validateForScheduling would re-read the post, then post_file_links and instagram_accounts.
  assertEquals(db.calls.filter((c: { table: string }) => c.table === "workflow_posts").length, 1);
  assert(!db.calls.some((c: { table: string }) => c.table === "post_file_links"), "no Instagram media read");
  assert(!db.calls.some((c: { table: string }) => c.table === "instagram_accounts"), "no Instagram account read");
  assert(!db.calls.some((c: { table: string }) => c.table === "workflow_posts" && c.operation === "update"), "no collaborator write");
});

Deno.test("hub-approve TikTok-only regular post validates TikTok with its date check", async () => {
  const db = tiktokApproveDb("tiktok", false);
  const { handler, validateCalls } = tiktokApproveHandler(db);

  const response = await handler(approveRequest());

  assertEquals((await readJson(response)).scheduled, true);
  assertEquals(validateCalls, [{ postId: 99, opts: undefined }]);
  assertEquals(statusRpc(db)?.payload, { p_post_id: 99, p_new_status: "agendado", p_source: "system" });
});

Deno.test("hub-approve auto-publish schedules a both post when Instagram and TikTok pass", async () => {
  const db = tiktokApproveDb("both");
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
    platform: "both",
  });
  const { handler, validateCalls } = tiktokApproveHandler(db);

  const response = await handler(approveRequest());

  assertEquals((await readJson(response)).scheduled, true);
  assertEquals(validateCalls.length, 1);
  assert(db.calls.some((c: { table: string }) => c.table === "post_file_links"), "Instagram validator ran");
  assert(statusRpc(db), "status change RPC should be called");
});

Deno.test("hub-approve both post with incomplete TikTok settings does not schedule", async () => {
  const db = tiktokApproveDb("both");
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
    platform: "both",
  });
  const { handler, validateCalls } = tiktokApproveHandler(db, {
    validate: async () => ({ ok: false, errors: ["x"] }),
  });

  const response = await handler(approveRequest());

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, scheduled: false });
  assertEquals(validateCalls.length, 1);
  assertEquals(statusRpc(db), undefined);
});

Deno.test("hub-approve both post failing Instagram never checks TikTok", async () => {
  // Non-express without a date: the Instagram date check fails.
  const db = tiktokApproveDb("both", false);
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: null,
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
    platform: "both",
  });
  const { handler, validateCalls, featureCalls } = tiktokApproveHandler(db);

  const response = await handler(approveRequest());

  assertEquals((await readJson(response)).scheduled, false);
  assertEquals(validateCalls, []);
  assertEquals(featureCalls, []);
  assertEquals(statusRpc(db), undefined);
});

Deno.test("hub-approve TikTok post without feature_tiktok does not schedule", async () => {
  const db = tiktokApproveDb("tiktok");
  const { handler, validateCalls } = tiktokApproveHandler(db, {
    features: { feature_post_scheduling: true, feature_tiktok: false },
  });

  const response = await handler(approveRequest());

  assertEquals(response.status, 200);
  assertEquals(await readJson(response), { ok: true, scheduled: false });
  assertEquals(validateCalls, []);
  assertEquals(statusRpc(db), undefined);
});

Deno.test("hub-approve TikTok post without feature_post_scheduling does not schedule", async () => {
  const db = tiktokApproveDb("tiktok");
  const { handler, validateCalls } = tiktokApproveHandler(db, {
    features: { feature_post_scheduling: false, feature_tiktok: true },
  });

  const response = await handler(approveRequest());

  assertEquals((await readJson(response)).scheduled, false);
  assertEquals(validateCalls, []);
  assertEquals(statusRpc(db), undefined);
});

Deno.test("hub-approve keeps the approval when a TikTok check throws", async () => {
  for (const failing of ["planFeature", "validateTikTok"] as const) {
    const db = tiktokApproveDb("tiktok");
    const { handler } = tiktokApproveHandler(db, {
      planFeature: failing === "planFeature" ? async () => { throw new Error("rpc down: secret detail"); } : undefined,
      validate: failing === "validateTikTok" ? async () => { throw new Error("read failed: secret detail"); } : undefined,
    });
    const errors: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => { errors.push(args); };
    let response: Response;
    try {
      response = await handler(approveRequest());
    } finally {
      console.error = originalError;
    }

    assertEquals(response.status, 200, failing);
    const text = await response.text();
    assertEquals(JSON.parse(text), { ok: true, scheduled: false }, failing);
    assert(!text.includes("secret detail"), `${failing}: raw error must not reach the client`);
    assertEquals(statusRpc(db), undefined, failing);
    assert(
      errors.some((args) => args[0] === "[hub-approve] tiktok auto-publish check failed:"),
      `${failing}: logged with the fixed prefix`,
    );
  }
});

Deno.test("hub-approve wires the plan-feature RPC by default for TikTok", async () => {
  const db = tiktokApproveDb("tiktok");
  // No validateTikTok/planFeature injected: the production defaults run. The unqueued
  // effective_plan_feature rpc answers null, which effectivePlanFeature reads as off.
  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(approveRequest());

  assertEquals(await readJson(response), { ok: true, scheduled: false });
  // Hub access already asks effective_plan_feature for feature_hub_portal; match the TikTok gate.
  const featureCalls = db.calls
    .filter((c: { table: string }) => c.table === "rpc:effective_plan_feature")
    .map((c: { payload?: unknown }) => c.payload);
  assert(
    featureCalls.some((p) => JSON.stringify(p) === JSON.stringify({ ws_id: "conta-1", feature_key: "feature_post_scheduling" })),
    "the default planFeature calls effective_plan_feature on the post's workspace",
  );
  assertEquals(statusRpc(db), undefined);
});

Deno.test("hub-approve never auto-schedules a post with no Instagram or TikTok destination", async () => {
  const db = tiktokApproveDb("other");
  const { handler, validateCalls, featureCalls } = tiktokApproveHandler(db);

  const response = await handler(approveRequest());

  assertEquals((await readJson(response)).scheduled, false);
  assertEquals(validateCalls, []);
  assertEquals(featureCalls, []);
  assert(!db.calls.some((c: { table: string }) => c.table === "post_file_links"), "no Instagram validator");
  assertEquals(statusRpc(db), undefined);
});

Deno.test("hub-approve does not auto-schedule while a later client-approval etapa is still open", async () => {
  const db = createSupabaseQueryMock();
  // Ownership is cliente_id/conta_id (matching the post), not a workflows lookup:
  // isFinalApprovalCycle queries workflow_etapas directly by workflow_id.
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // Dual-approval fluxo mid-first-cycle: the copy-approval etapa is active and the
  // design-approval etapa still lies ahead.
  db.queue("workflow_etapas", "select", {
    data: [
      { tipo: "padrao", status: "concluido" },
      { tipo: "aprovacao_cliente", status: "ativo" },
      { tipo: "padrao", status: "pendente" },
      { tipo: "aprovacao_cliente", status: "pendente" },
    ],
    error: null,
  });
  // A fully schedulable post: without the etapa guard, validation passes and the
  // post would be wrongly scheduled on this first approval.
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: "2030-01-01T10:00:00.000Z",
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.scheduled, false);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assertEquals(rpcCall, undefined);
});

Deno.test("hub-approve auto-schedules on the final client-approval etapa of a dual-approval fluxo", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // Second cycle: the copy-approval etapa is done; only the design-approval etapa
  // remains open. The legacy null-tipo row must not count as an approval etapa.
  db.queue("workflow_etapas", "select", {
    data: [
      { tipo: "aprovacao_cliente", status: "concluido" },
      { tipo: null, status: "concluido" },
      { tipo: "aprovacao_cliente", status: "ativo" },
    ],
    error: null,
  });
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: "2030-01-01T10:00:00.000Z",
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).scheduled, true);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assert(rpcCall, "status change RPC should be called on the final approval");
  assertEquals(rpcCall.payload, {
    p_post_id: 99,
    p_new_status: "agendado",
    p_source: "system",
  });
});

Deno.test("hub-approve fails closed when the etapa lookup errors: approval stands, no auto-schedule", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // A failed lookup must not read as "zero open approval etapas": that would
  // auto-schedule mid dual-approval, the exact outcome the guard prevents.
  db.queue("workflow_etapas", "select", { data: null, error: { message: "db offline" } });
  // Schedulable post: proves the skip comes from the failed lookup, not validation.
  queueValidateForScheduling(db, {
    id: 99,
    scheduled_at: "2030-01-01T10:00:00.000Z",
    ig_caption: "legenda",
    workflow_id: 7,
    cliente_id: 14,
    tipo: "feed",
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));

  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.scheduled, false);
  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change");
  assertEquals(rpcCall, undefined);
});

Deno.test("hub-posts suspends every workflow when the etapa lookup errors", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  // workflowIds is now derived post-hoc from the returned posts (the restructured
  // single-query select), not from a separate workflows-table prefetch: the posts
  // below must actually carry workflow_id 7 / 8 for the suspend check to run.
  db.queue("workflow_posts", "select", {
    data: [
      { id: 1, status: "enviado_cliente", workflow_id: 7, workflows: null },
      { id: 2, status: "enviado_cliente", workflow_id: 8, workflows: null },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // Without the etapa picture the portal must not promise "aprovar = agendar".
  db.queue("workflow_etapas", "select", { data: null, error: { message: "db offline" } });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key: string) => `https://cdn.test/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.autoPublishOnApproval, true);
  assertEquals(body.autoPublishSuspendedWorkflowIds, [7, 8]);
});

Deno.test("hub-posts flags workflows whose auto-publish is suspended by a later approval etapa", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      { id: 1, status: "enviado_cliente", workflow_id: 7, workflows: null },
      { id: 2, status: "enviado_cliente", workflow_id: 8, workflows: null },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  // Workflow 7 still has two open approval etapas (dual approval, first cycle);
  // workflow 8 is on its final approval cycle.
  db.queue("workflow_etapas", "select", {
    data: [
      { workflow_id: 7, tipo: "aprovacao_cliente", status: "ativo" },
      { workflow_id: 7, tipo: "aprovacao_cliente", status: "pendente" },
      { workflow_id: 8, tipo: "aprovacao_cliente", status: "concluido" },
      { workflow_id: 8, tipo: "aprovacao_cliente", status: "ativo" },
    ],
    error: null,
  });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key: string) => `https://cdn.test/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.autoPublishOnApproval, true);
  assertEquals(body.autoPublishSuspendedWorkflowIds, [7]);
});

Deno.test("hub-posts skips the etapa lookup when auto-publish is off", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key: string) => `https://cdn.test/${key}`,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.autoPublishOnApproval, false);
  assertEquals(body.autoPublishSuspendedWorkflowIds, []);
  const etapaCall = db.calls.find((c: { table: string }) => c.table === "workflow_etapas");
  assertEquals(etapaCall, undefined);
});

Deno.test("hub-posts lista avulsos com processo individual suspenso por outra aprovação adiante", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: [
      { id: 1, status: "enviado_cliente", workflow_id: null, workflows: null },
      { id: 2, status: "enviado_cliente", workflow_id: null, workflows: null },
      { id: 3, status: "enviado_cliente", workflow_id: null, workflows: null },
    ],
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  db.queue("post_processes", "select", { data: [{ id: 10, post_id: 1 }, { id: 11, post_id: 2 }], error: null });
  db.queue("post_process_steps", "select", {
    data: [
      { process_id: 10, estado: "ativo" },
      { process_id: 10, estado: "pendente" },
      { process_id: 11, estado: "ativo" },
      { process_id: 11, estado: "herdado" },
    ],
    error: null,
  });
  const handler = createHubPostsHandler({
    buildCorsHeaders, createDb: () => db as never, now,
    signGetUrl: async (key: string) => `https://cdn.test/${key}`, rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);
  assertEquals(response.status, 200);
  assertEquals(body.autoPublishSuspendedWorkflowIds, []);
  assertEquals(body.autoPublishSuspendedPostIds, [1]);
});

Deno.test("hub-posts suspende todos os avulsos com processo quando a consulta das etapas erra", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", { data: [{ id: 1, status: "enviado_cliente", workflow_id: null, workflows: null }], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  db.queue("post_processes", "select", { data: [{ id: 10, post_id: 1 }], error: null });
  db.queue("post_process_steps", "select", { data: null, error: { message: "db offline" } });
  const handler = createHubPostsHandler({
    buildCorsHeaders, createDb: () => db as never, now,
    signGetUrl: async (key: string) => `https://cdn.test/${key}`, rateLimit: async () => true,
  });
  const body = await readJson(await handler(new Request("https://example.test/hub-posts?token=hub-123")));
  assertEquals(body.autoPublishSuspendedPostIds, [1]);
});

Deno.test("hub-brand returns client brand assets from the same workspace", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("clientes", "select", { data: { id: 14 }, error: null });
  db.queue("hub_brand", "select", { data: { primary_color: "#0f766e" }, error: null });
  db.queue("hub_brand_files", "select", { data: [{ id: "f1", name: "Manual" }], error: null });

  const handler = createHubBrandHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-brand?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.brand.primary_color, "#0f766e");
  assertEquals(body.files.length, 1);
});

Deno.test("hub-brand rejects links when the client does not belong to the workspace", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("clientes", "select", { data: null, error: null });

  const handler = createHubBrandHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-brand?token=hub-123"));
  assertEquals(response.status, 404);
});

Deno.test("hub-pages lists client pages and strips joined workspace metadata", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("clientes", "select", { data: { id: 14 }, error: null });
  db.queue("hub_pages", "select", {
    data: [{ id: "page-1", title: "Boas-vindas", display_order: 0, clientes: { conta_id: "conta-1" } }],
    error: null,
  });

  const handler = createHubPagesHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-pages?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.pages, [{ id: "page-1", title: "Boas-vindas", display_order: 0 }]);
});

Deno.test("hub-pages orders by display_order and breaks ties by created_at", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("clientes", "select", { data: { id: 14 }, error: null });
  db.queue("hub_pages", "select", {
    data: [{ id: "page-1", title: "Boas-vindas", display_order: 0, clientes: { conta_id: "conta-1" } }],
    error: null,
  });

  const handler = createHubPagesHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-pages?token=hub-123"));
  assertEquals(response.status, 200);

  const listCall = db.calls.find((c) => c.table === "hub_pages" && c.operation === "select");
  const orderArgs = listCall?.modifiers.filter((m) => m.method === "order").map((m) => m.args[0]);
  assertEquals(orderArgs, ["display_order", "created_at"]);
});

Deno.test("hub-pages returns 404 when a requested page does not exist", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("clientes", "select", { data: { id: 14 }, error: null });
  db.queue("hub_pages", "select", { data: null, error: null });

  const handler = createHubPagesHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-pages?token=hub-123&page_id=page-404"));
  assertEquals(response.status, 404);
});

Deno.test("hub-briefing returns the client questionnaire for a valid token", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("briefings", "select", {
    data: [{ id: "b1", title: "Briefing", display_order: 0 }],
    error: null,
  });
  db.queue("hub_briefing_questions", "select", {
    data: [
      {
        id: "q1",
        question: "Qual o objetivo principal?",
        answer: null,
        section: null,
        display_order: 0,
        briefing_id: "b1",
      },
    ],
    error: null,
  });

  const handler = createHubBriefingHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-briefing?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.briefings.length, 1);
  assertEquals(body.briefings[0].questions.length, 1);
});

Deno.test("hub-briefing validates required POST fields", async () => {
  const handler = createHubBriefingHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-briefing", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", answer: "Queremos mais leads" }),
  }));

  assertEquals(response.status, 400);
});

Deno.test("hub-ideias creates a new idea with filtered links", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("ideias", "insert", {
    data: { id: "34a7c1ef-9a2e-4707-a833-cb8f871a0df8", titulo: "Campanha de Inverno" },
    error: null,
  });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
    transcribe: null,
  });

  const response = await handler(new Request("https://example.test/hub-ideias", {
    method: "POST",
    body: JSON.stringify({
      token: "hub-123",
      titulo: "Campanha de Inverno",
      descricao: "Sequência de reels com dicas sazonais.",
      links: ["https://www.notion.so/ideia", "", null],
    }),
  }));
  const body = await readJson(response);

  assertEquals(response.status, 201);
  assertEquals(body.ideia.titulo, "Campanha de Inverno");
});

Deno.test("hub-ideias blocks editing locked ideas", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("ideias", "select", {
    data: { status: "aprovada", comentario_agencia: null },
    error: null,
  });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
    transcribe: null,
  });

  const response = await handler(new Request("https://example.test/hub-ideias/34a7c1ef-9a2e-4707-a833-cb8f871a0df8?token=hub-123", {
    method: "PATCH",
    body: JSON.stringify({ titulo: "Nova ideia" }),
  }));

  assertEquals(response.status, 409);
});

// ---------------------------------------------------------------------------
// Error-path coverage (Tier 3)
// ---------------------------------------------------------------------------

Deno.test("hub-bootstrap handles CORS preflight with 200", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-bootstrap", { method: "OPTIONS" }));
  assertEquals(response.status, 200);
});

Deno.test("hub-bootstrap rejects non-GET methods with 405", async () => {
  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=x&token=y", { method: "POST" }));
  assertEquals(response.status, 405);
});

Deno.test("hub-bootstrap returns 404 when the workspace slug is unknown", async () => {
  const db = createSupabaseQueryMock();
  db.queue("workspaces", "select", { data: null, error: null });

  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=nope&token=hub-123"));
  assertEquals(response.status, 404);
});

Deno.test("hub-bootstrap returns 403 when the workspace has the hub disabled", async () => {
  const db = createSupabaseQueryMock();
  db.queue("workspaces", "select", {
    data: { id: "conta-1", name: "Mesaas", logo_url: null, brand_color: null, hub_enabled: false },
    error: null,
  });

  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=mesaas&token=hub-123"));
  assertEquals(response.status, 403);
});

Deno.test("hub-bootstrap returns 404 when the hub token is missing or inactive", async () => {
  const db = createSupabaseQueryMock();
  db.queue("workspaces", "select", {
    data: { id: "conta-1", name: "Mesaas", logo_url: null, brand_color: null, hub_enabled: true },
    error: null,
  });
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: false },
    error: null,
  });

  const handler = createHubBootstrapHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    touchToken: noopTouchToken,
    touchSession: noopTouchSession,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-bootstrap?workspace=mesaas&token=hub-123"));
  assertEquals(response.status, 404);
});

Deno.test("hub-approve rejects non-POST methods with 405", async () => {
  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-approve", { method: "GET" }));
  assertEquals(response.status, 405);
});

Deno.test("hub-approve rejects missing required fields with 400", async () => {
  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123" }),
  }));
  assertEquals(response.status, 400);
});

Deno.test("hub-approve returns 404 when the post cannot be found", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, is_active: true }, error: null });
  db.queue("workflow_posts", "select", { data: null, error: null });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 404);
});

Deno.test("hub-approve returns 403 when the post belongs to a different client", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", cliente_id: 999, conta_id: "conta-1" },
    error: null,
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 403);
});

Deno.test("hub-approve returns 500 when recording the approval fails", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  // aprovado/correcao now go through the record_client_approval_with_notes RPC (atomic
  // insert + status). A failure there must surface as a 500.
  db.queueRpc("record_client_approval_with_notes", { data: null, error: { message: "constraint violation" } });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 500);
});

Deno.test("hub-approve returns 400 when the post is not awaiting client review", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "aprovado_cliente", cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });

  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 400);
});

Deno.test("hub-posts rejects non-GET methods with 405", async () => {
  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123", { method: "POST" }));
  assertEquals(response.status, 405);
});

Deno.test("hub-posts returns 404 when the hub token is invalid", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=expired"));
  assertEquals(response.status, 404);
});

Deno.test("hub-posts returns empty collections when the client has no posts at all", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("instagram_accounts", "select", { data: null, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);
  assertEquals(response.status, 200);
  assertEquals(body.posts, []);
  assertEquals(body.postApprovals, []);
  assertEquals(body.instagramProfile, null);
});

Deno.test("hub-posts returns an avulso post with workflow_titulo: null for a client with zero workflows", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  // No workflows prefetch, no early-exit: an avulso post (workflow_id null) must
  // still come back with its own data, not the old "client has no workflows ->
  // empty response" shortcut.
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 50,
        titulo: "Post avulso",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "Legenda avulsa",
        scheduled_at: "2026-04-22T10:00:00.000Z",
        platform: "instagram",
        workflow_id: null,
        workflows: null,
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_file_links", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.posts.length, 1);
  assertEquals(body.posts[0].workflow_titulo, null);
  assertEquals(body.posts[0].workflow_created_at, null);
  assertEquals(body.workflowSelectOptions, []);
  assertEquals(body.propertyValues, []);
  assertEquals(body.autoPublishOnApproval, false);
  assert(
    !db.calls.some((c: { table: string }) => c.table === "workflow_select_options"),
    "workflow_select_options must be skipped when no post has a workflow_id",
  );
  // Propriedades pertencem ao modelo do fluxo: com só avulsos, a query nem roda.
  assert(
    !db.calls.some((c: { table: string }) => c.table === "post_property_values"),
    "post_property_values must be skipped when no post has a workflow_id",
  );
});

Deno.test("hub-posts fetches property values only for posts attached to a workflow (detached avulso values stay hidden)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 50,
        titulo: "Post avulso destacado",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "",
        scheduled_at: null,
        platform: "instagram",
        workflow_id: null,
        workflows: null,
      },
      {
        id: 51,
        titulo: "Post no fluxo",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo_plain: "",
        scheduled_at: null,
        platform: "instagram",
        workflow_id: 7,
        workflows: { titulo: "Fluxo A", created_at: "2026-04-01T00:00:00.000Z" },
      },
    ],
    error: null,
  });
  db.queue("post_approvals", "select", { data: [], error: null });
  db.queue("post_property_values", "select", { data: [], error: null });
  db.queue("workflow_select_options", "select", { data: [], error: null });
  db.queue("post_file_links", "select", { data: [], error: null });
  db.queue("instagram_accounts", "select", { data: null, error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));

  assertEquals(response.status, 200);
  const propCall = db.calls.find((c: { table: string }) => c.table === "post_property_values");
  assert(propCall, "post_property_values must run when at least one post has a workflow");
  const inModifier = (propCall as { modifiers: Array<{ method: string; args: unknown[] }> })
    .modifiers.find((m) => m.method === "in" && m.args[0] === "post_id");
  assert(inModifier, "property values query filters by post_id");
  // So o post com fluxo (51); o avulso destacado (50) fica de fora, senao o Hub
  // renderizaria valores obsoletos do template do fluxo antigo.
  assertEquals(inModifier!.args[1], [51]);
});

Deno.test("hub-posts includes instagramProfile when the client has a linked account", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: { username: "studio_marca", profile_picture_url: "https://cdn.ig/pic.jpg" },
    error: null,
  });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.instagramProfile.username, "studio_marca");
  assertEquals(body.instagramProfile.profilePictureUrl, "https://cdn.ig/pic.jpg");
  assertEquals(body.propertyValues, []);
  assertEquals(body.workflowSelectOptions, []);
});

Deno.test("hub-posts returns instagramProfile as null when no account is linked", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: null,
    error: null,
  });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async () => "https://signed.example",
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.instagramProfile, null);
});

Deno.test("hub-brand rejects missing tokens with 400", async () => {
  const handler = createHubBrandHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-brand"));
  assertEquals(response.status, 400);
});

Deno.test("hub-brand returns 404 for an invalid hub token", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });

  const handler = createHubBrandHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-brand?token=expired"));
  assertEquals(response.status, 404);
});

Deno.test("hub-pages rejects non-GET methods with 405", async () => {
  const handler = createHubPagesHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-pages?token=hub-123", { method: "POST" }));
  assertEquals(response.status, 405);
});

Deno.test("hub-pages rejects missing tokens with 400", async () => {
  const handler = createHubPagesHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-pages"));
  assertEquals(response.status, 400);
});

Deno.test("hub-pages returns 404 when the client does not belong to the workspace", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("clientes", "select", { data: null, error: null });

  const handler = createHubPagesHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-pages?token=hub-123"));
  assertEquals(response.status, 404);
});

Deno.test("hub-briefing rejects malformed JSON on POST with 400", async () => {
  const handler = createHubBriefingHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-briefing", {
    method: "POST",
    body: "{not-json",
  }));
  assertEquals(response.status, 400);
});

Deno.test("hub-briefing rejects unknown HTTP methods with 405", async () => {
  const handler = createHubBriefingHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-briefing", { method: "DELETE" }));
  assertEquals(response.status, 405);
});

Deno.test("hub-briefing returns 404 when the target question is missing", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("hub_briefing_questions", "select", { data: null, error: null });

  const handler = createHubBriefingHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-briefing", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", question_id: "q-missing", answer: "resposta" }),
  }));
  assertEquals(response.status, 404);
});

Deno.test("hub-ideias rejects missing tokens with 400", async () => {
  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias", {
    method: "POST",
    body: JSON.stringify({ titulo: "x" }),
  }));
  assertEquals(response.status, 400);
});

Deno.test("hub-ideias returns 404 for expired or inactive hub tokens", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias?token=expired"));
  assertEquals(response.status, 404);
});

Deno.test("hub-ideias rejects POSTs missing titulo with 400", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", descricao: "só a descrição" }),
  }));
  assertEquals(response.status, 400);
});

Deno.test("hub-ideias accepts a missing descricao (audio-only ideia, uploaded in a follow-up call)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("ideias", "insert", {
    data: { id: "34a7c1ef-9a2e-4707-a833-cb8f871a0df8", titulo: "só o título", descricao: null },
    error: null,
  });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", titulo: "só o título" }),
  }));
  assertEquals(response.status, 201);
});

Deno.test("hub-ideias returns 500 when the insert reports an error", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("ideias", "insert", { data: null, error: { message: "db offline" } });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", titulo: "Ideia", descricao: "descrição" }),
  }));
  assertEquals(response.status, 500);
  assertEquals(await readJson(response), { error: "Internal server error" });
});

Deno.test("hub-ideias returns 404 when PATCH targets a non-existent idea", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });
  db.queue("ideias", "select", { data: null, error: null });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias/34a7c1ef-9a2e-4707-a833-cb8f871a0df8?token=hub-123", {
    method: "PATCH",
    body: JSON.stringify({ titulo: "Novo" }),
  }));
  assertEquals(response.status, 404);
});

Deno.test("hub-ideias returns 404 for unsupported routes", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, is_active: true, clientes: { conta_id: "conta-1" } },
    error: null,
  });

  const handler = createHubIdeiasHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
  const response = await handler(new Request("https://example.test/hub-ideias?token=hub-123", { method: "PUT" }));
  assertEquals(response.status, 404);
});

Deno.test("hub-instagram-feed returns profile and recent posts for a valid token", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: {
      id: "ig-acc-1",
      username: "studio_marca",
      profile_picture_url: "https://cdn.ig/pic.jpg",
      follower_count: 15300,
      following_count: 892,
      media_count: 42,
    },
    error: null,
  });
  db.queue("instagram_posts", "select", {
    data: [
      {
        instagram_post_id: "ig-post-1",
        thumbnail_url: "https://cdn.ig/thumb1.jpg",
        media_type: "IMAGE",
        permalink: "https://instagram.com/p/abc",
        posted_at: "2026-04-20T10:00:00.000Z",
        impressions: 5292,
      },
      {
        instagram_post_id: "ig-post-2",
        thumbnail_url: null,
        media_type: "CAROUSEL_ALBUM",
        permalink: "https://instagram.com/p/def",
        posted_at: "2026-04-18T14:00:00.000Z",
        impressions: 4555,
      },
    ],
    error: null,
  });

  const handler = createHubInstagramFeedHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-instagram-feed?token=hub-123"));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.profile.username, "studio_marca");
  assertEquals(body.profile.followerCount, 15300);
  assertEquals(body.recentPosts.length, 2);
  assertEquals(body.recentPosts[0].id, "ig-post-1");
  assertEquals(body.recentPosts[1].thumbnailUrl, null);
});

Deno.test("hub-instagram-feed returns 404 when no Instagram account is linked", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("instagram_accounts", "select", {
    data: null,
    error: null,
  });

  const handler = createHubInstagramFeedHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-instagram-feed?token=hub-123"));
  assertEquals(response.status, 404);
});

Deno.test("hub-instagram-feed rejects missing tokens with 400", async () => {
  const handler = createHubInstagramFeedHandler({
    buildCorsHeaders,
    createDb: () => createSupabaseQueryMock() as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-instagram-feed"));
  assertEquals(response.status, 400);
});

Deno.test("hub-instagram-feed returns 404 for invalid tokens", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: null, error: null });

  const handler = createHubInstagramFeedHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-instagram-feed?token=expired"));
  assertEquals(response.status, 404);
});

// ---------------------------------------------------------------------------
// R2 key filtering (security regression)
// ---------------------------------------------------------------------------

Deno.test("hub-posts: filters out R2 keys from other workspaces", async () => {
  const db = createSupabaseQueryMock();

  // Token validation
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });

  // Posts — content with two R2 keys: one safe (same workspace), one cross-tenant
  const contentWithMixedKeys = {
    type: "doc",
    content: [
      { type: "inlineImage", attrs: { r2Key: "contas/conta-1/files/safe.png" } },
      { type: "inlineImage", attrs: { r2Key: "contas/other-ws/files/stolen.png" } },
    ],
  };
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 1,
        titulo: "Post com R2",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo: contentWithMixedKeys,
        conteudo_plain: "",
        scheduled_at: null,
        ig_caption: null,
        instagram_permalink: null,
        published_at: null,
        publish_error: null,
        workflow_id: 7,
        workflows: { titulo: "Cal", created_at: "2026-04-01" },
      },
    ],
    error: null,
  });

  // Post approvals
  db.queue("post_approvals", "select", { data: [], error: null });

  // Property values
  db.queue("post_property_values", "select", { data: [], error: null });

  // Workflow select options
  db.queue("workflow_select_options", "select", { data: [], error: null });

  // Post file links (no media files for simplicity)
  db.queue("post_file_links", "select", { data: [], error: null });

  // Files table validation — only the safe key exists
  db.queue("files", "select", {
    data: [{ r2_key: "contas/conta-1/files/safe.png" }],
    error: null,
  });

  // Instagram account
  db.queue("instagram_accounts", "select", { data: null, error: null });

  // Client auto_publish_on_approval
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const signedKeys: string[] = [];
  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => {
      signedKeys.push(key);
      return `https://signed/${key}`;
    },
    rateLimit: async () => true,
  });

  const res = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  assertEquals(res.status, 200);
  assertEquals(signedKeys.length, 1);
  assertEquals(signedKeys[0], "contas/conta-1/files/safe.png");
});

Deno.test("hub-posts: skips R2 keys not found in files table", async () => {
  const db = createSupabaseQueryMock();

  // Token validation
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });

  // Posts — content with one R2 key that matches prefix but is not in files table
  const content = {
    type: "doc",
    content: [
      { type: "inlineImage", attrs: { r2Key: "contas/conta-1/files/nonexistent.png" } },
    ],
  };
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 1,
        titulo: "Post fantasma",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo: content,
        conteudo_plain: "",
        scheduled_at: null,
        ig_caption: null,
        instagram_permalink: null,
        published_at: null,
        publish_error: null,
        workflow_id: 7,
        workflows: { titulo: "Cal", created_at: "2026-04-01" },
      },
    ],
    error: null,
  });

  // Post approvals
  db.queue("post_approvals", "select", { data: [], error: null });

  // Property values
  db.queue("post_property_values", "select", { data: [], error: null });

  // Workflow select options
  db.queue("workflow_select_options", "select", { data: [], error: null });

  // Post file links (no media files)
  db.queue("post_file_links", "select", { data: [], error: null });

  // Files table validation — key not in files table
  db.queue("files", "select", { data: [], error: null });

  // Instagram account
  db.queue("instagram_accounts", "select", { data: null, error: null });

  // Client auto_publish_on_approval
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const signedKeys: string[] = [];
  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => {
      signedKeys.push(key);
      return `https://signed/${key}`;
    },
    rateLimit: async () => true,
  });

  const res = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  assertEquals(res.status, 200);
  assertEquals(signedKeys.length, 0);
});

Deno.test("hub-posts: validates post and suggestion inline-image keys in a single files query", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 1,
        titulo: "Post com sugestão",
        tipo: "feed",
        status: "enviado_cliente",
        ordem: 0,
        conteudo: { type: "doc", content: [{ type: "inlineImage", attrs: { r2Key: "contas/conta-1/files/post.png" } }] },
        conteudo_plain: "",
        scheduled_at: null,
        workflow_id: 7,
        workflows: { titulo: "Cal", created_at: "2026-04-01" },
      },
    ],
    error: null,
  });
  // Pending suggestion first, rejected second: same table, queued in call order.
  db.queue("post_edit_suggestions", "select", {
    data: [
      {
        id: 5,
        post_id: 1,
        suggested_conteudo: {
          type: "doc",
          content: [{ type: "inlineImage", attrs: { r2Key: "contas/conta-1/files/suggestion.png" } }],
        },
        suggested_conteudo_plain: "",
        suggested_ig_caption: null,
        changed_fields: ["conteudo"],
        updated_at: "2026-04-10T10:00:00.000Z",
      },
    ],
    error: null,
  });
  db.queue("post_edit_suggestions", "select", { data: [], error: null });
  db.queue("files", "select", {
    data: [{ r2_key: "contas/conta-1/files/post.png" }, { r2_key: "contas/conta-1/files/suggestion.png" }],
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed/${key}`,
    rateLimit: async () => true,
  });

  const res = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(res);
  assertEquals(res.status, 200);
  assertEquals(db.calls.filter((c: { table: string }) => c.table === "files").length, 1);
  assertEquals(body.posts[0].conteudo.content[0].attrs.src, "https://signed/contas/conta-1/files/post.png");
  assertEquals(
    body.posts[0].pending_suggestion.suggested_conteudo.content[0].attrs.src,
    "https://signed/contas/conta-1/files/suggestion.png",
  );
});

// ---------------------------------------------------------------------------
// hub-edit-suggestion
// ---------------------------------------------------------------------------

Deno.test("hub-edit-suggestion write budget is the autosave one (120 por 5 min), não 30/h", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", conteudo: null, conta_id: "conta-1", cliente_id: 14 },
    error: null,
  });
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "insert", is_new: true, suggestion: { id: "s1", post_id: 99 } },
    error: null,
  });
  const seen: Array<[string, number, number]> = [];
  const handler = createHubEditSuggestionHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async (_db, key, max, win) => {
      seen.push([key, max, win]);
      return true;
    },
  });

  const response = await handler(new Request("https://example.test/hub-edit-suggestion", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, suggested_conteudo_plain: "Nova legenda" }),
  }));
  assertEquals(response.status, 200);
  const write = seen.find(([k]) => k.startsWith("hub-write:hub-edit-suggestion:"));
  assertEquals(write?.[1], 120);
  assertEquals(write?.[2], 300);
  // Write-only endpoint: must not debit the Hub-wide shared read pool.
  assertEquals(seen.some(([k]) => k.startsWith("hub-read:")), false);
});

Deno.test("hub-edit-suggestion accepts a suggestion for a post attached to a workflow", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", conteudo: null, conta_id: "conta-1", cliente_id: 14 },
    error: null,
  });
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "insert", is_new: true, suggestion: { id: "s1", post_id: 99 } },
    error: null,
  });

  const handler = createHubEditSuggestionHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-edit-suggestion", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, suggested_conteudo_plain: "Nova legenda" }),
  }));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.ok, true);
  assertEquals(body.pending_suggestion, { id: "s1", post_id: 99 });
  const notifCall = db.calls.find((c: { table: string }) => c.table === "rpc:create_edit_suggestion_notification");
  assert(notifCall, "notification RPC should fire on first insert");
});

Deno.test("hub-edit-suggestion returns 403 when the post belongs to a different client", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", conteudo: null, conta_id: "conta-1", cliente_id: 999 },
    error: null,
  });

  const handler = createHubEditSuggestionHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-edit-suggestion", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, suggested_conteudo_plain: "Nova legenda" }),
  }));

  assertEquals(response.status, 403);
});

Deno.test("hub-edit-suggestion accepts a suggestion for an avulso post (workflow_id null)", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  // An avulso post has no workflow_id to authorize through; the post's own
  // cliente_id/conta_id must be enough.
  db.queue("workflow_posts", "select", {
    data: { id: 50, workflow_id: null, status: "enviado_cliente", conteudo: null, conta_id: "conta-1", cliente_id: 14 },
    error: null,
  });
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "insert", is_new: true, suggestion: { id: "s2", post_id: 50 } },
    error: null,
  });

  const handler = createHubEditSuggestionHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });

  const response = await handler(new Request("https://example.test/hub-edit-suggestion", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 50, suggested_conteudo_plain: "Legenda avulsa nova" }),
  }));
  const body = await readJson(response);

  assertEquals(response.status, 200);
  assertEquals(body.ok, true);
  assertEquals(body.pending_suggestion, { id: "s2", post_id: 50 });

  const rpcCall = db.calls.find((c: { table: string }) => c.table === "rpc:upsert_edit_suggestion");
  assert(rpcCall, "upsert RPC should be called for the avulso post too");
  assertEquals(rpcCall.payload, {
    p_post_id: 50,
    p_conta_id: "conta-1",
    p_token: "hub-123",
    p_suggested_conteudo: null,
    p_suggested_conteudo_plain: "Legenda avulsa nova",
    p_suggested_ig_caption: null,
  });
});

function hubEditSuggestionDb() {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", conteudo: null, conta_id: "conta-1", cliente_id: 14 },
    error: null,
  });
  return db;
}

function hubEditSuggestionHandlerFor(db: ReturnType<typeof createSupabaseQueryMock>) {
  return createHubEditSuggestionHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => true,
  });
}

function editSuggestionRequest() {
  return new Request("https://example.test/hub-edit-suggestion", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, suggested_conteudo_plain: "Corpo", suggested_ig_caption: "Legenda nova" }),
  });
}

Deno.test("hub-edit-suggestion notifies the team again when a pending suggestion is updated", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: false, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(editSuggestionRequest());
  assertEquals(response.status, 200);
  const notif = db.calls.find((c: { table: string }) => c.table === "rpc:create_edit_suggestion_notification");
  assert(notif, "an update must notify too");
  assertEquals(notif.payload, { p_post_id: 99 });
});

Deno.test("hub-edit-suggestion does not notify when the client reverted the suggestion (deleted)", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "deleted", is_new: false, suggestion: null },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(editSuggestionRequest());
  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).pending_suggestion, null);
  assertEquals(
    db.calls.some((c: { table: string }) => c.table === "rpc:create_edit_suggestion_notification"),
    false,
  );
});

Deno.test("hub-edit-suggestion maps post_not_pending from the RPC to 409 and does not notify", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", { data: null, error: { message: "post_not_pending" } });
  const response = await hubEditSuggestionHandlerFor(db)(editSuggestionRequest());
  assertEquals(response.status, 409);
  assertEquals((await readJson(response)).error, "Post não está aguardando aprovação.");
  assertEquals(
    db.calls.some((c: { table: string }) => c.table === "rpc:create_edit_suggestion_notification"),
    false,
  );
});

Deno.test("hub-edit-suggestion still returns a generic 500 for other RPC errors", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", { data: null, error: { message: "boom" } });
  const response = await hubEditSuggestionHandlerFor(db)(editSuggestionRequest());
  assertEquals(response.status, 500);
  assertEquals((await readJson(response)).error, "Erro ao salvar sugestão.");
});

function inlineImageDoc(r2Key: string, src?: string) {
  return {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Oi" }] },
      { type: "inlineImage", attrs: src ? { r2Key, src } : { r2Key } },
    ],
  };
}

function touchedFieldsRequest(extra: Record<string, unknown>) {
  return new Request("https://example.test/hub-edit-suggestion", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, ...extra }),
  });
}

function upsertCall(db: ReturnType<typeof createSupabaseQueryMock>) {
  return db.calls.find((c: { table: string }) => c.table === "rpc:upsert_edit_suggestion");
}

Deno.test("hub-edit-suggestion forwards touched_fields and bases to the RPC", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const bases = { conteudo: null, conteudo_plain: "Base", ig_caption: "Legenda base" };
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Novo corpo",
    touched_fields: ["texto"],
    bases,
  }));
  assertEquals(response.status, 200);
  const call = upsertCall(db);
  assert(call);
  assertEquals(call.payload.p_touched_fields, ["texto"]);
  assertEquals(call.payload.p_bases, bases);
});

Deno.test("hub-edit-suggestion omits p_touched_fields and p_bases when the body has none (old Hub)", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(editSuggestionRequest());
  assertEquals(response.status, 200);
  const call = upsertCall(db);
  assert(call);
  assertEquals("p_touched_fields" in call.payload, false);
  assertEquals("p_bases" in call.payload, false);
});

Deno.test("hub-edit-suggestion rejects a touched_fields value outside texto/legenda with 400", async () => {
  const db = hubEditSuggestionDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    touched_fields: ["outro"],
    bases: { conteudo_plain: "Base" },
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Campos inválidos.");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion rejects a touched_fields that is not an array with 400", async () => {
  const db = hubEditSuggestionDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    touched_fields: "texto",
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Campos inválidos.");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion skips the new-image check for a legenda-only save", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  // The team removed the image from the live conteudo after the Hub loaded it.
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", conteudo: null, conta_id: "conta-1", cliente_id: 14 },
    error: null,
  });
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo: inlineImageDoc("contas/conta-1/img.png"),
    suggested_conteudo_plain: "Corpo",
    suggested_ig_caption: "Legenda nova",
    touched_fields: ["legenda"],
    bases: { ig_caption: "Legenda base" },
  }));
  assertEquals(response.status, 200);
  const call = upsertCall(db);
  assert(call);
  assertEquals(call.payload.p_touched_fields, ["legenda"]);
});

Deno.test("hub-edit-suggestion still rejects new inline images when texto is touched", async () => {
  const db = hubEditSuggestionDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo: inlineImageDoc("contas/conta-1/img.png"),
    suggested_conteudo_plain: "Corpo",
    touched_fields: ["texto"],
    bases: { conteudo: null, conteudo_plain: "Base" },
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Não é permitido adicionar imagens.");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion still checks the conta prefix of suggested_conteudo on a legenda-only save", async () => {
  const db = hubEditSuggestionDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo: inlineImageDoc("contas/outra-conta/img.png"),
    suggested_ig_caption: "Legenda nova",
    touched_fields: ["legenda"],
    bases: { ig_caption: "Legenda base" },
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Referência de mídia inválida.");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion strips signed src from bases.conteudo before forwarding", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    touched_fields: ["texto"],
    bases: {
      conteudo: inlineImageDoc("contas/conta-1/img.png", "https://signed.example/img.png?sig=abc"),
      conteudo_plain: "Base",
    },
  }));
  // The suggestion itself carries no image, so nothing new is added; the base has one.
  assertEquals(response.status, 200);
  const call = upsertCall(db);
  assert(call);
  assertEquals(call.payload.p_bases.conteudo, inlineImageDoc("contas/conta-1/img.png"));
  assertEquals(call.payload.p_bases.conteudo_plain, "Base");
});

Deno.test("hub-edit-suggestion rejects a bases.conteudo image from another conta with 400", async () => {
  const db = hubEditSuggestionDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    touched_fields: ["texto"],
    bases: { conteudo: inlineImageDoc("contas/outra-conta/img.png") },
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Referência de mídia inválida.");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion rejects a bases that is not an object with 400", async () => {
  const db = hubEditSuggestionDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    touched_fields: ["texto"],
    bases: "base",
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Campos inválidos.");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion maps base_required from the RPC to 400 and does not notify", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", { data: null, error: { message: "base_required" } });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    touched_fields: ["texto"],
    bases: {},
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "Erro ao salvar sugestão.");
  assertEquals(
    db.calls.some((c: { table: string }) => c.table === "rpc:create_edit_suggestion_notification"),
    false,
  );
});

// --- legendas por plataforma (PR 2: legenda_tiktok / legenda_geral) ---

function captionsDb(tipo = "reels", targets: string[] = ["instagram", "tiktok", "geral"]) {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", tipo, conteudo: null, conta_id: "conta-1", cliente_id: 14 },
    error: null,
  });
  db.queue("post_targets", "select", {
    data: targets.map((platform) => ({ platform })),
    error: null,
  });
  return db;
}

Deno.test("hub-edit-suggestion forwards the TikTok and Geral captions, touched fields and bases", async () => {
  const db = captionsDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: {
      action: "upserted",
      is_new: true,
      suggestion: { id: 5, post_id: 99, suggested_tiktok_caption: "TT novo", suggested_geral_caption: "G novo" },
    },
    error: null,
  });
  const bases = { tiktok_caption: null, geral_caption: "G base" };
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_tiktok_caption: "TT novo",
    suggested_geral_caption: "G novo",
    touched_fields: ["legenda_tiktok", "legenda_geral"],
    bases,
  }));
  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.pending_suggestion.suggested_tiktok_caption, "TT novo");
  assertEquals(body.pending_suggestion.suggested_geral_caption, "G novo");
  const call = upsertCall(db);
  assert(call);
  assertEquals(call.payload.p_touched_fields, ["legenda_tiktok", "legenda_geral"]);
  assertEquals(call.payload.p_bases, bases);
  assertEquals(call.payload.p_suggested_captions, { tiktok_caption: "TT novo", geral_caption: "G novo" });
  // The destination check reads only the touched destinations of this post.
  const targetsCall = db.calls.find((c: { table: string }) => c.table === "post_targets");
  assert(targetsCall);
  assertEquals(
    targetsCall.modifiers.find((m: { method: string }) => m.method === "in")?.args,
    ["platform", ["tiktok", "geral"]],
  );
  assertEquals(
    targetsCall.modifiers.find((m: { method: string }) => m.method === "eq")?.args,
    ["post_id", 99],
  );
});

Deno.test("hub-edit-suggestion sends p_suggested_captions with null for the caption the body omits", async () => {
  const db = captionsDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_geral_caption: "G novo",
    touched_fields: ["legenda_geral"],
    bases: { geral_caption: "G" },
  }));
  assertEquals(response.status, 200);
  assertEquals(upsertCall(db)?.payload.p_suggested_captions, { tiktok_caption: null, geral_caption: "G novo" });
});

Deno.test("hub-edit-suggestion accepts a save that only carries a per-platform caption", async () => {
  const db = captionsDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  // No conteudo_plain / ig_caption at all: the "No content provided" check looks at every field.
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_tiktok_caption: "Só TikTok",
    touched_fields: ["legenda_tiktok"],
    bases: { tiktok_caption: "TT" },
  }));
  assertEquals(response.status, 200);
});

Deno.test("hub-edit-suggestion still answers 400 No content provided when every caption is absent", async () => {
  const db = captionsDb();
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_tiktok_caption: null,
    suggested_geral_caption: null,
  }));
  assertEquals(response.status, 400);
  assertEquals((await readJson(response)).error, "No content provided");
  assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion does not read post_targets nor send p_suggested_captions for texto/legenda saves", async () => {
  const db = hubEditSuggestionDb();
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_ig_caption: "Legenda nova",
    touched_fields: ["legenda"],
    bases: { ig_caption: "Legenda base" },
  }));
  assertEquals(response.status, 200);
  assertEquals(db.calls.some((c: { table: string }) => c.table === "post_targets"), false);
  assertEquals("p_suggested_captions" in (upsertCall(db)?.payload ?? {}), false);
});

Deno.test("hub-edit-suggestion returns 409 target_gone when a touched destination is not on the post", async () => {
  for (const [field, targets] of [
    ["legenda_tiktok", ["instagram", "geral"]],
    ["legenda_geral", ["instagram", "tiktok"]],
  ] as const) {
    const db = captionsDb("feed", [...targets]);
    const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
      suggested_tiktok_caption: "TT",
      suggested_geral_caption: "G",
      touched_fields: [field],
      bases: { tiktok_caption: null, geral_caption: null },
    }));
    assertEquals(response.status, 409, field);
    const body = await readJson(response);
    assertEquals(body.code, "target_gone", field);
    assertEquals(typeof body.error, "string");
    assertEquals(upsertCall(db), undefined, field);
  }
});

Deno.test("hub-edit-suggestion rejects a TikTok caption over captionMaxFor with 400 caption_too_long", async () => {
  // reels -> Vídeo TikTok, 2200; feed -> Foto, 4000 (platform-registry).
  for (const [tipo, max] of [["reels", 2200], ["feed", 4000]] as const) {
    const over = captionsDb(tipo);
    const tooLong = await hubEditSuggestionHandlerFor(over)(touchedFieldsRequest({
      suggested_tiktok_caption: "a".repeat(max + 1),
      touched_fields: ["legenda_tiktok"],
      bases: { tiktok_caption: null },
    }));
    assertEquals(tooLong.status, 400, tipo);
    assertEquals((await readJson(tooLong)).code, "caption_too_long", tipo);
    assertEquals(upsertCall(over), undefined, tipo);

    const atLimit = captionsDb(tipo);
    atLimit.queueRpc("upsert_edit_suggestion", {
      data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
      error: null,
    });
    const ok = await hubEditSuggestionHandlerFor(atLimit)(touchedFieldsRequest({
      suggested_tiktok_caption: "a".repeat(max),
      touched_fields: ["legenda_tiktok"],
      bases: { tiktok_caption: null },
    }));
    assertEquals(ok.status, 200, `${tipo} at the limit`);
  }
});

Deno.test("hub-edit-suggestion does not limit the Geral caption, an untouched TikTok caption, or Instagram", async () => {
  const db = captionsDb("reels");
  db.queueRpc("upsert_edit_suggestion", {
    data: { action: "upserted", is_new: true, suggestion: { id: 5, post_id: 99 } },
    error: null,
  });
  const long = "a".repeat(5000);
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_ig_caption: long,
    suggested_tiktok_caption: long, // carried along, not touched
    suggested_geral_caption: long,
    touched_fields: ["legenda", "legenda_geral"],
    bases: { ig_caption: "L", geral_caption: "G" },
  }));
  assertEquals(response.status, 200);
});

Deno.test("hub-edit-suggestion rejects touched_fields outside the four logical fields and non-string captions", async () => {
  const badField = hubEditSuggestionDb();
  const r1 = await hubEditSuggestionHandlerFor(badField)(touchedFieldsRequest({
    suggested_tiktok_caption: "TT",
    touched_fields: ["legenda_youtube"],
  }));
  assertEquals(r1.status, 400);
  assertEquals((await readJson(r1)).error, "Campos inválidos.");

  const badCaption = hubEditSuggestionDb();
  const r2 = await hubEditSuggestionHandlerFor(badCaption)(touchedFieldsRequest({
    suggested_conteudo_plain: "Corpo",
    suggested_geral_caption: 42,
  }));
  assertEquals(r2.status, 400);
  assertEquals((await readJson(r2)).error, "Campos inválidos.");

  const badBase = hubEditSuggestionDb();
  const r3 = await hubEditSuggestionHandlerFor(badBase)(touchedFieldsRequest({
    suggested_tiktok_caption: "TT",
    touched_fields: ["legenda_tiktok"],
    bases: { tiktok_caption: 7 },
  }));
  assertEquals(r3.status, 400);
  assertEquals((await readJson(r3)).error, "Campos inválidos.");
  for (const db of [badField, badCaption, badBase]) assertEquals(upsertCall(db), undefined);
});

Deno.test("hub-edit-suggestion maps target_gone from the RPC to 409 and does not notify", async () => {
  const db = captionsDb();
  db.queueRpc("upsert_edit_suggestion", { data: null, error: { message: "target_gone", code: "P0001" } });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_geral_caption: "G novo",
    touched_fields: ["legenda_geral"],
    bases: { geral_caption: "G" },
  }));
  assertEquals(response.status, 409);
  assertEquals((await readJson(response)).code, "target_gone");
  assertEquals(
    db.calls.some((c: { table: string }) => c.table === "rpc:create_edit_suggestion_notification"),
    false,
  );
});

Deno.test("hub-edit-suggestion maps a deadlock (40P01) to 409 retry instead of a 500", async () => {
  const db = captionsDb();
  db.queueRpc("upsert_edit_suggestion", { data: null, error: { message: "deadlock detected", code: "40P01" } });
  const response = await hubEditSuggestionHandlerFor(db)(touchedFieldsRequest({
    suggested_geral_caption: "G novo",
    touched_fields: ["legenda_geral"],
    bases: { geral_caption: "G" },
  }));
  assertEquals(response.status, 409);
  const body = await readJson(response);
  assertEquals(body.code, "retry");
  assertEquals(body.error, "Não deu para salvar agora. Tente de novo.");
});

Deno.test("hub-posts selects suggested_tiktok_caption and suggested_geral_caption for the pending suggestion", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", {
    data: { cliente_id: 14, conta_id: "conta-1", is_active: true },
    error: null,
  });
  db.queue("workflow_posts", "select", {
    data: [
      {
        id: 1,
        titulo: "Post",
        tipo: "reels",
        status: "enviado_cliente",
        ordem: 0,
        conteudo: null,
        conteudo_plain: "",
        scheduled_at: null,
        workflow_id: 7,
        workflows: { titulo: "Cal", created_at: "2026-04-01" },
      },
    ],
    error: null,
  });
  db.queue("post_edit_suggestions", "select", {
    data: [
      {
        id: 5,
        post_id: 1,
        suggested_conteudo: null,
        suggested_conteudo_plain: "",
        suggested_ig_caption: "L",
        suggested_tiktok_caption: "TT novo",
        suggested_geral_caption: "G novo",
        changed_fields: ["tiktok_caption", "geral_caption"],
        updated_at: "2026-04-10T10:00:00.000Z",
      },
    ],
    error: null,
  });
  db.queue("post_edit_suggestions", "select", { data: [], error: null });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: false }, error: null });

  const handler = createHubPostsHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    signGetUrl: async (key) => `https://signed/${key}`,
    rateLimit: async () => true,
  });
  const res = await handler(new Request("https://example.test/hub-posts?token=hub-123"));
  const body = await readJson(res);
  assertEquals(res.status, 200);
  const pendingSelect = db.calls.find((c: { table: string; operation: string; modifiers: Array<{ method: string; args: unknown[] }> }) =>
    c.table === "post_edit_suggestions" && c.operation === "select" &&
    c.modifiers.some((m) => m.method === "eq" && m.args[1] === "pending")
  );
  assert(pendingSelect, "pending suggestions select");
  const select = String(pendingSelect.selectArgs[0][0]);
  assert(select.includes("suggested_tiktok_caption"), select);
  assert(select.includes("suggested_geral_caption"), select);
  assertEquals(body.posts[0].pending_suggestion.suggested_tiktok_caption, "TT novo");
  assertEquals(body.posts[0].pending_suggestion.suggested_geral_caption, "G novo");
});

Deno.test("hub-approve aprovado uses record_client_approval_with_notes with the token's conta and cliente", async () => {
  const db = hubApproveDbForPost();
  db.queue("workflow_posts", "update", { data: null, error: null });
  db.queueRpc("record_client_approval_with_notes", { data: [{ approval_id: 7, open_note_count: 2 }], error: null });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado", comentario: "Ok" }),
  }));
  assertEquals(response.status, 200);
  assert(!db.calls.some((c: { table: string }) => c.table === "rpc:record_client_approval"));
  const rpc = db.calls.find((c: { table: string }) => c.table === "rpc:record_client_approval_with_notes");
  assert(rpc);
  assertEquals(rpc.payload, {
    p_post_id: 99,
    p_conta_id: "conta-1",
    p_cliente_id: 14,
    p_token: "hub-123",
    p_action: "aprovado",
    p_comentario: "Ok",
    p_new_status: "aprovado_cliente",
    p_motivo: null,
    p_hub_person_id: null,
    p_hub_person_nome: null,
  });
});

Deno.test("hub-approve maps post_not_found from the approval RPC to 404", async () => {
  const db = hubApproveDbForPost();
  db.queueRpc("record_client_approval_with_notes", { data: null, error: { message: "post_not_found" } });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", comentario: "x" }),
  }));
  assertEquals(response.status, 404);
  assertEquals((await readJson(response)).error, "Post não encontrado.");
});

Deno.test("hub-approve maps post_not_pending to 409", async () => {
  const db = hubApproveDbForPost();
  db.queueRpc("record_client_approval_with_notes", { data: null, error: { message: "post_not_pending" } });
  const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 409);
  assertEquals((await readJson(response)).error, "Post não está mais aguardando aprovação.");
  assertEquals(
    db.calls.some((c: { table: string }) => c.table === "rpc:create_post_approval_notification"),
    false,
  );
});

for (const action of ["aprovado", "correcao"] as const) {
  Deno.test(`hub-approve maps pending_suggestion to 409 for ${action}`, async () => {
    const db = hubApproveDbForPost();
    db.queueRpc("record_client_approval_with_notes", { data: null, error: { message: "pending_suggestion" } });
    const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
      method: "POST",
      body: JSON.stringify({ token: "hub-123", post_id: 99, action }),
    }));
    assertEquals(response.status, 409);
    assertEquals((await readJson(response)).error, "Há uma sugestão de edição pendente.");
    assertEquals(
      db.calls.some((c: { table: string }) => c.table === "rpc:create_post_approval_notification"),
      false,
    );
  });
}

Deno.test("hub-approve não autoagenda avulso com processo individual que ainda tem outra aprovação adiante", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: null, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  db.queue("post_processes", "select", { data: { id: 5 }, error: null });
  db.queue("post_process_steps", "select", {
    data: [
      { tipo: "padrao", estado: "concluido" },
      { tipo: "aprovacao_cliente", estado: "ativo" },
      { tipo: "padrao", estado: "pendente" },
      { tipo: "aprovacao_cliente", estado: "pendente" },
    ],
    error: null,
  });
  queueValidateForScheduling(db, {
    id: 99, scheduled_at: "2030-01-01T10:00:00.000Z", ig_caption: "legenda", workflow_id: null, cliente_id: 14, tipo: "feed",
  });
  const handler = createHubApproveHandler({ buildCorsHeaders, createDb: () => db as never, now, rateLimit: async () => true });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST", body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 200);
  const body = await readJson(response);
  assertEquals(body.scheduled, false);
  assertEquals(db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change"), undefined);
});

Deno.test("hub-approve autoagenda avulso com processo individual na última aprovação", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: null, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  db.queue("post_processes", "select", { data: { id: 5 }, error: null });
  db.queue("post_process_steps", "select", {
    data: [
      { tipo: "aprovacao_cliente", estado: "herdado" },
      { tipo: "padrao", estado: "concluido" },
      { tipo: "aprovacao_cliente", estado: "ativo" },
    ],
    error: null,
  });
  queueValidateForScheduling(db, {
    id: 99, scheduled_at: "2030-01-01T10:00:00.000Z", ig_caption: "legenda", workflow_id: null, cliente_id: 14, tipo: "feed",
  });
  db.queueRpc("record_post_status_change", { data: true, error: null });
  const handler = createHubApproveHandler({ buildCorsHeaders, createDb: () => db as never, now, rateLimit: async () => true });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST", body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  const body = await readJson(response);
  assertEquals(body.scheduled, true);
});

Deno.test("hub-approve falha fechado quando a consulta do processo individual erra", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: null, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  db.queue("post_processes", "select", { data: null, error: { message: "db offline" } });
  const handler = createHubApproveHandler({ buildCorsHeaders, createDb: () => db as never, now, rateLimit: async () => true });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST", body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.scheduled, false);
});

Deno.test("hub-approve falha fechado quando a consulta das etapas do processo individual erra", async () => {
  const db = createSupabaseQueryMock();
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: null, status: "enviado_cliente", is_express: false, cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  db.queue("clientes", "select", { data: { auto_publish_on_approval: true }, error: null });
  db.queue("post_processes", "select", { data: { id: 5 }, error: null });
  db.queue("post_process_steps", "select", { data: null, error: { message: "db offline" } });
  const handler = createHubApproveHandler({ buildCorsHeaders, createDb: () => db as never, now, rateLimit: async () => true });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST", body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  const body = await readJson(response);
  assertEquals(body.ok, true);
  assertEquals(body.scheduled, false);
  assertEquals(db.calls.find((c: { table: string }) => c.table === "rpc:record_post_status_change"), undefined);
});

// ── hub-approve reference_ids (client post references, 2026-10-08) ──

function correcaoRequest(extra: Record<string, unknown>) {
  return new Request("https://example.test/hub-approve", {
    method: "POST",
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "correcao", comentario: "Trocar", ...extra }),
  });
}

Deno.test("hub-approve links deduped reference_ids to the new correction", async () => {
  const db = hubApproveDbForPost();
  db.queueRpc("record_client_approval_with_notes", { data: [{ approval_id: 501, open_note_count: 0 }], error: null });
  const response = await hubApproveHandlerFor(db)(correcaoRequest({ reference_ids: [5, 6, 5] }));
  assertEquals(response.status, 200);
  const update = db.calls.find((c: { table: string; operation: string }) =>
    c.table === "post_references" && c.operation === "update");
  assert(update, "post_references should be updated");
  assertEquals(update.payload, { post_approval_id: 501 });
  assertEquals(update.modifiers, [
    { method: "in", args: ["id", [5, 6]] },
    { method: "eq", args: ["post_id", 99] },
    { method: "eq", args: ["conta_id", "conta-1"] },
    { method: "is", args: ["post_approval_id", null] },
  ]);
});

Deno.test("hub-approve rejects malformed reference_ids before any DB call", async () => {
  const bad: unknown[] = [
    "5", [0], [-1], [1.5], ["5"], [null], [Number.MAX_SAFE_INTEGER + 1], {},
    Array.from({ length: 11 }, (_, i) => i + 1),
  ];
  for (const reference_ids of bad) {
    const db = createSupabaseQueryMock();
    const response = await hubApproveHandlerFor(db)(correcaoRequest({ reference_ids }));
    assertEquals(response.status, 400, JSON.stringify(reference_ids));
    assertEquals((await readJson(response)).error, "Referências inválidas.");
    assertEquals(db.calls.length, 0);
  }
});

Deno.test("hub-approve ignores reference_ids on aprovado and mensagem", async () => {
  for (const action of ["aprovado", "mensagem"]) {
    const db = hubApproveDbForPost();
    db.queueRpc("record_client_approval_with_notes", { data: [{ approval_id: 501, open_note_count: 0 }], error: null });
    const response = await hubApproveHandlerFor(db)(new Request("https://example.test/hub-approve", {
      method: "POST",
      body: JSON.stringify({ token: "hub-123", post_id: 99, action, comentario: "ok", reference_ids: "junk" }),
    }));
    assertEquals(response.status, 200, action);
    assertEquals(
      db.calls.find((c: { table: string }) => c.table === "post_references"),
      undefined,
      action,
    );
  }
});

Deno.test("hub-approve keeps the correction when linking references fails", async () => {
  const db = hubApproveDbForPost();
  db.queueRpc("record_client_approval_with_notes", { data: [{ approval_id: 501, open_note_count: 0 }], error: null });
  db.queue("post_references", "update", { data: null, error: { message: "boom" } });
  const response = await hubApproveHandlerFor(db)(correcaoRequest({ reference_ids: [5] }));
  assertEquals(response.status, 200);
  assertEquals((await readJson(response)).ok, true);
  assert(db.calls.find((c: { table: string }) => c.table === "rpc:create_post_approval_notification"));
});

Deno.test("hub-approve skips linking references when record_client_approval_with_notes returns no id", async () => {
  for (const data of [true, null, "abc", 0, [], [{ approval_id: 0, open_note_count: 0 }], 501]) {
    const db = hubApproveDbForPost();
    db.queueRpc("record_client_approval_with_notes", { data, error: null });
    const response = await hubApproveHandlerFor(db)(correcaoRequest({ reference_ids: [5] }));
    assertEquals(response.status, 200, JSON.stringify(data));
    assertEquals(
      db.calls.find((c: { table: string }) => c.table === "post_references"),
      undefined,
      JSON.stringify(data),
    );
  }
});

Deno.test("hub-approve with an empty reference_ids list does not touch post_references", async () => {
  const db = hubApproveDbForPost();
  db.queueRpc("record_client_approval_with_notes", { data: [{ approval_id: 501, open_note_count: 0 }], error: null });
  const response = await hubApproveHandlerFor(db)(correcaoRequest({ reference_ids: [] }));
  assertEquals(response.status, 200);
  assertEquals(db.calls.find((c: { table: string }) => c.table === "post_references"), undefined);
});

Deno.test("hub-approve: a staff session POST gets 403 staff_read_only and reaches no write", async () => {
  const db = withHubAccess(createBaseQueryMock(), STAFF_ACCESS);
  db.queue("client_hub_tokens", "select", { data: { cliente_id: 14, conta_id: "conta-1", is_active: true }, error: null });
  db.queue("workflow_posts", "select", {
    data: { id: 99, workflow_id: 7, status: "enviado_cliente", cliente_id: 14, conta_id: "conta-1" },
    error: null,
  });
  let rateLimitCalls = 0;
  const handler = createHubApproveHandler({
    buildCorsHeaders,
    createDb: () => db as never,
    now,
    rateLimit: async () => { rateLimitCalls++; return true; },
  });
  const response = await handler(new Request("https://example.test/hub-approve", {
    method: "POST",
    headers: { "x-hub-session": "staff-sess" },
    body: JSON.stringify({ token: "hub-123", post_id: 99, action: "aprovado" }),
  }));
  assertEquals(response.status, 403);
  assertEquals((await readJson(response)).code, "staff_read_only");
  assertEquals(callsBeyondAccess(db.calls), []);
  assertEquals(rateLimitCalls, 0);
});
