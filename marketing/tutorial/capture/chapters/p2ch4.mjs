// Part 2, chapter 4: connecting an AI agent (MCP). The settings page and the Mesaas consent
// page are real; the assistant side is never shown. The local stack has no OAuth server, so
// the two Supabase Auth calls behind the consent page (and the approve step that repeats one
// of them server side) are answered here, and the resulting grant row is written by SQL.
// The agent's work is a real MCP round trip made off camera with a temporary API key
// (create_workflow + create_post), then shown where it lands in the CRM.
// Never clicks "Desconectar" or "Negar". Every local API URL on screen is shown as the
// production one, and any key is masked.
import crypto from 'node:crypto';
import { CRM, chapter, navLink } from '../lib.mjs';
import { sql, one, lit, API_URL } from '../db.mjs';
import { toTop } from './p2ch1.mjs';

const SHOW = 'https://api.mesaas.com.br';
const AUTH_ID = '7f3c2a10-5d4e-4b8a-9c61-0e2f4a6b8c01';
const CLIENT_ID = '5b0e9c2e-3f7a-4c1d-9a8e-2d6f1b7c4e90';
const DONE = 'http://127.0.0.1:54699';
export const FLUXO_IA = 'Posts de Novembro';
export const PEDIDO = 'Crie os posts de novembro da Aurora Café com base nos que mais engajaram.';

// Drafts the agent writes (through the real MCP tools, off camera).
const POSTS = [
  {
    titulo: 'Carrossel: 3 cafés gelados para o calor',
    tipo: 'carrossel',
    body: 'Slide 1: Chegou o calor, chegou o gelado.\nSlide 2: Cold brew de 18 horas, suave e sem amargor.\nSlide 3: Affogato com o sorvete de baunilha da casa.\nSlide 4: Espresso tônica com casca de laranja.\nSlide 5: Qual você pede primeiro?',
    ig_caption:
      'O calor pede café gelado. Separamos três receitas da casa para você provar esta semana. Conta aqui qual vai ser o seu! ☕🧊 #auroracafe #cafegelado',
  },
  {
    titulo: 'Reels: um dia na torrefação',
    tipo: 'reels',
    body: 'Cena 1: sacas de grão verde chegando (2s)\nCena 2: torrador girando, close no termômetro (4s)\nCena 3: resfriamento e o estalo do grão (3s)\nCena 4: primeiro espresso da fornada (3s)\nTexto final: Torrado aqui, toda semana.',
    ig_caption:
      'Do grão verde à primeira xícara: é assim que o café da Aurora nasce, toda semana, a poucos metros do seu balcão.',
  },
  {
    titulo: 'Post: café da manhã de domingo',
    tipo: 'feed',
    body: 'Foto da mesa da janela com o café da manhã completo.',
    ig_caption:
      'Domingo pede mesa cheia: pão de queijo recheado, cappuccino de canela e a luz da manhã na janela. Servimos das 8h às 12h.',
  },
];

// Production host instead of the local API; keys masked. React re-renders undo DOM
// rewrites, so this runs right before each shot.
async function tidy(page) {
  await page.evaluate(
    ([from, to]) => {
      const fix = (s) =>
        s
          .split(from)
          .join(to)
          .replace(/mesaas_sk_[0-9a-f]{60}([0-9a-f]{4})/g, 'mesaas_sk_••••••••$1');
      const hit = (s) => s.includes(from) || /mesaas_sk_[0-9a-f]{8}/.test(s);
      for (const el of document.querySelectorAll('input, textarea')) if (hit(el.value)) el.value = fix(el.value);
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (hit(n.nodeValue)) n.nodeValue = fix(n.nodeValue);
    },
    [API_URL, SHOW],
  );
}

// Preflight answer that allows whatever headers the request asks for.
const preflight = (r) =>
  r.fulfill({
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': CRM,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': r.request().headers()['access-control-request-headers'] || '*',
    },
  });
const ok = (r, body) =>
  r.fulfill({
    status: 200,
    headers: { 'Access-Control-Allow-Origin': CRM, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export default async function ({ state, ownerPage, OWNER_STATE }) {
  const conta = state.conta_id;
  const cli = state.cliente_id;
  sql(`delete from workflows where cliente_id = ${cli} and titulo = ${lit(FLUXO_IA)};
    delete from mcp_oauth_grants where conta_id = '${conta}';
    delete from mcp_api_keys where conta_id = '${conta}';
    delete from rate_limit_log where key like 'mcp:%'`);

  const C = chapter('p2ch4');
  const { ctx, page } = await ownerPage();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: CRM });
  const away = () => page.mouse.move(700, 800);
  const snap = async (id, rects, wait = 600) => {
    await page.waitForTimeout(wait);
    await tidy(page);
    return C.shot(page, id, { settleMs: 0, rects });
  };

  // ---- settings: Configurações > Avançado > Agentes (MCP)
  await page.goto(CRM + '/configuracao');
  const cfgNav = page.getByRole('navigation', { name: 'Seções de configurações' });
  const agentes = cfgNav.getByRole('link', { name: 'Agentes (MCP)' });
  await agentes.waitFor();
  await away();
  await C.shot(page, 'config', {
    settleMs: 800,
    rects: { agentes, sidebar: navLink(page, 'Configurações'), grupo: cfgNav.getByText('Avançado', { exact: true }) },
  });
  await agentes.click();
  const how = page.locator('.card', { has: page.getByRole('heading', { name: 'Como conectar' }) });
  await how.waitFor();
  const conn = page.locator('.card', { has: page.getByRole('heading', { name: 'Conexões via conector' }) });
  const keys = page.locator('.card', { has: page.getByRole('heading', { name: 'Chaves de API' }) });
  await conn.getByText('Nenhuma conexão ativa.').waitFor();
  const urlField = how.locator('input[readonly]').first();
  const copy = how.locator('input[readonly] + button').first();
  await away();
  await page.evaluate(() => document.fonts.ready);
  const mcpRects = () => ({
    how,
    tabs: page.getByRole('tablist', { name: 'Escolha o assistente' }),
    passos: how.locator('ol.mcp-steps'),
    url: urlField,
    copy,
    conn,
    keys,
    intro: page.getByText('Conecte Claude, ChatGPT ou Codex', { exact: false }).first(),
  });
  await snap('mcp', mcpRects(), 900);

  await copy.click();
  await how.locator('input[readonly] + button svg.lucide-check').waitFor({ timeout: 3000 }).catch(() => {});
  await snap('copiado', { copy, url: urlField }, 150);
  await page.waitForTimeout(1600);

  await page.getByRole('tablist', { name: 'Escolha o assistente' }).getByRole('tab', { name: 'ChatGPT' }).click();
  await away();
  await snap('chatgpt', mcpRects());
  await page.getByRole('tablist', { name: 'Escolha o assistente' }).getByRole('tab', { name: 'Claude' }).click();

  // ---- consent (the page the assistant sends you to)
  await page.route(`${API_URL}/auth/v1/oauth/authorizations/*`, (r) => {
    if (r.request().method() === 'OPTIONS') return preflight(r);
    if (r.request().method() !== 'GET') return r.fallback();
    return ok(r, {
      authorization_id: AUTH_ID,
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      client: { id: CLIENT_ID, name: 'Claude', uri: 'https://claude.ai', logo_uri: '' },
      scope: 'openid',
    });
  });
  await page.route(`${API_URL}/auth/v1/oauth/authorizations/*/consent`, (r) =>
    r.request().method() === 'OPTIONS' ? preflight(r) : ok(r, { redirect_url: `${DONE}/oauth-done?code=demo` }),
  );
  await page.route(`${API_URL}/functions/v1/mcp-oauth-consent`, async (r) => {
    let b = null;
    try {
      b = r.request().postDataJSON();
    } catch {}
    if (r.request().method() === 'POST' && b?.action === 'approve') {
      await new Promise((res) => setTimeout(res, 1200));
      return ok(r, { ok: true });
    }
    return r.fallback();
  });
  await page.route(`${DONE}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html><body></body></html>' }));

  await page.goto(`${CRM}/oauth/consent?authorization_id=${AUTH_ID}`);
  const h1 = page.getByRole('heading', { level: 1, name: /^Conectar / });
  await h1.waitFor();
  const autorizar = page.getByRole('button', { name: 'Autorizar' });
  const escrita = page.getByRole('checkbox', { name: 'Posts (escrita)' });
  await escrita.waitFor();
  await away();
  const ws = one(`select name from workspaces where id = '${conta}'`).name;
  const consentRects = () => ({
    h1,
    workspace: page.getByRole('button', { name: new RegExp(ws) }),
    leitura: page.getByRole('checkbox', { name: 'Clientes (leitura)' }),
    escrita,
    perms: escrita.locator('xpath=ancestor::*[.//*[@role="checkbox" and @aria-label="Clientes (leitura)"] or .//*[normalize-space()="Clientes (leitura)"]][1]'),
    autorizar,
    negar: page.getByRole('button', { name: 'Negar' }),
  });
  await C.shot(page, 'consent', { settleMs: 800, rects: consentRects() });
  await escrita.click();
  await away();
  await C.shot(page, 'consent-ok', { settleMs: 300, rects: consentRects() });
  await autorizar.click();
  await page.waitForTimeout(250);
  await C.shot(page, 'autorizando', { settleMs: 0, rects: { autorizar } });
  await page.waitForURL(`${DONE}/**`, { timeout: 15000 });

  // The row "Autorizar" writes in production.
  sql(`insert into mcp_oauth_grants (user_id, client_id, conta_id, scopes)
    values ('${state.user_id}', '${CLIENT_ID}', '${conta}',
      array['clientes:read','posts:read','workflows:read','ideias:read','tarefas:read','membros:read','posts:write'])`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto(CRM + '/configuracao/mcp');
  await conn.getByText('Camila Rocha').waitFor();
  await toTop(page, conn, 30);
  await away();
  await snap('conexao', {
    conn,
    linha: conn.getByText('Camila Rocha').locator('xpath=ancestor::*[.//button][1]'),
    desconectar: conn.getByRole('button', { name: 'Desconectar' }),
  });
  await ctx.storageState({ path: OWNER_STATE });

  // ---- the agent at work (off camera): real MCP calls with a temporary key
  const raw = 'mesaas_sk_' + crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  sql(`insert into mcp_api_keys (conta_id, created_by, name, token_hash, token_suffix, scopes)
    values ('${conta}', '${state.user_id}', 'captura', '${hash}', '${raw.slice(-4)}',
      array['clientes:read','workflows:read','posts:read','posts:write'])`);
  try {
    const clients = await mcp(raw, 'list_clients', {});
    const aurora = find(clients, (x) => x.nome === 'Aurora Café');
    const tpls = await mcp(raw, 'list_workflow_templates', {});
    const padrao = find(tpls, (x) => x.nome === 'Padrão');
    await mcp(raw, 'list_posts', { client_id: aurora?.id ?? cli }).catch(() => null);
    const wf = await mcp(raw, 'create_workflow', {
      client_id: aurora?.id ?? cli,
      titulo: FLUXO_IA,
      ...(padrao ? { template_id: padrao.id } : {}),
    });
    const wfId = wf.id ?? wf.workflow?.id;
    for (const p of POSTS) await mcp(raw, 'create_post', { workflow_id: wfId, ...p });
    state.p2_wf_ia = wfId;
    console.log('  agent created fluxo', wfId, 'with', POSTS.length, 'drafts');
  } finally {
    sql(`delete from mcp_api_keys where token_hash = '${hash}'`);
  }

  // ---- where it lands: Entregas
  await page.goto(CRM + '/entregas');
  const card = page.locator('[data-tour="wf-card"]').filter({ hasText: FLUXO_IA });
  await card.waitFor();
  const badge = card.locator('span[title="Criado por agente de IA"]');
  await card.scrollIntoViewIfNeeded();
  await away();
  await C.shot(page, 'board', {
    settleMs: 900,
    rects: { card, badge, titulo: card.locator('.board-card-title') },
  });

  await card.locator('.board-card-title').click();
  const drawer = page.locator('.drawer-panel');
  await drawer.getByText(POSTS[0].titulo).waitFor();
  await away();
  const item = (t) => drawer.locator('.drawer-post-item', { hasText: t }).first();
  await C.shot(page, 'drawer', {
    settleMs: 700,
    rects: {
      drawer,
      title: drawer.locator('.drawer-header-title'),
      posts: await unionRows(drawer.locator('.drawer-post-item')),
      p1: item(POSTS[0].titulo),
      status1: item(POSTS[0].titulo).getByText('Rascunho').first(),
    },
  });

  await item(POSTS[0].titulo).locator('.drawer-post-trigger').click();
  const exp = drawer.locator('.drawer-post-item.expanded');
  await exp.locator('.post-editor-content .ProseMirror').waitFor();
  await page.waitForTimeout(500);
  const field = (label) => exp.locator(`.drawer-post-field:has(> label:text-is("${label}"))`);
  await away();
  await C.shot(page, 'post', {
    settleMs: 600,
    rects: {
      post: exp,
      status: field('Status'),
      tipo: field('Tipo'),
      texto: exp.locator('.post-editor-content'),
    },
  });
  const legenda = exp.getByText('Legenda do Instagram', { exact: false }).first();
  await toTop(page, legenda, 200).catch(() => {});
  await legenda.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(500);
  await away();
  await C.shot(page, 'legenda', {
    settleMs: 300,
    rects: { legenda: legenda.locator('xpath=ancestor::*[.//textarea or .//*[@contenteditable]][1]') },
  });

  // History: the fluxo was created by the agent.
  await drawer.locator('.drawer-view-toggle').getByRole('button', { name: 'Histórico' }).click();
  const criado = drawer.locator('.history-step', { hasText: 'Fluxo criado' }).first();
  await criado.waitFor();
  await criado.scrollIntoViewIfNeeded();
  await away();
  await C.shot(page, 'historico', {
    settleMs: 600,
    rects: {
      criado,
      ator: criado.locator('.post-timeline-actor'),
      toggle: drawer.locator('.drawer-view-toggle'),
    },
  });

  // ---- Dashboard: the health card counts the agent's drafts
  sql(`update instagram_accounts set last_synced_at = now() where client_id = ${cli}`);
  await page.goto(CRM + '/dashboard');
  const health = page.locator('.card', { hasText: 'Aurora Café' }).filter({ hasText: /por agente/ }).first();
  await health.waitFor({ timeout: 20000 });
  await toTop(page, page.getByText('Saúde dos clientes', { exact: true }).first(), 30);
  await away();
  await C.shot(page, 'dashboard', {
    settleMs: 900,
    rects: { health, agente: health.getByText(/por agente/).first() },
  });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}

// One JSON-RPC tools/call over the stateless Streamable HTTP transport (SSE reply).
async function mcp(token, name, args) {
  const res = await fetch(`${API_URL}/functions/v1/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('data:'));
  if (!line) throw new Error(`${name}: HTTP ${res.status}`);
  const msg = JSON.parse(line.slice(5));
  const out = msg.result?.content?.[0]?.text;
  if (msg.error || msg.result?.isError) throw new Error(`${name}: ${out || JSON.stringify(msg.error)}`);
  return JSON.parse(out);
}
// First object anywhere in a tool result that matches.
function find(v, pred) {
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = find(x, pred);
      if (r) return r;
    }
  } else if (v && typeof v === 'object') {
    if (pred(v)) return v;
    for (const x of Object.values(v)) {
      const r = find(x, pred);
      if (r) return r;
    }
  }
  return null;
}
async function unionRows(loc) {
  const n = await loc.count();
  const bs = [];
  for (let i = 0; i < n; i++) {
    const b = await loc.nth(i).boundingBox();
    if (b) bs.push(b);
  }
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...bs.map((b) => b.x + b.width)) - x,
    height: Math.max(...bs.map((b) => b.y + b.height)) - y,
  };
}
