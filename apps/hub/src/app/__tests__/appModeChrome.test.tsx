import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../hooks/usePendingApprovalsCount', () => ({ usePendingApprovalsCount: () => 0 }));
vi.mock('../../hooks/useMensagensUnreadCount', () => ({ useMensagensUnreadCount: () => 0 }));
vi.mock('../../shell/HubSidebar', () => ({ HubSidebar: () => <nav>Hub sidebar</nav> }));
vi.mock('../../shell/HubMobileNav', () => ({ HubMobileNav: () => <nav>Hub mobile nav</nav> }));
vi.mock('../../shell/HubLogin', () => ({ HubLogin: () => <div>Hub login</div> }));
vi.mock('../../components/PoweredByMesaas', () => ({
  PoweredByMesaas: () => <div>Powered by Mesaas</div>,
}));

import { i18n } from '@mesaas/i18n';
import { router } from '../../router';
import { HubShell } from '../../shell/HubShell';
import { resetAppSessionForTests } from '../appSession';
import { setAppNavigator } from '../mode';
import { PostAppPage } from '../pages/PostAppPage';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';

const COMPACT = '11111111222243338444555555555555';
const BASE = `/aurora/hub/${COMPACT}`;

const BOOTSTRAP = {
  workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
  cliente_nome: 'Clínica Vida',
  cliente_foto_url: null,
  is_active: true,
  cliente_id: 14,
  feature_mensagens: true,
};

// The Hub route's children come from the real router, so a new page joins this test on its own.
type RouteLike = { path?: string; children?: RouteLike[] };
const hubRoute = (router.routes as RouteLike[]).find((r) => r.path === '/:workspace/hub/:token');
const CHILD_PATHS = (hubRoute?.children ?? []).map((c) => c.path ?? '');
// A concrete URL for a route pattern: optional params dropped, required ones filled.
const urlFor = (pattern: string) =>
  pattern
    .replace(/\/?:[A-Za-z]+\?/g, '')
    .replace(/:[A-Za-z]+/g, '1')
    .replace(/^\/?/, '/');

function renderAt(path: string, pattern: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route
              path={pattern === '' ? undefined : pattern}
              index={pattern === ''}
              element={<div>Conteúdo da rota</div>}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const fetchCalls: { url: string; headers: Record<string, string> }[] = [];

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  await i18n.changeLanguage('pt');
});

beforeEach(() => {
  fetchCalls.length = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.head.innerHTML = '';
  resetAppSessionForTests();
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => BOOTSTRAP,
        text: async () => '',
      } as Response;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  resetAppSessionForTests();
  setAppNavigator(null);
});

describe('Hub chrome in app mode', () => {
  it('reads the real route list', () => {
    expect(CHILD_PATHS).toEqual(expect.arrayContaining(['', 'aprovacoes/:postId?', 'mais']));
  });

  it.each(CHILD_PATHS.map((p) => [p || '(index)', p] as const))(
    'route %s: tab bar present, no web chrome',
    async (_label, pattern) => {
      window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
      renderAt(`${BASE}${urlFor(pattern) === '/' ? '' : urlFor(pattern)}`, pattern);

      expect(await screen.findByText('Conteúdo da rota')).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument();
      expect(screen.queryByText('Hub sidebar')).toBeNull();
      expect(screen.queryByText('Hub mobile nav')).toBeNull();
      expect(screen.queryByText('Hub login')).toBeNull();
      expect(screen.queryByText('Powered by Mesaas')).toBeNull();
      expect(screen.queryByRole('button', { name: /tema|theme|escuro|claro/i })).toBeNull();
      // The contrast of the last test: here the header does go out.
      expect(fetchCalls.some((c) => c.headers['x-hub-app'] === '1')).toBe(true);
    },
  );

  it('a normal link keeps the web chrome and never sends x-hub-app', async () => {
    renderAt(BASE, '');

    expect(await screen.findByText('Conteúdo da rota')).toBeInTheDocument();
    expect(screen.getByText('Hub sidebar')).toBeInTheDocument();
    expect(screen.getByText('Hub mobile nav')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navegação principal' })).toBeNull();
    expect(within(document.body).queryByText('Hub login')).toBeNull();
    expect(fetchCalls.length).toBeGreaterThan(0);
    for (const call of fetchCalls) {
      expect(Object.keys(call.headers).map((h) => h.toLowerCase())).not.toContain('x-hub-app');
    }
  });

  it('app mode at /aprovacoes/123 (real Post screen): no tab bar, nav bar with back', async () => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    const POSTS = {
      posts: [
        {
          id: 123,
          titulo: 'Post 123',
          tipo: 'feed',
          status: 'enviado_cliente',
          scheduled_at: null,
          ig_caption: 'Legenda do post 123',
          media: [],
          cover_media: null,
        },
      ],
      postApprovals: [],
      mediaNotes: [],
      propertyValues: [],
      workflowSelectOptions: [],
      instagramProfile: null,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const body = String(input).includes('hub-posts') ? POSTS : BOOTSTRAP;
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => body,
          text: async () => '',
        } as Response;
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`${BASE}/aprovacoes/123`]}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route path="aprovacoes/:postId" element={<PostAppPage parent="aprovacoes" />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Legenda do post 123')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('navigation', { name: 'Navegação principal' })).toBeNull(),
    );
    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      `${BASE}/aprovacoes`,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Post' })).toBeInTheDocument();
  });
});
