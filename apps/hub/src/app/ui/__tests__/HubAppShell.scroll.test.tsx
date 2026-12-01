import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The shell's ScrollReset runs before the page on every route change, so a page that places
// its own scroll (Postagens restore, Mensagens landing at the bottom) still wins; and a pushed
// screen's Back honours `location.state.back` (the chat chip's way back to Mensagens).
const { log } = vi.hoisted(() => ({ log: [] as string[] }));
vi.mock('../scroller', () => ({
  getScrollY: () => 0,
  scrollToY: (y: number) => log.push(`y:${y}`),
  scrollHeight: () => 1000,
  scrollToBottom: () => log.push('bottom'),
  viewportHeight: () => 800,
  onScroll: () => () => undefined,
}));
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchBootstrap: vi.fn(),
    fetchPosts: vi.fn(),
    fetchOlderPosts: vi.fn(),
    fetchMensagens: vi.fn(),
    fetchMensagensUnread: vi.fn(),
    markMensagensSeen: vi.fn(),
    sendHubMensagem: vi.fn(),
    submitApproval: vi.fn(),
  };
});
vi.mock('../../../hooks/usePendingApprovalsCount', () => ({
  usePendingApprovalsCount: vi.fn(() => 0),
}));
vi.mock('@mesaas/app-lifecycle', async (orig) => ({
  ...(await orig<typeof import('@mesaas/app-lifecycle')>()),
  useUnsavedWork: () => undefined,
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import ptHubPostCard from '../../../../../../packages/i18n/locales/pt/hubPostCard.json';
import ptHubMessages from '../../../../../../packages/i18n/locales/pt/hubMessages.json';
import {
  fetchBootstrap,
  fetchMensagens,
  fetchMensagensUnread,
  fetchPosts,
  markMensagensSeen,
} from '../../../api';
import { HubShell } from '../../../shell/HubShell';
import { DEFAULT_POST_FILTERS } from '../../../lib/postFilters';
import type { HubBootstrap, HubPost, MensagemFeedItem } from '../../../types';
import { resetAppSessionForTests } from '../../appSession';
import { setAppNavigator } from '../../mode';
import { MensagensAppPage } from '../../pages/MensagensAppPage';
import { PostagensAppPage } from '../../pages/PostagensAppPage';
import { clearPostagensViews, savePostagensView } from '../../pages/postagens/viewState';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const bootstrap = {
  workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
  cliente_nome: 'Clínica Vida',
  cliente_foto_url: null,
  is_active: true,
  cliente_id: 14,
  feature_mensagens: true,
} as unknown as HubBootstrap;

const post = {
  id: 1,
  titulo: 'Novembro Azul',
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
  media: [],
  cover_media: null,
  pending_suggestion: null,
  suggestion_rejected_at: null,
} as unknown as HubPost;

const chatItem: MensagemFeedItem = {
  source: 'mensagem',
  item_id: 1,
  cliente_id: 14,
  cliente_nome: 'Clínica Vida',
  post_id: 1,
  workflow_id: null,
  post_titulo: 'Novembro Azul',
  action: null,
  content: 'Pode trocar a foto?',
  is_workspace_user: true,
  author_user_id: null,
  author_name: 'Ana',
  author_avatar_url: null,
  created_at: '2026-11-30T12:00:00.000Z',
};

function Home() {
  return (
    <div>
      <p>Página inicial</p>
      <Link to={`${BASE}/agenda`}>ir agenda</Link>
      <Link to={`${BASE}/postagens`}>ir postagens</Link>
      <Link to={`${BASE}/mensagens`}>ir mensagens</Link>
      <Link to={`${BASE}/postagens/1`} state={{ back: '/elsewhere' }}>
        ir post absoluto
      </Link>
    </div>
  );
}

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[BASE]}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<Home />} />
            <Route path="agenda" element={<p>Página agenda</p>} />
            <Route path="postagens" element={<PostagensAppPage />} />
            <Route path="postagens/:postId" element={<p>Página post</p>} />
            <Route path="mensagens" element={<MensagensAppPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('HubAppShell scroll reset and Back target', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    i18n.addResourceBundle('pt', 'hubPostCard', ptHubPostCard, true, true);
    i18n.addResourceBundle('pt', 'hubMessages', ptHubMessages, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    resetAppSessionForTests();
    setAppNavigator(vi.fn());
    clearPostagensViews();
    log.length = 0;
    vi.mocked(fetchBootstrap).mockResolvedValue(bootstrap);
    vi.mocked(fetchPosts).mockResolvedValue({
      posts: [post],
      postApprovals: [],
      mediaNotes: [],
      propertyValues: [],
      workflowSelectOptions: [],
      instagramProfile: null,
    } as never);
    vi.mocked(fetchMensagens).mockResolvedValue({ items: [chatItem], unread: 0 } as never);
    vi.mocked(fetchMensagensUnread).mockResolvedValue({ unread: 0 } as never);
    vi.mocked(markMensagensSeen).mockResolvedValue({ ok: true } as never);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
    setAppNavigator(null);
  });

  it('scrolls to the top on a route change', async () => {
    renderShell();
    await screen.findByText('Página inicial');
    log.length = 0;
    fireEvent.click(screen.getByText('ir agenda'));
    await screen.findByText('Página agenda');
    expect(log).toEqual(['y:0']);
  });

  it('Postagens restores its saved scroll after the reset', async () => {
    savePostagensView(TOKEN, { filters: DEFAULT_POST_FILTERS, scrollY: 640, startedCursor: null });
    renderShell();
    await screen.findByText('Página inicial');
    log.length = 0;
    fireEvent.click(screen.getByText('ir postagens'));
    await screen.findByTestId('postagens-grid');
    expect(log.indexOf('y:0')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('y:640')).toBeGreaterThan(log.indexOf('y:0'));
    expect(log[log.length - 1]).toBe('y:640');
  });

  it('Mensagens lands at the bottom after the reset', async () => {
    renderShell();
    await screen.findByText('Página inicial');
    log.length = 0;
    fireEvent.click(screen.getByText('ir mensagens'));
    await screen.findByText('Pode trocar a foto?');
    expect(log.indexOf('y:0')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('bottom')).toBeGreaterThan(log.indexOf('y:0'));
    expect(log[log.length - 1]).toBe('bottom');
  });

  it("a chat chip's Post goes Back to Mensagens", async () => {
    renderShell();
    await screen.findByText('Página inicial');
    fireEvent.click(screen.getByText('ir mensagens'));
    await screen.findByText('Pode trocar a foto?');
    fireEvent.click(screen.getByRole('link', { name: 'Novembro Azul' }));
    await screen.findByText('Página post');
    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      `${BASE}/mensagens`,
    );
  });

  it('a Post opened without state.back, or with an absolute one, goes Back to Postagens', async () => {
    renderShell();
    await screen.findByText('Página inicial');
    fireEvent.click(screen.getByText('ir post absoluto'));
    await screen.findByText('Página post');
    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      `${BASE}/postagens`,
    );
  });
});
