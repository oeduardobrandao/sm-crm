import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return { ...actual, fetchAccountHubs: vi.fn(), logoutHub: vi.fn() };
});

import { fetchAccountHubs } from '../../../../api';
import { hubAccountHubsQuery } from '../../../../queries';
import { getAppSession, resetAppSessionForTests, setAppSession } from '../../../appSession';
import { holdPushTap, isPushTapInProgress, resetPushTapForTests } from '../../../mode';
import { createTapRouter } from '../../../native/pushTap';
import type { HubAccountHubs } from '../../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { AppEntryPage, resetEntryAutoSkipForTests } from '../AppEntryPage';

// Cold start of the shell with a push tap: the entry (/hub/app) and the tap race. The real
// Seus Hubs under a data router, with the tap's target a lazy route that is still loading.

const mockedHubs = vi.mocked(fetchAccountHubs);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const COMPACT = '11111111222243338444555555555555';
const HUB = `/aurora/hub/${COMPACT}`;
const TARGET = `${HUB}/aprovacoes/12`;

function answer(): HubAccountHubs {
  return {
    person_email: 'marina@clinicavida.com.br',
    staff: false,
    hubs: [
      {
        cliente_id: 1,
        client_name: 'Clínica Vida',
        workspace_name: 'Studio Aurora',
        workspace_slug: 'aurora',
        brand_color: null,
        logo_url: null,
        state: 'open',
        role: 'client',
        token: TOKEN,
      },
    ],
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function Probe() {
  const loc = useLocation();
  return <div data-testid="probe">{loc.pathname}</div>;
}

function Target() {
  return <div data-testid="target">target</div>;
}

function setup(eagerTarget = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const lazyTarget = deferred<{ Component: () => JSX.Element }>();
  const router = createMemoryRouter(
    [
      { path: '/hub/app', element: <AppEntryPage /> },
      { path: '/:workspace/hub/:token', element: <Probe /> },
      eagerTarget
        ? { path: '/:workspace/hub/:token/aprovacoes/:postId', element: <Target /> }
        : { path: '/:workspace/hub/:token/aprovacoes/:postId', lazy: () => lazyTarget.promise },
    ],
    { initialEntries: ['/hub/app'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // The same deps nativeBoot gives the tap router.
  const routeTap = createTapRouter({
    getSession: getAppSession,
    async hubs(fresh) {
      if (fresh) return queryClient.fetchQuery({ ...hubAccountHubsQuery(), staleTime: 0 });
      const cached = queryClient.getQueryData<HubAccountHubs>(['hub-account-hubs']);
      if (!cached) throw new Error('not cached');
      return cached;
    },
    navigate: (to, state) => router.navigate(to, { state }),
  });
  return { router, routeTap, lazyTarget };
}

async function landTarget(lazyTarget: ReturnType<typeof setup>['lazyTarget']) {
  await act(async () => {
    lazyTarget.resolve({ Component: Target });
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('Seus Hubs auto-skip vs a cold-start push tap', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    resetEntryAutoSkipForTests();
    resetPushTapForTests();
    mockedHubs.mockReset();
    setAppSession('sess');
  });
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
    resetPushTapForTests();
  });

  it('a tap issued before the Hubs list settles lands on its target, not the Hub home', async () => {
    const list = deferred<HubAccountHubs>();
    mockedHubs.mockReturnValue(list.promise);
    const { router, routeTap, lazyTarget } = setup();
    expect(
      await screen.findByRole('status', { name: 'Carregando seus Hubs...' }),
    ).toBeInTheDocument();

    const routed = routeTap({ clienteId: 1, path: 'aprovacoes/12', at: Date.now() });
    await act(async () => {
      list.resolve(answer());
      await new Promise((r) => setTimeout(r, 0));
    });
    await landTarget(lazyTarget);
    await act(async () => {
      await routed;
    });

    await waitFor(() => expect(router.state.location.pathname).toBe(TARGET));
    expect(screen.getByTestId('target')).toBeInTheDocument();
    expect(isPushTapInProgress()).toBe(false);
  });

  it('a tap whose route needs no loading (settles in microtasks) still wins over the skip', async () => {
    const list = deferred<HubAccountHubs>();
    mockedHubs.mockReturnValue(list.promise);
    const { router, routeTap } = setup(true);
    expect(
      await screen.findByRole('status', { name: 'Carregando seus Hubs...' }),
    ).toBeInTheDocument();

    const routed = routeTap({ clienteId: 1, path: 'aprovacoes/12', at: Date.now() });
    await act(async () => {
      list.resolve(answer());
      await routed;
      await new Promise((r) => setTimeout(r, 0));
    });

    await waitFor(() => expect(screen.getByTestId('target')).toBeInTheDocument());
    expect(router.state.location.pathname).toBe(TARGET);
  });

  it('a tap already navigating to a lazy route is not replaced by the skip', async () => {
    const list = deferred<HubAccountHubs>();
    mockedHubs.mockReturnValue(list.promise);
    const { router, lazyTarget } = setup();
    expect(
      await screen.findByRole('status', { name: 'Carregando seus Hubs...' }),
    ).toBeInTheDocument();

    // No hold: only the router's own navigation state guards this window.
    let nav!: Promise<void>;
    act(() => {
      nav = router.navigate(TARGET);
    });
    expect(router.state.navigation.state).toBe('loading');
    await act(async () => {
      list.resolve(answer());
      await new Promise((r) => setTimeout(r, 0));
    });
    await landTarget(lazyTarget);
    await act(async () => {
      await nav;
    });

    expect(router.state.location.pathname).toBe(TARGET);
  });

  it('a tap that ends without navigating lets the skip run: never a blank page', async () => {
    mockedHubs.mockResolvedValue(answer());
    const hold = holdPushTap();
    const { router } = setup();
    expect(await screen.findByRole('heading', { name: 'Seus Hubs' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/hub/app');

    act(() => hold.release());
    await waitFor(() => expect(router.state.location.pathname).toBe(HUB));
  });
});
