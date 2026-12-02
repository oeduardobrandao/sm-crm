import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { submitApprovalMock, fetchPostsMock, fetchLinhasMock, fetchMaterialMock, unsaved } =
  vi.hoisted(() => ({
    submitApprovalMock: vi.fn(),
    fetchPostsMock: vi.fn(),
    fetchLinhasMock: vi.fn(),
    fetchMaterialMock: vi.fn(),
    unsaved: vi.fn(),
  }));

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchPosts: fetchPostsMock,
    fetchLinhas: fetchLinhasMock,
    submitApproval: submitApprovalMock,
  };
});
vi.mock('../../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../../services/materialRequests')>()),
  fetchMaterialRequests: fetchMaterialMock,
}));
vi.mock('../aprovacoes/LinhaSegment', () => ({
  LinhaSegment: () => <div>native linha segment</div>,
}));
vi.mock('../aprovacoes/MaterialSegment', () => ({
  MaterialSegment: () => <div>native material segment</div>,
}));
vi.mock('../aprovacoes/MaterialRequestAppPage', () => ({
  MaterialRequestAppPage: ({
    entry,
    closed,
    onDone,
  }: {
    entry: { post_id: number };
    closed: boolean;
    onDone: () => void;
  }) => (
    <div>
      {`material screen ${entry.post_id} closed ${String(closed)}`}
      <button type="button" onClick={onDone}>
        enviei
      </button>
    </div>
  ),
  MaterialRequestLoading: () => <div>material loading</div>,
  MaterialRequestLoadError: ({ onRetry }: { onRetry: () => void }) => (
    <button type="button" onClick={onRetry}>
      material load error
    </button>
  ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));

import { i18n } from '@mesaas/i18n';
import { toast } from 'sonner';
import ptHubLinha from '../../../../../../packages/i18n/locales/pt/hubLinha.json';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { HubContext } from '../../../HubContext';
import { HUB_MATERIAL_KEY } from '../../../queries';
import type { HubMediaNote, HubPost, HubPostsResponse } from '../../../types';
import { AprovacoesAppPage } from '../AprovacoesAppPage';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const COMPACT = '11111111222243338444555555555555';
const BASE = `/aurora/hub/${COMPACT}/aprovacoes`;

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 1,
    titulo: 'Post de outubro',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: 'LEGENDA: Texto da legenda do post',
    scheduled_at: '2026-12-10T10:00:00.000Z',
    ig_caption: null,
    instagram_permalink: null,
    published_at: null,
    publish_error: null,
    workflow_id: 1,
    workflow_titulo: 'Editorial',
    workflow_created_at: null,
    media: [
      {
        id: 100,
        post_id: over.id ?? 1,
        kind: 'image',
        mime_type: 'image/jpeg',
        url: 'https://cdn/img.jpg',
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

function response(posts: HubPost[], mediaNotes: HubMediaNote[] = []): HubPostsResponse {
  return {
    posts,
    postApprovals: [],
    mediaNotes,
    propertyValues: [],
    workflowSelectOptions: [],
    instagramProfile: null,
  };
}

function openNote(postId: number): HubMediaNote {
  return {
    id: 9,
    post_id: postId,
    media_kind: 'image',
    link_id: 100,
    slide_index: 0,
    is_previous_version: false,
    t_seconds: null,
    x: null,
    y: null,
    author: 'client',
    author_name: null,
    body: 'x',
    status: 'open',
    resolved_at: null,
  } as HubMediaNote;
}

function Search() {
  return <span data-testid="search">{useLocation().search}</span>;
}

let lastQc: QueryClient;

function renderPage(opts: { path?: string; flagLinha?: boolean; readOnly?: boolean } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastQc = qc;
  const value = {
    bootstrap: {
      workspace: { name: 'Aurora', logo_url: '', brand_color: '#0f766e' },
      feature_linha_editorial: opts.flagLinha === true,
    },
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: opts.readOnly
      ? { kind: 'staff' as const, nome: 'Equipe' }
      : { kind: 'client' as const },
    readOnly: opts.readOnly === true,
  } as never;
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[opts.path ?? BASE]}>
          <Search />
          <Routes>
            <Route path="/:workspace/hub/:token/aprovacoes" element={<AprovacoesAppPage />} />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('AprovacoesAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    fetchPostsMock.mockResolvedValue(response([post()]));
    fetchLinhasMock.mockResolvedValue({ linhas: [] });
    fetchMaterialMock.mockResolvedValue([]);
    submitApprovalMock.mockResolvedValue({ ok: true });
  });

  it('shows the empty state', async () => {
    fetchPostsMock.mockResolvedValue(response([]));
    renderPage();
    expect(
      await screen.findByText('Tudo em dia. Nenhum post aguardando aprovação.'),
    ).toBeInTheDocument();
  });

  it('renders a card with media, date, network, caption and both actions, linking to the post', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: /Abrir Post de outubro/ });
    expect(link).toHaveAttribute('href', `${BASE}/1`);
    expect(link.querySelector('img')).toHaveAttribute('src', 'https://cdn/img.jpg');
    expect(link).toHaveTextContent('Instagram');
    expect(link).toHaveTextContent('Texto da legenda do post');
    expect(screen.getByRole('button', { name: 'Pedir ajuste' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
  });

  it('approves straight away without open media notes, and the card leaves the list', async () => {
    renderPage();
    const approve = await screen.findByRole('button', { name: 'Aprovar' });
    fetchPostsMock.mockResolvedValue(response([]));
    fireEvent.click(approve);
    await waitFor(() =>
      expect(submitApprovalMock).toHaveBeenCalledWith(TOKEN, 1, 'aprovado', undefined),
    );
    await waitFor(() => expect(screen.queryByText('Post de outubro')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('Post aprovado.');
  });

  it('asks first when the post has open media notes', async () => {
    fetchPostsMock.mockResolvedValue(response([post()], [openNote(1)]));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText('Aprovar este post?')).toBeInTheDocument();
    expect(submitApprovalMock).not.toHaveBeenCalled();
    const confirm = screen
      .getAllByRole('button', { name: 'Aprovar' })
      .find((b) => b.closest('[role="dialog"]'));
    fireEvent.click(confirm!);
    await waitFor(() =>
      expect(submitApprovalMock).toHaveBeenCalledWith(TOKEN, 1, 'aprovado', undefined),
    );
  });

  it('sends a correction with the trimmed text and the reason', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    const send = await screen.findByRole('button', { name: 'Enviar ajuste' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  trocar a foto ' } });
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    fireEvent.click(send);
    await waitFor(() =>
      expect(submitApprovalMock).toHaveBeenCalledWith(
        TOKEN,
        1,
        'correcao',
        'trocar a foto',
        'texto',
      ),
    );
    expect(toast.success).toHaveBeenCalledWith('Ajuste enviado.');
  });

  it('hides both decisions for staff', async () => {
    renderPage({ readOnly: true });
    expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir ajuste' })).not.toBeInTheDocument();
  });

  it('a pending suggestion holds both decisions on the card', async () => {
    fetchPostsMock.mockResolvedValue(
      response([
        post({
          pending_suggestion: {
            id: 1,
            suggested_conteudo: null,
            suggested_conteudo_plain: '',
            suggested_ig_caption: 'Nova',
            changed_fields: ['ig_caption'],
            updated_at: '2026-11-20T12:00:00Z',
          },
        } as Partial<HubPost>),
      ]),
    );
    renderPage();
    expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pedir ajuste' })).toBeDisabled();
    expect(screen.getByText(ptHubApp.approvals.suggestionPending)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(submitApprovalMock).not.toHaveBeenCalled();
  });

  it('shows no segmented control with only Posts', async () => {
    renderPage();
    await screen.findByText('Post de outubro');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('adds Linha with the flag and switches by ?aba=', async () => {
    renderPage({ flagLinha: true });
    await screen.findByText('Post de outubro');
    fireEvent.click(screen.getByRole('tab', { name: /Linha editorial/ }));
    expect(await screen.findByText('native linha segment')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Posts/ }));
    expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
  });

  it('opens on Linha with ?aba=linha', async () => {
    renderPage({ flagLinha: true, path: `${BASE}?aba=linha` });
    expect(await screen.findByText('native linha segment')).toBeInTheDocument();
  });

  it('ignores ?aba=linha with the flag off', async () => {
    renderPage({ path: `${BASE}?aba=linha` });
    expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
  });

  it('adds Material when there are open requests', async () => {
    fetchMaterialMock.mockResolvedValue([{ post_id: 1 }]);
    renderPage({ path: `${BASE}?aba=material` });
    expect(await screen.findByText('native material segment')).toBeInTheDocument();
    // The segment renders while the requests load; the tab appears once they arrive.
    expect(await screen.findByRole('tab', { name: /Material/ })).toBeInTheDocument();
  });

  it('shows neither cards nor the empty text while loading', async () => {
    fetchPostsMock.mockReturnValue(new Promise(() => undefined));
    renderPage();
    await screen.findByRole('heading', { name: 'Aprovações' });
    expect(screen.queryByText('Post de outubro')).not.toBeInTheDocument();
    expect(screen.queryByText(/Tudo em dia/)).not.toBeInTheDocument();
  });

  it('shows the load error and retries', async () => {
    fetchPostsMock.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Erro ao carregar aprovações/ }));
    expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
    expect(fetchPostsMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to Posts for ?aba=material with no requests', async () => {
    renderPage({ path: `${BASE}?aba=material` });
    expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
    expect(screen.queryByText('native material segment')).not.toBeInTheDocument();
  });

  describe('?pedido=', () => {
    const request = { post_id: 1, request: { items: [] } };

    it('renders the request screen without the large title or the segments', async () => {
      fetchMaterialMock.mockResolvedValue([request]);
      renderPage({ path: `${BASE}?aba=material&pedido=1` });
      expect(await screen.findByText('material screen 1 closed false')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Aprovações' })).not.toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(screen.queryByText('native material segment')).not.toBeInTheDocument();
    });

    it('keeps the screen, marked closed, when a refetch drops the request', async () => {
      fetchMaterialMock.mockResolvedValue([request]);
      renderPage({ path: `${BASE}?aba=material&pedido=1` });
      expect(await screen.findByText('material screen 1 closed false')).toBeInTheDocument();
      fetchMaterialMock.mockResolvedValue([]);
      await act(() => lastQc.invalidateQueries({ queryKey: [HUB_MATERIAL_KEY, TOKEN] }));
      expect(await screen.findByText('material screen 1 closed true')).toBeInTheDocument();
      expect(screen.getByTestId('search')).toHaveTextContent('pedido=1');
    });

    it('shows the loading note while the requests load', async () => {
      fetchMaterialMock.mockReturnValue(new Promise(() => undefined));
      renderPage({ path: `${BASE}?aba=material&pedido=1` });
      expect(await screen.findByText('material loading')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Aprovações' })).not.toBeInTheDocument();
    });

    it('drops a stale id and shows the list', async () => {
      renderPage({ path: `${BASE}?aba=material&pedido=9` });
      expect(await screen.findByText('Post de outubro')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId('search')).not.toHaveTextContent('pedido'));
      expect(screen.queryByText(/material screen/)).not.toBeInTheDocument();
    });

    it('a failed requests load shows the pushed error screen, not the list, and retries', async () => {
      fetchMaterialMock.mockRejectedValue(new Error('boom'));
      renderPage({ path: `${BASE}?aba=material&pedido=1` });
      const retry = await screen.findByRole('button', { name: 'material load error' });
      expect(screen.queryByRole('heading', { name: 'Aprovações' })).not.toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(screen.queryByText('native material segment')).not.toBeInTheDocument();
      expect(screen.getByTestId('search')).toHaveTextContent('pedido=1');
      fetchMaterialMock.mockResolvedValue([request]);
      fireEvent.click(retry);
      expect(await screen.findByText('material screen 1 closed false')).toBeInTheDocument();
    });

    it('a failed requests load without ?pedido= keeps the Material segment', async () => {
      fetchMaterialMock.mockRejectedValue(new Error('boom'));
      renderPage({ path: `${BASE}?aba=material` });
      expect(await screen.findByText('native material segment')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'material load error' })).toBeNull();
    });

    it('leaves to the Material segment when the request is done', async () => {
      fetchMaterialMock.mockResolvedValue([request]);
      renderPage({ path: `${BASE}?aba=material&pedido=1` });
      fireEvent.click(await screen.findByRole('button', { name: 'enviei' }));
      await waitFor(() =>
        expect(screen.getByTestId('search')).toHaveTextContent(/^\?aba=material$/),
      );
    });
  });

  it('removes ?aba= when switching back to Posts', async () => {
    renderPage({ flagLinha: true });
    await screen.findByText('Post de outubro');
    fireEvent.click(screen.getByRole('tab', { name: /Linha editorial/ }));
    await screen.findByText('native linha segment');
    expect(screen.getByTestId('search')).toHaveTextContent('?aba=linha');
    fireEvent.click(screen.getByRole('tab', { name: /Posts/ }));
    await screen.findByText('Post de outubro');
    expect(screen.getByTestId('search')).toHaveTextContent(/^$/);
  });

  it('never calls submitApproval for staff', async () => {
    renderPage({ readOnly: true });
    await screen.findByText('Post de outubro');
    expect(submitApprovalMock).not.toHaveBeenCalled();
  });

  it('refetches the posts after an approval', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(submitApprovalMock).toHaveBeenCalled());
    await waitFor(() => expect(fetchPostsMock).toHaveBeenCalledTimes(2));
  });

  it('sends one request for two synchronous taps on Aprovar', async () => {
    renderPage();
    const approve = await screen.findByRole('button', { name: 'Aprovar' });
    fireEvent.click(approve);
    fireEvent.click(approve);
    await waitFor(() => expect(submitApprovalMock).toHaveBeenCalled());
    expect(submitApprovalMock).toHaveBeenCalledTimes(1);
  });

  it('shows the confirmation again after a failed approve', async () => {
    fetchPostsMock.mockResolvedValue(response([post()], [openNote(1)]));
    submitApprovalMock.mockRejectedValueOnce(new Error('x'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    const pick = async () => {
      await screen.findByText('Aprovar este post?');
      const b = screen
        .getAllByRole('button', { name: 'Aprovar' })
        .find((el) => el.closest('[role="dialog"]'));
      fireEvent.click(b!);
    };
    await pick();
    await waitFor(() => expect(submitApprovalMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Aprovar este post?')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText('Aprovar este post?')).toBeInTheDocument();
  });

  it('shows a failed ajuste inside the sheet and keeps it open with the text', async () => {
    submitApprovalMock.mockRejectedValueOnce(new Error('x'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'ajustar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ajuste' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível enviar');
    expect(alert.closest('[role="dialog"]')).not.toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('ajustar');
  });

  it('shows the no-longer-pending message inside the sheet', async () => {
    submitApprovalMock.mockRejectedValueOnce(new Error('Post não está mais aguardando aprovação.'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'ajustar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ajuste' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Post não está mais aguardando aprovação.');
    expect(alert.closest('[role="dialog"]')).not.toBeNull();
  });

  it('drops the card at once after approving, before the refetch resolves', async () => {
    renderPage();
    const approve = await screen.findByRole('button', { name: 'Aprovar' });
    fetchPostsMock.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(approve);
    await waitFor(() => expect(screen.queryByText('Post de outubro')).not.toBeInTheDocument());
    expect(submitApprovalMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('drops the card at once after a correction', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    fetchPostsMock.mockReturnValue(new Promise(() => undefined));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'ajustar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ajuste' }));
    await waitFor(() => expect(screen.queryByText('Post de outubro')).not.toBeInTheDocument());
  });
});
