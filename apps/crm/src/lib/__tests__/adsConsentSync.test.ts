import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Consent } from '../consent';
import {
  PENDING_GRANT_KEY,
  PENDING_REVOKE_KEY,
  REVOKE_REASSERT_MS,
  REVOKE_RETRY_DELAYS_MS,
  REVOKE_SENT_AT_KEY,
  SYNCED_KEY,
  resetAdsConsentSyncForTests,
  syncAdsConsent,
} from '../adsConsentSync';

const consent = (marketing: boolean, decidedAt = 'x'): Consent =>
  ({ analytics: false, support: false, marketing, decidedAt }) as Consent;

type Args = Parameters<typeof syncAdsConsent>[0];
type Rpc = Args['rpc'];

describe('syncAdsConsent', () => {
  beforeEach(() => {
    resetAdsConsentSyncForTests();
    localStorage.clear();
    document.cookie = '__oppref=; max-age=0; path=/';
    document.cookie = '__obref=; max-age=0; path=/';
  });

  const run = (over: Partial<Args>, rpc: Rpc = vi.fn(async () => {})) =>
    syncAdsConsent({ userId: 'u1', consent: null, native: false, prev: null, rpc, ...over }).then(
      () => rpc as ReturnType<typeof vi.fn>,
    );

  it('does nothing in the native app', async () => {
    const rpc = await run({
      native: true,
      consent: consent(true),
      prev: { userId: 'u1', marketing: false },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('signed in with no stored consent calls nothing', async () => {
    const rpc = await run({ consent: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a stored grant at sign-in is not applied to the account', async () => {
    const rpc = await run({ consent: consent(true), prev: { userId: null, marketing: true } });
    expect(rpc).not.toHaveBeenCalled();
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBeNull();
    await run({ consent: consent(true), prev: null }, rpc);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('the same user flipping null to true grants with the cookie ids', async () => {
    document.cookie = '__oppref=op1; path=/';
    document.cookie = '__obref=ob1; path=/';
    const rpc = await run({ consent: consent(true), prev: { userId: 'u1', marketing: null } });
    expect(rpc).toHaveBeenCalledWith(true, 'op1', 'ob1');
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('true');
  });

  it('a revoke sends nulls and records it, once', async () => {
    localStorage.setItem(SYNCED_KEY('u1'), 'true');
    const rpc = await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } });
    expect(rpc).toHaveBeenCalledWith(false, null, null);
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');
    await run({ consent: consent(false), prev: { userId: 'u1', marketing: false } }, rpc);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('a signed-out revoke is remembered and sent first at the next sign-in, without a grant', async () => {
    const rpc = await run({
      userId: null,
      consent: consent(false),
      prev: { userId: null, marketing: true },
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toContain('"at"');
    await run({ consent: consent(true), prev: { userId: null, marketing: true } }, rpc);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual([false]);
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toBeNull();
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');
  });

  it('signing out with consent already false creates no pending revoke', async () => {
    await run({ userId: null, consent: consent(false), prev: { userId: 'u1', marketing: false } });
    await run({ userId: null, consent: consent(false), prev: null });
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toBeNull();
  });

  it('a signed-out grant after a signed-out revoke clears the pending revoke', async () => {
    await run({ userId: null, consent: consent(false), prev: { userId: null, marketing: true } });
    await run({ userId: null, consent: consent(true), prev: { userId: null, marketing: false } });
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toBeNull();
  });

  it('a rejected rpc leaves the state untouched, so it retries', async () => {
    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    const prev = { userId: 'u1', marketing: false };
    await run({ consent: consent(true), prev }, failing);
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBeNull();
    const ok = await run({ consent: consent(true), prev });
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it('a failed pending revoke stays pending', async () => {
    localStorage.setItem(PENDING_REVOKE_KEY, '{}');
    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    await run({ consent: consent(true) }, failing);
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).not.toBeNull();
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it('serializes runs: a grant then a quick revoke ends on the revoke', async () => {
    const order: boolean[] = [];
    const rpc: Rpc = async (g) => {
      await new Promise((r) => setTimeout(r, 5));
      order.push(g);
    };
    const base = { userId: 'u1', native: false, rpc } as const;
    const a = syncAdsConsent({
      ...base,
      consent: consent(true),
      prev: { userId: 'u1', marketing: false },
    });
    const b = syncAdsConsent({
      ...base,
      consent: consent(false),
      prev: { userId: 'u1', marketing: true },
    });
    await Promise.all([a, b]);
    expect(order.at(-1)).toBe(false);
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');
  });

  it('a revoke queued behind a slow run is still sent when a sign-out lands before it runs', async () => {
    const calls: boolean[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const rpc: Rpc = async (g) => {
      if (calls.length === 0) await gate;
      calls.push(g);
    };
    const base = { native: false, rpc } as const;
    // In flight: the user's own grant.
    const a = syncAdsConsent({
      ...base,
      userId: 'u1',
      consent: consent(true, 'd1'),
      prev: { userId: 'u1', marketing: null },
    });
    // Queued behind it: the revoke, then the sign-out that would otherwise replace it.
    const b = syncAdsConsent({
      ...base,
      userId: 'u1',
      consent: consent(false, 'd2'),
      prev: { userId: 'u1', marketing: true },
    });
    const c = syncAdsConsent({
      ...base,
      userId: null,
      consent: consent(false, 'd2'),
      prev: { userId: 'u1', marketing: false },
    });
    release();
    await Promise.all([a, b, c]);
    expect(calls.filter((g) => g === false)).toHaveLength(1);
    expect(calls.at(-1)).toBe(false);
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');
  });

  describe('failed revoke retry', () => {
    afterEach(() => {
      resetAdsConsentSyncForTests();
      vi.useRealTimers();
    });

    const flush = async () => {
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    };

    it('retries a failed revoke on a timer within the session, then records it', async () => {
      vi.useFakeTimers();
      const rpc = vi
        .fn<Rpc>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);
      await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } }, rpc);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(SYNCED_KEY('u1'))).toBeNull();

      await vi.advanceTimersByTimeAsync(REVOKE_RETRY_DELAYS_MS[0]);
      await flush();
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(rpc).toHaveBeenLastCalledWith(false, null, null);
      expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');

      await vi.advanceTimersByTimeAsync(REVOKE_RETRY_DELAYS_MS[1] * 10);
      expect(rpc).toHaveBeenCalledTimes(2);
    });

    it('retries as soon as the browser comes back online', async () => {
      vi.useFakeTimers();
      const rpc = vi
        .fn<Rpc>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);
      await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } }, rpc);
      window.dispatchEvent(new Event('online'));
      await flush();
      await vi.advanceTimersByTimeAsync(0);
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');
    });

    it('stops after the bounded backoff', async () => {
      vi.useFakeTimers();
      const rpc = vi.fn<Rpc>().mockRejectedValue(new Error('down'));
      await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } }, rpc);
      for (const d of REVOKE_RETRY_DELAYS_MS) {
        await vi.advanceTimersByTimeAsync(d);
        await flush();
      }
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(rpc).toHaveBeenCalledTimes(1 + REVOKE_RETRY_DELAYS_MS.length);
    });

    it('retries a failed signed-in grant on the timer, then records it', async () => {
      vi.useFakeTimers();
      const rpc = vi
        .fn<Rpc>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);
      await run({ consent: consent(true), prev: { userId: 'u1', marketing: false } }, rpc);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBe('x');

      await vi.advanceTimersByTimeAsync(REVOKE_RETRY_DELAYS_MS[0]);
      await flush();
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(rpc).toHaveBeenLastCalledWith(true, null, null);
      expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('true');
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBeNull();
    });

    it('a retry never grants without an owed grant', async () => {
      vi.useFakeTimers();
      // A failed revoke schedules the retry; by the time it fires the stored consent is a
      // grant nobody made while signed in (prev equals the current state on a retry run).
      const rpc = vi.fn<Rpc>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue();
      await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } }, rpc);
      await run({ consent: consent(true, 'later'), prev: { userId: null, marketing: true } }, rpc);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(rpc.mock.calls.filter((c) => c[0] === true)).toEqual([]);
    });
  });

  describe('owed grant (a signed-in grant whose RPC failed)', () => {
    const failing = () =>
      vi.fn<Rpc>(async () => {
        throw new Error('boom');
      });

    it('is retried after a reload (prev null) for the same user and the same choice', async () => {
      await run(
        { consent: consent(true, 'd1'), prev: { userId: 'u1', marketing: null } },
        failing(),
      );
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBe('d1');
      resetAdsConsentSyncForTests();
      const rpc = await run({ consent: consent(true, 'd1'), prev: null });
      expect(rpc).toHaveBeenCalledWith(true, null, null);
      expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('true');
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBeNull();
      await run({ consent: consent(true, 'd1'), prev: null }, rpc);
      expect(rpc).toHaveBeenCalledTimes(1);
    });

    it('is not applied to another user who signs in on the device', async () => {
      await run(
        { consent: consent(true, 'd1'), prev: { userId: 'u1', marketing: null } },
        failing(),
      );
      resetAdsConsentSyncForTests();
      const rpc = await run({ userId: 'u2', consent: consent(true, 'd1'), prev: null });
      expect(rpc).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBe('d1');
    });

    it('is dropped when the stored choice is a later one (re-granted while signed out)', async () => {
      await run(
        { consent: consent(true, 'd1'), prev: { userId: 'u1', marketing: null } },
        failing(),
      );
      resetAdsConsentSyncForTests();
      const rpc = await run({ consent: consent(true, 'd2'), prev: null });
      expect(rpc).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBeNull();
    });

    it('is dropped by a revoke, which is what the server ends on', async () => {
      await run(
        { consent: consent(true, 'd1'), prev: { userId: 'u1', marketing: null } },
        failing(),
      );
      const rpc = await run({
        consent: consent(false, 'd2'),
        prev: { userId: 'u1', marketing: true },
      });
      expect(rpc.mock.calls).toEqual([[false, null, null]]);
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBeNull();
    });

    it('a successful grant leaves no marker', async () => {
      await run({ consent: consent(true, 'd1'), prev: { userId: 'u1', marketing: null } });
      expect(localStorage.getItem(PENDING_GRANT_KEY('u1'))).toBeNull();
    });
  });

  describe('an opted-out browser re-asserts its revoke', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const NOW = new Date('2026-11-30T12:00:00.000Z');
    const optedOut = { consent: consent(false), prev: null } as const;

    it('records when the revoke was sent', async () => {
      vi.useFakeTimers({ now: NOW });
      await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } });
      expect(localStorage.getItem(REVOKE_SENT_AT_KEY('u1'))).toBe(NOW.toISOString());
    });

    it('stays quiet while the last revoke is fresh: no RPC on every page load', async () => {
      vi.useFakeTimers({ now: NOW });
      localStorage.setItem(SYNCED_KEY('u1'), 'false');
      localStorage.setItem(
        REVOKE_SENT_AT_KEY('u1'),
        new Date(NOW.getTime() - REVOKE_REASSERT_MS + 1000).toISOString(),
      );
      const rpc = await run(optedOut);
      await run(optedOut, rpc);
      expect(rpc).not.toHaveBeenCalled();
    });

    it('sends the revoke again once the last one is older than the interval', async () => {
      vi.useFakeTimers({ now: NOW });
      localStorage.setItem(SYNCED_KEY('u1'), 'false');
      localStorage.setItem(
        REVOKE_SENT_AT_KEY('u1'),
        new Date(NOW.getTime() - REVOKE_REASSERT_MS - 1000).toISOString(),
      );
      const rpc = await run(optedOut);
      expect(rpc.mock.calls).toEqual([[false, null, null]]);
      expect(localStorage.getItem(REVOKE_SENT_AT_KEY('u1'))).toBe(NOW.toISOString());
      await run(optedOut, rpc);
      expect(rpc).toHaveBeenCalledTimes(1);
    });

    it("a 'false' recorded before this rule (no timestamp) is re-sent once", async () => {
      vi.useFakeTimers({ now: NOW });
      localStorage.setItem(SYNCED_KEY('u1'), 'false');
      const rpc = await run(optedOut);
      await run(optedOut, rpc);
      expect(rpc.mock.calls).toEqual([[false, null, null]]);
    });

    it('an unreadable timestamp counts as stale', async () => {
      vi.useFakeTimers({ now: NOW });
      localStorage.setItem(SYNCED_KEY('u1'), 'false');
      localStorage.setItem(REVOKE_SENT_AT_KEY('u1'), 'garbage');
      const rpc = await run(optedOut);
      expect(rpc).toHaveBeenCalledTimes(1);
    });

    it('signing in on an opted-out browser sends the revoke at once, whatever the timestamp', async () => {
      vi.useFakeTimers({ now: NOW });
      localStorage.setItem(SYNCED_KEY('u1'), 'false');
      localStorage.setItem(REVOKE_SENT_AT_KEY('u1'), NOW.toISOString());
      const rpc = await run({ consent: consent(false), prev: { userId: null, marketing: false } });
      expect(rpc.mock.calls).toEqual([[false, null, null]]);
    });

    it('a tab left open re-asserts when it becomes visible again, once per interval', async () => {
      vi.useFakeTimers({ now: NOW });
      const rpc = await run({ consent: consent(false), prev: { userId: 'u1', marketing: true } });
      expect(rpc).toHaveBeenCalledTimes(1);
      const show = async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
      };
      await show();
      expect(rpc).toHaveBeenCalledTimes(1);
      vi.setSystemTime(new Date(NOW.getTime() + REVOKE_REASSERT_MS + 1000));
      await show();
      await show();
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(rpc).toHaveBeenLastCalledWith(false, null, null);
    });

    it('a failed sign-in re-assert stays owed: the timer sends it despite a fresh timestamp', async () => {
      vi.useFakeTimers({ now: NOW });
      localStorage.setItem(SYNCED_KEY('u1'), 'false');
      localStorage.setItem(REVOKE_SENT_AT_KEY('u1'), NOW.toISOString());
      const rpc = vi
        .fn<Rpc>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);
      await run({ consent: consent(false), prev: { userId: null, marketing: false } }, rpc);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(REVOKE_SENT_AT_KEY('u1'))).toBeNull();

      await vi.advanceTimersByTimeAsync(REVOKE_RETRY_DELAYS_MS[0]);
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(rpc).toHaveBeenLastCalledWith(false, null, null);
      expect(localStorage.getItem(REVOKE_SENT_AT_KEY('u1'))).not.toBeNull();
      resetAdsConsentSyncForTests();
    });
  });
});
