import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Guard: in app mode Postagens and Mensagens are native (PR 5). Every web component either page
// could fall back to is replaced by a `web:*` marker; none may appear, and the native content must.
const { fetchPostsMock, fetchMensagensMock, fetchUnreadMock, markSeenMock } = vi.hoisted(() => ({
  fetchPostsMock: vi.fn(),
  fetchMensagensMock: vi.fn(),
  fetchUnreadMock: vi.fn(),
  markSeenMock: vi.fn(),
}));

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return {
    ...actual,
    fetchPosts: fetchPostsMock,
    fetchOlderPosts: vi.fn(),
    fetchMensagens: fetchMensagensMock,
    fetchMensagensUnread: fetchUnreadMock,
    markMensagensSeen: markSeenMock,
    sendHubMensagem: vi.fn(),
    submitApproval: vi.fn(),
  };
});
vi.mock('../ui/scroller', () => ({
  getScrollY: () => 0,
  scrollToY: vi.fn(),
  scrollHeight: () => 1000,
  scrollToBottom: vi.fn(),
  viewportHeight: () => 800,
  onScroll: () => () => undefined,
}));

const marker = vi.hoisted(() => (name: string) => () => <div data-testid={`web:${name}`} />);
vi.mock('../../components/posts/PostGrid', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/PostGrid')>()),
  PostGrid: marker('PostGrid'),
}));
vi.mock('../../components/posts/PostTile', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/PostTile')>()),
  PostTile: marker('PostTile'),
}));
vi.mock('../../components/posts/StoriesRail', () => ({ StoriesRail: marker('StoriesRail') }));
vi.mock('../../components/FloatingFilterBar', () => ({
  FloatingFilterBar: marker('FloatingFilterBar'),
}));
vi.mock('../../components/PageHeader', () => ({ PageHeader: marker('PageHeader') }));
vi.mock('../../components/HubPostChip', () => ({ HubPostChip: marker('HubPostChip') }));
vi.mock('../../components/posts/PostDetailDialog', () => ({
  PostDetailDialog: marker('PostDetailDialog'),
}));
vi.mock('../../components/InstagramGridPreview', () => ({
  InstagramGridPreview: marker('InstagramGridPreview'),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../packages/i18n/locales/pt/hubPosts.json';
import ptHubPostCard from '../../../../../packages/i18n/locales/pt/hubPostCard.json';
import ptHubMessages from '../../../../../packages/i18n/locales/pt/hubMessages.json';
import { HubContext } from '../../HubContext';
import { FloatingFilterBar } from '../../components/FloatingFilterBar';
import { HubPostChip } from '../../components/HubPostChip';
import { InstagramGridPreview } from '../../components/InstagramGridPreview';
import { PageHeader } from '../../components/PageHeader';
import { PostDetailDialog } from '../../components/posts/PostDetailDialog';
import { PostGrid } from '../../components/posts/PostGrid';
import { PostTile } from '../../components/posts/PostTile';
import { StoriesRail } from '../../components/posts/StoriesRail';
import type { HubPost, MensagemFeedItem } from '../../types';
import { MensagensAppPage } from '../pages/MensagensAppPage';
import { PostagensAppPage } from '../pages/PostagensAppPage';
import { clearPostagensViews } from '../pages/postagens/viewState';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function post(id: number, over: Partial<HubPost> = {}): HubPost {
  return {
    id,
    titulo: `Post ${id}`,
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: id,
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
    media: [
      {
        id: 100 + id,
        post_id: id,
        kind: 'image',
        mime_type: 'image/jpeg',
        url: `https://cdn/${id}.jpg`,
        thumbnail_url: null,
        width: 1080,
        height: 1350,
        duration_seconds: null,
        is_cover: false,
        sort_order: 0,
      },
    ],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  } as HubPost;
}

function message(id: number, over: Partial<MensagemFeedItem> = {}): MensagemFeedItem {
  return {
    source: 'mensagem',
    item_id: id,
    cliente_id: 1,
    cliente_nome: 'Clínica Vida',
    post_id: null,
    workflow_id: null,
    post_titulo: null,
    action: null,
    content: `m${id}`,
    is_workspace_user: false,
    author_user_id: null,
    author_name: null,
    author_avatar_url: null,
    created_at: new Date(2026, 10, 30, 9, id).toISOString(),
    ...over,
  };
}

function renderAt(path: string, element: React.ReactNode, routePath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Aurora', logo_url: '', brand_color: '#0f766e' },
      feature_mensagens: true,
    },
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  } as never;
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePath} element={element} />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

function expectNoWebMarker() {
  expect(document.querySelector('[data-testid^="web:"]')).toBeNull();
}

describe('Postagens and Mensagens in app mode are native', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    i18n.addResourceBundle('pt', 'hubPostCard', ptHubPostCard, true, true);
    i18n.addResourceBundle('pt', 'hubMessages', ptHubMessages, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    clearPostagensViews();
    fetchPostsMock.mockResolvedValue({
      posts: [
        post(1, { titulo: 'Novembro Azul' }),
        post(2, { titulo: 'Sem mídia', media: [] }),
        post(3, { titulo: 'Bastidores', tipo: 'stories' }),
      ],
      postApprovals: [],
      mediaNotes: [],
      propertyValues: [],
      workflowSelectOptions: [],
      instagramProfile: null,
    });
    fetchMensagensMock.mockResolvedValue({
      items: [
        message(1, { is_workspace_user: true, author_name: 'Ana', content: 'Olá da equipe' }),
        message(2, {
          content: 'Pode trocar a foto?',
          is_mine: true,
          post_id: 1,
          post_titulo: 'Novembro Azul',
        }),
        message(3, {
          source: 'post_feedback',
          action: 'aprovado',
          content: null,
          post_id: 1,
          post_titulo: 'Novembro Azul',
        }),
      ],
      unread: 0,
    });
    fetchUnreadMock.mockResolvedValue({ unread: 0 });
    markSeenMock.mockResolvedValue({ ok: true });
  });

  it('the markers are live (each mocked web component renders its marker)', () => {
    const web = [
      PostGrid,
      PostTile,
      StoriesRail,
      FloatingFilterBar,
      PageHeader,
      HubPostChip,
      PostDetailDialog,
      InstagramGridPreview,
    ] as unknown as React.ComponentType[];
    const { container } = render(
      <>
        {web.map((C, i) => (
          <C key={i} />
        ))}
      </>,
    );
    expect(container.querySelectorAll('[data-testid^="web:"]')).toHaveLength(8);
  });

  it('renders the native Postagens grid, stories strip and filters sheet', async () => {
    renderAt(`${BASE}/postagens`, <PostagensAppPage />, '/:workspace/hub/:token/postagens');
    const grid = await screen.findByTestId('postagens-grid');
    expect(screen.getByRole('heading', { level: 1, name: 'Postagens' })).toBeInTheDocument();
    expect(within(grid).getAllByRole('link')).toHaveLength(2);
    const strip = screen.getByRole('list', { name: 'Stories' });
    expect(within(strip).getByRole('link', { name: /^Abrir Bastidores,/ })).toBeInTheDocument();
    expectNoWebMarker();

    fireEvent.click(screen.getByRole('button', { name: /^Filtros/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('renders the native Mensagens conversation with the app post chip and composer', async () => {
    renderAt(`${BASE}/mensagens`, <MensagensAppPage />, '/:workspace/hub/:token/mensagens');
    expect(await screen.findByText('Olá da equipe')).toBeInTheDocument();
    expect(screen.getByText('Pode trocar a foto?')).toBeInTheDocument();
    expect(document.querySelector('.hub-app-chat')).not.toBeNull();
    const chips = document.querySelectorAll('a.hub-app-chip');
    expect(chips.length).toBeGreaterThan(0);
    chips.forEach((c) => expect(c).toHaveAttribute('href', `${BASE}/postagens/1`));
    expect(screen.getByRole('textbox', { name: 'Mensagem' })).toBeInTheDocument();
    await waitFor(() => expect(markSeenMock).toHaveBeenCalled());
    expectNoWebMarker();
  });
});
