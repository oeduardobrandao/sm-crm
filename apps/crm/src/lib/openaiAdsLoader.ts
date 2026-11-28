import { isNativeApp } from '../native/platform';
import { getConsent } from './consent';
import { purgeMarketingStorage } from './legacyStorage';

const OPENAI_PIXEL_ID = import.meta.env.VITE_OPENAI_PIXEL_ID as string | undefined;

/** Same-origin page that hosts the pixel (public/oaiq-frame.html + oaiq-frame.js). */
export const OPENAI_FRAME_SRC = '/oaiq-frame.html';
const CHANNEL = 'mesaas-oaiq';

/**
 * The SDK's documented measurement events (`oaiq('measure', name, data)`). `data.type` must be
 * the event's data type, or the SDK drops the event. `amount` is an integer in minor units.
 */
export type OpenAiAdsEvent =
  | { name: 'registration_completed'; data: { type: 'customer_action' } }
  | { name: 'checkout_started'; data: { type: 'contents'; amount?: number; currency?: string } }
  | { name: 'trial_started'; data: { type: 'plan_enrollment' } }
  | {
      name: 'subscription_created';
      data: { type: 'plan_enrollment'; amount?: number; currency?: string };
    };

/**
 * The signed-in person's own contact data, in plain text and in memory only. It is hashed
 * (SHA-256, OpenAI's normalization) only when a conversion event goes out with consent, and
 * never read from the page: the SDK still runs in the empty frame.
 */
export interface OpenAiAdsIdentity {
  email?: string | null;
  phone?: string | null;
  /** Full name; split into first and last name. */
  name?: string | null;
  /** Our user id, sent hashed as `external_id_sha256`. */
  externalId?: string | null;
}

type HashedUser = Partial<
  Record<
    | 'email_sha256'
    | 'phone_number_sha256'
    | 'external_id_sha256'
    | 'first_name_sha256'
    | 'last_name_sha256',
    string
  >
>;

let frame: HTMLIFrameElement | null = null;
let frameReady = false;
let pending: unknown[][] = [];
let revoked = false;
let clickId: string | undefined;
let listening = false;
let identity: OpenAiAdsIdentity | null = null;
/** Bumped on every identity change, so a hash started for the previous person is discarded. */
let identityGeneration = 0;
/** The hashed `user` last sent to the SDK through `init`, so it is re-sent only on change. */
let sentUserKey: string | null = null;

/**
 * Reads the ChatGPT ad click id (`?oppref=`) from the landing URL, into memory only. Called at
 * boot, before consent, because the SPA can navigate away from the landing URL before the
 * visitor accepts the banner; nothing is stored or sent until the pixel loads with consent.
 */
export function captureOpenAiClickId(): void {
  if (typeof window === 'undefined') return;
  try {
    const value = new URLSearchParams(window.location.search).get('oppref');
    if (value) clickId = value;
  } catch {
    // Malformed URL: no click id.
  }
}

/** Metadata the signup sends so the server can attribute a conversion (consent + OpenAI ids). */
export type SignupAds = { granted: boolean; oppref?: string; obref?: string };

export function readCookie(name: string): string | undefined {
  try {
    if (typeof document === 'undefined') return undefined;
    for (const part of document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === name) {
        const value = decodeURIComponent(part.slice(eq + 1).trim());
        return value || undefined;
      }
    }
  } catch {
    // Blocked cookies or malformed value: no id.
  }
  return undefined;
}

/**
 * The `ads` signup metadata: the marketing consent held on this device and, only when granted,
 * the ad click id (captured landing value or the SDK's `__oppref` cookie) and browser id
 * (`__obref`). Read at submit time; missing ids are omitted.
 */
export function currentOpenAiIds(): { oppref?: string; obref?: string } {
  const oppref = clickId ?? readCookie('__oppref');
  const obref = readCookie('__obref');
  return { ...(oppref ? { oppref } : {}), ...(obref ? { obref } : {}) };
}

export function signupAdsMetadata(): SignupAds {
  if (getConsent()?.marketing !== true) return { granted: false };
  const { oppref, obref } = currentOpenAiIds();
  return { granted: true, ...(oppref ? { oppref } : {}), ...(obref ? { obref } : {}) };
}

function onFrameMessage(event: MessageEvent): void {
  if (!frame || event.source !== frame.contentWindow) return;
  if (event.origin !== window.location.origin) return;
  const data = event.data as { channel?: unknown; ready?: unknown } | null;
  if (data?.channel !== CHANNEL || data.ready !== true) return;
  frameReady = true;
  const calls = pending;
  pending = [];
  for (const call of calls) post(call);
}

function post(call: unknown[]): void {
  frame?.contentWindow?.postMessage({ channel: CHANNEL, call }, window.location.origin);
}

function oaiq(...call: unknown[]): void {
  if (!frame) return;
  if (frameReady) post(call);
  else pending.push(call);
}

/**
 * Loads the ChatGPT ads pixel (OpenAI `oaiq`). Same gate as the Google Ads tag and the Meta
 * Pixel: only after the visitor consented to the `marketing` ("Publicidade") category, and only
 * where `VITE_OPENAI_PIXEL_ID` is set (production).
 *
 * The SDK never runs on the app's own page. Its "automatic advanced matching" is a server-side
 * setting (on outside Japan, no toggle in Ads Manager) that makes it listen to change/keydown/
 * click/submit and hash emails, phones and names found in the document it runs in. In the
 * signed-in CRM those are the agency's clients' data, which the privacy policy says we never
 * send. So it runs in a hidden, empty, same-origin iframe (public/oaiq-frame.html): there is
 * nothing there to match, and its cookies are still first-party. The ad click id, which the SDK
 * would read from its own URL, is captured on the landing (captureOpenAiClickId) and passed to
 * `init` as `oppref`.
 *
 * The frame gets the parent's origin as referrer, never the path: a signed-in boot must not send
 * `/clientes/123` to OpenAI.
 *
 * Residual risk: the frame is same-origin, so this rests on the SDK (unversioned, served by
 * OpenAI) never reading `window.parent`. 0.1.105 does not. Re-check if OpenAI changes it.
 */
export function loadOpenAiAds(): void {
  // Never inside the iOS app (App Store tracking / ATT), same as loadGoogleAds.
  if (isNativeApp()) return;
  if (!OPENAI_PIXEL_ID || typeof document === 'undefined') return;
  if (frame) {
    // Granted again after a revoke in the same page load: the SDK is still there, re-enable it.
    if (revoked) {
      revoked = false;
      oaiq('consent', true);
    }
    return;
  }
  revoked = false;
  if (!listening) {
    window.addEventListener('message', onFrameMessage);
    listening = true;
  }
  const el = document.createElement('iframe');
  el.src = OPENAI_FRAME_SRC;
  el.title = 'Medição de anúncios';
  el.tabIndex = -1;
  el.setAttribute('aria-hidden', 'true');
  el.referrerPolicy = 'origin';
  el.style.cssText =
    'position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
  frame = el;
  frameReady = false;
  pending = [];
  sentUserKey = null;

  oaiq('init', initOptions());
  oaiq('consent', true);
  oaiq('measure', 'page_viewed', { type: 'contents' });

  document.body.appendChild(el);
}

function initOptions(user?: HashedUser): Record<string, unknown> {
  return {
    pixelId: OPENAI_PIXEL_ID,
    debug: import.meta.env.DEV,
    ...(clickId ? { oppref: clickId } : {}),
    ...(user ? { user } : {}),
  };
}

/** Same as loadOpenAiAds but off the critical path; re-reads consent when it fires. */
export function loadOpenAiAdsWhenIdle(): void {
  const loadIfStillConsented = () => {
    if (getConsent()?.marketing === true) loadOpenAiAds();
  };
  if ('requestIdleCallback' in window) {
    requestIdleCallback(loadIfStillConsented, { timeout: 4000 });
  } else {
    setTimeout(loadIfStillConsented, 2500);
  }
}

/**
 * Revoke. The frame stays (removing it would drop calls still in flight): `consent false` makes
 * the SDK stop sending and clear its click id, and the cookies it left on our origin are expired
 * too. Verified with the real SDK: the click id (`__oppref`) and browser id (`__obref`) are gone
 * afterwards, and the SDK then writes back only its own opt-out flag (`__oaiq_consent=false`,
 * localStorage `oaiq_consent=false`), which is a refusal record, not an identifier. Left on
 * purpose: it keeps the SDK off on the next load.
 */
export function disableOpenAiAds(): void {
  if (frame) {
    revoked = true;
    oaiq('consent', false);
  }
  clickId = undefined;
  sentUserKey = null;
  purgeMarketingStorage();
}

/**
 * Sets (or, with null, clears) the signed-in person whose hashed contact data rides on later
 * conversion events. Called by AuthContext on every user/profile change. Signing out also
 * replaces the user the SDK holds with an empty one, so the next person on this page load is
 * never matched to the previous one.
 */
export function setOpenAiAdsIdentity(next: OpenAiAdsIdentity | null): void {
  identity = next;
  identityGeneration += 1;
  if (!next && sentUserKey !== null) {
    sentUserKey = null;
    oaiq('init', initOptions({}));
  }
}

/** OpenAI: trim, lowercase. */
export function normalizeAdsEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v && v.includes('@') ? v : null;
}

/**
 * OpenAI: digits only, with the country code, no leading `+` or zeroes, 8 to 15 digits.
 * Profiles store a Brazilian phone as typed (`(11) 98765-4321`, no country code) and a US one
 * already as digits with its `1`. So 10 or 11 digits without `+` are read as Brazilian unless
 * they are an 11-digit number starting with `1` that is not a Brazilian mobile (`1X9...`). A
 * wrong guess only hashes a number that matches no one.
 */
export function normalizeAdsPhone(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (!trimmed.startsWith('+')) {
    digits = digits.replace(/^0+/, '');
    const usLike = digits.length === 11 && digits[0] === '1' && !/^1[1-9]9/.test(digits);
    if ((digits.length === 10 || digits.length === 11) && !usLike) digits = `55${digits}`;
  }
  digits = digits.replace(/^0+/, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/** OpenAI: lowercase, no whitespace or ASCII punctuation, accents kept. */
export function normalizeAdsName(raw: string | null | undefined): string | null {
  const v = raw
    ?.toLowerCase()
    .replace(/[\s!-/:-@[-`{-~]/g, '')
    .trim();
  return v || null;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The SDK's `init` `user` object, or null when there is nothing to send or no WebCrypto. */
export async function hashOpenAiAdsIdentity(who: OpenAiAdsIdentity): Promise<HashedUser | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const words = (who.name ?? '').trim().split(/\s+/).filter(Boolean);
  const plain: Array<[keyof HashedUser, string | null]> = [
    ['email_sha256', normalizeAdsEmail(who.email)],
    ['phone_number_sha256', normalizeAdsPhone(who.phone)],
    ['external_id_sha256', who.externalId?.trim() || null],
    ['first_name_sha256', words.length ? normalizeAdsName(words[0]) : null],
    ['last_name_sha256', words.length > 1 ? normalizeAdsName(words[words.length - 1]) : null],
  ];
  const user: HashedUser = {};
  for (const [key, value] of plain) {
    if (value) user[key] = await sha256Hex(value);
  }
  return Object.keys(user).length ? user : null;
}

/**
 * Sends a ChatGPT ads conversion event. A no-op without marketing consent; loads the pixel first
 * when the idle load has not fired yet.
 *
 * The person's hashed email, phone, name and user id go with it (OpenAI's "advanced matching",
 * done by us with only their own data): `opts.identity` when given (signup, before a session
 * exists), else the signed-in identity from setOpenAiAdsIdentity. `opts.eventId` is the
 * deduplication key OpenAI pairs with a Conversions API event of the same name; it goes out as
 * its SHA-256 hex, so the server side must send `sha256(eventId)` as the event `id`.
 */
export function trackOpenAiAdsEvent(
  event: OpenAiAdsEvent,
  opts?: { identity?: OpenAiAdsIdentity; eventId?: string },
): void {
  if (!OPENAI_PIXEL_ID || getConsent()?.marketing !== true) return;
  loadOpenAiAds();
  const stillConsented = () => !revoked && getConsent()?.marketing === true;
  const who = opts?.identity ?? identity;
  // Only the ambient (signed-in) identity can go stale mid-hash; an explicit one is the caller's.
  const generation = opts?.identity ? null : identityGeneration;
  if (!who && !opts?.eventId) {
    oaiq('measure', event.name, event.data);
    return;
  }
  void (async () => {
    let user: HashedUser | null = null;
    let eventId: string | null = null;
    try {
      if (who) user = await hashOpenAiAdsIdentity(who);
      // Hashed too: the raw key can carry our user id, which the privacy policy says only goes
      // out hashed. A Conversions API event reproduces it with the same SHA-256.
      if (opts?.eventId && typeof crypto !== 'undefined' && crypto.subtle) {
        eventId = await sha256Hex(opts.eventId);
      }
    } catch {
      user = null;
      eventId = null;
    }
    if (!stillConsented()) return;
    // Signed out or switched account while hashing: never hand the SDK the previous person.
    if (generation !== null && generation !== identityGeneration) user = null;
    const key = user ? JSON.stringify(user) : null;
    // User data is request-scoped in the SDK: `init` again with the full user, then measure.
    if (user && key !== sentUserKey) {
      oaiq('init', initOptions(user));
      sentUserKey = key;
    }
    if (eventId) oaiq('measure', event.name, event.data, { event_id: eventId });
    else oaiq('measure', event.name, event.data);
  })();
}
