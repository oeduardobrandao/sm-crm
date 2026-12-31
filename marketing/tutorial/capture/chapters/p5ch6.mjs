// Part 5, chapter 6: TikTok metrics. Analytics -> TikTok (every client's account: KPIs,
// Destaques, best videos and the ones that need attention, the accounts table and why the
// engagement rate is per view), then one client's TikTok tab (/analytics/:id/tiktok): period
// bar, the KPI grid and its tooltips, best videos, follower growth, the video table and the best
// time to post. The AI sections are left alone (no model locally).
import { CRM, chapter, settle, navLink } from '../lib.mjs';
import { sql } from '../db.mjs';

const main = (page) => page.locator('main.main-content');
// Scrolls main so `loc` sits `off` px below the viewport top.
const to = (page, loc, off = 80) =>
  loc.first().evaluate((el, off) => {
    const m = document.querySelector('main.main-content');
    m.scrollTop += el.getBoundingClientRect().top - off;
  }, off);
const heading = (page, text) => page.getByText(text, { exact: true }).first();

export default async function ({ state, ownerPage }) {
  const C = chapter('p5ch6');
  sql(`truncate rate_limit_log`);
  sql(`delete from instagram_analytics_cache where cache_key like 'tiktok%'`);
  const { ctx, page } = await ownerPage();

  // ---- the sidebar entry
  await page.goto(CRM + '/dashboard');
  const nav = navLink(page, 'TikTok');
  await nav.waitFor({ timeout: 20000 });
  await settle(page, 500);
  await nav.hover();
  await page.waitForTimeout(400);
  await C.shot(page, 'nav', { rects: { nav, instagram: navLink(page, 'Instagram'), sidebar: page.locator('#sidebar') } });

  // ---- portfolio
  await nav.click();
  await page.waitForURL(/\/analytics\/tiktok/);
  await heading(page, 'Destaques').waitFor({ timeout: 20000 });
  await settle(page, 800);
  await page.mouse.move(1300, 760);
  const kpi = (t) => page.getByText(t, { exact: true }).first();
  await C.shot(page, 'carteira', {
    rects: {
      titulo: page.getByRole('heading', { name: 'Analytics do TikTok' }),
      contas: kpi('Contas conectadas'),
      seguidores: kpi('Seguidores totais'),
      views: kpi('Visualizações (vídeos do período)'),
      eng: kpi('Engajamento médio por visualização'),
      videos: kpi('Vídeos publicados'),
      periodo: page.getByText('Período', { exact: true }).first(),
      sync: page.getByRole('button', { name: /Sincronizar/ }).first(),
    },
  });
  await to(page, heading(page, 'Destaques'), 90);
  await settle(page, 300);
  await C.shot(page, 'destaques', {
    rects: {
      destaques: heading(page, 'Destaques'),
      melhores: heading(page, 'Melhores vídeos'),
      atencao: heading(page, 'Precisam de atenção'),
    },
  });
  await to(page, heading(page, 'Todas as contas'), 90);
  await settle(page, 300);
  await C.shot(page, 'contas', {
    rects: {
      tabela: heading(page, 'Todas as contas'),
      porView: page.getByText(/O TikTok não informa alcance/).first(),
      especialidade: heading(page, 'Por especialidade'),
    },
  });

  // ---- one client
  await page.goto(`${CRM}/analytics/${state.cliente_id}/tiktok`);
  await page.getByText('Seguidores', { exact: true }).first().waitFor({ timeout: 20000 });
  await settle(page, 800);
  await page.mouse.move(1300, 760);
  const tabs = page.getByRole('tab', { name: 'TikTok' }).or(page.getByRole('link', { name: 'TikTok', exact: true })).first();
  const per = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const cRects = () => ({
    tabIg: page.getByRole('tab', { name: 'Instagram' }).or(page.getByRole('link', { name: 'Instagram', exact: true })).first(),
    tabTt: tabs,
    p7: per('7 dias'),
    p30: per('30 dias'),
    p90: per('90 dias'),
    mes: per('Último mês'),
    seguidores: kpi('Seguidores'),
    novos: kpi('Novos seguidores'),
    views: kpi('Visualizações'),
    eng: kpi('Engajamento'),
    curtidas: kpi('Curtidas'),
    comentarios: kpi('Comentários'),
    shares: kpi('Compartilhamentos'),
    publicados: kpi('Vídeos publicados'),
    total: kpi('Curtidas totais do perfil'),
  });
  await C.shot(page, 'cliente', { rects: cRects() });

  const help = page.locator('button[aria-label^="Total atual dos vídeos publicados no período, não"]').first();
  await help.hover();
  const tip = page.getByRole('tooltip').first();
  await tip.waitFor({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  await C.shot(page, 'tip-views', { settleMs: 0, rects: { ...cRects(), help, tip } });
  await page.mouse.move(1300, 760);
  await page.waitForTimeout(300);

  await per('90 dias').click();
  await page.waitForTimeout(1500);
  await settle(page, 600);
  await C.shot(page, 'cliente-90', { rects: cRects() });
  await per('30 dias').click();
  await page.waitForTimeout(1500);
  await settle(page, 400);

  await to(page, heading(page, 'Melhores vídeos'), 90);
  await settle(page, 300);
  await C.shot(page, 'melhores', { rects: { melhores: heading(page, 'Melhores vídeos'), atencao: heading(page, 'Precisam de atenção') } });
  await to(page, heading(page, 'Crescimento de seguidores'), 90);
  await settle(page, 300);
  await C.shot(page, 'crescimento', { rects: { chart: heading(page, 'Crescimento de seguidores'), tabela: heading(page, 'Desempenho dos vídeos') } });
  await to(page, heading(page, 'Desempenho dos vídeos'), 90);
  await settle(page, 300);
  await C.shot(page, 'tabela', {
    rects: {
      tabela: heading(page, 'Desempenho dos vídeos'),
      thViews: page.getByRole('columnheader', { name: /Visualizações/ }).first(),
      thEng: page.getByRole('columnheader', { name: /Engajamento por visualização/ }).first(),
      thAbrir: page.getByRole('columnheader', { name: /Abrir no TikTok/ }).first(),
    },
  });
  const best = page.getByText(/é o melhor horário/).first();
  await to(page, best, 90);
  await settle(page, 300);
  await C.shot(page, 'horario', {
    rects: { best, recomendados: page.getByText('Horários recomendados').first(), fuso: page.getByText(/Horário de Brasília/).first() },
  });
  await ctx.close();
}
