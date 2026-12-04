import {
  MutationCache,
  QueryCache,
  QueryClient,
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
} from '@tanstack/react-query';
import { matchPath } from 'react-router-dom';
import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import { canonicalHubToken } from './lib/hubLinks';
import {
  clearHubSession,
  currentLinkToken,
  getHubAccountSession,
  getHubSession,
  skipAccountSessionForLink,
  tokenFingerprint,
} from './lib/hubSession';
import { markStaffSessionEnded } from './lib/staffSessionEnded';
import { STAFF_READ_ONLY } from './lib/staffMode';
import { appNavigate, HUB_APP_ENTRY_PATH, isHubAppMode } from './app/mode';
import { clearAppSession, getAppSession } from './app/appSession';
import type { HubLoginPayload } from './types';
import {
  fetchAccountHubs,
  fetchHubRewind,
  fetchPushPrefs,
  fetchAgenda,
  fetchAgendaItem,
  fetchAgendaPeriodo,
  fetchBootstrap,
  fetchConvite,
  fetchDashboard,
  fetchLinhas,
  fetchPost,
  fetchPosts,
  fetchPostsInRange,
  setLoginRequiredListener,
  CONVITE_INDISPONIVEL,
} from './api';
import { fetchMaterialRequests } from './services/materialRequests';
import type { DashboardPlatform, HubAgendaCursor, HubAgendaItem, HubAgendaResponse } from './types';

// Fetched once per visit, like the effect it replaced: a refetch on window
// focus would spend the shared hub-read budget for data that never changes
// mid-session. No retry (on mount either), so an invalid link shows its error
// right away and costs one bad-token hit, not two. An errored query with no data counts as
// stale even with staleTime Infinity, so focus/reconnect refetches are off too: coming back
// from the mail app (where the login code is) must not refetch bootstrap and remount the
// login screen the person is typing in.
export const hubBootstrapQuery = (workspace: string, token: string) =>
  queryOptions({
    queryKey: ['hub-bootstrap', workspace, token],
    queryFn: () => fetchBootstrap(workspace, token),
    staleTime: Infinity,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export type DashboardPlatformKey = DashboardPlatform | 'default';

/** The published rewind (Início card and the `rewind` route). Null keeps the card hidden. */
export const hubRewindQuery = (token: string) =>
  queryOptions({
    queryKey: ['hub-rewind', token],
    queryFn: () => fetchHubRewind(token),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

export const hubDashboardQuery = (
  token: string,
  period: number,
  platform: DashboardPlatformKey = 'default',
) =>
  queryOptions({
    queryKey: ['hub-dashboard', token, period, platform],
    queryFn: () => fetchDashboard(token, period, platform === 'default' ? undefined : platform),
    staleTime: 5 * 60 * 1000,
  });

// Every hub-posts reader (HomePage, Postagens, Aprovações, the nav badges)
// shares this key and inherits the staleTime below.
export const HUB_POSTS_KEY = 'hub-posts';

export const hubPostsQuery = (token: string) =>
  queryOptions({ queryKey: [HUB_POSTS_KEY, token], queryFn: () => fetchPosts(token) });

/**
 * `login_required` as the Hub's services report it: a HubApiError (api.ts) or the
 * PostReferenceError the references service maps the same 401 to. Both carry `code`, so this
 * reads it structurally (same test as `isLoginRequired`, wider than HubApiError) and the
 * query layer stays independent of those modules.
 */
// Twin of api.ts `isLoginRequired`: that one is HubApiError-only (the public contract); this one
// is structural so it also covers PostReferenceError and survives tests that mock `./api`.
export function isLoginRequiredError(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'login_required'
  );
}

/**
 * `hub_paused` (api.ts HubPausedError): the agency's portal is paused. Structural for the same
 * reason as `isLoginRequiredError`. It is an answer, not a blip, and it never clears the
 * stored session (it does not go through `handleLoginRequired`).
 */
export function isHubPausedError(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'hub_paused'
  );
}

/** Answers that a retry cannot change: a missing login, a paused portal. */
function isFinalAccessAnswer(error: unknown) {
  return isLoginRequiredError(error) || isHubPausedError(error);
}

/** One quick retry, except for `login_required` and `hub_paused`: retrying cannot fix them. */
function retryOnce(failures: number, error: Error) {
  return !isFinalAccessAnswer(error) && failures < 1;
}

/**
 * History and range fail fast: one retry, shown in about a second instead of ~7s.
 * Published rows don't change mid-session, so they never refetch on focus or go stale;
 * a reload refreshes them (or a remount after `invalidateHubPosts` marked them invalidated).
 */
export const HISTORY_OPTS = {
  retry: retryOnce,
  retryDelay: 300,
  staleTime: Infinity,
  refetchOnWindowFocus: false,
} as const;

export const hubPostsHistoryKey = (token: string, olderCursor: string | null) =>
  [HUB_POSTS_KEY, token, 'history', olderCursor] as const;

export const hubPostsRangeQuery = (token: string, from: string, to: string) =>
  queryOptions({
    queryKey: [HUB_POSTS_KEY, token, 'range', from],
    queryFn: () => fetchPostsInRange(token, from, to),
    ...HISTORY_OPTS,
  });

// A 404 ("não disponível") is an answer, not a failure to retry.
export const hubPostQuery = (token: string, postId: number) =>
  queryOptions({
    queryKey: [HUB_POSTS_KEY, token, 'post', postId],
    queryFn: () => fetchPost(token, postId),
    retry: false,
  });

/**
 * After an approval or correction: refetch the shell and any open single post. History pages
 * and range months are published posts the action cannot change, so they are only marked
 * stale (refetching them would spend one hub-read hit per loaded page).
 */
export function invalidateHubPosts(qc: QueryClient, token: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: [HUB_POSTS_KEY, token], exact: true }),
    qc.invalidateQueries({ queryKey: [HUB_POSTS_KEY, token, 'post'] }),
    qc.invalidateQueries({ queryKey: [HUB_POSTS_KEY, token, 'history'], refetchType: 'none' }),
    qc.invalidateQueries({ queryKey: [HUB_POSTS_KEY, token, 'range'], refetchType: 'none' }),
  ]);
}

// ── Linha editorial ─────────────────────────────────────────────────────────

export const HUB_LINHAS_KEY = 'hub-linhas';

/** Gate it with `enabled` at the call site: the endpoint answers 403 when the flag is off. */
export const hubLinhasQuery = (token: string) =>
  queryOptions({
    queryKey: [HUB_LINHAS_KEY, token],
    queryFn: () => fetchLinhas(token),
    staleTime: 30_000,
  });

// ── Material requests ───────────────────────────────────────────────────────

export const HUB_MATERIAL_KEY = 'hub-material';

/** Open requests only. Shared by the nav badge, Home and Aprovações. */
export const hubMaterialRequestsQuery = (token: string) =>
  queryOptions({
    queryKey: [HUB_MATERIAL_KEY, token],
    queryFn: () => fetchMaterialRequests(token),
    staleTime: 30_000,
  });

// ── Agenda ──────────────────────────────────────────────────────────────────

export const HUB_AGENDA_KEY = 'hub-agenda';
export const HUB_AGENDA_ITEM_KEY = 'hub-agenda-item';

/**
 * The Agenda page and the Home block share this one infinite query (Home reads
 * `pages[0]`), so the cache entry always has the infinite shape. A short
 * staleTime keeps Home -> Agenda navigation from spending a second hub-read hit.
 */
export const hubAgendaQuery = (token: string) =>
  infiniteQueryOptions({
    queryKey: [HUB_AGENDA_KEY, token],
    queryFn: ({ pageParam }) => fetchAgenda(token, pageParam),
    initialPageParam: undefined as HubAgendaCursor | undefined,
    getNextPageParam: (last: HubAgendaResponse) => last.proximo ?? undefined,
    staleTime: 30_000,
  });

// A 404 (gone, or another client's) is an answer, not a failure to retry.
export const hubAgendaItemQuery = (token: string, ocorrenciaId: number) =>
  queryOptions({
    queryKey: [HUB_AGENDA_ITEM_KEY, token, ocorrenciaId],
    queryFn: () => fetchAgendaItem(token, ocorrenciaId).then((r) => r.item),
    retry: false,
    staleTime: 30_000,
  });

/**
 * The home calendar's month of events. Unlike the posts range, it runs for EVERY month shown.
 * Under the `[HUB_AGENDA_KEY, token]` prefix so `invalidateHubAgenda` drops it too; the
 * previous month stays on screen while the next one loads.
 */
export const hubAgendaPeriodoQuery = (token: string, de: string, ate: string) =>
  queryOptions({
    queryKey: [HUB_AGENDA_KEY, token, 'periodo', de],
    queryFn: () => fetchAgendaPeriodo(token, de, ate).then((r) => r.itens),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    // Fail fast like the posts range: the calendar keeps working, the panel offers a retry.
    retry: retryOnce,
    retryDelay: 300,
  });

export const hubAgendaPeriodoPrefix = (token: string) => [HUB_AGENDA_KEY, token, 'periodo'];

/** Writes the item a mutation returned into every cached copy (list pages, deep link, months). */
export function setHubAgendaItem(qc: QueryClient, token: string, item: HubAgendaItem) {
  qc.setQueryData(hubAgendaQuery(token).queryKey, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            itens: page.itens.map((i) => (i.ocorrencia_id === item.ocorrencia_id ? item : i)),
          })),
        }
      : data,
  );
  qc.setQueryData([HUB_AGENDA_ITEM_KEY, token, item.ocorrencia_id], (old: unknown) =>
    old ? item : old,
  );
  qc.setQueriesData<HubAgendaItem[]>({ queryKey: hubAgendaPeriodoPrefix(token) }, (itens) =>
    itens?.map((i) => (i.ocorrencia_id === item.ocorrencia_id ? item : i)),
  );
}

/** After a failed write (moved, ended, already resolved): reload what the client sees. */
export function invalidateHubAgenda(qc: QueryClient, token: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: [HUB_AGENDA_KEY, token] }),
    qc.invalidateQueries({ queryKey: [HUB_AGENDA_ITEM_KEY, token] }),
  ]);
}

// ── Link-less login: the Hubs this person can open ──────────────────────────

/**
 * `meta.skipLoginRequired`: a 401 here is the page's own signal (it clears the account session
 * and shows the e-mail step), never the per-link login-required handling.
 */
export const hubAccountHubsQuery = () =>
  queryOptions({
    queryKey: ['hub-account-hubs'],
    queryFn: fetchAccountHubs,
    staleTime: 60_000,
    retry: retryOnce,
    retryDelay: 300,
    meta: { skipLoginRequired: true },
  });

/** Push switches of the signed-in app session. Like the Hubs list, its 401 is handled by the page. */
export const hubPushPrefsQuery = () =>
  queryOptions({
    queryKey: ['hub-push-prefs'],
    queryFn: fetchPushPrefs,
    staleTime: 60_000,
    retry: retryOnce,
    retryDelay: 300,
    meta: { skipLoginRequired: true },
  });

// ── Guest invite ────────────────────────────────────────────────────────────

/** The invite page. Its 404 ("não está mais disponível") is an answer, never retried. */
export const conviteQuery = (token: string) =>
  queryOptions({
    queryKey: ['convite', token],
    queryFn: () => fetchConvite(token),
    retry: (falhas, erro) => erro.message !== CONVITE_INDISPONIVEL && falhas < 1,
    retryDelay: 300,
    staleTime: 30_000,
  });

/**
 * A hub-* call answered `login_required`. If the browser held a session, it is no longer
 * valid: drop it and refetch bootstrap, which answers 401 again and shows the login screen.
 * With no stored session there is nothing to clear. Bootstrap is cached forever, so a visitor
 * who opened the portal before the agency turned "Exigir login" on would be stranded: when
 * bootstrap last succeeded (and is not already refetching), refetch it so the shell swaps to
 * the login screen. When bootstrap itself failed with `login_required` it already knows, so
 * nothing happens (otherwise a logged-out visitor would invalidate in a loop).
 * In app mode none of this runs: it delegates to `handleAppLoginRequired` first and returns.
 */
export function handleLoginRequired(queryClient: QueryClient, error: unknown) {
  if (!isLoginRequiredError(error)) return;
  if (isHubAppMode()) {
    void handleAppLoginRequired(queryClient, error);
    return;
  }
  const sentFrom = (error as { sentFrom?: unknown }).sentFrom;
  // An account session was the one refused: the link's own entry was never refused, so it is
  // never cleared here. A late answer about a session that is no longer the current one is ignored.
  if (sentFrom === 'account-crm' || sentFrom === 'account-login') {
    if ((error as { staleSession?: unknown }).staleSession === true) return;
    const e = error as { sentLink?: unknown; sentFingerprint?: unknown };
    const link = typeof e.sentLink === 'string' ? e.sentLink : null;
    // A login session that was showing this link as a team member (an e-mail that is also staff)
    // is treated like a CRM one: retrying without it could turn the read-only view into the
    // client's own, with working buttons.
    if (sentFrom === 'account-crm' || (link !== null && cachedViewerIsStaff(queryClient, link))) {
      // Nothing is cleared and nothing is retried: a retry with no session could show the client
      // view (working write buttons) to a team member who thinks they are in read-only mode.
      markStaffSessionEnded(
        loginPayloadOf(error),
        link,
        typeof e.sentFingerprint === 'string' ? e.sentFingerprint : null,
        sentFrom === 'account-crm' ? 'crm' : 'login',
      );
      return;
    }
    // A logged-in person this link does not accept: stop sending this account session to the
    // link the request was for and retry once; a second refusal is the link's own login screen.
    const stored = getHubAccountSession();
    if (link && stored && tokenFingerprint(stored.token) === e.sentFingerprint) {
      skipAccountSessionForLink(link, stored.token);
    }
    void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
    return;
  }
  // The link's own entry was refused while this link showed a team view (an e-mail that is also
  // staff, signed in through the link): the same ended screen, nothing cleared or retried until the
  // person clicks. Checked before the stale and missing-entry branches, because an entry removed
  // in another tab must not turn the view anonymous either.
  {
    const e = error as { sentLink?: unknown; sentFingerprint?: unknown };
    const link = typeof e.sentLink === 'string' ? e.sentLink : null;
    if (
      typeof e.sentFingerprint === 'string' &&
      link !== null &&
      cachedViewerIsStaff(queryClient, link)
    ) {
      markStaffSessionEnded(loginPayloadOf(error), link, e.sentFingerprint, 'link');
      return;
    }
  }
  if (getHubSession() === null) {
    const bootstrapOk = queryClient
      .getQueryCache()
      .findAll({ queryKey: ['hub-bootstrap'] })
      .some((q) => q.state.status === 'success' && q.state.fetchStatus === 'idle');
    if (bootstrapOk) void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
    return;
  }
  // A late answer about a session that is no longer the stored one (api.ts notifyLoginRequired):
  // a login finished meanwhile, so the stored session is newer than the one refused. Keep it.
  // (When the stored one is gone instead, e.g. signed out in another tab, the branch above
  // already sent the shell to the login screen.)
  if ((error as { staleSession?: unknown }).staleSession === true) return;
  clearHubSession();
  void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
}

// The transport listener and the query cache both report the same refusal: one refetch serves both.
let appLoginInFlight: Promise<void> | null = null;

/**
 * `login_required` in app mode. The refusal alone never clears the app session (one Hub may
 * refuse a person another Hub accepts): `app_hubs` decides. A 401 there means the session is
 * dead (clear it and the cache, go to Entrar); any other answer keeps it and goes to "Seus
 * Hubs". Bootstrap is cached forever, so its entries are removed first: a Hub opened again
 * fetches anew instead of replaying the cached 401.
 */
export function handleAppLoginRequired(queryClient: QueryClient, error: unknown): Promise<void> {
  if ((error as { staleSession?: unknown } | null)?.staleSession === true) return Promise.resolve();
  // A late refusal for a Hub the person already left must not bounce them out of the one now open.
  const sentLink = (error as { sentLink?: unknown } | null)?.sentLink;
  if (typeof sentLink === 'string' && sentLink !== currentLinkToken()) return Promise.resolve();
  if (appLoginInFlight) return appLoginInFlight;
  appLoginInFlight = (async () => {
    try {
      await queryClient.fetchQuery({ ...hubAccountHubsQuery(), staleTime: 0 });
    } catch (refusal) {
      if ((refusal as { status?: unknown } | null)?.status === 401) {
        // Another login may have stored a new session while app_hubs was in flight: keep that one.
        const sent = (refusal as { sentFingerprint?: unknown }).sentFingerprint;
        const stored = getAppSession();
        if (typeof sent === 'string' && stored !== null && tokenFingerprint(stored) !== sent) {
          return;
        }
        clearAppSession();
        queryClient.clear();
        appNavigate(HUB_APP_ENTRY_PATH);
        return;
      }
    }
    queryClient.removeQueries({ queryKey: ['hub-bootstrap'] });
    appNavigate(HUB_APP_ENTRY_PATH, { fromHub: true });
  })().finally(() => {
    appLoginInFlight = null;
  });
  return appLoginInFlight;
}

/** True when the cached bootstrap of this link (canonical token) says the viewer is staff. */
function cachedViewerIsStaff(queryClient: QueryClient, link: string): boolean {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: ['hub-bootstrap'] })
    .some(
      (q) =>
        q.queryKey[2] === link &&
        (q.state.data as { viewer?: { kind?: unknown } } | undefined)?.viewer?.kind === 'staff',
    );
}

/** The `login` payload a 401 carries (workspace name, logo, colour), or null when absent. */
export function loginPayloadOf(error: unknown): HubLoginPayload | null {
  const login = (error as { body?: { login?: Partial<HubLoginPayload> } } | null)?.body?.login;
  const ws = login?.workspace;
  if (!ws || typeof ws.name !== 'string' || typeof ws.brand_color !== 'string') return null;
  return login as HubLoginPayload;
}

export function createHubQueryClient() {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.skipLoginRequired === true) return;
        handleLoginRequired(queryClient, error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        // A write a team member attempted (the guard or the server refused it): one toast,
        // however many fire together (the fixed id makes sonner update it in place).
        if ((error as { code?: unknown } | null)?.code === STAFF_READ_ONLY) {
          toast(i18n.t('common:hub.staff.readOnly', 'Modo equipe: somente leitura.'), {
            id: 'hub-staff-read-only',
          });
          return;
        }
        handleLoginRequired(queryClient, error);
      },
    }),
    defaultOptions: {
      queries: {
        // A missing login or a paused portal is an answer, not a blip; everything else keeps
        // TanStack's default of up to 3 retries. Queries that set their own `retry` keep it.
        retry: (failures, error) => !isFinalAccessAnswer(error) && failures < 3,
      },
    },
  });
  // prefetchHubShell lands the posts before any reader mounts; with the default
  // staleTime of 0 each reader's mount would refetch them straight away.
  // Mutations still invalidate, so this only drops redundant background refetches.
  queryClient.setQueryDefaults([HUB_POSTS_KEY], { staleTime: 30_000 });
  // Writes awaited straight from components never pass through the caches above; the
  // transport reports their login_required here (a no-op once the session is cleared).
  setLoginRequiredListener((error) => handleLoginRequired(queryClient, error));
  return queryClient;
}

/**
 * Starts the two requests every Hub route needs (bootstrap, and the posts the
 * nav's pending-approvals badge reads) before the router has even downloaded
 * the page chunk. Without this, bootstrap waits for the chunk and posts wait
 * for bootstrap: three round trips in a row instead of one. HubShell and the
 * pages read the same cache entries.
 */
export function prefetchHubShell(queryClient: QueryClient, pathname: string) {
  const match = matchPath({ path: '/:workspace/hub/:token', end: false }, pathname);
  const { workspace, token: urlToken } = match?.params ?? {};
  if (!workspace || !urlToken) return;
  const token = canonicalHubToken(urlToken);
  void queryClient.prefetchQuery(hubBootstrapQuery(workspace, token));
  void queryClient.prefetchQuery(hubPostsQuery(token));
}
