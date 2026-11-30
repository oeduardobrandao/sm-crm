import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchAccountHubs: vi.fn() };
});

import { fetchAccountHubs } from '../../../api';
import { HubContext } from '../../../HubContext';
import { resetAppSessionForTests, setAppSession } from '../../appSession';
import type { HubAccountHub, HubAccountHubs, HubBootstrap } from '../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { MaisPage } from '../MaisPage';

const mockedHubs = vi.mocked(fetchAccountHubs);
const COMPACT = '11111111222243338444555555555555';
const BASE = `/aurora/hub/${COMPACT}`;

function hub(over: Partial<HubAccountHub> = {}): HubAccountHub {
  return {
    cliente_id: 1,
    client_name: 'Clínica Vida',
    workspace_name: 'Studio Aurora',
    workspace_slug: 'aurora',
    brand_color: null,
    logo_url: null,
    state: 'open',
    role: 'client',
    token: '11111111-2222-4333-8444-555555555555',
    ...over,
  };
}

function Probe() {
  const loc = useLocation();
  return (
    <div data-testid="probe">
      {loc.pathname}|{JSON.stringify(loc.state)}
    </div>
  );
}

function renderMais(feature_agenda: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { feature_agenda, feature_mensagens: true } as unknown as HubBootstrap,
    token: '11111111-2222-4333-8444-555555555555',
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  };
  return render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[`${BASE}/mais`]}>
          <Routes>
            <Route path="/:workspace/hub/:token">
              <Route index element={<div>Hub home</div>} />
              <Route path="mais" element={<MaisPage />} />
            </Route>
            <Route path="*" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('MaisPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.localStorage.clear();
    resetAppSessionForTests();
    setAppSession('tok');
    mockedHubs.mockReset().mockResolvedValue({
      person_email: 'a@b.co',
      staff: false,
      hubs: [hub()],
    } as HubAccountHubs);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('lists only the sections the workspace has', async () => {
    renderMais(false);
    expect(await screen.findByRole('link', { name: /Relatórios/ })).toBeInTheDocument();
    for (const name of ['Ideias', 'Briefing', 'Marca', 'Páginas']) {
      expect(screen.getByRole('link', { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.queryByRole('link', { name: /Agenda/ })).not.toBeInTheDocument();
  });

  it('shows Agenda with the feature, linking into the Hub', async () => {
    renderMais(true);
    const link = await screen.findByRole('link', { name: /Agenda/ });
    expect(link).toHaveAttribute('href', `${BASE}/agenda`);
  });

  it('hides Trocar de Hub with a single Hub and shows Ajustes', async () => {
    renderMais(true);
    await screen.findByRole('link', { name: /Agenda/ });
    await waitFor(() => expect(mockedHubs).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Trocar de Hub/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ajustes/ })).toBeInTheDocument();
  });

  it('shows Trocar de Hub with several Hubs and goes to the entry with fromHub', async () => {
    mockedHubs.mockResolvedValue({
      person_email: 'a@b.co',
      staff: false,
      hubs: [hub(), hub({ cliente_id: 2, client_name: 'Outra' })],
    } as HubAccountHubs);
    renderMais(true);
    fireEvent.click(await screen.findByRole('button', { name: /Trocar de Hub/ }));
    expect(await screen.findByTestId('probe')).toHaveTextContent('/hub/app|{"fromHub":true}');
  });

  it('Ajustes opens with the Mais path as back target', async () => {
    renderMais(true);
    fireEvent.click(await screen.findByRole('button', { name: /Ajustes/ }));
    expect(await screen.findByTestId('probe')).toHaveTextContent(
      `/hub/app/ajustes|{"back":"${BASE}/mais"}`,
    );
  });

  it('rows carry no right-hand value', async () => {
    const { container } = renderMais(true);
    await screen.findByRole('link', { name: /Agenda/ });
    expect(container.querySelector('.phone-cell__value')).toBeNull();
  });

  it('outside app mode redirects to the Hub home', async () => {
    window.sessionStorage.clear();
    renderMais(true);
    expect(await screen.findByText('Hub home')).toBeInTheDocument();
  });
});
