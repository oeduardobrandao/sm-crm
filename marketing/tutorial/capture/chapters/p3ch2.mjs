// Part 3, chapter 2: quick create. Drag over empty slots -> the quick card: title, type,
// a person, a place (address suggestions answered here: no Geoapify key locally), Salvar.
import { chapter, settle } from '../lib.mjs';
import { day } from '../seed-agenda.mjs';
import { openAgenda, pageToCalendar, gridTo, chip, slotRect } from '../agenda-lib.mjs';
import { QUA, agendaRects } from './p3ch1.mjs';

export const GRAVACAO = 'Gravação de reels: Aurora Café';

// What geo-autocomplete returns for the address typed on camera.
const SUGESTOES = [
  { rotulo: 'Rua Harmonia, 512, Vila Madalena, São Paulo - SP', linha1: 'Rua Harmonia, 512', linha2: 'Vila Madalena, São Paulo - SP' },
  { rotulo: 'Rua Harmonia, 512, Sumarezinho, São Paulo - SP', linha1: 'Rua Harmonia, 512', linha2: 'Sumarezinho, São Paulo - SP' },
  { rotulo: 'Rua Harmonia, 51, Vila Madalena, São Paulo - SP', linha1: 'Rua Harmonia, 51', linha2: 'Vila Madalena, São Paulo - SP' },
];
export async function routeGeo(ctx) {
  await ctx.route('**/functions/v1/geo-autocomplete**', (r) =>
    r.request().method() === 'OPTIONS'
      ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
      : r.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ sugestoes: SUGESTOES }),
        }),
  );
}

export default async function ({ ownerPage }) {
  const C = chapter('p3ch2');
  const { ctx, page } = await ownerPage();
  await routeGeo(ctx);
  await openAgenda(page, { data: QUA });
  await pageToCalendar(page);
  await gridTo(page, '08:30');

  // Wednesday 11:00 -> 13:00, dragged.
  const a = await slotRect(page, QUA, '11:00');
  const b = await slotRect(page, QUA, '12:30');
  await C.shot(page, 'start', {
    rects: { ...agendaRects(page), slotA: a, slotB: b, col: { x: a.x, y: a.y, width: a.width, height: b.y + b.height - a.y } },
  });
  await page.mouse.move(a.x + a.width / 2, a.y + 4);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + 30, { steps: 4 });
  await page.mouse.move(a.x + a.width / 2, b.y + b.height - 4, { steps: 8 });
  await page.waitForTimeout(250);
  await C.shot(page, 'drag', { settleMs: 0, rects: { col: { x: a.x, y: a.y, width: a.width, height: b.y + b.height - a.y } } });
  await page.mouse.up();
  const card = page.locator('.agenda-rapido');
  await card.waitFor();
  await page.waitForTimeout(400);
  const rapidoRects = () => ({
    card,
    titulo: card.getByRole('textbox', { name: 'Título' }),
    tipos: card.getByRole('group', { name: 'Tipo' }),
    gravacao: card.getByRole('radio', { name: 'Gravação' }),
    quando: card.locator('.agenda-rapido__quando'),
    repetir: card.locator('.agenda-rapido__repetir'),
    pessoa: card.getByRole('button', { name: 'Adicionar pessoa da equipe' }),
    local: card.getByRole('combobox', { name: 'Local' }).or(card.getByLabel('Local')),
    mais: card.getByRole('button', { name: 'Mais opções' }),
    salvar: card.getByRole('button', { name: 'Salvar' }),
    rascunho: chip(page, 'Sem título').or(chip(page, 'Gravação de')),
  });
  await C.shot(page, 'rapido', { rects: rapidoRects() });

  // Title, typed: the draft chip in the grid follows along, so the crop covers both.
  const cb = await card.boundingBox();
  const rb = await chip(page, 'Sem título').boundingBox();
  const x0 = Math.min(cb.x, rb.x);
  const y0 = Math.min(cb.y, rb.y);
  await C.typeShots(page, card.getByRole('textbox', { name: 'Título' }), GRAVACAO, 'type-titulo', {
    region: { x: x0, y: y0, width: cb.x + cb.width - x0, height: Math.max(cb.y + cb.height, rb.y + rb.height) - y0 },
  });
  await C.shot(page, 'titulo', { rects: rapidoRects() });

  await card.getByRole('radio', { name: 'Gravação' }).click();
  await C.shot(page, 'tipo', { rects: rapidoRects() });

  // A person from the team.
  await card.getByRole('button', { name: 'Adicionar pessoa da equipe' }).click();
  const busca = page.getByPlaceholder('Buscar pessoa');
  await busca.waitFor();
  await C.shot(page, 'pessoas', {
    rects: { ...rapidoRects(), lista: page.getByRole('listbox').or(page.locator('[cmdk-list]')), rafael: page.getByRole('option', { name: /Rafael Nunes/ }) },
  });
  await page.getByRole('option', { name: /Rafael Nunes/ }).click();
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  if (!(await card.isVisible())) throw new Error('quick card closed with the people list');
  await C.shot(page, 'pessoa-ok', { rects: { ...rapidoRects(), chipRafael: card.getByText('Rafael Nunes') } });

  // The place, with suggestions.
  const local = card.getByLabel('Local');
  const lb = await local.boundingBox();
  await C.typeShots(page, local, 'Rua Harmonia, 512', 'type-local', { region: lb });
  const sug = page.getByRole('listbox', { name: 'Sugestões de endereço' });
  await sug.waitFor({ timeout: 5000 });
  await C.shot(page, 'sugestoes', {
    rects: { ...rapidoRects(), sug, primeira: sug.getByRole('option').first(), credito: page.getByText(/Powered by Geoapify/) },
  });
  await sug.getByRole('option').first().click();
  await page.waitForTimeout(300);
  await C.shot(page, 'local-ok', { rects: rapidoRects() });

  await card.getByRole('button', { name: 'Salvar' }).click();
  const toast = page.getByText('Evento criado');
  await toast.waitFor();
  await settle(page, 400);
  await C.shot(page, 'salvo', {
    settleMs: 0,
    rects: { ...agendaRects(page), toast, novo: chip(page, GRAVACAO) },
  });
  await toast.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await C.shot(page, 'salvo-limpo', { rects: { ...agendaRects(page), novo: chip(page, GRAVACAO) } });
  await ctx.close();
}

export const QUA_DATE = day(2).slice(0, 10);
