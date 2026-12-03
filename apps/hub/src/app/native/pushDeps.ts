import type { QueryClient } from '@tanstack/react-query';
import { hubAccountHubsQuery } from '../../queries';
import { getAppSession } from '../appSession';
import type { PushDeps } from './push';

// The one definition of "this session can receive pushes" (an app_hubs entry with role
// 'client'), shared by the boot, the pre-prompt and the Ajustes cell. Memoized per query client:
// `checkedFor` is per-instance state and push.ts keeps the deps of its latest caller, so separate
// instances would drift.

const bySession = new WeakMap<QueryClient, PushDeps>();

export function pushDepsFor(queryClient: QueryClient): PushDeps {
  const existing = bySession.get(queryClient);
  if (existing) return existing;
  // The Hubs list is not keyed by session: a session it was not fetched for refetches it, so the
  // previous person's answer (maybe a client) never approves a staff account.
  let checkedFor: string | null = getAppSession();
  const deps: PushDeps = {
    getSession: getAppSession,
    async canReceive() {
      const session = getAppSession();
      if (!session) return false;
      const fresh = checkedFor !== session;
      const answer = await queryClient.fetchQuery({
        ...hubAccountHubsQuery(),
        ...(fresh ? { staleTime: 0 } : {}),
      });
      checkedFor = session;
      return (answer?.hubs ?? []).some((h) => h.role === 'client');
    },
  };
  bySession.set(queryClient, deps);
  return deps;
}
