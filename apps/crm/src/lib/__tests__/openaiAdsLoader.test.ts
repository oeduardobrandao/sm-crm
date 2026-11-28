import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedConsent } from '../../test/consent';

const PIXEL_ID = 'WKVtestPixel';

function frames(): HTMLIFrameElement[] {
  return Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[src="/oaiq-frame.html"]'));
}

/** Spies on what the parent posts into the frame, then announces the frame as ready. */
function readyFrame(frame: HTMLIFrameElement) {
  const win = frame.contentWindow!;
  const postSpy = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { channel: 'mesaas-oaiq', ready: true },
      origin: window.location.origin,
      source: win,
    }),
  );
  const calls = () => postSpy.mock.calls.map(([msg]) => (msg as { call: unknown[] }).call);
  return { postSpy, calls };
}

describe('openaiAdsLoader', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_OPENAI_PIXEL_ID', PIXEL_ID);
    vi.stubEnv('DEV', false);
    localStorage.clear();
    document.body.replaceChildren();
    window.history.replaceState(null, '', '/');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('runs the SDK only in a hidden same-origin frame, never on the page itself', async () => {
    seedConsent({ marketing: true });
    const { loadOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    loadOpenAiAds();
    expect(frames()).toHaveLength(1);
    const frame = frames()[0];
    // A signed-in boot must not hand OpenAI `/clientes/123` as the referrer.
    expect(frame.referrerPolicy).toBe('origin');
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.tabIndex).toBe(-1);
    expect(document.querySelector('script[src*="oaiq"]')).toBeNull();
    expect((window as { oaiq?: unknown }).oaiq).toBeUndefined();
  });

  it('queues init (no debug), consent and the first page_viewed until the frame is ready', async () => {
    seedConsent({ marketing: true });
    const { loadOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    const { postSpy, calls } = readyFrame(frames()[0]);
    expect(calls()).toEqual([
      ['init', { pixelId: PIXEL_ID, debug: false }],
      ['consent', true],
      ['measure', 'page_viewed', { type: 'contents' }],
    ]);
    // Always to our own origin, never '*'.
    expect(postSpy.mock.calls.every(([, origin]) => origin === window.location.origin)).toBe(true);
  });

  it('passes the landing ad click id to init, captured before consent', async () => {
    window.history.replaceState(null, '', '/?oppref=click-123&utm_source=chatgpt');
    const { captureOpenAiClickId, loadOpenAiAds } = await import('../openaiAdsLoader');
    captureOpenAiClickId();
    // The SPA moves on before the visitor accepts the banner.
    window.history.replaceState(null, '', '/criar-conta');
    seedConsent({ marketing: true });
    loadOpenAiAds();
    const { calls } = readyFrame(frames()[0]);
    expect(calls()[0]).toEqual(['init', { pixelId: PIXEL_ID, debug: false, oppref: 'click-123' }]);
  });

  it('ignores ready messages that do not come from its frame', async () => {
    seedConsent({ marketing: true });
    const { loadOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    const postSpy = vi.spyOn(frames()[0].contentWindow!, 'postMessage');
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel: 'mesaas-oaiq', ready: true },
        origin: window.location.origin,
        source: window,
      }),
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel: 'mesaas-oaiq', ready: true },
        origin: 'https://evil.example',
        source: frames()[0].contentWindow,
      }),
    );
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('does nothing inside the iOS app, even with marketing consent', async () => {
    seedConsent({ marketing: true });
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' });
    const { loadOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    expect(frames()).toHaveLength(0);
  });

  it('does nothing when VITE_OPENAI_PIXEL_ID is unset (dev, staging)', async () => {
    vi.stubEnv('VITE_OPENAI_PIXEL_ID', '');
    const { loadOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    expect(frames()).toHaveLength(0);
  });

  it('loadOpenAiAdsWhenIdle skips the load if marketing was revoked before it fires', async () => {
    vi.useFakeTimers();
    seedConsent({ marketing: true });
    const { loadOpenAiAdsWhenIdle } = await import('../openaiAdsLoader');
    loadOpenAiAdsWhenIdle();
    seedConsent({ marketing: false });
    vi.advanceTimersByTime(5000);
    expect(frames()).toHaveLength(0);
  });

  it('revokes in the frame and clears the cookies the SDK left on our origin', async () => {
    seedConsent({ marketing: true });
    const { loadOpenAiAds, disableOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    const { calls } = readyFrame(frames()[0]);
    document.cookie = '__oppref=abc; path=/';
    document.cookie = '__obref=def; path=/';
    localStorage.setItem('oaiq_consent', 'true');
    disableOpenAiAds();
    expect(calls().at(-1)).toEqual(['consent', false]);
    expect(document.cookie).not.toContain('__oppref');
    expect(document.cookie).not.toContain('__obref');
    expect(localStorage.getItem('oaiq_consent')).toBeNull();
  });

  it('re-enables the SDK when marketing is granted again after a revoke', async () => {
    seedConsent({ marketing: true });
    const { loadOpenAiAds, disableOpenAiAds } = await import('../openaiAdsLoader');
    loadOpenAiAds();
    const { calls } = readyFrame(frames()[0]);
    disableOpenAiAds();
    loadOpenAiAds();
    expect(calls().at(-1)).toEqual(['consent', true]);
    expect(frames()).toHaveLength(1);
  });

  it('sends no event without marketing consent', async () => {
    seedConsent({ marketing: false });
    const { trackOpenAiAdsEvent } = await import('../openaiAdsLoader');
    trackOpenAiAdsEvent({ name: 'registration_completed', data: { type: 'customer_action' } });
    expect(frames()).toHaveLength(0);
  });

  it('loads the frame when an event arrives before the idle window, and delivers it', async () => {
    seedConsent({ marketing: true });
    const { trackOpenAiAdsEvent } = await import('../openaiAdsLoader');
    trackOpenAiAdsEvent({
      name: 'subscription_created',
      data: { type: 'plan_enrollment', amount: 9700, currency: 'BRL' },
    });
    expect(frames()).toHaveLength(1);
    const { calls } = readyFrame(frames()[0]);
    expect(calls().at(-1)).toEqual([
      'measure',
      'subscription_created',
      { type: 'plan_enrollment', amount: 9700, currency: 'BRL' },
    ]);
  });

  describe("advanced matching with the person's own data", () => {
    const IDENTITY = {
      email: '  Test@Example.com ',
      phone: '(11) 98765-4321',
      name: "José  O'Connor",
      externalId: 'user-1',
    };
    const HASHED = {
      email_sha256: '973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b',
      phone_number_sha256: '029c7290f14c4516673508635f0519db95f7daf42057fd0e4ad1de84c5408a66',
      external_id_sha256: 'c6c289e49e9c05b2145860387b73bcb18df43fb09a1e4a4a9713c76c88bb541b',
      first_name_sha256: 'd994e1d001886fe5b45b1267bd1fa2b752ac50742579bd3dad7b2a2aa0ed6866',
      last_name_sha256: '7a0fbfdf40cbeb97429bdb88f512cecd27f0d44b7e57986ab578423bb61936ac',
    };
    // sha256('registration:user-1')
    const REG_ID_SHA256 = '16c7402314f0c8581bddf1721df87c85fc97873a3241d91890502e0ab8bfacd8';
    const flush = () => new Promise((r) => setTimeout(r, 100));

    it('normalizes phones the way OpenAI documents, reading 10/11 bare digits as Brazilian', async () => {
      const { normalizeAdsPhone } = await import('../openaiAdsLoader');
      expect(normalizeAdsPhone('(11) 98765-4321')).toBe('5511987654321');
      expect(normalizeAdsPhone('11987654321')).toBe('5511987654321');
      expect(normalizeAdsPhone('(21) 3456-7890')).toBe('552134567890');
      expect(normalizeAdsPhone('+55 11 98765-4321')).toBe('5511987654321');
      // US numbers are stored as digits with their country code (setupHelpers).
      expect(normalizeAdsPhone('14155552671')).toBe('14155552671');
      expect(normalizeAdsPhone('+1 (415) 555-2671')).toBe('14155552671');
      expect(normalizeAdsPhone('123')).toBeNull();
      expect(normalizeAdsPhone('')).toBeNull();
    });

    it('normalizes names: lowercase, no spaces or ASCII punctuation, accents kept', async () => {
      const { normalizeAdsName } = await import('../openaiAdsLoader');
      expect(normalizeAdsName("O'Connor")).toBe('oconnor');
      expect(normalizeAdsName('José')).toBe('josé');
      expect(normalizeAdsName('Mary Jane')).toBe('maryjane');
    });

    it('hashes email, phone, id and first/last name to lowercase SHA-256 hex', async () => {
      const { hashOpenAiAdsIdentity } = await import('../openaiAdsLoader');
      expect(await hashOpenAiAdsIdentity(IDENTITY)).toEqual(HASHED);
      expect(await hashOpenAiAdsIdentity({ email: 'no-at-sign' })).toBeNull();
    });

    it('re-inits with the hashed user, then measures with the event_id', async () => {
      seedConsent({ marketing: true });
      const { trackOpenAiAdsEvent } = await import('../openaiAdsLoader');
      trackOpenAiAdsEvent(
        { name: 'registration_completed', data: { type: 'customer_action' } },
        { identity: IDENTITY, eventId: 'registration:user-1' },
      );
      const { calls } = readyFrame(frames()[0]);
      await vi.waitFor(() => expect(calls().at(-1)?.[1]).toBe('registration_completed'));
      const all = calls();
      expect(all.slice(-2)).toEqual([
        ['init', { pixelId: PIXEL_ID, debug: false, user: HASHED }],
        [
          'measure',
          'registration_completed',
          { type: 'customer_action' },
          { event_id: REG_ID_SHA256 },
        ],
      ]);
      // Never the plain values.
      expect(JSON.stringify(all)).not.toMatch(/example\.com|98765|Connor|user-1/i);
    });

    it('uses the signed-in identity, sends the user once, and clears it on sign-out', async () => {
      seedConsent({ marketing: true });
      const { trackOpenAiAdsEvent, setOpenAiAdsIdentity } = await import('../openaiAdsLoader');
      setOpenAiAdsIdentity(IDENTITY);
      trackOpenAiAdsEvent({ name: 'checkout_started', data: { type: 'contents' } });
      const { calls } = readyFrame(frames()[0]);
      await vi.waitFor(() => expect(calls().at(-1)?.[1]).toBe('checkout_started'));
      trackOpenAiAdsEvent({ name: 'trial_started', data: { type: 'plan_enrollment' } });
      await vi.waitFor(() => expect(calls().at(-1)?.[1]).toBe('trial_started'));
      const inits = calls().filter(([cmd]) => cmd === 'init');
      expect(inits).toHaveLength(2); // the load's own init + one with the user
      expect(calls().at(-1)).toEqual(['measure', 'trial_started', { type: 'plan_enrollment' }]);
      setOpenAiAdsIdentity(null);
      expect(calls().at(-1)).toEqual(['init', { pixelId: PIXEL_ID, debug: false, user: {} }]);
    });

    it('drops the event if marketing is revoked while hashing', async () => {
      seedConsent({ marketing: true });
      const { trackOpenAiAdsEvent, disableOpenAiAds } = await import('../openaiAdsLoader');
      trackOpenAiAdsEvent(
        { name: 'trial_started', data: { type: 'plan_enrollment' } },
        { identity: IDENTITY },
      );
      const { calls } = readyFrame(frames()[0]);
      disableOpenAiAds();
      await flush();
      expect(calls().some(([cmd, name]) => cmd === 'measure' && name === 'trial_started')).toBe(
        false,
      );
      expect(calls().some(([, arg]) => (arg as { user?: unknown })?.user)).toBe(false);
    });

    it('never sends the previous person when the identity changes while hashing', async () => {
      seedConsent({ marketing: true });
      const { trackOpenAiAdsEvent, setOpenAiAdsIdentity } = await import('../openaiAdsLoader');
      setOpenAiAdsIdentity(IDENTITY);
      trackOpenAiAdsEvent({ name: 'checkout_started', data: { type: 'contents' } });
      const { calls } = readyFrame(frames()[0]);
      setOpenAiAdsIdentity(null);
      await vi.waitFor(() => expect(calls().at(-1)?.[1]).toBe('checkout_started'));
      expect(calls().some(([, arg]) => (arg as { user?: unknown })?.user)).toBe(false);
    });
  });
  describe('signupAdsMetadata', () => {
    afterEach(() => {
      for (const n of ['__oppref', '__obref']) document.cookie = `${n}=; max-age=0; path=/`;
    });

    it('carries the consent, the click id and the browser id when granted', async () => {
      seedConsent({ marketing: true });
      window.history.replaceState(null, '', '/?oppref=click-9');
      const { captureOpenAiClickId, signupAdsMetadata } = await import('../openaiAdsLoader');
      captureOpenAiClickId();
      document.cookie = '__obref=br-1; path=/';
      expect(signupAdsMetadata()).toEqual({ granted: true, oppref: 'click-9', obref: 'br-1' });
    });

    it('falls back to the __oppref cookie and omits missing ids', async () => {
      seedConsent({ marketing: true });
      document.cookie = '__oppref=ck; path=/';
      const { signupAdsMetadata } = await import('../openaiAdsLoader');
      expect(signupAdsMetadata()).toEqual({ granted: true, oppref: 'ck' });
    });

    it('is only { granted: false } without consent, even with ids around', async () => {
      seedConsent({ marketing: false });
      document.cookie = '__oppref=ck; path=/';
      const { signupAdsMetadata } = await import('../openaiAdsLoader');
      expect(signupAdsMetadata()).toEqual({ granted: false });
    });
  });
});
