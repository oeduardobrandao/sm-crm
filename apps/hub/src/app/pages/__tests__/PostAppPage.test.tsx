import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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
    fetchPostHistory: vi.fn(),
  };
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
  return { ...actual, canDownloadGeral: vi.fn(() => false), downloadGeralContent: vi.fn() };
});
// The ajuste sheet is Task 4's; a stub that sends a fixed request.
vi.mock('../aprovacoes/AjusteSheet', () => ({
  AjusteSheet: (p: {
    open: boolean;
    onSubmit: (c: string, m: string | null) => Promise<boolean> | void;
    error?: string | null;
  }) =>
    p.open ? (
      <div data-testid="ajuste-stub">
        <button type="button" onClick={() => void p.onSubmit('texto', 'legenda')}>
          stub enviar ajuste
        </button>
        {p.error && <p data-testid="ajuste-error">{p.error}</p>}
      </div>
    ) : null,
}));
vi.mock('../../../components/posts/PostDetailDialog', () => ({
  PostDetailDialog: (p: {
    currentId: number | null;
    standalone?: boolean;
    workspaceName?: string;
    onApprovalSubmitted: () => void;
    onNavigate: (id: number | null) => void;
  }) => (
    <div data-testid="web-dialog">
      web dialog {p.currentId} {p.standalone ? 'standalone' : ''} {p.workspaceName}
      {/* The dialog's own order when a hold ends: close, then report the decision. */}
      <button
        type="button"
        onClick={() => {
          p.onNavigate(null);
          p.onApprovalSubmitted();
        }}
      >
        stub web aprovar
      </button>
      {/* A comment, a saved suggestion or a refused approval: reported, the dialog stays. */}
      <button type="button" onClick={p.onApprovalSubmitted}>
        stub web comentar
      </button>
      <button type="button" onClick={() => p.onNavigate(null)}>
        stub web fechar
      </button>
    </div>
  ),
}));

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchPost, fetchPostHistory, fetchPosts, HubApiError, submitApproval } from '../../../api';
import { canDownloadGeral, downloadGeralContent } from '../../../lib/geralDownload';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import { resetAppSessionForTests } from '../../appSession';
import type { HubBootstrap, HubMediaNote, HubPost } from '../../../types';
import { PostAppPage } from '../PostAppPage';

const mPosts = vi.mocked(fetchPosts);
const mPost = vi.mocked(fetchPost);
const mSubmit = vi.mocked(submitApproval);
const mHistory = vi.mocked(fetchPostHistory);
const mCanDownload = vi.mocked(canDownloadGeral);
const mDownload = vi.mocked(downloadGeralContent);
const mToast = vi.mocked(toast);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function post(id: number, over: Partial<HubPost> = {}): HubPost {
  return {
    id,
    titulo: `Post ${id}`,
    tipo: 'feed',
    status: 'enviado_cliente',
    scheduled_at: '2026-12-01T12:00:00Z',
    ig_caption: `Legenda do post ${id}`,
    conteudo_plain: '',
    media: [
      {
        id: 100 + id,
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

const res = (posts: HubPost[], mediaNotes: HubMediaNote[] = []) =>
  ({
    posts,
    postApprovals: [],
    mediaNotes,
    propertyValues: [],
    workflowSelectOptions: [],
  }) as never;

function ChromeProbe() {
  const chrome = useAppChromeState();
  return (
    <div data-testid="chrome" data-hide-tabs={String(!!chrome.hideTabBar)}>
      {chrome.trailing}
    </div>
  );
}

function Probe() {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div data-testid="probe">
      {loc.pathname}
      <button type="button" onClick={() => navigate(-1)}>
        probe back
      </button>
    </div>
  );
}

function renderPage(
  path: string,
  opts: { readOnly?: boolean; parent?: 'aprovacoes' | 'postagens' } = {},
) {
  const parent = opts.parent ?? 'aprovacoes';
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
    viewer: opts.readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly: opts.readOnly ?? false,
  };
  // The parent tab sits under the post, so a replace (not a push) can be checked by going back.
  const view = render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <ChromeProbe />
          <MemoryRouter initialEntries={[`${BASE}/${parent}`, path]} initialIndex={1}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path={`${parent}/:postId`} element={<PostAppPage parent={parent} />} />
                <Route path={parent} element={<Probe />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

/** After a decision: the parent tab, and Back does not bring the post back (replace). */
async function expectLeftWithReplace(parentPath: string) {
  expect(await screen.findByTestId('probe')).toHaveTextContent(parentPath);
  fireEvent.click(screen.getByRole('button', { name: 'probe back' }));
  expect(screen.getByTestId('probe')).toHaveTextContent(parentPath);
  expect(screen.queryByText(/Legenda do post/)).toBeNull();
}

const actionBar = () => screen.queryByRole('button', { name: 'Aprovar' });

describe('PostAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    unsaved.mockReset();
    mPosts.mockReset().mockResolvedValue(res([post(5)]));
    mPost.mockReset();
    mSubmit.mockReset().mockResolvedValue({} as never);
    mHistory.mockReset().mockResolvedValue({ events: [], approvals: [] });
    mCanDownload.mockReset().mockReturnValue(false);
    mDownload.mockReset();
    mToast.mockReset();
    mToast.success.mockReset();
    mToast.error.mockReset();
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
    vi.unstubAllGlobals();
  });

  it('hides the tab bar and puts a share button in the nav bar', async () => {
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    const chrome = screen.getByTestId('chrome');
    await waitFor(() => expect(chrome).toHaveAttribute('data-hide-tabs', 'true'));
    expect(within(chrome).getByRole('button', { name: 'Compartilhar' })).toBeInTheDocument();
  });

  it('shares with navigator.share when there is one', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, share });
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    fireEvent.click(
      await within(screen.getByTestId('chrome')).findByRole('button', { name: 'Compartilhar' }),
    );
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        url: `${window.location.origin}${BASE}/postagens/5`,
      }),
    );
    expect(mToast).not.toHaveBeenCalled();
  });

  it('a cancelled share does nothing', async () => {
    const share = vi.fn(async () => {
      throw Object.assign(new Error('cancel'), { name: 'AbortError' });
    });
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText } });
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    fireEvent.click(
      await within(screen.getByTestId('chrome')).findByRole('button', { name: 'Compartilhar' }),
    );
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(writeText).not.toHaveBeenCalled();
    expect(mToast.error).not.toHaveBeenCalled();
  });

  it('without navigator.share copies the link and toasts', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText } });
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    fireEvent.click(
      await within(screen.getByTestId('chrome')).findByRole('button', { name: 'Compartilhar' }),
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${BASE}/postagens/5`),
    );
    expect(mToast).toHaveBeenCalledWith('Link copiado.');
  });

  it('shows the media pager, the caption and the detail rows', async () => {
    renderPage(`${BASE}/aprovacoes/5`);
    expect(await screen.findByText('Legenda do post 5')).toBeInTheDocument();
    expect(screen.getByTestId('pager-scroller')).toBeInTheDocument();
    expect(screen.getByText('Data')).toBeInTheDocument();
    expect(screen.getByText('Rede')).toBeInTheDocument();
    expect(screen.getByText('Instagram')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Comentários e histórico/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Baixar/ })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Legenda de cada plataforma' })).toBeNull();
  });

  it('per-platform captions get a segmented control', async () => {
    mPosts.mockResolvedValue(
      res([
        post(5, {
          ig_caption: 'Legenda IG',
          tiktok_caption: 'Legenda TT',
          targets: ['instagram', 'tiktok'],
        } as Partial<HubPost>),
      ]),
    );
    renderPage(`${BASE}/aprovacoes/5`);
    const group = await screen.findByRole('radiogroup', { name: 'Legenda de cada plataforma' });
    expect(screen.getByText('Legenda IG')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('radio', { name: 'TikTok' }));
    expect(screen.getByText('Legenda TT')).toBeInTheDocument();
  });

  it('Comentários e histórico opens the history sheet', async () => {
    renderPage(`${BASE}/aprovacoes/5`);
    fireEvent.click(await screen.findByRole('button', { name: /Comentários e histórico/ }));
    expect(await screen.findByRole('dialog', { name: 'Comentários e histórico' })).toBeVisible();
    await waitFor(() => expect(mHistory).toHaveBeenCalledWith(TOKEN, 5));
  });

  it('Baixar shows only when the post can be downloaded', async () => {
    mCanDownload.mockReturnValue(true);
    mDownload.mockResolvedValue('saved');
    renderPage(`${BASE}/aprovacoes/5`);
    fireEvent.click(await screen.findByRole('button', { name: /Baixar/ }));
    await waitFor(() => expect(mDownload).toHaveBeenCalled());
  });

  it('approve: sends, toasts, refetches and goes back to the parent tab', async () => {
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    expect(screen.getByRole('button', { name: 'Pedir ajuste' })).toBeInTheDocument();
    fireEvent.click(actionBar()!);
    await waitFor(() => expect(mSubmit).toHaveBeenCalledWith(TOKEN, 5, 'aprovado', undefined));
    await expectLeftWithReplace(`${BASE}/aprovacoes`);
    expect(mToast.success).toHaveBeenCalledWith('Post aprovado.');
    await waitFor(() => expect(mPosts.mock.calls.length).toBeGreaterThan(1));
  });

  it('under postagens the parent tab is postagens', async () => {
    renderPage(`${BASE}/postagens/5`, { parent: 'postagens' });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Aprovar' }))[0]);
    await expectLeftWithReplace(`${BASE}/postagens`);
  });

  it('approve with open media notes asks first', async () => {
    const note = { id: 1, post_id: 5, status: 'open' } as unknown as HubMediaNote;
    mPosts.mockResolvedValue(res([post(5)], [note]));
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    fireEvent.click(actionBar()!);
    expect(mSubmit).not.toHaveBeenCalled();
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /Aprovar mesmo assim/ }));
    await waitFor(() => expect(mSubmit).toHaveBeenCalledWith(TOKEN, 5, 'aprovado', undefined));
  });

  it('Pedir ajuste sends a correction, toasts and goes back', async () => {
    renderPage(`${BASE}/aprovacoes/5`);
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    fireEvent.click(await screen.findByRole('button', { name: 'stub enviar ajuste' }));
    await waitFor(() =>
      expect(mSubmit).toHaveBeenCalledWith(TOKEN, 5, 'correcao', 'texto', 'legenda'),
    );
    await expectLeftWithReplace(`${BASE}/aprovacoes`);
    expect(mToast.success).toHaveBeenCalledWith('Ajuste enviado.');
  });

  it('a failed ajuste keeps the sheet open and the page on the post', async () => {
    mSubmit.mockRejectedValue(new Error('boom'));
    renderPage(`${BASE}/aprovacoes/5`);
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    fireEvent.click(await screen.findByRole('button', { name: 'stub enviar ajuste' }));
    await waitFor(() => expect(mSubmit).toHaveBeenCalled());
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Não foi possível enviar. Tente novamente.',
    );
    expect(screen.getByTestId('ajuste-stub')).toBeInTheDocument();
    expect(screen.queryByTestId('probe')).toBeNull();
  });

  it('flags unsaved work while a decision is in flight (Review Focus 3, page side)', async () => {
    let resolve!: (v: never) => void;
    mSubmit.mockImplementation(() => new Promise((r) => (resolve = r)));
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    expect(unsaved).not.toHaveBeenCalledWith(true);
    fireEvent.click(actionBar()!);
    await waitFor(() => expect(unsaved).toHaveBeenCalledWith(true));
    resolve({} as never);
    expect(await screen.findByTestId('probe')).toBeInTheDocument();
  });

  it('a post no longer pending: notice, then the action bar goes (Review Focus 1)', async () => {
    mPosts
      .mockResolvedValueOnce(res([post(5)]))
      .mockResolvedValue(res([post(5, { status: 'aprovado_cliente' })]));
    mSubmit.mockRejectedValue(new Error('Post não está mais aguardando aprovação.'));
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    fireEvent.click(actionBar()!);
    expect(await screen.findByText('Post não está mais aguardando aprovação.')).toBeVisible();
    await waitFor(() => expect(actionBar()).toBeNull());
    expect(screen.getByText('Legenda do post 5')).toBeInTheDocument();
    expect(screen.queryByTestId('probe')).toBeNull();
  });

  it('a cold open outside the loaded list fetches that post (Review Focus 2)', async () => {
    mPosts.mockResolvedValue(res([post(5)]));
    mPost.mockResolvedValue(res([post(77)]));
    renderPage(`${BASE}/postagens/77`, { parent: 'postagens' });
    expect(await screen.findByText('Legenda do post 77')).toBeInTheDocument();
    expect(mPost).toHaveBeenCalledWith(TOKEN, 77);
  });

  it('an unknown id shows Post indisponível with a back link (Review Focus 2)', async () => {
    mPost.mockRejectedValue(new HubApiError('Post não encontrado.', 404));
    renderPage(`${BASE}/postagens/404`, { parent: 'postagens' });
    expect(await screen.findByText('Post indisponível')).toBeInTheDocument();
    const back = screen.getByRole('link', { name: 'Voltar' });
    expect(back).toHaveAttribute('href', `${BASE}/postagens`);
    await waitFor(() =>
      expect(screen.getByTestId('chrome')).toHaveAttribute('data-hide-tabs', 'true'),
    );
  });

  it('a non-numeric id is unavailable without fetching it', async () => {
    renderPage(`${BASE}/aprovacoes/abc`);
    expect(await screen.findByText('Post indisponível')).toBeInTheDocument();
    expect(mPost).not.toHaveBeenCalled();
  });

  it('staff: no action bar, no composer, nothing sent (Review Focus 4)', async () => {
    mHistory.mockResolvedValue({
      events: [],
      approvals: [
        {
          id: 1,
          action: 'mensagem',
          comentario: 'Oi',
          motivo: null,
          is_workspace_user: false,
          created_at: '2026-11-10T12:00:00Z',
        },
      ],
    });
    renderPage(`${BASE}/aprovacoes/5`, { readOnly: true });
    await screen.findByText('Legenda do post 5');
    expect(actionBar()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pedir ajuste' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Comentários e histórico/ }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Comentários' }));
    expect(await screen.findByText('Oi')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(mSubmit).not.toHaveBeenCalled();
  });

  it('a post not awaiting approval has no action bar', async () => {
    mPosts.mockResolvedValue(res([post(5, { status: 'agendado' })]));
    renderPage(`${BASE}/aprovacoes/5`);
    await screen.findByText('Legenda do post 5');
    expect(actionBar()).toBeNull();
  });

  it.each(['Notas na mídia', 'Sugerir edição', 'Referências'])(
    'Mais opções: %s opens the web dialog for this post',
    async (row) => {
      renderPage(`${BASE}/aprovacoes/5`, { readOnly: row === 'Referências' });
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(row) }));
      expect(await screen.findByTestId('web-dialog')).toHaveTextContent('web dialog 5 standalone');
    },
  );

  describe('fix wave', () => {
    async function typeComment(text: string) {
      fireEvent.click(await screen.findByRole('button', { name: /Comentários e histórico/ }));
      const sheet = await screen.findByRole('dialog', { name: 'Comentários e histórico' });
      fireEvent.click(await within(sheet).findByRole('radio', { name: 'Comentários' }));
      fireEvent.change(within(sheet).getByRole('textbox'), { target: { value: text } });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Comentários e histórico' })).toBeNull(),
      );
    }

    it('a failed Aprovar with no sheet open toasts and re-enables the bar', async () => {
      mSubmit.mockRejectedValue(new Error('boom'));
      renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      fireEvent.click(actionBar()!);
      await waitFor(() =>
        expect(mToast.error).toHaveBeenCalledWith('Não foi possível enviar. Tente novamente.'),
      );
      await waitFor(() => expect(actionBar()).toBeEnabled());
    });

    it('a failed ajuste shows the error inside the sheet', async () => {
      mSubmit.mockRejectedValue(new Error('boom'));
      renderPage(`${BASE}/aprovacoes/5`);
      fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
      fireEvent.click(await screen.findByRole('button', { name: 'stub enviar ajuste' }));
      expect(await screen.findByTestId('ajuste-error')).toHaveTextContent(
        'Não foi possível enviar. Tente novamente.',
      );
    });

    it('an unsent comment: Aprovar asks to discard it first', async () => {
      renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      await typeComment('Um comentário');
      fireEvent.click(actionBar()!);
      let sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText('Descartar as alterações não enviadas?')).toBeInTheDocument();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(mSubmit).not.toHaveBeenCalled();

      fireEvent.click(actionBar()!);
      sheet = await screen.findByRole('dialog');
      fireEvent.click(within(sheet).getByRole('button', { name: 'Descartar e continuar' }));
      await waitFor(() => expect(mSubmit).toHaveBeenCalledWith(TOKEN, 5, 'aprovado', undefined));
    });

    it('an unsent comment and open notes: one sheet, one decision', async () => {
      const note = { id: 1, post_id: 5, status: 'open' } as unknown as HubMediaNote;
      mPosts.mockResolvedValue(res([post(5)], [note]));
      renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      await typeComment('Um comentário');
      fireEvent.click(actionBar()!);
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText(/Descartar as alterações não enviadas\?/)).toBeInTheDocument();
      expect(within(sheet).getByText(/comentário em aberto/)).toBeInTheDocument();
      fireEvent.click(within(sheet).getByRole('button', { name: /Aprovar mesmo assim/ }));
      await waitFor(() => expect(mSubmit).toHaveBeenCalledTimes(1));
      expect(screen.queryAllByRole('dialog')).toHaveLength(0);
    });

    it('an unsent comment: the ajuste send asks first and proceeds on confirm', async () => {
      renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      await typeComment('Um comentário');
      fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
      fireEvent.click(await screen.findByRole('button', { name: 'stub enviar ajuste' }));
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText('Descartar as alterações não enviadas?')).toBeInTheDocument();
      expect(mSubmit).not.toHaveBeenCalled();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Descartar e continuar' }));
      await waitFor(() =>
        expect(mSubmit).toHaveBeenCalledWith(TOKEN, 5, 'correcao', 'texto', 'legenda'),
      );
    });

    it('a refetch that drops the post keeps the body while the single query runs', async () => {
      const { client } = renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      mPosts.mockResolvedValue(res([]));
      mPost.mockImplementation(() => new Promise(() => undefined));
      await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
      await waitFor(() => expect(mPost).toHaveBeenCalledWith(TOKEN, 5));
      expect(screen.getByText('Legenda do post 5')).toBeInTheDocument();
      expect(screen.queryByText('Carregando post...')).toBeNull();
    });

    it('then gone for good: Post indisponível, unless a sheet is open', async () => {
      const { client } = renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      fireEvent.click(screen.getByRole('button', { name: /Comentários e histórico/ }));
      await screen.findByRole('dialog', { name: 'Comentários e histórico' });
      mPosts.mockResolvedValue(res([]));
      mPost.mockRejectedValue(new HubApiError('Post não encontrado.', 404));
      await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
      await waitFor(() => expect(mPost).toHaveBeenCalled());
      expect(screen.getByRole('dialog', { name: 'Comentários e histórico' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
      expect(await screen.findByText('Post indisponível')).toBeInTheDocument();
    });

    it('both loads fail on the network: a retry state, not Post indisponível', async () => {
      mPosts.mockRejectedValue(new Error('network'));
      mPost.mockRejectedValue(new Error('network'));
      renderPage(`${BASE}/aprovacoes/5`);
      expect(await screen.findByText('Não foi possível carregar o post.')).toBeInTheDocument();
      expect(screen.queryByText('Post indisponível')).toBeNull();
      mPosts.mockResolvedValue(res([post(5)]));
      fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      expect(await screen.findByText('Legenda do post 5')).toBeInTheDocument();
    });

    it('patches the cached status before leaving', async () => {
      const { client } = renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      mPosts.mockImplementation(() => new Promise(() => undefined));
      fireEvent.click(actionBar()!);
      await screen.findByTestId('probe');
      const cached = client.getQueryData<{ posts: HubPost[] }>(['hub-posts', TOKEN]);
      expect(cached?.posts.find((p) => p.id === 5)?.status).toBe('aprovado_cliente');
    });

    it('an approval that scheduled the post says so', async () => {
      mSubmit.mockResolvedValue({ scheduled: true } as never);
      renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      fireEvent.click(actionBar()!);
      await screen.findByTestId('probe');
      expect(mToast.success).toHaveBeenCalledWith('Post aprovado e agendado para publicação.');
    });

    it('a decision taken in the web fallback leaves like the native actions', async () => {
      renderPage(`${BASE}/aprovacoes/5`);
      fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
      expect(await screen.findByTestId('web-dialog')).toHaveTextContent('Studio Aurora');
      mPosts.mockResolvedValue(res([post(5, { status: 'aprovado_cliente' })]));
      fireEvent.click(screen.getByRole('button', { name: 'stub web aprovar' }));
      await expectLeftWithReplace(`${BASE}/aprovacoes`);
      expect(mToast.success).toHaveBeenCalledWith('Post aprovado.');
    });

    it('a published link that fails sanitizing does not open', async () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      mPosts.mockResolvedValue(
        res([
          post(5, {
            status: 'postado',
            instagram_permalink: 'javascript:alert(1)',
          } as Partial<HubPost>),
        ]),
      );
      renderPage(`${BASE}/aprovacoes/5`);
      fireEvent.click(await screen.findByRole('button', { name: 'Ver no Instagram' }));
      expect(open).not.toHaveBeenCalled();
      open.mockRestore();
    });

    it('waits for the ajuste sheet entry to pop, with a timeout fallback', async () => {
      window.history.replaceState({ idx: 0 }, '');
      try {
        renderPage(`${BASE}/aprovacoes/5`);
        fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
        // What the kit sheet does in a browser router: push one entry.
        window.history.pushState({ idx: 1 }, '');
        fireEvent.click(await screen.findByRole('button', { name: 'stub enviar ajuste' }));
        await waitFor(() => expect(mToast.success).toHaveBeenCalled());
        expect(screen.queryByTestId('probe')).toBeNull();
        expect(await screen.findByTestId('probe', {}, { timeout: 2000 })).toBeInTheDocument();
      } finally {
        window.history.replaceState(null, '');
      }
    });
    it('a comment in the fallback, then native Aprovar: one toast, one navigation (A)', async () => {
      renderPage(`${BASE}/aprovacoes/5`);
      fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'stub web comentar' }));
      // A person closes later, in another task (never in the same tick as the report).
      await new Promise((r) => setTimeout(r, 0));
      fireEvent.click(screen.getByRole('button', { name: 'stub web fechar' }));
      await waitFor(() => expect(screen.queryByTestId('web-dialog')).toBeNull());
      mPosts.mockResolvedValue(res([post(5, { status: 'aprovado_cliente' })]));
      fireEvent.click(actionBar()!);
      await expectLeftWithReplace(`${BASE}/aprovacoes`);
      await new Promise((r) => setTimeout(r, 50));
      expect(mToast.success).toHaveBeenCalledTimes(1);
    });

    it('a refused approval in the fallback, closed by hand: no toast, no leave (B)', async () => {
      renderPage(`${BASE}/aprovacoes/5`);
      fireEvent.click(await screen.findByRole('button', { name: /Sugerir edição/ }));
      mPosts.mockResolvedValue(res([post(5, { status: 'aprovado_cliente' })]));
      fireEvent.click(await screen.findByRole('button', { name: 'stub web comentar' }));
      // A person closes later, in another task (never in the same tick as the report).
      await new Promise((r) => setTimeout(r, 0));
      fireEvent.click(screen.getByRole('button', { name: 'stub web fechar' }));
      expect(await screen.findByText('Aprovado')).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 50));
      expect(mToast.success).not.toHaveBeenCalled();
      expect(screen.queryByTestId('probe')).toBeNull();
      expect(actionBar()).toBeNull();
    });

    it('the post stops being actionable with the confirm sheet up: it closes, nothing is sent', async () => {
      const note = { id: 1, post_id: 5, status: 'open' } as unknown as HubMediaNote;
      mPosts.mockResolvedValue(res([post(5)], [note]));
      const { client } = renderPage(`${BASE}/aprovacoes/5`);
      await screen.findByText('Legenda do post 5');
      fireEvent.click(actionBar()!);
      await screen.findByRole('dialog');
      mPosts.mockResolvedValue(res([post(5, { status: 'aprovado_cliente' })], [note]));
      await client.invalidateQueries({ queryKey: ['hub-posts', TOKEN], exact: true });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(mSubmit).not.toHaveBeenCalled();
    });
  });
});
