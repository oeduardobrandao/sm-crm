import { isHubAppNative } from './mode';
import { KEYCHAIN_SESSION, getHubNative } from './hubNative';
import { createKeychainStore, type KeychainStore } from './keychainStore';

/**
 * The app's one session (not per Hub link, not the account session). Reads are sync over an
 * in-memory copy filled by `loadAppSession()` at boot.
 *
 * Browser (a tab on `/hub/app`): backed by `localStorage[HUB_APP_SESSION_KEY]`, written
 * synchronously.
 *
 * Hub shell (`isHubAppNative()`, read inside each function): backed by the iOS Keychain
 * (account `mesaas.hub.session`). `set`/`clear` update memory at once and queue the Keychain
 * write on one promise chain, so a logout followed by a quick login can never land the remove
 * after the set; `appSessionSettled()` is that chain's tail. A session the browser build left in
 * localStorage moves into the Keychain on the first load.
 */

export const HUB_APP_SESSION_KEY = 'mesaas:hub-app-session';

/** A Keychain read slower than this means "no session for this launch" (nothing is deleted). */
const KEYCHAIN_LOAD_TIMEOUT_MS = 3000;

let current: string | null = null;
// Bumped by every set/clear: a load that started before one never overwrites it.
let generation = 0;
let chain: Promise<void> = Promise.resolve();
let store: KeychainStore | null = null;
const subscribers = new Set<(token: string | null) => void>();

// The Keychain account and the browser key differ: the store's `legacy` side maps one to the
// other, so the one-time migration finds the browser value. Other keys (the tombstone) pass.
function legacyKey(key: string): string {
  return key === KEYCHAIN_SESSION ? HUB_APP_SESSION_KEY : key;
}

function shellStore(): KeychainStore {
  if (!store) {
    store = createKeychainStore(() => getHubNative(), {
      getItem: (k) => window.localStorage.getItem(legacyKey(k)),
      setItem: (k, v) => window.localStorage.setItem(legacyKey(k), v),
      removeItem: (k) => window.localStorage.removeItem(legacyKey(k)),
    });
  }
  return store;
}

function enqueue(write: (s: KeychainStore) => Promise<void>): void {
  const s = shellStore();
  chain = chain.then(() => write(s)).catch(() => undefined);
}

function notify(token: string | null): void {
  for (const cb of [...subscribers]) {
    try {
      cb(token);
    } catch {
      // A subscriber's failure never breaks the session write nor the other subscribers.
    }
  }
}

// Load is off the write chain: a hung `keychainGet` must never stall later writes nor
// `appSessionSettled()`. A read that ends after the timeout, or after a set/clear made while it
// was pending, assigns nothing and skips the one-time move into the Keychain (`isStale`), so it
// never writes the browser value over a newer session. Accepted: a tombstone retry
// (`keychainRemove`) is issued before the read itself, so the bridge receives it ahead of any
// later chained write; only its completion (clearing the tombstone marker) can land late.
async function readKeychainSession(startedAt: number): Promise<string | null> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve(null);
    }, KEYCHAIN_LOAD_TIMEOUT_MS);
  });
  try {
    const read = shellStore()
      .getItem(KEYCHAIN_SESSION, { isStale: () => timedOut || generation !== startedAt })
      .catch(() => null);
    return await Promise.race([read, timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Never rejects. Does not notify subscribers (they hear only set and clear). */
export async function loadAppSession(): Promise<void> {
  if (isHubAppNative()) {
    const startedAt = generation;
    const stored = await readKeychainSession(startedAt);
    if (generation === startedAt) current = stored && stored !== '' ? stored : null;
    return;
  }
  try {
    const stored = window.localStorage.getItem(HUB_APP_SESSION_KEY);
    current = stored && stored !== '' ? stored : null;
  } catch {
    current = null;
  }
}

export function getAppSession(): string | null {
  return current;
}

export function setAppSession(token: string): void {
  const changed = current !== token;
  current = token;
  generation += 1;
  if (isHubAppNative()) {
    enqueue((s) => s.setItem(KEYCHAIN_SESSION, token));
  } else {
    try {
      window.localStorage.setItem(HUB_APP_SESSION_KEY, token);
    } catch {
      // Storage unavailable: the session lives only until the next reload.
    }
  }
  if (changed) notify(token);
}

export function clearAppSession(): void {
  const mine = current;
  current = null;
  generation += 1;
  if (isHubAppNative()) {
    // Nothing held (a timed-out load, say): the stored session stays for the next launch.
    if (mine !== null) enqueue((s) => s.removeItem(KEYCHAIN_SESSION));
  } else {
    try {
      // Another tab may have signed in again: only remove what this tab held.
      if (mine !== null && window.localStorage.getItem(HUB_APP_SESSION_KEY) === mine) {
        window.localStorage.removeItem(HUB_APP_SESSION_KEY);
      }
    } catch {
      // Nothing stored, nothing to clear.
    }
  }
  if (mine !== null) notify(null);
}

/**
 * Calls `cb` after every set that changes the token and every clear that dropped one, in both
 * modes, synchronously. Not called by `loadAppSession`. Returns the unsubscribe.
 */
export function subscribeAppSession(cb: (token: string | null) => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/** Resolves once every queued Keychain write has landed (at once in the browser). Never rejects. */
export function appSessionSettled(): Promise<void> {
  return chain;
}

export function resetAppSessionForTests(): void {
  current = null;
  generation = 0;
  chain = Promise.resolve();
  store = null;
  subscribers.clear();
}
