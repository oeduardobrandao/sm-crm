import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { hubDashboardQuery } from '../queries';
import type { DashboardPlatform, HubAccountSummary, HubDashboardResponse } from '../types';

export interface DashboardViewState {
  data: HubDashboardResponse;
  platform: DashboardPlatform;
}

/**
 * What a response can show. A TikTok answer without its `tiktok` block has no TikTok content:
 * it shows Instagram only when the response really carries Instagram detail, else nothing.
 * Instagram content never renders under a TikTok account line.
 */
export function resolveView(data: HubDashboardResponse | undefined): DashboardViewState | null {
  if (!data) return null;
  if (data.platform !== 'tiktok') return { data, platform: 'instagram' };
  if (data.tiktok) return { data, platform: 'tiktok' };
  return data.account ? { data, platform: 'instagram' } : null;
}

/** Calendar-day difference b - a for two YYYY-MM-DD strings, DST-proof. */
function dayDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function useDashboardView({
  token,
  selectedPlatform,
  onSelectPlatform,
}: {
  token: string;
  selectedPlatform: DashboardPlatform | null;
  onSelectPlatform?: (p: DashboardPlatform | null) => void;
}) {
  const [period, setPeriod] = useState(30);

  // The strip's query: tells which platform is the default and, at period 30 with no
  // explicit pick, is the very cache entry this reads (one request per visit).
  const base = useQuery(hubDashboardQuery(token, 30));
  const defaultPlatform = base.data?.platform;
  const requestKey: DashboardPlatform | 'default' =
    !selectedPlatform || !defaultPlatform || selectedPlatform === defaultPlatform
      ? 'default'
      : selectedPlatform;
  // The previous answer stays on screen as a placeholder while a new platform or period
  // loads, so the header (and the focused control in it) never unmounts.
  const own = useQuery({
    ...hubDashboardQuery(token, period, requestKey),
    placeholderData: keepPreviousData,
  });
  const pending = own.isPlaceholderData;

  // A failed explicit request falls back to the default view when that is available.
  // Only an error with nothing to show counts: a failed refetch keeps the data on screen.
  const ownView = own.isLoadingError ? null : resolveView(own.data);
  const view = ownView ?? resolveView(base.data);

  // The explicit request failed outright (not the shared default one): the data on screen is
  // the 30-day default, so put the controls back in line with it. The next click then issues
  // a fresh request instead of being a dead click on an already-selected value.
  const ownIsBase = period === 30 && requestKey === 'default';
  const resetAfterFailure = own.isLoadingError && !ownIsBase;
  useEffect(() => {
    if (!resetAfterFailure) return;
    setPeriod(30);
    onSelectPlatform?.(null);
  }, [resetAfterFailure, onSelectPlatform]);

  // A stored pick whose account is gone (disconnected mid-session).
  const baseAccounts = base.data?.accounts;
  const pickGone =
    !!selectedPlatform &&
    !!baseAccounts &&
    !baseAccounts.some((a) => a.platform === selectedPlatform);
  useEffect(() => {
    if (pickGone) onSelectPlatform?.(null);
  }, [pickGone, onSelectPlatform]);

  // A pick whose settled answer has no TikTok detail: back to the default.
  const pickMissing =
    selectedPlatform === 'tiktok' &&
    !pending &&
    own.data?.platform === 'tiktok' &&
    !own.data.tiktok;
  useEffect(() => {
    if (pickMissing) onSelectPlatform?.(null);
  }, [pickMissing, onSelectPlatform]);

  const accounts: HubAccountSummary[] = view?.data.accounts ?? [];
  const account = view ? accounts.find((a) => a.platform === view.platform) : undefined;
  // The pick shows immediately; the data catches up once it arrives.
  const switchValue: DashboardPlatform =
    pending && selectedPlatform ? selectedPlatform : (view?.platform ?? 'instagram');

  let historySince: string | null = null;
  if (view?.platform === 'tiktok' && view.data.tiktok) {
    const first = view.data.tiktok.followerHistory[0]?.date;
    if (first) {
      const start = new Date();
      start.setDate(start.getDate() - (period - 1));
      if (dayDiff(localDay(start), first) > 1) historySince = first;
    }
  }

  return {
    period,
    setPeriod,
    loading: own.isLoading,
    pending,
    view,
    accounts,
    account,
    switchValue,
    historySince,
  };
}
