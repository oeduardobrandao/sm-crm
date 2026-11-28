import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Consent } from '../consent';
import { PENDING_REVOKE_KEY, SYNCED_KEY, syncAdsConsent } from '../adsConsentSync';

const consent = (marketing: boolean): Consent =>
  ({ analytics: false, support: false, marketing, decidedAt: 'x' }) as Consent;

describe('syncAdsConsent', () => {
  beforeEach(() => {
    localStorage.clear();
    document.cookie = '__oppref=; max-age=0; path=/';
    document.cookie = '__obref=; max-age=0; path=/';
  });

  const run = (over: Partial<Parameters<typeof syncAdsConsent>[0]>, rpc = vi.fn(async () => {})) =>
    syncAdsConsent({ userId: 'u1', consent: null, native: false, rpc, ...over }).then(() => rpc);

  it('does nothing in the native app', async () => {
    const rpc = await run({ native: true, consent: consent(true) });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('signed in with no stored consent calls nothing', async () => {
    const rpc = await run({ consent: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends a grant once with the cookie ids, then stays quiet', async () => {
    document.cookie = '__oppref=op1; path=/';
    document.cookie = '__obref=ob1; path=/';
    const rpc = await run({ consent: consent(true) });
    expect(rpc).toHaveBeenCalledWith(true, 'op1', 'ob1');
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('true');
    await run({ consent: consent(true) }, rpc);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('sends nulls for the ids on a revoke and records it', async () => {
    localStorage.setItem(SYNCED_KEY('u1'), 'true');
    const rpc = await run({ consent: consent(false) });
    expect(rpc).toHaveBeenCalledWith(false, null, null);
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('false');
  });

  it('remembers a signed-out revoke and sends it first at the next sign-in', async () => {
    const rpc = await run({ userId: null, consent: consent(false) });
    expect(rpc).not.toHaveBeenCalled();
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toContain('"at"');
    localStorage.setItem(SYNCED_KEY('u1'), 'true');
    await run({ consent: consent(true) }, rpc);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual([false, true]);
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toBeNull();
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBe('true');
  });

  it('a signed-out grant after a signed-out revoke clears the pending revoke', async () => {
    await run({ userId: null, consent: consent(false) });
    await run({ userId: null, consent: consent(true) });
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).toBeNull();
  });

  it('signed out with no stored consent leaves a pending revoke alone', async () => {
    await run({ userId: null, consent: consent(false) });
    await run({ userId: null, consent: null });
    expect(localStorage.getItem(PENDING_REVOKE_KEY)).not.toBeNull();
  });

  it('a rejected rpc leaves the state untouched, so it retries', async () => {
    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    await run({ consent: consent(true) }, failing);
    expect(localStorage.getItem(SYNCED_KEY('u1'))).toBeNull();
    const ok = await run({ consent: consent(true) });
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
});
