// Chapter 4: create a Fluxo (Entregas -> Novo -> Novo fluxo, the 5-step wizard) and read the card.
import { CRM, chapter, navLink } from '../lib.mjs';
import { sql, one, accounts } from '../db.mjs';

export const FLUXO = 'Posts de Outubro';

export default async function ({ state, ownerPage, OWNER_STATE }) {
  const C = chapter('ch4');
  const M = accounts().member;
  sql(`delete from workflows where cliente_id = ${state.cliente_id}`);
  const { ctx, page } = await ownerPage();

  await page.goto(CRM + '/dashboard');
  await navLink(page, 'Entregas').waitFor();
  await C.shot(page, 'nav', { rects: { entregas: navLink(page, 'Entregas'), fluxos: navLink(page, 'Fluxos') } });

  await navLink(page, 'Entregas').click();
  const novo = page.locator('[data-tour="novo-fluxo-btn"]');
  await page.getByRole('heading', { level: 1, name: 'Entregas' }).waitFor();
  await novo.waitFor();
  await page.locator('.board-column').first().waitFor();
  await C.shot(page, 'entregas-empty', {
    settleMs: 600,
    rects: {
      title: page.getByRole('heading', { level: 1, name: 'Entregas' }),
      novo,
      tab: page.getByRole('tab', { name: /PADRÃO/ }),
      columns: page.locator('.board-rows-wrapper').first(),
      col1: page.locator('.board-column').first(),
      views: page.getByRole('tablist', { name: 'Modos de visualização' }),
    },
  });

  await novo.click();
  const miFluxo = page.getByRole('menuitem', { name: 'Novo fluxo' });
  await miFluxo.waitFor();
  await C.shot(page, 'novo-menu', { rects: { novo, fluxo: miFluxo, avulso: page.getByRole('menuitem', { name: 'Post avulso' }) } });

  await miFluxo.click();
  const dlg = page.getByRole('dialog', { name: /Novo Fluxo/ });
  await dlg.waitFor();
  const padrao = dlg.getByRole('button', { name: /Padrão/ });
  await padrao.waitFor();
  await C.shot(page, 'wiz-1', {
    rects: {
      dialog: dlg,
      defs: dlg.getByText(/Fluxo · o ciclo de trabalho/).locator('..'),
      padrao,
      zero: dlg.getByRole('button', { name: /Começar do zero/ }),
      sugeridos: dlg.getByText('Sugeridos', { exact: true }),
      mensais: dlg.getByRole('button', { name: /Posts mensais/ }),
    },
  });

  await padrao.click();
  const cliente = dlg.getByLabel('Cliente');
  const nome = dlg.getByLabel('Nome do fluxo');
  const rec = dlg.getByRole('switch', { name: 'Fluxo recorrente' });
  const cont = dlg.getByRole('button', { name: 'Continuar →' });
  await cliente.waitFor();
  await C.shot(page, 'wiz-2', { rects: { dialog: dlg, cliente, nome, rec, cont } });

  await cliente.click();
  const opt = page.getByRole('option', { name: 'Café Aurora' });
  await opt.waitFor();
  await C.shot(page, 'wiz-2-cliente', { rects: { opt, cliente, list: page.getByRole('listbox') } });
  await opt.click();
  await C.typeShots(page, nome, FLUXO, 'type-nome');
  await rec.click();
  await C.shot(page, 'wiz-2-ok', {
    rects: { dialog: dlg, cliente, nome, rec, recText: dlg.getByText(/o Mesaas oferece criar o próximo ciclo/), cont },
  });

  await cont.click();
  const bulk = dlg.getByLabel('Atribuir todas a…');
  await bulk.waitFor();
  const etapas = dlg.getByText(/^Etapas · \d+/);
  const aprov = dlg.getByText('Etapa especial: envia os posts para aprovação no portal do cliente (Hub).').first();
  await C.shot(page, 'wiz-3', {
    rects: { dialog: dlg, bulk, etapas, chips: dlg.getByRole('button', { name: /Briefing/ }).locator('..'), aprov },
  });

  await bulk.click();
  const optM = page.getByRole('option', { name: M.nome });
  await optM.waitFor();
  await C.shot(page, 'wiz-3-bulk', { rects: { opt: optM, bulk } });
  await optM.click();
  const rows = dlg.getByLabel('Responsável');
  await rows.first().waitFor();
  await C.shot(page, 'wiz-3-ok', {
    rects: {
      dialog: dlg,
      bulk,
      resp1: rows.nth(0),
      prazo1: dlg.getByLabel('Prazo em dias').first(),
      tipo1: dlg.getByLabel('Tipo de prazo').first(),
      aprovBtn: dlg.getByRole('button', { name: 'Aprovação externa' }).nth(1),
      aprov,
      cont,
    },
  });

  await cont.click();
  const modo = dlg.getByRole('radiogroup', { name: 'Modo de prazo' });
  await modo.waitFor();
  await C.shot(page, 'wiz-4', {
    rects: {
      dialog: dlg,
      modo,
      duracao: dlg.getByRole('radio', { name: /Duração por etapa/ }),
      fixas: dlg.getByRole('radio', { name: /Datas fixas/ }),
      entrega: dlg.getByRole('radio', { name: /Data de entrega do cliente/ }),
      cont,
    },
  });

  await cont.click();
  const criar = dlg.getByRole('button', { name: '✓ Criar Fluxo' });
  await criar.waitFor();
  await C.shot(page, 'wiz-5', {
    rects: {
      dialog: dlg,
      criar,
      resumo: dlg.getByText('Revisar e criar'),
      salvarModelo: dlg.getByRole('checkbox', { name: /Salvar estas etapas como um modelo novo/ }),
    },
  });

  await criar.click();
  const toast = page.getByText('Fluxo criado com sucesso!');
  await toast.waitFor({ timeout: 15000 });
  await dlg.waitFor({ state: 'hidden' });
  const card = page.locator('[data-tour="wf-card"]').filter({ hasText: FLUXO });
  await card.waitFor();
  await C.shot(page, 'criado', { settleMs: 600, rects: { toast, card, col1: page.locator('.board-column').first() } });
  await toast.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  state.workflow_id = one(`select id from workflows where cliente_id = ${state.cliente_id} and titulo = '${FLUXO}'`).id;
  const cols = page.locator('.board-column-title');
  await C.shot(page, 'kanban', {
    rects: {
      card,
      cliente: card.getByText('Café Aurora').first(),
      titulo: card.locator('.board-card-title'),
      prazo: card.locator('[data-tour="wf-deadline"]'),
      progresso: card.getByRole('progressbar', { name: 'Progresso do fluxo' }),
      posts: card.locator('[title="Posts do fluxo"]'),
      avancar: card.getByRole('button', { name: 'Concluir etapa e avançar' }),
      col1: page.locator('.board-column').nth(0),
      col2: page.locator('.board-column').nth(1),
      col3: page.locator('.board-column').nth(2),
      col4: page.locator('.board-column').nth(3),
      col5: page.locator('.board-column').nth(4),
      t1: cols.nth(0),
      t2: cols.nth(1),
      t5: cols.nth(4),
      tab: page.getByRole('tab', { name: /PADRÃO/ }),
    },
  });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
