// Part 2, chapter 2: the monthly report. Created from the client's Analytics page, edited in
// the block editor, exported to PDF, saved as a template, then read by the client in the Hub.
// "Exportar PDF" is answered here (the PDF service is not part of the local stack); the rest
// runs for real on the local stack. Needs p2ch1's seed.
import { CRM, HUB, chapter } from '../lib.mjs';
import { sql, one } from '../db.mjs';
import { json, CORS } from '../p2-routes.mjs';
import { toTop } from './p2ch1.mjs';

export const RESUMO =
  'Mês forte: os Reels de bastidores puxaram as visualizações e o guia de preparo foi o post mais salvo.';
export const TEMPLATE = 'Relatório mensal Aurora';

export default async function ({ state, ownerPage, clientPage, OWNER_STATE }) {
  const id = state.cliente_id;
  sql(`delete from report_documents where client_id = ${id};
    delete from report_templates where conta_id = '${state.conta_id}';
    delete from rate_limit_log where key like 'report-docs%'`);
  const C = chapter('p2ch2');
  const { ctx, page } = await ownerPage();
  const away = () => page.mouse.move(700, 790);

  // Hold "Gerando…" long enough to film it; the generation itself is real.
  await page.route('**/functions/v1/report-docs/generate', async (r) => {
    if (r.request().method() === 'POST') await new Promise((res) => setTimeout(res, 1500));
    await r.continue();
  });
  await page.route('**/functions/v1/report-docs/*/pdf', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    await new Promise((res) => setTimeout(res, 1800));
    return json(r, { url: 'http://localhost:8787/relatorio.pdf' });
  });

  await page.goto(`${CRM}/analytics/${id}`);
  const gerar = page.getByRole('button', { name: 'Gerar Relatório' });
  await gerar.waitFor();
  await page.locator('.kpi-card').first().waitFor();
  const savesToggle = page.locator('button.analytics-callout__toggle');
  if ((await savesToggle.count()) && (await savesToggle.getAttribute('aria-expanded')) === 'true')
    await savesToggle.click();
  await C.shot(page, 'conta', { settleMs: 1000, rects: { gerar, header: page.locator('.conta-identity') } });

  await gerar.click();
  const dlg = page.getByRole('dialog', { name: 'Novo relatório' });
  await dlg.waitFor();
  const btn = dlg.getByRole('button', { name: 'Gerar relatório' });
  await C.shot(page, 'dialog', {
    settleMs: 700,
    rects: {
      dialog: dlg,
      mes: dlg.locator('#new-report-month'),
      modelo: dlg.getByRole('combobox', { name: 'Modelo do relatório' }),
      gerar: btn,
    },
  });
  await btn.click();
  await dlg.getByRole('button', { name: /Gerando/ }).waitFor();
  await C.shot(page, 'gerando', { settleMs: 0, rects: { gerar: dlg.getByRole('button', { name: /Gerando/ }) } });

  await page.waitForURL(/\/relatorios\/[0-9a-f-]{36}/, { timeout: 30000 });
  state.p2_report = page.url().split('/').pop();
  const titulo = page.getByLabel('Título do relatório');
  await titulo.waitFor();
  const toast = page.getByText('Relatório gerado.');
  await toast.waitFor();
  await away();
  const header = page.locator('header.rb-editor-header');
  const cell = (text) => page.locator('.rb-edit-cell', { hasText: text }).first();
  await C.shot(page, 'editor', {
    settleMs: 900,
    rects: {
      toast,
      header,
      titulo,
      capa: page.locator('.rb-edit-cell').first(),
      camadas: page.getByRole('complementary', { name: 'Camadas do relatório' }),
      widget: header.getByRole('button', { name: 'Adicionar widget', exact: true }),
      pdf: header.getByRole('button', { name: 'Exportar PDF' }),
      acoes: header.getByRole('button', { name: 'Ações do relatório' }),
      aparencia: header.getByRole('button', { name: /Aparência/ }),
    },
  });
  await toast.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  // ---- the summary: replace the automatic sentence with the agency's own reading
  const resumoCell = page.locator('.rb-edit-cell', { has: page.locator('.ProseMirror') }).first();
  await toTop(page, resumoCell, 150);
  await away();
  const kpis = page.locator('.rb-edit-cell', { hasText: 'Novos seguidores' }).first();
  await C.shot(page, 'kpis', {
    rects: {
      resumo: resumoCell,
      secao: page.getByLabel('Título da seção').first(),
      kpi1: kpis,
      kpisRow: { x: 0, y: 0, width: 0, height: 0 },
    },
  });
  const pm = resumoCell.locator('.ProseMirror');
  await pm.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  const rbox = await resumoCell.boundingBox();
  await C.typeShots(page, pm, RESUMO, 'type-resumo', {
    clear: false,
    every: 2,
    region: { x: rbox.x, y: rbox.y, width: rbox.width, height: rbox.height + 24 },
    pad: 6,
  });
  await C.shot(page, 'resumo-editando', {
    settleMs: 0,
    rects: {
      resumo: resumoCell,
      toolbar: page.getByRole('toolbar', { name: 'Formatação do texto' }),
      salvando: page.locator('.drawer-saving-indicator'),
    },
  });
  await page.locator('.drawer-saving-indicator').waitFor({ state: 'hidden', timeout: 15000 });
  await page.mouse.click(1380, 560); // blur (empty side area)
  await away();

  // ---- remove a card, then undo
  const cliques = cell('Cliques no link');
  await toTop(page, cliques, 260);
  await cliques.hover();
  await page.waitForTimeout(300);
  await C.shot(page, 'bloco-hover', {
    rects: {
      bloco: cliques,
      toolbar: cliques.locator('.rb-edit-toolbar'),
      excluir: cliques.getByRole('button', { name: 'Excluir bloco' }),
      largura: cliques.getByRole('button', { name: 'Aumentar largura' }),
      mover: cliques.getByRole('button', { name: 'Reordenar bloco' }),
    },
  });
  const excluirBox = await cliques.getByRole('button', { name: 'Excluir bloco' }).boundingBox();
  await cliques.getByRole('button', { name: 'Excluir bloco' }).click();
  const tExc = page.getByText('Bloco excluído.');
  await tExc.waitFor();
  await away();
  await C.shot(page, 'bloco-excluido', {
    settleMs: 400,
    rects: {
      toast: tExc,
      undoToast: page.locator('[data-sonner-toast]').getByRole('button', { name: 'Desfazer' }),
      undo: header.getByRole('button', { name: 'Desfazer' }),
      vazio: { x: excluirBox.x - 200, y: excluirBox.y, width: 230, height: 140 },
    },
  });
  await header.getByRole('button', { name: 'Desfazer' }).click();
  await cliques.waitFor();
  await away();
  await C.shot(page, 'bloco-volta', { settleMs: 600, rects: { bloco: cliques } });
  await tExc.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await page.locator('.drawer-saving-indicator').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

  // ---- widgets
  await header.getByRole('button', { name: 'Adicionar widget', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Adicionar widget' });
  await sheet.waitFor();
  await C.shot(page, 'widgets', { settleMs: 600, rects: { sheet } });
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });

  // ---- the rest of the report
  const posts = cell('Top publicações');
  const postsTitle = page.locator('.rb-edit-cell', { has: page.getByLabel('Título da seção') }).filter({ has: page.locator('input[value="Publicações"]') });
  await toTop(page, (await postsTitle.count()) ? postsTitle : posts, 150);
  await away();
  await C.shot(page, 'posts', { settleMs: 500, rects: { posts } });
  const aud = page.locator('.rb-edit-cell', { hasText: 'Gênero' }).first();
  await toTop(page, aud, 230);
  await away();
  await C.shot(page, 'audiencia', {
    settleMs: 500,
    rects: {
      genero: aud,
      idade: cell('Faixa etária'),
      cidades: cell('Cidades'),
      horarios: cell('Melhores horários para publicar'),
    },
  });

  // ---- PDF
  await header.getByRole('button', { name: 'Exportar PDF' }).click();
  await page.getByText('Gerando PDF').waitFor();
  await C.shot(page, 'pdf-gerando', {
    settleMs: 0,
    rects: { toast: page.getByText('Gerando PDF'), pdf: header.getByRole('button', { name: 'Exportar PDF' }) },
  });
  const popup = page.waitForEvent('popup');
  await page.getByText('PDF gerado.').waitFor();
  (await popup).close().catch(() => {});
  await away();
  await C.shot(page, 'pdf-ok', { settleMs: 300, rects: { toast: page.getByText('PDF gerado.'), pdf: header.getByRole('button', { name: 'Exportar PDF' }) } });
  await page.getByText('PDF gerado.').waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  // ---- save as template
  await header.getByRole('button', { name: 'Ações do relatório' }).click();
  const miSalvar = page.getByRole('menuitem', { name: 'Salvar como template' });
  await miSalvar.waitFor();
  await C.shot(page, 'menu', {
    settleMs: 300,
    rects: {
      salvar: miSalvar,
      aplicar: page.getByRole('menuitem', { name: 'Aplicar template' }),
      atualizar: page.getByRole('menuitem', { name: 'Atualizar dados' }),
      menu: page.getByRole('menu'),
    },
  });
  await miSalvar.click();
  const tdlg = page.getByRole('dialog', { name: 'Salvar como template' });
  await tdlg.waitFor();
  const nome = tdlg.getByLabel('Nome do template');
  await C.typeShots(page, nome, TEMPLATE, 'type-template');
  await tdlg.getByRole('checkbox', { name: 'Definir como padrão do workspace' }).click();
  await C.shot(page, 'template', {
    settleMs: 300,
    rects: {
      dialog: tdlg,
      nome,
      padrao: tdlg.getByRole('checkbox', { name: 'Definir como padrão do workspace' }),
      salvar: tdlg.getByRole('button', { name: 'Salvar', exact: true }),
    },
  });
  await tdlg.getByRole('button', { name: 'Salvar', exact: true }).click();
  const tTpl = page.getByText('Template salvo.');
  await tTpl.waitFor();
  await away();
  await C.shot(page, 'template-ok', { settleMs: 300, rects: { toast: tTpl } });

  // The template list lives in Configurações > Relatórios.
  await page.goto(`${CRM}/configuracao/relatorios`);
  const modelos = page.locator('.card', { has: page.getByText('Modelos de relatório', { exact: true }) }).first();
  await modelos.waitFor();
  await toTop(page, modelos, 30);
  await away();
  await C.shot(page, 'modelos', {
    settleMs: 700,
    rects: {
      modelos,
      nosso: modelos.getByText(TEMPLATE).first(),
      padrao: modelos.getByText('padrão', { exact: true }).first(),
      sistema: modelos.getByText('Padrão do sistema').first(),
    },
  });
  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();

  // ---- the client's side: Relatórios in the portal
  const tok = one(
    `select t.token, w.slug from client_hub_tokens t join workspaces w on w.id = t.conta_id where t.cliente_id = ${id} and t.is_active`,
  );
  const hub = await clientPage();
  const hubUrl = `${HUB}/${tok.slug}/hub/${tok.token}`;
  await hub.page.goto(hubUrl);
  const navRel = hub.page.getByRole('link', { name: 'Relatórios' }).first();
  await navRel.waitFor();
  await C.shot(hub.page, 'hub-home', { settleMs: 900, rects: { nav: navRel } });
  await navRel.click();
  const abrir = hub.page.getByRole('link', { name: /Abrir/ }).or(hub.page.getByRole('button', { name: /Abrir/ })).first();
  await abrir.waitFor();
  await C.shot(hub.page, 'hub-lista', {
    settleMs: 900,
    rects: { card: hub.page.locator('.hub-card').first(), abrir },
  });
  await abrir.click();
  await hub.page.waitForURL(/relatorios\/doc\//);
  await hub.page.getByText(RESUMO.slice(0, 30)).first().waitFor({ timeout: 15000 });
  await C.shot(hub.page, 'hub-doc', { settleMs: 1200, rects: {} });
  const resumoHub = hub.page.getByText(RESUMO.slice(0, 30)).first();
  await resumoHub.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await hub.page.waitForTimeout(500);
  await C.shot(hub.page, 'hub-doc-resumo', { settleMs: 600, rects: { resumo: resumoHub } });
  await hub.ctx.close();
}
