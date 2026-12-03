import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', () => ({ fetchIdeias: vi.fn() }));
vi.mock('../ideias/IdeiaFormSheet', () => ({ IdeiaFormSheet: () => null }));
vi.mock('../IdeiaAppPage', () => ({
  IdeiaAppPage: ({ ideiaId }: { ideiaId: string }) => (
    <p data-testid="ideia-page">ideia:{ideiaId}</p>
  ),
}));
vi.mock('../../ui/scroller', () => ({
  getScrollY: vi.fn(() => 420),
  scrollToY: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../../packages/i18n/locales/pt/hubIdeas.json';
import { fetchIdeias } from '../../../api';
import { HubContext } from '../../../HubContext';
import { getScrollY, scrollToY } from '../../ui/scroller';
import { AppChromeProvider } from '../../ui/AppChromeContext';
import type { HubBootstrap, HubIdeia } from '../../../types';
import { IdeiasRoute } from '../IdeiasRoute';

const mFetch = vi.mocked(fetchIdeias);
const mScrollTo = vi.mocked(scrollToY);
const mGetScroll = vi.mocked(getScrollY);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const IDEIA: HubIdeia = {
  id: 'i1',
  titulo: 'Bastidores',
  descricao: null,
  links: [],
  tipo: 'ideia',
  status: 'nova',
  comentario_agencia: null,
  comentario_autor_id: null,
  comentario_at: null,
  comentario_autor: null,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
  ideia_reactions: [],
  images: [],
  origem: 'cliente',
  audio: null,
};

function Probe() {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div data-testid="probe" data-search={loc.search}>
      <button type="button" onClick={() => navigate(-1)}>
        probe back
      </button>
      <button type="button" onClick={() => navigate(`${BASE}/ideias?ideia=i1`)}>
        probe open
      </button>
    </div>
  );
}

function renderRoute(path = `${BASE}/ideias`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { cliente_nome: 'Aurora' } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  };
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <MemoryRouter initialEntries={[path]}>
            <Probe />
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="ideias" element={<IdeiasRoute />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('IdeiasRoute', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mFetch.mockReset().mockResolvedValue({ ideias: [IDEIA] });
    mScrollTo.mockReset();
    mGetScroll.mockReset().mockReturnValue(420);
  });

  it('a valid ?ideia= renders the Ideia page', () => {
    renderRoute(`${BASE}/ideias?ideia=%20i1%20`);
    expect(screen.getByTestId('ideia-page')).toHaveTextContent('ideia:i1');
  });

  it('an empty ?ideia= renders the list', async () => {
    renderRoute(`${BASE}/ideias?ideia=%20`);
    expect(await screen.findByRole('link', { name: /Bastidores/ })).toBeInTheDocument();
    expect(screen.queryByTestId('ideia-page')).toBeNull();
  });

  it('restores the scroll saved on a row tap when the param goes away, once per tap', async () => {
    renderRoute();
    fireEvent.click(await screen.findByRole('link', { name: /Bastidores/ }));
    expect(screen.getByTestId('ideia-page')).toHaveTextContent('ideia:i1');
    expect(mGetScroll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'probe back' }));
    expect(await screen.findByRole('link', { name: /Bastidores/ })).toBeInTheDocument();
    expect(mScrollTo).toHaveBeenLastCalledWith(420);

    // An Ideia reached another way (not a row tap) returns to the top.
    mScrollTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'probe open' }));
    expect(screen.getByTestId('ideia-page')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'probe back' }));
    await screen.findByRole('link', { name: /Bastidores/ });
    expect(mScrollTo).toHaveBeenLastCalledWith(0);
  });
});
