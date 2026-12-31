// Part 4, chapter 5: from plan to production. Select rows -> "Criar fluxo" (the fluxo wizard,
// seeded with the rows) and "Criar posts individuais" for the rest. Converted rows show their
// post in "Produção"; the post shows "Da linha editorial de …" and the client's comments.
import { chapter, settle } from '../lib.mjs';
import { sql, accounts } from '../db.mjs';
import { openLinha, linhaRects, wide, unscroll } from './p4ch1.mjs';
import { crmRow, chipRects } from './p4ch4.mjs';
import { COMENTARIO } from './p4ch3.mjs';

const FLUXO_ROWS = ['Bastidores da torra', '5 jeitos', 'Café da manhã de domingo', 'Latte art'];
const AVULSO_ROWS = ['Enquete', 'Do grão à xícara', 'Bolo de laranja', 'Um dia na Aurora'];

export default async function ({ state, ownerPage }) {
  const C = chapter('p4ch5');
  const M = accounts().member;
  sql(`truncate rate_limit_log`);
  const { ctx, page } = await ownerPage();
  await wide(ctx);
  await openLinha(page, state);
  await unscroll(page);

  const check = async (t) => (await crmRow(page, t)).locator('input.linha-check');
  const bar = page.getByTestId('linha-selection-bar');
  const barRects = () => ({
    ...linhaRects(page),
    bar,
    count: bar.locator('.drawer-selection-bar-count'),
    criarFluxo: bar.getByRole('button', { name: 'Criar fluxo' }),
    criarPosts: bar.getByRole('button', { name: 'Criar posts individuais' }),
    limpar: bar.getByRole('button', { name: 'Limpar' }),
    checks: page.locator('td.linha-td--check'),
  });

  // ---- select the first two weeks
  await C.shot(page, 'inicio', { rects: { ...linhaRects(page), checks: page.locator('td.linha-td--check'), check1: await check(FLUXO_ROWS[0]) } });
  for (const t of FLUXO_ROWS) {
    await (await check(t)).check();
    await page.waitForTimeout(150);
  }
  await bar.waitFor();
  await page.mouse.move(1430, 800);
  await C.shot(page, 'selecao', {
    rects: { ...barRects(), check1: await check(FLUXO_ROWS[0]), check4: await check(FLUXO_ROWS[3]) },
  });

  // ---- Criar fluxo: the wizard, seeded
  await bar.getByRole('button', { name: 'Criar fluxo' }).click();
  const dlg = page.getByRole('dialog', { name: /Novo Fluxo/ });
  await dlg.waitFor();
  const seedNote = dlg.getByText(/da linha editorial de/).first();
  const padrao = dlg.getByRole('button', { name: /Padrão/ });
  await padrao.waitFor();
  await settle(page, 300);
  await C.shot(page, 'wiz-1', { rects: { dialog: dlg, seedNote, padrao, zero: dlg.getByRole('button', { name: /Começar do zero/ }) } });
  await padrao.click();
  const cliente = dlg.getByLabel('Cliente');
  const nome = dlg.getByLabel('Nome do fluxo');
  const cont = dlg.getByRole('button', { name: 'Continuar →' });
  await nome.waitFor();
  await settle(page, 300);
  await C.shot(page, 'wiz-2', { rects: { dialog: dlg, seedNote, cliente, nome, cont } });
  await cont.click();
  const bulk = dlg.getByLabel('Atribuir todas a…');
  await bulk.waitFor();
  await bulk.click();
  await page.getByRole('option', { name: M.nome }).click();
  await page.getByRole('listbox').waitFor({ state: 'hidden' }).catch(() => {});
  await settle(page, 300);
  await C.shot(page, 'wiz-3', { rects: { dialog: dlg, seedNote, bulk, cont } });
  await cont.click();
  await dlg.getByRole('radiogroup', { name: 'Modo de prazo' }).waitFor();
  await cont.click();
  const criar = dlg.getByRole('button', { name: /Criar fluxo com/ });
  await criar.waitFor();
  await settle(page, 300);
  await C.shot(page, 'wiz-5', {
    rects: { dialog: dlg, criar, seedPosts: dlg.locator('#wizard-seed-posts').locator('..') },
  });
  await criar.click();
  const ok = page.getByText(/Fluxo criado com/).first();
  await ok.waitFor({ timeout: 20000 });
  await dlg.waitFor({ state: 'hidden' });
  await page.locator('td.linha-td--producao a.linha-link').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await page.mouse.move(1430, 800);
  const toRight = () => page.locator('.linha-table-wrap').evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await unscroll(page);
  await C.shot(page, 'fluxo-ok', {
    settleMs: 0,
    rects: { ...linhaRects(page), toast: ok, convertidos: page.locator('tr.linha-row.is-convertido') },
  });
  await ok.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await toRight();
  await page.waitForTimeout(300);
  await C.shot(page, 'producao', {
    rects: {
      ...linhaRects(page),
      producao: page.locator('td.linha-td--producao').first(),
      link: page.locator('td.linha-td--producao a.linha-link').first(),
      thProducao: page.locator('th.linha-td--producao'),
    },
  });
  await unscroll(page);

  // ---- the rest as individual posts
  for (const t of AVULSO_ROWS) {
    await (await check(t)).check();
    await page.waitForTimeout(150);
  }
  await bar.waitFor();
  await page.mouse.move(1430, 800);
  await C.shot(page, 'selecao2', { rects: barRects() });
  await bar.getByRole('button', { name: 'Criar posts individuais' }).click();
  const pd = page.getByRole('dialog', { name: /Criar 4 posts individuais/ });
  await pd.waitFor();
  await settle(page, 300);
  const pdCriar = pd.getByRole('button', { name: /^Criar 4 posts/ });
  await C.shot(page, 'posts-dialog', {
    rects: { pd, pdCriar, processo: pd.locator('fieldset'), desc: pd.getByText(/Cada linha vira um post avulso/) },
  });
  await pdCriar.click();
  await pd.waitFor({ state: 'hidden', timeout: 20000 });
  const ok2 = page.getByText(/criados?/).first();
  await page.waitForTimeout(800);
  await page.mouse.move(1430, 800);
  await toRight();
  await page.waitForTimeout(300);
  await C.shot(page, 'tudo', {
    settleMs: 0,
    rects: { ...linhaRects(page), toast: ok2, producao: page.locator('td.linha-td--producao') },
  });
  await ok2.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  // ---- open a converted post
  const lr = await crmRow(page, COMENTARIO);
  const link = lr.locator('td.linha-td--producao a.linha-link');
  await scrollRow(lr);
  await toRight();
  await page.waitForTimeout(300);
  await C.shot(page, 'abrir', { rects: { ...linhaRects(page), row: lr, link } });
  await link.click();
  const origem = page.getByTestId('post-origem-linha');
  await origem.waitFor({ timeout: 20000 });
  await settle(page, 600);
  await origem.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await C.shot(page, 'post', {
    rects: {
      origem,
      chip: origem.getByRole('link', { name: /Da linha editorial de/ }),
      comentarios: origem.getByRole('region', { name: 'Comentários do cliente na linha editorial' }),
      drawer: page.getByRole('dialog').last(),
    },
  });
  await ctx.close();
}

const scrollRow = (loc) => loc.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
