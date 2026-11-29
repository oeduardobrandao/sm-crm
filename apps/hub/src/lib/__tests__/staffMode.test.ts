import { afterEach, describe, expect, it } from 'vitest';
import { HubApiError } from '../../api';
import { STAFF_READ_ONLY, assertCanWrite, isStaffMode, setStaffMode } from '../staffMode';

describe('staffMode', () => {
  afterEach(() => setStaffMode(false));

  it('assertCanWrite throws HubApiError 403 staff_read_only only when staff mode is on', () => {
    expect(isStaffMode()).toBe(false);
    expect(() => assertCanWrite()).not.toThrow();
    setStaffMode(true);
    expect(isStaffMode()).toBe(true);
    let thrown: unknown;
    try {
      assertCanWrite();
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(HubApiError);
    expect((thrown as HubApiError).status).toBe(403);
    expect((thrown as HubApiError).code).toBe(STAFF_READ_ONLY);
    expect(STAFF_READ_ONLY).toBe('staff_read_only');
    setStaffMode(false);
    expect(() => assertCanWrite()).not.toThrow();
  });
});
