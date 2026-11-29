import { setHubAccountSession } from './hubSession';

const HANDOFF = /^#staff=([A-Za-z0-9_-]{20,200})$/;

/**
 * Dev only: the CRM opens the Hub with `#staff=<token>` (another origin cannot write this
 * origin's storage). Stores the token as the CRM account session and removes the fragment so it
 * never stays in the address bar or history. A production build ignores the fragment entirely
 * (it stays in the address bar, never stored or sent).
 * The token is never logged.
 */
export function consumeStaffHandoff(): void {
  // Read directly (not through a parameter) so a production build drops the code below.
  if (!import.meta.env.DEV) return;
  try {
    const match = HANDOFF.exec(window.location.hash);
    if (!match) return;
    setHubAccountSession({ token: match[1], source: 'crm' });
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  } catch {
    // Location or history unavailable: the Hub opens as the client's view.
  }
}
