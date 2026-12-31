// Part 5, chapter 2: a fluxo for Instagram and TikTok. Entregas -> Novo -> Novo fluxo ->
// Padrão -> "O básico": client, name, "Plataformas deste fluxo" (TikTok on next to Instagram,
// the Geral hint), then straight through to "Criar Fluxo". The card's kebab -> Editar shows the
// same field later ("Posts já criados mantêm os destinos"), and the client's own dialog sets the
// default for posts avulsos.
import { CRM, chapter, settle, navLink } from '../lib.mjs';
import { sql, one, accounts } from '../db.mjs';
import { hideToasts } from './p5ch1.mjs';

export const FLUXO5 = 'Conteúdo Aurora';

export const chipRects = (scope) => ({
  ig: scope.getByRole('button', { name: /^Instagram/ }),
  tt: scope.getByRole('button', { name: /^TikTok/ }),
  geral: scope.getByRole('button', { name: /^Geral/ }),
  yt: scope.getByRole('button', { name: /YouTube/ }),
  hint: scope.getByText('Geral é conteúdo para baixar, sem publicação automática.'),
});

export default async function ({ state, saveState, ownerPage }) {
  const C = chapter('p5ch2');
  const M = accounts().member;
  sql(`delete from workflows where cliente_id = ${state.cliente_id}`);
  sql(`update clientes set plataformas_padrao = '{instagram}' where id = ${state.cliente_id}`);
  sql(`truncate rate_limit_log`);
  const { ctx, page } = await ownerPage();

  await page.goto(CRM + '/entregas');
  const novo = page.locator('[data-tour="novo-fluxo-btn"]');
  await novo.waitFor({ timeout: 20000 });
  await settle(page, 500);
  await page.mouse.move(1100, 600);
  await C.shot(page, 'entregas', { rects: { novo, entregas: navLink(page, 'Entregas') } });

  await novo.click();
  const miFluxo = page.getByRole('menuitem', { name: 'Novo fluxo' });
  await miFluxo.waitFor();
  await C.shot(page, 'novo-menu', { rects: { novo, fluxo: miFluxo } });
  await miFluxo.click();
  const dlg = page.getByRole('dialog', { name: /Novo Fluxo/ });
  const padrao = dlg.getByRole('button', { name: /Padrão/ });
  await padrao.waitFor();
  await settle(page, 300);
  await C.shot(page, 'wiz-1', { rects: { dialog: dlg, padrao } });
  await padrao.click();

  const cliente = dlg.getByLabel('Cliente');
  const nome = dlg.getByLabel('Nome do fluxo');
  const cont = dlg.getByRole('button', { name: 'Continuar →' });
  const plat = dlg.locator('#wizard-plataformas');
  await cliente.waitFor();
  await cliente.click();
  await page.getByRole('option', { name: 'Aurora Café' }).click();
  await page.getByRole('listbox').waitFor({ state: 'hidden' });
  await nome.fill('');
  await C.typeShots(page, nome, FLUXO5, 'type-nome');
  await plat.waitFor();
  await settle(page, 200);
  const rects = () => ({ dialog: dlg, cliente, nome, cont, plat, label: dlg.getByText('Plataformas deste fluxo'), ...chipRects(dlg) });
  await C.shot(page, 'basico', { rects: rects() });

  await dlg.getByRole('button', { name: /^TikTok/ }).click();
  await page.mouse.move(1200, 700);
  await settle(page, 200);
  await C.shot(page, 'basico-tt', { rects: rects() });

  // ---- through the rest of the wizard
  await cont.click();
  const bulk = dlg.getByLabel('Atribuir todas a…');
  await bulk.waitFor();
  await bulk.click();
  await page.getByRole('option', { name: M.nome }).click();
  await page.getByRole('listbox').waitFor({ state: 'hidden' }).catch(() => {});
  await cont.click();
  await dlg.getByRole('radiogroup', { name: 'Modo de prazo' }).waitFor();
  await cont.click();
  const criar = dlg.getByRole('button', { name: '✓ Criar Fluxo' });
  await criar.waitFor();
  await settle(page, 300);
  await C.shot(page, 'revisar', { rects: { dialog: dlg, criar, plataformas: dlg.getByText(/TikTok/).first() } });
  await criar.click();
  const toast = page.getByText('Fluxo criado com sucesso!');
  await toast.waitFor({ timeout: 15000 });
  await dlg.waitFor({ state: 'hidden' });
  const card = page.locator('[data-tour="wf-card"]').filter({ hasText: FLUXO5 });
  await card.waitFor();
  state.p5_workflow = one(`select id from workflows where cliente_id = ${state.cliente_id} and titulo = '${FLUXO5}'`).id;
  saveState();
  await page.mouse.move(1300, 760);
  await C.shot(page, 'criado', { settleMs: 500, rects: { toast, card } });
  await toast.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await hideToasts(page);

  // ---- editing the fluxo: same field, applies to the next posts
  const kebab = card.locator('.board-card-kebab');
  await kebab.click();
  const editar = page.getByRole('menuitem', { name: 'Editar' });
  await editar.waitFor();
  await C.shot(page, 'kebab', { rects: { card, kebab, editar } });
  await editar.click();
  const ed = page.getByRole('dialog', { name: 'Editar Fluxo' });
  await ed.waitFor();
  await settle(page, 300);
  await C.shot(page, 'editar', {
    rects: {
      dialog: ed,
      label: ed.getByText('Plataformas', { exact: true }),
      edHint: ed.getByText('Vale para os próximos posts. Posts já criados mantêm os destinos.'),
      ...chipRects(ed),
    },
  });
  await page.keyboard.press('Escape');
  await ed.waitFor({ state: 'hidden' });

  // ---- the client's default for posts avulsos
  await page.goto(`${CRM}/clientes/${state.cliente_id}`);
  const editarCli = page.getByRole('button', { name: 'Editar', exact: true }).first();
  await editarCli.waitFor({ timeout: 15000 });
  await settle(page, 400);
  await editarCli.click();
  const cd = page.getByRole('dialog').filter({ hasText: 'Plataformas dos posts avulsos' });
  await cd.waitFor();
  const label = cd.getByText('Plataformas dos posts avulsos');
  await label.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settle(page, 300);
  await C.shot(page, 'cliente-padrao', { rects: { dialog: cd, label, editarCli, ...chipRects(cd) } });
  await cd.getByRole('button', { name: /^TikTok/ }).click();
  await page.mouse.move(1300, 760);
  await settle(page, 200);
  const salvar = cd.getByRole('button', { name: /^Salvar/ });
  await C.shot(page, 'cliente-padrao-tt', { rects: { dialog: cd, label, salvar, ...chipRects(cd) } });
  await salvar.click();
  await cd.waitFor({ state: 'hidden', timeout: 15000 });
  await ctx.close();
}
