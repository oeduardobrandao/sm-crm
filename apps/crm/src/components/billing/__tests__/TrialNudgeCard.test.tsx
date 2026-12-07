import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('@/services/billing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/billing')>();
  return {
    ...actual,
    getWorkspaceSubscription: vi.fn(),
    getEffectivePlanWithSource: vi.fn(),
    getReverseTrialOffer: vi.fn(),
    startReverseTrial: vi.fn(),
  };
});
vi.mock('@/lib/analytics', () => ({ captureEvent: vi.fn() }));
vi.mock('@/lib/openaiAdsLoader', () => ({ trackOpenAiAdsEvent: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useAuth } from '@/context/AuthContext';
import {
  getEffectivePlanWithSource,
  getReverseTrialOffer,
  getWorkspaceSubscription,
  startReverseTrial,
} from '@/services/billing';
import { captureEvent } from '@/lib/analytics';
import { trackOpenAiAdsEvent } from '@/lib/openaiAdsLoader';
import { toast } from 'sonner';
import userEvent from '@testing-library/user-event';
import { TrialNudgeCard } from '../TrialNudgeCard';

const plan = (planId: string | null, wasDemo = false, planSource = 'system') => ({
  planId,
  planSource,
  wasDemo,
  reverseTrial: {
    startedAt: null,
    endsAt: null,
    endedAt: null,
    outcome: null,
    cardAddedAt: null,
    firstPaidAt: null,
  },
});

const NEVER_SUBSCRIBED = { hasEverSubscribed: false } as never;

beforeEach(() => {
  localStorage.clear();
  // Call counts, not just return values: the dismissal test asserts the gate
  // stops the fetches from ever being issued.
  vi.clearAllMocks();
  vi.mocked(useAuth).mockReturnValue({ role: 'owner', profile: { conta_id: 'ws-1' } } as never);
  vi.mocked(getEffectivePlanWithSource).mockResolvedValue(plan('free'));
  vi.mocked(getWorkspaceSubscription).mockResolvedValue(NEVER_SUBSCRIBED);
  vi.mocked(getReverseTrialOffer).mockResolvedValue({
    enabled: false,
    eligible: false,
    auto: false,
  });
});

function renderCard(seedCache?: { planId: string | null; hasEverSubscribed: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (seedCache) {
    client.setQueryData(['billing', 'effective-plan-with-source'], plan(seedCache.planId));
    client.setQueryData(['billing', 'subscription'], {
      hasEverSubscribed: seedCache.hasEverSubscribed,
    });
  }
  return {
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TrialNudgeCard />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
    client,
  };
}

/**
 * Positive anchor for the negative assertions below. The card renders nothing
 * when a gate closes, so `queryByText(...).not.toBeInTheDocument()` on its own
 * passes just as happily while the queries are still in flight — it would keep
 * passing with the gate deleted. Waiting for both queries to actually reach
 * `success` is what makes the absence mean something.
 */
async function waitForBillingQueriesToSettle(client: QueryClient) {
  await waitFor(() => {
    expect(client.getQueryState(['billing', 'effective-plan-with-source'])?.status).toBe('success');
    expect(client.getQueryState(['billing', 'subscription'])?.status).toBe('success');
  });
}

const TITLE = /30 dias grátis ainda estão disponíveis/i;

describe('TrialNudgeCard', () => {
  it('shows for a never-subscribed Free owner', async () => {
    renderCard();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });

  it('names what the trial really unlocks, without scheduling or em dashes', async () => {
    renderCard();
    const text = await screen.findByText(/Teste um plano pago por 30 dias/);
    expect(text).toHaveTextContent(
      'Você está no plano Free. Teste um plano pago por 30 dias e libere o portal de aprovação, os relatórios, as métricas automáticas, o financeiro e a sua equipe.',
    );
    expect(text.textContent).not.toMatch(/agendamento/i);
    expect(text.textContent).not.toContain('—');
  });

  it('hides for a comped (manual) plan source', async () => {
    vi.mocked(getEffectivePlanWithSource).mockResolvedValue(plan('free', false, 'manual'));
    const { client } = renderCard();
    await waitForBillingQueriesToSettle(client);
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('hides for a non-owner', async () => {
    // Seeded for the same reason as the dismissal case: the role gate disables
    // both queries, so without cached data the absence would prove nothing.
    vi.mocked(useAuth).mockReturnValue({ role: 'agent', profile: { conta_id: 'ws-1' } } as never);
    renderCard({ planId: 'free', hasEverSubscribed: false });
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(getEffectivePlanWithSource).not.toHaveBeenCalled();
    expect(getWorkspaceSubscription).not.toHaveBeenCalled();
  });

  it('hides on a paid plan', async () => {
    vi.mocked(getEffectivePlanWithSource).mockResolvedValue(plan('pro'));
    const { client } = renderCard();
    await waitForBillingQueriesToSettle(client);
    expect(client.getQueryData(['billing', 'effective-plan-with-source'])).toEqual(plan('pro'));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('hides for a workspace that subscribed before', async () => {
    vi.mocked(getWorkspaceSubscription).mockResolvedValue({ hasEverSubscribed: true } as never);
    const { client } = renderCard();
    await waitForBillingQueriesToSettle(client);
    expect(client.getQueryData(['billing', 'subscription'])).toEqual({ hasEverSubscribed: true });
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('hides for an ex-demo on Free that has no subscription row', async () => {
    vi.mocked(getEffectivePlanWithSource).mockResolvedValue(plan('free', true));
    const { client } = renderCard();
    await waitForBillingQueriesToSettle(client);
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('stays hidden within seven days of a dismissal', async () => {
    // A dismissal disables both queries, so there is nothing async to wait for.
    // Seeding the cache with the exact data that DOES render the card removes
    // the loading escape hatch: react-query serves cached data on the first
    // render, so the dismissal gate is the only thing left holding the card
    // back. Delete the gate and this test fails.
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    localStorage.setItem('trial_nudge_dismissed_ws-1', twoDaysAgo);
    const { client } = renderCard({ planId: 'free', hasEverSubscribed: false });
    expect(client.getQueryData(['billing', 'effective-plan-with-source'])).toEqual(plan('free'));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    // The gate must also stop the fetches, not merely hide their result.
    expect(getEffectivePlanWithSource).not.toHaveBeenCalled();
    expect(getWorkspaceSubscription).not.toHaveBeenCalled();
  });

  it('resurfaces more than seven days after a dismissal', async () => {
    const longAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
    localStorage.setItem('trial_nudge_dismissed_ws-1', longAgo);
    renderCard();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });

  it('shows when the stored dismissal value is unparseable', async () => {
    localStorage.setItem('trial_nudge_dismissed_ws-1', 'not-a-date');
    renderCard();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });

  it('shows for a brand-new workspace whose effective plan id is still null', async () => {
    // handle_new_user never sets workspaces.plan_id and there's no DB default, so a
    // never-touched-billing workspace has plan_id = NULL. That must resolve to
    // 'free', not be compared against it directly.
    vi.mocked(getEffectivePlanWithSource).mockResolvedValue(plan(null));
    renderCard();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });

  it('shows when workspaceRole is owner despite a stale profile-level agent role', async () => {
    vi.mocked(useAuth).mockReturnValue({
      role: 'agent',
      workspaceRole: 'owner',
      profile: { conta_id: 'ws-1' },
    } as never);
    renderCard();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });
});

describe('TrialNudgeCard inside the native app', () => {
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  });

  it('renders nothing and fetches nothing, even for an eligible owner', async () => {
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
    };
    // Seeded with an eligible answer, so the card WOULD show if only the gate were missing.
    const { container } = renderCard({ planId: 'free', hasEverSubscribed: false });
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
    expect(getEffectivePlanWithSource).not.toHaveBeenCalled();
    expect(getWorkspaceSubscription).not.toHaveBeenCalled();
  });
});

describe('TrialNudgeCard with the reverse trial switch on', () => {
  it('nudge_starts_trial', async () => {
    vi.mocked(getReverseTrialOffer).mockResolvedValue({
      enabled: true,
      eligible: true,
      auto: false,
    });
    vi.mocked(startReverseTrial).mockResolvedValue({
      started: true,
      endsAt: '2026-12-08T17:00:00Z',
    });
    const { client } = renderCard();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    expect(await screen.findByText('Teste o Pro por 14 dias, sem cartão')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Testar o Pro' }));
    await waitFor(() => expect(startReverseTrial).toHaveBeenCalledWith('nudge'));
    await waitFor(() =>
      expect(captureEvent).toHaveBeenCalledWith('reverse_trial_started', { source: 'nudge' }),
    );
    expect(toast.success).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['billing'] });
  });

  it('keys the ChatGPT ads trial event on the active workspace, like the server', async () => {
    vi.mocked(useAuth).mockReturnValue({
      role: 'owner',
      profile: { conta_id: 'ws-legacy', active_workspace_id: 'ws-active' },
    } as never);
    vi.mocked(getReverseTrialOffer).mockResolvedValue({
      enabled: true,
      eligible: true,
      auto: false,
    });
    vi.mocked(startReverseTrial).mockResolvedValue({
      started: true,
      endsAt: '2026-12-08T17:00:00Z',
    });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Testar o Pro' }));
    await waitFor(() =>
      expect(trackOpenAiAdsEvent).toHaveBeenCalledWith(
        { name: 'trial_started', data: { type: 'plan_enrollment' } },
        { eventId: 'trial:ws-active' },
      ),
    );
  });

  it('shows an error when the server refuses', async () => {
    vi.mocked(getReverseTrialOffer).mockResolvedValue({
      enabled: true,
      eligible: true,
      auto: false,
    });
    vi.mocked(startReverseTrial).mockResolvedValue({
      started: false,
      endsAt: null,
      reason: 'not_eligible',
    });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Testar o Pro' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(captureEvent).not.toHaveBeenCalledWith('reverse_trial_started', expect.anything());
  });

  it('nudge_hidden_when_not_eligible', async () => {
    vi.mocked(getReverseTrialOffer).mockResolvedValue({
      enabled: true,
      eligible: false,
      auto: false,
    });
    const { client, container } = renderCard();
    await waitFor(() =>
      expect(client.getQueryState(['billing', 'reverse-trial-offer'])?.status).toBe('success'),
    );
    await waitForBillingQueriesToSettle(client);
    expect(container).toBeEmptyDOMElement();
  });
});
