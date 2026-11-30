/**
 * The client's login session for the Hub (the token hub-auth hands back after the e-mail
 * code). Kept in localStorage so it survives a reload. Every access is guarded: storage can be
 * blocked (private mode, disabled site data), and then the Hub simply behaves as logged out.
 *
 * One entry per Hub link. Every Hub lives on the same origin, so a single shared entry made
 * the links fight: opening a second Hub where the e-mail is not listed answered
 * `login_required` and wiped the session the first one was using.
 */
import { canonicalHubToken } from './hubLinks';
import { resetStaffSessionEnded } from './staffSessionEnded';
import { isHubAppMode } from '../app/mode';
import { clearAppSession, getAppSession, setAppSession } from '../app/appSession';

export const HUB_SESSION_STORAGE_KEY = 'mesaas:hub-session';

const HUB_PATH = /^\/[^/]+\/hub\/([^/]+)/;

/**
 * The entry of the Hub link in the address bar (`/:workspace/hub/:token`). Outside a Hub link
 * (the guest invite, the report print page) there is no login, and the bare key is used.
 * The token is canonicalised: an old hyphenated link and its compact form are the same Hub
 * (HubShell rewrites one into the other right after the first requests went out).
 */
export function hubSessionKey(): string {
  let token: string | undefined;
  try {
    token = HUB_PATH.exec(window.location.pathname)?.[1];
  } catch {
    token = undefined;
  }
  return token ? `${HUB_SESSION_STORAGE_KEY}:${canonicalHubToken(token)}` : HUB_SESSION_STORAGE_KEY;
}

// In app mode the three below read and write the app's one session; the per-link entries are
// never touched there.
export function getHubSession(): string | null {
  if (isHubAppMode()) return getAppSession();
  try {
    const key = hubSessionKey();
    const own = window.localStorage.getItem(key);
    if (own !== null || key === HUB_SESSION_STORAGE_KEY) return own;
    // A session stored before the entries were per link: it moves (never copies) to the first
    // Hub opened, so nobody is logged out by the change and one token never sits under two keys.
    const legacy = window.localStorage.getItem(HUB_SESSION_STORAGE_KEY);
    if (legacy === null) return null;
    window.localStorage.setItem(key, legacy);
    window.localStorage.removeItem(HUB_SESSION_STORAGE_KEY);
    return legacy;
  } catch {
    return null;
  }
}

export function setHubSession(token: string): void {
  if (isHubAppMode()) return setAppSession(token);
  try {
    window.localStorage.setItem(hubSessionKey(), token);
  } catch {
    // Storage unavailable: the session lives only until the next reload.
  }
}

export function clearHubSession(): void {
  if (isHubAppMode()) return clearAppSession();
  try {
    window.localStorage.removeItem(hubSessionKey());
  } catch {
    // Nothing stored, nothing to clear.
  }
}

// ── Account session (not tied to one Hub link) ──────────────────────────────

export const HUB_ACCOUNT_SESSION_KEY = 'mesaas:hub-account-session';

/** `crm`: a team member signed in to the CRM (read only). `login`: the app login by e-mail code. */
export type HubAccountSession = { token: string; source: 'crm' | 'login'; crmUserId?: string };

export function getHubAccountSession(): HubAccountSession | null {
  try {
    const raw = window.localStorage.getItem(HUB_ACCOUNT_SESSION_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { token, source, crmUserId } = parsed as Record<string, unknown>;
    if (typeof token !== 'string' || token === '') return null;
    if (source !== 'crm' && source !== 'login') return null;
    return {
      token,
      source,
      ...(typeof crmUserId === 'string' ? { crmUserId } : {}),
    };
  } catch {
    return null;
  }
}

export function setHubAccountSession(s: HubAccountSession): void {
  // A new session (login, CRM handoff) supersedes a "your team session ended" screen.
  resetStaffSessionEnded();
  try {
    window.localStorage.setItem(HUB_ACCOUNT_SESSION_KEY, JSON.stringify(s));
  } catch {
    // Storage unavailable: the account session lives only until the next reload.
  }
}

export function clearHubAccountSession(): void {
  try {
    window.localStorage.removeItem(HUB_ACCOUNT_SESSION_KEY);
  } catch {
    // Nothing stored, nothing to clear.
  }
}

// Links on which an account session was refused this browser session, each with a fingerprint of
// the refused token: the skip holds only while that same token is the stored one, so a new login
// or a later CRM handoff to the same link is sent normally.
const SKIP_ACCOUNT_KEY = 'mesaas:hub-skip-account';
const skippedLinks = new Map<string, string>();

/**
 * A short non-reversible fingerprint of a session token (two 32-bit FNV-1a hashes with different
 * offsets plus the length). Not cryptographic: it only tells "the same token" from "another one"
 * without keeping the raw token in sessionStorage or on an error object.
 */
export function tokenFingerprint(token: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < token.length; i++) {
    const c = token.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x01000193) >>> 0;
  }
  return `${token.length}.${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function readSkippedLinks(): Record<string, string> {
  try {
    const raw = window.sessionStorage.getItem(SKIP_ACCOUNT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string') out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/**
 * Stops sending this account session token on this Hub link for the rest of the browser session.
 * Another token (a new login, a CRM handoff) is not affected.
 */
export function skipAccountSessionForLink(canonicalToken: string, sessionToken: string): void {
  const link = canonicalHubToken(canonicalToken);
  const fp = tokenFingerprint(sessionToken);
  skippedLinks.set(link, fp);
  try {
    window.sessionStorage.setItem(
      SKIP_ACCOUNT_KEY,
      JSON.stringify({ ...readSkippedLinks(), [link]: fp }),
    );
  } catch {
    // The in-memory map still holds until the next reload.
  }
}

/** Test only: forgets the in-memory skip list (sessionStorage is the caller's to clear). */
export function resetSkippedLinksForTests(): void {
  skippedLinks.clear();
}

/** The canonical token of the Hub link in the address bar, or null outside a Hub link. */
export function currentLinkToken(): string | null {
  try {
    const raw = HUB_PATH.exec(window.location.pathname)?.[1];
    return raw ? canonicalHubToken(raw) : null;
  } catch {
    return null;
  }
}

export type SentSessionFrom = 'link' | 'account-crm' | 'account-login' | 'app';

/**
 * The session a hub-* request carries. A CRM account session wins over everything (a team member
 * is read only, whatever link they open); then the link's own entry; then a login account
 * session. A link on the skip list never sends the account session. In app mode only the app
 * session is ever sent (a CRM "Ver como cliente" record never leaks into the app).
 */
export function resolveSentSession(): { token: string; from: SentSessionFrom } | null {
  if (isHubAppMode()) {
    const app = getAppSession();
    return app ? { token: app, from: 'app' } : null;
  }
  const link = currentLinkToken();
  const stored = getHubAccountSession();
  const skipped =
    link !== null &&
    stored !== null &&
    (() => {
      const fp = tokenFingerprint(stored.token);
      return skippedLinks.get(link) === fp || readSkippedLinks()[link] === fp;
    })();
  const account = skipped ? null : stored;
  if (account?.source === 'crm') return { token: account.token, from: 'account-crm' };
  const own = getHubSession();
  if (own) return { token: own, from: 'link' };
  if (account?.source === 'login') return { token: account.token, from: 'account-login' };
  return null;
}
