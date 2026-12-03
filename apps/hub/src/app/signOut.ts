import * as api from '../api';
import { clearAppSession } from './appSession';
import { isHubAppNative } from './mode';

// The one sign-out of the Hub app (Ajustes, the entry's Seus Hubs, the Hub shell). Reached from
// the entry (via shell/HubShell.tsx), so it stays React-free and kit-free, imports no value from
// `@capacitor/*`, and loads ./native/push only through `import()` in the shell branch.
//
// Browser: today's code, synchronous (logout fire-and-forget, clear, after).
// Shell: ONE deadline of 4 s from the tap to clear + after(). Inside it, in order:
// unregister_device (stored token), logout, then the local steps (forget the token only when its
// unregister_device was confirmed; store the pending logout when the logout was not confirmed,
// retried at the next start; the local APNs unregister). When the deadline hits first, the local
// steps are issued (not awaited: they never reject) before the session is cleared and after()
// runs, so the pending-logout write always goes out before the clear. A broken bridge must never
// keep the person signed in.

const DEADLINE_MS = 4_000;

// Module-global on purpose: a second sign-out (another site, a repeat tap) while one is in flight
// sends nothing of its own. Its after() is queued and runs, in call order, right after the first
// caller's, when the in-flight sign-out finishes (deadline included), so no screen is left on
// "Saindo…".
let inFlight = false;
let queuedAfters: (() => void)[] = [];

function warn(message: string, error?: unknown): void {
  console.warn(`[hub-signout] ${message}`, error);
}

function quiet(work: () => Promise<unknown>, label: string): Promise<void> {
  try {
    return Promise.resolve(work()).then(
      () => undefined,
      (error: unknown) => warn(`${label} failed`, error),
    );
  } catch (error) {
    warn(`${label} failed`, error);
    return Promise.resolve();
  }
}

async function nativeSignOut(session: string | null, after: () => void): Promise<void> {
  let push: typeof import('./native/push') | null = null;
  let unregistered = false;
  let loggedOut = false;
  let local: Promise<void> | null = null;
  let finished = false;

  // Idempotent; issues the local steps from what is known right now.
  const issueLocal = (): Promise<void> => {
    if (local) return local;
    const p = push;
    if (!p) return Promise.resolve();
    const steps: Promise<void>[] = [];
    if (session && unregistered) steps.push(quiet(() => p.forgetStoredPushToken(), 'forget token'));
    if (session && !loggedOut) {
      const ending = session;
      steps.push(quiet(() => p.savePendingLogout(ending), 'save pending logout'));
    }
    steps.push(quiet(() => p.unregisterLocalPush(), 'local unregister'));
    local = Promise.all(steps).then(() => undefined);
    return local;
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    void issueLocal();
    inFlight = false;
    try {
      clearAppSession();
    } catch (error) {
      warn('clear failed', error);
    }
    const afters = [after, ...queuedAfters];
    queuedAfters = [];
    for (const fn of afters) {
      try {
        fn();
      } catch (error) {
        warn('after failed', error);
      }
    }
  };
  const timer = setTimeout(finish, DEADLINE_MS);

  try {
    try {
      push = await import('./native/push');
    } catch (error) {
      warn('push module failed to load', error);
    }
    // The module arrived after the deadline: its local steps still go out.
    if (finished) {
      void issueLocal();
      return;
    }
    if (session) {
      let token: string | null = null;
      try {
        token = push ? await push.readStoredPushToken() : null;
      } catch (error) {
        warn('token read failed', error);
      }
      if (token && !finished) {
        try {
          await api.unregisterPushDevice(session, token);
          unregistered = true;
        } catch (error) {
          // logout still goes out: it cascades the device row anyway.
          warn('unregister_device failed', error);
        }
      }
      if (!finished) {
        try {
          await api.logoutHub(session);
          loggedOut = true;
        } catch (error) {
          warn('logout failed', error);
        }
      }
    }
    // Past the deadline, finish() already issued the local steps from what was known then.
    if (finished) return;
    await issueLocal();
  } catch (error) {
    warn('sign-out failed', error);
  } finally {
    finish();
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
  if (inFlight) {
    queuedAfters.push(after);
    return;
  }
  inFlight = true;
  void nativeSignOut(session, after);
}

export function resetSignOutForTests(): void {
  inFlight = false;
  queuedAfters = [];
}
