// Part 3, chapter 4: everyday changes. Answering an invite (Lucas's meeting, dashed until
// answered), dragging a one-off meeting to another hour (toast with Desfazer), and editing
// one date of a recurring event (Editar evento -> scope dialog -> Este evento).
import { chapter, settle } from '../lib.mjs';
import { openAgenda, pageToCalendar, gridTo, chip, slotRect } from '../agenda-lib.mjs';
import { QUA, agendaRects } from './p3ch1.mjs';
import { day } from '../seed-agenda.mjs';

const TER = day(1).slice(0, 10);

// The event popover (Radix PopoverContent, role=dialog) by its title.
export const popover = (page, title) =>
  page.locator('[role="dialog"]').filter({ has: page.getByRole('heading', { name: title, includeHidden: true }) }).last();

export const popRects = (page, pop) => ({
  pop,
  editar: pop.getByRole('button', { name: 'Editar evento', includeHidden: true }),
  excluir: pop.getByRole('button', { name: 'Excluir evento', includeHidden: true }),
  mais: pop.getByRole('button', { name: 'Mais ações', includeHidden: true }),
  fechar: pop.getByRole('button', { name: 'Fechar', includeHidden: true }),
  participantes: pop.getByRole('list', { name: 'Participantes', includeHidden: true }),
  resposta: pop.getByRole('group', { name: 'Sua resposta', includeHidden: true }),
  sim: pop.getByRole('button', { name: 'Sim', exact: true, includeHidden: true }),
  entrar: pop.getByRole('link', { name: 'Entrar na reunião', includeHidden: true }),
  cliente: pop.getByText(/^Cliente:/),
  convidados: pop.getByText('Convidados', { exact: true }).locator('..'),
});

export default async function ({ ownerPage }) {
  const C = chapter('p3ch4');
  const { ctx, page } = await ownerPage();
  await openAgenda(page, { data: QUA });
  await pageToCalendar(page);
  await gridTo(page, '08:30');
  await C.shot(page, 'start', { rects: agendaRects(page) });

  // ---- an invite waiting for an answer
  await chip(page, 'Alinhamento de campanha').click();
  const pa = popover(page, 'Alinhamento de campanha');
  await pa.waitFor();
  await settle(page, 300);
  await C.shot(page, 'convite', { rects: { ...agendaRects(page), ...popRects(page, pa) } });
  await pa.getByRole('group', { name: 'Sua resposta' }).getByRole('button', { name: 'Sim' }).click();
  await settle(page, 500);
  await C.shot(page, 'convite-sim', { rects: { ...agendaRects(page), ...popRects(page, pa) } });
  await page.keyboard.press('Escape');
  await pa.waitFor({ state: 'hidden' });
  await page.mouse.move(1400, 790);
  await settle(page, 300);
  await C.shot(page, 'respondido', { rects: agendaRects(page) });

  // ---- drag: Tuesday 14:00 -> 16:00
  const ev = chip(page, 'Reunião de pauta: Aurora');
  const eb = await ev.boundingBox();
  const to = await slotRect(page, TER, '16:00');
  const grab = { x: eb.x + eb.width / 2, y: eb.y + 12 };
  const drop = { x: to.x + to.width / 2, y: to.y + 12 };
  await C.shot(page, 'arrastar', {
    rects: { ...agendaRects(page), destino: { x: to.x, y: to.y, width: to.width, height: eb.height }, grab: { x: grab.x, y: grab.y, width: 0, height: 0 } },
  });
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x, grab.y + 10, { steps: 3 });
  await page.mouse.move(drop.x, (grab.y + drop.y) / 2, { steps: 6 });
  await page.waitForTimeout(150);
  await C.shot(page, 'arrastando', { settleMs: 0 });
  await page.mouse.move(drop.x, drop.y, { steps: 6 });
  await page.waitForTimeout(150);
  await C.shot(page, 'arrastando2', { settleMs: 0 });
  await page.mouse.up();
  const movido = page.getByText('Evento movido');
  await movido.waitFor();
  await page.mouse.move(1400, 790);
  await settle(page, 300);
  await C.shot(page, 'movido', {
    settleMs: 0,
    rects: { ...agendaRects(page), toast: movido.locator('xpath=ancestor::li[1]'), desfazer: page.getByRole('button', { name: 'Desfazer' }) },
  });
  await movido.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

  // ---- recurring: change only this week's date
  await chip(page, 'Planejamento semanal').click();
  const pp = popover(page, 'Planejamento semanal');
  await pp.waitFor();
  await settle(page, 300);
  await C.shot(page, 'recorrente', { rects: { ...agendaRects(page), ...popRects(page, pp), regra: pp.getByText(/^Semanal|^Toda/) } });
  await pp.getByRole('button', { name: 'Editar evento' }).click();
  const dlg = page.locator('[role="dialog"]').filter({ hasText: 'Detalhes do evento' }).last();
  await dlg.getByText('Detalhes do evento').waitFor();
  await settle(page, 300);
  const role = (r, o = {}) => dlg.getByRole(r, { ...o, includeHidden: true });
  const FR = () => ({
    inicio: role('combobox', { name: 'Hora de início' }),
    fim: role('combobox', { name: 'Hora de fim' }),
    repetir: role('combobox', { name: 'Repetir' }),
    salvar: role('button', { name: 'Salvar' }),
  });
  await C.shot(page, 'editar', { rects: FR() });
  await dlg.getByRole('combobox', { name: 'Hora de início' }).click();
  const op = page.getByRole('option', { name: '10:30', exact: true });
  await op.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await C.shot(page, 'hora-lista', { rects: { ...FR(), op, lista: page.getByRole('listbox') } });
  await op.click();
  await page.waitForTimeout(300);
  await C.shot(page, 'hora-ok', { rects: FR() });
  await dlg.getByRole('button', { name: 'Salvar' }).click();
  const esc = page.getByRole('alertdialog');
  await esc.waitFor();
  await settle(page, 300);
  await C.shot(page, 'escopo', {
    rects: {
      esc,
      opcoes: esc.getByRole('radiogroup', { name: 'Aplicar a' }),
      esta: esc.getByText('Este evento', { exact: true }),
      seguintes: esc.getByText('Este e os seguintes', { exact: true }),
      todos: esc.getByText('Todos os eventos', { exact: true }),
      salvar: esc.getByRole('button', { name: 'Salvar' }),
    },
  });
  await esc.getByRole('button', { name: 'Salvar' }).click();
  const ok = page.getByText('Evento atualizado');
  await ok.waitFor();
  await page.mouse.move(1400, 790);
  await settle(page, 400);
  await gridTo(page, '08:30');
  await C.shot(page, 'atualizado', {
    settleMs: 0,
    rects: { ...agendaRects(page), toast: ok },
  });
  await ctx.close();
}
