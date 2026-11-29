import { useSyncExternalStore } from 'react';
import type { HubLoginPayload } from '../types';

/**
 * Where the refused session came from: the CRM button (`crm`), the e-mail code login kept as the
 * account session (`login`), or the link's own entry (`link`, an e-mail that is also staff).
 */
export type StaffSessionEndedSource = 'crm' | 'login' | 'link';

/**
 * Set when a request carrying the team member's session is refused (the server keeps an
 * expired one for days on purpose). The shell shows the "ended" screen while it is on; nothing is
 * cleared or retried until the person clicks.
 */
export type StaffSessionEndedState = {
  ended: boolean;
  login: HubLoginPayload | null;
  /** Canonical token of the link the refusal was for: another link never shows this screen. */
  link: string | null;
  /** Fingerprint of the refused token (never the token itself). */
  fingerprint: string | null;
  source: StaffSessionEndedSource;
};

const OFF: StaffSessionEndedState = {
  ended: false,
  login: null,
  link: null,
  fingerprint: null,
  source: 'crm',
};
let state = OFF;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function markStaffSessionEnded(
  login: HubLoginPayload | null,
  link: string | null,
  fingerprint: string | null,
  source: StaffSessionEndedSource,
): void {
  state = { ended: true, login, link, fingerprint, source };
  emit();
}

export function resetStaffSessionEnded(): void {
  if (state === OFF) return;
  state = OFF;
  emit();
}

export function useStaffSessionEnded(): StaffSessionEndedState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => OFF,
  );
}
