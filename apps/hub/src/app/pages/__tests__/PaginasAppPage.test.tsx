import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPages: vi.fn() };
});
import { fetchPages } from '../../../api';
import { PaginasAppPage } from '../PaginasAppPage';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap } from '../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function ChromeTitle() {
  return <div data-testid="title">{useAppChromeState().title ?? ''}</div>;
}

function renderAt(path: string, route: string, el: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { cliente_nome: 'Clínica Vida' } as unknown as HubBootstrap,
    token: TOKEN,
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
        <AppChromeProvider>
          <ChromeTitle />
          <MemoryRouter initialEntries={[`${BASE}/${path}`]}>
            <Routes>
              <Route path={`/:workspace/hub/:token/${route}`} element={el} />
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  await i18n.changeLanguage('pt');
});

const mPages = vi.mocked(fetchPages);
const show = () => renderAt('paginas', 'paginas', <PaginasAppPage />);

describe('PaginasAppPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists the pages as links to paginas/<id>', async () => {
    mPages.mockResolvedValue({ pages: [{ id: '42', title: 'Plano Editorial' }] } as never);
    show();
    const link = await screen.findByRole('link', { name: /Plano Editorial/ });
    expect(link).toHaveAttribute('href', `${BASE}/paginas/42`);
    expect(screen.getByTestId('title')).toHaveTextContent('Páginas');
  });

  it('shows the empty text', async () => {
    mPages.mockResolvedValue({ pages: [] } as never);
    show();
    expect(await screen.findByText('Nenhuma página foi criada ainda.')).toBeInTheDocument();
  });

  it('shows the error and retries', async () => {
    mPages.mockRejectedValueOnce(new Error('boom'));
    show();
    expect(await screen.findByText('Não foi possível carregar.')).toBeInTheDocument();
    mPages.mockResolvedValue({ pages: [{ id: '1', title: 'Guia' }] } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Guia')).toBeInTheDocument();
  });
});
