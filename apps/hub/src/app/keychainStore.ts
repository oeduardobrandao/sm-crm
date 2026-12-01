import type { HubNativePlugin } from './hubNative';

// Async key-value store over the iOS Keychain, a trimmed copy of the CRM's
// apps/crm/src/native/authStorage.ts. Two hard rules, because a rejection or a lost value signs
// the person out:
//
// - No method ever rejects. Any Keychain failure falls back to `legacy` (localStorage).
// - When `getKeychain()` returns null (web, or a binary without the plugin) every call goes to
//   `legacy`, exactly like the web.
//
// A value already in `legacy` (stored before the Keychain build) moves into the Keychain on the
// first read; the `legacy` copy is removed only after the Keychain write succeeded.

type Keychain = Pick<HubNativePlugin, 'keychainGet' | 'keychainSet' | 'keychainRemove'>;
type LegacyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface KeychainStore {
  /**
   * `isStale`, checked right before the one-time move into the Keychain: once it answers true
   * (the caller stopped waiting, or wrote since), the move is skipped and the `legacy` copy is
   * left for the next read, so a late read never writes over a newer value.
   */
  getItem(key: string, opts?: { isStale?: () => boolean }): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** `legacy` sees the tombstone key as is: `mesaas.hub.keychainTombstone:<key>`. */
export const keychainTombstoneKey = (key: string) => `mesaas.hub.keychainTombstone:${key}`;

export function createKeychainStore(
  getKeychain: () => Keychain | null,
  legacy: LegacyStorage,
): KeychainStore {
  // `failed` is a throw from getKeychain (bridge broken right now), as opposed to null
  // (web, or a binary without the plugin, where nothing can be in the Keychain).
  const resolveKeychain = (): { kc: Keychain | null; failed: boolean } => {
    try {
      return { kc: getKeychain(), failed: false };
    } catch {
      return { kc: null, failed: true };
    }
  };

  const legacyGet = (key: string): string | null => {
    try {
      return legacy.getItem(key);
    } catch {
      return null;
    }
  };
  const legacySet = (key: string, value: string): void => {
    try {
      legacy.setItem(key, value);
    } catch {
      // Storage blocked or full: nothing left to try.
    }
  };
  const legacyRemove = (key: string): void => {
    try {
      legacy.removeItem(key);
    } catch {
      // Storage blocked: nothing to remove.
    }
  };

  // Logout tombstone: when the Keychain copy could not be deleted, a marker in `legacy` makes
  // getItem ignore the Keychain until the delete succeeds, so a signed-out session (maybe
  // another person's) never comes back on the next launch.
  const hasTombstone = (key: string) => legacyGet(keychainTombstoneKey(key)) !== null;
  const setTombstone = (key: string) => legacySet(keychainTombstoneKey(key), '1');
  const clearTombstone = (key: string) => legacyRemove(keychainTombstoneKey(key));

  /** Deletes the Keychain copy; on failure leaves (or keeps) the tombstone. */
  const removeFromKeychain = async (kc: Keychain, key: string): Promise<void> => {
    try {
      await kc.keychainRemove({ key });
      clearTombstone(key);
    } catch {
      setTombstone(key);
    }
  };

  return {
    async getItem(key, opts) {
      const { kc } = resolveKeychain();
      if (!kc) return legacyGet(key);

      if (hasTombstone(key)) {
        // Never return or migrate the Keychain value. A `legacy` value here can only be one
        // setItem wrote after the Keychain failed.
        await removeFromKeychain(kc, key);
        return legacyGet(key);
      }

      let stored: string | null;
      try {
        stored = (await kc.keychainGet({ key }))?.value ?? null;
      } catch {
        // Keychain unreadable right now: an unmigrated `legacy` copy beats "signed out".
        return legacyGet(key);
      }
      if (stored !== null) return stored;

      const old = legacyGet(key);
      if (old === null) return null;
      if (opts?.isStale?.() === true) return old;
      try {
        await kc.keychainSet({ key, value: old });
        legacyRemove(key);
      } catch {
        // Keep the `legacy` copy; the next read retries the move.
      }
      return old;
    },

    async setItem(key, value) {
      const { kc, failed } = resolveKeychain();
      if (!kc) {
        legacySet(key, value);
        // A broken bridge may have left an older value in the Keychain.
        if (failed) setTombstone(key);
        else clearTombstone(key);
        return;
      }
      try {
        await kc.keychainSet({ key, value });
        legacyRemove(key);
        clearTombstone(key);
      } catch {
        legacySet(key, value);
        // getItem prefers the Keychain, so an older value left there (the previous person's
        // session) would shadow this one.
        await removeFromKeychain(kc, key);
      }
    },

    async removeItem(key) {
      legacyRemove(key);
      const { kc, failed } = resolveKeychain();
      if (!kc) {
        if (failed) setTombstone(key);
        return;
      }
      await removeFromKeychain(kc, key);
    },
  };
}
