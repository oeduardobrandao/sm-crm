// Chapter 0: first access. Real signup form -> /comecar (trial picker) ->
// Pro trial (seeded, Stripe is not reachable locally) -> dashboard + guide -> sidebar.
import { rmSync } from 'node:fs';
import { CRM, chapter, settle } from '../lib.mjs';
import { sql, accounts, owner } from '../db.mjs';

export default async function ({ state, ownerPage, OWNER_STATE }) {
  rmSync(OWNER_STATE, { force: true });
  const C = chapter('ch0');
  const A = accounts().owner;
  const { ctx, page } = await ownerPage();

  await page.goto(CRM + '/login?tab=register');
  await page.fill('#reg-nome', A.nome);
  await page.fill('#reg-empresa', A.empresa);
  await page.fill('#reg-email', A.email);
  await page.fill('#reg-telefone', A.telefone);
  await page.fill('#reg-password', A.password);
  await page.fill('#reg-confirm', A.password);
  await page.locator('form').getByRole('button', { name: 'Criar Conta' }).click();
  await page.waitForURL('**/comecar', { timeout: 20000 });
  await page.getByRole('heading', { name: 'Comece com 30 dias grátis' }).waitFor();

  const o = owner();
  state.user_id = o.user_id;
  state.conta_id = o.conta_id;

  await C.shot(page, 'comecar', {
    rects: {
      pro: page.locator('.comecar-card.is-recommended'),
      tag: page.locator('.comecar-card.is-recommended').getByText('Recomendado'),
      cta: page.locator('.comecar-card.is-recommended').getByRole('button', { name: 'Começar teste' }),
      note: page.getByText('Pedimos o cartão agora'),
      free: page.getByRole('button', { name: 'Prefiro continuar no plano Free por enquanto' }),
      toggle: page.getByRole('group', { name: 'Período de cobrança' }),
    },
  });

  // What stripe-webhook writes when a Pro trial starts.
  sql(`update workspaces set plan_id='pro', plan_source='stripe' where id='${o.conta_id}';
       insert into workspace_subscriptions (workspace_id, provider, status, plan_id, billing_interval, current_period_end,
         cancel_at_period_end, stripe_customer_id, stripe_subscription_id, ever_subscribed_at)
       values ('${o.conta_id}', 'stripe', 'trialing', 'pro', 'month', now() + interval '30 days', false,
         'cus_demo_tutorial', 'sub_demo_tutorial', now())
       on conflict (workspace_id) do update set status='trialing', plan_id='pro';`);

  // Stripe's return URL: the app shows its own confirmation toast.
  await page.goto(CRM + '/dashboard?trial=started');
  await page.getByText('Teste de 30 dias ativado!', { exact: false }).waitFor({ timeout: 10000 });
  await C.shot(page, 'trial-toast', { settleMs: 150, rects: { toast: page.getByText('Teste de 30 dias ativado!', { exact: false }) } });

  const guide = page.getByRole('dialog', { name: 'Bem-vindo ao Mesaas' });
  await guide.waitFor({ timeout: 15000 });
  await page.getByText('Teste de 30 dias ativado!', { exact: false }).waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  const row = (t) => guide.locator('div', { hasText: t }).filter({ has: page.getByRole('button', { name: 'Começar' }) }).last();
  await C.shot(page, 'guide', {
    rects: {
      dialog: guide,
      t1: row('Adicionar seu primeiro cliente'),
      t2: row('Montar sua equipe'),
      t3: row('Criar suas entregas'),
      progress: guide.getByText('de 15 páginas'),
      close: guide.getByRole('button', { name: 'Fechar por enquanto' }),
    },
  });

  await guide.getByRole('button', { name: 'Fechar por enquanto' }).click();
  await guide.waitFor({ state: 'hidden' });
  await page.locator('#sidebar').getByRole('link', { name: 'Equipe' }).waitFor();
  const nav = (n) => page.locator('#sidebar').getByRole('link', { name: n, exact: true });
  await C.shot(page, 'dashboard', {
    rects: {
      sidebar: page.locator('#sidebar'),
      clientes: nav('Clientes'),
      entregas: nav('Entregas'),
      equipe: nav('Equipe'),
      calendario: nav('Calendário'),
      configuracoes: nav('Configurações'),
      pill: page.locator('button.guide-pill'),
      search: page.locator('button.search-trigger'),
      hoje: page.locator('[data-testid=today-card]'),
      user: page.locator('#user-menu-wrap'),
    },
  });

  // From here on the guide stays out of frame (its pill would sit under the captions).
  await page.evaluate((conta) => {
    const k = `guia_v1_${conta}`;
    const v = JSON.parse(localStorage.getItem(k) || '{}');
    v.concludedAt = new Date().toISOString();
    localStorage.setItem(k, JSON.stringify(v));
  }, o.conta_id);
  await settle(page, 100);
  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
