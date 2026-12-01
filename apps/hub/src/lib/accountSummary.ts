import type { HubAccountSummary } from '../types';
import { syncAge } from './dashboardFormat';

/** What the sync line of an account says. null: a reconnect with no sync at all (no line). */
export type SyncLine =
  | { kind: 'last'; iso: string }
  | { kind: 'minutes' | 'hours'; n: number }
  | { kind: 'date'; iso: string }
  | { kind: 'never' };

export function accountSync(account: HubAccountSummary, now: Date): SyncLine | null {
  const age = syncAge(account.lastSyncedAt, now);
  if (account.state === 'needs_reconnect') {
    return age.kind === 'never' ? null : { kind: 'last', iso: account.lastSyncedAt as string };
  }
  if (age.kind === 'minutes' || age.kind === 'hours') return { kind: age.kind, n: age.n };
  if (age.kind === 'date') return { kind: 'date', iso: age.iso };
  return { kind: 'never' };
}

export interface AccountStat {
  key: string;
  /** i18n key inside `hubHome`. */
  labelKey: string;
  /** pt default for `t()`. */
  defaultLabel: string;
  value: number | null | undefined;
}

export function accountStats(account: HubAccountSummary): AccountStat[] {
  if (account.platform === 'instagram') {
    return [
      {
        key: 'reach',
        labelKey: 'accounts.stats.reach28d',
        defaultLabel: 'Alcance, 28 dias',
        value: account.instagram?.reach28d,
      },
      {
        key: 'views',
        labelKey: 'accounts.stats.views28d',
        defaultLabel: 'Visualizações, 28 dias',
        value: account.instagram?.impressions28d,
      },
      {
        key: 'posts',
        labelKey: 'accounts.stats.posts',
        defaultLabel: 'Publicações',
        value: account.instagram?.mediaCount,
      },
    ];
  }
  return [
    {
      key: 'views',
      labelKey: 'accounts.stats.views30d',
      defaultLabel: 'Visualizações, 30 dias',
      value: account.tiktok?.views30d,
    },
    {
      key: 'likes',
      labelKey: 'accounts.stats.likesTotal',
      defaultLabel: 'Curtidas no total',
      value: account.tiktok?.likesTotal,
    },
    {
      key: 'videos',
      labelKey: 'accounts.stats.videos',
      defaultLabel: 'Vídeos',
      value: account.tiktok?.videoCount,
    },
  ];
}

/** null: a reconnect (no delta shown) or no delta. `value` is signed. */
export function followersDelta(account: HubAccountSummary): {
  kind: 'window' | 'since' | 'noneWindow' | 'noneSince';
  value: number;
  since: string;
  positive: boolean;
} | null {
  const delta = account.followersDelta;
  if (account.state === 'needs_reconnect' || !delta) return null;
  if (delta.value === 0) {
    return {
      kind: delta.fullWindow ? 'noneWindow' : 'noneSince',
      value: 0,
      since: delta.since,
      positive: false,
    };
  }
  return {
    kind: delta.fullWindow ? 'window' : 'since',
    value: delta.value,
    since: delta.since,
    positive: delta.value > 0,
  };
}
