import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { useTouchSafeToaster } from '@mesaas/ui/toast/touchSafeToaster';
import { useTranslation } from 'react-i18next';
import { effectiveLanguage, i18n, setActiveWorkspaceLanguage } from '@mesaas/i18n';
import { HubContext } from '../HubContext';
import { HubSidebar } from './HubSidebar';
import { HubMobileNav } from './HubMobileNav';
import { HubLogin } from './HubLogin';
import { buildHubThemeConfig } from './hubThemeConfig';
import { bootstrapLoginPayload, logoutHub } from '../api';
import { useTheme } from '../hooks/useTheme';
import { PoweredByMesaas } from '../components/PoweredByMesaas';
import { resolveHubTheme, buildGoogleFontsHref, effectiveHubFonts, type HubLook } from '../theme';
import {
  handleAppLoginRequired,
  hubBootstrapQuery,
  isHubPausedError,
  isLoginRequiredError,
  loginPayloadOf,
} from '../queries';
import { appNavigate, HUB_APP_ENTRY_PATH, isHubAppMode } from '../app/mode';
import { clearAppSession, getAppSession } from '../app/appSession';
import { isAppDark, subscribeAppDark } from '../app/appAppearance';
import {
  clearHubAccountSession,
  clearHubSession,
  getHubAccountSession,
  getHubSession,
  HUB_ACCOUNT_SESSION_KEY,
  resolveSentSession,
  skipAccountSessionForLink,
  tokenFingerprint,
} from '../lib/hubSession';
import { setStaffMode } from '../lib/staffMode';
import { AppStoreBanner } from './AppStoreBanner';
import { StaffBanner, STAFF_BANNER_MIN_HEIGHT } from './StaffBanner';
import {
  markStaffSessionEnded,
  resetStaffSessionEnded,
  useStaffSessionEnded,
} from '../lib/staffSessionEnded';
import { StaffSessionEnded } from './StaffSessionEnded';
import { PortalPausado } from '../pages/PortalPausado';
import type { HubLoginPayload, HubViewer } from '../types';
import { canonicalHubToken, compactHubToken } from '../lib/hubLinks';
import { ShellSkeleton } from '../components/Skeleton';

const FONT_LINK_ID = 'hub-custom-fonts';

// App-only UI stays out of the web Hub's bundle path: loaded only when app mode renders it.
const HubAppShell = lazy(() => import('../app/ui/HubAppShell'));
const AppStateScreen = lazy(() => import('../app/ui/AppStateScreen'));

/**
 * A lazy app chunk that fails to load (a deploy replaced it, the network dropped) would bubble to
 * the web RouteErrorPage. App mode shows its own plain screen instead, with a reload. Inline
 * styles only: the app stylesheet may be the very chunk that failed.
 */
class AppChunkBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[hub-app] render error', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        className="hub-root phone-kit"
        style={{
          display: 'flex',
          minHeight: '100dvh',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: '0 24px',
          textAlign: 'center',
          fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif',
        }}
      >
        <p style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
          {i18n.t('hubApp:state.failedTitle')}
        </p>
        <p style={{ margin: 0, fontSize: 14, opacity: 0.7 }}>{i18n.t('hubApp:state.failedBody')}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            minHeight: 50,
            marginTop: 8,
            padding: '0 24px',
            border: 0,
            borderRadius: 14,
            background: '#12151a',
            color: '#ffffff',
            fontSize: 17,
            fontWeight: 600,
          }}
        >
          {i18n.t('hubApp:state.retry')}
        </button>
      </div>
    );
  }
}

/**
 * The `login` payload of a 401 `login_required` bootstrap error, or null when the error is
 * something else or carries no usable payload (then the invalid-link screen is the safe answer).
 */
function loginPayloadOfLoginRequired(error: unknown): HubLoginPayload | null {
  return isLoginRequiredError(error) ? loginPayloadOf(error) : null;
}

/**
 * True when the server answered the bootstrap with a refusal a retry cannot change: a 4xx
 * other than 408/429 (unknown workspace, invalid or expired link, hub turned off). Anything
 * else (no answer at all, a 5xx, a rate limit) says nothing about the link.
 */
function isDefinitiveAnswer(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429
  );
}

/**
 * The Hub route's shell. App mode (the Mesaas Hub app) and the web Hub are two separate
 * components, so neither runs the other's hooks; app mode is fixed for a tab's lifetime.
 */
export function HubShell() {
  return isHubAppMode() ? <HubShellApp /> : <HubShellWeb />;
}

/**
 * App mode: no web theme (no `useTheme`, no fonts, no `--hub-*` style, no default appearance),
 * no web login or ended screens. Access problems go back to the app's entry instead.
 */
function HubShellApp() {
  const { workspace, token: urlToken } = useParams<{ workspace: string; token: string }>();
  const token = urlToken ? canonicalHubToken(urlToken) : undefined;
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  useTouchSafeToaster();

  // Same compact-token rewrite as the web shell.
  useEffect(() => {
    if (!urlToken) return;
    const compact = compactHubToken(canonicalHubToken(urlToken));
    if (compact === urlToken) return;
    navigate(
      { pathname: pathname.replace(`/hub/${urlToken}`, `/hub/${compact}`), search, hash },
      { replace: true },
    );
  }, [urlToken, pathname, search, hash, navigate]);

  const bootstrapQuery = useQuery({
    ...hubBootstrapQuery(workspace ?? '', token ?? ''),
    enabled: !!workspace && !!token,
  });
  const bootstrap = bootstrapQuery.data ?? null;
  const queryError = bootstrapQuery.error;
  const loading = bootstrapQuery.isPending;
  const paused = isHubPausedError(queryError);
  const loginRequired = isLoginRequiredError(queryError);
  // A refusal of a session that is no longer the stored one: handleAppLoginRequired ignores it,
  // so the shell retries with the newer session itself, once per failure.
  const staleLogin =
    loginRequired && (queryError as { staleSession?: unknown }).staleSession === true;
  // The error instance whose retry is in flight; a different stale error after it = give up.
  const staleRetryOf = useRef<unknown>(null);
  const [staleGaveUp, setStaleGaveUp] = useState(false);
  const failed = !paused && !loginRequired && !bootstrap && !isDefinitiveAnswer(queryError);
  const leave =
    !loading && !paused && !loginRequired && !failed && (!bootstrap || !bootstrap.is_active);

  const workspaceLanguage = bootstrap?.language;
  useEffect(() => {
    if (!workspaceLanguage) return;
    setActiveWorkspaceLanguage(workspaceLanguage === 'en' ? 'en' : 'pt');
    const target = effectiveLanguage();
    if (i18n.language !== target) void i18n.changeLanguage(target);
  }, [workspaceLanguage]);

  const portalTitle = t('hub.clientPortal');
  useEffect(() => {
    document.title = portalTitle;
  }, [portalTitle]);

  useEffect(() => {
    if (!bootstrap?.workspace.logo_url) return;
    let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = bootstrap.workspace.logo_url;
  }, [bootstrap]);

  // Keyed on the error object: each new refusal is handled once (the handler dedupes in flight).
  useEffect(() => {
    if (loginRequired && !staleLogin) void handleAppLoginRequired(queryClient, queryError);
  }, [loginRequired, staleLogin, queryError, queryClient]);

  const refetchBootstrap = bootstrapQuery.refetch;
  useEffect(() => {
    if (!staleLogin) return;
    if (staleRetryOf.current === null) {
      staleRetryOf.current = queryError;
      void refetchBootstrap();
    } else if (staleRetryOf.current !== queryError) {
      setStaleGaveUp(true);
    }
  }, [staleLogin, queryError, refetchBootstrap]);
  // Reset only on success: a retry's own fetch clears the error while in flight (no data yet).
  useEffect(() => {
    if (bootstrap && !queryError) {
      staleRetryOf.current = null;
      setStaleGaveUp(false);
    }
  }, [bootstrap, queryError]);

  // Bootstrap is cached forever: a refusal this shell leaves on is dropped, so the same Hub opened
  // again asks the server again. Dropped on unmount, not before navigating: the router navigates
  // in a transition, so the shell can render once more and would rebuild and refetch the query.
  const dropOnUnmount = useRef(false);
  useEffect(() => {
    const key = ['hub-bootstrap', workspace ?? '', token ?? ''];
    return () => {
      if (dropOnUnmount.current) queryClient.removeQueries({ queryKey: key, exact: true });
    };
  }, [queryClient, workspace, token]);
  const leaveToEntry = useCallback(() => {
    dropOnUnmount.current = true;
    appNavigate(HUB_APP_ENTRY_PATH, { fromHub: true });
  }, []);

  // Invalid link or inactive client: the app has no "Link inválido" screen, it goes back to the list.
  useEffect(() => {
    if (leave) leaveToEntry();
  }, [leave, leaveToEntry]);

  const [dark, setDark] = useState(isAppDark);
  useEffect(() => {
    setDark(isAppDark());
    return subscribeAppDark(setDark);
  }, []);

  const viewer: HubViewer = bootstrap?.viewer ?? { kind: 'client' };
  const readOnly = viewer.kind === 'staff';
  // Same guard pattern as the web shell: on exactly while the portal renders for staff.
  const portalStaff =
    readOnly && !loading && !paused && !loginRequired && bootstrap !== null && bootstrap.is_active;
  useEffect(() => () => setStaffMode(false), []);
  useEffect(() => {
    setStaffMode(portalStaff);
  }, [portalStaff]);

  const signOut = useCallback(() => {
    const ending = getAppSession();
    if (ending) {
      // Local sign-out never waits on the network.
      try {
        void Promise.resolve(logoutHub(ending)).catch(() => undefined);
      } catch {
        // The local copy goes either way.
      }
    }
    clearAppSession();
    queryClient.clear();
    appNavigate(HUB_APP_ENTRY_PATH);
  }, [queryClient]);

  setStaffMode(portalStaff);

  if (staleLogin && staleGaveUp && !bootstrapQuery.isFetching) {
    const retryStale = () => {
      // This tap is the one retry of the current failure.
      staleRetryOf.current = queryError;
      setStaleGaveUp(false);
      void refetchBootstrap();
    };
    return (
      <AppChunkBoundary>
        <Suspense fallback={<ShellSkeleton />}>
          <AppStateScreen kind="failed" onRetry={retryStale} onSwitchHub={leaveToEntry} />
        </Suspense>
      </AppChunkBoundary>
    );
  }

  if (loading || loginRequired || leave) return <ShellSkeleton />;

  if (paused) {
    const name = (queryError as { agencyName?: unknown }).agencyName;
    return (
      <AppChunkBoundary>
        <Suspense fallback={<ShellSkeleton />}>
          <AppStateScreen
            kind="paused"
            agencyName={typeof name === 'string' ? name : null}
            onSwitchHub={leaveToEntry}
          />
        </Suspense>
      </AppChunkBoundary>
    );
  }

  if (failed || !bootstrap) {
    return (
      <AppChunkBoundary>
        <Suspense fallback={<ShellSkeleton />}>
          <AppStateScreen
            kind="failed"
            onRetry={() => void refetchBootstrap()}
            onSwitchHub={leaveToEntry}
          />
        </Suspense>
      </AppChunkBoundary>
    );
  }

  // Team mode lands on the Hub home when the section does not exist for this client.
  if (readOnly) {
    const section = /^\/[^/]+\/hub\/[^/]+\/([^/]+)/.exec(pathname)?.[1];
    const missing =
      (section === 'mensagens' && !bootstrap.feature_mensagens) ||
      (section === 'agenda' && bootstrap.feature_agenda !== true);
    if (missing) {
      return <Navigate to={`/${workspace}/hub/${urlToken}`} replace />;
    }
  }

  return (
    <HubContext.Provider
      value={{
        bootstrap,
        token: token!,
        workspace: workspace!,
        theme: dark ? 'dark' : 'light',
        toggleTheme: () => undefined,
        person: bootstrap.person ?? null,
        signOut,
        viewer,
        readOnly,
      }}
    >
      <AppChunkBoundary>
        <Suspense fallback={<ShellSkeleton />}>
          <HubAppShell />
        </Suspense>
      </AppChunkBoundary>
    </HubContext.Provider>
  );
}

function HubShellWeb() {
  const { workspace, token: urlToken } = useParams<{ workspace: string; token: string }>();
  // The URL carries the compact token (see compactHubToken); the API and the
  // query keys use the hyphenated UUID, which old links still carry.
  const token = urlToken ? canonicalHubToken(urlToken) : undefined;
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  // A tap on a toast must not pause it for good on a phone (see the hook).
  useTouchSafeToaster();

  // An old link (hyphenated token) is rewritten to the compact form in place, so
  // a URL copied from the address bar and pasted in WhatsApp isn't read as Pix.
  useEffect(() => {
    if (!urlToken) return;
    const compact = compactHubToken(canonicalHubToken(urlToken));
    if (compact === urlToken) return;
    navigate(
      { pathname: pathname.replace(`/hub/${urlToken}`, `/hub/${compact}`), search, hash },
      { replace: true },
    );
  }, [urlToken, pathname, search, hash, navigate]);
  // Usually already in flight: main.tsx prefetches it before the page chunk loads.
  const bootstrapQuery = useQuery({
    ...hubBootstrapQuery(workspace ?? '', token ?? ''),
    enabled: !!workspace && !!token,
  });
  const bootstrap = bootstrapQuery.data ?? null;
  const error = bootstrapQuery.error?.message ?? null;
  const loading = bootstrapQuery.isPending;
  // The error is checked BEFORE the data: a mid-session `login_required` (session expired or
  // revoked) must show the login even while an earlier bootstrap is still cached.
  const loginRequired = isLoginRequiredError(bootstrapQuery.error);
  const loginPayload = loginPayloadOfLoginRequired(bootstrapQuery.error);
  const sentFrom = (bootstrapQuery.error as { sentFrom?: unknown } | null)?.sentFrom;
  const staffEnded = useStaffSessionEnded();
  // The CRM session was refused by bootstrap itself, or by a later request (the store).
  const endedHere = staffEnded.ended && staffEnded.link === (token ?? null);
  const bootstrapEnded = loginRequired && sentFrom === 'account-crm';
  const crmSessionEnded = bootstrapEnded || endedHere;
  const refusedFingerprint = endedHere
    ? staffEnded.fingerprint
    : ((bootstrapQuery.error as { sentFingerprint?: unknown } | null)?.sentFingerprint ?? null);
  // Which session was refused: the bootstrap's own refusal is always a CRM one (bootstrapEnded).
  const endedSource = endedHere ? staffEnded.source : 'crm';
  const continueAsClient = useCallback(() => {
    // Only the refused session goes: another tab may have stored a newer one meanwhile.
    if (endedSource === 'link') {
      // The link's own entry was refused: cleared only while it is still that one.
      const own = getHubSession();
      if (own && tokenFingerprint(own) === refusedFingerprint) clearHubSession();
      resetStaffSessionEnded();
      void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
      return;
    }
    // An account session (CRM, or a login one that was showing the staff view). When the refused
    // token is unknown, the stored one is skipped on this link instead, so Continue always leaves
    // this screen and never sends the refused session here again.
    const stored = getHubAccountSession();
    if (stored) {
      if (typeof refusedFingerprint !== 'string') {
        if (token) skipAccountSessionForLink(token, stored.token);
      } else if (tokenFingerprint(stored.token) === refusedFingerprint) {
        clearHubAccountSession();
      }
    }
    resetStaffSessionEnded();
    void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
  }, [queryClient, refusedFingerprint, token, endedSource]);
  const { theme, toggleTheme, setTheme, hasStoredPreference } = useTheme();
  // Branding comes from the login payload while logged out, from the bootstrap otherwise.
  const ht = loginPayload ? loginPayload.hub_theme : bootstrap?.hub_theme;
  const brandColor = loginPayload?.workspace.brand_color ?? bootstrap?.workspace.brand_color;
  // Defense in depth: hub-bootstrap already fails closed (serves NEUTRAL_HUB_THEME
  // when the workspace isn't entitled), but the client must not trust a `hub_theme`
  // object's preset fields (surface/font_display/font_body/radius/card_style)
  // whenever `customized` reads false — only `customized: true` unlocks them. This
  // keeps the neutral render pixel-identical even if a future bug (or a stale/
  // tampered payload) ever sends non-default fields alongside customized: false.
  const isCustomized = ht?.customized ?? false;
  // Same gating as isCustomized above, applied to the four hub_theme fields the
  // resolver doesn't already gate: hide_branding, logo_style, logo_dark_url and
  // default_appearance. customized: false always reads them as their neutral
  // defaults, even if a stale/tampered payload carries contrary values.
  const effectiveHideBranding = isCustomized ? (ht?.hide_branding ?? false) : false;
  // Visual identity flag. HubShell provides HubContext, so it can't use useHubLook.
  // The login payload carries no look flag, so the login screen is always classic.
  const look: HubLook =
    !loginPayload && bootstrap?.feature_hub_pauta === true ? 'pauta' : 'classic';
  const appliedDefaultAppearance = useRef(false);

  // Opens the portal (and the login screen) in the workspace's language; an explicit choice made
  // with the toggles still wins because `effectiveLanguage()` ranks it first.
  const workspaceLanguage = loginPayload ? loginPayload.workspace.language : bootstrap?.language;
  useEffect(() => {
    if (!workspaceLanguage) return;
    setActiveWorkspaceLanguage(workspaceLanguage === 'en' ? 'en' : 'pt');
    const target = effectiveLanguage();
    if (i18n.language !== target) void i18n.changeLanguage(target);
  }, [workspaceLanguage]);

  // index.html ships the Portuguese title; follow the active language (ConvitePage sets its own).
  const portalTitle = t('hub.clientPortal');
  useEffect(() => {
    document.title = portalTitle;
  }, [portalTitle]);

  useEffect(() => {
    if (!bootstrap?.workspace.logo_url) return;
    let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = bootstrap.workspace.logo_url;
  }, [bootstrap]);

  // Loads the custom Google Fonts stylesheet only when the workspace picked
  // non-default fonts (buildGoogleFontsHref returns null for the defaults, which
  // are already loaded by index.html) — one shared <link> tag, updated in place
  // when the font choice changes, removed entirely when it reverts to defaults.
  useEffect(() => {
    const fonts = effectiveHubFonts(look, isCustomized, {
      display: ht?.font_display,
      body: ht?.font_body,
    });
    const href = buildGoogleFontsHref(fonts.display, fonts.body);
    const existing = document.getElementById(FONT_LINK_ID) as HTMLLinkElement | null;
    if (href) {
      if (existing) {
        existing.href = href;
      } else {
        const link = document.createElement('link');
        link.id = FONT_LINK_ID;
        link.rel = 'stylesheet';
        link.href = href;
        document.head.appendChild(link);
      }
    } else if (existing) {
      existing.remove();
    }
  }, [look, isCustomized, ht?.font_display, ht?.font_body]);

  // First visit adopts the agency's configured default appearance; an explicit
  // client choice (a value already in localStorage) always wins on later visits.
  // Guarded by a ref so this only ever fires once per mount, the first time
  // bootstrap resolves — not on every subsequent render.
  //
  // Applies in BOTH directions (light and dark), not just toward dark: a client
  // auto-persisted to dark by an earlier visit must reset to light once the
  // agency reverts the default appearance, or once the workspace loses
  // customization entirely (hub_theme.customized flips to false) — otherwise
  // they'd be stuck on dark forever. The false-customized case reads
  // default_appearance as the neutral 'light', same gating as isCustomized above.
  // When hub_theme is entirely absent (old deployed function, pre-migration
  // bootstrap), this stays a no-op — there is no default to apply.
  useEffect(() => {
    if (appliedDefaultAppearance.current || !bootstrap) return;
    appliedDefaultAppearance.current = true;
    if (!ht) return;
    const defaultAppearance = isCustomized ? ht.default_appearance : 'light';
    if (!hasStoredPreference && (defaultAppearance === 'light' || defaultAppearance === 'dark')) {
      setTheme(defaultAppearance === 'dark' ? 'dark' : 'light');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap, hasStoredPreference, ht, isCustomized]);

  // Team mode is read from THIS link's bootstrap, never from the session alone: the same team
  // member can open a client's Hub where they are only a client.
  const viewer: HubViewer = bootstrap?.viewer ?? { kind: 'client' };
  const readOnly = viewer.kind === 'staff';

  // Real height of the fixed team-mode banner (it wraps on a phone); reserved via --hub-staff-h.
  const [staffH, setStaffH] = useState(STAFF_BANNER_MIN_HEIGHT);

  // The read-only guard is on exactly when the portal renders for a team member. Set during
  // render below (children fetch on their first render) and again in an effect, so a StrictMode
  // cleanup (the unmount-only effect) that turned it off never leaves it off while the portal stays
  // mounted. The re-apply effect has NO cleanup on purpose: a cleanup on every change would turn
  // the guard off between the parent's cleanup and the children's mount effects of a new staff view.
  const portalStaff =
    readOnly &&
    !loading &&
    !isHubPausedError(bootstrapQuery.error) &&
    !crmSessionEnded &&
    !loginRequired &&
    bootstrap !== null &&
    bootstrap.is_active;
  // Whatever the shell stops showing the portal for by unmounting, the guard goes off with it.
  useEffect(() => () => setStaffMode(false), []);
  useEffect(() => {
    setStaffMode(portalStaff);
  }, [portalStaff]);

  // One storage watcher for both states. On the ended screen: a different account session
  // appearing (another tab, a new handoff) leaves it. In staff mode on an account session: that
  // session removed in another tab (CRM sign-out, logout elsewhere) ends this view, and replaced
  // by another one re-derives the viewer, so the banner never stays over anonymous reads.
  const bootstrapUpdatedAt = bootstrapQuery.dataUpdatedAt;
  useEffect(() => {
    // A refused link entry is not an account session: a different account session appearing does
    // not supersede it (the entry would be sent again and refused again).
    const endedFp =
      crmSessionEnded && endedSource !== 'link' && typeof refusedFingerprint === 'string'
        ? refusedFingerprint
        : null;
    const sent = !crmSessionEnded && readOnly ? resolveSentSession() : null;
    const watchedFp = sent && sent.from !== 'link' ? tokenFingerprint(sent.token) : null;
    if (!endedFp && !watchedFp) return;
    const check = () => {
      const stored = getHubAccountSession();
      const storedFp = stored ? tokenFingerprint(stored.token) : null;
      if (endedFp) {
        if (!storedFp || storedFp === endedFp) return;
        resetStaffSessionEnded();
        void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
        return;
      }
      if (storedFp === watchedFp) return;
      if (!storedFp) {
        markStaffSessionEnded(
          bootstrap ? bootstrapLoginPayload(bootstrap) : null,
          token ?? null,
          watchedFp,
          sent?.from === 'account-crm' ? 'crm' : 'login',
        );
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === HUB_ACCOUNT_SESSION_KEY) check();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [
    crmSessionEnded,
    endedSource,
    refusedFingerprint,
    readOnly,
    bootstrap,
    bootstrapUpdatedAt,
    token,
    queryClient,
  ]);

  const signOut = useCallback(
    async (staff: boolean) => {
      // The session that was sent is the one to end and forget: a team member may be on the
      // account session (or rarely on a per-link entry of an e-mail that is also staff), and a
      // client who signed in at /hub/entrar is on the account session with no per-link entry.
      const sent = resolveSentSession();
      const fromAccount = sent !== null && sent.from !== 'link';
      // A client signs out of this link for good: a login account session that is stored but was
      // not the one sent would be sent by the very next request, so it is ended and cleared too.
      // (A CRM record is only ever cleared when it is the one sent.)
      const account = getHubAccountSession();
      const extraLogin =
        !staff && account?.source === 'login' && account.token !== sent?.token
          ? account.token
          : null;
      // Local sign-out never waits on the network: the server logouts go out with the tokens
      // captured above (explicitly, so they never depend on what is stored after the clear) and
      // are not awaited; a slow or hung server cannot keep the person signed in. Their errors are
      // swallowed: the server copy may linger until it expires, the local sign-out holds anyway.
      const toEnd = [sent?.token ?? null, extraLogin].filter((t): t is string => !!t);
      for (const t of toEnd) {
        try {
          // Called now (the request is built with this token before anything is cleared).
          void Promise.resolve(logoutHub(t)).catch(() => undefined);
        } catch {
          // A synchronous failure is swallowed the same way.
        }
      }
      {
        const stored = getHubAccountSession();
        const toClear = sent && fromAccount ? sent.token : extraLogin;
        if (stored && toClear && stored.token === toClear) clearHubAccountSession();
        // A team member on the account session keeps any per-link entry; everyone else drops it.
        if (!staff || !fromAccount) clearHubSession();
        if (staff || fromAccount || extraLogin) {
          queryClient.removeQueries({ queryKey: ['hub-account-hubs'] });
        }
        // Drop everything the previous person loaded (a shared device keeps no cached data).
        // Bootstrap goes first: on a gated hub it fails with login_required, the portal unmounts
        // and the rest is simply removed, with no refetch (they would all 401). Otherwise (an open
        // hub, or a refetch that failed for another reason) the portal stays mounted and needs its
        // queries reset, because removed queries are not refetched by observers that stay mounted.
        await queryClient.invalidateQueries({ queryKey: ['hub-bootstrap'] });
        const others = {
          predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[0] !== 'hub-bootstrap',
        };
        const gated = queryClient
          .getQueryCache()
          .findAll({ queryKey: ['hub-bootstrap'] })
          .some((q) => isLoginRequiredError(q.state.error));
        if (gated) queryClient.removeQueries(others);
        else await queryClient.resetQueries(others);
      }
    },
    [queryClient],
  );

  // Set while rendering, not only in the effect above: an effect runs after the children, so a
  // page that fetches on its first render (or the first render after switching links) would still
  // see the previous link's value. The flag is a module variable and the call is idempotent.
  setStaffMode(portalStaff);

  if (loading) {
    return <ShellSkeleton />;
  }

  // Paused portal (403 hub_paused, reverse trial ended): checked before the login and the
  // cached data, like login_required. The stored session stays: the same link and login work
  // again once the agency reactivates the portal.
  if (isHubPausedError(bootstrapQuery.error)) {
    const name = (bootstrapQuery.error as { agencyName?: unknown }).agencyName;
    return <PortalPausado agencyName={typeof name === 'string' ? name : null} />;
  }

  // A refused CRM session never falls back to the client view on its own (see handleLoginRequired).
  if (crmSessionEnded) {
    const login = loginPayload ?? staffEnded.login;
    const style = login
      ? Object.entries(
          resolveHubTheme(
            buildHubThemeConfig(login.workspace.brand_color, login.hub_theme),
            theme === 'dark',
            'classic',
          ).vars,
        )
          .map(([k, v]) => `${k}: ${v};`)
          .join(' ')
      : null;
    return (
      <>
        {style && <style>{`:root { ${style} }`}</style>}
        <div className="hub-root min-h-screen flex flex-col">
          <StaffSessionEnded
            workspaceName={login?.workspace.name}
            source={endedSource}
            onContinue={continueAsClient}
          />
        </div>
      </>
    );
  }

  // The account session was refused for this link and the retry without it is in flight.
  if (loginRequired && sentFrom === 'account-login' && bootstrapQuery.isFetching) {
    return <ShellSkeleton />;
  }

  if (loginPayload && workspace && token) {
    const loginStyle = Object.entries(
      resolveHubTheme(buildHubThemeConfig(brandColor!, ht), theme === 'dark', 'classic').vars,
    )
      .map(([k, v]) => `${k}: ${v};`)
      .join(' ');
    return (
      <>
        <style>{`:root { ${loginStyle} }`}</style>
        <div className="hub-root min-h-screen flex flex-col">
          <HubLogin
            workspace={workspace}
            token={token}
            login={loginPayload}
            onLoggedIn={() => void queryClient.invalidateQueries()}
          />
        </div>
      </>
    );
  }

  // A refetch error other than login_required keeps the cached portal; only a missing
  // bootstrap (or a login_required with no usable payload) is the invalid-link screen.
  if (!loginRequired && !bootstrap && !isDefinitiveAnswer(bootstrapQuery.error)) {
    // The portal never loaded and the server did not say why (offline, a timeout, a 5xx, a
    // 429): the link may be perfectly good, so offer a retry instead of calling it invalid.
    return (
      <div className="hub-root min-h-screen flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="font-display text-2xl font-medium hub-txt">{t('hub.loadFailed')}</p>
        <p className="text-sm hub-tx2">{t('hub.loadFailedHint')}</p>
        <button
          type="button"
          onClick={() => void bootstrapQuery.refetch()}
          disabled={bootstrapQuery.isFetching}
          className="mt-2 min-h-[44px] rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-60"
          style={{ background: 'var(--hub-acc)', color: 'var(--hub-acc-fg)' }}
        >
          {t('hub.tryAgain')}
        </button>
      </div>
    );
  }

  if (loginRequired || !bootstrap) {
    return (
      <div className="hub-root min-h-screen flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="font-display text-2xl font-medium hub-txt">{t('hub.invalidLink')}</p>
        {!loginRequired && <p className="text-sm hub-tx2">{error}</p>}
      </div>
    );
  }

  if (!bootstrap.is_active) {
    return (
      <div className="hub-root min-h-screen flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="font-display text-2xl font-medium hub-txt">{t('hub.accessDisabled')}</p>
        <p className="text-sm hub-tx2">{t('hub.contactAgency')}</p>
      </div>
    );
  }

  // Team mode lands on the Hub home when the section the client switcher kept does not exist
  // for this client (the pages of a disabled section render a disabled state, not the portal).
  if (readOnly) {
    const section = /^\/[^/]+\/hub\/[^/]+\/([^/]+)/.exec(pathname)?.[1];
    const missing =
      (section === 'mensagens' && !bootstrap.feature_mensagens) ||
      (section === 'agenda' && bootstrap.feature_agenda !== true);
    if (missing) {
      return <Navigate to={`/${workspace}/hub/${urlToken}`} replace />;
    }
  }

  const config = buildHubThemeConfig(bootstrap.workspace.brand_color, ht);

  const resolved = resolveHubTheme(config, theme === 'dark', look);
  const styleText = Object.entries(resolved.vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ');

  return (
    <HubContext.Provider
      value={{
        bootstrap,
        token: token!,
        workspace: workspace!,
        theme,
        toggleTheme,
        person: bootstrap.person ?? null,
        signOut: () => void signOut(readOnly),
        viewer,
        readOnly,
      }}
    >
      <style>{`:root { ${styleText} }`}</style>
      <div
        className="hub-root min-h-screen flex flex-col"
        data-hub-look={look === 'pauta' ? 'pauta' : undefined}
        style={readOnly ? ({ '--hub-staff-h': `${staffH}px` } as CSSProperties) : undefined}
      >
        <HubSidebar />
        <HubMobileNav />
        {/* Inside .hub-root so the Hub's fonts apply; clears the phone bottom nav. */}
        <Toaster
          position="bottom-center"
          theme={theme === 'dark' ? 'dark' : 'light'}
          mobileOffset={{ bottom: 96 }}
        />
        <main
          className={look === 'pauta' ? 'flex-1 md:pl-[240px]' : 'hub-noise flex-1 md:pl-[240px]'}
        >
          {viewer.kind === 'staff' && (
            <>
              <StaffBanner nome={viewer.nome} onHeight={setStaffH} />
              {/* Desktop only: on a phone the phone-nav spacer already reserves it. */}
              <div aria-hidden="true" className="hidden md:block" style={{ height: staffH }} />
            </>
          )}
          <div className="mx-auto w-full max-w-5xl px-5 sm:px-8 py-8 sm:py-12 pb-28 md:pb-16">
            <AppStoreBanner />
            <Outlet />
            {!effectiveHideBranding && <PoweredByMesaas />}
          </div>
        </main>
      </div>
    </HubContext.Provider>
  );
}
