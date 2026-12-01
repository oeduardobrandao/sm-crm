import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', () => ({ fetchIdeias: vi.fn() }));
vi.mock('../ideias/IdeiaFormSheet', () => ({
  IdeiaFormSheet: ({ open, editing }: { open: boolean; editing: unknown }) =>
    open ? <div data-testid="form-sheet" data-editing={editing === null ? 'null' : 'set'} /> : null,
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../../packages/i18n/locales/pt/hubIdeas.json';
import { fetchIdeias } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap, HubIdeia, IdeiaImage } from '../../../types';
import { IdeiasAppPage } from '../IdeiasAppPage';

const mFetch = vi.mocked(fetchIdeias);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function img(n: number): IdeiaImage {
  return {
    id: n,
    file_id: 100 + n,
    url: `https://cdn.test/full-${n}.jpg`,
    thumbnail_url: null,
    blur_data_url: null,
    width: 800,
    height: 600,
    sort_order: n,
  };
}

function ideia(over: Partial<HubIdeia> = {}): HubIdeia {
  return {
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
    ...over,
  };
}

function ChromeProbe() {
  const chrome = useAppChromeState();
  return (
    <div data-testid="chrome" data-back={chrome.backTo ?? ''}>
      {chrome.trailing}
    </div>
  );
}

function renderList(onOpenIdeia = vi.fn()) {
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
          <ChromeProbe />
          <MemoryRouter initialEntries={[`${BASE}/ideias`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="ideias" element={<IdeiasAppPage onOpenIdeia={onOpenIdeia} />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return onOpenIdeia;
}

const plus = () =>
  within(screen.getByTestId('chrome')).queryByRole('button', { name: 'Nova ideia' });

describe('IdeiasAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mFetch.mockReset();
  });

  it('rows in server order with title, description, tag, image count and status', async () => {
    mFetch.mockResolvedValue({
      ideias: [
        ideia({ id: 'b', titulo: 'Segunda', images: [img(1), img(2)], status: 'em_analise' }),
        ideia({
          id: 'a',
          titulo: 'Primeira',
          tipo: 'solicitacao',
          descricao: null,
          audio: {
            url: 'https://cdn.test/a.webm',
            mime: 'audio/webm',
            duration_seconds: 5,
            transcription_status: 'done',
            recorded_at: '2026-11-01T00:00:00.000Z',
            transcript: null,
          },
          images: [img(1)],
        }),
        ideia({ id: 'c', titulo: 'Terceira', origem: 'agencia', status: 'convertida' }),
        ideia({ id: 'd', titulo: 'Quarta', descricao: null }),
      ],
    });
    const onOpen = renderList();

    const rows = await screen.findAllByRole('link');
    expect(
      rows.map((r) => within(r).getByText(/Segunda|Primeira|Terceira|Quarta/).textContent),
    ).toEqual(['Segunda', 'Primeira', 'Terceira', 'Quarta']);
    expect(rows[0]).toHaveAttribute('href', `${BASE}/ideias?ideia=b`);
    expect(rows[0]).toHaveTextContent('Mostrar a equipe trabalhando');
    expect(rows[0]).toHaveTextContent('2 imagens');
    expect(rows[0]).toHaveTextContent('Em análise');
    expect(rows[0]).not.toHaveTextContent('Solicitação');

    // Audio only: the subtitle says "Áudio"; a request carries its tag.
    expect(rows[1]).toHaveTextContent('Áudio');
    expect(rows[1]).toHaveTextContent('Solicitação');
    expect(rows[1]).toHaveTextContent('1 imagem');
    expect(rows[1]).not.toHaveTextContent('1 imagens');
    expect(rows[1]).toHaveTextContent('Nova');

    expect(rows[2]).toHaveTextContent('Sugestão da agência');
    expect(rows[2]).toHaveTextContent('Em andamento');
    expect(rows[2]).not.toHaveTextContent('imagem');

    // Nothing but a title: no empty subtitle line.
    expect(rows[3]).toHaveTextContent(/^QuartaNova$/);
    expect(rows[3].querySelector('.phone-cell__subtitle')).toBeNull();

    // The list is a tab-section root: no back override.
    expect(screen.getByTestId('chrome')).toHaveAttribute('data-back', '');

    fireEvent.click(rows[1]);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('"+" opens the form sheet for a new idea', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderList();
    await screen.findByText('Bastidores');
    expect(screen.queryByTestId('form-sheet')).toBeNull();
    fireEvent.click(plus()!);
    expect(screen.getByTestId('form-sheet')).toHaveAttribute('data-editing', 'null');
  });

  it('empty: "Nenhuma ideia ainda" and an "Adicionar ideia" cell that opens the sheet', async () => {
    mFetch.mockResolvedValue({ ideias: [] });
    renderList();
    expect(await screen.findByText('Nenhuma ideia ainda')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ideia' }));
    expect(screen.getByTestId('form-sheet')).toHaveAttribute('data-editing', 'null');
  });

  it('loading shows a note and no error', () => {
    mFetch.mockImplementation(() => new Promise(() => undefined));
    renderList();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando');
    expect(screen.queryByText('Erro ao carregar ideias')).toBeNull();
  });

  it('a 4xx shows the error cell without retrying; "Tentar novamente" refetches', async () => {
    mFetch.mockRejectedValueOnce(new Error('HTTP 404'));
    renderList();
    expect(await screen.findByText('Erro ao carregar ideias')).toBeInTheDocument();
    expect(screen.getByText('HTTP 404')).toBeInTheDocument();
    expect(mFetch).toHaveBeenCalledTimes(1);

    mFetch.mockResolvedValue({ ideias: [ideia()] });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Bastidores')).toBeInTheDocument();
    expect(mFetch).toHaveBeenCalledTimes(2);
  });

  it('login_required is not retried', async () => {
    mFetch.mockRejectedValue(Object.assign(new Error('Faça login'), { code: 'login_required' }));
    renderList();
    expect(await screen.findByText('Erro ao carregar ideias')).toBeInTheDocument();
    expect(mFetch).toHaveBeenCalledTimes(1);
  });

  it('a 5xx is retried (the web rule)', async () => {
    mFetch.mockRejectedValueOnce(new Error('HTTP 503'));
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderList();
    expect(await screen.findByText('Bastidores', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(mFetch).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByText('Erro ao carregar ideias')).toBeNull());
  });
});
