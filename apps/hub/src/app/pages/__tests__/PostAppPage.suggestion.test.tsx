import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchPosts: vi.fn(),
    fetchPost: vi.fn(),
    submitApproval: vi.fn(),
    submitEditSuggestion: vi.fn(),
  };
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

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { fetchMaterialRequests } from '../../../services/materialRequests';
import {
  fetchPost,
  fetchPosts,
  HubApiError,
  submitApproval,
  submitEditSuggestion,
} from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import { resetAppSessionForTests } from '../../appSession';
import type { HubBootstrap, HubPost, PendingEditSuggestion } from '../../../types';
import { PostAppPage } from '../PostAppPage';

const mPosts = vi.mocked(fetchPosts);
const mPost = vi.mocked(fetchPost);
const mSubmit = vi.mocked(submitApproval);
const mSave = vi.mocked(submitEditSuggestion);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';
const POST_PATH = `${BASE}/aprovacoes/5`;

const SUGGESTION: PendingEditSuggestion = {
  id: 1,
  suggested_conteudo: null,
  suggested_conteudo_plain: '',
  suggested_ig_caption: 'Legenda sugerida pelo cliente',
  changed_fields: ['ig_caption'],
  updated_at: '2026-11-20T12:00:00Z',
};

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

const res = (posts: HubPost[]) =>
  ({
    posts,
    postApprovals: [],
    mediaNotes: [],
    propertyValues: [],
    workflowSelectOptions: [],
  }) as never;

/** The shell's side: the chrome the page asked for, and a nav bar Back that follows it. */
function ChromeProbe() {
  const chrome = useAppChromeState();
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div
      data-testid="chrome"
      data-title={chrome.title ?? ''}
      data-back={chrome.backTo ?? ''}
      data-hide-tabs={String(!!chrome.hideTabBar)}
      data-location={`${loc.pathname}${loc.search}`}
      data-state-back={(loc.state as { back?: string } | null)?.back ?? ''}
    >
      <button onClick={() => navigate(-1)}>system back</button>
      {chrome.onBack ? (
        <button onClick={() => chrome.onBack?.(chrome.backTo ?? `${BASE}/aprovacoes`)}>
          nav back guarded
        </button>
      ) : (
        <Link to={chrome.backTo ?? `${BASE}/aprovacoes`}>nav back</Link>
      )}
      {chrome.trailing}
    </div>
  );
}

function renderPage(
  path: string,
  opts: {
    readOnly?: boolean;
    entries?: Array<string | { pathname: string; search?: string; state?: unknown }>;
  } = {},
) {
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
        <MemoryRouter
          initialEntries={opts.entries ?? [`${BASE}/aprovacoes`, path]}
          initialIndex={(opts.entries?.length ?? 2) - 1}
        >
          <AppChromeProvider>
            <ChromeProbe />
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="aprovacoes/:postId" element={<PostAppPage parent="aprovacoes" />} />
                <Route path="aprovacoes" element={<p>lista</p>} />
                <Route path="postagens/:postId" element={<p>outro post</p>} />
              </Route>
            </Routes>
          </AppChromeProvider>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

const chrome = () => screen.getByTestId('chrome');
const approveBtn = () => screen.getByRole('button', { name: 'Aprovar' });
const ajusteBtn = () => screen.getByRole('button', { name: 'Pedir ajuste' });

describe('PostAppPage: edit suggestion', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    unsaved.mockReset();
    mPosts.mockReset().mockResolvedValue(res([post()]));
    mPost.mockReset();
    vi.mocked(fetchMaterialRequests).mockReset().mockResolvedValue([]);
    mSubmit.mockReset().mockResolvedValue({} as never);
    mSave.mockReset().mockResolvedValue({ ok: true, pending_suggestion: SUGGESTION } as never);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
  });

  it('a pending suggestion: the caption shows it, and Aprovar and Pedir ajuste wait', async () => {
    mPosts.mockResolvedValue(res([post({ pending_suggestion: SUGGESTION })]));
    renderPage(POST_PATH);
    expect(await screen.findByText('Legenda sugerida pelo cliente')).toBeInTheDocument();
    expect(screen.queryByText('Legenda do post 5')).toBeNull();
    expect(screen.getByText('Sugestão enviada para revisão da equipe')).toBeInTheDocument();
    expect(approveBtn()).toBeDisabled();
    expect(ajusteBtn()).toBeDisabled();
    expect(
      screen.getByText('Para pedir correção, aguarde a equipe revisar sua sugestão.'),
    ).toBeInTheDocument();
    // "Ver alterações" opens the editor, titled for the pending suggestion.
    fireEvent.click(screen.getByRole('button', { name: /Ver alterações/ }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-title', 'Editar sugestão'));
    expect(chrome()).toHaveAttribute('data-location', `${POST_PATH}?editar=1`);
  });

  it('a rejected suggestion leaves a note on the post', async () => {
    mPosts.mockResolvedValue(
      res([post({ suggestion_rejected_at: '2026-11-21T12:00:00Z' } as Partial<HubPost>)]),
    );
    renderPage(POST_PATH);
    await screen.findByText('Legenda do post 5');
    expect(screen.getByText(/sugestão/i, { selector: '.hub-app-post__note' })).toBeInTheDocument();
    expect(approveBtn()).toBeEnabled();
  });

  it('?editar=1 renders the editor with its chrome, kept across a refetch', async () => {
    const { client } = renderPage(`${POST_PATH}?editar=1`);
    expect(await screen.findByRole('textbox', { name: 'Legenda do post' })).toHaveValue(
      'Legenda do post 5',
    );
    expect(chrome()).toHaveAttribute('data-title', 'Sugerir edição');
    expect(chrome()).toHaveAttribute('data-back', POST_PATH);
    expect(chrome()).toHaveAttribute('data-hide-tabs', 'true');
    // The post's own bar is gone; the editor's is there.
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Salvar edição' })).toBeInTheDocument();

    const calls = mPosts.mock.calls.length;
    await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
    await waitFor(() => expect(mPosts.mock.calls.length).toBeGreaterThan(calls));
    expect(chrome()).toHaveAttribute('data-title', 'Sugerir edição');
    expect(chrome()).toHaveAttribute('data-back', POST_PATH);
  });

  it('leaving the editor keeps the draft and holds Aprovar and Pedir ajuste until it is saved', async () => {
    renderPage(POST_PATH);
    fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
    const field = await screen.findByRole('textbox', { name: 'Legenda do post' });
    fireEvent.change(field, { target: { value: 'Legenda nova' } });
    expect(unsaved).toHaveBeenLastCalledWith(expect.any(Boolean));
    expect(unsaved.mock.calls.some(([v]) => v === true)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', POST_PATH));
    // Back on the post: the share button returns, Aprovar waits for the save.
    expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeInTheDocument();
    // Both decisions wait: a successful ajuste would leave Post and drop the draft.
    expect(approveBtn()).toBeDisabled();
    expect(ajusteBtn()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Edição não salva/ }));
    expect(await screen.findByRole('textbox', { name: 'Legenda do post' })).toHaveValue(
      'Legenda nova',
    );
  });

  it("the editor's Back pops to the post: state.back kept, no extra history entry", async () => {
    renderPage(POST_PATH, {
      entries: [`${BASE}/mensagens`, { pathname: POST_PATH, state: { back: 'mensagens' } }],
    });
    fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', `${POST_PATH}?editar=1`));
    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', POST_PATH));
    expect(chrome()).toHaveAttribute('data-state-back', 'mensagens');
    // One system Back leaves the post for Mensagens: the editor entry was popped, not stacked.
    fireEvent.click(screen.getByRole('button', { name: 'system back' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', `${BASE}/mensagens`));
  });

  it("a cold ?editar=1: the editor's Back replaces it with the post, keeping state.back", async () => {
    renderPage(`${POST_PATH}?editar=1`, {
      entries: [
        `${BASE}/mensagens`,
        { pathname: POST_PATH, search: '?editar=1', state: { back: 'mensagens' } },
      ],
    });
    await screen.findByRole('textbox', { name: 'Legenda do post' });
    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', POST_PATH));
    expect(chrome()).toHaveAttribute('data-state-back', 'mensagens');
    fireEvent.click(screen.getByRole('button', { name: 'system back' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', `${BASE}/mensagens`));
  });

  /** Types a caption in the editor and comes back to the post with the draft unsaved. */
  async function leaveDraftUnsaved() {
    fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Legenda nova' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', POST_PATH));
  }

  it('no draft: the nav bar Back stays a plain link', async () => {
    renderPage(POST_PATH);
    await screen.findByText('Legenda do post 5');
    expect(screen.getByRole('link', { name: 'nav back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'nav back guarded' })).toBeNull();
    expect(approveBtn()).toBeEnabled();
    expect(ajusteBtn()).toBeEnabled();
  });

  it('Back with an unsaved draft asks: Cancelar stays, Descartar leaves', async () => {
    renderPage(POST_PATH);
    await leaveDraftUnsaved();
    expect(screen.queryByRole('link', { name: 'nav back' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    expect(await screen.findByText('Descartar a edição não salva?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByText('Descartar a edição não salva?')).toBeNull());
    expect(chrome()).toHaveAttribute('data-location', POST_PATH);
    expect(screen.getByRole('button', { name: /Edição não salva/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', `${BASE}/aprovacoes`));
    expect(screen.getByText('lista')).toBeInTheDocument();
  });

  it('the unsaved edit cell reads as a way back to the editor', async () => {
    renderPage(POST_PATH);
    await leaveDraftUnsaved();
    const cell = screen.getByRole('button', { name: /Edição não salva/ });
    expect(cell).toHaveTextContent('Continuar');
    expect(screen.queryByRole('button', { name: /Salvar edição/ })).toBeNull();
  });

  it('Pedido de material with an unsaved draft asks first', async () => {
    vi.mocked(fetchMaterialRequests).mockResolvedValue([
      {
        post_id: 5,
        titulo: 'Post 5',
        tipo: 'feed',
        scheduled_at: null,
        platform: 'instagram',
        client_visible: true,
        files_by_item: {},
        request: {
          id: 1,
          post_id: 5,
          status: 'aberto',
          closed_by: null,
          closed_at: null,
          opened_at: '2026-11-01T10:00:00.000Z',
          items: [],
        },
      } as never,
    ]);
    renderPage(POST_PATH);
    await leaveDraftUnsaved();
    fireEvent.click(await screen.findByRole('button', { name: /Pedido de material/ }));
    expect(await screen.findByText('Descartar a edição não salva?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByText('Descartar a edição não salva?')).toBeNull());
    expect(chrome()).toHaveAttribute('data-location', POST_PATH);

    fireEvent.click(screen.getByRole('button', { name: /Pedido de material/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() =>
      expect(chrome()).toHaveAttribute('data-location', `${BASE}/aprovacoes?aba=material&pedido=5`),
    );
  });

  it('a save round trip: the suggestion comes back pending and nothing is left unsaved', async () => {
    const saved: PendingEditSuggestion = { ...SUGGESTION, suggested_ig_caption: 'Legenda nova' };
    mSave.mockResolvedValue({ ok: true, pending_suggestion: saved } as never);
    renderPage(POST_PATH);
    fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Legenda nova' },
    });
    mPosts.mockResolvedValue(res([post({ pending_suggestion: saved })]));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar edição' }));
    await waitFor(() => expect(mSave).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mSave.mock.calls[0][1]).toBe(5);
    await waitFor(() => expect(chrome()).toHaveAttribute('data-title', 'Editar sugestão'));

    fireEvent.click(screen.getByRole('button', { name: 'nav back guarded' }));
    expect(await screen.findByText('Sugestão enviada para revisão da equipe')).toBeInTheDocument();
    expect(screen.getByText('Legenda nova')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edição não salva/ })).toBeNull();
    expect(
      screen.getByText('Para pedir correção, aguarde a equipe revisar sua sugestão.'),
    ).toBeInTheDocument();
  });

  it('an idle refetch with a team edit to the caption leaves Aprovar enabled', async () => {
    const { client } = renderPage(POST_PATH);
    await screen.findByText('Legenda do post 5');
    mPosts.mockResolvedValue(res([post({ ig_caption: 'Legenda da equipe' })]));
    await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
    expect(await screen.findByText('Legenda da equipe')).toBeInTheDocument();
    expect(approveBtn()).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Edição não salva/ })).toBeNull();
  });

  it('decided elsewhere mid-edit: the editor closes and the staged draft holds nothing', async () => {
    const { client } = renderPage(POST_PATH);
    fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Legenda nova' },
    });
    mPosts.mockResolvedValue(res([post({ status: 'agendado' })]));
    await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', POST_PATH));
    expect(screen.queryByRole('textbox')).toBeNull();
    // Nothing keeps the body any more: once the post goes, the screen says so.
    mPosts.mockResolvedValue(res([]));
    mPost.mockRejectedValue(new HubApiError('Post não encontrado.', 404));
    await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
    expect(await screen.findByText('Post indisponível')).toBeInTheDocument();
  });

  it('a cold ?editar=1 on a decided post drops the param and shows the post', async () => {
    mPosts.mockResolvedValue(res([post({ status: 'agendado' })]));
    renderPage(`${POST_PATH}?editar=1`);
    await screen.findByText('Legenda do post 5');
    await waitFor(() => expect(chrome()).toHaveAttribute('data-location', POST_PATH));
    expect(screen.queryByRole('button', { name: /Sugerir edição/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('staff: the diff of a pending suggestion only, no fields and no save', async () => {
    mPosts.mockResolvedValue(res([post({ pending_suggestion: SUGGESTION })]));
    const { container } = renderPage(POST_PATH, { readOnly: true });
    fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
    await waitFor(() => expect(chrome()).toHaveAttribute('data-title', 'Editar sugestão'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salvar edição' })).toBeNull();
    expect(container.querySelector('.hub-app-suggestion__diff')).not.toBeNull();
    expect(mSave).not.toHaveBeenCalled();
  });

  it('staff without a suggestion: no Sugerir edição row', async () => {
    renderPage(POST_PATH, { readOnly: true });
    await screen.findByText('Legenda do post 5');
    expect(screen.queryByRole('button', { name: /Sugerir edição/ })).toBeNull();
  });
});
