import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedConsent } from '../../test/consent';

const AW_ID = 'AW-123456789';

function tagScripts() {
  return document.head.querySelectorAll('script[src^="https://www.googletagmanager.com/gtag/js"]');
}

/** Each queued gtag call as a plain array (the stub pushes `arguments` objects). */
function queuedCalls(): unknown[][] {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

describe('googleAdsLoader', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_GOOGLE_ADS_ID', AW_ID);
    vi.stubEnv('VITE_META_PIXEL_ID', 'PIXEL');
    vi.stubEnv('VITE_OPENAI_PIXEL_ID', 'OAI_PIXEL');
    localStorage.clear();
    document.head.querySelectorAll('script').forEach((s) => s.remove());
    delete window.dataLayer;
    delete window.gtag;
    delete window.fbq;
    delete window._fbq;
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('injects gtag.js once, for the configured ID', async () => {
    const { loadGoogleAds } = await import('../googleAdsLoader');
    loadGoogleAds();
    loadGoogleAds();
    const scripts = tagScripts();
    expect(scripts).toHaveLength(1);
    expect((scripts[0] as HTMLScriptElement).src).toBe(
      `https://www.googletagmanager.com/gtag/js?id=${AW_ID}`,
    );
  });

  // App Store: an ad tag inside the iOS app is "tracking" and would need the ATT prompt.
  it('does nothing inside the iOS app, even with marketing consent', async () => {
    seedConsent({ marketing: true });
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' });
    try {
      const { loadGoogleAds } = await import('../googleAdsLoader');
      loadGoogleAds();
      expect(tagScripts()).toHaveLength(0);
      expect(window.dataLayer).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does nothing when VITE_GOOGLE_ADS_ID is unset (dev, staging)', async () => {
    vi.stubEnv('VITE_GOOGLE_ADS_ID', '');
    const { loadGoogleAds } = await import('../googleAdsLoader');
    loadGoogleAds();
    expect(tagScripts()).toHaveLength(0);
    expect(window.dataLayer).toBeUndefined();
  });

  it('queues Consent Mode default denied, then granted, before config', async () => {
    const { loadGoogleAds } = await import('../googleAdsLoader');
    loadGoogleAds();
    const calls = queuedCalls();
    expect(calls.map((c) => c.slice(0, 2))).toEqual([
      ['consent', 'default'],
      ['consent', 'update'],
      ['js', expect.any(Date)],
      ['config', AW_ID],
    ]);
    expect(calls[0][2]).toMatchObject({ ad_storage: 'denied', ad_user_data: 'denied' });
    expect(calls[1][2]).toMatchObject({ ad_storage: 'granted', ad_personalization: 'granted' });
  });

  it('pushes the arguments object gtag.js expects, not an array', async () => {
    const { loadGoogleAds } = await import('../googleAdsLoader');
    loadGoogleAds();
    expect(Array.isArray(window.dataLayer?.[0])).toBe(false);
  });

  it('loadGoogleAdsWhenIdle skips the load if marketing was revoked before it fires', async () => {
    vi.useFakeTimers();
    seedConsent({ marketing: true });
    const { loadGoogleAdsWhenIdle } = await import('../googleAdsLoader');
    loadGoogleAdsWhenIdle();
    seedConsent({ marketing: false });
    vi.advanceTimersByTime(5000);
    expect(tagScripts()).toHaveLength(0);
  });

  it('retries after gtag.js fails to load', async () => {
    const { loadGoogleAds } = await import('../googleAdsLoader');
    loadGoogleAds();
    (tagScripts()[0] as HTMLScriptElement).onerror?.(new Event('error'));
    expect(tagScripts()).toHaveLength(0);
    loadGoogleAds();
    expect(tagScripts()).toHaveLength(1);
  });

  it('denies again and clears _gcl_ cookies when consent was revoked during the download', async () => {
    seedConsent({ marketing: true });
    const { loadGoogleAds } = await import('../googleAdsLoader');
    loadGoogleAds();
    seedConsent({ marketing: false });
    document.cookie = '_gcl_au=1.1.x; path=/';
    (tagScripts()[0] as HTMLScriptElement).onload?.(new Event('load'));
    expect(queuedCalls().at(-1)).toEqual([
      'consent',
      'update',
      expect.objectContaining({ ad_storage: 'denied' }),
    ]);
    expect(document.cookie).not.toContain('_gcl_au');
  });

  it('sends no conversion without marketing consent', async () => {
    seedConsent({ marketing: false });
    const { trackGoogleAdsConversion } = await import('../googleAdsLoader');
    trackGoogleAdsConversion('signup');
    expect(window.dataLayer).toBeUndefined();
    expect(tagScripts()).toHaveLength(0);
  });

  it('loads the tag before the idle window when a conversion arrives first', async () => {
    seedConsent({ marketing: true });
    const { trackGoogleAdsConversion } = await import('../googleAdsLoader');
    trackGoogleAdsConversion('purchase', { amount: 97, transactionId: 'in_1' });
    expect(tagScripts()).toHaveLength(1);
    expect(queuedCalls().at(-1)).toEqual([
      'event',
      'conversion',
      { send_to: `${AW_ID}/purchase`, value: 97, currency: 'BRL', transaction_id: 'in_1' },
    ]);
  });

  it('reports the purchase with the price remembered at checkout start, once', async () => {
    seedConsent({ marketing: true });
    sessionStorage.clear();
    const { rememberCheckoutValue, reportPurchaseConversion, PURCHASE_CONVERSION_LABEL } =
      await import('../googleAdsLoader');
    rememberCheckoutValue(9990, 'brl', 'ws-1');
    reportPurchaseConversion();
    expect(queuedCalls().at(-1)).toEqual([
      'event',
      'conversion',
      { send_to: `${AW_ID}/${PURCHASE_CONVERSION_LABEL}`, value: 99.9, currency: 'BRL' },
    ]);
    expect(window.fbq?.queue.at(-1)).toEqual([
      'track',
      'Purchase',
      { value: 99.9, currency: 'BRL' },
    ]);
    // The ChatGPT ads pixel runs in its frame; announce it ready and read what it was sent.
    const frame = document.querySelector<HTMLIFrameElement>('iframe[src="/oaiq-frame.html"]')!;
    const postSpy = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel: 'mesaas-oaiq', ready: true },
        origin: window.location.origin,
        source: frame.contentWindow,
      }),
    );
    const sub = () =>
      postSpy.mock.calls
        .map(([m]) => (m as { call: unknown[] }).call)
        .find((c) => c[1] === 'subscription_created');
    await vi.waitFor(() => expect(sub()).toBeDefined());
    expect(sub()!.slice(0, 3)).toEqual([
      'measure',
      'subscription_created',
      { type: 'plan_enrollment', amount: 9990, currency: 'BRL' },
    ]);
    expect(sessionStorage.length).toBe(0);
    reportPurchaseConversion();
    expect(queuedCalls().at(-1)).toEqual([
      'event',
      'conversion',
      { send_to: `${AW_ID}/${PURCHASE_CONVERSION_LABEL}` },
    ]);
  });

  it('reports the purchase in the currency remembered at checkout start', async () => {
    seedConsent({ marketing: true });
    sessionStorage.clear();
    const { rememberCheckoutValue, reportPurchaseConversion, PURCHASE_CONVERSION_LABEL } =
      await import('../googleAdsLoader');
    rememberCheckoutValue(4900, 'usd', 'ws-1');
    reportPurchaseConversion();
    expect(queuedCalls().at(-1)).toEqual([
      'event',
      'conversion',
      { send_to: `${AW_ID}/${PURCHASE_CONVERSION_LABEL}`, value: 49, currency: 'USD' },
    ]);
    expect(window.fbq?.queue.at(-1)).toEqual(['track', 'Purchase', { value: 49, currency: 'USD' }]);
    const frame = document.querySelector<HTMLIFrameElement>('iframe[src="/oaiq-frame.html"]')!;
    const postSpy = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel: 'mesaas-oaiq', ready: true },
        origin: window.location.origin,
        source: frame.contentWindow,
      }),
    );
    const sub = () =>
      postSpy.mock.calls
        .map(([m]) => (m as { call: unknown[] }).call)
        .find((c) => c[1] === 'subscription_created');
    await vi.waitFor(() => expect(sub()).toBeDefined());
    expect(sub()!.slice(0, 3)).toEqual([
      'measure',
      'subscription_created',
      { type: 'plan_enrollment', amount: 4900, currency: 'USD' },
    ]);
    expect(sessionStorage.length).toBe(0);
  });

  it('reads a value stored without a currency (older tab) as BRL', async () => {
    seedConsent({ marketing: true });
    sessionStorage.clear();
    sessionStorage.setItem('gads_checkout_value_cents', '9990');
    const { reportPurchaseConversion, PURCHASE_CONVERSION_LABEL } =
      await import('../googleAdsLoader');
    reportPurchaseConversion();
    expect(queuedCalls().at(-1)).toEqual([
      'event',
      'conversion',
      { send_to: `${AW_ID}/${PURCHASE_CONVERSION_LABEL}`, value: 99.9, currency: 'BRL' },
    ]);
  });
  describe('purchase deduplication id', () => {
    async function sentMeasure() {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[src="/oaiq-frame.html"]')!;
      const postSpy = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { channel: 'mesaas-oaiq', ready: true },
          origin: window.location.origin,
          source: frame.contentWindow,
        }),
      );
      return () =>
        postSpy.mock.calls
          .map(([m]) => (m as { call: unknown[] }).call)
          .filter((c) => c[0] === 'measure' && c[1] === 'subscription_created');
    }

    it('sends sha256(subscription:<workspace>) as the event id, then clears the key', async () => {
      seedConsent({ marketing: true });
      sessionStorage.clear();
      const { rememberCheckoutValue, reportPurchaseConversion } =
        await import('../googleAdsLoader');
      rememberCheckoutValue(9990, 'brl', 'ws-1');
      reportPurchaseConversion();
      const measures = await sentMeasure();
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode('subscription:ws-1'),
      );
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      );
      await vi.waitFor(() => expect(measures()).toHaveLength(1));
      expect(measures()[0][3]).toEqual({ event_id: hex });
      expect(sessionStorage.length).toBe(0);
    });

    it('falls back to the signed-in workspace when nothing was remembered (new tab, storage cleared)', async () => {
      seedConsent({ marketing: true });
      sessionStorage.clear();
      const { reportPurchaseConversion } = await import('../googleAdsLoader');
      reportPurchaseConversion('ws-2');
      const measures = await sentMeasure();
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode('subscription:ws-2'),
      );
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      );
      await vi.waitFor(() => expect(measures()).toHaveLength(1));
      expect(measures()[0][3]).toEqual({ event_id: hex });
    });

    it('the workspace remembered at checkout start wins over the fallback', async () => {
      seedConsent({ marketing: true });
      sessionStorage.clear();
      const { rememberCheckoutValue, reportPurchaseConversion } =
        await import('../googleAdsLoader');
      rememberCheckoutValue(9990, 'brl', 'ws-1');
      reportPurchaseConversion('ws-2');
      const measures = await sentMeasure();
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode('subscription:ws-1'),
      );
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      );
      await vi.waitFor(() => expect(measures()).toHaveLength(1));
      expect(measures()[0][3]).toEqual({ event_id: hex });
    });

    it('without any workspace id the ChatGPT event is not sent: the server one could not be deduplicated', async () => {
      seedConsent({ marketing: true });
      sessionStorage.clear();
      const { rememberCheckoutValue, reportPurchaseConversion, PURCHASE_CONVERSION_LABEL } =
        await import('../googleAdsLoader');
      rememberCheckoutValue(9990, 'brl');
      reportPurchaseConversion();
      await new Promise((r) => setTimeout(r, 20));
      // The pixel frame is only created for an event that is going out.
      expect(document.querySelector('iframe[src="/oaiq-frame.html"]')).toBeNull();
      // Google and Meta have no server-side twin, so they still go out.
      expect(queuedCalls().at(-1)).toEqual([
        'event',
        'conversion',
        { send_to: `${AW_ID}/${PURCHASE_CONVERSION_LABEL}`, value: 99.9, currency: 'BRL' },
      ]);
      expect(window.fbq?.queue.at(-1)).toEqual([
        'track',
        'Purchase',
        { value: 99.9, currency: 'BRL' },
      ]);
    });
  });
});
