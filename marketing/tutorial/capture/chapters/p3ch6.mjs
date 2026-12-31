// Part 3, chapter 6: the client's side. Aurora Café opens its portal (no login): the home's
// "aguardando sua resposta" banner, Próximos eventos and the calendar's event pills, then
// Agenda: confirms the recurring meeting and asks to move the pauta meeting. Back in the
// CRM, the request shows in the event and the team accepts it.
import { CRM, HUB, chapter, settle } from '../lib.mjs';
import { sql } from '../db.mjs';
import { day } from '../seed-agenda.mjs';
import { openAgenda, pageToCalendar, gridTo, chip } from '../agenda-lib.mjs';
import { QUA, agendaRects } from './p3ch1.mjs';
import { QUINZENAL } from './p3ch3.mjs';
import { popover, popRects } from './p3ch4.mjs';

const PAUTA = 'Reunião de pauta: Aurora Café';
const NOVA_DATA = day(3).slice(0, 10); // Thursday
const NOVA_HORA = '09:00';

const scrollTo = (loc, block = 'start') =>
  loc.evaluate((el, block) => el.scrollIntoView({ block, behavior: 'instant' }), block);

export default async function ({ state, ownerPage, clientPage }) {
  const C = chapter('p3ch6');
  sql(`truncate rate_limit_log; delete from agenda_remarcacoes where conta_id = '${state.conta_id}';`);
  let { ctx, page } = await clientPage();
  const hub = `${HUB}/${state.hub_slug}/hub/${state.hub_token}`;
  await page.goto(hub);
  await page.getByText(/Olá, /).first().waitFor({ timeout: 20000 });
  await page.getByText('Próximos eventos').first().waitFor({ timeout: 15000 });
  await settle(page, 800);
  const aside = page.locator('aside').first();
  const homeRects = () => ({
    aside,
    navAgenda: aside.getByRole('link', { name: /^Agenda/ }),
    banner: page.getByText(/aguardando sua resposta/).first(),
    proximos: page.getByText('Próximos eventos').first().locator('xpath=ancestor::*[contains(@class,"hub-card")][1]'),
    verAgenda: page.getByRole('link', { name: 'Ver agenda' }),
  });
  await C.shot(page, 'home', { rects: homeRects() });

  // The home calendar: event pills on the days.
  const calCard = page.getByText('Próximas publicações').first().locator('xpath=ancestor::*[contains(@class,"hub-card")][1]');
  await scrollTo(calCard, 'center');
  await page.waitForTimeout(400);
  await C.shot(page, 'home-cal', {
    rects: { cal: calCard, pill: page.getByText(/^\d+ eventos?$/).first() },
  });

  // ---- Agenda
  await scrollTo(page.locator('body'));
  await aside.getByRole('link', { name: /^Agenda/ }).click();
  await page.getByRole('heading', { name: 'Agenda' }).first().waitFor();
  await page.getByRole('article', { name: QUINZENAL }).first().waitFor();
  await settle(page, 500);
  const card = (t) => page.getByRole('article', { name: t }).first();
  const cardRects = (t, p = '') => ({
    [p + 'card']: card(t),
    [p + 'confirmar']: card(t).getByRole('button', { name: 'Confirmar' }),
    [p + 'naoVou']: card(t).getByRole('button', { name: 'Não vou' }),
    [p + 'entrar']: card(t).getByRole('link', { name: 'Entrar na reunião' }).or(card(t).getByRole('button', { name: 'Entrar na reunião' })),
    [p + 'mais']: card(t).getByRole('button', { name: 'Mais opções' }),
    [p + 'status']: card(t).getByText(/Aguardando sua resposta|Confirmado|Sem resposta|Você recusou/),
  });
  await C.shot(page, 'agenda', {
    rects: { ...cardRects(PAUTA, 'p_'), ...cardRects(QUINZENAL, 'q_'), titulo: page.getByRole('heading', { name: 'Agenda' }).first() },
  });

  await card(QUINZENAL).getByRole('button', { name: 'Confirmar' }).click();
  await card(QUINZENAL).getByText('Confirmado').waitFor();
  await settle(page, 300);
  await C.shot(page, 'confirmado', { rects: { ...cardRects(PAUTA, 'p_'), ...cardRects(QUINZENAL, 'q_') } });

  // Pedir para remarcar
  await card(PAUTA).getByRole('button', { name: 'Mais opções' }).click();
  const menu = page.getByRole('group', { name: 'Mais opções' });
  await menu.waitFor();
  await C.shot(page, 'menu', {
    rects: {
      ...cardRects(PAUTA, 'p_'),
      menu,
      remarcar: menu.getByText('Pedir para remarcar'),
      google: menu.getByText('Adicionar ao Google Agenda'),
      ics: menu.getByText('Baixar .ics'),
    },
  });
  await menu.getByText('Pedir para remarcar').click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('#remarcar-data').waitFor();
  await settle(page, 300);
  const RR = () => ({
    dlg,
    data: dlg.locator('#remarcar-data'),
    hora: dlg.locator('#remarcar-hora'),
    msg: dlg.locator('#remarcar-mensagem'),
    enviar: dlg.getByRole('button', { name: 'Enviar pedido' }),
  });
  await C.shot(page, 'remarcar', { rects: RR() });
  await dlg.locator('#remarcar-data').fill(NOVA_DATA);
  await dlg.locator('#remarcar-hora').fill(NOVA_HORA);
  await page.waitForTimeout(200);
  await C.shot(page, 'remarcar-data', { rects: RR() });
  await C.typeShots(page, dlg.locator('#remarcar-mensagem'), 'Na terça estou viajando. Pode ser na quinta?', 'type-msg', {
    every: 2,
  });
  await C.shot(page, 'remarcar-ok', { rects: RR() });
  await dlg.getByRole('button', { name: 'Enviar pedido' }).click();
  await dlg.waitFor({ state: 'hidden' });
  await card(PAUTA).getByText(/Aguardando a equipe/).waitFor();
  await settle(page, 300);
  await C.shot(page, 'pedido', {
    rects: { ...cardRects(PAUTA, 'p_'), pedido: card(PAUTA).getByText(/Aguardando a equipe/), cancelar: card(PAUTA).getByRole('button', { name: 'Cancelar pedido' }) },
  });
  await ctx.close();

  // ---- CRM: the request in the event
  ({ ctx, page } = await ownerPage());
  await openAgenda(page, { data: QUA });
  await pageToCalendar(page);
  await gridTo(page, '13:30');
  await C.shot(page, 'crm', { rects: { ...agendaRects(page), pauta: chip(page, PAUTA) } });
  await chip(page, PAUTA).click();
  const pop = popover(page, PAUTA);
  await pop.waitFor();
  const pedido = pop.getByRole('group', { name: 'Pedido de remarcação', includeHidden: true });
  await pedido.waitFor();
  await settle(page, 300);
  await C.shot(page, 'crm-pedido', {
    rects: {
      ...popRects(page, pop),
      pedido,
      aceitar: pedido.getByRole('button', { name: 'Aceitar', includeHidden: true }),
      recusar: pedido.getByRole('button', { name: 'Recusar', includeHidden: true }),
    },
  });
  await pedido.getByRole('button', { name: 'Aceitar' }).click();
  const ok = page.getByText('Remarcação aceita');
  await ok.waitFor();
  await page.keyboard.press('Escape').catch(() => {});
  await page.mouse.move(1400, 790);
  await settle(page, 500);
  await gridTo(page, '08:30');
  await C.shot(page, 'crm-aceito', {
    settleMs: 0,
    rects: { ...agendaRects(page), toast: ok, pauta: chip(page, PAUTA) },
  });
  await ctx.close();
}
