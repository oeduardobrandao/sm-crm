import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
vi.mock('../../../services/materialRequests', async () => {
  const actual = await vi.importActual<typeof import('../../../services/materialRequests')>(
    '../../../services/materialRequests',
  );
  return { ...actual, fetchMaterialRequests: vi.fn(async () => []) };
});
vi.mock('../../../services/mediaNotes', async () => {
  const actual = await vi.importActual<typeof import('../../../services/mediaNotes')>(
    '../../../services/mediaNotes',
  );
  return { ...actual, createMediaNote: vi.fn(), replyMediaNote: vi.fn() };
});

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { fetchPosts } from '../../../api';
import { createMediaNote } from '../../../services/mediaNotes';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider } from '../../ui/AppChromeContext';
import { resetAppSessionForTests } from '../../appSession';
import type { HubBootstrap, HubMediaNote, HubPost } from '../../../types';
import { PostAppPage } from '../PostAppPage';

const mPosts = vi.mocked(fetchPosts);
const mCreate = vi.mocked(createMediaNote);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const image = (id: number) => ({
  id,
  kind: 'image',
  url: `https://cdn.test/${id}.jpg`,
  thumbnail_url: null,
  width: 1080,
  height: 1350,
  blur_data_url: null,
  media_lost_at: null,
});

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 5,
    titulo: 'Post 5',
    tipo: 'carrossel',
    status: 'enviado_cliente',
    scheduled_at: '2026-12-01T12:00:00Z',
    ig_caption: 'Legenda do post 5',
    conteudo_plain: '',
    media: [image(101), image(102), image(103)],
    cover_media: null,
    platform: 'instagram',
    ...over,
  } as unknown as HubPost;
}

function note(over: Partial<HubMediaNote>): HubMediaNote {
  return {
    id: 1,
    post_id: 5,
    media_kind: 'image',
    link_id: 102,
    slide_index: 1,
    is_previous_version: false,
    t_seconds: null,
    x: 0.5,
    y: 0.5,
    author: 'client',
    author_name: null,
    body: 'Trocar a cor',
    status: 'open',
    resolved_at: null,
    created_at: '2026-11-01T12:00:00Z',
    replies: [],
    ...over,
  };
}

const res = (posts: HubPost[], mediaNotes: HubMediaNote[] = []) =>
  ({
    posts,
    postApprovals: [],
    mediaNotes,
    propertyValues: [],
    workflowSelectOptions: [],
  }) as never;

function renderPage(opts: { readOnly?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { workspace: { name: 'Studio Aurora' } } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: opts.readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly: opts.readOnly ?? false,
  };
  return render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <MemoryRouter
            initialEntries={[`${BASE}/aprovacoes`, `${BASE}/aprovacoes/5`]}
            initialIndex={1}
          >
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="aprovacoes/:postId" element={<PostAppPage parent="aprovacoes" />} />
                <Route path="aprovacoes" element={<p>lista</p>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

/** The viewer's dialog and the slide it shows (the item's alt is "Slide n"). */
async function viewerSlide() {
  const dialog = await screen.findByRole('dialog', { name: /Slide|Comentários na mídia/ });
  return { dialog, img: within(dialog).getByRole('img') };
}

describe('PostAppPage: media notes in the native viewer', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    mPosts.mockReset().mockResolvedValue(res([post()]));
    mCreate.mockReset().mockResolvedValue(undefined as never);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
  });

  it('a pager tap opens the viewer on that slide', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir mídia 3' }));
    const { img } = await viewerSlide();
    expect(img).toHaveAttribute('src', 'https://cdn.test/103.jpg');
    expect(img).toHaveAttribute('alt', 'Slide 3');
  });

  it('Notas na mídia opens the viewer on the first slide with an open note', async () => {
    mPosts.mockResolvedValue(res([post()], [note({ id: 1, link_id: 102 })]));
    renderPage();
    const row = await screen.findByRole('button', { name: /Notas na mídia/ });
    await waitFor(() => expect(row).toHaveTextContent('1'));
    fireEvent.click(row);
    const { img } = await viewerSlide();
    expect(img).toHaveAttribute('src', 'https://cdn.test/102.jpg');
    // The notes toolbar is there, with the list and the whole-slide comment.
    expect(screen.getByRole('button', { name: 'Comentários (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Comentar o slide inteiro/ })).toBeInTheDocument();
  });

  it('without open notes the row opens the first slide', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Notas na mídia/ }));
    const { img } = await viewerSlide();
    expect(img).toHaveAttribute('src', 'https://cdn.test/101.jpg');
  });

  it('a whole-slide note is sent with the slide link and refreshes the post', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir mídia 2' }));
    await viewerSlide();
    fireEvent.click(screen.getByRole('button', { name: /Comentar o slide inteiro/ }));
    const box = await screen.findByRole('textbox');
    const sheet = box.closest('[role="dialog"]') as HTMLElement;
    fireEvent.change(box, { target: { value: 'Mais claro' } });
    const calls = mPosts.mock.calls.length;
    fireEvent.click(within(sheet).getByRole('button', { name: /Enviar comentário/ }));
    await waitFor(() =>
      expect(mCreate).toHaveBeenCalledWith(TOKEN, { post_id: 5, link_id: 102, body: 'Mais claro' }),
    );
    await waitFor(() => expect(mPosts.mock.calls.length).toBeGreaterThan(calls));
  });

  it('a text post has no media row and no viewer', async () => {
    mPosts.mockResolvedValue(res([post({ media: [], tipo: 'texto' } as Partial<HubPost>)]));
    renderPage();
    await screen.findByText('Legenda do post 5');
    expect(screen.queryByRole('button', { name: /Notas na mídia/ })).toBeNull();
  });

  it('staff: notes stay readable, nothing to write', async () => {
    mPosts.mockResolvedValue(res([post()], [note({ id: 1, link_id: 102 })]));
    renderPage({ readOnly: true });
    fireEvent.click(await screen.findByRole('button', { name: /Notas na mídia/ }));
    await viewerSlide();
    expect(screen.queryByRole('button', { name: /Comentar o slide inteiro/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (1)' }));
    const list = await screen.findByRole('dialog', { name: /Comentários/ });
    expect(await within(list).findByText('Trocar a cor')).toBeInTheDocument();
    expect(within(list).queryByRole('textbox')).toBeNull();
    expect(mCreate).not.toHaveBeenCalled();
  });
});
