import { i18n } from '@mesaas/i18n';
import { HubApiError } from '../api';

/** The 403 code the server answers a staff session's write with (hub-* functions). */
export const STAFF_READ_ONLY = 'staff_read_only';

let staffMode = false;

/** On while the Hub is open by a team member: the portal is read only. */
export function setStaffMode(on: boolean): void {
  staffMode = on;
}

export function isStaffMode(): boolean {
  return staffMode;
}

/** Call before any non-GET request or presigned upload. The server refuses it anyway. */
export function assertCanWrite(): void {
  if (!staffMode) return;
  throw new HubApiError(
    i18n.t('common:hub.staff.readOnly', 'Modo equipe: somente leitura.'),
    403,
    STAFF_READ_ONLY,
  );
}
