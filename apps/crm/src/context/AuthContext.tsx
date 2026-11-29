import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User } from '@supabase/supabase-js';
import {
  supabase,
  getCurrentProfile,
  patchCachedProfile,
  clearProfileCache,
  signOut as supabaseSignOut,
  healPendingInvite,
} from '../lib/supabase';
import {
  getMyMembership,
  normalizeClientScope,
  normalizeClientScopeRev,
  type MyMembership,
} from '../store/workspace';
import { deriveFinancialAccess, type FinancialAccess } from '../lib/financialAccess';
import {
  computePermissionTransitions,
  derivePermission,
  isClientScoped,
  type PermissionAction,
  type PermissionCheck,
  type PermissionModule,
} from '../lib/permissions';
import { identifyWorkspaceUser, resetAnalytics } from '../lib/analytics';
import { setClientScopedForErrors } from '../lib/client-scope-errors';
import { clearPopupSession } from '../hooks/popupSession';
import { resetVidroLook } from '../lib/vidroLook';
import { clearStaffSessionRecord } from '../lib/hubStaffSession';
import {
  clearCrispSessionCache,
  readCrispSessionCache,
  writeCrispSessionCache,
} from '../lib/crispSession';
import { getConsent } from '../lib/consent';
import { setOpenAiAdsIdentity } from '../lib/openaiAdsLoader';
import { useConsent } from '../lib/useConsent';
import { syncAdsConsent, type AdsConsentSnapshot } from '../lib/adsConsentSync';
import { purgeSupportStorage } from '../lib/legacyStorage';
import { applyAccountLanguageFallback } from '../lib/signupMarket';
import { isNativeApp } from '../native/platform';
import { unregisterNativePush } from '../native/push';

/** Longest a logout waits on the push unregister RPC before signing out anyway. */
const NATIVE_PUSH_UNREGISTER_TIMEOUT_MS = 3_000;

interface Profile {
  id: string;
  nome: string;
  role: 'owner' | 'admin' | 'agent';
  conta_id: string;
  active_workspace_id?: string;
  /** Public URL or null. Written only by `set_member_photo`. */
  avatar_url?: string | null;
  [key: string]: unknown;
}

/**
 * Caches holding financial values, purged on live revocation (true -> false).
 *
 * Deliberately excludes `portfolioSummary`: that query is Instagram accounts,
 * top/worst posts and growth counters (services/analytics.ts) — no monetary
 * field. Purging it would refetch a large payload for nothing.
 */
export const FINANCIAL_QUERY_KEYS = [
  'cliente',
  'clientes',
  'membros',
  'transacoes',
  'contratos',
  'dashboardStats',
];

/**
 * Query-cache keys to purge (downgrade) or invalidate (upgrade) per module on
 * a live permission transition — the generalized, per-module counterpart of
 * FINANCIAL_QUERY_KEYS above, which stays module-specific to `financeiro` and
 * keeps covering the already-tested financial block untouched (see the
 * comment on its own purge in applyMembership below).
 *
 * Keys are the real first-array-element query keys used across the CRM
 * (verified with `grep -rn "queryKey: \['" apps/crm/src --include='*.ts*'`,
 * not the placeholder list from the original task brief, which included keys
 * that don't exist anywhere in the codebase — e.g. a literal `'workflow'` or
 * `'posts'` key. TanStack Query's removeQueries/invalidateQueries match by
 * exact positional equality of the leading key segments, so a key that is
 * merely a *substring* of a real one (`'workflow'` vs. the real
 * `'workflow-templates'`) never matches anything and would have been a
 * silent no-op purge.
 *
 * Deliberately NOT exhaustive down to every parameterized per-item key in the
 * app (e.g. every `workflow-posts-with-props` variant) — this is
 * defense-in-depth over an in-memory cache for a tab that never refetches on
 * its own, not the enforcement boundary (RLS + has_permission_for already
 * deny the underlying read). Covers each module's primary/list-level
 * queries, the same level of care FINANCIAL_QUERY_KEYS already applies to
 * `financeiro`.
 *
 * `aprovacoes` and `configuracoes` are intentionally `[]`: `aprovacoes` has
 * no CRM route mounted yet (see routePermissions.ts's own comment on the
 * same module) and `configuracoes` never holds module-scoped list data of
 * its own.
 */
export const MODULE_QUERY_KEYS: Record<PermissionModule, string[]> = {
  financeiro: ['transacoes', 'dashboardStats'],
  contratos: ['contratos'],
  clientes: ['cliente', 'clientes', 'clientePosts', 'clienteDatas'],
  equipe: ['membros', 'workspace-users', 'invites'],
  leads: ['leads'],
  entregas: [
    'workflows',
    'workflow-templates',
    'workflow-grid',
    'workflow-posts-with-props',
    'workflow-posts-counts',
    'active-posts',
    'scheduled-posts',
    'concluded-workflows',
    'concluded-summaries',
    'standalone-post',
    'post-approvals',
    'post-media',
    'post-preview',
    'post-targets',
    'board-platforms',
  ],
  calendario: ['calendar-deadlines', 'allClienteDatas', 'agenda-ocorrencias'],
  aprovacoes: [],
  arquivos: ['folder-contents', 'folder-tree', 'folder-info'],
  ideias: ['ideias', 'hub-ideias-all', 'ideia-images'],
  tarefas: ['tarefas', 'subtarefas', 'tarefa-tags'],
  analytics: [
    'portfolio-summary',
    'analytics-overview',
    'analytics-history',
    'analytics-posts',
    'analytics-times',
    'analytics-reports',
    'stories-analytics',
    'report-docs',
    'report-templates',
  ],
  automacoes: [
    'instagram-automations',
    'instagram-automations-count',
    'instagram-automation-sends',
    'ig-automation-ready-account',
    'automation-production-covers',
    'instagram-contacts',
    'instagram-contact-counts',
    'instagram-contacts-count',
  ],
  configuracoes: [],
};

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  role: 'owner' | 'admin' | 'agent';
  /**
   * Role from workspace_members for the ACTIVE workspace. Prefer this over
   * `role` for anything permission-bearing; `role` comes from profiles and goes
   * stale on workspace switch. `null` while unresolved.
   */
  workspaceRole: 'owner' | 'admin' | 'agent' | null;
  /**
   * Whether the membership lookup behind `workspaceRole` has actually
   * settled, and how: `true` means it ran to completion (whether or not it
   * found a row); `'error'` means it threw (network/RLS blip) without ever
   * determining membership one way or the other; `false` means it hasn't
   * run yet for the current identity. `workspaceRole === null` alone is
   * ambiguous between "removed from the workspace" and "could not
   * determine" — this disambiguates. Consumers should treat only
   * `workspaceRole === null && membershipResolved === true` as a genuine
   * "no longer a member".
   */
  membershipResolved: boolean | 'error';
  canSeeFinancials: FinancialAccess;
  /**
   * Permission check for the active workspace membership. `'unknown'` while
   * membership hasn't resolved yet (same tri-state reasoning as
   * `canSeeFinancials`) — mirrors `derivePermission` from `lib/permissions.ts`
   * 1:1, never re-implements the role/preset semantics here.
   */
  can: (module: PermissionModule, action?: PermissionAction) => PermissionCheck;
  /**
   * Full membership row for the active workspace, `null` while unresolved.
   * Read it through the helpers in `lib/permissions.ts` (e.g. `isClientScoped`),
   * never by poking at its fields directly.
   */
  membership: MyMembership | null;
  loading: boolean;
  refetchProfile: () => Promise<void>;
  /**
   * Applies fields the caller has just written to `profiles` (React state and the module cache
   * in lib/supabase.ts), synchronously and with no network call. Unlike `refetchProfile` it
   * never raises `loading` (which swaps ProtectedRoute for a skeleton and remounts the page),
   * and it cannot silently fall back to a stale cached profile on a failed fetch.
   */
  patchProfile: (patch: Partial<Profile>) => void;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [workspaceRole, setWorkspaceRole] = useState<'owner' | 'admin' | 'agent' | null>(null);
  const [membershipResolved, setMembershipResolved] = useState<boolean | 'error'>(false);
  const [canSeeFinancials, setCanSeeFinancials] = useState<FinancialAccess>('unknown');
  /**
   * Full membership row (role + can_see_financials + role_id + permissions)
   * for the active workspace. `workspaceRole`/`canSeeFinancials` above are
   * derived from this same source and reset together with it everywhere —
   * this is purely additive state powering `can()`, not a second source of
   * truth. `null` while unresolved, same as `workspaceRole`.
   */
  const [membership, setMembership] = useState<MyMembership | null>(null);
  // Lets plain store functions and event handlers read a bare 42501 as a client-scope
  // refusal (lib/client-scope-errors.ts) without access to this context.
  useEffect(() => {
    setClientScopedForErrors(isClientScoped(membership));
  }, [membership]);
  const [loading, setLoading] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const authGeneration = useRef(0);
  /**
   * Counts CRISP IDENTITY RESETS only. It is bumped at exactly three places: the user-change
   * branch of onAuthStateChange, signOut, and the consent-revoke effect (support consent
   * withdrawn). Each bump goes with a `['do', 'session:reset']` push for an OUTGOING identity.
   *
   * There are FIVE session:reset push sites in total: those three, the Session Continuity
   * rebind inside the identify effect, and the mid-download teardown in lib/crispLoader.ts.
   * The last two deliberately do NOT bump this counter. The rebind is a same-identity
   * self-correction (binding the widget to the current user's own token), not an identity
   * going away, so there is no in-flight response for a stale identity to fence off. Bumping
   * it there would make the effect's own post-await guard reject the very pushes the rebind is
   * about to make. The loader's teardown only runs after the consent-revoke effect above has
   * already bumped for that same revoke. Do not "fix" either into bumping.
   *
   * Deliberately NOT `authGeneration`, which the Crisp identify effect used to
   * compare against. `authGeneration` moves on EVERY onAuthStateChange event —
   * INITIAL_SESSION, TOKEN_REFRESHED, USER_UPDATED, SIGNED_IN — so a routine
   * token refresh landing inside the crisp-identity invoke window (likely at
   * app start, where the invoke can take seconds against a cold edge function)
   * made the post-await guard reject a perfectly valid push. The effect's deps
   * are [userId, user?.email], neither of which a refresh changes, so it never
   * re-ran and the user went UNIDENTIFIED in Crisp for the whole mount —
   * exactly the "suppress identification entirely, worse than the unsigned
   * fallback" outcome the invoke timeout exists to prevent. This ref fires
   * when, and only when, an identity reset actually happened.
   */
  const crispResetGeneration = useRef(0);
  const profileRequestId = useRef(0);
  const activeUserId = useRef<string | null>(null);
  const userId = user?.id;

  // Crisp only runs with the visitor's support consent (cookie-consent spec). Read reactively so
  // a grant through the dialog re-runs the identify effects below without a reload.
  const consent = useConsent();
  const supportConsent = consent?.support === true;
  const prevSupportConsent = useRef(supportConsent);

  // Mirrors the marketing consent into the server for the Conversions API sender. Effects never
  // run during SSR/prerender. Failures are swallowed inside syncAdsConsent and retried next run.
  const adsMarketing = consent?.marketing;
  const adsConsentDecided = consent !== null;
  const adsPrev = useRef<AdsConsentSnapshot | null>(null);
  useEffect(() => {
    // `user` is null until the session restore finishes: acting earlier would read a signed-in
    // visitor as signed out.
    if (!sessionReady) return;
    const snapshot = {
      userId: userId ?? null,
      marketing: adsConsentDecided ? consent?.marketing === true : null,
    };
    const prev = adsPrev.current;
    adsPrev.current = snapshot;
    void syncAdsConsent({
      userId: snapshot.userId,
      consent: adsConsentDecided ? consent : null,
      native: isNativeApp(),
      prev,
      rpc: async (granted, oppref, obref) => {
        const { error } = await supabase.rpc('set_ads_consent', {
          p_granted: granted,
          p_oppref: oppref,
          p_obref: obref,
        });
        if (error) throw error;
      },
    });
    // `consent` itself is read through the two primitives it is keyed on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionReady, userId, adsMarketing, adsConsentDecided]);

  // Revoke: mirror signOut's Crisp teardown, in the same order and for the same reason. The
  // generation bump comes first so a crisp-identity response already in flight can never
  // re-identify the reset session; the token/cache go next (crisp_session_v1 is Mesaas-owned,
  // so a leftover would make the `matches` check in the identify effect skip the rebind on a
  // later re-grant); only then the widget reset and hide. The widget script cannot be unloaded,
  // so this is best effort until the next reload, where consentEffects purges what is left.
  useEffect(() => {
    const revoked = prevSupportConsent.current && !supportConsent;
    prevSupportConsent.current = supportConsent;
    if (!revoked) return;
    crispResetGeneration.current += 1;
    window.CRISP_TOKEN_ID = null;
    clearCrispSessionCache();
    try {
      window.$crisp?.push(['do', 'session:reset']);
      window.$crisp?.push(['do', 'chat:hide']);
    } catch {
      // Never let a support-tooling nicety break auth.
    }
    purgeSupportStorage();
  }, [supportConsent]);

  // US signup opened on a device with no saved language (spec §5): pick English as soon as the
  // session's user is known, before the profile (and /workspace-setup, /comecar) can render. Once
  // per user id: getSession and the listener's INITIAL_SESSION both report the same user.
  const languageFallbackUserId = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const initialAuthGeneration = authGeneration.current;
    const applyLanguageFallbackOnce = (nextUser: User | null) => {
      if (!nextUser || languageFallbackUserId.current === nextUser.id) return;
      languageFallbackUserId.current = nextUser.id;
      applyAccountLanguageFallback(nextUser);
    };

    // Resolve only the session here. Profile hydration belongs to the user
    // effect below so every session transition has exactly one request owner.
    void supabase.auth.getSession().then(
      ({ data, error }) => {
        if (!active || authGeneration.current !== initialAuthGeneration) return;
        const sessionUser = data.session?.user ?? null;
        activeUserId.current = sessionUser?.id ?? null;
        // Signed-out cold start: a "Ver como cliente" record left behind has no owner. Only when
        // there is no error: a refresh that failed on the network resolves `session: null` WITH
        // an error and keeps the stored session (auth-js `__loadSession` / `_callRefreshToken`),
        // so the person is still signed in. With no error, a null session means no valid stored
        // session at all.
        if (!sessionUser && !error) clearStaffSessionRecord();
        applyLanguageFallbackOnce(sessionUser);
        setUser(sessionUser);
        setSessionReady(true);
      },
      () => {
        if (!active || authGeneration.current !== initialAuthGeneration) return;
        setUser(null);
        setSessionReady(true);
        setLoading(false);
      },
    );

    // Listen for auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      authGeneration.current += 1;

      const nextUser = session?.user ?? null;
      const nextUserId = nextUser?.id ?? null;
      // Any identity change — including A -> B with both non-null, e.g.
      // another tab signing in against shared storage — must reset every
      // per-user value below. Gating this on `!nextUser` alone left B
      // rendering with A's profile/canSeeFinancials/query cache until B's
      // membership resolved: a brief cross-account exposure. Match `signOut`
      // below (clearProfileCache, all four resets, queryClient.clear()).
      const previousUserId = activeUserId.current;
      const userChanged = previousUserId !== nextUserId;
      if (userChanged) profileRequestId.current += 1;
      // The Vidro attribute belongs to the outgoing user. An in-place change (another tab signing
      // in or out) never runs signOut(), and AppLayout re-seeds useVidro from the attribute, so drop
      // it here. Not on the first session (previousUserId null): that is the pre-paint's own user.
      if (userChanged && previousUserId !== null) resetVidroLook();
      // A "Ver como cliente" record belongs to the user who made it; keep only the new user's.
      if (userChanged) clearStaffSessionRecord(nextUserId ?? undefined);
      activeUserId.current = nextUserId;
      applyLanguageFallbackOnce(nextUser);
      setUser(nextUser);
      setSessionReady(true);
      if (userChanged) {
        clearProfileCache();
        setProfile(null);
        setWorkspaceRole(null);
        setCanSeeFinancials('unknown');
        setMembership(null);
        setMembershipResolved(false);
        // Without this, posthog-js keeps A's distinct_id: it never switches
        // identity on a second identify() call without an explicit reset()
        // first. Skipping this let B's events and person-properties land on
        // A's PostHog profile -- the same cross-account bleed the resets
        // above exist to close, one layer over. Mirrors `signOut` below.
        resetAnalytics();
        // Same shared-machine reasoning as resetAnalytics() above, but for
        // Crisp: without this, B's chat messages land on A's identified
        // Crisp contact (A's email/nickname), since Crisp persists the
        // identity in the browser until told otherwise. Guarded because a
        // support-tooling failure must never break an auth transition.
        //
        // Bumped immediately before the push, synchronously and outside the
        // try, so an in-flight crisp-identity response for the OUTGOING
        // identity can never land after this reset (see the identify effect).
        crispResetGeneration.current += 1;
        // Session Continuity: B must not inherit A's token binding either.
        // Immediately before the reset push is safe HERE (unlike signOut,
        // which has to clear before its await): this handler runs
        // synchronously start to finish.
        window.CRISP_TOKEN_ID = null;
        clearCrispSessionCache();
        try {
          window.$crisp?.push(['do', 'session:reset']);
        } catch {
          // Never let a support-tooling nicety break auth.
        }
        queryClient.clear();
        // Same shared-machine reasoning as resetAnalytics()/Crisp above: B
        // must not inherit A's popup shown/skipped/closed state
        // (sessionStorage, per-tab). Mirrors `signOut` below.
        clearPopupSession();
        // A non-null nextUser still has hydration ahead of it (the
        // profile-fetch effect below, keyed on userId, takes over `loading`
        // from here). Raising it back to true -- rather than leaving it at
        // whatever value A's completed hydration left it at -- closes the
        // window where a render sees `loading: false` with `profile: null`:
        // `role` falls back to 'agent' there (see the derivation below), and
        // consumers gating on `loading` (ProtectedRoute, ConfiguracaoLayout)
        // must not be allowed to act on that fallback before B's real role
        // resolves.
        if (nextUser) setLoading(true);
        else setLoading(false);
      }
    });

    return () => {
      active = false;
      authGeneration.current += 1;
      profileRequestId.current += 1;
      activeUserId.current = null;
      subscription.unsubscribe();
    };
    // queryClient is a stable module-level singleton (see App.tsx), so listing
    // it here satisfies exhaustive-deps without causing extra effect runs.
  }, [queryClient]);

  // Fetch profile whenever user changes
  useEffect(() => {
    if (!sessionReady) return;

    if (!userId) {
      profileRequestId.current += 1;
      setProfile(null);
      setWorkspaceRole(null);
      setMembershipResolved(false);
      setCanSeeFinancials('unknown');
      setMembership(null);
      setLoading(false);
      return;
    }

    let active = true;
    const requestId = ++profileRequestId.current;
    setLoading(true);

    void (async () => {
      try {
        const nextProfile = await getCurrentProfile(true);
        if (!active || profileRequestId.current !== requestId) return;

        setProfile(nextProfile as Profile | null);
        if (nextProfile) {
          // plan_id is null here on purpose: AuthContext resolves before entitlements load, and
          // blocking identify on a second request would delay every event behind it. Cohorting by
          // plan is a follow-up — enrich the `workspace` group where useEntitlements already has it.
          identifyWorkspaceUser(userId, {
            workspace_id: (nextProfile as Profile).conta_id,
            plan_id: null,
            role: (nextProfile as Profile).role,
          });
        }
        if (!active || profileRequestId.current !== requestId) return;

        // Joins the existing guarded hydration flow so `loading` covers it too.
        // On failure resolve to 'unknown', NEVER to a boolean.
        try {
          const membershipRow = await getMyMembership();
          if (!active || profileRequestId.current !== requestId) return;
          setWorkspaceRole(membershipRow?.role ?? null);
          setCanSeeFinancials(deriveFinancialAccess(membershipRow));
          setMembership(membershipRow);
          // The lookup ran to completion -- `membership === null` here means
          // it genuinely found no row, not that it failed. Either way this
          // is a real, resolved answer about membership.
          setMembershipResolved(true);
        } catch {
          if (!active || profileRequestId.current !== requestId) return;
          setWorkspaceRole(null);
          setCanSeeFinancials('unknown');
          setMembership(null);
          // The lookup THREW (network/RLS blip) -- membership was never
          // actually determined. Must stay distinguishable from a genuine
          // "no row found" (`true`, above) so callers don't tell a real
          // member they've been removed over a transient error.
          setMembershipResolved('error');
        }

        void healPendingInvite();
      } catch {
        if (active && profileRequestId.current === requestId) {
          setProfile(null);
          // getCurrentProfile() threw before the membership lookup ever ran
          // -- nothing about membership is known.
          setMembershipResolved('error');
        }
      } finally {
        if (active && profileRequestId.current === requestId) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [sessionReady, userId]);

  // Latest known display name, for the Session Continuity rebind inside the
  // identify effect below. That effect is keyed on [userId, user?.email] on
  // purpose (a name change must not re-invoke crisp-identity), so it cannot
  // read `profile?.nome` from its own closure without going stale: the
  // profile usually resolves AFTER the effect has started. A ref mirror gives
  // the rebind whatever name is known at push time, if any. Same
  // backstop-mirror pattern as canSeeFinancialsRef / membershipRef below.
  const profileNomeRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    profileNomeRef.current = profile?.nome;
  }, [profile?.nome]);

  // The ChatGPT ads pixel hashes the signed-in person's own email, phone, name and id onto its
  // conversion events (openaiAdsLoader). Plain values stay in memory there; null on sign-out.
  const profileTelefone = typeof profile?.telefone === 'string' ? profile.telefone : null;
  useEffect(() => {
    setOpenAiAdsIdentity(
      userId
        ? {
            email: user?.email ?? null,
            phone: profileTelefone,
            name: profile?.nome ?? null,
            externalId: userId,
          }
        : null,
    );
  }, [userId, user?.email, profile?.nome, profileTelefone]);

  // Crisp identification, split out from the profile-hydration effect above
  // on purpose: that effect is keyed on [sessionReady, userId] so an email or
  // name change alone never re-triggers the profile/membership fetch, but
  // Crisp still needs to learn about exactly those changes. Without its own
  // effect, a Supabase USER_UPDATED event (e.g. after an email change) would
  // update `user.email` in state while `userId` stays the same -- the
  // hydration effect wouldn't re-run, and Crisp would stay identified with
  // the stale email for the rest of the session.
  //
  // Crisp is loaded anonymously in index.html, so the inbox otherwise shows
  // no identity. Email + name only: client count is not available from any
  // existing hook, and the spec explicitly says not to build a data path for
  // it. Guarded because Crisp's script may not have loaded yet, and each push
  // gets its own try/catch so one throwing (e.g. Crisp rejecting an
  // unexpected value) can never suppress the other.
  //
  // Ordering vs. session:reset: reset is pushed synchronously -- inside the
  // onAuthStateChange handler for a user change, and inside signOut() --
  // while `userId` still holds the OUTGOING identity. The identify push below
  // is NOT synchronous: it awaits a network round trip to crisp-identity, so a
  // sign-out's synchronous reset can fire while a signing request started by
  // the JUST-reset session is still in flight. `active` alone does not close
  // that window: it is only cleared later, by React's passive-effect cleanup
  // once it commits the render for the new userId, which is strictly after the
  // in-flight response could already have resolved and pushed the outgoing
  // user's email into the freshly reset (anonymous, or next-user) session -- a
  // cross-customer attribution bug on a shared machine, exactly what
  // session:reset exists to prevent.
  //
  // The ordering IS resolved, by re-checking `crispResetGeneration` (captured
  // at effect start) after the await, in addition to `active`: that ref moves
  // synchronously, in the same turn as every session:reset push, so unlike
  // `active` it can never still read as "current" once a reset for this
  // identity has already happened.
  //
  // It is `crispResetGeneration` and NOT `authGeneration` on purpose. See that
  // ref's declaration: authGeneration counts every auth event, so a
  // TOKEN_REFRESHED arriving mid-invoke made this guard drop a valid push and,
  // because the deps below do not change on a refresh, left the user
  // unidentified in Crisp for the entire mount.
  //
  // Consent: this effect is inert without support consent (no crisp-identity invoke, no pushes,
  // no cache writes) and re-runs on a grant. The post-await getConsent() check covers a revoke
  // that lands mid-flight in addition to the generation guard.
  useEffect(() => {
    if (!userId || !supportConsent) return;
    let active = true;
    const initialCrispResetGeneration = crispResetGeneration.current;

    (async () => {
      if (!user?.email) return;
      let signature: string | undefined;
      let crispToken: string | undefined;
      try {
        // Explicit timeout: browser fetch has no default one, and
        // functions-js resolves rather than throws on genuine errors -- but
        // a HANG is neither. Without a bound, a stalled edge function would
        // suppress identification indefinitely (user:email never pushed at
        // all), which is worse than the unsigned fallback this catch block
        // exists for. This repo has been bitten before by unbounded I/O in
        // state-setting handlers (R2 presign) -- same fix here.
        const { data } = await supabase.functions.invoke('crisp-identity', { timeout: 5000 });
        const payload = data as { signature?: string; crispToken?: unknown } | null;
        signature = payload?.signature;
        // Absent whenever the function's best-effort upsert failed (or on
        // any transport failure). Treated below as "nothing to reconcile",
        // never as a signal to tear an existing binding down.
        crispToken =
          typeof payload?.crispToken === 'string' && payload.crispToken
            ? payload.crispToken
            : undefined;
      } catch {
        // Signing is best-effort. A failure means the session shows as
        // Unverified in the inbox, which is the pre-existing behaviour and is
        // strictly better than blocking support access entirely.
      }
      // Both checks matter: `active` closes the ordinary effect-re-run/
      // unmount race, `crispResetGeneration` closes the session:reset race
      // (see the comment above this effect) that `active` cannot, because it
      // is only cleared asynchronously by React's own cleanup.
      if (
        !active ||
        crispResetGeneration.current !== initialCrispResetGeneration ||
        getConsent()?.support !== true
      ) {
        return;
      }

      // Session Continuity reconciliation. Placed AFTER the guard above on
      // purpose: a write before it could let a response for an already
      // signed-out identity bind the NEXT person on a shared machine to the
      // outgoing user's token, and that binding persists across reloads.
      //
      //   token absent  -> nothing continuity-related happens (not a
      //                    mismatch, not a clear); the identity push below
      //                    proceeds exactly as before.
      //   token matches the cached { userId, token } for THIS user
      //                 -> no-op: Crisp's own cookie already resumes the
      //                    bound session across reloads (verified against
      //                    the production widget).
      //   otherwise     -> live rebind: set CRISP_TOKEN_ID, reset so the
      //                    widget re-reads it, re-establish identity on the
      //                    fresh session below, then record the pair.
      //
      // The rebind's session:reset deliberately does NOT bump
      // crispResetGeneration; see that ref's declaration.
      let reboundTo: string | null = null;
      if (crispToken) {
        const cached = readCrispSessionCache();
        const matches = cached !== null && cached.userId === userId && cached.token === crispToken;
        if (!matches) {
          reboundTo = crispToken;
          window.CRISP_TOKEN_ID = crispToken;
          try {
            window.$crisp?.push(['do', 'session:reset']);
          } catch {
            // Never let a support-tooling nicety break auth.
          }
        }
      }

      try {
        // Second element is the identity signature. Crisp marks the session
        // Verified only when it validates; unsigned sessions still work.
        window.$crisp?.push(
          signature
            ? ['set', 'user:email', [user.email, signature]]
            : ['set', 'user:email', [user.email]],
        );
      } catch {
        // Never let a support-tooling nicety break auth.
      }

      if (reboundTo) {
        // A reset starts a fresh local session that has forgotten every trait
        // set on the prior one. user:email was just re-pushed above; the
        // nickname has to be re-established here too, because the separate
        // nickname effect is keyed on [userId, profile?.nome], which a rebind
        // alone never changes, so it would not re-fire on its own.
        const nome = profileNomeRef.current;
        if (nome) {
          try {
            window.$crisp?.push(['set', 'user:nickname', [nome]]);
          } catch {
            // Never let a support-tooling nicety break auth.
          }
        }
        writeCrispSessionCache(userId, reboundTo);
      }
    })();

    return () => {
      active = false;
    };
  }, [userId, user?.email, supportConsent]);

  useEffect(() => {
    if (!userId || !supportConsent) return;
    if (profile?.nome) {
      try {
        window.$crisp?.push(['set', 'user:nickname', [profile.nome]]);
      } catch {
        // Never let a support-tooling nicety break auth.
      }
    }
  }, [userId, profile?.nome, supportConsent]);

  // Backstop mirror: keeps the ref in sync with every OTHER setCanSeeFinancials
  // call site (the userChanged reset, both branches of the hydration effect,
  // and signOut) that sets React state directly and never goes through
  // applyMembership below, so nothing else can update the ref for it.
  // applyMembership itself assigns the ref synchronously and reads it back
  // BEFORE this effect gets a chance to run -- see its comment -- so this
  // passive effect must not be the only writer, or a hydration/sign-out write
  // in between two applyMembership calls would leave the ref one step behind
  // rendered state, and a later real transition would compare against that
  // stale value and wrongly look like a no-op.
  const canSeeFinancialsRef = useRef<FinancialAccess>('unknown');
  useEffect(() => {
    canSeeFinancialsRef.current = canSeeFinancials;
  }, [canSeeFinancials]);

  // Same backstop-mirror pattern as canSeeFinancialsRef immediately above,
  // for the same reason: applyMembership below (the realtime handler) needs
  // to compare the INCOMING payload's role_id against the membership this
  // context already has, and it needs that comparison to be correct even
  // when two applyMembership calls land in the same commit (no render, and
  // so no chance for this passive effect to run, in between them) -- see
  // applyMembership's own comment for exactly that race. Every other
  // setMembership call site (the userChanged reset, both branches of the
  // hydration effect, fetchProfile's no-session reset, and signOut) sets
  // React state directly and never goes through applyMembership, so nothing
  // else keeps this ref current for those -- this passive effect is what
  // catches up on the next render.
  const membershipRef = useRef<MyMembership | null>(null);
  useEffect(() => {
    membershipRef.current = membership;
  }, [membership]);

  // Live revocation.
  //
  // Severity, stated precisely: this is a correctness/UX concern, not a
  // disclosure boundary. After Migration B the database denies the read
  // regardless of what this client believes, so a stale cache cannot survive
  // a refetch and no new financial data can be obtained either way. This
  // effect is defence-in-depth over values already sitting in memory (query
  // cache, open dialogs) for a tab that never refetches on its own — it must
  // never be described or relied upon as the enforcement boundary.
  //
  // Keyed on [userId, profile?.conta_id] rather than [sessionReady, userId]
  // (the hydration effect above): that effect never re-runs on a workspace
  // switch, which is safe today only because the sole switch path
  // (Sidebar.tsx) does a full window.location.reload(). Keying here on the
  // workspace id too means this subscription still re-points itself at the
  // new workspace if that assumption ever changes.
  useEffect(() => {
    const workspaceId = profile?.conta_id;
    if (!userId || !workspaceId) return;

    // Ordering + teardown guard for every getMyMembership() round trip this
    // effect instance starts (the channel's role_id-transition refetch below
    // AND the 60s poll). Bumped before each such call, and the value at call
    // time is captured by fetchAndApplyMembership()'s closure; its `.then`
    // only calls applyMembership if the captured value still matches when
    // the request resolves. Closes two races neither getMyMembership() nor
    // applyMembership() can see on their own:
    //  1. Ordering: two refetches can be in flight at once (e.g. a role_id
    //     transition immediately followed by another one, or a channel
    //     refetch racing the 60s poll) and resolve out of order over the
    //     network — without this, an OLDER response landing AFTER a NEWER
    //     one would silently overwrite the correct, more recent state with
    //     stale data.
    //  2. Teardown: bumped again in this effect's own cleanup below, so a
    //     refetch still in flight when the effect tears down (workspace
    //     switch, sign-out, unmount) can never reach applyMembership
    //     afterwards. Without this, a late resolution to `null` (e.g. the
    //     user was already removed from the OLD workspace right as they
    //     switched away from it) would fake a "genuinely removed" state for
    //     whatever identity/workspace the NEXT effect run is now tracking.
    // A plain closure-scoped counter, not a component-level useRef: its
    // lifetime is exactly this effect instance's, same as `channel`/`poll`
    // below, so it needs no separate reset logic — a fresh one is created,
    // and the old one stops mattering, every time this effect re-runs.
    let membershipFetchSeq = 0;

    const applyMembership = (next: MyMembership | null) => {
      // Captured before ANY state/ref mutation below (including
      // `membershipRef.current = next` a few lines down) — feeds the
      // generalized per-module purge at the bottom of this function via
      // computePermissionTransitions(previousMembership, next). Same
      // read-before-overwrite discipline as `canSeeFinancialsRef` below, and
      // for the identical reason: two applyMembership calls can land
      // back-to-back with no render in between (see that block's comment),
      // so this must be the last value THIS handler itself applied, never a
      // lagging render-committed one.
      const previousMembership = membershipRef.current;

      setWorkspaceRole(next?.role ?? null);
      // Both callers of applyMembership (the realtime UPDATE payload and the
      // poll's getMyMembership() result) only ever invoke it with a genuine,
      // resolved answer -- the poll's own `.catch(() => {})` below swallows
      // lookup errors before they would reach here. So every call is a real
      // resolution, whether membership is present or (`next === null`) gone.
      setMembershipResolved(true);
      // Same derivation as hydration — never re-implement the role semantics
      // here. Two copies drift; this bug already shipped once on this branch
      // (a raw can_see_financials assignment gave agents access and denied
      // restricted owners). `next === null` — membership row gone, which is
      // exactly what a deletion resolves to via getMyMembership() — derives
      // to 'unknown' here too: it masks financial values and fails the route
      // guard neutral instead of keeping a stale role/grant alive.
      const nowAllowed = deriveFinancialAccess(next);
      setCanSeeFinancials(nowAllowed);
      setMembership(next);
      // Mirrors canSeeFinancialsRef's own synchronous assignment just below —
      // the channel handler's role_id comparison (see its comment) needs
      // membershipRef.current to already reflect THIS call, not last render's
      // value, the moment the next payload arrives.
      membershipRef.current = next;

      // Read the ref BEFORE overwriting it, then overwrite it synchronously
      // (not via the passive mirror effect above). The ref must lead the
      // render, never lag it: setCanSeeFinancials above only takes effect on
      // the next render, and the mirror effect that copies it into the ref
      // runs even later, after React flushes. Two applyMembership calls can
      // land back-to-back with no render in between (e.g. a live grant event
      // immediately followed by a live revoke event) — with a lagging ref,
      // BOTH calls would read the same pre-render value, so a grant
      // (false -> true) and the revoke right behind it (true -> false) both
      // compare against the original `false` and the revoke looks like a
      // no-op (false !== false), silently skipping its purge while the
      // grant's in-flight refetch goes on to repopulate the cache with
      // authorised data after access was already revoked. Assigning here
      // makes `previous` the last value this handler itself applied, so the
      // second call always sees what the first one just set.
      const previous = canSeeFinancialsRef.current;
      canSeeFinancialsRef.current = nowAllowed;

      // Purge on ANY transition INTO a non-authorised state, not only a
      // transition FROM a definitely-granted one. A `wasAllowed` boolean
      // (`ref === true`) cannot see this: hydration starts the ref at
      // 'unknown', so a restricted admin's very first resolution is
      // `'unknown' -> false` — `wasAllowed` is `false` going in, so the old
      // `wasAllowed && nowAllowed !== true` check never fires for it, even
      // though that is exactly the transition that must purge (a prior fetch
      // could already have populated the cache with real rows while access
      // was still unresolved). Comparing the ref's actual value instead of
      // collapsing it to a boolean catches that case too, while `previous !==
      // nowAllowed` still skips a same-state repeat from the 60s poll
      // (e.g. false -> false), which is not a transition and must not
      // re-purge or re-trigger a refetch storm every tick.
      if (previous !== nowAllowed) {
        // Revocation (transition INTO a non-authorised state): the cache may
        // hold real, unmasked values from before access was lost, so it must
        // be wiped outright — merely invalidating could still serve a stale
        // authorised value to someone who just lost access before the
        // refetch lands. No follow-up refetchQueries() call is needed (or
        // even useful) here: removeQueries() deletes the query from the
        // QueryCache's map outright, so a refetchQueries() call made right
        // after — scoped or not — finds nothing left to match and is a
        // no-op for these keys (verified against @tanstack/query-core
        // 5.91.0's source: removeQueries -> queryCache.remove() ->
        // #queries.delete(queryHash), then refetchQueries -> findAll() reads
        // that same now-empty map). What actually clears a currently-
        // mounted observer's stale render is TanStack Query's own
        // optimistic-result rebuild the next time it re-renders
        // (getOptimisticResult -> queryCache.build(), which recreates the
        // query with empty state since it's gone from the cache) — and the
        // setCanSeeFinancials() call above already forces that re-render for
        // every component gating financial data on `canSeeFinancials`.
        //
        // Grant (transition TO true): the cached rows came from the masking
        // views (clientes_v / membros_v) with financial columns NULLed, so
        // nothing sensitive leaks by keeping them a moment longer. Only
        // invalidate — removeQueries here would blank the UI (Clientes/
        // Equipe rows disappearing) until the refetch lands, a worse
        // experience than briefly showing masked values. No separate
        // refetchQueries() call is needed either: invalidateQueries()
        // defaults to refetchType: 'active', so it already refetches each
        // key's active queries on its own. An additional unscoped
        // refetchQueries({ type: 'active' }) would only cancel and restart
        // that just-started refetch, and — being unfiltered — also blast
        // every other unrelated active query on the page (workflows,
        // integrations, Instagram, …) on every grant.
        for (const key of FINANCIAL_QUERY_KEYS) {
          if (nowAllowed !== true) {
            queryClient.removeQueries({ queryKey: [key] });
          } else {
            queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
      }

      // Generalized, per-module counterpart of the financial-only block just
      // above — that block stays exactly as-is (it purges a broader,
      // hand-picked key set for a subtly different signal: financial columns
      // masked INSIDE clientes/membros rows, not just standalone
      // financeiro/contratos data) and keeps covering the scenarios already
      // tested for it. This one is additive: it fires for EVERY
      // PermissionModule, financeiro/contratos included, so a transition on
      // ANY module (not only the financial one) purges or invalidates that
      // module's own query-cache keys too. Running both for financeiro/
      // contratos is intentional and harmless — removeQueries/
      // invalidateQueries are idempotent for a key with no matching queries.
      //
      // Uses `previousMembership`, captured at the very top of this function
      // BEFORE `membershipRef.current` was overwritten a few lines up — the
      // exact same back-to-back-calls-in-one-commit race the ref reads above
      // exist to close (see this function's opening comment).
      const { downgraded, upgraded } = computePermissionTransitions(previousMembership, next);
      for (const module of downgraded) {
        for (const key of MODULE_QUERY_KEYS[module]) {
          queryClient.removeQueries({ queryKey: [key] });
        }
      }
      for (const module of upgraded) {
        for (const key of MODULE_QUERY_KEYS[module]) {
          queryClient.invalidateQueries({ queryKey: [key] });
        }
      }
    };

    // Shared by both getMyMembership() call sites below (the channel's
    // role_id-transition refetch and the 60s poll) so the ordering/teardown
    // guard above is implemented exactly once, not duplicated and liable to
    // drift between the two.
    const fetchAndApplyMembership = () => {
      const seq = ++membershipFetchSeq;
      void getMyMembership()
        .then((next) => {
          // Stale (superseded by a later fetch) or this effect instance has
          // already torn down (see the cleanup below) — either way, dropping
          // silently is correct: a fresher call already applied the current
          // truth, or there is no current subscription left to apply it to.
          if (seq !== membershipFetchSeq) return;
          applyMembership(next);
        })
        .catch(() => {});
    };

    // wm_select_same_workspace (migration 20260612120000) lets this user read
    // their membership row in EVERY workspace they belong to, not just the
    // active one, so a `user_id=eq.<uid>` filter alone lets Realtime deliver
    // UPDATEs from other workspaces too. Without the workspace_id guard below,
    // a row from a different workspace would overwrite workspaceRole/
    // canSeeFinancials for the active one — a spurious revocation or grant.
    //
    // Migration A adds workspace_members to the realtime publication under
    // the DEFAULT replica identity, so DELETE events carry only the primary
    // key. A filter on user_id=eq.<uid> matches no DELETE payload, so being
    // removed from the workspace entirely would look "subscribed and
    // healthy" while silently going unnoticed. Subscribe to UPDATE only (it
    // carries the full new row) — the bounded poll below is what actually
    // covers deletion (see its comment for how).
    // Do NOT add REPLICA IDENTITY FULL to make DELETE usable here: that
    // costs write amplification on every update to this table and is a
    // deliberate trade to leave for later, not to slip in.
    const channel = supabase
      .channel(`wm:${userId}:${workspaceId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'workspace_members',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as {
            workspace_id?: string;
            role?: string;
            can_see_financials?: boolean;
            role_id?: string | null;
            client_scope?: unknown;
            client_scope_rev?: unknown;
          };
          if (row.workspace_id !== workspaceId) return;
          // The realtime UPDATE payload is the raw workspace_members row — it
          // never carries the joined workspace_roles.permissions the way
          // getMyMembership() does. Applying it directly is only correct for
          // a member whose custom-role assignment did NOT just change
          // (role_id null before and after, the plain legacy path). A row
          // that now points at a custom role, or that just stopped pointing
          // at one, needs the full embed to know its `permissions` — re-fetch
          // through getMyMembership() rather than guess at that here.
          //
          // Acesso por cliente: the payload carries client_scope and
          // client_scope_rev but NEVER the assignment list (it lives in
          // workspace_member_clientes, which has no channel here; the server
          // bumps client_scope_rev on every scope/list change precisely so
          // this channel fires). Any scope or rev change refetches through
          // getMyMembership() for the new list, and the resulting
          // computePermissionTransitions purges the client-dependent caches.
          // Compared NORMALIZED: a pre-migration row has no such keys, which
          // must read as 'todos'/0 (what getMyMembership() resolved), not as
          // a change on every can_see_financials edit.
          const current = membershipRef.current;
          const scopeChanged =
            normalizeClientScope(row.client_scope) !== (current?.client_scope ?? 'todos') ||
            normalizeClientScopeRev(row.client_scope_rev) !== (current?.client_scope_rev ?? 0);
          if (scopeChanged || row.role_id != null || row.role_id !== (current?.role_id ?? null)) {
            fetchAndApplyMembership();
          } else {
            // Bump the shared seq FIRST: this direct apply never goes through
            // fetchAndApplyMembership(), so without this an OLDER refetch the
            // wr: channel (or the 60s poll) already had in flight would still
            // see its captured `seq === membershipFetchSeq` when it resolves
            // afterwards, and overwrite this newer, already-applied raw row
            // with its stale result.
            membershipFetchSeq += 1;
            // Scope and rev are unchanged (checked above), so the current
            // assignment list is still the truth: carry it forward instead of
            // letting `cliente_ids: undefined` reach the transition check.
            applyMembership({
              ...row,
              role_id: null,
              permissions: null,
              client_scope: current?.client_scope ?? 'todos',
              client_scope_rev: current?.client_scope_rev ?? 0,
              cliente_ids: current?.cliente_ids ?? [],
            } as MyMembership);
          }
        },
      )
      .subscribe();

    // Companion subscription: an owner/admin editing a CUSTOM ROLE's
    // `permissions` (Configurações → Papéis) changes what every member
    // assigned to that role can do, but writes NO row in workspace_members —
    // the channel above, filtered on `workspace_members`, never fires for it.
    // Without this, a role edit would sit invisible until the 60s poll (the
    // one below) happens to catch it.
    //
    // Filtered on `conta_id=eq.${workspaceId}` (not the edited role's id,
    // which this client doesn't know ahead of time) — any role edit in the
    // workspace triggers a refetch. Routed through fetchAndApplyMembership(),
    // never applied directly from the payload: this table's row IS
    // `workspace_roles`, not this member's `workspace_members` row, so there
    // is no "raw row" to apply here even for the plain case — only
    // getMyMembership()'s embed can say whether THIS member's `role_id`
    // actually points at the role that just changed. An edit to a role this
    // member does NOT hold produces a harmless refetch that resolves to the
    // same membership (computePermissionTransitions sees no transition,
    // financeiro's own ref comparison sees no change either) — the seq guard
    // above (shared with the wm: channel and the poll) still applies here, so
    // an in-flight refetch from this channel can never race the others out of
    // order or survive this effect's teardown.
    const rolesChannel = supabase
      .channel(`wr:${userId}:${workspaceId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'workspace_roles',
          filter: `conta_id=eq.${workspaceId}`,
        },
        () => {
          fetchAndApplyMembership();
        },
      )
      .subscribe();

    // Bounded polling fallback. Refetch-on-focus alone is insufficient: focus
    // events never fire for a tab that stays foregrounded, which is precisely
    // the indefinite-cache case this exists to address. It is also the only
    // path that covers revocation-by-deletion: getMyMembership() resolves to
    // `null` once the row is gone (filtered by both user_id AND workspace_id,
    // so it is immune to the cross-workspace bleed above), and applyMembership
    // now lets that `null` flow through instead of early-returning — see its
    // comment for what that derives to.
    const poll = setInterval(() => {
      fetchAndApplyMembership();
    }, 60_000);

    return () => {
      // Bumped BEFORE clearInterval/removeChannel below, not after: it only
      // needs to happen before this closure is torn down, and doing it first
      // makes the invalidation unconditional on cleanup even if a future
      // edit made either of the lines below throw. Any getMyMembership()
      // call fetchAndApplyMembership() started that is still in flight now
      // has a `seq` that can never match `membershipFetchSeq` again, so its
      // `.then` drops the result instead of calling applyMembership() after
      // this effect (and whatever workspace/identity it was tracking) is
      // gone.
      membershipFetchSeq += 1;
      clearInterval(poll);
      void supabase.removeChannel(channel);
      void supabase.removeChannel(rolesChannel);
    };
  }, [userId, profile?.conta_id, queryClient]);

  const fetchProfile = async () => {
    if (!sessionReady || !user) {
      profileRequestId.current += 1;
      setProfile(null);
      setWorkspaceRole(null);
      setMembershipResolved(false);
      setCanSeeFinancials('unknown');
      // Mirrors workspaceRole/canSeeFinancials above -- this is a 5th
      // no-session reset site beyond the four the rest of this file's
      // comments call out (userChanged, the hydration effect's own
      // no-userId branch, its getMyMembership() catch, and signOut).
      // Leaving it out would let a stale membership answer survive a
      // refetchProfile() call made with no active session, so `can()`
      // and canSeeFinancials/workspaceRole could disagree about whether
      // the caller has ANY membership at all.
      setMembership(null);
      setLoading(false);
      return;
    }

    const requestId = ++profileRequestId.current;
    setLoading(true);
    try {
      const nextProfile = await getCurrentProfile(true);
      if (profileRequestId.current !== requestId) return;

      setProfile(nextProfile as Profile | null);
    } catch {
      if (profileRequestId.current === requestId) setProfile(null);
    } finally {
      if (profileRequestId.current === requestId) setLoading(false);
    }
  };

  const patchProfile = useCallback((patch: Partial<Profile>) => {
    patchCachedProfile(patch);
    setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const role: 'owner' | 'admin' | 'agent' =
    (profile?.role as 'owner' | 'admin' | 'agent') ?? 'agent';

  const signOut = async () => {
    authGeneration.current += 1;
    // Paired with the `['do', 'session:reset']` push a few lines below, but
    // bumped HERE, before the first await: an in-flight crisp-identity
    // response for the outgoing user can resolve during `await
    // supabaseSignOut()`, so the counter has to have moved already for the
    // identify effect's post-await guard to see it. Same reasoning as
    // authGeneration on the line above.
    crispResetGeneration.current += 1;
    // Session Continuity teardown, synchronously and BEFORE the await below
    // -- including the reset push ITSELF, not just the local clears (an
    // earlier revision of this code left the push after the await, matching
    // this file's older, pre-existing placement for the identity-verification
    // reset -- an external review caught that this doesn't go far enough: if
    // `supabaseSignOut()` rejects or hangs, nothing after it ever runs, so a
    // push placed there would leave Crisp's own cookie-persisted session
    // bound to the outgoing user's token AND identified email indefinitely,
    // and the next person on a shared machine would see it, unhidden, on
    // /login). Moving the push earlier costs nothing: worst case on a
    // signOut() failure is an unnecessary reset while still logged in, which
    // self-heals the next time this effect re-runs. Guarded because a
    // support-tooling failure must never break sign-out, a security-relevant
    // path.
    window.CRISP_TOKEN_ID = null;
    clearCrispSessionCache();
    try {
      window.$crisp?.push(['do', 'session:reset']);
    } catch {
      // Never let a support-tooling nicety break auth.
    }
    profileRequestId.current += 1;
    // iOS app: detach this phone from the user while the session still exists (the RPC
    // runs as the user), so their notifications stop reaching it. Bounded: a slow or
    // failed unregister must never keep anyone signed in. If it does not finish, the
    // token stays in the Keychain and the next login on this phone moves it anyway.
    if (isNativeApp()) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.resolve()
          .then(unregisterNativePush)
          .catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, NATIVE_PUSH_UNREGISTER_TIMEOUT_MS);
        }),
      ]);
      clearTimeout(timer);
    }
    await supabaseSignOut();
    clearStaffSessionRecord();
    // Prevent the next user on a shared machine from being merged into this identity.
    resetAnalytics();
    clearProfileCache();
    activeUserId.current = null;
    setUser(null);
    setSessionReady(true);
    setProfile(null);
    setWorkspaceRole(null);
    setMembershipResolved(false);
    setCanSeeFinancials('unknown');
    setMembership(null);
    setLoading(false);
    // Drop all cached per-user data (entitlements, notifications, …) so the next
    // account that logs in never sees the previous user's plan/limits.
    queryClient.clear();
    // Same shared-machine reasoning: the next user in this tab must not inherit
    // this user's popup shown/skipped/closed state (sessionStorage, per-tab).
    clearPopupSession();
  };

  const can = useCallback(
    (module: PermissionModule, action: PermissionAction = 'ver') =>
      derivePermission(membership, module, action),
    [membership],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role,
        workspaceRole,
        membershipResolved,
        canSeeFinancials,
        can,
        membership,
        loading,
        refetchProfile: fetchProfile,
        patchProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
