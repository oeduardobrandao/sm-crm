import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import {
  HUB_ACCOUNT_SESSION_KEY,
  HUB_APP_MODE_FLAG_KEY,
  PopupBlockedError,
  clearStaffSessionRecord,
  newStaffToken,
  openHubAsStaff,
  resolveHubOpenUrl,
  sha256Hex,
} from '../hubStaffSession';

const SAME = `${window.location.origin}/dk/hub/abc123`;

function fakeTab() {
  return {
    location: { replace: vi.fn() },
    close: vi.fn(),
    opener: {} as unknown,
    sessionStorage: { removeItem: vi.fn() },
  };
}

function stored() {
  const raw = window.localStorage.getItem(HUB_ACCOUNT_SESSION_KEY);
  return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
}

describe('hubStaffSession', () => {
  let tab: ReturnType<typeof fakeTab>;
  let openSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('DEV', false);
    window.localStorage.clear();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: null, error: null });
    tab = fakeTab();
    openSpy = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  });

  afterEach(() => {
    openSpy.mockRestore();
    vi.unstubAllEnvs();
  });

  it('pins the literal storage key shared with the Hub', () => {
    expect(HUB_ACCOUNT_SESSION_KEY).toBe('mesaas:hub-account-session');
  });

  it('pins the literal app-mode flag key shared with the Hub', () => {
    expect(HUB_APP_MODE_FLAG_KEY).toBe('mesaas:hub-app-mode');
  });

  it('openHubAsStaff: removes the cloned app-mode flag from the new tab before navigating it', async () => {
    await openHubAsStaff(SAME, 'user-1');
    expect(tab.sessionStorage.removeItem).toHaveBeenCalledWith(HUB_APP_MODE_FLAG_KEY);
    expect(tab.sessionStorage.removeItem.mock.invocationCallOrder[0]).toBeLessThan(
      tab.location.replace.mock.invocationCallOrder[0],
    );
  });

  it('openHubAsStaff: a throwing tab sessionStorage does not stop the open', async () => {
    tab.sessionStorage.removeItem.mockImplementation(() => {
      throw new Error('blocked');
    });
    await openHubAsStaff(SAME, 'user-1');
    expect(tab.location.replace).toHaveBeenCalled();
  });

  it('newStaffToken: base64url of 32 random bytes, different each time', () => {
    const a = newStaffToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newStaffToken()).not.toBe(a);
  });

  it('sha256Hex: known vector for "abc" is ba7816bf…f20015ad, 64 lowercase hex chars', async () => {
    const h = await sha256Hex('abc');
    expect(h).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('openHubAsStaff, same origin: rpc called with the hash of the token, the record written with source crm and the user id, the tab navigated to the plain url', async () => {
    await openHubAsStaff(SAME, 'user-1');

    expect(openSpy).toHaveBeenCalledWith('', '_blank');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][0]).toBe('hub_staff_session_start');
    const { p_session_hash } = rpc.mock.calls[0][1] as { p_session_hash: string };

    const record = stored();
    expect(record).toMatchObject({ source: 'crm', crmUserId: 'user-1' });
    expect(await sha256Hex(record!.token as string)).toBe(p_session_hash);

    expect(tab.opener).toBeNull();
    expect(tab.location.replace).toHaveBeenCalledWith(SAME);
  });

  it('openHubAsStaff, dev build: the Hub dev origin is cross-origin, nothing written to storage, the url carries #staff=<token>, never a query string', async () => {
    vi.stubEnv('DEV', true);
    await openHubAsStaff(SAME, 'user-1');

    expect(stored()).toBeNull();
    const url = tab.location.replace.mock.calls[0][0] as string;
    expect(url).toMatch(/^http:\/\/localhost:5175\/dk\/hub\/abc123#staff=[A-Za-z0-9_-]{43}$/);
    expect(url).not.toContain('?');
    const token = url.split('#staff=')[1];
    const { p_session_hash } = rpc.mock.calls[0][1] as { p_session_hash: string };
    expect(await sha256Hex(token)).toBe(p_session_hash);
  });

  it('openHubAsStaff, prod build: same origin, record written, no fragment', async () => {
    await openHubAsStaff(SAME, 'user-1');
    expect(stored()).not.toBeNull();
    expect(tab.location.replace).toHaveBeenCalledWith(SAME);
    expect(tab.location.replace.mock.calls[0][0]).not.toContain('#');
  });

  it('openHubAsStaff, prod build with a cross-origin hub url: rejects, closes the tab, no session created, nothing stored, no token in any url', async () => {
    const OTHER = 'https://hub.example.com/dk/hub/abc123';
    await expect(openHubAsStaff(OTHER, 'user-1')).rejects.toBeInstanceOf(Error);
    expect(tab.close).toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
    expect(tab.location.replace).not.toHaveBeenCalled();
  });

  it('resolveHubOpenUrl: untouched in prod, VITE_HUB_DEV_ORIGIN wins in dev', () => {
    expect(resolveHubOpenUrl(SAME)).toBe(SAME);
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_HUB_DEV_ORIGIN', 'http://127.0.0.1:6000');
    expect(resolveHubOpenUrl(SAME)).toBe('http://127.0.0.1:6000/dk/hub/abc123');
  });

  it('openHubAsStaff: the tab opens synchronously, before the rpc starts and before the promise settles', async () => {
    let resolveRpc!: (v: unknown) => void;
    rpc.mockReturnValue(new Promise((r) => (resolveRpc = r)));

    const pending = openHubAsStaff(SAME, 'user-1');
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(tab.location.replace).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(openSpy.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);

    resolveRpc({ data: null, error: null });
    await pending;
    expect(tab.location.replace).toHaveBeenCalled();
  });

  it('openHubAsStaff: rpc error closes the tab, writes nothing and rejects', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'forbidden' } });

    await expect(openHubAsStaff(SAME, 'user-1')).rejects.toMatchObject({ message: 'forbidden' });

    expect(tab.close).toHaveBeenCalled();
    expect(stored()).toBeNull();
    expect(tab.location.replace).not.toHaveBeenCalled();
  });

  it('openHubAsStaff: a blocked popup rejects with PopupBlockedError and never calls the rpc', async () => {
    openSpy.mockReturnValue(null);
    await expect(openHubAsStaff(SAME, 'user-1')).rejects.toBeInstanceOf(PopupBlockedError);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('openHubAsStaff: a second click replaces the stored record with a new token', async () => {
    await openHubAsStaff(SAME, 'user-1');
    const first = stored()!.token;
    await openHubAsStaff(SAME, 'user-1');
    expect(stored()!.token).not.toBe(first);
  });

  it('clearStaffSessionRecord: removes a crm record of another user, keeps the same user, never removes a login record', () => {
    const put = (r: object) =>
      window.localStorage.setItem(HUB_ACCOUNT_SESSION_KEY, JSON.stringify(r));

    put({ token: 't', source: 'crm', crmUserId: 'user-1' });
    clearStaffSessionRecord('user-2');
    expect(stored()).toBeNull();

    put({ token: 't', source: 'crm', crmUserId: 'user-1' });
    clearStaffSessionRecord('user-1');
    expect(stored()).not.toBeNull();

    clearStaffSessionRecord();
    expect(stored()).toBeNull();

    put({ token: 't', source: 'login' });
    clearStaffSessionRecord();
    clearStaffSessionRecord('user-2');
    expect(stored()).not.toBeNull();
  });
});
