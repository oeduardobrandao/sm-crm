import type { Consent } from './consent';
import { currentOpenAiIds } from './openaiAdsLoader';

/** Last marketing choice the server holds for this user: 'true' | 'false'. */
export const SYNCED_KEY = (uid: string) => `mesaas:ads-consent-synced:${uid}`;
/** A revoke made while signed out, owed to the server at the next sign-in. */
export const PENDING_REVOKE_KEY = 'mesaas:ads-consent-pending-revoke';

type Rpc = (granted: boolean, oppref: string | null, obref: string | null) => Promise<void>;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the sync simply retries next run.
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage blocked.
  }
}

export type AdsConsentSnapshot = { userId: string | null; marketing: boolean | null };

export interface AdsConsentSyncArgs {
  userId: string | null;
  consent: Consent | null;
  native: boolean;
  /** What the previous run saw, or null on the first run. Only a change seen here can grant. */
  prev: AdsConsentSnapshot | null;
  rpc: Rpc;
}

let chain: Promise<void> = Promise.resolve();
let latest: AdsConsentSyncArgs | null = null;

/** Backoff for a failed revoke, in ms. A grant is never retried here: failing leaves "no". */
export const REVOKE_RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000];
let revokeAttempt = 0;
let revokeTimer: ReturnType<typeof setTimeout> | null = null;
let onlineListener: (() => void) | null = null;

function clearRevokeRetry(): void {
  revokeAttempt = 0;
  if (revokeTimer !== null) clearTimeout(revokeTimer);
  revokeTimer = null;
  if (onlineListener) window.removeEventListener('online', onlineListener);
  onlineListener = null;
}

/** Re-runs the latest arguments as a no-change run, so only an owed revoke can be sent. */
function retryRevoke(): void {
  if (revokeTimer !== null) clearTimeout(revokeTimer);
  revokeTimer = null;
  if (onlineListener) window.removeEventListener('online', onlineListener);
  onlineListener = null;
  if (!latest) return;
  const marketing = latest.consent ? latest.consent.marketing === true : null;
  void syncAdsConsent({ ...latest, prev: { userId: latest.userId, marketing } });
}

/**
 * A revoke that failed (offline, a 5xx) must not wait for the next boot: the server would keep
 * sending this session's conversions. Retry on a bounded backoff and as soon as the browser
 * comes back online.
 */
function scheduleRevokeRetry(): void {
  if (revokeTimer !== null || revokeAttempt >= REVOKE_RETRY_DELAYS_MS.length) return;
  const delay = REVOKE_RETRY_DELAYS_MS[revokeAttempt];
  revokeAttempt += 1;
  revokeTimer = setTimeout(retryRevoke, delay);
  if (typeof window !== 'undefined' && !onlineListener) {
    onlineListener = retryRevoke;
    window.addEventListener('online', onlineListener);
  }
}

/** Test hook: forget any scheduled revoke retry. */
export function resetAdsConsentSyncForTests(): void {
  clearRevokeRetry();
  latest = null;
}

async function run(args: AdsConsentSyncArgs): Promise<void> {
  const { userId, consent, native, prev, rpc } = args;
  let revoking = false;
  if (native) return;
  const marketing = consent ? consent.marketing === true : null;

  if (!userId) {
    // Only a change to "no" made while signed out is owed to the server; being signed out with
    // an old "no" (a sign-out transition, a reload) is not a new revoke.
    if (prev && prev.marketing !== false && marketing === false) {
      write(PENDING_REVOKE_KEY, JSON.stringify({ at: new Date().toISOString() }));
    } else if (marketing === true) {
      remove(PENDING_REVOKE_KEY);
    }
    return;
  }

  try {
    if (read(PENDING_REVOKE_KEY) !== null) {
      revoking = true;
      await rpc(false, null, null);
      remove(PENDING_REVOKE_KEY);
      write(SYNCED_KEY(userId), 'false');
      clearRevokeRetry();
      revoking = false;
    }
    // No stored choice on this device: nothing to say, the server keeps what it has.
    if (marketing === null) return;
    if (marketing === false) {
      if (read(SYNCED_KEY(userId)) === 'false') return;
      revoking = true;
      await rpc(false, null, null);
      write(SYNCED_KEY(userId), 'false');
      clearRevokeRetry();
      return;
    }
    // A grant is only ever the signed-in person's own change. A grant made signed out, or one
    // already stored when someone signs in, is never applied to that account.
    if (prev && prev.userId === userId && prev.marketing !== true) {
      const { oppref, obref } = currentOpenAiIds();
      await rpc(true, oppref ?? null, obref ?? null);
      write(SYNCED_KEY(userId), 'true');
    }
  } catch {
    // A failed revoke retries on a timer; anything else retries on the next run.
    if (revoking) scheduleRevokeRetry();
  }
}

/**
 * Mirrors the browser's marketing consent into the server (`set_ads_consent`), which the
 * Conversions API sender checks before sending anything. Background work: it never throws and
 * never toasts; a failed call leaves the stored state untouched and the next run retries.
 * Runs are serialized, and each one uses the arguments of the latest call, so a grant followed
 * quickly by a revoke ends on the revoke.
 *
 * Browser-only: call it from an effect, never during render or at module scope.
 */
export function syncAdsConsent(args: AdsConsentSyncArgs): Promise<void> {
  latest = args;
  const next = chain.then(() => (latest ? run(latest) : undefined));
  chain = next.catch(() => {});
  return next;
}
