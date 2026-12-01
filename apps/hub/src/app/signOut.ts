import * as api from '../api';
import { clearAppSession } from './appSession';
import { isHubAppNative } from './mode';

// The one sign-out of the Hub app (Ajustes, the entry's Seus Hubs, the Hub shell). Reached from
// the entry (via shell/HubShell.tsx), so it stays React-free and kit-free, imports no value from
// `@capacitor/*`, and loads ./native/push only through `import()` in the shell branch.
//
// Browser: today's code, synchronous (logout fire-and-forget, clear, after).
// Shell: unregister_device (stored token) then logout, both within one 4 s budget; then the
// local APNs unregister; then clear; then after. A logout the server did not confirm is kept as
// the pending logout (retried at the next start); the push token is forgotten only when its
// unregister_device was confirmed. Every native step is bounded and nothing ever rejects: a
// broken bridge must never keep the person signed in.

const SERVER_BUDGET_MS = 4_000;
const LOCAL_STEP_MS = 2_000;

let inFlight = false;

function warn(message: string, error?: unknown): void {
  console.warn(`[hub-signout] ${message}`, error);
}

/** Resolves true when `work` resolved within `ms`, false on rejection or timeout. */
function within(work: () => Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    let promise: Promise<unknown>;
    try {
      promise = Promise.resolve(work());
    } catch (error) {
      promise = Promise.reject(error);
    }
    promise.then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      (error: unknown) => {
        clearTimeout(timer);
        warn('step failed', error);
        resolve(false);
      },
    );
  });
}

async function nativeSignOut(session: string | null, after: () => void): Promise<void> {
  try {
    let push: typeof import('./native/push') | null = null;
    try {
      push = await import('./native/push');
    } catch (error) {
      warn('push module failed to load', error);
    }

    if (session) {
      // Decided once at the budget's end: a late settlement is ignored.
      const outcome = { unregistered: false, loggedOut: false };
      await within(async () => {
        const token = push ? await push.readStoredPushToken() : null;
        if (token) {
          try {
            await api.unregisterPushDevice(session, token);
            outcome.unregistered = true;
          } catch (error) {
            // logout still goes out: it cascades the device row anyway.
            warn('unregister_device failed', error);
          }
        }
        await api.logoutHub(session);
        outcome.loggedOut = true;
      }, SERVER_BUDGET_MS);
      const { unregistered, loggedOut } = outcome;
      if (push) {
        const p = push;
        if (unregistered) await within(() => p.forgetStoredPushToken(), LOCAL_STEP_MS);
        if (!loggedOut) await within(() => p.savePendingLogout(session), LOCAL_STEP_MS);
      }
    }

    if (push) {
      const p = push;
      await within(() => p.unregisterLocalPush(), LOCAL_STEP_MS);
    }
  } catch (error) {
    warn('sign-out failed', error);
  } finally {
    inFlight = false;
    try {
      clearAppSession();
    } catch (error) {
      warn('clear failed', error);
    }
    try {
      after();
    } catch (error) {
      warn('after failed', error);
    }
  }
}

export function signOutApp(session: string | null, after: () => void): void {
  if (!isHubAppNative()) {
    if (session) {
      // Local sign-out never waits on the network.
      try {
        void Promise.resolve(api.logoutHub(session)).catch(() => undefined);
      } catch {
        // The local copy goes either way.
      }
    }
    clearAppSession();
    after();
    return;
  }
  if (inFlight) return;
  inFlight = true;
  void nativeSignOut(session, after);
}

export function resetSignOutForTests(): void {
  inFlight = false;
}
