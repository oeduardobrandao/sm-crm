import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { getHubToken } from '@/store';
import { buildUsableTokenMap } from '@/lib/hubTokenMap';

/**
 * The only owners of the `['hub-token', clienteId, ...]` cache family. Every query under it goes
 * through one of these factories, so a key always holds one shape.
 *
 * Two components once used the bare `['hub-token', clienteId]` key with different fetchers: the
 * client pages cached the whole token row there, and the post drawer read it back as the token
 * string, so its "copy post link" produced `/hub/[object Object]/postagens/<id>`. TanStack types a
 * query by its own `queryFn`, never by its key, so the compiler could not see the clash. The
 * `queryOptions` keys below are tagged with their data type, so `setQueryData`/`getQueryData` on
 * them are checked too. `hubTokenQueries.test.ts` fails on any `'hub-token'` key written
 * elsewhere.
 *
 * Both keys sit under `['hub-token', clienteId]`, so `invalidateHubTokenQueries` refreshes both.
 */

/** The client's latest token row, active or not (the Acesso page shows and manages it). */
export function hubTokenRowQuery(clienteId: number) {
  return queryOptions({
    queryKey: ['hub-token', clienteId, 'row'] as const,
    queryFn: () => getHubToken(clienteId),
  });
}

/** The token a link can carry right now (active and not expired), or null. */
export function usableHubTokenQuery(clienteId: number) {
  return queryOptions({
    queryKey: ['hub-token', clienteId, 'usable'] as const,
    queryFn: async (): Promise<string | null> => {
      const { data } = await supabase
        .from('client_hub_tokens')
        .select('cliente_id, token, expires_at, is_active')
        .eq('cliente_id', clienteId)
        .eq('is_active', true);
      return buildUsableTokenMap(data ?? [], new Date().toISOString()).get(clienteId) ?? null;
    },
  });
}
