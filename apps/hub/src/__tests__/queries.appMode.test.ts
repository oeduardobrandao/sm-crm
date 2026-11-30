import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchBootstrap: vi.fn(),
  fetchAccountHubs: vi.fn(),
}));

import { HubApiError, fetchAccountHubs, fetchBootstrap } from '../api';
import {
  createHubQueryClient,
  handleAppLoginRequired,
  handleLoginRequired,
  hubBootstrapQuery,
} from '../queries';
import { HUB_APP_FLAG_KEY, setAppNavigator } from '../app/mode';
import { getAppSession, resetAppSessionForTests, setAppSession } from '../app/appSession';
import { tokenFingerprint } from '../lib/hubSession';

const mockedBootstrap = vi.mocked(fetchBootstrap);
const mockedHubs = vi.mocked(fetchAccountHubs);

function loginRequired(extra: Record<string, unknown> = {}) {
  const e = new HubApiError('Login necessário.', 401, 'login_required');
  for (const [k, v] of Object.entries(extra)) Object.defineProperty(e, k, { value: v });
  return e;
}

describe('handleAppLoginRequired', () => {
  const nav = vi.fn();

  beforeEach(() => {
    window.sessionStorage.setItem(HUB_APP_FLAG_KEY, '1');
    setAppSession('app-sess');
    setAppNavigator(nav);
    nav.mockReset();
    mockedBootstrap.mockReset().mockResolvedValue({ workspace: {} } as never);
    mockedHubs.mockReset();
  });

  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
    setAppNavigator(null);
  });

  it('ignores a stale answer', async () => {
    const qc = createHubQueryClient();
    await handleAppLoginRequired(qc, loginRequired({ staleSession: true }));
    expect(mockedHubs).not.toHaveBeenCalled();
    expect(nav).not.toHaveBeenCalled();
    expect(getAppSession()).toBe('app-sess');
  });

  it('ignores a late refusal for a Hub other than the one now open', async () => {
    const qc = createHubQueryClient();
    window.history.pushState({}, '', '/ws/hub/22222222-2222-4222-8222-222222222222');
    try {
      await handleAppLoginRequired(
        qc,
        loginRequired({ sentLink: '11111111-1111-4111-8111-111111111111' }),
      );
      expect(mockedHubs).not.toHaveBeenCalled();
      expect(nav).not.toHaveBeenCalled();
      expect(getAppSession()).toBe('app-sess');
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('handles a refusal for the Hub that is open', async () => {
    const qc = createHubQueryClient();
    window.history.pushState({}, '', '/ws/hub/11111111-1111-4111-8111-111111111111');
    mockedHubs.mockResolvedValue({ hubs: [] } as never);
    try {
      await handleAppLoginRequired(
        qc,
        loginRequired({ sentLink: '11111111-1111-4111-8111-111111111111' }),
      );
      expect(nav).toHaveBeenCalledWith('/hub/app', { fromHub: true });
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('app_hubs 401: clears the session and the cache, then goes to Entrar', async () => {
    const qc = createHubQueryClient();
    await qc.fetchQuery(hubBootstrapQuery('ws', 'tok'));
    qc.setQueryData(['other'], 1);
    mockedHubs.mockRejectedValue(new HubApiError('Login necessário.', 401, 'login_required'));
    await handleAppLoginRequired(qc, loginRequired());
    expect(getAppSession()).toBeNull();
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    expect(nav).toHaveBeenCalledWith('/hub/app', undefined);
  });

  it('app_hubs answers a list: keeps the session, drops bootstrap, goes to Seus Hubs', async () => {
    const qc = createHubQueryClient();
    await qc.fetchQuery(hubBootstrapQuery('ws', 'tok'));
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
    qc.setQueryData(['other'], 1);
    mockedHubs.mockResolvedValue({ hubs: [] } as never);

    await handleAppLoginRequired(qc, loginRequired());

    expect(getAppSession()).toBe('app-sess');
    expect(qc.getQueryCache().findAll({ queryKey: ['hub-bootstrap'] })).toHaveLength(0);
    expect(qc.getQueryData(['other'])).toBe(1);
    expect(nav).toHaveBeenCalledWith('/hub/app', { fromHub: true });

    // Re-opening the same Hub fetches bootstrap again instead of replaying the cache.
    await qc.fetchQuery(hubBootstrapQuery('ws', 'tok'));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  });

  it('any other app_hubs failure keeps the session and goes to Seus Hubs', async () => {
    const qc = createHubQueryClient();
    mockedHubs.mockRejectedValue(new HubApiError('HTTP 500', 500));
    await handleAppLoginRequired(qc, loginRequired());
    expect(getAppSession()).toBe('app-sess');
    expect(nav).toHaveBeenCalledWith('/hub/app', { fromHub: true });
  });

  it('two calls in flight share one app_hubs refetch and one navigation', async () => {
    const qc = createHubQueryClient();
    let resolve!: (v: unknown) => void;
    mockedHubs.mockReturnValue(new Promise((r) => (resolve = r)) as never);
    const a = handleAppLoginRequired(qc, loginRequired());
    const b = handleAppLoginRequired(qc, loginRequired());
    resolve({ hubs: [] });
    await Promise.all([a, b]);
    expect(mockedHubs).toHaveBeenCalledTimes(1);
    expect(nav).toHaveBeenCalledTimes(1);

    // Released afterwards: a later refusal refetches again.
    mockedHubs.mockResolvedValue({ hubs: [] } as never);
    await handleAppLoginRequired(qc, loginRequired());
    expect(mockedHubs).toHaveBeenCalledTimes(2);
  });

  it('app_hubs 401 about a session replaced meanwhile: keeps the new one, no navigation', async () => {
    const qc = createHubQueryClient();
    let reject!: (e: unknown) => void;
    mockedHubs.mockReturnValue(new Promise((_, r) => (reject = r)) as never);
    const pending = handleAppLoginRequired(qc, loginRequired());
    await vi.waitFor(() => expect(mockedHubs).toHaveBeenCalledTimes(1));
    setAppSession('newer-sess');
    const refusal = new HubApiError('Login necessário.', 401, 'login_required');
    Object.defineProperty(refusal, 'sentFingerprint', { value: tokenFingerprint('app-sess') });
    reject(refusal);
    await pending;
    expect(getAppSession()).toBe('newer-sess');
    expect(nav).not.toHaveBeenCalled();
  });

  it('handleLoginRequired delegates to it in app mode and touches nothing else', async () => {
    const qc = createHubQueryClient();
    mockedHubs.mockResolvedValue({ hubs: [] } as never);
    handleLoginRequired(qc, loginRequired({ sentFrom: 'app' }));
    await vi.waitFor(() => expect(nav).toHaveBeenCalledWith('/hub/app', { fromHub: true }));
    expect(getAppSession()).toBe('app-sess');
  });
});
