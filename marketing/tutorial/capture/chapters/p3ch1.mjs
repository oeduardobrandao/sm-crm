// Part 3 (Agenda), chapter 1: finding your way. Seeds part 3 first (seed-agenda.mjs) on top
// of ch0..ch2. Sidebar "Calendário" -> the Agenda page, its toolbar, the four views, and the
// side panel (mini calendar, Minha agenda / Toda a equipe, Pessoas).
import { CRM, chapter, settle, navLink } from '../lib.mjs';
import { seedAgenda, day } from '../seed-agenda.mjs';
import { openAgenda, pageToCalendar, gridTo, chip } from '../agenda-lib.mjs';

export const QUA = day(2).slice(0, 10); // the film opens on the week, with Wednesday as "current"

export const agendaRects = (page) => ({
  aside: page.locator('aside.agenda-aside'),
  criar: page.locator('aside.agenda-aside').getByRole('button', { name: 'Criar evento' }),
  minical: page.locator('aside.agenda-aside .rdp, aside.agenda-aside [role=grid]').first(),
  mostrar: page.getByRole('group', { name: 'Mostrar' }),
  minha: page.getByRole('radio', { name: 'Minha agenda' }),
  equipe: page.getByRole('radio', { name: 'Toda a equipe' }),
  pessoas: page.locator('aside.agenda-aside').getByText('Pessoas', { exact: true }),
  toolbar: page.locator('.agenda-toolbar'),
  hoje: page.getByRole('button', { name: 'Hoje' }),
  prev: page.getByRole('button', { name: 'Semana anterior' }),
  next: page.getByRole('button', { name: 'Próxima semana' }),
  periodo: page.locator('.agenda-toolbar__titulo'),
  visao: page.getByRole('group', { name: 'Visão' }),
  mes: page.getByRole('group', { name: 'Visão' }).getByRole('radio', { name: 'Mês' }),
  semana: page.getByRole('group', { name: 'Visão' }).getByRole('radio', { name: 'Semana' }),
  dia: page.getByRole('group', { name: 'Visão' }).getByRole('radio', { name: 'Dia' }),
  lista: page.getByRole('group', { name: 'Visão' }).getByRole('radio', { name: 'Lista' }),
  grid: page.locator('.agenda-fc'),
  allday: page.locator('.fc-daygrid-body').first(),
  planejamento: chip(page, 'Planejamento semanal'),
  pauta: chip(page, 'Reunião de pauta: Aurora'),
  relatorio: chip(page, 'Apresentação do relatório'),
  alinhamento: chip(page, 'Alinhamento de campanha'),
  captacao: chip(page, 'Captação de fotos: Loja'),
  ocupado: chip(page, 'Ocupado'),
  entrega: chip(page, 'Entrega do planejamento'),
});

export default async function ({ state, saveState, ownerPage }) {
  await seedAgenda(state);
  saveState();
  const C = chapter('p3ch1');
  const { ctx, page } = await ownerPage();

  // ---- sidebar: the rail expands on hover; the item is still called "Calendário".
  await page.goto(CRM + '/dashboard');
  await settle(page, 600);
  const cal = navLink(page, 'Calendário');
  await cal.hover();
  await page.waitForTimeout(500);
  await C.shot(page, 'nav', { rects: { calendario: cal, sidebar: page.locator('#sidebar') } });

  // ---- the page, top
  await openAgenda(page, { data: QUA });
  await page.mouse.move(1400, 790);
  await C.shot(page, 'top', {
    rects: {
      titulo: page.getByRole('heading', { name: 'Agenda', level: 1 }),
      sub: page.getByText('Eventos, reuniões e gravações da equipe.'),
      ...agendaRects(page),
    },
  });

  // ---- the week, framed
  await pageToCalendar(page);
  await gridTo(page, '08:30');
  await C.shot(page, 'week', { rects: agendaRects(page) });

  // ---- the views
  const visao = page.getByRole('group', { name: 'Visão' });
  await visao.getByRole('radio', { name: 'Mês' }).click();
  await settle(page, 500);
  await C.shot(page, 'month', { rects: agendaRects(page) });
  await visao.getByRole('radio', { name: 'Dia' }).click();
  await settle(page, 400);
  await gridTo(page, '08:30');
  await C.shot(page, 'day', {
    rects: { ...agendaRects(page), prev: page.getByRole('button', { name: 'Dia anterior' }), next: page.getByRole('button', { name: 'Próximo dia' }) },
  });
  await visao.getByRole('radio', { name: 'Lista' }).click();
  await settle(page, 400);
  await C.shot(page, 'list', { rects: agendaRects(page) });
  await visao.getByRole('radio', { name: 'Semana' }).click();
  await settle(page, 400);
  await gridTo(page, '08:30');

  // ---- Minha agenda / Toda a equipe
  await page.getByRole('radio', { name: 'Minha agenda' }).click();
  await settle(page, 500);
  await C.shot(page, 'minha', { rects: agendaRects(page) });
  await page.getByRole('radio', { name: 'Toda a equipe' }).click();
  await settle(page, 500);
  await gridTo(page, '08:30');
  await C.shot(page, 'equipe', { rects: agendaRects(page) });

  // Pessoas: hide Rafael for a moment.
  const rafael = page.locator('aside.agenda-aside').getByRole('checkbox', { name: /Rafael Nunes/ });
  await rafael.click();
  await settle(page, 400);
  await C.shot(page, 'sem-rafael', {
    rects: { ...agendaRects(page), rafael: page.locator('aside.agenda-aside label', { hasText: 'Rafael Nunes' }) },
  });
  await rafael.click();
  await settle(page, 300);
  await ctx.close();
}
