import type { Consent } from './consent';
import { currentOpenAiIds } from './openaiAdsLoader';

/** Last marketing choice the server holds for this user: 'true' | 'false'. */
export const SYNCED_KEY = (uid: string) => `mesaas:ads-consent-synced:${uid}`;
/** A revoke made while signed out, owed to the server at the next sign-in. */
export const PENDING_REVOKE_KEY = 'mesaas:ads-consent-pending-revoke';
/**
 * A grant this user made while signed in whose RPC has not succeeded yet. The value is the
 * `decidedAt` of that exact choice: the grant is only re-sent while the stored consent is still
 * that one, so a later choice (made signed out, or by someone else on the device) never rides it.
 */
export const PENDING_GRANT_KEY = (uid: string) => `mesaas:ads-consent-pending-grant:${uid}`;
/** When this browser last told the server "no" for this user (ISO). */
export const REVOKE_SENT_AT_KEY = (uid: string) => `mesaas:ads-consent-revoke-sent:${uid}`;
/**
 * An opted-out browser says "no" again once its last revoke is older than this. The server row
 * is per user, so a grant made in another browser would otherwise switch conversions back on
 * for a session that has marketing off here. One small RPC per hour of use at most, never one
 * per page load.
 */
export const REVOKE_REASSERT_MS = 3_600_000;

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

/** Backoff for a failed call (a revoke, or a grant the signed-in user made), in ms. */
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

/**
 * Re-runs the latest arguments as a no-change run, so only what is owed can be sent: a revoke,
 * or a grant recorded in PENDING_GRANT_KEY. A stored grant nobody made signed in stays unsent.
 */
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
 * sending this session's conversions. A failed grant takes the same path, so a conversion later
 * in the session is not lost to one bad request. Retry on a bounded backoff and as soon as the
 * browser comes back online.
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

let visibilityListener: (() => void) | null = null;

/**
 * A tab left open never boots again, so its "no" would never be re-sent. Coming back to the tab
 * re-runs the latest arguments as a no-change run: it calls the server only when something is
 * owed or the last revoke is older than REVOKE_REASSERT_MS.
 */
function watchVisibility(): void {
  if (visibilityListener || typeof document === 'undefined') return;
  visibilityListener = () => {
    if (document.visibilityState === 'visible') retryRevoke();
  };
  document.addEventListener('visibilitychange', visibilityListener);
}

/** Test hook: forget any scheduled retry and the visibility listener. */
export function resetAdsConsentSyncForTests(): void {
  clearRevokeRetry();
  latest = null;
  if (visibilityListener) document.removeEventListener('visibilitychange', visibilityListener);
  visibilityListener = null;
}

function revokeIsFresh(userId: string): boolean {
  const at = Date.parse(read(REVOKE_SENT_AT_KEY(userId)) ?? '');
  // No timestamp (a "false" recorded before this rule) or an unreadable one: stale.
  if (Number.isNaN(at)) return false;
  const age = Date.now() - at;
  return age >= 0 && age < REVOKE_REASSERT_MS;
}

function recordRevoke(userId: string): void {
  write(SYNCED_KEY(userId), 'false');
  write(REVOKE_SENT_AT_KEY(userId), new Date().toISOString());
  remove(PENDING_GRANT_KEY(userId));
  clearRevokeRetry();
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

  const grantKey = PENDING_GRANT_KEY(userId);
  try {
    let revokedNow = false;
    if (read(PENDING_REVOKE_KEY) !== null) {
      await rpc(false, null, null);
      remove(PENDING_REVOKE_KEY);
      recordRevoke(userId);
      revokedNow = true;
    }
    // No stored choice on this device: nothing to say, the server keeps what it has.
    if (!consent || marketing === null) {
      remove(grantKey);
      return;
    }
    if (marketing === false) {
      remove(grantKey);
      if (revokedNow) return;
      // Already told the server: stay quiet while that is recent. A sign-in on this browser
      // (the previous run saw someone else, or nobody) always says it again, and so does a
      // revoke older than the interval: another browser may have granted since.
      const signedInNow = prev !== null && prev.userId !== userId;
      if (read(SYNCED_KEY(userId)) === 'false' && !signedInNow && revokeIsFresh(userId)) return;
      // Stale from here until it succeeds: a failed call must stay owed for the retry run,
      // which is a no-change run and would otherwise trust a still-fresh timestamp.
      remove(REVOKE_SENT_AT_KEY(userId));
      await rpc(false, null, null);
      recordRevoke(userId);
      return;
    }
    // A grant is only ever the signed-in person's own change. A grant made signed out, or one
    // already stored when someone signs in, is never applied to that account. The one thing
    // that survives a reload is a grant this user made signed in and the server never got.
    const ownChange = prev !== null && prev.userId === userId && prev.marketing !== true;
    const owed = read(grantKey);
    if (!ownChange && owed !== consent.decidedAt) {
      if (owed !== null) remove(grantKey);
      return;
    }
    write(grantKey, consent.decidedAt);
    const { oppref, obref } = currentOpenAiIds();
    await rpc(true, oppref ?? null, obref ?? null);
    write(SYNCED_KEY(userId), 'true');
    remove(grantKey);
    clearRevokeRetry();
  } catch {
    // Whatever failed is still owed (a pending revoke, a stale "no", a marked grant): retry on
    // the timer, and the next run retries it too.
    scheduleRevokeRetry();
  }
}

/**
 * Mirrors the browser's marketing consent into the server (`set_ads_consent`), which the
 * Conversions API sender checks before sending anything. Background work: it never throws and
 * never toasts; a failed call leaves the stored state untouched and the next run retries.
 * Runs are serialized, and each one uses the arguments of the latest call, so a grant followed
 * quickly by a revoke ends on the revoke. The one exception is a signed-in revoke overtaken by
 * an account change, which is sent first with its own arguments.
 *
 * Browser-only: call it from an effect, never during render or at module scope.
 */
export function syncAdsConsent(args: AdsConsentSyncArgs): Promise<void> {
  latest = args;
  watchVisibility();
  const next = chain.then(async () => {
    // Coalescing through `latest` must not drop a signed-in "no": when the account changed
    // (a sign-out, another user) before this call got its turn, the newer arguments no longer
    // carry it. Send it with the arguments that made it, then go on to the latest.
    const ownRevoke =
      args.userId !== null && !args.native && args.consent?.marketing === false && args !== latest;
    if (ownRevoke && latest && latest.userId !== args.userId) await run(args);
    if (latest) await run(latest);
  });
  chain = next.catch(() => {});
  return next;
}
