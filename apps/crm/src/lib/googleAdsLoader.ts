import { isNativeApp } from '../native/platform';
import { getConsent } from './consent';
import { purgeMarketingStorage } from './legacyStorage';
import { trackMetaEvent } from './metaPixelLoader';
import { trackOpenAiAdsEvent } from './openaiAdsLoader';
import type { BillingCurrency } from './planPrice';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const GOOGLE_ADS_ID = import.meta.env.VITE_GOOGLE_ADS_ID as string | undefined;

export const GOOGLE_TAG_SRC = 'https://www.googletagmanager.com/gtag/js';

/** Label of the "Compra" conversion action (Google Ads > Metas > Compra > snippet de evento). */
export const PURCHASE_CONVERSION_LABEL = 'sdWKCNvS268dEPru1oxF';
const CHECKOUT_VALUE_KEY = 'gads_checkout_value_cents';
/** Kept next to the cents. Missing (a tab from before USD billing) reads as BRL. */
const CHECKOUT_CURRENCY_KEY = 'gads_checkout_value_currency';
/** Workspace that started the checkout: the deduplication key of the server's subscription event. */
const CHECKOUT_WORKSPACE_KEY = 'gads_checkout_workspace_id';

const GRANTED = {
  ad_storage: 'granted',
  ad_user_data: 'granted',
  ad_personalization: 'granted',
} as const;
const DENIED = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
} as const;

let requested = false;

function gtag(...args: unknown[]): void {
  window.gtag?.(...args);
}

/**
 * Injects the Google Ads tag (gtag.js). Runs only after the visitor consented to the `marketing`
 * category, and only where `VITE_GOOGLE_ADS_ID` is set (production): dev and staging traffic
 * never reaches the Ads account.
 *
 * Consent Mode starts denied and is granted in the same tick, so the tag never writes `_gcl_*`
 * on a stale default. The `gclid` is read from the URL when the script loads: a visitor who
 * lands from an ad and consents only after navigating inside the SPA loses that attribution.
 */
export function loadGoogleAds(): void {
  // Never inside the iOS app: an ad tag there is App Store "tracking" and would need the ATT
  // prompt. The app does not offer the Publicidade category either (CookiePreferencesDialog).
  if (isNativeApp()) return;
  if (requested || !GOOGLE_ADS_ID || typeof document === 'undefined') return;
  requested = true;
  const dataLayer = (window.dataLayer = window.dataLayer ?? []);
  if (!window.gtag) {
    // gtag.js reads the `arguments` object off the queue, not an array: keep the stub's shape.
    window.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      dataLayer.push(arguments);
    };
  }
  gtag('consent', 'default', { ...DENIED, analytics_storage: 'denied' });
  gtag('consent', 'update', GRANTED);
  gtag('js', new Date());
  gtag('config', GOOGLE_ADS_ID);

  const script = document.createElement('script');
  script.src = `${GOOGLE_TAG_SRC}?id=${encodeURIComponent(GOOGLE_ADS_ID)}`;
  script.async = true;
  // A failed fetch (offline, ad blocker) must not leave `requested` stuck: a later consent
  // change retries.
  script.onerror = () => {
    requested = false;
    script.remove();
  };
  // Consent can be revoked while gtag.js is downloading: the queued `update granted` would then
  // run, so deny again and clear whatever the tag wrote.
  script.onload = () => {
    if (getConsent()?.marketing === true) return;
    disableGoogleAds();
  };
  document.head.appendChild(script);
}

/**
 * Same as loadGoogleAds but off the critical path (PageSpeed: third-party payload). The callback
 * re-reads consent when it fires: a visitor who revokes inside the window must not get the tag.
 */
export function loadGoogleAdsWhenIdle(): void {
  const loadIfStillConsented = () => {
    if (getConsent()?.marketing === true) loadGoogleAds();
  };
  if ('requestIdleCallback' in window) {
    requestIdleCallback(loadIfStillConsented, { timeout: 4000 });
  } else {
    setTimeout(loadIfStillConsented, 2500);
  }
}

/**
 * Revoke. The script cannot be unloaded, so Consent Mode goes back to denied (the tag stops
 * writing and sending ad identifiers) and the cookies it left are expired.
 */
export function disableGoogleAds(): void {
  gtag('consent', 'update', DENIED);
  purgeMarketingStorage();
}

/**
 * Reports a Google Ads conversion (`label` from the conversion action's tag setup). A no-op
 * without marketing consent, so call sites need no guard of their own. Loads the tag first when
 * the idle load has not fired yet: a checkout return reports on mount, before that window.
 */
export function trackGoogleAdsConversion(
  label: string,
  value?: { amount: number; currency?: string; transactionId?: string },
): void {
  if (!GOOGLE_ADS_ID || getConsent()?.marketing !== true) return;
  loadGoogleAds();
  gtag('event', 'conversion', {
    send_to: `${GOOGLE_ADS_ID}/${label}`,
    ...(value && {
      value: value.amount,
      currency: value.currency ?? 'BRL',
      ...(value.transactionId && { transaction_id: value.transactionId }),
    }),
  });
}

/**
 * Called when a checkout starts, so the return page can report the plan's price: Stripe's
 * success URL carries no plan. sessionStorage survives the round trip to the hosted checkout
 * in the same tab. `currency` is the workspace's billing currency, stored next to the cents.
 */
export function rememberCheckoutValue(
  cents: number | null | undefined,
  currency: BillingCurrency = 'brl',
  workspaceId?: string | null,
): void {
  try {
    if (workspaceId) sessionStorage.setItem(CHECKOUT_WORKSPACE_KEY, workspaceId);
    else sessionStorage.removeItem(CHECKOUT_WORKSPACE_KEY);
    if (cents && cents > 0) {
      sessionStorage.setItem(CHECKOUT_VALUE_KEY, String(cents));
      sessionStorage.setItem(CHECKOUT_CURRENCY_KEY, currency);
    } else {
      sessionStorage.removeItem(CHECKOUT_VALUE_KEY);
      sessionStorage.removeItem(CHECKOUT_CURRENCY_KEY);
    }
  } catch {
    // Storage blocked: the conversion still goes out, without a value.
  }
}

/**
 * Reports a successful checkout return, with the remembered price: the Google Ads "Compra"
 * conversion, the Meta Pixel `Purchase` event and the ChatGPT ads `subscription_created` event.
 *
 * The ChatGPT event has a server-side twin (Conversions API, id `subscription:<workspace>`), and
 * OpenAI only merges the two when both carry that id. The workspace remembered at checkout start
 * is used first; `fallbackWorkspaceId` (the signed-in workspace) covers a return in another tab
 * or with storage cleared. With neither, the browser event is not sent at all: it could only
 * be counted a second time.
 */
export function reportPurchaseConversion(fallbackWorkspaceId?: string | null): void {
  let cents: number | null = null;
  let currency = 'BRL';
  let workspaceId: string | null = null;
  try {
    workspaceId = sessionStorage.getItem(CHECKOUT_WORKSPACE_KEY) || null;
    sessionStorage.removeItem(CHECKOUT_WORKSPACE_KEY);
    cents = Number(sessionStorage.getItem(CHECKOUT_VALUE_KEY)) || null;
    if (sessionStorage.getItem(CHECKOUT_CURRENCY_KEY) === 'usd') currency = 'USD';
    sessionStorage.removeItem(CHECKOUT_VALUE_KEY);
    sessionStorage.removeItem(CHECKOUT_CURRENCY_KEY);
  } catch {
    // Storage blocked: report without a value.
  }
  trackGoogleAdsConversion(
    PURCHASE_CONVERSION_LABEL,
    cents ? { amount: cents / 100, currency } : undefined,
  );
  trackMetaEvent('Purchase', cents ? { value: cents / 100, currency } : undefined);
  workspaceId = workspaceId || fallbackWorkspaceId || null;
  if (!workspaceId) return;
  trackOpenAiAdsEvent(
    {
      name: 'subscription_created',
      data: cents
        ? { type: 'plan_enrollment', amount: Math.round(cents), currency }
        : { type: 'plan_enrollment' },
    },
    { eventId: `subscription:${workspaceId}` },
  );
}
