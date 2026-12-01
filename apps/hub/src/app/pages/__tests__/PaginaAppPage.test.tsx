import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPage: vi.fn() };
});
import { fetchPage } from '../../../api';
import { HubApiError } from '../../../api';
import { PaginaAppPage } from '../PaginaAppPage';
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

const mPage = vi.mocked(fetchPage);
const show = () => renderAt('paginas/42', 'paginas/:pageId', <PaginaAppPage />);
const page = (content: unknown[]) =>
  ({
    page: { id: '42', title: 'Plano Editorial', display_order: 1, created_at: '', content },
  }) as never;

describe('PaginaAppPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('puts the page title in the nav bar and renders the blocks', async () => {
    mPage.mockResolvedValue(page([{ type: 'markdown', content: '## Título\n\nCorpo' }]));
    show();
    expect(await screen.findByRole('heading', { name: 'Título' })).toBeInTheDocument();
    expect(screen.getByText('Corpo')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('Plano Editorial'));
  });

  it('neutralizes a javascript: link and image', async () => {
    mPage.mockResolvedValue(
      page([
        { type: 'link', content: 'Clique', href: 'javascript:alert(1)' },
        { type: 'image', content: 'javascript:alert(2)' },
      ]),
    );
    const { container } = show();
    const a = await screen.findByText('Clique');
    expect(a.getAttribute('href')).toBe('#');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('#');
  });

  it('shows not found with a link back', async () => {
    mPage.mockResolvedValue({ page: null } as never);
    show();
    expect(await screen.findByText('Página não encontrada.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver as páginas' })).toHaveAttribute(
      'href',
      `${BASE}/paginas`,
    );
  });

  it('shows the error and retries', async () => {
    mPage.mockRejectedValueOnce(new Error('boom'));
    show();
    expect(await screen.findByText('Não foi possível carregar.')).toBeInTheDocument();
    mPage.mockResolvedValue(page([{ type: 'text', content: 'Olá' }]));
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Olá')).toBeInTheDocument();
  });

  it('treats a 404 as not found with a link back, without retry', async () => {
    mPage.mockRejectedValue(new HubApiError('gone', 404));
    show();
    expect(await screen.findByText('Página não encontrada.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver as páginas' })).toHaveAttribute(
      'href',
      `${BASE}/paginas`,
    );
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });
});
