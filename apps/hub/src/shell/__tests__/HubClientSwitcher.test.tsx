import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return { ...actual, fetchAccountHubs: vi.fn() };
});

import { fetchAccountHubs, HubApiError } from '../../api';
import { HubContext } from '../../HubContext';
import {
  getHubAccountSession,
  setHubAccountSession,
  setHubSession,
  tokenFingerprint,
} from '../../lib/hubSession';
import { resetStaffSessionEnded, useStaffSessionEnded } from '../../lib/staffSessionEnded';
import type { HubAccountHub, HubBootstrap } from '../../types';
import { HubClientSwitcher } from '../HubClientSwitcher';

const mockedHubs = vi.mocked(fetchAccountHubs);
const CURRENT = '11111111-2222-4333-8444-555555555555';

function hub(n: number, over: Partial<HubAccountHub> = {}): HubAccountHub {
  return {
    cliente_id: n,
    client_name: `Cliente ${n}`,
    workspace_name: 'Studio Aurora',
    workspace_slug: 'aurora',
    brand_color: null,
    logo_url: null,
    state: 'open',
    role: 'staff',
    token: `${String(n).padStart(8, '0')}-2222-4333-8444-555555555555`,
    ...over,
  };
}

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname}</div>;
}

function EndedProbe() {
  const ended = useStaffSessionEnded();
  return <div data-testid="ended">{ended.ended ? `ended:${ended.link}` : 'live'}</div>;
}

function refusedFor(token: string) {
  const e = new HubApiError('Login necessário.', 401, 'login_required');
  Object.defineProperty(e, 'sentFingerprint', { value: tokenFingerprint(token) });
  return e;
}

function mount(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  const value = {
    bootstrap: {
      workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
    } as HubBootstrap,
    token: CURRENT,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'staff', nome: 'Marina' } as const,
    readOnly: true,
  };
  render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <HubClientSwitcher />
                  <Where />
                  <EndedProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetStaffSessionEnded();
  setHubAccountSession({ token: 'crm-tok', source: 'crm' });
  mockedHubs.mockReset();
});
afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('HubClientSwitcher', () => {
  it('lists only staff open entries; choosing one on /aprovacoes/123 navigates to that client /aprovacoes', async () => {
    mockedHubs.mockResolvedValue({
      person_email: 'm@a.com',
      staff: true,
      hubs: [
        hub(2),
        hub(3, { state: 'paused' }),
        hub(4, { role: 'client' }),
        hub(5, { token: undefined }),
      ],
    });
    mount('/aurora/hub/11111111222243338444555555555555/aprovacoes/123');
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    expect(screen.getByText('Cliente 2')).toBeTruthy();
    expect(screen.queryByText('Cliente 3')).toBeNull();
    expect(screen.queryByText('Cliente 4')).toBeNull();
    fireEvent.click(screen.getByText('Cliente 2'));
    expect(screen.getByTestId('where').textContent).toBe(
      '/aurora/hub/00000002222243338444555555555555/aprovacoes',
    );
  });

  it('a pathname that still carries the hyphenated token keeps the section', async () => {
    mockedHubs.mockResolvedValue({ person_email: 'm@a.com', staff: true, hubs: [hub(2)] });
    mount(`/aurora/hub/${CURRENT}/postagens/7`);
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    fireEvent.click(screen.getByText('Cliente 2'));
    expect(screen.getByTestId('where').textContent).toBe(
      '/aurora/hub/00000002222243338444555555555555/postagens',
    );
  });

  it('each agency group is a labelled group', async () => {
    mockedHubs.mockResolvedValue({
      person_email: 'm@a.com',
      staff: true,
      hubs: [
        hub(2, { workspace_name: 'Studio A', workspace_slug: 'a' }),
        hub(3, { workspace_name: 'Studio B', workspace_slug: 'b' }),
      ],
    });
    mount('/aurora/hub/11111111222243338444555555555555');
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    expect(screen.getByRole('group', { name: 'Studio A' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Studio B' })).toBeTruthy();
  });

  it('a section that is not a fixed child path goes to the Hub home', async () => {
    mockedHubs.mockResolvedValue({ person_email: 'm@a.com', staff: true, hubs: [hub(2)] });
    mount('/aurora/hub/11111111222243338444555555555555/qualquer-coisa');
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    fireEvent.click(screen.getByText('Cliente 2'));
    expect(screen.getByTestId('where').textContent).toBe(
      '/aurora/hub/00000002222243338444555555555555',
    );
  });

  it('more than 8 entries: the search field filters by client name', async () => {
    mockedHubs.mockResolvedValue({
      person_email: 'm@a.com',
      staff: true,
      hubs: Array.from({ length: 10 }, (_, i) => hub(i + 2)),
    });
    mount('/aurora/hub/11111111222243338444555555555555');
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar cliente' }), {
      target: { value: 'cliente 7' },
    });
    expect(screen.getByText('Cliente 7')).toBeTruthy();
    expect(screen.queryByText('Cliente 2')).toBeNull();
  });

  it('8 or fewer entries: no search field', async () => {
    mockedHubs.mockResolvedValue({
      person_email: 'm@a.com',
      staff: true,
      hubs: [hub(2), hub(3)],
    });
    mount('/aurora/hub/11111111222243338444555555555555');
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('two agencies with the same name stay in separate groups', async () => {
    mockedHubs.mockResolvedValue({
      person_email: 'm@a.com',
      staff: true,
      hubs: [
        hub(2, { workspace_name: 'Studio', workspace_slug: 'a' }),
        hub(3, { workspace_name: 'Studio', workspace_slug: 'b' }),
      ],
    });
    mount('/aurora/hub/11111111222243338444555555555555');
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de cliente' }));
    expect(screen.getAllByText('Studio')).toHaveLength(2);
  });

  it('app_hubs 401: renders nothing', async () => {
    mockedHubs.mockRejectedValue(new HubApiError('Login necessário.', 401, 'login_required'));
    mount('/aurora/hub/11111111222243338444555555555555');
    await waitFor(() => expect(mockedHubs).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('button', { name: 'Trocar de cliente' })).toBeNull();
  });

  it('app_hubs 401 for a login session still stored: cleared, and the team view it backed ends here (no anonymous reads)', async () => {
    window.history.replaceState(null, '', '/aurora/hub/11111111222243338444555555555555');
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedHubs.mockRejectedValue(refusedFor('login-tok'));
    mount('/aurora/hub/11111111222243338444555555555555');
    await waitFor(() => expect(getHubAccountSession()).toBeNull());
    expect(screen.getByTestId('ended').textContent).toBe(`ended:${CURRENT}`);
  });

  it('app_hubs 401 for a login session while the view runs on a per-link entry: cleared, the view goes on', async () => {
    window.history.replaceState(null, '', '/aurora/hub/11111111222243338444555555555555');
    setHubSession('link-tok');
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedHubs.mockRejectedValue(refusedFor('login-tok'));
    mount('/aurora/hub/11111111222243338444555555555555');
    await waitFor(() => expect(getHubAccountSession()).toBeNull());
    expect(screen.getByTestId('ended').textContent).toBe('live');
  });

  it('app_hubs 401 about a token no longer stored (another tab signed in again): the new session is kept', async () => {
    setHubAccountSession({ token: 'login-new', source: 'login' });
    mockedHubs.mockRejectedValue(refusedFor('login-old'));
    mount('/aurora/hub/11111111222243338444555555555555');
    await waitFor(() => expect(mockedHubs).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(getHubAccountSession()?.token).toBe('login-new');
    expect(screen.getByTestId('ended').textContent).toBe('live');
  });

  it('app_hubs 401 for a crm record: never cleared from here', async () => {
    mockedHubs.mockRejectedValue(refusedFor('crm-tok'));
    mount('/aurora/hub/11111111222243338444555555555555');
    await waitFor(() => expect(mockedHubs).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(getHubAccountSession()?.token).toBe('crm-tok');
  });

  it('no account session: no request, renders nothing', async () => {
    window.localStorage.clear();
    mount('/aurora/hub/11111111222243338444555555555555');
    await new Promise((r) => setTimeout(r, 30));
    expect(mockedHubs).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Trocar de cliente' })).toBeNull();
  });
});
