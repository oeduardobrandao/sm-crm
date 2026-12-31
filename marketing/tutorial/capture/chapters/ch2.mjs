// Chapter 2: add a client (Clientes -> Novo Cliente), open it, add its logo.
import path from 'node:path';
import { CRM, ROOT, chapter, navLink } from '../lib.mjs';
import { one } from '../db.mjs';

export const CLIENTE = {
  nome: 'Café Aurora',
  email: 'contato@cafeaurora.com.br',
  telefone: '(11) 3456-7890',
  plano: 'Gestão de Instagram',
  valor: '1800',
  dia: '10',
};

export default async function ({ state, ownerPage, OWNER_STATE }) {
  const C = chapter('ch2');
  const { ctx, page } = await ownerPage();

  await page.goto(CRM + '/dashboard');
  await navLink(page, 'Clientes').waitFor();
  await C.shot(page, 'nav', { rects: { clientes: navLink(page, 'Clientes') } });

  await navLink(page, 'Clientes').click();
  const novo = page.getByRole('button', { name: 'Novo Cliente' });
  await novo.waitFor();
  await page.getByText('Nenhum cliente encontrado.').waitFor();
  await C.shot(page, 'clientes-empty', {
    rects: {
      novo,
      meter: page.getByText(/0 de 15 clientes/),
      empty: page.getByText('Nenhum cliente encontrado.'),
      csv: page.getByRole('button', { name: 'Importar CSV' }).first(),
      title: page.getByRole('heading', { level: 1, name: 'Clientes' }),
    },
  });

  await novo.click();
  const dlg = page.getByRole('dialog', { name: 'Novo Cliente' });
  await dlg.waitFor();
  const f = {
    nome: dlg.getByLabel('Nome *'),
    email: dlg.getByLabel('E-mail'),
    telefone: dlg.getByLabel('Telefone'),
    plano: dlg.getByLabel('Plano'),
    valor: dlg.getByLabel('Valor Mensal (R$)'),
    dia: dlg.getByLabel('Dia de Pagamento (1-31)'),
    salvar: dlg.getByRole('button', { name: 'Salvar' }),
  };
  await C.shot(page, 'dlg-open', { rects: { dialog: dlg, ...f } });
  await C.typeShots(page, f.nome, CLIENTE.nome, 'type-nome');
  await C.typeShots(page, f.email, CLIENTE.email, 'type-email', { every: 2 });
  await f.telefone.fill(CLIENTE.telefone);
  await f.plano.fill(CLIENTE.plano);
  await f.valor.fill(CLIENTE.valor);
  await f.dia.fill(CLIENTE.dia);
  await C.shot(page, 'dlg-filled', { rects: { dialog: dlg, ...f } });

  await f.salvar.click();
  const toast = page.getByText('Cliente adicionado');
  await toast.waitFor();
  await dlg.waitFor({ state: 'hidden' });
  const row = page.getByRole('row', { name: new RegExp(CLIENTE.nome) });
  await row.waitFor();
  const link = page.locator('button.client-link', { hasText: CLIENTE.nome });
  await C.shot(page, 'saved', { settleMs: 200, rects: { toast, row, link, meter: page.getByText(/1 de 15 clientes/) } });

  const c = one(`select id from clientes where nome = '${CLIENTE.nome}' and conta_id = '${state.conta_id}'`);
  state.cliente_id = c.id;

  await link.click();
  await page.waitForURL(/\/clientes\/\d+\/visao-geral/);
  const tabs = page.getByRole('navigation', { name: 'Navegação da página' });
  await page.getByRole('heading', { level: 2, name: CLIENTE.nome }).waitFor();
  const group = (t) => tabs.locator('.cliente-tabs-nav__label', { hasText: t });
  await C.shot(page, 'detalhe', {
    rects: {
      header: page.locator('header.cliente-detalhe-header'),
      avatar: page.getByRole('button', { name: 'Alterar foto do cliente' }),
      name: page.getByRole('heading', { level: 2, name: CLIENTE.nome }),
      editar: page.locator('header.cliente-detalhe-header').getByRole('button', { name: 'Editar' }),
      tabs,
      gCliente: group('Cliente'),
      gCanais: group('Canais e análise'),
      gPortal: group('Portal do cliente'),
      gGestao: group('Gestão'),
      redes: tabs.getByRole('link', { name: 'Redes sociais' }),
      acesso: tabs.getByRole('link', { name: 'Acesso' }),
      info: page.locator('#sec-info'),
    },
  });

  await page.locator('.cliente-avatar-upload input[type=file]').setInputFiles(path.join(ROOT, '.work', 'assets', 'cafe-aurora-logo.png'));
  const ok = page.getByText('Foto atualizada!');
  await ok.waitFor({ timeout: 15000 });
  await page.locator('header.cliente-detalhe-header img').first().waitFor();
  await C.shot(page, 'foto', {
    settleMs: 300,
    rects: { avatar: page.getByRole('button', { name: 'Alterar foto do cliente' }), toast: ok, header: page.locator('header.cliente-detalhe-header') },
  });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
