import { describe, it, expect, vi, beforeEach } from 'vitest';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'tok' } } }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } } }),
    },
    from,
    rpc,
  },
}));

import { supabase } from '../../lib/supabase';
import {
  listPublicPricingPlans,
  listActivePlans,
  startCheckout,
  openBillingPortal,
  getWorkspaceSubscription,
  getEffectivePlanId,
  getEffectivePlanWithSource,
  markTrialOfferSeen,
  hasUsedTrial,
  getReverseTrialOffer,
  startReverseTrial,
  startPagarmeCheckout,
  cancelPagarmeSubscription,
  updatePagarmeCard,
  BillingApiError,
  type PagarmeCheckoutPayload,
} from '../billing';

describe('billing service', () => {
  beforeEach(() => {
    // The global afterEach runs vi.restoreAllMocks(), so re-establish the
    // session mock implementation before every test.
    vi.mocked(supabase.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'tok' } },
    } as never);
    from.mockReset();
    rpc.mockReset();
    vi.stubGlobal('fetch', vi.fn());
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  });

  it('lists only active public pricing fields in Admin order and hides Lifetime', async () => {
    const lifetime = {
      id: 'lifetime',
      name: 'Lifetime',
      price_brl: 0,
      price_brl_annual: 0,
      sort_order: -1,
      max_clients: null,
      max_team_members: null,
      max_workflow_templates: null,
      max_instagram_accounts: null,
      max_hub_tokens: null,
      rate_report_generations_per_month: null,
      storage_quota_bytes: null,
      feature_analytics_reports: true,
      feature_post_scheduling: true,
      feature_tiktok: true,
      feature_leads: true,
      feature_financial: true,
      feature_contracts: true,
      feature_brand_customization: true,
      feature_mcp: true,
      feature_instagram_automation: true,
      feature_briefing_audio: true,
      pagarme_12x_enabled: false,
      pagarme_installment_cents: null,
    };
    const start = {
      id: 'start',
      name: 'Start',
      price_brl: 9990,
      price_brl_annual: 95900,
      sort_order: 1,
      max_clients: 5,
      max_team_members: 2,
      max_workflow_templates: 3,
      max_instagram_accounts: 5,
      max_hub_tokens: 5,
      rate_report_generations_per_month: 30,
      storage_quota_bytes: 5 * 1024 ** 3,
      feature_analytics_reports: true,
      feature_post_scheduling: true,
      feature_tiktok: true,
      feature_leads: true,
      feature_financial: true,
      feature_contracts: true,
      feature_brand_customization: true,
      feature_mcp: true,
      feature_instagram_automation: true,
      feature_briefing_audio: true,
      pagarme_12x_enabled: null,
      pagarme_installment_cents: 9490,
    };
    const order = vi.fn().mockResolvedValue({ data: [lifetime, start], error: null });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });

    await expect(listPublicPricingPlans()).resolves.toEqual([
      { ...start, pagarme_12x_enabled: false },
    ]);
    expect(from).toHaveBeenCalledWith('plans');
    expect(select).toHaveBeenCalledWith(
      'id, name, price_brl, price_brl_annual, price_usd, price_usd_annual, sort_order, max_clients, max_team_members, max_workflow_templates, max_instagram_accounts, max_hub_tokens, rate_report_generations_per_month, storage_quota_bytes, feature_analytics_reports, feature_post_scheduling, feature_tiktok, feature_leads, feature_financial, feature_contracts, feature_brand_customization, feature_mcp, feature_instagram_automation, feature_briefing_audio, pagarme_12x_enabled, pagarme_installment_cents',
    );
    expect(eq).toHaveBeenCalledWith('is_active', true);
    expect(order).toHaveBeenCalledWith('sort_order', { ascending: true });
  });

  it('lists active plans with pagarme_12x_enabled coerced to boolean', async () => {
    const pro = {
      id: 'pro',
      name: 'Pro',
      price_brl: 19990,
      price_brl_annual: 191900,
      sort_order: 2,
      max_clients: 20,
      max_team_members: 5,
      storage_quota_bytes: 20 * 1024 ** 3,
      feature_hub_portal: true,
      feature_analytics_reports: true,
      feature_brand_customization: true,
      max_hub_tokens: 20,
      rate_report_generations_per_month: null,
      feature_instagram_ai: true,
      feature_auto_sync_cron: true,
      feature_leads: true,
      feature_financial: true,
      feature_contracts: true,
      feature_agenda: true,
      feature_mensagens: true,
      feature_team_chat: true,
      feature_instagram_automation: true,
      feature_briefing_audio: true,
      pagarme_12x_enabled: true,
      pagarme_installment_cents: 12990,
    };
    const order = vi.fn().mockResolvedValue({ data: [pro], error: null });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });

    await expect(listActivePlans()).resolves.toEqual([pro]);
    expect(select).toHaveBeenCalledWith(
      'id, name, price_brl, price_brl_annual, price_usd, price_usd_annual, sort_order, max_clients, max_team_members, storage_quota_bytes, feature_hub_portal, feature_analytics_reports, feature_brand_customization, max_hub_tokens, rate_report_generations_per_month, feature_instagram_ai, feature_auto_sync_cron, feature_leads, feature_financial, feature_contracts, feature_agenda, feature_mensagens, feature_team_chat, feature_instagram_automation, feature_briefing_audio, pagarme_12x_enabled, pagarme_installment_cents',
    );
  });

  it('surfaces public pricing catalog errors', async () => {
    const order = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'catalog unavailable' },
    });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });

    await expect(listPublicPricingPlans()).rejects.toThrow('catalog unavailable');
  });

  it('startCheckout posts plan+interval and returns the url', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.stripe.com/abc' }),
    });
    const url = await startCheckout('pro', 'year');
    expect(url).toBe('https://checkout.stripe.com/abc');
    const [calledUrl, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(calledUrl).toContain('/functions/v1/billing-checkout');
    expect(JSON.parse(opts.body)).toEqual({ plan_id: 'pro', interval: 'year', source: 'billing' });
    expect(opts.headers.Authorization).toBe('Bearer tok');
  });

  it('startCheckout sends the checkout source and never a promo code', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.stripe.com/abc' }),
    });
    await startCheckout('pro', 'month', 'onboarding');
    const [, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(JSON.parse(opts.body)).toEqual({
      plan_id: 'pro',
      interval: 'month',
      source: 'onboarding',
    });
  });

  it('startCheckout defaults the source to billing', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.stripe.com/abc' }),
    });
    await startCheckout('pro', 'year');
    const [, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(JSON.parse(opts.body)).toEqual({
      plan_id: 'pro',
      interval: 'year',
      source: 'billing',
    });
  });

  it('startCheckout throws the server error message on non-ok', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: 'Plan price not configured' }),
    });
    await expect(startCheckout('pro', 'month')).rejects.toThrow('Plan price not configured');
  });

  it('openBillingPortal returns the portal url', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://billing.stripe.com/xyz' }),
    });
    expect(await openBillingPortal()).toBe('https://billing.stripe.com/xyz');
  });

  function mockSubscriptionRow(row: Record<string, unknown> | null) {
    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const subEq = vi.fn().mockReturnValue({ maybeSingle });
    const subSelect = vi.fn().mockReturnValue({ eq: subEq });
    const profileSingle = vi.fn().mockResolvedValue({ data: { conta_id: 'ws-1' }, error: null });
    const profileEq = vi.fn().mockReturnValue({ single: profileSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });
    vi.mocked(supabase.auth.getUser).mockResolvedValue({
      data: { user: { id: 'user-1' } },
    } as never);
    from.mockImplementation((table: string) =>
      table === 'profiles' ? { select: profileSelect } : { select: subSelect },
    );
    return { subSelect };
  }

  const baseSubscriptionRow = {
    status: 'active',
    plan_id: 'pro',
    current_period_end: null,
    cancel_at_period_end: false,
    past_due_since: null,
    next_payment_attempt: null,
    provider: 'stripe',
    installments: null,
    billing_interval: null,
    stripe_subscription_id: null,
    pagarme_subscription_id: null,
    ever_subscribed_at: null,
    switched_from_stripe_subscription_id: null,
  };

  it('derives hasEverSubscribed and hides the raw stripe id', async () => {
    const { subSelect } = mockSubscriptionRow({
      ...baseSubscriptionRow,
      stripe_subscription_id: 'sub_123',
    });
    const result = await getWorkspaceSubscription();
    expect(result?.hasEverSubscribed).toBe(true);
    expect(result).not.toHaveProperty('stripe_subscription_id');
    expect(result).not.toHaveProperty('pagarme_subscription_id');
    expect(result).not.toHaveProperty('ever_subscribed_at');
    expect(subSelect).toHaveBeenCalledWith(
      'status, plan_id, current_period_end, cancel_at_period_end, past_due_since, next_payment_attempt, provider, installments, billing_interval, stripe_subscription_id, pagarme_subscription_id, ever_subscribed_at, switched_from_stripe_subscription_id, currency',
    );
  });

  it('expõe billingInterval e deriva switchScheduled do marker, descartando o id cru', async () => {
    mockSubscriptionRow({
      ...baseSubscriptionRow,
      billing_interval: 'month',
      switched_from_stripe_subscription_id: 'sub_s1',
    });
    const sub = await getWorkspaceSubscription();
    expect(sub?.billingInterval).toBe('month');
    expect(sub?.switchScheduled).toBe(true);
    expect(sub as object).not.toHaveProperty('switched_from_stripe_subscription_id');
  });

  it('exposes the subscription currency, null on a legacy row', async () => {
    mockSubscriptionRow({ ...baseSubscriptionRow, currency: 'usd' });
    expect((await getWorkspaceSubscription())?.currency).toBe('usd');
    mockSubscriptionRow({ ...baseSubscriptionRow });
    expect((await getWorkspaceSubscription())?.currency).toBeNull();
  });

  it('switchScheduled false quando o marker é null', async () => {
    mockSubscriptionRow({
      ...baseSubscriptionRow,
      switched_from_stripe_subscription_id: null,
    });
    const sub = await getWorkspaceSubscription();
    expect(sub?.switchScheduled).toBe(false);
  });

  it('derives hasEverSubscribed true via a pagarme subscription id', async () => {
    mockSubscriptionRow({
      ...baseSubscriptionRow,
      provider: 'pagarme',
      installments: 12,
      pagarme_subscription_id: 'sub_pagarme_1',
    });
    const result = await getWorkspaceSubscription();
    expect(result?.hasEverSubscribed).toBe(true);
    expect(result?.provider).toBe('pagarme');
    expect(result?.installments).toBe(12);
  });

  it('derives hasEverSubscribed true via ever_subscribed_at alone', async () => {
    mockSubscriptionRow({
      ...baseSubscriptionRow,
      ever_subscribed_at: '2026-01-01T00:00:00Z',
    });
    const result = await getWorkspaceSubscription();
    expect(result?.hasEverSubscribed).toBe(true);
  });

  it('treats an abandoned-checkout row as never subscribed', async () => {
    mockSubscriptionRow({
      ...baseSubscriptionRow,
      status: null,
      plan_id: null,
      provider: null,
    });
    const result = await getWorkspaceSubscription();
    expect(result?.hasEverSubscribed).toBe(false);
    expect(result?.provider).toBeNull();
    expect(result?.installments).toBeNull();
  });

  describe('getEffectivePlanId / getEffectivePlanWithSource', () => {
    function mockWorkspaceRow(row: Record<string, unknown> | null) {
      const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
      const wsEq = vi.fn().mockReturnValue({ maybeSingle });
      const wsSelect = vi.fn().mockReturnValue({ eq: wsEq });
      const profileSingle = vi.fn().mockResolvedValue({ data: { conta_id: 'ws-1' }, error: null });
      const profileEq = vi.fn().mockReturnValue({ single: profileSingle });
      const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });
      vi.mocked(supabase.auth.getUser).mockResolvedValue({
        data: { user: { id: 'user-1' } },
      } as never);
      from.mockImplementation((table: string) =>
        table === 'profiles' ? { select: profileSelect } : { select: wsSelect },
      );
      return { wsSelect };
    }

    it('getEffectivePlanId returns just the plan id, selecting plan_id + plan_source in one read', async () => {
      const { wsSelect } = mockWorkspaceRow({ plan_id: 'pro', plan_source: 'stripe' });
      await expect(getEffectivePlanId()).resolves.toBe('pro');
      expect(wsSelect).toHaveBeenCalledWith(
        'plan_id, plan_source, demo_created_at, trial_offer_seen_at, reverse_trial_started_at, reverse_trial_ends_at, reverse_trial_ended_at, reverse_trial_outcome, reverse_trial_card_added_at, reverse_trial_first_paid_at, billing_currency',
      );
    });

    it('getEffectivePlanId returns null when the user has no profile/workspace', async () => {
      const profileSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      const profileEq = vi.fn().mockReturnValue({ single: profileSingle });
      const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });
      vi.mocked(supabase.auth.getUser).mockResolvedValue({
        data: { user: { id: 'user-1' } },
      } as never);
      from.mockReturnValue({ select: profileSelect });
      await expect(getEffectivePlanId()).resolves.toBeNull();
    });

    it('getEffectivePlanWithSource exposes both planId and planSource from the SAME read', async () => {
      const { wsSelect } = mockWorkspaceRow({ plan_id: 'pro', plan_source: 'manual' });
      await expect(getEffectivePlanWithSource()).resolves.toEqual({
        planId: 'pro',
        planSource: 'manual',
        wasDemo: false,
        trialOfferSeenAt: null,
        hasWorkspace: true,
        reverseTrial: {
          startedAt: null,
          endsAt: null,
          endedAt: null,
          outcome: null,
          cardAddedAt: null,
          firstPaidAt: null,
        },
        billingCurrency: 'brl',
      });
      expect(wsSelect).toHaveBeenCalledWith(
        'plan_id, plan_source, demo_created_at, trial_offer_seen_at, reverse_trial_started_at, reverse_trial_ends_at, reverse_trial_ended_at, reverse_trial_outcome, reverse_trial_card_added_at, reverse_trial_first_paid_at, billing_currency',
      );
    });

    it('getEffectivePlanWithSource returns nulls for a signed-out user, never throws', async () => {
      vi.mocked(supabase.auth.getUser).mockResolvedValue({ data: { user: null } } as never);
      await expect(getEffectivePlanWithSource()).resolves.toEqual({
        planId: null,
        planSource: null,
        wasDemo: false,
        trialOfferSeenAt: null,
        hasWorkspace: false,
        reverseTrial: {
          startedAt: null,
          endsAt: null,
          endedAt: null,
          outcome: null,
          cardAddedAt: null,
          firstPaidAt: null,
        },
        billingCurrency: 'brl',
      });
    });

    it('getEffectivePlanWithSource flags hasWorkspace false when profiles.conta_id is NULL', async () => {
      const profileSingle = vi.fn().mockResolvedValue({ data: { conta_id: null }, error: null });
      const profileEq = vi.fn().mockReturnValue({ single: profileSingle });
      const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });
      vi.mocked(supabase.auth.getUser).mockResolvedValue({
        data: { user: { id: 'user-1' } },
      } as never);
      from.mockReturnValue({ select: profileSelect });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        planId: null,
        trialOfferSeenAt: null,
        hasWorkspace: false,
      });
    });

    it('getEffectivePlanWithSource flags hasWorkspace false when the workspaces read returns no row', async () => {
      mockWorkspaceRow(null);
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        planId: null,
        trialOfferSeenAt: null,
        hasWorkspace: false,
      });
    });

    it('getEffectivePlanWithSource flags hasWorkspace true when the row is read', async () => {
      mockWorkspaceRow({ plan_id: null, plan_source: 'system' });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({ hasWorkspace: true });
    });

    it('getEffectivePlanWithSource exposes trialOfferSeenAt from the workspace row', async () => {
      mockWorkspaceRow({
        plan_id: 'free',
        plan_source: 'system',
        trial_offer_seen_at: '2026-10-27T12:00:00Z',
      });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        trialOfferSeenAt: '2026-10-27T12:00:00Z',
      });
    });

    it('getEffectivePlanWithSource flags wasDemo from demo_created_at, even after leaving demo', async () => {
      mockWorkspaceRow({
        plan_id: 'free',
        plan_source: 'system',
        demo_created_at: '2026-10-20T10:00:00Z',
      });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({ wasDemo: true });
    });
    it('fetchEffectivePlan_maps_columns', async () => {
      mockWorkspaceRow({
        plan_id: 'pro',
        plan_source: 'trial',
        reverse_trial_started_at: '2026-11-24T17:00:00Z',
        reverse_trial_ends_at: '2026-12-08T17:00:00Z',
        reverse_trial_ended_at: null,
        reverse_trial_outcome: null,
        reverse_trial_card_added_at: '2026-11-30T10:00:00Z',
        reverse_trial_first_paid_at: null,
      });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        planId: 'pro',
        planSource: 'trial',
        reverseTrial: {
          startedAt: '2026-11-24T17:00:00Z',
          endsAt: '2026-12-08T17:00:00Z',
          endedAt: null,
          outcome: null,
          cardAddedAt: '2026-11-30T10:00:00Z',
          firstPaidAt: null,
        },
      });
    });

    it('exposes billingCurrency from workspaces.billing_currency', async () => {
      mockWorkspaceRow({ plan_id: 'pro', plan_source: 'stripe', billing_currency: 'usd' });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        billingCurrency: 'usd',
      });
    });

    it('reads a null or unknown billing_currency as brl', async () => {
      mockWorkspaceRow({ plan_id: 'pro', plan_source: 'stripe', billing_currency: null });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        billingCurrency: 'brl',
      });
      mockWorkspaceRow({ plan_id: 'pro', plan_source: 'stripe', billing_currency: 'eur' });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        billingCurrency: 'brl',
      });
    });

    it('maps an unknown outcome to null', async () => {
      mockWorkspaceRow({ plan_id: null, plan_source: 'system', reverse_trial_outcome: 'weird' });
      await expect(getEffectivePlanWithSource()).resolves.toMatchObject({
        reverseTrial: { outcome: null },
      });
    });
  });

  describe('reverse trial RPCs', () => {
    it('getReverseTrialOffer calls reverse_trial_offer and coerces booleans', async () => {
      rpc.mockResolvedValue({ data: { enabled: true, eligible: 1, auto: null }, error: null });
      await expect(getReverseTrialOffer()).resolves.toEqual({
        enabled: true,
        eligible: true,
        auto: false,
      });
      expect(rpc).toHaveBeenCalledWith('reverse_trial_offer');
    });

    it('getReverseTrialOffer accepts a single-row array', async () => {
      rpc.mockResolvedValue({
        data: [{ enabled: true, eligible: true, auto: true }],
        error: null,
      });
      await expect(getReverseTrialOffer()).resolves.toEqual({
        enabled: true,
        eligible: true,
        auto: true,
      });
    });

    it('getReverseTrialOffer throws on error', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
      await expect(getReverseTrialOffer()).rejects.toThrow('boom');
    });

    it('startReverseTrial sends the source and maps ends_at', async () => {
      rpc.mockResolvedValue({
        data: { started: true, ends_at: '2026-12-08T17:00:00Z' },
        error: null,
      });
      await expect(startReverseTrial('nudge')).resolves.toEqual({
        started: true,
        endsAt: '2026-12-08T17:00:00Z',
      });
      expect(rpc).toHaveBeenCalledWith('start_reverse_trial', {
        p_source: 'nudge',
        p_client: 'web',
      });
    });

    it('startReverseTrial sends no client hint inside the native app', async () => {
      const w = window as unknown as { Capacitor?: unknown };
      w.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
      try {
        rpc.mockResolvedValue({ data: { started: true, ends_at: null }, error: null });
        await startReverseTrial('signup');
        expect(rpc).toHaveBeenCalledWith('start_reverse_trial', { p_source: 'signup' });
      } finally {
        delete w.Capacitor;
      }
    });

    it('startReverseTrial passes the refusal reason through', async () => {
      rpc.mockResolvedValue({ data: { started: false, reason: 'not_eligible' }, error: null });
      await expect(startReverseTrial('signup')).resolves.toEqual({
        started: false,
        endsAt: null,
        reason: 'not_eligible',
      });
    });

    it('startReverseTrial throws on error', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
      await expect(startReverseTrial('signup')).rejects.toThrow('boom');
    });
  });

  describe('markTrialOfferSeen', () => {
    it('calls the mark_trial_offer_seen RPC with no arguments', async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await expect(markTrialOfferSeen()).resolves.toBeUndefined();
      expect(rpc).toHaveBeenCalledWith('mark_trial_offer_seen');
    });

    it('throws when the RPC errors', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
      await expect(markTrialOfferSeen()).rejects.toThrow('boom');
    });
  });

  describe('hasUsedTrial', () => {
    it('is true for wasDemo without a subscription row', () => {
      expect(hasUsedTrial(null, { wasDemo: true })).toBe(true);
    });
    it('is true for hasEverSubscribed alone', () => {
      expect(hasUsedTrial({ hasEverSubscribed: true } as never, { wasDemo: false })).toBe(true);
    });
    it('hasUsedTrial_true_after_reverse_trial', () => {
      expect(
        hasUsedTrial(null, {
          wasDemo: false,
          reverseTrial: { startedAt: '2026-11-24T17:00:00Z' },
        } as never),
      ).toBe(true);
      expect(hasUsedTrial(null, { wasDemo: false, reverseTrial: null } as never)).toBe(false);
    });
    it('is false for neither, including while data is missing', () => {
      expect(hasUsedTrial({ hasEverSubscribed: false } as never, { wasDemo: false })).toBe(false);
      expect(hasUsedTrial(undefined, undefined)).toBe(false);
    });
  });

  describe('startPagarmeCheckout', () => {
    const payload: PagarmeCheckoutPayload = {
      plan_id: 'pro',
      card_token: 'tok_123',
      document: '12345678900',
      phone: { ddd: '11', number: '999998888' },
      billing_address: {
        cep: '01310-100',
        line_1: 'Av. Paulista, 1000',
        city: 'São Paulo',
        state: 'SP',
      },
      source: 'billing',
    };

    it('posts the exact body with interval/installments constants added', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'trialing',
          trial_ends_at: null,
          next_charge_at: '2026-09-01T00:00:00Z',
          installment_amount_cents: 19990,
        }),
      });
      const result = await startPagarmeCheckout(payload);
      expect(result.status).toBe('trialing');
      const [calledUrl, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(calledUrl).toContain('/functions/v1/pagarme-checkout');
      expect(JSON.parse(opts.body)).toEqual({ ...payload, interval: 'year', installments: 12 });
      expect(opts.headers.Authorization).toBe('Bearer tok');
    });

    it('repassa switch: true no body quando presente', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'active',
          trial_ends_at: null,
          next_charge_at: '2026-09-01T00:00:00Z',
          installment_amount_cents: 19990,
          switched: true,
          first_charge_at: '2026-09-01T00:00:00Z',
        }),
      });
      const result = await startPagarmeCheckout({ ...payload, switch: true });
      expect(result.switched).toBe(true);
      expect(result.first_charge_at).toBe('2026-09-01T00:00:00Z');
      const [, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(JSON.parse(opts.body).switch).toBe(true);
    });

    it('surfaces the server error string and code on non-ok', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ error: 'Cartão recusado', code: 'card_declined' }),
      });
      await expect(startPagarmeCheckout(payload)).rejects.toMatchObject({
        message: 'Cartão recusado',
        code: 'card_declined',
      });
      await expect(startPagarmeCheckout(payload)).rejects.toBeInstanceOf(BillingApiError);
    });

    it('falls back to a generic message when the error body is unparseable', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => {
          throw new Error('not json');
        },
      });
      await expect(startPagarmeCheckout(payload)).rejects.toMatchObject({
        message: 'Erro ao processar o pagamento. Tente novamente.',
      });
    });
  });

  describe('cancelPagarmeSubscription', () => {
    it('posts the cancel action', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({ status: 'canceled', access_until: '2026-12-01T00:00:00Z' }),
      });
      const result = await cancelPagarmeSubscription();
      expect(result).toEqual({ status: 'canceled', access_until: '2026-12-01T00:00:00Z' });
      const [calledUrl, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(calledUrl).toContain('/functions/v1/pagarme-subscription');
      expect(JSON.parse(opts.body)).toEqual({ action: 'cancel' });
    });

    it('throws BillingApiError on non-ok', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ error: 'Nenhuma assinatura ativa', code: 'not_found' }),
      });
      await expect(cancelPagarmeSubscription()).rejects.toMatchObject({
        message: 'Nenhuma assinatura ativa',
        code: 'not_found',
      });
    });

    it('returns a reverted status when the cancel undoes a scheduled switch', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({ status: 'reverted', access_until: null }),
      });
      const result = await cancelPagarmeSubscription();
      expect(result).toEqual({ status: 'reverted', access_until: null });
    });
  });

  describe('updatePagarmeCard', () => {
    const billingAddress = {
      cep: '01310-100',
      line_1: 'Av. Paulista, 1000',
      city: 'São Paulo',
      state: 'SP',
    };

    it('posts the update_card action with card token and billing address', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: async () => ({}),
      });
      await updatePagarmeCard('tok_456', billingAddress);
      const [calledUrl, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(calledUrl).toContain('/functions/v1/pagarme-subscription');
      expect(JSON.parse(opts.body)).toEqual({
        action: 'update_card',
        card_token: 'tok_456',
        billing_address: billingAddress,
      });
    });

    it('throws BillingApiError on non-ok', async () => {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ error: 'Token inválido', code: 'invalid_token' }),
      });
      await expect(updatePagarmeCard('bad_tok', billingAddress)).rejects.toMatchObject({
        message: 'Token inválido',
        code: 'invalid_token',
      });
    });
  });
});
