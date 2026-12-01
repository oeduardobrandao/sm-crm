import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubAccountSummary, HubDashboardResponse } from '../../types';

vi.mock('../../api', () => ({ fetchDashboard: vi.fn() }));
import { fetchDashboard } from '../../api';
import { hubDashboardQuery } from '../../queries';
import { resolveView, useDashboardView } from '../useDashboardView';

const dashboard = vi.mocked(fetchDashboard);
const acc = (platform: 'instagram' | 'tiktok'): HubAccountSummary => ({
  platform,
  state: 'connected',
  username: 'u',
  followerCount: 1,
  followersDelta: null,
  lastSyncedAt: null,
});
const ig = (extra: Partial<HubDashboardResponse> = {}) =>
  ({
    topPosts: [],
    followerHistory: [],
    reachHistory: [],
    account: { id: 1 },
    platform: 'instagram',
    accounts: [acc('instagram'), acc('tiktok')],
    ...extra,
  }) as unknown as HubDashboardResponse;
const tt = (history: { date: string; followers: number }[] = []) =>
  ig({
    platform: 'tiktok',
    account: undefined,
    tiktok: { topVideos: [], followerHistory: history, viewsHistory: [] },
  } as never);

function setup(sel: 'tiktok' | 'instagram' | null, onSelect = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const r = renderHook(
    (p: { sel: typeof sel }) =>
      useDashboardView({ token: 't', selectedPlatform: p.sel, onSelectPlatform: onSelect }),
    { wrapper, initialProps: { sel } },
  );
  return { ...r, onSelect, qc, wrapper };
}

beforeEach(() => dashboard.mockReset());
afterEach(() => vi.useRealTimers());

describe('resolveView', () => {
  it('undefined, instagram, tiktok with and without block', () => {
    expect(resolveView(undefined)).toBeNull();
    expect(resolveView(ig())?.platform).toBe('instagram');
    expect(resolveView(tt())?.platform).toBe('tiktok');
    expect(resolveView(ig({ platform: 'tiktok', account: undefined } as never))).toBeNull();
    expect(resolveView(ig({ platform: 'tiktok' }))?.platform).toBe('instagram');
  });
});

describe('useDashboardView', () => {
  it('uses the default key when the pick equals the default: one fetch shared with the strip', async () => {
    dashboard.mockResolvedValue(ig());
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => {
        useQuery(hubDashboardQuery('t', 30));
        return useDashboardView({
          token: 't',
          selectedPlatform: 'instagram',
          onSelectPlatform: vi.fn(),
        });
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.view).not.toBeNull());
    expect(dashboard).toHaveBeenCalledTimes(1);
    expect(result.current.accounts).toHaveLength(2);
    expect(result.current.account?.platform).toBe('instagram');
    expect(result.current.switchValue).toBe('instagram');
  });

  it('resets period and pick after an explicit request fails', async () => {
    dashboard.mockImplementation(async (_t, period) => {
      if (period === 7) throw new Error('boom');
      return ig();
    });
    const { result, onSelect } = setup(null);
    await waitFor(() => expect(result.current.view).not.toBeNull());
    act(() => result.current.setPeriod(7));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(null));
    await waitFor(() => expect(result.current.period).toBe(30));
    expect(result.current.view).not.toBeNull();
  });

  it('clears a pick whose account is gone', async () => {
    dashboard.mockResolvedValue(ig({ accounts: [acc('instagram')] }));
    const { onSelect } = setup('tiktok');
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(null));
  });

  it('clears a tiktok pick whose settled answer has no tiktok block', async () => {
    dashboard.mockImplementation(async (_t, _p, platform) =>
      platform === 'tiktok' ? ig({ platform: 'tiktok' }) : ig(),
    );
    const { onSelect } = setup('tiktok');
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(null));
  });

  it('historySince: first follower date more than a day after the period start', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30, 12));
    dashboard.mockResolvedValue(tt([{ date: '2026-11-20', followers: 5 }]));
    const { result } = setup(null);
    await vi.waitFor(() => expect(result.current.view).not.toBeNull());
    expect(result.current.historySince).toBe('2026-11-20');
  });

  it('historySince is null when history starts within a day of the period start', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30, 12));
    dashboard.mockResolvedValue(tt([{ date: '2026-11-02', followers: 5 }]));
    const { result } = setup(null);
    await vi.waitFor(() => expect(result.current.view).not.toBeNull());
    expect(result.current.historySince).toBeNull();
  });
});
