import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Consent } from '../consent';
import {
  PENDING_REVOKE_KEY,
  REVOKE_RETRY_DELAYS_MS,
  SYNCED_KEY,
  resetAdsConsentSyncForTests,
  syncAdsConsent,
} from '../adsConsentSync';

const consent = (marketing: boolean): Consent =>
  ({ analytics: false, support: false, marketing, decidedAt: 'x' }) as Consent;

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

    it('never retries a failed grant, and a retry never grants', async () => {
      vi.useFakeTimers();
      const rpc = vi.fn<Rpc>().mockRejectedValue(new Error('down'));
      await run({ consent: consent(true), prev: { userId: 'u1', marketing: false } }, rpc);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(rpc).toHaveBeenCalledTimes(1);
    });
  });
});
