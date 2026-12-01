import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPosts: vi.fn(), fetchOlderPosts: vi.fn() };
});
const { scrollListeners } = vi.hoisted(() => ({ scrollListeners: new Set<() => void>() }));
vi.mock('../../ui/scroller', () => ({
  getScrollY: vi.fn(() => 0),
  scrollToY: vi.fn(),
  scrollHeight: vi.fn(() => 0),
  scrollToBottom: vi.fn(),
  viewportHeight: vi.fn(() => 800),
  onScroll: vi.fn((cb: () => void) => {
    scrollListeners.add(cb);
    return () => scrollListeners.delete(cb);
  }),
}));

/** Fires the stubbed scroller's listeners, as a real scroll would. */
function fireScroll() {
  scrollListeners.forEach((cb) => cb());
}

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import ptHubPostCard from '../../../../../../packages/i18n/locales/pt/hubPostCard.json';
import { fetchOlderPosts, fetchPosts } from '../../../api';
import { HubContext } from '../../../HubContext';
import { HUB_POSTS_KEY } from '../../../queries';
import type { HubPost, HubPostMedia, HubPostsResponse } from '../../../types';
import { getScrollY, scrollToY } from '../../ui/scroller';
import { clearPostagensViews, savePostagensView } from '../postagens/viewState';
import { PostagensAppPage } from '../PostagensAppPage';

const mPosts = vi.mocked(fetchPosts);
const mOlder = vi.mocked(fetchOlderPosts);
const mScrollY = vi.mocked(getScrollY);
const mScrollTo = vi.mocked(scrollToY);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const COMPACT = '11111111222243338444555555555555';
const BASE = `/aurora/hub/${COMPACT}/postagens`;

const MEDIA: HubPostMedia = {
  id: 100,
  post_id: 1,
  kind: 'image',
  mime_type: 'image/jpeg',
  url: 'https://cdn/img.jpg',
  thumbnail_url: null,
  width: 1080,
  height: 1350,
  duration_seconds: null,
  is_cover: false,
  sort_order: 0,
};

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 1,
    titulo: 'Post',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: 'Conteúdo',
    scheduled_at: '2026-11-15T15:00:00.000Z',
    ig_caption: null,
    instagram_permalink: null,
    published_at: null,
    publish_error: null,
    workflow_id: 1,
    workflow_titulo: 'Editorial',
    workflow_created_at: null,
    media: [{ ...MEDIA, post_id: over.id ?? 1, url: `https://cdn/${over.id ?? 1}.jpg` }],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  } as HubPost;
}

function response(posts: HubPost[], over: Partial<HubPostsResponse> = {}): HubPostsResponse {
  return {
    posts,
    postApprovals: [],
    mediaNotes: [],
    propertyValues: [],
    workflowSelectOptions: [],
    instagramProfile: null,
    ...over,
  };
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderPage(qc: QueryClient = newClient()) {
  const value = {
    bootstrap: { workspace: { name: 'Aurora', logo_url: '', brand_color: '#0f766e' } },
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  } as never;
  const result = render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[BASE]}>
          <Routes>
            <Route path="/:workspace/hub/:token/postagens" element={<PostagensAppPage />} />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { ...result, qc };
}

const tileNames = () =>
  within(screen.getByTestId('postagens-grid'))
    .getAllByRole('link')
    .map((l) => l.getAttribute('aria-label'));

function openFilters() {
  fireEvent.click(screen.getByRole('button', { name: /^Filtros/ }));
}

/** "Ver N" closes the sheet (the modal hides the page behind it from the a11y tree). */
function closeSheet(name: string) {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
}

describe('PostagensAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    i18n.addResourceBundle('pt', 'hubPostCard', ptHubPostCard, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mPosts.mockReset();
    mOlder.mockReset();
    mScrollY.mockReturnValue(0);
    clearPostagensViews();
    scrollListeners.clear();
  });

  it('renders the grid newest first, stories in the strip and out of the grid, tiles linking to the post', async () => {
    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Antigo', scheduled_at: '2026-10-10T15:00:00.000Z' }),
        post({
          id: 2,
          titulo: 'Novo',
          status: 'aprovado_cliente',
          scheduled_at: '2026-11-20T15:00:00.000Z',
        }),
        post({ id: 3, titulo: 'Story', tipo: 'stories' }),
        post({ id: 4, titulo: 'Rascunho', status: 'rascunho' }),
      ]),
    );
    renderPage();
    await screen.findByTestId('postagens-grid');
    expect(screen.getByRole('heading', { level: 1, name: 'Postagens' })).toBeInTheDocument();
    expect(screen.getByTestId('postagens-grid')).toHaveClass('hub-app-grid');
    expect(tileNames()).toEqual(['Abrir Novo, Aprovado', 'Abrir Antigo, Aguardando aprovação']);
    expect(screen.getByRole('link', { name: 'Abrir Novo, Aprovado' })).toHaveAttribute(
      'href',
      `${BASE}/2`,
    );
    const strip = screen.getByRole('list', { name: 'Stories' });
    const story = within(strip).getByRole('link', { name: 'Abrir Story, Aguardando aprovação' });
    expect(story).toHaveAttribute('href', `${BASE}/3`);
    expect(screen.queryByText('Rascunho')).not.toBeInTheDocument();
    // Cover tiles show the image and no title overlay.
    const novo = screen.getByRole('link', { name: 'Abrir Novo, Aprovado' });
    expect(novo.querySelector('img')).toHaveAttribute('src', 'https://cdn/2.jpg');
    expect(novo).not.toHaveTextContent('Novo');
    // Result count beside the filters button.
    expect(screen.getByText('3 posts')).toBeInTheDocument();
  });

  it('shows the title on a no-media tile and "Mídia removida" on an auto-cleaned one', async () => {
    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Só texto', media: [] }),
        post({
          id: 2,
          titulo: 'Limpo',
          status: 'postado',
          media: [],
          media_autocleaned_at: '2026-11-01T00:00:00.000Z',
          instagram_permalink: 'https://instagram.com/p/x',
        }),
      ]),
    );
    renderPage();
    const text = await screen.findByRole('link', { name: 'Abrir Só texto, Aguardando aprovação' });
    expect(text).toHaveTextContent('Só texto');
    const removed = screen.getByRole('link', { name: 'Abrir Limpo, Publicado' });
    expect(removed).toHaveTextContent('Mídia removida');
    expect(removed).toHaveTextContent('Limpo');
    expect(screen.queryByText('Ver no Instagram')).not.toBeInTheDocument();
  });

  it('filters by status from the sheet, counts the active filter, and Limpar restores', async () => {
    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'A', status: 'aprovado_cliente' }),
        post({ id: 2, titulo: 'B', status: 'enviado_cliente' }),
      ]),
    );
    renderPage();
    await screen.findByTestId('postagens-grid');
    openFilters();
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Aprovado (1)' }));
    // Changes apply as they are made: "Ver 1" is the real count.
    closeSheet('Ver 1');
    expect(tileNames()).toEqual(['Abrir A, Aprovado']);
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();
    openFilters();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Limpar' }),
    );
    closeSheet('Ver 2');
    expect(tileNames()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument();
  });

  it('resets the month when a refetch removes the selected month’s last post', async () => {
    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Nov', scheduled_at: '2026-11-15T15:00:00.000Z' }),
        post({ id: 2, titulo: 'Out', scheduled_at: '2026-10-15T15:00:00.000Z' }),
        post({ id: 3, titulo: 'Set', scheduled_at: '2026-09-15T15:00:00.000Z' }),
      ]),
    );
    const { qc } = renderPage();
    await screen.findByTestId('postagens-grid');
    openFilters();
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /^Mês/ }));
    fireEvent.click(await within(sheet).findByRole('button', { name: /Outubro de 2026 \(1\)/ }));
    closeSheet('Ver 1');
    expect(tileNames()).toEqual(['Abrir Out, Aguardando aprovação']);
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();

    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Nov', scheduled_at: '2026-11-15T15:00:00.000Z' }),
        post({ id: 3, titulo: 'Set', scheduled_at: '2026-09-15T15:00:00.000Z' }),
      ]),
    );
    await act(() => qc.refetchQueries({ queryKey: [HUB_POSTS_KEY, TOKEN], exact: true }));
    await waitFor(() => expect(tileNames()).toHaveLength(2));
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument();
  });

  it('loading renders no error and no grid', () => {
    mPosts.mockReturnValue(new Promise(() => undefined));
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Postagens' })).toBeInTheDocument();
    expect(screen.queryByTestId('postagens-grid')).not.toBeInTheDocument();
    expect(screen.queryByText('Erro ao carregar postagens.')).not.toBeInTheDocument();
  });

  it('a failed first load shows the error cell, and tapping it retries', async () => {
    mPosts.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Erro ao carregar postagens\./ });
    expect(retry).toHaveTextContent('Tentar novamente');
    mPosts.mockResolvedValue(response([post({ id: 1, titulo: 'Voltou' })]));
    fireEvent.click(retry);
    expect(
      await screen.findByRole('link', { name: 'Abrir Voltou, Aguardando aprovação' }),
    ).toBeInTheDocument();
  });

  it('empty shows the empty text; a filter with no match shows noResults and keeps the filters button', async () => {
    mPosts.mockResolvedValue(response([]));
    const first = renderPage();
    expect(await screen.findByText('Nenhuma postagem disponível ainda.')).toBeInTheDocument();
    first.unmount();

    mPosts.mockResolvedValue(response([post({ id: 1, titulo: 'A', status: 'enviado_cliente' })]));
    renderPage();
    await screen.findByTestId('postagens-grid');
    openFilters();
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Aprovado (0)' }));
    closeSheet('Ver 0');
    expect(screen.getByText('Nenhuma postagem encontrada para este filtro.')).toBeInTheDocument();
    // count_zero: never "0 post".
    expect(screen.getByText('0 posts')).toBeInTheDocument();
    expect(screen.queryByTestId('postagens-grid')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();
  });

  it('"Carregar posts anteriores" is the last cell, shows loading, then the error with retry', async () => {
    mPosts.mockResolvedValue(response([post({ id: 1, titulo: 'A' })], { olderCursor: 'c|0' }));
    mOlder.mockRejectedValue(new Error('x'));
    const { container } = renderPage();
    const older = await screen.findByRole('button', { name: 'Carregar posts anteriores' });
    const groups = container.querySelectorAll('.phone-group');
    expect(groups[groups.length - 1]).toContainElement(older);
    fireEvent.click(older);
    expect(await screen.findByRole('button', { name: 'Carregando…' })).toBeDisabled();
    // HISTORY_OPTS retries once, 300 ms apart: both attempts fail.
    const retry = await screen.findByRole(
      'button',
      { name: /Tentar novamente/ },
      { timeout: 3000 },
    );
    expect(mOlder).toHaveBeenCalledTimes(2);
    expect(retry).toHaveTextContent('Não foi possível carregar os posts anteriores.');
    mOlder.mockResolvedValue(response([post({ id: 9, titulo: 'Velho', status: 'postado' })]));
    fireEvent.click(retry);
    expect(await screen.findByRole('link', { name: 'Abrir Velho, Publicado' })).toBeInTheDocument();
  });

  it('comes back from a Post with the same filters, older posts and scroll', async () => {
    mPosts.mockResolvedValue(
      response(
        [
          post({ id: 1, titulo: 'A', status: 'postado' }),
          post({ id: 2, titulo: 'B', status: 'enviado_cliente', media: [] }),
        ],
        { olderCursor: 'c|0' },
      ),
    );
    mOlder.mockResolvedValue(
      response(
        [
          post({
            id: 9,
            titulo: 'Velho',
            status: 'postado',
            scheduled_at: '2026-06-15T15:00:00.000Z',
          }),
        ],
        { nextCursor: null },
      ),
    );
    const qc = newClient();
    const first = renderPage(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar posts anteriores' }));
    await screen.findByRole('link', { name: 'Abrir Velho, Publicado' });
    openFilters();
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /^Com mídia/ }));
    expect(screen.queryByRole('link', { name: /Abrir B,/ })).not.toBeInTheDocument();
    mScrollY.mockReturnValue(480);
    act(() => {
      fireScroll();
    });
    first.unmount();
    expect(scrollListeners.size).toBe(0);
    expect(mOlder).toHaveBeenCalledTimes(1);

    mScrollTo.mockClear();
    renderPage(qc);
    expect(await screen.findByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir Velho, Publicado' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Abrir B,/ })).not.toBeInTheDocument();
    expect(mOlder).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mScrollTo).toHaveBeenCalledWith(480));
    expect(mScrollTo).toHaveBeenCalledTimes(1);
  });

  it('with the history pages gone from the cache, comes back with the shell posts and the filters', async () => {
    mPosts.mockResolvedValue(
      response([post({ id: 1, titulo: 'A', status: 'aprovado_cliente' })], {
        olderCursor: 'c|0',
      }),
    );
    mOlder.mockResolvedValue(
      response([post({ id: 9, titulo: 'Velho', status: 'postado' })], { nextCursor: null }),
    );
    const qc = newClient();
    const first = renderPage(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar posts anteriores' }));
    await screen.findByRole('link', { name: 'Abrir Velho, Publicado' });
    openFilters();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^Com mídia/ }),
    );
    mScrollY.mockReturnValue(900);
    act(() => {
      fireScroll();
    });
    first.unmount();

    qc.removeQueries({ queryKey: [HUB_POSTS_KEY, TOKEN, 'history'] });
    mOlder.mockReturnValue(new Promise(() => undefined));
    renderPage(qc);
    expect(await screen.findByRole('link', { name: 'Abrir A, Aprovado' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();
  });

  it('a stored month that no longer exists falls back to all months', async () => {
    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Nov', scheduled_at: '2026-11-15T15:00:00.000Z' }),
        post({ id: 2, titulo: 'Out', scheduled_at: '2026-10-15T15:00:00.000Z' }),
        post({ id: 3, titulo: 'Set', scheduled_at: '2026-09-15T15:00:00.000Z' }),
      ]),
    );
    const qc = newClient();
    const first = renderPage(qc);
    await screen.findByTestId('postagens-grid');
    openFilters();
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /^Mês/ }));
    fireEvent.click(await within(sheet).findByRole('button', { name: /Outubro de 2026/ }));
    first.unmount();

    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Nov', scheduled_at: '2026-11-15T15:00:00.000Z' }),
        post({ id: 3, titulo: 'Set', scheduled_at: '2026-09-15T15:00:00.000Z' }),
      ]),
    );
    await qc.refetchQueries({ queryKey: [HUB_POSTS_KEY, TOKEN], exact: true });
    renderPage(qc);
    await waitFor(() => expect(tileNames()).toHaveLength(2));
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument();
  });

  it('restores a saved scroll of 0 too (the top is a position)', async () => {
    savePostagensView(TOKEN, {
      filters: { status: 'all', month: 'all', media: 'all' },
      scrollY: 0,
      startedCursor: null,
    });
    mPosts.mockResolvedValue(response([post({ id: 1, titulo: 'A' })]));
    mScrollTo.mockClear();
    renderPage();
    await screen.findByTestId('postagens-grid');
    expect(mScrollTo).toHaveBeenCalledWith(0);
  });

  it('without a saved view, places no scroll of its own', async () => {
    mPosts.mockResolvedValue(response([post({ id: 1, titulo: 'A' })]));
    mScrollTo.mockClear();
    renderPage();
    await screen.findByTestId('postagens-grid');
    expect(mScrollTo).not.toHaveBeenCalled();
  });

  it('keeps a stored month while the shell is still loading (no early reset)', async () => {
    savePostagensView(TOKEN, {
      filters: { status: 'all', month: '2026-10', media: 'all' },
      scrollY: 0,
      startedCursor: null,
    });
    mPosts.mockResolvedValue(
      response([
        post({ id: 1, titulo: 'Nov', scheduled_at: '2026-11-15T15:00:00.000Z' }),
        post({ id: 2, titulo: 'Out', scheduled_at: '2026-10-15T15:00:00.000Z' }),
        post({ id: 3, titulo: 'Set', scheduled_at: '2026-09-15T15:00:00.000Z' }),
      ]),
    );
    renderPage();
    await screen.findByTestId('postagens-grid');
    expect(tileNames()).toEqual(['Abrir Out, Aguardando aprovação']);
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();
  });

  it('renders none of the web header, select button or feed preview', async () => {
    mPosts.mockResolvedValue(
      response([post({ id: 1, titulo: 'A' })], {
        instagramProfile: { username: 'aurora' } as never,
      }),
    );
    renderPage();
    await screen.findByTestId('postagens-grid');
    expect(screen.queryByRole('button', { name: 'Selecionar' })).not.toBeInTheDocument();
    expect(
      screen.queryByText('Todos os posts do seu calendário de conteúdo.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('instagram-grid-preview')).not.toBeInTheDocument();
  });
});
