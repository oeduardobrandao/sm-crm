import type { Consent } from './consent';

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

function readCookie(name: string): string | null {
  try {
    for (const part of document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === name) {
        return decodeURIComponent(part.slice(eq + 1).trim()) || null;
      }
    }
  } catch {
    // Blocked cookies or malformed value.
  }
  return null;
}

/**
 * Mirrors the browser's marketing consent into the server (`set_ads_consent`), which the
 * Conversions API sender checks before sending anything. Background work: it never throws and
 * never toasts. A failed call leaves the stored state untouched, so the next run retries.
 *
 * Browser-only: call it from an effect, never during render or at module scope.
 */
export async function syncAdsConsent(args: {
  userId: string | null;
  consent: Consent | null;
  native: boolean;
  rpc: Rpc;
}): Promise<void> {
  const { userId, consent, native, rpc } = args;
  if (native) return;

  if (!userId) {
    // A revoke made signed out cannot reach the server yet; remember it for the next sign-in.
    if (consent?.marketing === false) {
      if (read(PENDING_REVOKE_KEY) === null) {
        write(PENDING_REVOKE_KEY, JSON.stringify({ at: new Date().toISOString() }));
      }
    } else if (consent?.marketing === true) {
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
    if (!consent) return;
    const marketing = consent.marketing === true;
    if (read(SYNCED_KEY(userId)) === String(marketing)) return;
    await rpc(
      marketing,
      marketing ? readCookie('__oppref') : null,
      marketing ? readCookie('__obref') : null,
    );
    write(SYNCED_KEY(userId), String(marketing));
  } catch {
    // Retry on the next run.
  }
}
