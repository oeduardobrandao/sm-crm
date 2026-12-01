import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../ui/openExternal', () => ({ openInNewTab: vi.fn() }));
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPosts: vi.fn(), fetchPost: vi.fn(), fetchPostHistory: vi.fn() };
});
vi.mock('../../../services/postReferences', async () => {
  const actual = await vi.importActual<typeof import('../../../services/postReferences')>(
    '../../../services/postReferences',
  );
  return { ...actual, fetchPostReferences: vi.fn(), uploadPostReference: vi.fn() };
});
vi.mock('../../../services/materialRequests', async () => {
  const actual = await vi.importActual<typeof import('../../../services/materialRequests')>(
    '../../../services/materialRequests',
  );
  return { ...actual, fetchMaterialRequests: vi.fn() };
});

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { fetchPost, fetchPostHistory, fetchPosts, HubApiError } from '../../../api';
import { fetchPostReferences, uploadPostReference } from '../../../services/postReferences';
import { fetchMaterialRequests, type HubMaterialRequest } from '../../../services/materialRequests';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider } from '../../ui/AppChromeContext';
import { resetAppSessionForTests } from '../../appSession';
import type { HubBootstrap, HubPost } from '../../../types';
import type { ReferenceItem } from '../../../types/postReferences';
import { PostAppPage } from '../PostAppPage';

const mPosts = vi.mocked(fetchPosts);
const mPost = vi.mocked(fetchPost);
const mHistory = vi.mocked(fetchPostHistory);
const mRefs = vi.mocked(fetchPostReferences);
const mUpload = vi.mocked(uploadPostReference);
const mMaterial = vi.mocked(fetchMaterialRequests);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 5,
    titulo: 'Post 5',
    tipo: 'feed',
    status: 'enviado_cliente',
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
    ...over,
  } as unknown as HubPost;
}

function ref(over: Partial<ReferenceItem> = {}): ReferenceItem {
  return {
    id: 900,
    kind: 'file',
    file_kind: 'image',
    name: 'referencia.jpg',
    mime_type: 'image/jpeg',
    size_bytes: 2048,
    duration_seconds: null,
    width: 800,
    height: 600,
    url: 'https://cdn.test/ref.jpg',
    thumbnail_url: null,
    blur_data_url: null,
    download_url: null,
    link_url: null,
    link_title: null,
    link_domain: null,
    note: null,
    post_approval_id: null,
    created_at: '2026-11-20T12:00:00Z',
    can_remove: false,
    ...over,
  };
}

const res = (posts: HubPost[]) =>
  ({
    posts,
    postApprovals: [],
    mediaNotes: [],
    propertyValues: [],
    workflowSelectOptions: [],
  }) as never;

function Probe() {
  const loc = useLocation();
  return (
    <p data-testid="probe">
      {loc.pathname}
      {loc.search} back={(loc.state as { back?: string } | null)?.back ?? ''}
    </p>
  );
}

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
  const view = render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <MemoryRouter
            initialEntries={[`${BASE}/postagens`, `${BASE}/postagens/5`]}
            initialIndex={1}
          >
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="postagens/:postId" element={<PostAppPage parent="postagens" />} />
                <Route path="postagens" element={<p>lista</p>} />
                <Route path="aprovacoes" element={<Probe />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

const jpg = () => new File([new Uint8Array(16)], 'nova.jpg', { type: 'image/jpeg' });

/** Starts one upload through the screen's photo input; the upload never settles. */
async function startUpload() {
  const input = await screen.findByTestId('reference-input-photos');
  fireEvent.change(input, { target: { files: [jpg()] } });
  await waitFor(() => expect(mUpload).toHaveBeenCalled());
}

describe('PostAppPage: references, material and post text', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    mPosts.mockReset().mockResolvedValue(res([post()]));
    mPost.mockReset();
    mHistory.mockReset().mockResolvedValue({ events: [], approvals: [] });
    mRefs.mockReset().mockResolvedValue({ can_add: true, items: [ref()] } as never);
    mUpload.mockReset().mockImplementation(() => new Promise(() => undefined));
    mMaterial.mockReset().mockResolvedValue([]);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
  });

  it('the Referências row counts the references and opens the sheet', async () => {
    renderPage();
    const row = await screen.findByRole('button', { name: /Referências/ });
    await waitFor(() => expect(row).toHaveTextContent('1'));
    fireEvent.click(row);
    const sheet = await screen.findByRole('dialog', { name: 'Referências' });
    expect(within(sheet).getByRole('button', { name: /referencia\.jpg/ })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: /Fotos e vídeos/ })).toBeInTheDocument();
  });

  it('an upload in flight keeps the body when a refetch drops the post', async () => {
    const { client } = renderPage();
    await screen.findByText('Legenda do post 5');
    await startUpload();
    expect(await screen.findByRole('button', { name: /Referências/ })).toHaveTextContent(
      'Enviando...',
    );
    mPosts.mockResolvedValue(res([]));
    mPost.mockRejectedValue(new HubApiError('Post não encontrado.', 404));
    await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
    await waitFor(() => expect(mPost).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('Legenda do post 5')).toBeInTheDocument();
    expect(screen.queryByText('Post indisponível')).toBeNull();
    // Aprovar waits for the upload, and says so.
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeDisabled();
    expect(screen.getByText('Aguarde o envio terminar')).toBeInTheDocument();
  });

  it('media opened from the sheet during an upload reopens the sheet when the viewer closes', async () => {
    renderPage();
    await screen.findByText('Legenda do post 5');
    await startUpload();
    fireEvent.click(screen.getByRole('button', { name: /Referências/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Referências' });
    fireEvent.click(within(sheet).getByRole('button', { name: /referencia\.jpg/ }));
    const viewer = await screen.findByRole('dialog', { name: 'referencia.jpg' });
    expect(within(viewer).getByRole('img')).toHaveAttribute('src', 'https://cdn.test/ref.jpg');
    // A reference has no notes.
    expect(screen.queryByRole('button', { name: /Comentar o slide inteiro/ })).toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Referências' })).toBeNull());

    fireEvent.click(within(viewer).getByRole('button', { name: 'Fechar' }));
    expect(
      await screen.findByRole('dialog', { name: 'Referências' }, { timeout: 2000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'referencia.jpg' })).toBeNull();
  });

  it('with nothing uploading, closing that viewer leaves the post as it was', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Referências/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Referências' });
    fireEvent.click(await within(sheet).findByRole('button', { name: /referencia\.jpg/ }));
    const viewer = await screen.findByRole('dialog', { name: 'referencia.jpg' });
    fireEvent.click(within(viewer).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the history sheet shows the references sent with a correction, opening the viewer', async () => {
    mRefs.mockResolvedValue({
      can_add: true,
      items: [ref({ post_approval_id: 7 }), ref({ id: 901, name: 'outra.jpg' })],
    } as never);
    mHistory.mockResolvedValue({
      events: [],
      approvals: [
        {
          id: 7,
          action: 'correcao',
          comentario: 'Trocar a foto',
          motivo: null,
          is_workspace_user: false,
          created_at: '2026-11-10T12:00:00Z',
        },
      ],
    });
    renderPage();
    await screen.findByText('Legenda do post 5');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Referências/ })).toHaveTextContent('2'),
    );
    fireEvent.click(screen.getByRole('button', { name: /Comentários e histórico/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Comentários e histórico' });
    expect(await within(sheet).findByText(/Trocar a foto/)).toBeInTheDocument();
    const tile = within(sheet).getByRole('button', { name: /referencia\.jpg/ });
    expect(within(sheet).queryByRole('button', { name: /outra\.jpg/ })).toBeNull();
    fireEvent.click(tile);
    const viewer = await screen.findByRole('dialog', { name: 'referencia.jpg' });
    expect(within(viewer).getByRole('img')).toHaveAttribute('src', 'https://cdn.test/ref.jpg');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Comentários e histórico' })).toBeNull(),
    );
  });

  it('an open material request gets a row that opens it, with Back set to the post', async () => {
    mMaterial.mockResolvedValue([
      {
        post_id: 5,
        titulo: 'Post 5',
        tipo: 'feed',
        scheduled_at: null,
        platform: 'instagram',
        client_visible: true,
        request: { items: [{ id: 1, label: 'Foto do produto' }] },
        files_by_item: {},
      } as unknown as HubMaterialRequest,
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Pedido de material/ }));
    expect(await screen.findByTestId('probe')).toHaveTextContent(
      `${BASE}/aprovacoes?aba=material&pedido=5 back=postagens/5`,
    );
  });

  it('no open request: no material row', async () => {
    renderPage();
    await screen.findByText('Legenda do post 5');
    await waitFor(() => expect(mMaterial).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Pedido de material/ })).toBeNull();
  });

  it('Texto do post shows on a media post whose text says more than the caption', async () => {
    mPosts.mockResolvedValue(
      res([
        post({
          conteudo_plain: 'Roteiro: abrir com o produto na mesa.',
          ig_caption: 'Legenda do post 5',
        }),
      ]),
    );
    renderPage();
    expect(await screen.findByText('Texto do post')).toBeInTheDocument();
    expect(screen.getByText('Roteiro: abrir com o produto na mesa.')).toBeInTheDocument();
  });

  it('no distinct text: no Texto do post group', async () => {
    renderPage();
    await screen.findByText('Legenda do post 5');
    expect(screen.queryByText('Texto do post')).toBeNull();
  });

  it('staff: references readable, nothing to add, no file inputs', async () => {
    mRefs.mockResolvedValue({ can_add: true, items: [ref()] } as never);
    renderPage({ readOnly: true });
    await screen.findByText('Legenda do post 5');
    expect(screen.queryByTestId('reference-input-photos')).toBeNull();
    expect(screen.queryByTestId('reference-input-files')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Referências/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Referências' });
    expect(
      await within(sheet).findByRole('button', { name: /referencia\.jpg/ }),
    ).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: /Fotos e vídeos/ })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: /Link/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(mUpload).not.toHaveBeenCalled();
  });
});
