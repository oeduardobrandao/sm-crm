// Part 3 helpers: open the Agenda on the film's week with a clean UI state, and park the
// page and the time grid where the stills need them.
import { CRM, settle } from './lib.mjs';
import { WEEK } from './seed-agenda.mjs';

// localStorage the Agenda keeps between visits (filter, layers, niche, view).
const AGENDA_KEYS = ['agenda-filtro', 'agenda-camadas', 'mesaas:calendario:ultimoNicho'];

export async function openAgenda(page, { data = WEEK, query = '', clean = true } = {}) {
  if (clean) {
    await page.goto(CRM + '/dashboard');
    await page.evaluate((keys) => {
      for (const k of keys) localStorage.removeItem(k);
    }, AGENDA_KEYS);
  }
  await page.goto(`${CRM}/calendario?data=${data}${query}`);
  await page.getByRole('heading', { name: 'Agenda', level: 1 }).waitFor({ timeout: 20000 });
  await page.locator('.fc').first().waitFor();
  await settle(page, 600);
}

// Scrolls the CRM's scrolling <main> (window.scrollBy does nothing there).
export async function pageTo(page, y) {
  await page.evaluate((y) => document.querySelector('main.main-content').scrollTo(0, y), y);
  await page.waitForTimeout(250);
}

// Puts the calendar card's toolbar `top` px below the viewport's top edge.
export async function pageToCalendar(page, top = 12) {
  await page.evaluate((top) => {
    const main = document.querySelector('main.main-content');
    const tb = document.querySelector('.fc').closest('section, div[class*="rounded"]') || document.querySelector('.fc');
    const card = tb.parentElement.closest('[class*="border"]') || tb;
    const y = card.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - top;
    main.scrollTo(0, Math.max(0, y));
  }, top);
  await page.waitForTimeout(250);
}

// Scrolls the time grid so `hhmm` is the first visible slot.
export async function gridTo(page, hhmm = '08:30') {
  await page.evaluate((t) => {
    const slot = document.querySelector(`.fc-timegrid-slot[data-time="${t}:00"]`);
    if (!slot) return;
    let sc = slot.parentElement;
    while (sc && !(sc.scrollHeight > sc.clientHeight + 4 && getComputedStyle(sc).overflowY !== 'visible'))
      sc = sc.parentElement;
    if (!sc) return;
    sc.scrollTop += slot.getBoundingClientRect().top - sc.getBoundingClientRect().top;
  }, hhmm);
  await page.waitForTimeout(200);
}

// An event chip in the grid by (part of) its title.
export const chip = (page, title) =>
  page.locator('.fc-event', { hasText: title }).filter({ visible: true }).first();

// The bounding box of a time slot cell in a day column (timeGrid views).
export async function slotRect(page, dateISO, hhmm) {
  return page.evaluate(
    ({ dateISO, hhmm }) => {
      const col = document.querySelector(`.fc-timegrid-col[data-date="${dateISO}"]`);
      const slot = document.querySelector(`.fc-timegrid-slot-lane[data-time="${hhmm}:00"]`);
      if (!col || !slot) return null;
      const c = col.getBoundingClientRect();
      const s = slot.getBoundingClientRect();
      return { x: c.x + 2, y: s.y, width: c.width - 4, height: s.height };
    },
    { dateISO, hhmm },
  );
}
