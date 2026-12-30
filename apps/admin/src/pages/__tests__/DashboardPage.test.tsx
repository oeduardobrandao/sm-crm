import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '../../components/ui/tooltip';

vi.mock('../../lib/api', () => ({
  listWorkspaces: vi.fn(),
  getMrr: vi.fn(),
  getTrials: vi.fn(),
  getChurned: vi.fn(),
  getReverseTrialFunnel: vi.fn(),
}));

import {
  getChurned,
  getReverseTrialFunnel,
  getMrr,
  getTrials,
  listWorkspaces,
  type ListWorkspacesParams,
} from '../../lib/api';
import DashboardPage from '../DashboardPage';

const DAY = 86_400_000;
const soon = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const RECENT = {
  total: 7,
  total_members: 12,
  total_clients: 31,
  total_with_overrides: 4,
  total_instagram_accounts: 18,
  total_instagram_accounts_active: 15,
  workspaces: [
    {
      id: 'a',
      name: 'A',
      member_count: 3,
      client_count: 4,
      has_overrides: false,
      created_at: soon(-10),
      last_activity_at: null,
      subscription: null,
      plan_name: 'Pro',
      owner: null,
      logo_url: null,
    },
    {
      id: 'b',
      name: 'B',
      member_count: 2,
      client_count: 2,
      has_overrides: true,
      created_at: soon(-10),
      last_activity_at: null,
      subscription: null,
      plan_name: 'Pro',
      owner: null,
      logo_url: null,
    },
  ],
};

const PENDING = {
  total: 6,
  total_members: 0,
  total_clients: 0,
  total_with_overrides: 0,
  total_instagram_accounts: 0,
  total_instagram_accounts_active: 0,
  workspaces: [
    {
      id: 'p1',
      name: 'Agência Norte',
      plan_name: 'Pro',
      logo_url: null,
      owner: null,
      member_count: 1,
      client_count: 1,
      has_overrides: false,
      created_at: soon(-200),
      last_activity_at: soon(-47),
      subscription: {
        status: 'past_due',
        plan_name: 'Pro',
        billing_interval: 'month',
        amount_cents: 19700,
        currency: 'brl',
        interval: 'month',
        discount_label: null,
        failed_payment_count: 3,
        provider: 'stripe',
        current_period_end: null,
      },
    },
  ],
};

// Implementations live in beforeEach: the global test setup runs
// vi.restoreAllMocks() after each test, wiping factory-time mocks.
beforeEach(() => {
  vi.mocked(listWorkspaces).mockImplementation(((params?: ListWorkspacesParams) =>
    Promise.resolve(params?.status === 'pendente' ? PENDING : RECENT)) as never);
  // The Stripe-backed queries never resolve by default: the other cards must not wait for them.
  vi.mocked(getMrr).mockReturnValue(new Promise(() => {}) as never);
  vi.mocked(getTrials).mockReturnValue(new Promise(() => {}) as never);
  vi.mocked(getChurned).mockReturnValue(new Promise(() => {}) as never);
  vi.mocked(getReverseTrialFunnel).mockReturnValue(new Promise(() => {}) as never);
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

/**
 * The KPI tile element whose label text is `label`. Tile labels are spans that are direct
 * children of the tile (`.admin-glass`); table headers and panel titles are not.
 */
function kpiCard(label: string): HTMLElement {
  const labelEl = screen
    .getAllByText(label)
    .find((el) => el.tagName === 'SPAN' && el.parentElement?.classList.contains('admin-glass'));
  if (!labelEl) throw new Error(`KPI tile "${label}" not found`);
  return labelEl.parentElement!;
}

describe('DashboardPage per-card loading', () => {
  it('shows the workspace KPIs while the Stripe-backed queries are still loading', async () => {
    renderPage();
    await waitFor(() => expect(kpiCard('Workspaces').textContent).toContain('7'));
    expect(kpiCard('Usuários').textContent).toContain('12');
    expect(kpiCard('Contas do Instagram').textContent).toContain('18');
    expect(kpiCard('Contas do Instagram').textContent).toContain('3 precisam reconectar');
  });

  it('shows no reconnect caption when every Instagram link is still authorized', async () => {
    vi.mocked(listWorkspaces).mockImplementation(((params?: ListWorkspacesParams) =>
      Promise.resolve(
        params?.status === 'pendente'
          ? PENDING
          : { ...RECENT, total_instagram_accounts_active: 18 },
      )) as never);
    renderPage();
    await waitFor(() => expect(kpiCard('Contas do Instagram').textContent).toContain('18'));
    expect(kpiCard('Contas do Instagram').textContent).not.toMatch(/reconectar/);
  });

  // The Instagram totals arrive only from admin_list_workspaces v7 on: an admin deployed
  // against an older database must show the placeholder, not a false zero.
  it('falls back to the placeholder when the RPC returns no Instagram totals', async () => {
    vi.mocked(listWorkspaces).mockImplementation(((params?: ListWorkspacesParams) => {
      if (params?.status === 'pendente') return Promise.resolve(PENDING);
      const {
        total_instagram_accounts: _a,
        total_instagram_accounts_active: _b,
        ...legacy
      } = RECENT;
      return Promise.resolve(legacy);
    }) as never);
    renderPage();
    await waitFor(() => expect(kpiCard('Workspaces').textContent).toContain('7'));
    expect(kpiCard('Contas do Instagram').textContent).toContain('—');
  });

  it('shows the paying-workspace count and its share of all workspaces once MRR resolves', async () => {
    vi.mocked(getMrr).mockResolvedValue({
      mrr_cents: 94334,
      paying_count: 2,
      currency: 'brl',
      workspaces: [],
    } as never);
    renderPage();
    await waitFor(() => expect(kpiCard('Pagantes').textContent).toContain('2'));
    expect(kpiCard('Pagantes').textContent).toContain('29% dos workspaces');
  });

  it('keeps the MRR-dependent cards on their placeholder while pending', async () => {
    renderPage();
    await waitFor(() => expect(kpiCard('Workspaces').textContent).toContain('7'));
    expect(kpiCard('Pagantes').textContent).toContain('—');
    expect(kpiCard('MRR').textContent).toContain('—');
    expect(kpiCard('Testes').textContent).toContain('—');
    expect(kpiCard('MRR projetado').textContent).toContain('—');
    expect(kpiCard('Em risco').textContent).toContain('—');
  });

  it('recent workspace names are real links to the detail page', async () => {
    renderPage();
    const links = await screen.findAllByRole('link', { name: 'A' });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/admin/workspaces/a');
    }
  });
});

describe('DashboardPage at-risk card', () => {
  it('sums trials ending soon and pending subscriptions into the Em risco KPI', async () => {
    vi.mocked(getTrials).mockResolvedValue({
      trial_count: 3,
      trial_mrr_cents: 0,
      currency: 'brl',
      trials: [
        {
          workspace_id: 't1',
          name: 'Nova Onda',
          plan_name: 'Pro',
          interval: 'month',
          trial_ends_at: soon(1),
          monthly_cents: 19700,
          owner_name: null,
          owner_email: null,
          owner_telefone: null,
          owner_marketing_opt_in: false,
          created_at: soon(-5),
          last_activity_at: soon(-1),
        },
        {
          workspace_id: 't2',
          name: 'Longe',
          plan_name: 'Pro',
          interval: 'month',
          trial_ends_at: soon(20),
          monthly_cents: 19700,
          owner_name: null,
          owner_email: null,
          owner_telefone: null,
          owner_marketing_opt_in: false,
          created_at: soon(-5),
          last_activity_at: null,
        },
      ],
    } as never);
    renderPage();
    await waitFor(() => expect(kpiCard('Em risco').textContent).toContain('7')); // 1 trial + 6 pending
    expect(kpiCard('Em risco').textContent).toContain('1 teste vencendo');
    expect(kpiCard('Em risco').textContent).toContain('6 pendentes');

    // Scoped to the risk card: the legacy "Testes" list further down the page
    // renders the same trialsData, so an unscoped query would see it twice.
    const riskCard = within(await screen.findByTestId('risk-card'));
    expect(riskCard.getByText('Nova Onda')).toBeInTheDocument();
    expect(riskCard.queryByText('Longe')).toBeNull();
    expect(riskCard.getByText('amanhã')).toBeInTheDocument();
    expect(riskCard.getByText('Agência Norte')).toBeInTheDocument();
    expect(riskCard.getByText('3ª tentativa')).toBeInTheDocument();
    expect(riskCard.getByText('+5 workspaces')).toBeInTheDocument();
  });

  it('exposes a keyboard-reachable link on each risk row to the workspace detail page', async () => {
    vi.mocked(getTrials).mockResolvedValue({
      trial_count: 3,
      trial_mrr_cents: 0,
      currency: 'brl',
      trials: [
        {
          workspace_id: 't1',
          name: 'Nova Onda',
          plan_name: 'Pro',
          interval: 'month',
          trial_ends_at: soon(1),
          monthly_cents: 19700,
          owner_name: null,
          owner_email: null,
          owner_telefone: null,
          owner_marketing_opt_in: false,
          created_at: soon(-5),
          last_activity_at: soon(-1),
        },
      ],
    } as never);
    renderPage();

    const riskCard = within(await screen.findByTestId('risk-card'));
    await riskCard.findByText('Nova Onda');
    const links = riskCard.getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    expect(links.some((link) => link.getAttribute('href')?.startsWith('/admin/workspaces/'))).toBe(
      true,
    );
    expect(riskCard.getByRole('link', { name: 'Nova Onda' })).toHaveAttribute(
      'href',
      '/admin/workspaces/t1',
    );
    expect(riskCard.getByRole('link', { name: 'Agência Norte' })).toHaveAttribute(
      'href',
      '/admin/workspaces/p1',
    );
  });

  it('shows "Tudo em ordem" when both groups are empty', async () => {
    vi.mocked(getTrials).mockResolvedValue({
      trial_count: 0,
      trial_mrr_cents: 0,
      currency: 'brl',
      trials: [],
    } as never);
    vi.mocked(listWorkspaces).mockImplementation(((params?: ListWorkspacesParams) =>
      Promise.resolve(
        params?.status === 'pendente' ? { ...PENDING, total: 0, workspaces: [] } : RECENT,
      )) as never);
    renderPage();
    expect(await screen.findByText(/Tudo em ordem/)).toBeInTheDocument();
  });

  it('keeps the Em risco KPI on the placeholder when a source fails', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getTrials).mockRejectedValue(new Error('boom'));
    renderPage();
    await waitFor(() =>
      expect(kpiCard('Em risco').textContent).toContain('Não foi possível carregar'),
    );
    expect(kpiCard('Em risco').textContent).toContain('—');
    expect(kpiCard('Em risco').textContent).not.toMatch(/\b0 testes vencendo/);
    consoleErrorSpy.mockRestore();
  });
});

describe('DashboardPage churn card', () => {
  const ended = (
    id: string,
    kind: 'churn' | 'trial_expired' | 'unknown',
    days: number,
    monthly_cents: number | null = null,
  ) => ({
    workspace_id: id,
    name: `WS ${id}`,
    plan_name: 'Pro',
    kind,
    ended_at: soon(-days),
    monthly_cents,
    created_at: soon(-60),
    last_activity_at: null,
    owner_name: null,
    owner_email: null,
    owner_telefone: null,
    owner_marketing_opt_in: false,
  });

  it('lists churned and trial-ended workspaces and filters by kind', async () => {
    vi.mocked(getChurned).mockResolvedValue({
      workspaces: [
        ended('a', 'trial_expired', 1),
        ended('b', 'churn', 3, 13990),
        ended('c', 'unknown', 40),
      ],
      churn_count: 1,
      trial_expired_count: 1,
      lost_mrr_cents: 13990,
      window_days: 90,
      currency: 'brl',
    });
    renderPage();
    const card = within(await screen.findByTestId('churn-card'));
    expect(await card.findByText('WS a')).toBeInTheDocument();
    expect(card.getByText('WS b')).toBeInTheDocument();
    expect(card.getByText('WS c')).toBeInTheDocument();
    expect(card.getByText('Teste encerrado')).toBeInTheDocument();
    expect(card.getByText('Sem histórico')).toBeInTheDocument();
    expect(card.getByText(/1 cancelou/)).toBeInTheDocument();

    card.getByRole('tab', { name: 'Cancelou' }).click();
    await waitFor(() => expect(card.queryByText('WS a')).not.toBeInTheDocument());
    expect(card.getByText('WS b')).toBeInTheDocument();
    expect(card.queryByText('WS c')).not.toBeInTheDocument();
  });

  it('shows an error with retry when the endpoint fails', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getChurned).mockRejectedValue(new Error('unknown action'));
    renderPage();
    const card = within(await screen.findByTestId('churn-card'));
    expect(
      await card.findByText('Não foi possível carregar os cancelamentos.'),
    ).toBeInTheDocument();
    consoleErrorSpy.mockRestore();
  });
});

describe('DashboardPage reverse trial funnel', () => {
  it('shows the five stages as a share of the trials started', async () => {
    vi.mocked(getReverseTrialFunnel).mockResolvedValue({
      started: 20,
      running: 6,
      matured_d7: 16,
      activated_d7: 12,
      card_added: 4,
      paid: 2,
      downgraded: 9,
      ended_by_admin: 1,
    });
    renderPage();
    const card = within(await screen.findByTestId('reverse-trial-funnel'));
    expect(await card.findByText('Começaram')).toBeInTheDocument();
    expect(card.getByText('20 · 100%')).toBeInTheDocument();
    expect(card.getByText('Ativaram até o 7º dia')).toBeInTheDocument();
    expect(card.getByText('12 · 60%')).toBeInTheDocument();
    expect(card.getByText('4 · 20%')).toBeInTheDocument();
    expect(card.getByText('2 · 10%')).toBeInTheDocument();
    expect(card.getByText('9 · 45%')).toBeInTheDocument();
    expect(card.getByText(/6 em andamento/)).toBeInTheDocument();
  });

  it('says so when no trial started yet', async () => {
    vi.mocked(getReverseTrialFunnel).mockResolvedValue({
      started: 0,
      running: 0,
      matured_d7: 0,
      activated_d7: 0,
      card_added: 0,
      paid: 0,
      downgraded: 0,
      ended_by_admin: 0,
    });
    renderPage();
    const card = within(await screen.findByTestId('reverse-trial-funnel'));
    expect(await card.findByText('Nenhum teste sem cartão começou ainda.')).toBeInTheDocument();
  });
});

describe('DashboardPage USD', () => {
  const payer = (over: Record<string, unknown>) => ({
    workspace_id: 'w',
    name: 'W',
    plan_name: 'Pro',
    status: 'active',
    interval: 'month',
    discount_label: null,
    amount_source: 'stripe',
    owner_name: null,
    owner_email: null,
    owner_telefone: null,
    owner_marketing_opt_in: false,
    created_at: null,
    last_activity_at: null,
    ...over,
  });

  it('formats each paying row in its own currency and adds a USD segment to the MRR tile', async () => {
    vi.mocked(getMrr).mockResolvedValue({
      mrr_cents: 9700,
      paying_count: 1,
      currency: 'brl',
      usd: { mrr_cents: 4900, paying_count: 1 },
      workspaces: [
        payer({
          workspace_id: 'br',
          name: 'Brasil Ltda',
          monthly_cents: 9700,
          currency: 'brl',
          subscription_started_on: '2026-08-05',
        }),
        payer({ workspace_id: 'us', name: 'Acme Inc', monthly_cents: 4900, currency: 'usd' }),
      ],
    } as never);
    renderPage();
    const us = await screen.findByRole('link', { name: 'Acme Inc' });
    expect(us.closest('tr')!.textContent).toContain('US$');
    expect(us.closest('tr')!.textContent).toContain('49,00');
    const br = screen.getByRole('link', { name: 'Brasil Ltda' });
    expect(br.closest('tr')!.textContent).toContain('R$');
    expect(br.closest('tr')!.textContent).toContain('desde 05/08/2026');
    // A payload without the date (older function, Stripe down) shows no date.
    expect(us.closest('tr')!.textContent).not.toContain('desde');
    expect(kpiCard('MRR').textContent).toContain('US$');
    // A count is not split by currency: one BRL + one USD payer = 2.
    expect(kpiCard('Pagantes').textContent).toContain('2');
    expect(screen.getByText(/Workspaces pagantes/).parentElement!.textContent).toMatch(
      /Workspaces pagantes · 2 ·/,
    );
  });

  it('counts BRL and USD churners together', async () => {
    vi.mocked(getChurned).mockResolvedValue({
      workspaces: [],
      churn_count: 1,
      trial_expired_count: 0,
      lost_mrr_cents: 9700,
      window_days: 30,
      currency: 'brl',
      usd: { lost_mrr_cents: 4900, churn_count: 1 },
    } as never);
    renderPage();
    expect(await screen.findByText(/2 cancelaram/)).toBeInTheDocument();
  });

  it('adds no USD segment when there is no USD money', async () => {
    vi.mocked(getMrr).mockResolvedValue({
      mrr_cents: 9700,
      paying_count: 1,
      currency: 'brl',
      usd: { mrr_cents: 0, paying_count: 0 },
      workspaces: [],
    } as never);
    renderPage();
    await waitFor(() => expect(kpiCard('MRR').textContent).toContain('97,00'));
    expect(kpiCard('MRR').textContent).not.toContain('US$');
  });
});

describe('DashboardPage tile links', () => {
  it('links the MRR, Pagantes and MRR projetado tiles to the Métricas MRR section', async () => {
    renderPage();
    const links = await screen.findAllByRole('link');
    const tiles = links.filter((a) => a.getAttribute('href') === '/admin/metricas#mrr');
    expect(tiles).toHaveLength(3);
    expect(within(tiles[0]).getByText('Pagantes')).toBeInTheDocument();
    expect(within(tiles[1]).getByText('MRR')).toBeInTheDocument();
    expect(within(tiles[2]).getByText('MRR projetado')).toBeInTheDocument();
    expect(
      links.some(
        (a) =>
          a.getAttribute('href') === '/admin/metricas#mrr' && within(a).queryByText('Workspaces'),
      ),
    ).toBe(false);
  });
});

describe('DashboardPage desktop header and exports', () => {
  it('links "Ver métricas" to the Métricas page and offers both CSV exports', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Ver métricas' })).toHaveAttribute(
      'href',
      '/admin/metricas',
    );
    expect(screen.getAllByRole('button', { name: /Exportar CSV/ })).toHaveLength(2);
  });
});
