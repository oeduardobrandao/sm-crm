import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAccountHubs, fetchBootstrap, HubApiError, setLoginRequiredListener } from '../api';
import {
  resetSkippedLinksForTests,
  setHubAccountSession,
  setHubSession,
  tokenFingerprint,
} from '../lib/hubSession';
import { resetStaffSessionEnded } from '../lib/staffSessionEnded';

const BOOT = {
  workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
  cliente_nome: 'Clínica Vida',
  is_active: true,
  cliente_id: 14,
  feature_mensagens: false,
  hub_theme: null,
};

function ok(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
let listener: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSkippedLinksForTests();
  resetStaffSessionEnded();
  window.history.replaceState(null, '', '/aurora/hub/tok');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  listener = vi.fn();
  setLoginRequiredListener(listener);
});
afterEach(() => {
  setLoginRequiredListener(null);
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

function sentHeader(call = 0): string | undefined {
  const init = fetchMock.mock.calls[call][1] as RequestInit;
  return (init.headers as Record<string, string>)['x-hub-session'];
}

describe('fetchBootstrap with a CRM account session', () => {
  it('a 200 that is not staff (row forgotten by the server) is refused like a 401 for the ended screen', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    fetchMock.mockResolvedValue(ok({ ...BOOT, viewer: { kind: 'client' } }));
    const err = await fetchBootstrap('aurora', 'tok').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HubApiError);
    expect(err).toMatchObject({ status: 401, code: 'login_required' });
    const e = err as { sentFrom?: unknown; sentLink?: unknown; sentFingerprint?: unknown };
    expect(e.sentFrom).toBe('account-crm');
    expect(e.sentLink).toBe('tok');
    expect(e.sentFingerprint).toBe(tokenFingerprint('crm-tok'));
    expect((err as HubApiError).body?.login).toMatchObject({
      workspace: { name: 'Studio Aurora', brand_color: '#0f766e' },
    });
    expect(sentHeader()).toBe('crm-tok');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('a 200 without a viewer (older function) is refused the same way', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    fetchMock.mockResolvedValue(ok(BOOT));
    await expect(fetchBootstrap('aurora', 'tok')).rejects.toMatchObject({
      code: 'login_required',
    });
  });

  it('a staff 200 is returned as is', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    fetchMock.mockResolvedValue(ok({ ...BOOT, viewer: { kind: 'staff', nome: 'Ana' } }));
    await expect(fetchBootstrap('aurora', 'tok')).resolves.toMatchObject({
      viewer: { kind: 'staff' },
    });
    expect(listener).not.toHaveBeenCalled();
  });

  it('the session is captured at send time: a session stored while the request is in flight does not change the verdict', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    fetchMock.mockImplementation(async () => {
      window.localStorage.setItem(
        'mesaas:hub-account-session',
        JSON.stringify({ token: 'login-tok', source: 'login' }),
      );
      return ok({ ...BOOT, viewer: { kind: 'client' } });
    });
    const err = await fetchBootstrap('aurora', 'tok').catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'login_required' });
    expect((err as { sentFingerprint?: unknown }).sentFingerprint).toBe(
      tokenFingerprint('crm-tok'),
    );
    // A late answer about a session no longer stored: the handler leaves the new one alone.
    expect((err as { staleSession?: unknown }).staleSession).toBe(true);
  });

  it('a per-link or login session is unaffected by the check', async () => {
    setHubSession('link-tok');
    fetchMock.mockImplementation(async () => ok({ ...BOOT, viewer: { kind: 'client' } }));
    await expect(fetchBootstrap('aurora', 'tok')).resolves.toMatchObject({ cliente_id: 14 });
    expect(sentHeader()).toBe('link-tok');

    window.localStorage.clear();
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    await expect(fetchBootstrap('aurora', 'tok')).resolves.toMatchObject({ cliente_id: 14 });
    expect(sentHeader(1)).toBe('login-tok');
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('fetchAccountHubs refusal', () => {
  it('carries the fingerprint of the token that was sent', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Login necessário.', code: 'login_required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const err = await fetchAccountHubs().catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'login_required' });
    expect((err as { sentFingerprint?: unknown }).sentFingerprint).toBe(
      tokenFingerprint('login-tok'),
    );
  });
});
