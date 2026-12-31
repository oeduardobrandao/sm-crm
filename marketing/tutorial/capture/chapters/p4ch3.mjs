// Part 4, chapter 3: the client's side. Aurora Café opens its portal (no login), Aprovações >
// "Linha editorial": the month grouped by week. Row by row: Aprovar, Desfazer, Pedir ajuste
// (needs a comment), Comentar. The bottom bar counts the answers; "Enviar ajustes" finishes.
import { HUB, chapter, settle } from '../lib.mjs';
import { sql } from '../db.mjs';

export const AJUSTE = 'Café da manhã de domingo';
export const AJUSTE_TXT = 'Prefiro um vídeo curto, com o café sendo servido na mesa.';
export const COMENTARIO = 'Latte art passo a passo';
export const COMENTARIO_TXT = 'Pode ser com a nossa barista Júlia?';

export const hubBase = (state) => `${HUB}/${state.hub_slug}/hub/${state.hub_token}`;

export const resetScroll = (page) =>
  page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0;
  });
export const scrollTo = (loc, block = 'center') =>
  loc.evaluate((el, block) => el.scrollIntoView({ block, behavior: 'instant' }), block);

export const linhaItem = (page, t) => page.locator('li[data-linha-item]', { hasText: t }).first();

export function hubRects(page) {
  const card = page.locator('section.hub-card').filter({ has: page.locator('li[data-linha-item]') }).first();
  const bar = page.getByText(/de \d+ aprovados/).locator('xpath=ancestor::div[contains(@class,"max-w-5xl")][1]');
  return {
    card,
    titulo: card.locator('h3').first(),
    resumo: card.locator('header p').first(),
    intro: card.getByText('Este é o plano do mês'),
    semana1: card.locator('h4').nth(0),
    semana2: card.locator('h4').nth(1),
    bar,
    progresso: page.getByText(/de \d+ aprovados/),
    aviso: page.getByText('Os posts ainda sem resposta também serão aprovados.'),
    aprovarLinha: page.getByRole('button', { name: 'Aprovar linha editorial' }),
    pedirAjustes: page.getByRole('button', { name: 'Pedir ajustes', exact: true }),
    enviarAjustes: page.getByRole('button', { name: 'Enviar ajustes' }),
  };
}

export const rowRects = (page, t, p) => {
  const li = linhaItem(page, t);
  return {
    [p]: li,
    [p + 'Aprovar']: li.getByRole('button', { name: 'Aprovar', exact: true }),
    [p + 'Ajuste']: li.getByRole('button', { name: 'Pedir ajuste', exact: true }),
    [p + 'Comentar']: li.getByRole('button', { name: 'Comentar', exact: true }),
    [p + 'Desfazer']: li.getByRole('button', { name: 'Desfazer', exact: true }),
    [p + 'Chip']: li.getByText(/^(Aprovado|Ajuste pedido)$/),
    [p + 'Texto']: li.locator('textarea'),
    [p + 'Thread']: li.locator('ol, ul').first(),
  };
};

export async function openHubLinha(page, state) {
  await page.goto(`${hubBase(state)}/aprovacoes?aba=linha`);
  await page.locator('li[data-linha-item]').first().waitFor({ timeout: 20000 });
  await resetScroll(page);
  await settle(page, 600);
}

async function decide(page, t, label, chip) {
  const li = linhaItem(page, t);
  await li.getByRole('button', { name: label, exact: true }).click();
  if (chip) await li.getByText(chip, { exact: true }).waitFor();
  else await li.getByRole('button', { name: 'Aprovar', exact: true }).waitFor();
  await page.waitForTimeout(250);
}

export default async function ({ state, clientPage }) {
  const C = chapter('p4ch3');
  sql(`truncate rate_limit_log`);
  const { ctx, page } = await clientPage();

  // ---- home -> Aprovações
  await page.goto(hubBase(state));
  await page.getByText(/Olá, /).first().waitFor({ timeout: 20000 });
  await settle(page, 800);
  const aside = page.locator('aside').first();
  const navAprov = aside.getByRole('link', { name: /^Aprovações/ });
  await C.shot(page, 'home', { rects: { aside, navAprov } });
  await navAprov.click();
  const tabLinha = page.getByRole('tab', { name: /Linha editorial/ });
  await tabLinha.waitFor({ timeout: 15000 });
  await resetScroll(page);
  await settle(page, 500);
  await C.shot(page, 'aprovacoes', { rects: { tabLinha, tabs: page.getByRole('tablist').first(), navAprov } });
  await tabLinha.click();
  await page.locator('li[data-linha-item]').first().waitFor();
  await resetScroll(page);
  await settle(page, 500);
  await C.shot(page, 'linha', { rects: { ...hubRects(page), ...rowRects(page, 'Bastidores da torra', 'r1') } });

  // ---- first row: Aprovar; second: Aprovar, then Desfazer, then Aprovar again
  await scrollTo(page.locator('h4').first(), 'start');
  await page.waitForTimeout(300);
  await C.shot(page, 'semana', {
    rects: { ...hubRects(page), ...rowRects(page, 'Bastidores da torra', 'r1'), ...rowRects(page, '5 jeitos', 'r2') },
  });
  await decide(page, 'Bastidores da torra', 'Aprovar', 'Aprovado');
  await C.shot(page, 'r1-ok', {
    rects: { ...hubRects(page), ...rowRects(page, 'Bastidores da torra', 'r1'), ...rowRects(page, '5 jeitos', 'r2') },
  });
  await decide(page, '5 jeitos', 'Aprovar', 'Aprovado');
  await C.shot(page, 'r2-ok', {
    rects: { ...hubRects(page), ...rowRects(page, 'Bastidores da torra', 'r1'), ...rowRects(page, '5 jeitos', 'r2') },
  });
  await decide(page, '5 jeitos', 'Desfazer', null);
  await C.shot(page, 'r2-desfeito', {
    rects: { ...hubRects(page), ...rowRects(page, 'Bastidores da torra', 'r1'), ...rowRects(page, '5 jeitos', 'r2') },
  });
  await decide(page, '5 jeitos', 'Aprovar', 'Aprovado');

  // ---- Pedir ajuste (a comment is required)
  const aj = linhaItem(page, AJUSTE);
  await scrollTo(aj, 'center');
  await page.waitForTimeout(300);
  await C.shot(page, 'r3', { rects: { ...hubRects(page), ...rowRects(page, AJUSTE, 'r3') } });
  await aj.getByRole('button', { name: 'Pedir ajuste', exact: true }).click();
  await aj.locator('textarea').waitFor();
  await page.waitForTimeout(250);
  await C.shot(page, 'ajuste-form', {
    rects: { ...hubRects(page), ...rowRects(page, AJUSTE, 'r3'), r3Label: aj.getByText('O que precisa mudar?'), r3Enviar: aj.locator('button[type=submit]') },
  });
  // Submitting empty shows the rule.
  await aj.locator('button[type=submit]').click();
  await aj.getByText('Conte o que precisa mudar neste post.').waitFor();
  await C.shot(page, 'ajuste-vazio', {
    rects: { ...rowRects(page, AJUSTE, 'r3'), r3Erro: aj.getByText('Conte o que precisa mudar neste post.'), r3Enviar: aj.locator('button[type=submit]') },
  });
  await C.typeShots(page, aj.locator('textarea'), AJUSTE_TXT, 'type-ajuste', { every: 2 });
  await C.shot(page, 'ajuste-pronto', {
    rects: { ...rowRects(page, AJUSTE, 'r3'), r3Enviar: aj.locator('button[type=submit]') },
  });
  await aj.locator('button[type=submit]').click();
  await aj.getByText('Ajuste pedido', { exact: true }).waitFor();
  await page.waitForTimeout(300);
  await C.shot(page, 'ajuste-ok', { rects: { ...hubRects(page), ...rowRects(page, AJUSTE, 'r3') } });

  // ---- Comentar (and approve) the next row
  const cm = linhaItem(page, COMENTARIO);
  await scrollTo(cm, 'center');
  await page.waitForTimeout(300);
  await cm.getByRole('button', { name: 'Comentar', exact: true }).click();
  await cm.locator('textarea').waitFor();
  await C.shot(page, 'comentar', { rects: { ...hubRects(page), ...rowRects(page, COMENTARIO, 'r4') } });
  await C.typeShots(page, cm.locator('textarea'), COMENTARIO_TXT, 'type-comentario', { every: 2 });
  await cm.getByRole('button', { name: 'Salvar comentário' }).click();
  await cm.getByText(COMENTARIO_TXT).waitFor();
  await page.waitForTimeout(300);
  await C.shot(page, 'comentado', { rects: { ...hubRects(page), ...rowRects(page, COMENTARIO, 'r4') } });
  await decide(page, COMENTARIO, 'Aprovar', 'Aprovado');

  // ---- the rest, approved
  for (const t of ['Enquete', 'Do grão à xícara', 'Bolo de laranja', 'Um dia na Aurora']) {
    await scrollTo(linhaItem(page, t), 'center');
    await decide(page, t, 'Aprovar', 'Aprovado');
  }
  await scrollTo(linhaItem(page, 'Um dia na Aurora'), 'end');
  await page.waitForTimeout(300);
  await C.shot(page, 'barra', { rects: { ...hubRects(page), ...rowRects(page, 'Um dia na Aurora', 'r8') } });

  await page.getByRole('button', { name: 'Enviar ajustes' }).click();
  await page.getByText(/Ajustes pedidos em/).waitFor();
  await resetScroll(page);
  await settle(page, 500);
  await C.shot(page, 'enviado', { rects: { ...hubRects(page), estado: page.getByText(/Ajustes pedidos em/) } });
  await ctx.close();
}
