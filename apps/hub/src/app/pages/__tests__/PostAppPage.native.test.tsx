import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPosts: vi.fn(), fetchPost: vi.fn(), fetchPostHistory: vi.fn() };
});
vi.mock('../../../services/postReferences', async () => {
  const actual = await vi.importActual<typeof import('../../../services/postReferences')>(
    '../../../services/postReferences',
  );
  return { ...actual, fetchPostReferences: vi.fn(async () => ({ can_add: false, items: [] })) };
});
vi.mock('../../../lib/geralDownload', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/geralDownload')>(
    '../../../lib/geralDownload',
  );
  return { ...actual, canDownloadGeral: vi.fn(() => true), downloadGeralContent: vi.fn() };
});

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchPostHistory, fetchPosts } from '../../../api';
import { downloadGeralContent } from '../../../lib/geralDownload';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider } from '../../ui/AppChromeContext';
import { resetAppSessionForTests } from '../../appSession';
import type { HubBootstrap, HubPost } from '../../../types';
import { PostAppPage } from '../PostAppPage';
import { installHubShell, removeHubShell } from '../../__tests__/nativeTestShell';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const post = {
  id: 5,
  titulo: 'Post 5',
  tipo: 'feed',
  status: 'aprovado_cliente',
  scheduled_at: '2026-12-01T12:00:00Z',
  ig_caption: 'Legenda do post 5',
  conteudo_plain: '',
  media: [
    {
      id: 105,
      kind: 'image',
      url: 'https://cdn.test/a.jpg',
      thumbnail_url: null,
      width: 1080,
      height: 1350,
      blur_data_url: null,
      media_lost_at: null,
    },
  ],
  cover_media: null,
  platform: 'instagram',
} as unknown as HubPost;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
    } as unknown as HubBootstrap,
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
          <MemoryRouter initialEntries={[`${BASE}/postagens/5`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="postagens/:postId" element={<PostAppPage parent="postagens" />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

/** A download that reports 42% and never settles, so the busy state stays on screen. */
function holdDownload() {
  vi.mocked(downloadGeralContent).mockImplementation((_p, onProgress) => {
    onProgress?.(0.42);
    return new Promise(() => undefined);
  });
}

describe('PostAppPage download cell, busy state', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    vi.mocked(fetchPosts)
      .mockReset()
      .mockResolvedValue({
        posts: [post],
        postApprovals: [],
        mediaNotes: [],
        propertyValues: [],
        workflowSelectOptions: [],
      } as never);
    vi.mocked(fetchPostHistory).mockReset().mockResolvedValue({ events: [], approvals: [] });
    vi.mocked(downloadGeralContent).mockReset();
  });
  afterEach(() => {
    removeHubShell();
    window.sessionStorage.clear();
    resetAppSessionForTests();
  });

  it('in the shell shows Preparando… and no percent', async () => {
    installHubShell({ shareFiles: vi.fn() });
    holdDownload();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Baixar/ }));
    expect(await screen.findByText(ptHubApp.save.preparing)).toBeInTheDocument();
    expect(screen.queryByText('42%')).toBeNull();
  });

  it('in the browser keeps the percent', async () => {
    holdDownload();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Baixar/ }));
    await waitFor(() => expect(screen.getByText('42%')).toBeInTheDocument());
    expect(screen.queryByText(ptHubApp.save.preparing)).toBeNull();
  });
});
