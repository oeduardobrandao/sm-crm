// Chapter 6: the client portal (Hub). CRM: Portal do cliente > Acesso > Gerar link / Copiar.
// Client: opens the link (no login), sees Início, goes to Aprovações, opens the post, approves.
import { CRM, HUB, chapter } from '../lib.mjs';
import { sql, one } from '../db.mjs';
import { CLIENTE } from './ch2.mjs';
import { POST } from './ch5.mjs';

export default async function ({ state, ownerPage, clientPage, OWNER_STATE }) {
  const C = chapter('ch6');
  const id = state.cliente_id;
  sql(`delete from client_hub_tokens where cliente_id = ${id}; truncate rate_limit_log;
       update workflow_posts set status = 'enviado_cliente' where id = ${state.post_id} and status <> 'enviado_cliente';`);

  // ---- CRM: generate the portal link.
  let { ctx, page } = await ownerPage();
  await page.goto(`${CRM}/clientes/${id}/visao-geral`);
  const tabs = page.getByRole('navigation', { name: 'Navegação da página' });
  const acesso = tabs.getByRole('link', { name: 'Acesso' });
  await acesso.waitFor();
  await C.shot(page, 'tab', {
    rects: {
      acesso,
      gPortal: tabs.locator('.cliente-tabs-nav__label', { hasText: 'Portal do cliente' }),
      briefing: tabs.getByRole('link', { name: 'Briefing' }),
      marca: tabs.getByRole('link', { name: 'Marca' }),
      paginas: tabs.getByRole('link', { name: 'Páginas' }),
      ideias: tabs.getByRole('link', { name: 'Ideias' }),
    },
  });

  await acesso.click();
  const gerar = page.getByRole('button', { name: 'Gerar link' });
  await gerar.waitFor();
  const vê = page.getByText('O que o cliente vê');
  await C.shot(page, 'acesso-empty', {
    settleMs: 500,
    rects: { gerar, title: page.getByRole('heading', { name: 'Acesso do Cliente' }), empty: page.getByText('Nenhum link gerado ainda.'), ve: vê.locator('..') },
  });

  await gerar.click();
  const ok = page.getByText('Link gerado!');
  await ok.waitFor();
  const url = page.locator('code.hub-access__url');
  await url.waitFor();
  const copiar = page.getByRole('button', { name: 'Copiar' });
  await C.shot(page, 'acesso-link', {
    settleMs: 300,
    rects: {
      toast: ok,
      url,
      chip: page.locator('.hub-access__chip--active'),
      expira: page.getByText(/Expira em/),
      copiar,
      desativar: page.getByRole('button', { name: 'Desativar' }),
      novo: page.getByRole('button', { name: 'Gerar novo link' }),
      ve: page.locator('[data-testid=fill-briefing]').locator('xpath=ancestor::*[.//text()[contains(., "O que o cliente vê")]][1]'),
    },
  });
  await ok.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await copiar.click();
  const copied = page.getByText('Link copiado!');
  await copied.waitFor();
  await C.shot(page, 'acesso-copiado', { settleMs: 150, rects: { toast: copied, copiar, url } });
  await copied.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  const tok = one(`select t.token, w.slug from client_hub_tokens t join workspaces w on w.id = t.conta_id where t.cliente_id = ${id} and t.is_active`);
  state.hub_token = tok.token;
  state.hub_slug = tok.slug;

  // Workspace-wide look of the portal (tip).
  await page.goto(`${CRM}/configuracao/hub`);
  const preview = page.getByText('Pré-visualização ao vivo');
  await preview.waitFor({ timeout: 15000 });
  await C.shot(page, 'config-hub', {
    settleMs: 1200,
    rects: {
      title: page.getByText('Personalizar Hub').first(),
      preview: preview.locator('xpath=ancestor::*[contains(@class,"card") or contains(@class,"preview")][1]'),
      cor: page.getByText('Cor da marca').first(),
    },
  });
  await ctx.close();

  // ---- The client opens the portal (no login).
  ({ ctx, page } = await clientPage());
  const hubUrl = `${HUB}/${tok.slug}/hub/${tok.token}`;
  await page.goto(hubUrl);
  const hello = page.getByText(/Olá, /).first();
  await hello.waitFor({ timeout: 20000 });
  const aside = page.locator('aside').first();
  const navAprov = aside.getByRole('link', { name: /Aprovações/ });
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await C.shot(page, 'hub-home', {
    settleMs: 800,
    rects: {
      hello,
      aside,
      navAprov,
      banner: page.getByText(/aguardando aprovação/).first(),
      kpis: page.getByText('Aprovações pendentes').first().locator('xpath=ancestor::*[3]'),
      pendentes: page.getByText('Aprovações pendentes').first(),
      proximo: page.getByText('Próximo post').first(),
    },
  });

  await navAprov.click();
  const tile = page.getByRole('button', { name: `Abrir ${POST.titulo}` });
  await tile.waitFor({ timeout: 15000 });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await C.shot(page, 'hub-aprovacoes', {
    settleMs: 600,
    rects: { tile, heading: page.getByRole('heading', { name: 'Aprovações' }), desc: page.getByText(/aguardando sua aprovação/), navAprov },
  });

  await tile.click();
  const dlg = page.getByRole('dialog');
  const aprovar = dlg.getByRole('button', { name: 'Aprovar' });
  await aprovar.waitFor();
  await page.waitForTimeout(800);
  await C.shot(page, 'hub-post', {
    settleMs: 600,
    rects: {
      dialog: dlg,
      legenda: dlg.getByRole('tab', { name: 'Legenda' }),
      historico: dlg.getByRole('tab', { name: 'Histórico e comentários' }),
      caption: dlg.getByText(POST.legenda.slice(0, 30), { exact: false }).first(),
      status: dlg.getByText('Aguardando aprovação').first(),
      corrigir: dlg.getByRole('button', { name: 'Corrigir' }),
      aprovar,
      media: dlg.locator('img').first(),
    },
  });

  // What "Corrigir" offers (shown, not sent).
  await dlg.getByRole('button', { name: 'Corrigir' }).click();
  const enviarCorr = dlg.getByRole('button', { name: 'Enviar correção' });
  await enviarCorr.waitFor();
  await C.shot(page, 'hub-corrigir', {
    settleMs: 400,
    rects: {
      dialog: dlg,
      motivos: dlg.getByRole('group', { name: 'Motivo da correção' }),
      enviar: enviarCorr,
      editar: dlg.getByText(/Editar legenda/i).first(),
    },
  });
  // Close the correction panel again without typing anything.
  const fechar = dlg.getByRole('button', { name: /^(Fechar|Corrigir)$/ }).first();
  await fechar.click();
  await page.waitForTimeout(500);
  if (await enviarCorr.isVisible().catch(() => false)) {
    // Panel still open: the footer toggle is labelled differently; fall back to reopening the post.
    await page.keyboard.press('Escape');
    await tile.click();
  }
  await aprovar.waitFor();

  await aprovar.click();
  const aprovado = page.getByText(/Post aprovado/).first();
  await aprovado.waitFor({ timeout: 15000 });
  await C.shot(page, 'hub-aprovado', { settleMs: 100, rects: { dialog: dlg, ok: aprovado } });
  await dlg.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  await C.shot(page, 'hub-vazio', {
    settleMs: 400,
    rects: { desc: page.getByText(/Tudo em dia/).first(), navAprov },
  });

  const navPost = aside.getByRole('link', { name: /Postagens/ });
  await navPost.click();
  const tile2 = page.getByRole('button', { name: `Abrir ${POST.titulo}` });
  await tile2.waitFor({ timeout: 15000 });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await C.shot(page, 'hub-postagens', { settleMs: 600, rects: { tile: tile2, navPost, chips: page.getByRole('group', { name: 'Filtrar por status' }) } });
  await ctx.close();

  const st = one(`select status from workflow_posts where id = ${state.post_id}`).status;
  if (st !== 'aprovado_cliente') throw new Error(`post status after approval: ${st}`);
  void CLIENTE;
  void OWNER_STATE;
}
