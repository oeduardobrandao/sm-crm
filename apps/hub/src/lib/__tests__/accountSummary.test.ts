import { describe, expect, it } from 'vitest';
import { accountStats, accountSync, followersDelta } from '../accountSummary';
import type { HubAccountSummary } from '../../types';

const NOW = new Date('2026-11-10T12:00:00Z');
const base = (over: Partial<HubAccountSummary> = {}): HubAccountSummary => ({
  platform: 'instagram',
  state: 'connected',
  username: 'x',
  followerCount: 10,
  followersDelta: null,
  lastSyncedAt: '2026-11-10T11:30:00Z',
  instagram: { reach28d: 1, impressions28d: 2, mediaCount: 3 },
  ...over,
});

describe('accountSync', () => {
  it('reconnect with a sync date: last', () => {
    const a = base({ state: 'needs_reconnect', lastSyncedAt: '2026-11-01T10:00:00Z' });
    expect(accountSync(a, NOW)).toEqual({ kind: 'last', iso: '2026-11-01T10:00:00Z' });
  });
  it('reconnect with no sync: null', () => {
    expect(accountSync(base({ state: 'needs_reconnect', lastSyncedAt: null }), NOW)).toBeNull();
  });
  it('minutes, hours, date, never', () => {
    expect(accountSync(base(), NOW)).toEqual({ kind: 'minutes', n: 30 });
    expect(accountSync(base({ lastSyncedAt: '2026-11-10T09:00:00Z' }), NOW)).toEqual({
      kind: 'hours',
      n: 3,
    });
    expect(accountSync(base({ lastSyncedAt: '2026-11-01T09:00:00Z' }), NOW)).toEqual({
      kind: 'date',
      iso: '2026-11-01T09:00:00Z',
    });
    expect(accountSync(base({ lastSyncedAt: null }), NOW)).toEqual({ kind: 'never' });
  });
});

describe('accountStats', () => {
  it('instagram', () => {
    const s = accountStats(base());
    expect(s.map((x) => [x.key, x.labelKey, x.value])).toEqual([
      ['reach', 'accounts.stats.reach28d', 1],
      ['views', 'accounts.stats.views28d', 2],
      ['posts', 'accounts.stats.posts', 3],
    ]);
  });
  it('tiktok, and missing blocks give undefined', () => {
    const t = accountStats(
      base({
        platform: 'tiktok',
        instagram: undefined,
        tiktok: { views30d: 9, likesTotal: null, videoCount: 4 },
      }),
    );
    expect(t.map((x) => [x.key, x.labelKey, x.value])).toEqual([
      ['views', 'accounts.stats.views30d', 9],
      ['likes', 'accounts.stats.likesTotal', null],
      ['videos', 'accounts.stats.videos', 4],
    ]);
    expect(
      accountStats(base({ platform: 'tiktok', instagram: undefined })).map((x) => x.value),
    ).toEqual([undefined, undefined, undefined]);
  });
});

describe('followersDelta', () => {
  const d = (value: number, fullWindow: boolean) =>
    base({ followersDelta: { value, since: '2026-11-01', fullWindow } as never });
  it('null for no delta and for a reconnect', () => {
    expect(followersDelta(base())).toBeNull();
    expect(followersDelta({ ...d(5, true), state: 'needs_reconnect' })).toBeNull();
  });
  it('window, since, and the zero cases', () => {
    expect(followersDelta(d(5, true))).toEqual({
      kind: 'window',
      value: 5,
      since: '2026-11-01',
      positive: true,
    });
    expect(followersDelta(d(-3, false))).toEqual({
      kind: 'since',
      value: -3,
      since: '2026-11-01',
      positive: false,
    });
    expect(followersDelta(d(0, true))).toMatchObject({ kind: 'noneWindow', positive: false });
    expect(followersDelta(d(0, false))).toMatchObject({ kind: 'noneSince', value: 0 });
  });
});
