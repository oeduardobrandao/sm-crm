// =============================================
// Mesaas - Supabase Client
// =============================================
import { createClient } from '@supabase/supabase-js';
import { resetVidroLook } from './vidroLook';
import { isNativeApp } from '../native/platform';
import { getMesaasNative } from '../native/mesaasNative';
import { createNativeAuthStorage } from '../native/authStorage';
import type { StoredAcquisition } from './acquisition';
import type { SignupAds } from './openaiAdsLoader';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('Missing Supabase environment variables. Check your .env file.');
}

// Inside the iOS app the session lives in the Keychain (native/authStorage.ts); the web
// keeps supabase-js's default localStorage. isNativeApp() is false in the SSR prerender
// (no window), so window.localStorage is only read on the native branch.
export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  isNativeApp()
    ? { auth: { storage: createNativeAuthStorage(getMesaasNative, window.localStorage) } }
    : undefined,
);

// ---- Auth State ----
let cachedProfile: any = null;

export function clearProfileCache() {
  cachedProfile = null;
}

/**
 * Synchronous accessor for the already-cached profile, or null if nothing has
 * been fetched yet. Never triggers a network call — for call sites outside
 * React's tree (e.g. the global MutationCache onError) that cannot await
 * getCurrentProfile() and cannot use AuthContext.
 */
export function getCachedProfile() {
  return cachedProfile;
}

/**
 * Merges already-saved fields into the cached profile, with no network call. A no-op while
 * nothing is cached. Called through AuthContext's `patchProfile`, which keeps this cache and
 * the React state in step after a write the caller just confirmed.
 */
export function patchCachedProfile(patch: Record<string, unknown>): void {
  if (cachedProfile) cachedProfile = { ...cachedProfile, ...patch };
}

/**
 * Returns the current authenticated user.
 * Uses getSession() directly — zero dependency on event callbacks.
 */
export async function getCurrentUser() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.warn('getSession error:', error);
    return null;
  }
  return data.session?.user || null;
}

/**
 * Returns the user's profile from the profiles table. Cached until force=true.
 */
export async function getCurrentProfile(force = false) {
  if (cachedProfile && !force) return cachedProfile;

  try {
    const user = await getCurrentUser();
    if (!user) return null;

    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).single();

    if (error) throw error;
    cachedProfile = data;
    return data;
  } catch (e) {
    console.warn('getCurrentProfile error:', e);
    // A forced refetch (e.g. getContaId() guarding against a stale
    // conta_id) that hits a transient network blip must not turn into a
    // hard failure when a perfectly usable profile is already cached —
    // fall back to it rather than reporting "not authenticated".
    if (force && cachedProfile) return cachedProfile;
    return null;
  }
}

/**
 * Updates the sidebar avatar and name from the profile.
 */
export function updateSidebarUI(profile: any) {
  if (!profile?.nome) return;
  const initials = profile.nome
    .split(' ')
    .map((w: string) => w?.charAt(0) || '')
    .join('')
    .substring(0, 2)
    .toUpperCase();

  // Desktop sidebar
  const avatarEl = document.querySelector('.sidebar .avatar');
  const nameEl = document.querySelector('.sidebar .user-name');
  if (avatarEl) avatarEl.textContent = initials;
  if (nameEl) nameEl.textContent = profile.nome;

  // Mobile profile in "More" sheet
  const mobileAvatar = document.getElementById('mobile-avatar');
  const mobileName = document.getElementById('mobile-user-name');
  if (mobileAvatar) mobileAvatar.textContent = initials;
  if (mobileName) mobileName.textContent = profile.nome;

  // Populate workspace switcher (async, fire-and-forget)
  populateWorkspaceSwitcher(profile.active_workspace_id || profile.conta_id);
}

async function populateWorkspaceSwitcher(activeWorkspaceId: string | null) {
  const switcherEl = document.getElementById('workspace-switcher');
  const listEl = document.getElementById('workspace-list');
  if (!switcherEl || !listEl) return;

  try {
    const user = await getCurrentUser();
    if (!user) return;

    const { data, error } = await supabase
      .from('workspace_members')
      .select('workspace_id, role, workspaces!inner(id, name)')
      .eq('user_id', user.id);

    if (error || !data || data.length <= 1) {
      // Single workspace or error — hide switcher
      switcherEl.style.display = 'none';
      return;
    }

    switcherEl.style.display = '';
    listEl.textContent = ''; // Clear safely

    data.forEach((m: any) => {
      const btn = document.createElement('button');
      btn.className = 'user-dropdown-item';
      btn.style.cssText =
        'width: 100%; border: none; background: transparent; text-align: left; font-family: inherit; font-size: inherit; cursor: pointer; display: flex; align-items: center; gap: 0.5rem;';
      const isActive = m.workspaces.id === activeWorkspaceId;
      if (isActive) {
        btn.style.fontWeight = '600';
        btn.style.color = 'var(--primary-color)';
      }

      const icon = document.createElement('i');
      icon.className = isActive ? 'ph ph-check-circle' : 'ph ph-circle';
      btn.appendChild(icon);

      const span = document.createElement('span');
      span.textContent = m.workspaces.name || 'Workspace';
      btn.appendChild(span);

      if (!isActive) {
        btn.addEventListener('click', async () => {
          try {
            const { error: switchErr } = await supabase.rpc('switch_workspace', {
              p_workspace: m.workspaces.id,
            });
            if (switchErr) throw switchErr;
            cachedProfile = null;
            window.location.reload();
          } catch (e) {
            console.error('Workspace switch error:', e);
          }
        });
      }

      listEl.appendChild(btn);
    });
  } catch (e) {
    console.error('populateWorkspaceSwitcher error:', e);
    switcherEl.style.display = 'none';
  }
}

const INVITE_HEAL_KEY = 'mesaas_invite_heal';

export async function healPendingInvite() {
  if (sessionStorage.getItem(INVITE_HEAL_KEY)) return;

  try {
    const user = await getCurrentUser();
    if (!user?.email) return;
    const profile = await getCurrentProfile();
    if (!profile?.conta_id) return;
    // Only heal users who actually completed onboarding (set a password).
    // A confirmed-but-passwordless invitee who merely opened an invite/recovery
    // link has a session but no password — they must NOT be auto-added to the
    // workspace (and must not be marked onboarded by accept-invite).
    if (!profile.onboarding_complete) return;

    const { data: membership } = await supabase
      .from('workspace_members')
      .select('id')
      .eq('user_id', user.id)
      .eq('workspace_id', profile.conta_id)
      .maybeSingle();

    if (membership) {
      // Already a member — nothing to heal. Mark done so we don't re-check
      // every load this session.
      sessionStorage.setItem(INVITE_HEAL_KEY, '1');
      return;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) return;

    const res = await fetch(`${SUPABASE_URL}/functions/v1/manage-workspace-user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ action: 'accept-invite' }),
    });

    // Only mark healed when the server actually accepted it. A transient
    // failure leaves the guard unset so the next load retries, instead of
    // permanently giving up membership after a single failed attempt.
    if (res.ok) {
      sessionStorage.setItem(INVITE_HEAL_KEY, '1');
      cachedProfile = null;
    }
  } catch {
    /* best-effort; will retry on the next load */
  }
}

export async function signIn(email: string, password: string) {
  cachedProfile = null; // clear cache on new login
  return supabase.auth.signInWithPassword({ email, password });
}

export async function signUp(
  email: string,
  password: string,
  meta?: {
    nome?: string;
    empresa?: string;
    telefone?: string;
    marketing_opt_in?: boolean;
    /** Código de afiliado (lib/referral.ts); validado pelo trigger de atribuição no banco. */
    ref_code?: string;
    /** Signup from an `/en` CTA (lib/signupMarket.ts); the billing-market trigger makes the workspace USD. */
    market?: 'us';
    /** Origem de aquisição (lib/acquisition.ts); lida pelo trigger de criação do workspace. */
    acq?: StoredAcquisition;
    /** Consentimento de anúncios e ids da OpenAI (lib/openaiAdsLoader.ts); lido pelo trigger de signup. */
    ads?: SignupAds;
  },
  redirectPath = '/login',
) {
  return supabase.auth.signUp({
    email,
    password,
    // Carries the plan intent across the confirmation email when email
    // confirmation is enabled; without it the user's plan choice is silently
    // dropped between signup and their return.
    options: { data: meta, emailRedirectTo: window.location.origin + redirectPath },
  });
}

/**
 * Sends the signup confirmation email again. Same redirect contract as `signUp`, so a plan intent
 * survives a resend. Supabase rate-limits this per address (about once a minute).
 */
export async function resendSignupConfirmation(email: string, redirectPath = '/login') {
  return supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: window.location.origin + redirectPath },
  });
}

export async function resetPassword(email: string) {
  return supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + '/configurar-senha',
  });
}

export async function signOut() {
  resetVidroLook();
  cachedProfile = null;
  // scope: 'local' is deliberate. supabase-js defaults to 'global', which terminates EVERY session
  // for the user and destroys all their refresh tokens — including the OAuth session behind the
  // Claude/MCP connector, which then reports "Authentication required" until the user reconnects.
  // Logging out of this browser must not revoke the workspace's connectors. Per-user data is
  // cleared locally by the caller (clearProfileCache + queryClient.clear in AuthContext).
  return supabase.auth.signOut({ scope: 'local' });
}
