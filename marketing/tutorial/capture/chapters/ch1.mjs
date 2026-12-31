// Chapter 1: add a team member (Equipe -> Adicionar Membro -> invite to the workspace).
import { CRM, chapter, settle, navLink } from '../lib.mjs';
import { accounts } from '../db.mjs';

export default async function ({ ownerPage, OWNER_STATE }) {
  const C = chapter('ch1');
  const M = accounts().member;
  const { ctx, page } = await ownerPage();

  await page.goto(CRM + '/dashboard');
  await navLink(page, 'Equipe').waitFor();
  await C.shot(page, 'nav', { rects: { equipe: navLink(page, 'Equipe'), sidebar: page.locator('#sidebar') } });

  await navLink(page, 'Equipe').click();
  const add = page.getByRole('button', { name: 'Adicionar Membro' });
  await add.waitFor();
  await C.shot(page, 'equipe-empty', {
    rects: {
      add,
      title: page.getByRole('heading', { name: 'Equipe', level: 1 }),
      table: page.locator('table').first(),
      empty: page.getByText('Nenhum membro encontrado.'),
    },
  });

  await add.click();
  const dlg = page.getByRole('dialog', { name: 'Adicionar Membro' });
  await dlg.waitFor();
  const nome = dlg.getByLabel('Nome *', { exact: true });
  const cargo = dlg.getByLabel('Cargo *', { exact: true });
  await C.shot(page, 'dlg-open', {
    rects: { dialog: dlg, nome, cargo, tipo: dlg.getByLabel('Tipo', { exact: true }), acesso: dlg.getByText('Acesso ao CRM') },
  });
  await C.typeShots(page, nome, M.nome, 'type-nome');
  await C.typeShots(page, cargo, M.cargo, 'type-cargo');

  // Bring the "Acesso ao CRM" section into view inside the dialog's scroller.
  await dlg.locator('[data-dialog-scroll]').evaluate((el) => (el.scrollTop = el.scrollHeight)).catch(() => {});
  const sw = dlg.getByRole('switch', { name: 'Convidar para o workspace' });
  await sw.waitFor();
  await page.waitForFunction((el) => !el.disabled, await sw.elementHandle(), { timeout: 10000 });
  await C.shot(page, 'dlg-access', {
    rects: { dialog: dlg, section: dlg.getByText('Acesso ao CRM'), switch: sw, meter: dlg.getByText(/vagas do plano usadas/) },
  });

  await sw.click();
  const email = dlg.getByLabel('Email *', { exact: true });
  await email.waitFor();
  await dlg.locator('[data-dialog-scroll]').evaluate((el) => (el.scrollTop = el.scrollHeight)).catch(() => {});
  const funcao = dlg.getByLabel('Função no workspace');
  const submit = dlg.getByRole('button', { name: 'Salvar e convidar' });
  await C.shot(page, 'dlg-invite-on', {
    rects: { dialog: dlg, switch: sw, meter: dlg.getByText(/vagas após este convite/), email, funcao, submit, note: dlg.getByText('A pessoa receberá um convite por e-mail') },
  });
  await C.typeShots(page, email, M.email, 'type-email');

  await funcao.click();
  const optAgente = page.getByRole('option', { name: 'Agente' });
  await optAgente.waitFor();
  await C.shot(page, 'funcao-open', {
    rects: { admin: page.getByRole('option', { name: 'Admin' }), agente: optAgente, list: page.getByRole('listbox') },
  });
  await optAgente.click();
  await C.shot(page, 'dlg-ready', { rects: { dialog: dlg, funcao, submit, email } });

  await submit.click();
  const toast = page.getByText(/Convite enviado para/);
  await toast.waitFor({ timeout: 15000 });
  await dlg.waitFor({ state: 'hidden' });
  const row = page.getByRole('row', { name: new RegExp(M.nome) });
  await row.waitFor();
  await C.shot(page, 'saved', {
    settleMs: 200,
    rects: { toast, row, badge: row.getByText('convite pendente'), add },
  });
  await page.getByText(/Convite enviado para/).waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await C.shot(page, 'saved-clean', { rects: { row, badge: row.getByText('convite pendente') } });

  // Where invites and roles are managed.
  await page.goto(CRM + '/configuracao/membros');
  await page.getByText('Membros do Workspace').waitFor();
  await page.getByText(M.email).first().waitFor();
  await C.shot(page, 'config-membros', {
    rects: {
      card: page.locator('.card', { hasText: 'Membros do Workspace' }).first(),
      invite: page.getByText(M.email).first(),
      convites: page.getByText('Convites', { exact: true }),
      reenviar: page.getByRole('button', { name: 'Reenviar' }).first(),
      convidar: page.getByRole('button', { name: 'Convidar' }).first(),
      nav: page.getByRole('navigation', { name: 'Seções de configurações' }),
    },
  });

  await settle(page, 50);
  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
