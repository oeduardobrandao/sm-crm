import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { events, api, push, mode, session } = vi.hoisted(() => {
  const events: string[] = [];
  const api = {
    logoutHub: vi.fn(async (s?: string) => {
      events.push(`logout:${s}`);
      return { ok: true as const };
    }),
    unregisterPushDevice: vi.fn(async (s: string, t: string) => {
      events.push(`unregister:${s}:${t}`);
    }),
  };
  const push = {
    readStoredPushToken: vi.fn(async (): Promise<string | null> => 'apns-token'),
    forgetStoredPushToken: vi.fn(async () => {
      events.push('forgetToken');
    }),
    savePendingLogout: vi.fn(async (s: string) => {
      events.push(`pending:${s}`);
    }),
    unregisterLocalPush: vi.fn(async () => {
      events.push('localUnregister');
    }),
  };
  const mode = { native: false };
  const session = {
    clearAppSession: vi.fn(() => {
      events.push('clear');
    }),
  };
  return { events, api, push, mode, session };
});

vi.mock('../../api', () => api);
vi.mock('../native/push', () => push);
vi.mock('../mode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../mode')>()),
  isHubAppNative: () => mode.native,
}));
vi.mock('../appSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../appSession')>()),
  clearAppSession: session.clearAppSession,
}));

import { resetSignOutForTests, signOutApp } from '../signOut';

const never = () => new Promise<never>(() => {});

function signOutAsync(s: string | null): Promise<void> {
  return new Promise<void>((resolve) =>
    signOutApp(s, () => {
      events.push('after');
      resolve();
    }),
  );
}

describe('signOutApp', () => {
  beforeEach(() => {
    events.length = 0;
    mode.native = false;
    resetSignOutForTests();
    for (const fn of [...Object.values(api), ...Object.values(push)]) fn.mockClear();
    session.clearAppSession.mockClear();
    push.readStoredPushToken.mockImplementation(async () => 'apns-token');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('browser: logout, clear and after run synchronously, nothing native', () => {
    signOutApp('sess', () => events.push('after'));
    expect(events).toEqual(['logout:sess', 'clear', 'after']);
    expect(api.unregisterPushDevice).not.toHaveBeenCalled();
    expect(push.readStoredPushToken).not.toHaveBeenCalled();
    expect(push.unregisterLocalPush).not.toHaveBeenCalled();
  });

  it('browser: without a session it only clears and runs after', () => {
    const after = vi.fn();
    signOutApp(null, after);
    expect(api.logoutHub).not.toHaveBeenCalled();
    expect(session.clearAppSession).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('browser: a throwing logout never blocks the local sign-out', () => {
    api.logoutHub.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const after = vi.fn();
    signOutApp('sess', after);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('shell: unregister, logout, then local unregister, clear and after; token forgotten', async () => {
    mode.native = true;
    const done = signOutAsync('sess');
    expect(events).toEqual([]);
    await done;
    expect(events).toEqual([
      'unregister:sess:apns-token',
      'logout:sess',
      'forgetToken',
      'localUnregister',
      'clear',
      'after',
    ]);
    expect(push.savePendingLogout).not.toHaveBeenCalled();
  });

  it('shell: no stored token skips unregister_device', async () => {
    mode.native = true;
    push.readStoredPushToken.mockImplementation(async () => null);
    await signOutAsync('sess');
    expect(api.unregisterPushDevice).not.toHaveBeenCalled();
    expect(events).toEqual(['logout:sess', 'localUnregister', 'clear', 'after']);
  });

  it('shell: a hung network clears at 4 s and issues the pending logout before the clear', async () => {
    vi.useFakeTimers();
    mode.native = true;
    api.unregisterPushDevice.mockImplementationOnce(never);
    api.logoutHub.mockImplementationOnce(never);
    const after = vi.fn();
    signOutApp('sess', after);
    await vi.advanceTimersByTimeAsync(3_990);
    expect(after).not.toHaveBeenCalled();
    expect(session.clearAppSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60);
    expect(after).toHaveBeenCalledTimes(1);
    expect(session.clearAppSession).toHaveBeenCalledTimes(1);
    expect(push.savePendingLogout).toHaveBeenCalledWith('sess');
    expect(events.indexOf('pending:sess')).toBeLessThan(events.indexOf('clear'));
    expect(push.forgetStoredPushToken).not.toHaveBeenCalled();
    expect(push.unregisterLocalPush).toHaveBeenCalledTimes(1);
  });

  it('shell: a failed unregister keeps the token and still logs out', async () => {
    mode.native = true;
    api.unregisterPushDevice.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    await signOutAsync('sess');
    expect(api.logoutHub).toHaveBeenCalledWith('sess');
    expect(push.forgetStoredPushToken).not.toHaveBeenCalled();
    expect(push.savePendingLogout).not.toHaveBeenCalled();
  });

  it('shell: a failed logout stores the pending logout; a confirmed unregister drops the token', async () => {
    mode.native = true;
    api.logoutHub.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    await signOutAsync('sess');
    expect(push.savePendingLogout).toHaveBeenCalledWith('sess');
    expect(push.forgetStoredPushToken).toHaveBeenCalledTimes(1);
  });

  it('shell: every native step hung: after runs at 4 s, pending logout issued before the clear', async () => {
    vi.useFakeTimers();
    mode.native = true;
    push.readStoredPushToken.mockImplementation(never);
    push.unregisterLocalPush.mockImplementationOnce(never);
    push.savePendingLogout.mockImplementationOnce(never);
    push.forgetStoredPushToken.mockImplementationOnce(never);
    const after = vi.fn();
    signOutApp('sess', after);
    await vi.advanceTimersByTimeAsync(3_990);
    expect(after).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60);
    expect(session.clearAppSession).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(push.savePendingLogout).toHaveBeenCalledWith('sess');
    expect(push.savePendingLogout.mock.invocationCallOrder[0]).toBeLessThan(
      session.clearAppSession.mock.invocationCallOrder[0],
    );
    expect(push.unregisterLocalPush).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('shell: a slow but answering server keeps the normal order within the deadline', async () => {
    vi.useFakeTimers();
    mode.native = true;
    api.logoutHub.mockImplementationOnce(
      (s?: string) =>
        new Promise((resolve) =>
          setTimeout(() => {
            events.push(`logout:${s}`);
            resolve({ ok: true as const });
          }, 3_000),
        ),
    );
    const after = vi.fn(() => events.push('after'));
    signOutApp('sess', after);
    await vi.advanceTimersByTimeAsync(3_100);
    expect(events).toEqual([
      'unregister:sess:apns-token',
      'logout:sess',
      'forgetToken',
      'localUnregister',
      'clear',
      'after',
    ]);
    expect(push.savePendingLogout).not.toHaveBeenCalled();
  });

  it('shell: a second call while in flight sends nothing new; its after runs when the first finishes', async () => {
    mode.native = true;
    const second = vi.fn(() => events.push('after2'));
    const done = signOutAsync('sess');
    signOutApp('sess', second);
    expect(second).not.toHaveBeenCalled();
    await done;
    expect(second).toHaveBeenCalledTimes(1);
    expect(events.slice(-3)).toEqual(['clear', 'after', 'after2']);
    expect(api.logoutHub).toHaveBeenCalledTimes(1);
    expect(api.unregisterPushDevice).toHaveBeenCalledTimes(1);
  });

  it('shell: a queued after also runs at the 4 s deadline, and a throwing one never blocks it', async () => {
    vi.useFakeTimers();
    mode.native = true;
    api.logoutHub.mockImplementationOnce(never);
    const first = vi.fn(() => {
      throw new Error('boom');
    });
    const second = vi.fn();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    signOutApp('sess', first);
    signOutApp('sess', second);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(api.logoutHub).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });
});
