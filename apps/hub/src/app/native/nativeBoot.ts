import type { QueryClient } from '@tanstack/react-query';
import { logoutHub } from '../../api';
import { hubAccountHubsQuery } from '../../queries';
import type { HubAccountHubs } from '../../types';
import { getAppSession, subscribeAppSession } from '../appSession';
import { attachPushListeners, clearPendingLogout, readPendingLogout, syncPush } from './push';
import { pushDepsFor } from './pushDeps';
import { createTapRouter, parkPushTap, parsePushTap, readParkedTap } from './pushTap';

// The Hub shell's boot, after the first render (main.tsx, only inside `isHubAppNative()`):
// pending-logout retry, a tap parked across a reload, the push listeners, one push sync and a
// sync on every new session. Never rejects; each step is isolated from the others.

export interface NativeShellDeps {
  queryClient: QueryClient;
  /**
   * A PUSH navigation (the shell's back target must work), not the replace of queries.ts. May
   * return the router's promise: the tap holds Seus Hubs' auto-skip until it settles.
   */
  navigate: (to: string, state?: unknown) => unknown;
}

const ACCOUNT_HUBS_KEY = ['hub-account-hubs'] as const;

function warn(message: string, error?: unknown): void {
  console.warn(`[hub-native] ${message}`, error);
}

/** One `logout` for a session whose server logout failed last time; kept on failure. */
async function retryPendingLogout(): Promise<void> {
  try {
    const pending = await readPendingLogout();
    if (!pending) return;
    if (pending === getAppSession()) {
      // Never end the session in use (cannot happen after a logout; belt and braces).
      await clearPendingLogout();
      return;
    }
    // hub-auth `logout` answers 200 even for a dead session, so only a network failure keeps it.
    await logoutHub(pending);
    await clearPendingLogout();
  } catch (error) {
    warn('pending logout retry failed', error);
  }
}

export async function startNativeShell(deps: NativeShellDeps): Promise<void> {
  const { queryClient, navigate } = deps;

  const pushDeps = pushDepsFor(queryClient);

  const routeTap = createTapRouter({
    getSession: getAppSession,
    async hubs(fresh) {
      if (fresh) return queryClient.fetchQuery({ ...hubAccountHubsQuery(), staleTime: 0 });
      const cached = queryClient.getQueryData<HubAccountHubs>(ACCOUNT_HUBS_KEY);
      if (!cached) throw new Error('not cached');
      return cached;
    },
    navigate,
  });

  // 1. Fired, not awaited: it never throws and must not hold the rest.
  void retryPendingLogout();

  // 2. A tap a page caught right before a silent-update reload. Started, not awaited: offline its
  // fresh Hubs fetch pauses, and the listeners, registration and sync must not wait on it. The
  // park clear is identity-guarded and a newer tap supersedes this one (createTapRouter).
  try {
    const parked = readParkedTap(Date.now());
    if (parked) void routeTap(parked);
  } catch (error) {
    warn('parked tap failed', error);
  }

  // 3. Listeners: a tap parks first, then routes (routePushTap clears it).
  try {
    await attachPushListeners((data) => {
      const tap = parsePushTap(data, Date.now());
      if (!tap) return;
      parkPushTap(tap);
      void routeTap(tap);
    }, pushDeps);
  } catch (error) {
    warn('listeners failed', error);
  }

  // 4 and 5. Subscribed before the first sync is awaited, so a login during it is not missed.
  try {
    subscribeAppSession((token) => {
      if (token) void syncPush(pushDeps);
    });
  } catch (error) {
    warn('session subscribe failed', error);
  }
  try {
    await syncPush(pushDeps);
  } catch (error) {
    warn('push sync failed', error);
  }
}
