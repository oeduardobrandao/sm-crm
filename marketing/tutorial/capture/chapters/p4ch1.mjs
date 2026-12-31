// Part 4 (Linha editorial), chapter 1: building the month's plan. Seeds part 4 first
// (seed-linha.mjs) on top of ch0..ch2. Entregas -> "Linha editorial" view, month + client rail,
// "Criar linha", the first row typed by hand, a custom "Pilar" column from "Colunas", the
// rest of the month (seeded), "Ordenar por data".
import { CRM, chapter, settle, navLink } from '../lib.mjs';
import { sql } from '../db.mjs';
import { seedLinha, seedLinhaRows, MES, PRIMEIRA, PILAR } from '../seed-linha.mjs';

export const linhaUrl = (state, extra = '') =>
  `${CRM}/entregas?view=linha&mes=${MES}&clientes=${state.cliente_id}${extra}`;

export const row = (page, titulo) =>
  page.locator('tr.linha-row').filter({ has: page.locator(`input[value="${titulo}"], span.linha-text:text-is("${titulo}")`) }).first();

export const linhaRects = (page) => ({
  rail: page.locator('aside.linha-rail'),
  mes: page.locator('.linha-rail__mes'),
  mesPrev: page.getByRole('button', { name: 'Mês anterior' }),
  mesNext: page.getByRole('button', { name: 'Próximo mês' }),
  aurora: page.locator('.linha-rail__item', { hasText: 'Aurora Café' }),
  vitta: page.locator('.linha-rail__item', { hasText: 'Clínica Vitta' }),
  ninho: page.locator('.linha-rail__item', { hasText: 'Loja Ninho' }),
  auroraMeta: page.locator('.linha-rail__item', { hasText: 'Aurora Café' }).locator('.linha-rail__meta'),
  main: page.locator('section.linha-main'),
  header: page.locator('header.linha-header'),
  titulo: page.locator('.linha-header__title'),
  sub: page.locator('.linha-header__sub'),
  badge: page.locator('header.linha-header .linha-header__text + *'),
  acoes: page.locator('.linha-header__actions'),
  colunas: page.getByRole('button', { name: 'Colunas', exact: true }),
  enviar: page.getByRole('button', { name: 'Enviar ao cliente' }),
  hub: page.getByRole('button', { name: 'Link do Hub' }),
  recolher: page.getByRole('button', { name: 'Recolher' }),
  mais: page.getByRole('button', { name: 'Mais ações' }),
  banner: page.locator('p.linha-banner'),
  resumo: page.locator('p.linha-summary'),
  toolbar: page.locator('.linha-toolbar'),
  ordenar: page.getByRole('button', { name: 'Ordenar por data' }),
  gerais: page.getByRole('button', { name: /Comentários gerais/ }),
  tabela: page.locator('.linha-table-wrap'),
  thead: page.locator('table.linha-table thead'),
  nova: page.getByRole('button', { name: 'Nova linha' }),
  thPilar: page.locator('th.linha-th', { hasText: PILAR.nome }),
});

export async function openLinha(page, state, extra) {
  await page.goto(linhaUrl(state, extra));
  await page.locator('aside.linha-rail').waitFor({ timeout: 20000 });
  await settle(page, 600);
  await page.mouse.move(1430, 800);
}

export default async function ({ state, saveState, ownerPage }) {
  await seedLinha(state);
  saveState();
  const C = chapter('p4ch1');
  const { ctx, page } = await ownerPage();

  // ---- Entregas, then the view picker
  await page.goto(CRM + '/dashboard');
  await settle(page, 600);
  const entregas = navLink(page, 'Entregas');
  await C.shot(page, 'nav', { rects: { entregas, sidebar: page.locator('#sidebar') } });
  await entregas.click();
  await page.waitForURL(/\/entregas/);
  await settle(page, 800);
  const picker = page.locator('button.vidro-view-picker');
  await C.shot(page, 'entregas', { rects: { picker } });
  await picker.click();
  const opt = page.getByRole('menuitemradio', { name: 'Linha editorial' });
  await opt.waitFor();
  await C.shot(page, 'views', { rects: { picker, opt, menu: page.getByRole('menu') } });

  // ---- straight to the planned month (the URL the picker + month arrows lead to)
  await page.keyboard.press('Escape');
  await page.goto(`${CRM}/entregas?view=linha&mes=${MES}`);
  await page.locator('aside.linha-rail').waitFor();
  await settle(page, 600);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'rail', { rects: linhaRects(page) });
  await page.locator('.linha-rail__item', { hasText: 'Aurora Café' }).locator('button.linha-rail__select').click();
  await page.getByRole('button', { name: 'Criar linha' }).waitFor();
  await settle(page, 400);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'aurora', {
    rects: { ...linhaRects(page), criar: page.getByRole('button', { name: 'Criar linha' }), vazio: page.locator('.linha-empty') },
  });

  await page.getByRole('button', { name: 'Criar linha' }).click();
  await page.getByRole('button', { name: 'Nova linha' }).waitFor();
  await settle(page, 500);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'criada', { rects: linhaRects(page) });

  // ---- the first row, by hand
  await page.getByRole('button', { name: 'Nova linha' }).click();
  const tr = page.locator('tr.linha-row').first();
  await tr.waitFor();
  await page.waitForTimeout(500);
  const rowRects = () => ({
    ...linhaRects(page),
    row: tr,
    data: tr.getByLabel('Data', { exact: true }),
    formato: tr.getByRole('button', { name: 'Formato' }),
    tituloIn: tr.getByLabel('Título', { exact: true }),
    direcao: tr.getByLabel('Direção do conteúdo', { exact: true }),
  });
  await C.shot(page, 'nova', { rects: rowRects() });
  await C.typeShots(page, tr.getByLabel('Título', { exact: true }), PRIMEIRA.titulo, 'type-titulo', { every: 1 });
  await C.typeShots(page, tr.getByLabel('Direção do conteúdo', { exact: true }), PRIMEIRA.direcao, 'type-direcao', {
    every: 3,
    region: await tr.getByLabel('Direção do conteúdo', { exact: true }).boundingBox().then((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height + 40 })),
  });
  await C.shot(page, 'texto', { rects: rowRects() });
  await tr.getByLabel('Data', { exact: true }).fill(PRIMEIRA.data);
  await tr.getByLabel('Data', { exact: true }).blur();
  await page.waitForTimeout(900);
  await C.shot(page, 'data', { rects: rowRects() });
  await tr.getByRole('button', { name: 'Formato' }).click();
  const fmenu = page.getByRole('menu');
  await fmenu.waitFor();
  await C.shot(page, 'formato-menu', {
    rects: { ...rowRects(), fmenu, reels: fmenu.getByRole('menuitem').filter({ hasText: /Reels|Vídeo/ }) },
  });
  await fmenu.getByRole('menuitem').filter({ hasText: /Reels|Vídeo/ }).first().click();
  await page.waitForTimeout(900);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'linha1', { rects: rowRects() });

  // ---- Colunas: a "Pilar" selection column
  await page.getByRole('button', { name: 'Colunas', exact: true }).click();
  const pop = page.locator('.linha-colunas');
  await pop.waitFor();
  const popRects = () => ({
    ...linhaRects(page),
    pop,
    fixas: pop.locator('.linha-colunas__list').first(),
    direcaoSw: pop.getByRole('switch', { name: 'Mostrar Direção do conteúdo na tabela' }),
    novaCol: pop.getByRole('button', { name: 'Nova coluna' }),
    nota: pop.locator('.linha-colunas__nota'),
    nome: pop.getByLabel('Nome da coluna'),
    tipos: pop.getByRole('group', { name: 'Tipo da coluna' }),
    selecao: pop.getByRole('button', { name: 'Seleção', exact: true }),
    opcoes: pop.locator('.linha-opcoes'),
    novaOpcao: pop.getByLabel('Nova opção'),
    visivel: pop.locator('.linha-colunas__check'),
    criarCol: pop.getByRole('button', { name: 'Criar coluna' }),
  });
  await settle(page, 300);
  await C.shot(page, 'colunas', { rects: popRects() });
  await pop.getByRole('button', { name: 'Nova coluna' }).click();
  await pop.getByLabel('Nome da coluna').waitFor();
  await C.shot(page, 'nova-coluna', { rects: popRects() });
  await C.typeShots(page, pop.getByLabel('Nome da coluna'), PILAR.nome, 'type-pilar', { every: 1 });
  await pop.getByRole('button', { name: 'Seleção', exact: true }).click();
  await page.waitForTimeout(300);
  await C.shot(page, 'tipo', { rects: popRects() });
  for (const o of PILAR.opcoes) {
    await pop.getByLabel('Nova opção').fill(o);
    await pop.getByLabel('Nova opção').press('Enter');
    await page.waitForTimeout(120);
  }
  await pop.locator('.linha-colunas__form').evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await page.waitForTimeout(200);
  await C.shot(page, 'opcoes', { rects: popRects() });
  await pop.getByRole('button', { name: 'Criar coluna' }).click();
  await pop.getByRole('switch', { name: `Mostrar ${PILAR.nome} na tabela` }).waitFor();
  await settle(page, 300);
  await C.shot(page, 'coluna-ok', { rects: { ...popRects(), pilarSw: pop.locator('.linha-colunas__bloco', { hasText: PILAR.nome }) } });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ---- the rest of the month (seeded), then sorted
  seedLinhaRows(state);
  saveState();
  await page.reload();
  await page.locator('tr.linha-row').nth(7).waitFor({ timeout: 20000 });
  await settle(page, 600);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'preenchida', {
    rects: { ...linhaRects(page), pilarCell: page.locator('td.linha-td--extra').first(), datas: page.locator('td.linha-td--data') },
  });
  await page.getByRole('button', { name: 'Ordenar por data' }).click();
  await page.waitForTimeout(1200);
  await settle(page, 300);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'ordenada', { rects: { ...linhaRects(page), datas: page.locator('table.linha-table tbody') } });
  sql(`select 1`);
  await ctx.close();
}
