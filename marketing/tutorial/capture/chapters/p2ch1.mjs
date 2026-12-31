// Part 2, chapter 1: Instagram metrics. The portfolio (/analytics) and one client's page
// (/analytics/:id). Seeds part 2 first (capture/seed-p2.mjs). Never clicks "Sincronizar",
// "Sincronizar Dados" or "Gerar Análise IA" (p2-routes.mjs aborts them anyway).
import { CRM, chapter, navLink } from '../lib.mjs';
import { seedPart2 } from '../seed-p2.mjs';

// Scrolls main.main-content so `loc` sits `off` px below the top bar.
export async function toTop(page, loc, off = 20) {
  await loc.first().evaluate((el, off) => {
    el.scrollIntoView({ block: 'start' });
    document.querySelector('main.main-content')?.scrollBy(0, -off);
  }, off);
  await page.waitForTimeout(500);
}
export const cardWith = (page, text) =>
  page.locator('.card', { has: page.getByText(text, { exact: false }) }).last();

export default async function ({ state, saveState, ownerPage, OWNER_STATE }) {
  const seeded = await seedPart2({
    contaId: state.conta_id,
    clienteId: state.cliente_id,
    userId: state.user_id,
  });
  state.p2_acc = seeded.acc;
  state.p2_month = seeded.month;
  saveState();
  console.log('  seeded part 2', seeded);

  const C = chapter('p2ch1');
  const { ctx, page } = await ownerPage();
  await page.goto(CRM + '/dashboard');
  const ig = navLink(page, 'Instagram');
  await ig.waitFor();
  await C.shot(page, 'nav', {
    settleMs: 800,
    rects: { instagram: ig, grupo: page.locator('#sidebar').getByText(/^Analytics$/i).first() },
  });

  // ---- portfolio
  await ig.click();
  await page.getByRole('heading', { level: 1, name: 'Analytics' }).waitFor();
  const kpis = page.locator('.kpi-grid').first();
  await kpis.waitFor();
  const kpi = (label) => page.locator('.kpi-card', { has: page.locator('.kpi-label', { hasText: label }) }).first();
  await C.shot(page, 'portfolio', {
    settleMs: 900,
    rects: {
      cliente: page.getByRole('combobox').filter({ hasText: 'Todos os clientes' }),
      periodo: page.getByRole('combobox').filter({ hasText: '28 dias' }),
      silenciosas: page.locator('.analytics-callout[role=status]'),
      chip: page.locator('.analytics-callout[role=status] a, .analytics-callout[role=status] button').first(),
      kpis,
      seguidores: kpi('Seguidores totais'),
      engajamento: kpi('Engajamento médio'),
      melhor: kpi('Melhor engajamento'),
      leaders: { x: 0, y: 0, width: 0, height: 0 },
      sync: page.getByRole('button', { name: 'Sincronizar' }),
    },
  });

  const melhores = page.locator('.card', { has: page.getByText('Melhores Posts', { exact: true }) }).first();
  await toTop(page, melhores);
  await C.shot(page, 'portfolio-posts', {
    rects: {
      melhores,
      precisam: page.locator('.card', { has: page.getByText('Precisam de Atenção', { exact: true }) }).first(),
      verMais: melhores.getByRole('button', { name: /Ver mais/ }),
    },
  });

  const contas = page.locator('.card', { has: page.getByRole('heading', { name: 'Todas as Contas' }) }).first();
  await toTop(page, contas);
  await page.waitForTimeout(1300); // benchmark chart animates
  const aurora = contas.getByRole('link', { name: /Aurora Café/ }).first();
  await C.shot(page, 'portfolio-contas', {
    rects: {
      contas,
      aurora,
      bench: page.locator('.card', { has: page.getByRole('heading', { name: 'Benchmarking de Engajamento' }) }).first(),
      esp: page.locator('.card', { has: page.getByRole('heading', { name: 'Por Especialidade' }) }).first(),
    },
  });

  // ---- one client
  await aurora.click();
  await page.getByRole('heading', { level: 1, name: 'Aurora Café' }).waitFor();
  const gerar = page.getByRole('button', { name: 'Gerar Relatório' });
  await gerar.waitFor();
  await page.locator('.kpi-card').first().waitFor();
  // The saves callout opens by default on wide screens (and its copy is written for health
  // accounts): keep it closed.
  const savesToggle = page.locator('button.analytics-callout__toggle');
  if ((await savesToggle.count()) && (await savesToggle.getAttribute('aria-expanded')) === 'true')
    await savesToggle.click();
  const ckpi = (label) => page.locator('.kpi-card', { has: page.locator('.kpi-label', { hasText: label }) }).first();
  await C.shot(page, 'conta', {
    settleMs: 1000,
    rects: {
      header: page.locator('.conta-identity'),
      tabs: page.locator('.page-tabs--inline').first(),
      kpis: page.locator('.kpi-card').first().locator('xpath=..'),
      views: ckpi('Visualizações'),
      engajamento: ckpi('Engajamento'),
      salvamentos: ckpi('Taxa de salvamentos'),
      gerar,
      sync: page.getByRole('button', { name: 'Sincronizar Dados' }),
      voltar: page.getByRole('button', { name: 'Voltar' }),
    },
  });

  const chart = page.locator('.card', { has: page.getByRole('heading', { name: 'Crescimento de Seguidores' }) }).first();
  await toTop(page, chart);
  await page.waitForTimeout(1300); // Chart.js draws for ~1 s
  await C.shot(page, 'conta-chart', {
    rects: {
      chart,
      manual: chart.getByRole('button', { name: /Inserir manualmente/ }),
      perf: page.locator('.card', { has: page.getByRole('heading', { name: 'Performance de Conteúdo' }) }).first(),
    },
  });

  const ia = page.locator('.card', { has: page.getByRole('heading', { name: 'Análise Inteligente' }) }).first();
  await toTop(page, ia, 140);
  await C.shot(page, 'conta-ia', {
    rects: { ia, iaBtn: ia.getByRole('button', { name: /Gerar Análise IA/ }) },
  });

  const tipo = page.locator('.card', { hasText: 'é o formato que mais engaja' }).first();
  await toTop(page, tipo, 30);
  await page.waitForTimeout(600);
  await C.shot(page, 'conta-tipo', {
    rects: {
      tipo,
      topico: page.locator('.card', { hasText: 'é o tema que mais engaja' }).first(),
      novaTag: page.getByRole('button', { name: /Nova Tag/ }).first(),
    },
  });

  const demo = page.locator('.card', { hasText: 'são o núcleo da audiência' }).first();
  await toTop(page, demo, 30);
  await page.waitForTimeout(600);
  const horario = page.locator('.card', { hasText: 'é o melhor horário' }).first();
  await C.shot(page, 'conta-publico', {
    rects: {
      demo,
      horario,
      recomendados: horario.locator('.an-slot-row').first().locator('xpath=..'),
      slot1: horario.locator('.an-slot-row').first(),
    },
  });

  const stories = page.locator('section', { has: page.getByRole('heading', { level: 2, name: 'Stories' }) }).first();
  await toTop(page, stories, 30);
  await C.shot(page, 'conta-stories', {
    rects: {
      stories,
      skpis: stories.locator('.kpi-card').first().locator('xpath=..'),
      retencao: stories.locator('.kpi-card', { hasText: 'Taxa de retenção' }).first(),
    },
  });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
