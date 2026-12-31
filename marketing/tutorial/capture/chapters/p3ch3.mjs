// Part 3, chapter 3: "Mais opções", the full form. A recurring client meeting: custom
// repetition (every 2 weeks, 6 times), the client + "Compartilhar com o cliente", a meeting
// link, an extra reminder, a teammate and an external guest. Saved for real (the Hub and
// the guest page use it in chapters 6 and 7).
import { chapter, settle } from '../lib.mjs';
import { day } from '../seed-agenda.mjs';
import { openAgenda, pageToCalendar, gridTo, chip, slotRect } from '../agenda-lib.mjs';
import { QUA, agendaRects } from './p3ch1.mjs';

export const QUINZENAL = 'Reunião quinzenal: Aurora Café';
export const CONVIDADA = 'renata@estudiokora.com.br';
const SEX = day(4).slice(0, 10);

export default async function ({ state, ownerPage }) {
  const C = chapter('p3ch3');
  const { ctx, page } = await ownerPage();
  await openAgenda(page, { data: QUA });
  await pageToCalendar(page);
  await gridTo(page, '08:30');

  // Friday 14:00, one click (the quick card makes it an hour).
  const s = await slotRect(page, SEX, '14:00');
  await C.shot(page, 'start', { rects: { ...agendaRects(page), slot: s } });
  await page.mouse.click(s.x + s.width / 2, s.y + s.height / 2);
  const card = page.locator('.agenda-rapido');
  await card.waitFor();
  await page.waitForTimeout(300);
  const titulo = card.getByRole('textbox', { name: 'Título' });
  const cb = await card.boundingBox();
  await C.typeShots(page, titulo, QUINZENAL, 'type-titulo', { region: cb });
  await C.shot(page, 'rapido', {
    rects: { card, mais: card.getByRole('button', { name: 'Mais opções' }), repetir: card.locator('.agenda-rapido__repetir') },
  });

  // ---- the full form
  await card.getByRole('button', { name: 'Mais opções' }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Salvar' }) }).last();
  await dlg.getByText('Detalhes do evento').waitFor();
  await settle(page, 400);
  const F = () => ({
    dlg,
    titulo: dlg.getByRole('textbox', { name: 'Título' }),
    salvar: dlg.getByRole('button', { name: 'Salvar' }),
    fechar: dlg.getByRole('button', { name: 'Fechar' }).first(),
    quando: dlg.getByRole('combobox', { name: 'Hora de início' }),
    diaInteiro: dlg.getByText('Dia inteiro', { exact: true }),
    repetir: dlg.getByRole('combobox', { name: 'Repetir' }),
    detalhes: dlg.getByText('Detalhes do evento').locator('xpath=ancestor::section[1]'),
    tipo: dlg.getByRole('combobox', { name: 'Tipo' }),
    cliente: dlg.getByRole('combobox', { name: 'Cliente' }),
    compartilhar: dlg.getByText('Compartilhar com o cliente').locator('xpath=ancestor::div[2]'),
    local: dlg.getByLabel('Local'),
    link: dlg.getByPlaceholder('https://'),
    lembretes: dlg.getByText('Lembretes', { exact: true }).locator('xpath=ancestor::div[2]'),
    addLembrete: dlg.getByRole('button', { name: 'Adicionar lembrete' }),
    privado: dlg.getByText('Evento privado', { exact: true }).locator('xpath=ancestor::div[2]'),
    descricao: dlg.getByText('Descrição', { exact: true }),
    participantes: dlg.getByText('Participantes', { exact: true }).locator('xpath=ancestor::section[1]'),
    addPessoa: dlg.getByRole('button', { name: 'Adicionar pessoa da equipe' }),
    convidados: dlg.getByText('Convidados externos', { exact: true }),
    email: dlg.getByRole('textbox', { name: 'E-mail do convidado' }),
  });
  await C.shot(page, 'form', { rects: F() });

  // Repetir: the presets, then Personalizar…
  await dlg.getByRole('combobox', { name: 'Repetir' }).click();
  const lista = page.getByRole('listbox');
  await lista.waitFor();
  await C.shot(page, 'repetir-lista', {
    rects: { ...F(), lista, personalizar: page.getByRole('option', { name: 'Personalizar…' }) },
  });
  await page.getByRole('option', { name: 'Personalizar…' }).click();
  const rp = page.getByRole('dialog', { name: 'Repetição personalizada' });
  await rp.waitFor();
  await settle(page, 300);
  const RP = () => ({
    rp,
    cada: rp.getByLabel('Repetir a cada'),
    unidade: rp.getByRole('combobox', { name: 'Unidade da repetição' }),
    dias: rp.getByText('Nos dias').locator('..'),
    termina: rp.getByText('Termina', { exact: true }).locator('..'),
    apos: rp.getByText('Após', { exact: true }),
    contagem: rp.getByRole('textbox', { name: 'Número de ocorrências' }),
    resumo: rp.getByRole('status'),
    concluir: rp.getByRole('button', { name: 'Concluir' }),
  });
  await C.shot(page, 'custom', { rects: RP() });
  await rp.getByLabel('Repetir a cada').fill('2');
  await page.waitForTimeout(200);
  await C.shot(page, 'custom-2', { rects: RP() });
  await rp.getByText('Após', { exact: true }).click();
  await rp.getByRole('textbox', { name: 'Número de ocorrências' }).fill('6');
  await page.waitForTimeout(200);
  await C.shot(page, 'custom-ok', { rects: RP() });
  await rp.getByRole('button', { name: 'Concluir' }).click();
  await rp.waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
  await C.shot(page, 'repete', { rects: F() });

  // Cliente + Compartilhar com o cliente
  await dlg.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('listbox').waitFor();
  await C.shot(page, 'cliente-lista', {
    rects: { ...F(), lista: page.getByRole('listbox'), aurora: page.getByRole('option', { name: 'Aurora Café' }) },
  });
  await page.getByRole('option', { name: 'Aurora Café' }).click();
  await dlg.getByText('Compartilhar com o cliente').waitFor();
  await page.waitForTimeout(300);
  await C.shot(page, 'cliente', { rects: F() });
  await dlg.getByRole('switch', { name: 'Compartilhar com o cliente' }).click();
  await page.waitForTimeout(300);
  await C.shot(page, 'compartilhar', { rects: F() });

  // Link da reunião
  await C.typeShots(page, dlg.getByPlaceholder('https://'), 'https://meet.google.com/aur-quinz-cafe', 'type-link', {
    every: 2,
  });

  // Lembretes: + 1 dia antes
  await dlg.getByRole('button', { name: 'Adicionar lembrete' }).click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  await C.shot(page, 'lembrete-menu', {
    rects: { ...F(), menu, umDia: page.getByRole('menuitem', { name: '1 dia antes' }) },
  });
  await page.getByRole('menuitem', { name: '1 dia antes' }).click();
  await page.waitForTimeout(300);
  await C.shot(page, 'lembretes', { rects: F() });

  // Participantes: Bianca
  await dlg.getByRole('button', { name: 'Adicionar pessoa da equipe' }).click();
  await page.getByPlaceholder('Buscar pessoa').waitFor();
  await C.shot(page, 'pessoas', {
    rects: { ...F(), bianca: page.getByRole('option', { name: /Bianca Alves/ }) },
  });
  await page.getByRole('option', { name: /Bianca Alves/ }).click();
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  if (!(await dlg.isVisible())) throw new Error('form closed with the people list');
  await C.shot(page, 'participante', { rects: { ...F(), chipBianca: dlg.getByText('Bianca Alves') } });

  // Convidados externos
  const email = dlg.getByRole('textbox', { name: 'E-mail do convidado' });
  const eb = await email.boundingBox();
  await C.typeShots(page, email, CONVIDADA, 'type-email', { region: eb, every: 2 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await C.shot(page, 'convidado', { rects: { ...F(), chipRenata: dlg.getByText(CONVIDADA) } });

  // Salvar
  await dlg.getByRole('button', { name: 'Salvar' }).click();
  const toast = page.getByText('Evento criado');
  await toast.waitFor();
  await settle(page, 400);
  await gridTo(page, '08:30');
  await C.shot(page, 'salvo', {
    settleMs: 0,
    rects: { ...agendaRects(page), toast, novo: chip(page, QUINZENAL) },
  });
  // Two weeks later, the next one.
  await page.getByRole('button', { name: 'Próxima semana' }).click();
  await page.getByRole('button', { name: 'Próxima semana' }).click();
  await settle(page, 400);
  await gridTo(page, '08:30');
  await C.shot(page, 'proxima', { rects: { ...agendaRects(page), novo: chip(page, QUINZENAL) } });
  state.ev_quinzenal = Number(
    (await import('../db.mjs')).sql(
      `select o.id from agenda_ocorrencias o join agenda_eventos e on e.id = o.evento_id
       where e.titulo = '${QUINZENAL}' and e.conta_id = '${state.conta_id}' order by o.inicio limit 1`,
    ),
  );
  await ctx.close();
}
