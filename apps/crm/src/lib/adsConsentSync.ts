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

async function run(args: AdsConsentSyncArgs): Promise<void> {
  const { userId, consent, native, prev, rpc } = args;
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
      await rpc(false, null, null);
      remove(PENDING_REVOKE_KEY);
      write(SYNCED_KEY(userId), 'false');
    }
    // No stored choice on this device: nothing to say, the server keeps what it has.
    if (marketing === null) return;
    if (marketing === false) {
      if (read(SYNCED_KEY(userId)) === 'false') return;
      await rpc(false, null, null);
      write(SYNCED_KEY(userId), 'false');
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
    // Retry on the next run.
  }
}

let chain: Promise<void> = Promise.resolve();
let latest: AdsConsentSyncArgs | null = null;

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
