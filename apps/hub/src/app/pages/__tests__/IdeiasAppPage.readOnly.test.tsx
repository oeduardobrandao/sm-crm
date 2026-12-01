import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', () => ({ fetchIdeias: vi.fn() }));
vi.mock('../ideias/IdeiaFormSheet', () => ({
  IdeiaFormSheet: () => <div data-testid="form-sheet" />,
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../../packages/i18n/locales/pt/hubIdeas.json';
import { fetchIdeias } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap, HubIdeia } from '../../../types';
import { IdeiasAppPage } from '../IdeiasAppPage';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const IDEIA: HubIdeia = {
  id: 'i1',
  titulo: 'Bastidores',
  descricao: 'Mostrar a equipe trabalhando',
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

function ChromeProbe() {
  const chrome = useAppChromeState();
  return <div data-testid="chrome">{chrome.trailing}</div>;
}

function renderStaff() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { cliente_nome: 'Aurora' } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'staff' as const, nome: 'Eq' },
    readOnly: true,
  };
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <ChromeProbe />
          <MemoryRouter initialEntries={[`${BASE}/ideias`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="ideias" element={<IdeiasAppPage onOpenIdeia={() => undefined} />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('IdeiasAppPage (staff, read only)', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
    await i18n.changeLanguage('pt');
  });

  it('a list: rows still open, no "+" and no form sheet (Review Focus 8)', async () => {
    vi.mocked(fetchIdeias).mockResolvedValue({ ideias: [IDEIA] });
    renderStaff();
    const row = await screen.findByRole('link', { name: /Bastidores/ });
    expect(row).toHaveAttribute('href', `${BASE}/ideias?ideia=i1`);
    expect(within(screen.getByTestId('chrome')).queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('form-sheet')).toBeNull();
  });

  it('empty: the title without the "Adicionar ideia" cell', async () => {
    vi.mocked(fetchIdeias).mockResolvedValue({ ideias: [] });
    renderStaff();
    expect(await screen.findByText('Nenhuma ideia ainda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar ideia' })).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
