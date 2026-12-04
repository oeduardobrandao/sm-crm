import { useQuery } from '@tanstack/react-query';
import { normalizeRewindLang, type RewindLang } from '@mesaas/rewind/data';
import { useHub } from '../HubContext';
import { devRewindLang } from '../lib/rewindDevFixture';
import { hubRewindQuery } from '../queries';

/**
 * The published rewind and the language it plays in: the workspace's (decision 11), as the
 * agency reviewed it in the CRM. Shared by the web and app pages and the Início cards.
 */
export function useHubRewind() {
  const { bootstrap, token } = useHub();
  const query = useQuery(hubRewindQuery(token));
  const lang: RewindLang = devRewindLang() ?? normalizeRewindLang(bootstrap.language);
  return { query, lang };
}
