import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFetchMock } from '../../../../test/shared/fetchMock';
import {
  HUB_ACCOUNT_SESSION_KEY,
  HUB_SESSION_STORAGE_KEY,
  clearHubSession,
  getHubSession,
  resolveSentSession,
  setHubSession,
} from '../lib/hubSession';
import {
  HubApiError,
  fetchAccountHubs,
  fetchBootstrap,
  fetchConvite,
  fetchPosts,
  hubHeaders,
  logoutHub,
  registerPushDevice,
  setLoginRequiredListener,
  submitApproval,
  unregisterPushDevice,
  verifyAccountCode,
} from '../api';
import { fetchPostReferences } from '../services/postReferences';
import { HUB_APP_FLAG_KEY } from '../app/mode';
import {
  HUB_APP_SESSION_KEY,
  getAppSession,
  resetAppSessionForTests,
  setAppSession,
} from '../app/appSession';

const fetchHarness = createFetchMock();
const LINK = '/agencia/hub/0123456789abcdef0123456789abcdef';
const LINK_KEY = `${HUB_SESSION_STORAGE_KEY}:01234567-89ab-cdef-0123-456789abcdef`;

function headersOf(i: number) {
  return (fetchHarness.calls[i].init?.headers ?? {}) as Record<string, string>;
}

function enterApp() {
  window.sessionStorage.setItem(HUB_APP_FLAG_KEY, '1');
}

describe('app mode: session and header', () => {
  beforeEach(() => {
    fetchHarness.reset();
    vi.stubGlobal('fetch', fetchHarness.fetchMock);
    window.history.replaceState(null, '', LINK);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetAppSessionForTests();
    setLoginRequiredListener(null);
    window.history.replaceState(null, '', '/');
  });

  function storeWebSessions() {
    window.localStorage.setItem(LINK_KEY, 'link-sess');
    window.localStorage.setItem(
      HUB_ACCOUNT_SESSION_KEY,
      JSON.stringify({ token: 'crm-sess', source: 'crm' }),
    );
  }

  it('resolveSentSession sends only the app session, ignoring link and account entries', () => {
    storeWebSessions();
    enterApp();
    expect(resolveSentSession()).toBeNull();
    setAppSession('app-sess');
    expect(resolveSentSession()).toEqual({ token: 'app-sess', from: 'app' });
  });

  it('get/set/clearHubSession use the app store in app mode and leave the link entry alone', () => {
    window.localStorage.setItem(LINK_KEY, 'link-sess');
    enterApp();
    expect(getHubSession()).toBeNull();
    setHubSession('app-sess');
    expect(getAppSession()).toBe('app-sess');
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBe('app-sess');
    expect(getHubSession()).toBe('app-sess');
    clearHubSession();
    expect(getAppSession()).toBeNull();
    expect(window.localStorage.getItem(LINK_KEY)).toBe('link-sess');
  });

  it('hubHeaders carries x-hub-app and the app session', () => {
    enterApp();
    setAppSession('app-sess');
    expect(hubHeaders()).toEqual({
      apikey: 'anon-key-for-tests',
      'x-hub-session': 'app-sess',
      'x-hub-app': '1',
    });
  });

  it('hub-* requests carry the header; hub-auth and non-hub functions never do', async () => {
    enterApp();
    setAppSession('app-sess');
    await fetchPosts('tok');
    await submitApproval('tok', 1, 'aprovado');
    await logoutHub();
    await verifyAccountCode('a@b.c', '123456');
    await fetchConvite('guest');
    expect(headersOf(0)['x-hub-app']).toBe('1');
    expect(headersOf(1)['x-hub-app']).toBe('1');
    // logout: no session override path; still the app session, never the app header.
    expect(headersOf(2)['x-hub-app']).toBeUndefined();
    expect(headersOf(2)['x-hub-session']).toBe('app-sess');
    // verify: session override path.
    expect(headersOf(3)['x-hub-app']).toBeUndefined();
    expect(headersOf(3)['x-hub-session']).toBeUndefined();
    expect(headersOf(4)).toEqual({ apikey: 'anon-key-for-tests' });
  });

  it('a hub-post-references call built by the service carries the header', async () => {
    enterApp();
    setAppSession('app-sess');
    fetchHarness.queueResponse({ json: { can_add: true, items: [] } });
    await fetchPostReferences('tok', 7);
    expect(String(fetchHarness.calls[0].input)).toContain('/functions/v1/hub-post-references');
    expect(headersOf(0)['x-hub-app']).toBe('1');
    expect(headersOf(0)['x-hub-session']).toBe('app-sess');
  });

  it('fetchAccountHubs sends the app session, and rejects locally without one', async () => {
    enterApp();
    window.localStorage.setItem(
      HUB_ACCOUNT_SESSION_KEY,
      JSON.stringify({ token: 'login-sess', source: 'login' }),
    );
    const err = await fetchAccountHubs().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HubApiError);
    expect((err as HubApiError).status).toBe(401);
    expect((err as HubApiError).code).toBe('login_required');
    expect(fetchHarness.calls).toHaveLength(0);

    setAppSession('app-sess');
    fetchHarness.queueResponse({ json: { hubs: [] } });
    await fetchAccountHubs();
    expect(headersOf(0)['x-hub-session']).toBe('app-sess');
    expect(headersOf(0)['x-hub-app']).toBeUndefined();
  });

  it('fetchBootstrap with an app session never throws the synthetic account-crm 401', async () => {
    window.localStorage.setItem(
      HUB_ACCOUNT_SESSION_KEY,
      JSON.stringify({ token: 'crm-sess', source: 'crm' }),
    );
    enterApp();
    setAppSession('app-sess');
    fetchHarness.queueResponse({
      json: {
        workspace: { name: 'W', logo_url: null, brand_color: '#123456' },
        viewer: { kind: 'client' },
      },
    });
    await expect(fetchBootstrap('agencia', 'tok')).resolves.toBeTruthy();
    expect(headersOf(0)['x-hub-session']).toBe('app-sess');
    expect(headersOf(0)['x-hub-app']).toBe('1');
  });

  it('a login_required in app mode reports sentFrom "app", and stale after a new login', async () => {
    enterApp();
    setAppSession('old');
    const seen: unknown[] = [];
    setLoginRequiredListener((e) => seen.push(e));
    fetchHarness.queueResponse({
      ok: false,
      status: 401,
      json: { error: 'Login necessário.', code: 'login_required' },
    });
    const pending = fetchPosts('tok').catch(() => undefined);
    setAppSession('new');
    await pending;
    expect((seen[0] as { sentFrom?: unknown }).sentFrom).toBe('app');
    expect((seen[0] as { staleSession?: unknown }).staleSession).toBe(true);
  });

  it('registerPushDevice and unregisterPushDevice send the given session and the wire body', async () => {
    enterApp();
    setAppSession('current');
    await registerPushDevice('checked', {
      token: 'T',
      platform: 'ios',
      environment: 'sandbox',
      appVersion: '1.2.0',
    });
    await unregisterPushDevice('checked', 'OLD');
    expect(String(fetchHarness.calls[0].input)).toContain('/functions/v1/hub-auth');
    expect(headersOf(0)['x-hub-session']).toBe('checked');
    expect(headersOf(0)['x-hub-app']).toBeUndefined();
    expect(JSON.parse(String(fetchHarness.calls[0].init?.body))).toEqual({
      action: 'register_device',
      token: 'T',
      platform: 'ios',
      environment: 'sandbox',
      app_version: '1.2.0',
    });
    expect(headersOf(1)['x-hub-session']).toBe('checked');
    expect(JSON.parse(String(fetchHarness.calls[1].init?.body))).toEqual({
      action: 'unregister_device',
      token: 'OLD',
    });
  });

  describe('outside app mode', () => {
    it('no request carries x-hub-app', async () => {
      storeWebSessions();
      await fetchPosts('tok');
      await submitApproval('tok', 1, 'aprovado');
      await logoutHub();
      await fetchConvite('guest');
      fetchHarness.queueResponse({ json: { can_add: true, items: [] } });
      await fetchPostReferences('tok', 7);
      for (let i = 0; i < fetchHarness.calls.length; i++) {
        expect(headersOf(i)['x-hub-app'], String(i)).toBeUndefined();
      }
      expect(hubHeaders()['x-hub-app']).toBeUndefined();
    });

    it('a Hub link opened inside the staff app (MesaasNative only) sends no x-hub-app', async () => {
      (window as unknown as { Capacitor?: unknown }).Capacitor = {
        isNativePlatform: () => true,
        Plugins: { MesaasNative: {} },
      };
      try {
        await fetchPosts('tok');
        expect(headersOf(0)['x-hub-app']).toBeUndefined();
        expect(hubHeaders()['x-hub-app']).toBeUndefined();
      } finally {
        delete (window as unknown as { Capacitor?: unknown }).Capacitor;
      }
    });

    it('an app session stored in the browser is never sent by a Hub link', () => {
      window.localStorage.setItem(HUB_APP_SESSION_KEY, 'app-sess');
      setAppSession('app-sess');
      expect(resolveSentSession()).toBeNull();
      expect(getHubSession()).toBeNull();
    });
  });
});
