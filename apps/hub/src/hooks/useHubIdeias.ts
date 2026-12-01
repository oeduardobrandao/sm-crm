import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { fetchIdeias } from '../api';
import { isLoginRequiredError } from '../queries';
import type { HubIdeia } from '../types';

/** The client's ideas list, shared by the web page and the app screens. */
export function useHubIdeias(token: string): UseQueryResult<{ ideias: HubIdeia[] }, Error> {
  return useQuery({
    queryKey: ['hub-ideias', token],
    queryFn: () => fetchIdeias(token),
    retry: (failureCount, err) => {
      if (isLoginRequiredError(err)) return false;
      // Don't retry 4xx errors — they won't self-heal
      if (err instanceof Error && /HTTP 4\d{2}/.test(err.message)) return false;
      return failureCount < 2;
    },
  });
}
