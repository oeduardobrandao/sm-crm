import React from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => vi.fn() };
});

import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../store', () => ({
  getClientes: vi.fn(),
  createAvulsoPost: vi.fn(),
  updateWorkflowPost: vi.fn(),
  removeWorkflowPost: vi.fn(),
  getHubToken: vi.fn(),
  // Not used by the page anymore -- kept as spies so the express flow can be
  // asserted to never manufacture or touch a workflow.
  addWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  addPostDestination: vi.fn(),
  removePostDestination: vi.fn(),
  getPostTargets: vi.fn(),
}));

vi.mock('../../../services/instagram', () => ({
  publishInstagramPostNow: vi.fn(),
}));

vi.mock('../../../services/tiktok', async () => {
  const actual = await vi.importActual<typeof import('../../../services/tiktok')>(
    '../../../services/tiktok',
  );
  return { ...actual, publishTikTokPostNow: vi.fn() };
});

// The real panel talks to TikTok; this one reports readiness on a click.
vi.mock('../../entregas/components/TikTokSettingsPanel', () => ({
  TikTokSettingsPanel: ({
    onReadinessChange,
    onFieldChange,
  }: {
    onReadinessChange?: (r: { complete: boolean; reason?: string }) => void;
    onFieldChange: (field: string, value: unknown) => void;
  }) => (
    <div data-testid="tiktok-panel">
      <button type="button" onClick={() => onReadinessChange?.({ complete: true })}>
        Completar TikTok
      </button>
      <button
        type="button"
        onClick={() => onFieldChange('tiktok_settings', { brand_content_toggle: false })}
      >
        Sem conteúdo de marca
      </button>
    </div>
  ),
}));

vi.mock('../../../hooks/useWorkspaceLimits', () => ({
  useWorkspaceLimits: vi.fn(),
}));

const { db } = vi.hoisted(() => ({
  db: {
    igClients: [] as { client_id: number }[],
    ttClients: [] as { client_id: number }[],
    igAccount: null as Record<string, unknown> | null,
    ttAccount: null as Record<string, unknown> | null,
    igError: false,
    ttError: false,
    // Holds the per-client TikTok read open until released.
    ttGate: null as Promise<void> | null,
    postStatus: 'aprovado_cliente' as string | null,
  },
}));
// Table-aware: list reads await the query, single reads end in maybeSingle().
vi.mock('../../../lib/supabase', () => {
  const list = (table: string) =>
    table === 'instagram_accounts' ? db.igClients : table === 'tiktok_accounts' ? db.ttClients : [];
  const single = (table: string) =>
    table === 'instagram_accounts'
      ? db.igAccount
      : table === 'tiktok_accounts'
        ? db.ttAccount
        : { status: db.postStatus };
  return {
    supabase: {
      from: vi.fn((table: string) => {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.maybeSingle = async () => {
          if (table === 'tiktok_accounts' && db.ttGate) await db.ttGate;
          return (table === 'instagram_accounts' && db.igError) ||
            (table === 'tiktok_accounts' && db.ttError)
            ? { data: null, error: { message: 'leitura falhou' } }
            : { data: single(table), error: null };
        };
        q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve({ data: list(table) }).then(res, rej);
        return q;
      }),
    },
  };
});

const { galleryProps, VIDEOS } = vi.hoisted(() => {
  const video = (id: number, width?: number, height?: number) => ({
    id,
    kind: 'video',
    url: 'clip.mp4',
    original_filename: 'clip.mp4',
    width,
    height,
  });
  return {
    galleryProps: { current: null as Record<string, unknown> | null },
    VIDEOS: {
      'Simulate 16:9 video': video(2, 1920, 1080),
      'Simulate 9:16 video': video(3, 1080, 1920),
      'Simulate square video': video(4, 1080, 1080),
      'Simulate video without dimensions': video(5),
    },
  };
});
vi.mock('../../entregas/components/PostMediaGallery', () => ({
  PostMediaGallery: (props: { onChange?: (m: any[]) => void }) => {
    galleryProps.current = props;
    return (
      <div data-testid="media-gallery">
        <button
          onClick={() =>
            props.onChange?.([
              { id: 1, kind: 'image', url: 'test.jpg', original_filename: 'test.jpg' },
            ])
          }
        >
          Simulate Upload
        </button>
        {Object.entries(VIDEOS).map(([label, media]) => (
          <button key={label} type="button" onClick={() => props.onChange?.([media])}>
            {label}
          </button>
        ))}
      </div>
    );
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// Esta suíte cobre o layout de desktop; o do celular (abaixo de 768px) tem a sua
// própria em *.phone.test.tsx. jsdom responde false a todo matchMedia.
vi.mock('@/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));

import ExpressPostPage from '../ExpressPostPage';
import {
  getClientes,
  createAvulsoPost,
  updateWorkflowPost,
  removeWorkflowPost,
  getHubToken,
  addWorkflow,
  updateWorkflow,
  addPostDestination,
  removePostDestination,
  getPostTargets,
} from '../../../store';
import { publishInstagramPostNow } from '../../../services/instagram';
import { publishTikTokPostNow } from '../../../services/tiktok';
import { useWorkspaceLimits } from '../../../hooks/useWorkspaceLimits';
import { toast } from 'sonner';
import { VidroToolbarHarness } from '@/test/vidroToolbar';

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    qc,
    ...render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
      </MemoryRouter>,
    ),
  };
}

const mockClientes = [
  {
    id: 1,
    nome: 'Client A',
    sigla: 'CA',
    cor: '#000',
    plano: 'pro',
    email: 'a@a.com',
    telefone: '',
    status: 'ativo' as const,
    valor_mensal: 100,
  },
  {
    id: 2,
    nome: 'Client B',
    sigla: 'CB',
    cor: '#000',
    plano: 'pro',
    email: 'b@b.com',
    telefone: '',
    status: 'ativo' as const,
    valor_mensal: 200,
  },
];

const workspaceLimitsValue = (feature_hub_portal: boolean | null, feature_tiktok = false) => ({
  limits: null,
  features: feature_hub_portal === null ? null : ({ feature_hub_portal, feature_tiktok } as any),
  planName: 'pro',
  isLoading: false,
  isUnlimited: feature_hub_portal === null,
});

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const okIgAccount = {
  id: 9,
  username: 'clienta',
  profile_picture_url: null,
  authorization_status: 'active',
  token_expires_at: FUTURE,
  permissions: ['instagram_business_content_publish'],
};

const okTtAccount = {
  id: 'tt1',
  username: 'clienta_tt',
  display_name: 'Clienta TT',
  avatar_url: null,
  authorization_status: 'active',
};

function resetDb() {
  db.igClients = [{ client_id: 1 }, { client_id: 2 }];
  db.ttClients = [];
  db.igAccount = okIgAccount;
  db.ttAccount = null;
  db.igError = false;
  db.ttError = false;
  db.ttGate = null;
  db.postStatus = 'aprovado_cliente';
}

describe('ExpressPostPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    vi.mocked(getClientes).mockResolvedValue(mockClientes);
    vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(true));
    vi.mocked(getHubToken).mockResolvedValue({
      id: 't1',
      token: 'tok-1',
      is_active: true,
      expires_at: FUTURE,
    });
    vi.mocked(createAvulsoPost).mockResolvedValue({
      id: 30,
      workflow_id: null,
      cliente_id: 1,
      titulo: 'Post Express',
      conteudo: null,
      conteudo_plain: '',
      tipo: 'feed',
      ordem: 0,
      status: 'rascunho',
      is_express: true,
      conta_id: 'conta-1',
    });
    vi.mocked(removeWorkflowPost).mockResolvedValue(undefined);
    vi.mocked(addPostDestination).mockResolvedValue(undefined as never);
    vi.mocked(removePostDestination).mockResolvedValue(undefined as never);
  });

  it('renders page title and subtitle', async () => {
    renderWithProviders(<ExpressPostPage />);
    expect(screen.getByText('Post Express')).toBeTruthy();
    expect(screen.getByText('Publique rapidamente no Instagram')).toBeTruthy();
  });

  it('shows empty state when no clients have Instagram', async () => {
    db.igClients = [];
    renderWithProviders(<ExpressPostPage />);
    await waitFor(() => {
      expect(screen.getByText('Nenhum cliente com Instagram conectado.')).toBeTruthy();
    });
    // Without feature_tiktok nothing names TikTok.
    expect(
      screen.getByText('Conecte o Instagram de um cliente para começar a publicar.'),
    ).toBeTruthy();
    expect(
      screen.getByText('Para usar o Post Express, conecte o Instagram de pelo menos um cliente.'),
    ).toBeTruthy();
    expect(screen.queryByText(/TikTok/)).toBeNull();
  });

  it('publish button is disabled when no client is selected', async () => {
    renderWithProviders(<ExpressPostPage />);
    const publishBtn = screen.getByTestId('express-submit');
    expect(publishBtn.hasAttribute('disabled')).toBe(true);
  });

  it('publish button stays disabled after selecting client without caption or media', async () => {
    renderWithProviders(<ExpressPostPage />);

    await waitFor(() => {
      expect(screen.getByText('Client A')).toBeTruthy();
    });

    fireEvent.change(screen.getByDisplayValue('Selecionar cliente...'), { target: { value: '1' } });

    await waitFor(() => {
      expect(createAvulsoPost).toHaveBeenCalled();
    });
    expect(addWorkflow).not.toHaveBeenCalled();

    const publishBtn = screen.getByTestId('express-submit');
    expect(publishBtn.hasAttribute('disabled')).toBe(true);
  });

  it('does not call removeWorkflowPost on unmount when no draft exists', async () => {
    const { unmount } = renderWithProviders(<ExpressPostPage />);
    unmount();
    expect(removeWorkflowPost).not.toHaveBeenCalled();
  });

  async function selectClientAndAwaitDraft() {
    await waitFor(() => expect(screen.getByText('Client A')).toBeTruthy());
    fireEvent.change(screen.getByDisplayValue('Selecionar cliente...'), { target: { value: '1' } });
    // Draft creation makes the media gallery (and its upload simulator) appear.
    await waitFor(() => expect(screen.getByText('Simulate Upload')).toBeTruthy());
  }

  it('creates the express draft as an avulso post with the is_express marker, with no workflow', async () => {
    renderWithProviders(<ExpressPostPage />);
    await selectClientAndAwaitDraft();
    expect(createAvulsoPost).toHaveBeenCalledWith({
      cliente_id: 1,
      titulo: expect.stringContaining('Post Express - Client A - '),
      tipo: 'feed',
      is_express: true,
    });
    expect(addWorkflow).not.toHaveBeenCalled();
  });

  it('Stories mode hides the caption field and enables publishing without a caption', async () => {
    renderWithProviders(<ExpressPostPage />);
    await selectClientAndAwaitDraft();

    // Caption field is present in the default "Publicação" mode.
    expect(screen.queryByPlaceholderText('Escreva a legenda do post aqui...')).toBeTruthy();

    // Switch the format toggle to Stories.
    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));

    // Caption field disappears (stories carry no caption).
    expect(screen.queryByPlaceholderText('Escreva a legenda do post aqui...')).toBeNull();

    // Add a single media, no caption typed.
    fireEvent.click(screen.getByText('Simulate Upload'));

    // Publish is enabled despite the empty caption.
    const publishBtn = screen.getByTestId('express-submit');
    expect(publishBtn.hasAttribute('disabled')).toBe(false);
  });

  it('publishing a Story sends tipo "stories" with an empty caption, with no workflow to conclude', async () => {
    vi.mocked(updateWorkflowPost).mockResolvedValue({
      id: 30,
      workflow_id: null,
      cliente_id: 1,
      titulo: 'Post Express',
      conteudo: null,
      conteudo_plain: '',
      tipo: 'stories',
      ordem: 0,
      status: 'aprovado_cliente',
    });
    vi.mocked(publishInstagramPostNow).mockResolvedValue({ status: 'postado' } as any);

    renderWithProviders(<ExpressPostPage />);
    await selectClientAndAwaitDraft();

    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    fireEvent.click(screen.getByText('Simulate Upload'));

    // Open the confirm dialog and confirm.
    fireEvent.click(screen.getByTestId('express-submit'));
    fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() =>
      expect(updateWorkflowPost).toHaveBeenCalledWith(
        30,
        expect.objectContaining({ tipo: 'stories', ig_caption: '' }),
      ),
    );
    await waitFor(() => expect(publishInstagramPostNow).toHaveBeenCalledWith(30));
    expect(updateWorkflow).not.toHaveBeenCalled();
  });

  describe('video orientation from the file', () => {
    async function compose(video: string) {
      renderWithProviders(<ExpressPostPage />);
      await selectClientAndAwaitDraft();
      fireEvent.click(screen.getByText(video));
      fireEvent.change(screen.getByPlaceholderText('Escreva a legenda do post aqui...'), {
        target: { value: 'legenda' },
      });
    }

    async function submit(confirm: 'Publicar' | 'Enviar') {
      const button = screen.getByTestId('express-submit');
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      fireEvent.click(screen.getByRole('button', { name: confirm }));
    }

    beforeEach(() => {
      vi.mocked(updateWorkflowPost).mockResolvedValue({} as never);
      vi.mocked(publishInstagramPostNow).mockResolvedValue({ status: 'postado' } as any);
    });

    it('labels a 16:9 video "Vídeo horizontal" and gives the gallery that format', async () => {
      await compose('Simulate 16:9 video');
      expect(screen.getByText('Vídeo horizontal')).toBeTruthy();
      // No onChange: the gallery offers no format suggestion here.
      expect(galleryProps.current?.videoFormat).toStrictEqual({
        formato: 'video_horizontal',
        reelsNote: true,
      });
    });

    it('publishes a 16:9 video as tipo reels with horizontal orientation', async () => {
      await compose('Simulate 16:9 video');
      await submit('Publicar');
      await waitFor(() =>
        expect(updateWorkflowPost).toHaveBeenCalledWith(
          30,
          expect.objectContaining({ tipo: 'reels', video_orientacao: 'horizontal' }),
        ),
      );
    });

    it('sends a 16:9 video for approval with the same pair', async () => {
      await compose('Simulate 16:9 video');
      fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));
      await submit('Enviar');
      await waitFor(() =>
        expect(updateWorkflowPost).toHaveBeenCalledWith(
          30,
          expect.objectContaining({
            status: 'enviado_cliente',
            tipo: 'reels',
            video_orientacao: 'horizontal',
          }),
        ),
      );
    });

    it.each(['Simulate 9:16 video', 'Simulate square video', 'Simulate video without dimensions'])(
      'records vertical (%s)',
      async (video) => {
        await compose(video);
        expect(screen.getByText('Vídeo vertical')).toBeTruthy();
        expect(galleryProps.current?.videoFormat).toStrictEqual({
          formato: 'reels',
          reelsNote: true,
        });
        await submit('Publicar');
        await waitFor(() =>
          expect(updateWorkflowPost).toHaveBeenCalledWith(
            30,
            expect.objectContaining({ tipo: 'reels', video_orientacao: 'vertical' }),
          ),
        );
      },
    );

    it('records vertical for an image', async () => {
      await compose('Simulate Upload');
      await submit('Publicar');
      await waitFor(() =>
        expect(updateWorkflowPost).toHaveBeenCalledWith(
          30,
          expect.objectContaining({ tipo: 'feed', video_orientacao: 'vertical' }),
        ),
      );
    });

    it('records vertical for a 16:9 video in Stories', async () => {
      await compose('Simulate 16:9 video');
      fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
      expect(galleryProps.current?.videoFormat).toStrictEqual({
        formato: 'stories',
        reelsNote: true,
      });
      await submit('Publicar');
      await waitFor(() =>
        expect(updateWorkflowPost).toHaveBeenCalledWith(
          30,
          expect.objectContaining({ tipo: 'stories', video_orientacao: 'vertical' }),
        ),
      );
    });

    it('writes the new orientation when the file is swapped after a refused publish', async () => {
      // The status read says nothing went out, so the page keeps the draft for a retry.
      vi.mocked(publishInstagramPostNow).mockRejectedValueOnce(new Error('Mídia inválida'));
      await compose('Simulate 16:9 video');
      await submit('Publicar');
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Mídia inválida'));
      expect(vi.mocked(updateWorkflowPost).mock.calls.at(-1)?.[1]).toMatchObject({
        video_orientacao: 'horizontal',
      });

      fireEvent.click(screen.getByText('Simulate 9:16 video'));
      await submit('Publicar');
      await waitFor(() => expect(updateWorkflowPost).toHaveBeenCalledTimes(2));
      expect(vi.mocked(updateWorkflowPost).mock.calls.at(-1)?.[1]).toMatchObject({
        tipo: 'reels',
        video_orientacao: 'vertical',
      });
    });
  });

  describe('client approval mode', () => {
    it('hides the mode toggle when the plan lacks the hub portal feature', async () => {
      vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(false));
      renderWithProviders(<ExpressPostPage />);
      await waitFor(() => expect(screen.getByText('Post Express')).toBeTruthy());
      expect(screen.queryByRole('button', { name: 'Aprovação do cliente' })).toBeNull();
    });

    it('hides the mode toggle while entitlements are still loading', async () => {
      // Unresolved entitlements must not read as "allowed": sending to a
      // feature-disabled workspace strands the post where the client can't see it.
      vi.mocked(useWorkspaceLimits).mockReturnValue({
        limits: null,
        features: null,
        planName: null,
        isLoading: true,
        isUnlimited: false,
      });
      renderWithProviders(<ExpressPostPage />);
      await waitFor(() => expect(screen.getByText('Post Express')).toBeTruthy());
      expect(screen.queryByRole('button', { name: 'Aprovação do cliente' })).toBeNull();
    });

    it('shows the mode toggle on an unlimited plan (features null)', async () => {
      vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(null));
      renderWithProviders(<ExpressPostPage />);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Aprovação do cliente' })).toBeTruthy(),
      );
    });

    it('sends the post to the client without publishing', async () => {
      vi.mocked(updateWorkflowPost).mockResolvedValue({
        id: 30,
        workflow_id: null,
        cliente_id: 1,
        titulo: 'Post Express',
        conteudo: null,
        conteudo_plain: '',
        tipo: 'feed',
        ordem: 0,
        status: 'enviado_cliente',
      });

      renderWithProviders(<ExpressPostPage />);
      await selectClientAndAwaitDraft();

      fireEvent.click(screen.getByText('Simulate Upload'));
      fireEvent.change(screen.getByPlaceholderText('Escreva a legenda do post aqui...'), {
        target: { value: 'legenda' },
      });

      fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));

      const submitBtn = screen.getByTestId('express-submit');
      await waitFor(() => expect(submitBtn.hasAttribute('disabled')).toBe(false));
      expect(submitBtn.textContent).toContain('Enviar para aprovação');

      fireEvent.click(submitBtn);
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

      await waitFor(() =>
        expect(updateWorkflowPost).toHaveBeenCalledWith(
          30,
          expect.objectContaining({
            status: 'enviado_cliente',
            ig_caption: 'legenda',
            tipo: 'feed',
          }),
        ),
      );
      expect(publishInstagramPostNow).not.toHaveBeenCalled();
      expect(updateWorkflow).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalled();

      // The page resets back to the empty client selection.
      await waitFor(() => expect(screen.getByDisplayValue('Selecionar cliente...')).toBeTruthy());
    });

    it('sends a Story for approval with tipo "stories" and empty caption', async () => {
      vi.mocked(updateWorkflowPost).mockResolvedValue({
        id: 30,
        workflow_id: null,
        cliente_id: 1,
        titulo: 'Post Express',
        conteudo: null,
        conteudo_plain: '',
        tipo: 'stories',
        ordem: 0,
        status: 'enviado_cliente',
      });

      renderWithProviders(<ExpressPostPage />);
      await selectClientAndAwaitDraft();

      fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
      fireEvent.click(screen.getByText('Simulate Upload'));
      fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));

      const submitBtn = screen.getByTestId('express-submit');
      await waitFor(() => expect(submitBtn.hasAttribute('disabled')).toBe(false));

      fireEvent.click(submitBtn);
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

      await waitFor(() =>
        expect(updateWorkflowPost).toHaveBeenCalledWith(
          30,
          expect.objectContaining({
            status: 'enviado_cliente',
            ig_caption: '',
            tipo: 'stories',
          }),
        ),
      );
      expect(publishInstagramPostNow).not.toHaveBeenCalled();
    });

    it('refuses to send when the hub link went stale after the page loaded', async () => {
      // First call feeds the gating query (valid); the submit-time re-check
      // then sees the link gone and must abort before any status write.
      vi.mocked(getHubToken)
        .mockResolvedValueOnce({ id: 't1', token: 'tok-1', is_active: true, expires_at: FUTURE })
        .mockResolvedValueOnce(null);

      renderWithProviders(<ExpressPostPage />);
      await selectClientAndAwaitDraft();

      fireEvent.click(screen.getByText('Simulate Upload'));
      fireEvent.change(screen.getByPlaceholderText('Escreva a legenda do post aqui...'), {
        target: { value: 'legenda' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));

      const submitBtn = screen.getByTestId('express-submit');
      await waitFor(() => expect(submitBtn.hasAttribute('disabled')).toBe(false));

      fireEvent.click(submitBtn);
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(updateWorkflowPost).not.toHaveBeenCalled();
      expect(publishInstagramPostNow).not.toHaveBeenCalled();
    });

    it('blocks sending and warns when the client has no hub link', async () => {
      vi.mocked(getHubToken).mockResolvedValue(null);

      renderWithProviders(<ExpressPostPage />);
      await selectClientAndAwaitDraft();

      fireEvent.click(screen.getByText('Simulate Upload'));
      fireEvent.change(screen.getByPlaceholderText('Escreva a legenda do post aqui...'), {
        target: { value: 'legenda' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));

      await waitFor(() => expect(screen.getByText(/não tem um link ativo do portal/)).toBeTruthy());
      const link = screen.getByText(/Configurar portal/).closest('a')!;
      expect(link.getAttribute('href')).toBe('/clientes/1');
      expect(screen.getByTestId('express-submit').hasAttribute('disabled')).toBe(true);
    });

    it('blocks sending when the hub link is expired', async () => {
      vi.mocked(getHubToken).mockResolvedValue({
        id: 't1',
        token: 'tok-1',
        is_active: true,
        expires_at: PAST,
      });

      renderWithProviders(<ExpressPostPage />);
      await selectClientAndAwaitDraft();

      fireEvent.click(screen.getByText('Simulate Upload'));
      fireEvent.change(screen.getByPlaceholderText('Escreva a legenda do post aqui...'), {
        target: { value: 'legenda' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));

      await waitFor(() => expect(screen.getByText(/não tem um link ativo do portal/)).toBeTruthy());
      expect(screen.getByTestId('express-submit').hasAttribute('disabled')).toBe(true);
    });
  });
});

describe('ExpressPostPage in the Vidro toolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    vi.mocked(getClientes).mockResolvedValue(mockClientes);
    vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(true));
    vi.mocked(getHubToken).mockResolvedValue(null as any);
  });

  it('puts the title and subtitle in the toolbar and drops the inline header', async () => {
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );

    const h1s = await screen.findAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0].closest('.vidro-toolbar')).not.toBeNull();
    expect(h1s[0]).toHaveTextContent('Post Express');
    const subtitle = screen.getByText('Publique rapidamente no Instagram');
    expect(subtitle.closest('.vidro-toolbar')).not.toBeNull();
    expect(screen.getAllByText('Publique rapidamente no Instagram')).toHaveLength(1);
    expect(screen.getByTestId('express-submit')).toBeTruthy();
  });

  it('keeps the inline header when the Vidro shell is off', async () => {
    renderWithProviders(
      <VidroToolbarHarness vidroShell={false}>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );

    const h1s = await screen.findAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Post Express');
    expect(h1s[0].closest('.vidro-toolbar')).toBeNull();
    expect(document.querySelector('.vidro-toolbar')).toBeNull();
    expect(screen.getByText('Publique rapidamente no Instagram')).toBeTruthy();
    // Classic keeps the numbered stepper and its in-body submit.
    expect(screen.getByText(/Etapa 1/)).toBeTruthy();
    expect(document.querySelector('.express-vidro')).toBeNull();
    expect(screen.getAllByTestId('express-submit')).toHaveLength(1);
  });

  it('lays the form out as titled sections with the submit as the toolbar primary', async () => {
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );

    await screen.findByText('Client A');
    expect(screen.queryByText(/Etapa 1/)).toBeNull();
    for (const name of ['Formato', 'Cliente', 'Mídia', 'Legenda', 'Envio']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy();
    }
    const submit = screen.getAllByTestId('express-submit');
    expect(submit).toHaveLength(1);
    expect(submit[0].closest('.vidro-toolbar')).not.toBeNull();
    expect(submit[0]).toBeDisabled();
    expect(
      screen.getByText('Selecione um cliente para adicionar mídia.', { selector: 'aside p' }),
    ).toBeTruthy();
  });

  it('enables the toolbar submit once client, media and caption are in, then confirms', async () => {
    vi.mocked(createAvulsoPost).mockResolvedValue({
      id: 30,
      workflow_id: null,
      cliente_id: 1,
      titulo: 'Post Express',
      conteudo: null,
      conteudo_plain: '',
      tipo: 'feed',
      ordem: 0,
      status: 'rascunho',
      is_express: true,
    });
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );

    await screen.findByText('Client A');
    fireEvent.change(screen.getByRole('combobox', { name: 'Cliente' }), { target: { value: '1' } });
    fireEvent.click(await screen.findByText('Simulate Upload'));
    expect(screen.getByText('Escreva a legenda.')).toBeTruthy();
    fireEvent.click(screen.getByText('Simulate 16:9 video'));
    expect(screen.getByText('Vídeo horizontal')).toBeTruthy();
    expect(galleryProps.current?.videoFormat).toStrictEqual({
      formato: 'video_horizontal',
      reelsNote: true,
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'Olá' },
    });

    expect(screen.getByText('3 / 2200')).toBeTruthy();
    expect(screen.getByText('Pronto para publicar')).toBeTruthy();
    const submit = screen.getByTestId('express-submit');
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByText('Publicar agora?')).toBeTruthy();
  });

  it('switches format and send mode with pressed capsule toggles', async () => {
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );

    await screen.findByText('Client A');
    const stories = screen.getByRole('button', { name: 'Stories' });
    expect(stories).toHaveAttribute('data-slot', 'toggle-group-item');
    expect(stories).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(stories);
    expect(stories).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Stories não usam legenda.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Aprovação do cliente' }));
    expect(screen.getByRole('button', { name: 'Aprovação do cliente' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('express-submit')).toHaveTextContent('Enviar para aprovação');
  });
});

describe('ExpressPostPage while destinations start (Vidro)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    vi.mocked(getClientes).mockResolvedValue(mockClientes);
    vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(true, true));
    vi.mocked(getHubToken).mockResolvedValue(null as any);
    vi.mocked(createAvulsoPost).mockResolvedValue({
      id: 30,
      workflow_id: null,
      cliente_id: 1,
      titulo: 'Post Express',
      conteudo: null,
      conteudo_plain: '',
      tipo: 'feed',
      ordem: 0,
      status: 'rascunho',
      is_express: true,
      conta_id: 'conta-1',
    });
    vi.mocked(removeWorkflowPost).mockResolvedValue(undefined);
  });

  it('shows "preparing" instead of "choose a destination" until destinations start', async () => {
    let openGate!: () => void;
    db.ttGate = new Promise<void>((r) => {
      openGate = r;
    });
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );
    await screen.findByText('Client A');
    fireEvent.change(screen.getByRole('combobox', { name: 'Cliente' }), { target: { value: '1' } });
    await screen.findByText('Simulate Upload');
    expect(screen.getByText('Preparando rascunho...', { selector: 'aside p' })).toBeTruthy();
    expect(screen.queryByText('Escolha um destino.')).toBeNull();
    await act(async () => openGate());
    await waitFor(() =>
      expect(
        screen.getByText('Adicione ao menos uma mídia.', { selector: 'aside p' }),
      ).toBeTruthy(),
    );
  });
});

describe('ExpressPostPage with TikTok', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    vi.mocked(getClientes).mockResolvedValue(mockClientes);
    vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(true, true));
    vi.mocked(getHubToken).mockResolvedValue(null as any);
    vi.mocked(createAvulsoPost).mockResolvedValue({
      id: 30,
      workflow_id: null,
      cliente_id: 1,
      titulo: 'Post Express',
      conteudo: null,
      conteudo_plain: '',
      tipo: 'feed',
      ordem: 0,
      status: 'rascunho',
      is_express: true,
      conta_id: 'conta-1',
    });
    vi.mocked(removeWorkflowPost).mockResolvedValue(undefined);
    vi.mocked(updateWorkflowPost).mockResolvedValue({} as never);
    vi.mocked(addPostDestination).mockResolvedValue(undefined as never);
    vi.mocked(removePostDestination).mockResolvedValue(undefined as never);
  });

  const draftRow = {
    workflow_id: null,
    cliente_id: 1,
    titulo: 'Post Express',
    conteudo: null,
    conteudo_plain: '',
    tipo: 'feed' as const,
    ordem: 0,
    status: 'rascunho' as const,
    is_express: true,
    conta_id: 'conta-1',
  };

  function tiktokOnly() {
    db.igClients = [];
    db.igAccount = null;
    db.ttClients = [{ client_id: 1 }];
    db.ttAccount = okTtAccount;
  }

  function both() {
    db.ttClients = [{ client_id: 1 }];
    db.ttAccount = okTtAccount;
  }

  async function pickClientA() {
    await waitFor(() => expect(screen.getByText('Client A')).toBeTruthy());
    fireEvent.change(screen.getByDisplayValue('Selecionar cliente...'), { target: { value: '1' } });
    await waitFor(() => expect(screen.getByText('Simulate Upload')).toBeTruthy());
  }

  function fillPost() {
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByPlaceholderText('Escreva a legenda do post aqui...'), {
      target: { value: 'legenda' },
    });
  }

  it.each([
    ['TikTok only', tiktokOnly, false],
    ['Instagram selected', both, true],
  ])(
    'asks the gallery for the Reels line only with Instagram (%s)',
    async (_, setup, reelsNote) => {
      setup();
      renderWithProviders(<ExpressPostPage />);
      await pickClientA();
      fireEvent.click(screen.getByText('Simulate 16:9 video'));
      await waitFor(() =>
        expect(galleryProps.current?.videoFormat).toStrictEqual({
          formato: 'video_horizontal',
          reelsNote,
        }),
      );
    },
  );

  it('with feature_tiktok the subtitle and empty states name TikTok too', async () => {
    db.igClients = [];
    renderWithProviders(<ExpressPostPage />);
    expect(screen.getByText('Publique rapidamente no Instagram e no TikTok')).toBeTruthy();
    expect(
      await screen.findByText('Nenhum cliente com Instagram ou TikTok conectado.'),
    ).toBeTruthy();
    expect(
      screen.getByText('Conecte o Instagram ou o TikTok de um cliente para começar a publicar.'),
    ).toBeTruthy();
  });

  it('TikTok-only client is eligible and starts with TikTok', async () => {
    tiktokOnly();
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    await waitFor(() =>
      expect(addPostDestination).toHaveBeenCalledWith({
        postId: 30,
        contaId: 'conta-1',
        platform: 'tiktok',
        seedCaption: null,
      }),
    );
    await waitFor(() => expect(removePostDestination).toHaveBeenCalledWith(30, 'instagram'));
    expect(screen.getByTestId('tiktok-panel')).toBeTruthy();
    expect(screen.queryByText('Preview')).toBeNull();
    expect(screen.getByText('Clienta TT')).toBeTruthy();
  });

  it('a failed TikTok start for a TikTok-only client shows the choice so it can be fixed', async () => {
    tiktokOnly();
    vi.mocked(addPostDestination).mockRejectedValueOnce(new Error('falhou'));
    vi.mocked(getPostTargets).mockResolvedValue([{ platform: 'instagram' }] as never);
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('falhou'));

    // Stranded on the seeded Instagram row: the choice shows and sending stays blocked.
    const ig = await screen.findByRole('button', { name: 'Instagram' });
    expect(ig).toHaveAttribute('aria-pressed', 'true');
    const tt = screen.getByRole('button', { name: 'TikTok' });
    expect(tt).toHaveAttribute('aria-pressed', 'false');
    fillPost();
    const submit = screen.getByTestId('express-submit');
    expect(submit).toBeDisabled();

    fireEvent.click(tt);
    await waitFor(() => expect(addPostDestination).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Instagram' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Instagram' }));
    await waitFor(() => expect(removePostDestination).toHaveBeenCalledWith(30, 'instagram'));
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    await waitFor(() => expect(submit).toBeEnabled());
    // Back to a valid choice for a TikTok-only client: one destination, no chips.
    expect(screen.queryByRole('button', { name: 'Instagram' })).toBeNull();
  });

  it('TikTok chip hidden without feature_tiktok', async () => {
    both();
    vi.mocked(useWorkspaceLimits).mockReturnValue(workspaceLimitsValue(true, false));
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    expect(screen.queryByRole('button', { name: 'TikTok' })).toBeNull();
    expect(screen.queryByTestId('tiktok-panel')).toBeNull();
    expect(addPostDestination).not.toHaveBeenCalled();
  });

  it('Stories turns TikTok off', async () => {
    both();
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    const chip = await screen.findByRole('button', { name: 'TikTok' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    await waitFor(() =>
      expect(addPostDestination).toHaveBeenCalledWith(
        expect.objectContaining({ postId: 30, platform: 'tiktok' }),
      ),
    );
    expect(screen.getByRole('button', { name: 'TikTok' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    await waitFor(() => expect(removePostDestination).toHaveBeenCalledWith(30, 'tiktok'));
    const after = screen.getByRole('button', { name: 'TikTok' });
    expect(after).toHaveAttribute('aria-pressed', 'false');
    expect(after).toBeDisabled();
    expect(screen.queryByTestId('tiktok-panel')).toBeNull();
  });

  it('Stories is disabled for a client without Instagram', async () => {
    tiktokOnly();
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    const stories = await screen.findByRole('button', { name: 'Stories' });
    await waitFor(() => expect(stories).toBeDisabled());
    expect(stories).toHaveAttribute('title', 'Stories só no Instagram');
  });

  it('send stays disabled until the TikTok panel reports complete', async () => {
    tiktokOnly();
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    await waitFor(() => expect(removePostDestination).toHaveBeenCalled());
    fillPost();
    const submit = screen.getByTestId('express-submit');
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    await waitFor(() => expect(submit).toBeEnabled());
  });

  it('declaration shows next to send when TikTok is chosen', async () => {
    both();
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    expect(screen.queryByTestId('tiktok-posting-declaration')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    const declaration = await screen.findByTestId('tiktok-posting-declaration');
    // Classic: in the Envio card (step 6 once TikTok adds its own step), with the send button.
    const card = screen.getByText(/Etapa 6 · Envio/).parentElement!;
    expect(card.contains(declaration)).toBe(true);
    expect(card.contains(screen.getByTestId('express-submit'))).toBe(true);
  });

  it('publish both shows one progress row per network and resets on success', async () => {
    both();
    let finishIg!: (v: { status: string }) => void;
    vi.mocked(publishInstagramPostNow).mockReturnValue(
      new Promise((resolve) => {
        finishIg = resolve;
      }) as never,
    );
    vi.mocked(publishTikTokPostNow).mockResolvedValue({ ok: true, status: 'publicando' });
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(addPostDestination).toHaveBeenCalled());
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText(/publicado imediatamente no Instagram e no TikTok\./),
    ).toBeTruthy();
    expect(within(dialog).getByTestId('tiktok-posting-declaration')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publicar' }));

    const rows = await screen.findAllByRole('listitem');
    expect(rows).toHaveLength(2);
    await waitFor(() => expect(rows[0]).toHaveTextContent(/Instagram.*Publicando/));
    expect(rows[1]).toHaveTextContent(/TikTok.*Aguardando/);
    expect(updateWorkflowPost).toHaveBeenCalledWith(
      30,
      expect.objectContaining({
        status: 'aprovado_cliente',
        ig_caption: 'legenda',
        tipo: 'feed',
        scheduled_at: expect.any(String),
      }),
    );

    finishIg({ status: 'postado' });
    await waitFor(() => expect(publishTikTokPostNow).toHaveBeenCalledWith(30));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), { timeout: 3000 });
    expect(toast.success).toHaveBeenCalledWith(
      'Post publicado no Instagram e no TikTok!',
      expect.objectContaining({
        description: 'O TikTok pode levar alguns minutos para mostrar o vídeo.',
      }),
    );
    expect(screen.getByDisplayValue('Selecionar cliente...')).toBeTruthy();
  });

  it('partial TikTok queued keeps the dialog open with Fechar', async () => {
    both();
    vi.mocked(publishInstagramPostNow).mockResolvedValue({ status: 'postado' } as never);
    vi.mocked(publishTikTokPostNow).mockRejectedValue(new Error('rede'));
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(addPostDestination).toHaveBeenCalled());
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publicar' }),
    );

    const close = await screen.findByRole('button', { name: 'Fechar' });
    const dialog = screen.getByRole('alertdialog');
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/Instagram.*Publicado/);
    expect(rows[1]).toHaveTextContent(/TikTok.*Na fila/);
    expect(toast.info).toHaveBeenCalledWith(
      'Instagram publicado. O TikTok sai em instantes; acompanhe em Entregas.',
      expect.anything(),
    );
    // Stays open past the success delay.
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByDisplayValue('Selecionar cliente...')).toBeTruthy();
  });

  it('TikTok failed after Instagram went out keeps the dialog open with the TikTok error', async () => {
    both();
    db.postStatus = 'falha_publicacao';
    vi.mocked(publishInstagramPostNow).mockResolvedValue({ status: 'postado' } as never);
    vi.mocked(publishTikTokPostNow).mockRejectedValue(new Error('Vídeo curto demais.'));
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(addPostDestination).toHaveBeenCalled());
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publicar' }),
    );

    const close = await screen.findByRole('button', { name: 'Fechar' });
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('TikTok: Vídeo curto demais.')).toBeTruthy();
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/Instagram.*Publicado/);
    expect(rows[1]).toHaveTextContent(/TikTok.*Falhou/);
    expect(within(dialog).queryByRole('button', { name: 'Cancelar' })).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      'TikTok: Vídeo curto demais.',
      expect.objectContaining({
        description: 'O Instagram foi publicado. Reenvie o TikTok em Entregas.',
      }),
    );
    expect(toast.info).not.toHaveBeenCalled();

    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByDisplayValue('Selecionar cliente...')).toBeTruthy();
  });

  it('a failed Instagram read never drops the seeded Instagram destination', async () => {
    both();
    db.igError = true;
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    // Let both reads settle (one with an error).
    await new Promise((r) => setTimeout(r, 50));
    expect(addPostDestination).not.toHaveBeenCalled();
    expect(removePostDestination).not.toHaveBeenCalled();
    expect(screen.queryByTestId('tiktok-panel')).toBeNull();
  });

  it('destinations start after a failed Instagram read succeeds on refetch', async () => {
    db.igError = true;
    const { qc } = renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    fillPost();
    await new Promise((r) => setTimeout(r, 50));
    const submit = screen.getByTestId('express-submit');
    expect(submit).toBeDisabled();

    db.igError = false;
    await act(() => qc.refetchQueries({ queryKey: ['ig-account-express'] }));
    await waitFor(() => expect(submit).toBeEnabled());
  });

  it('a client switch never starts destinations on the draft being deleted', async () => {
    // TikTok-only clients, so an init on the old draft would write add(tiktok).
    tiktokOnly();
    db.ttClients = [{ client_id: 1 }, { client_id: 2 }];
    let openGate!: () => void;
    db.ttGate = new Promise<void>((r) => {
      openGate = r;
    });
    let releaseDelete!: () => void;
    vi.mocked(removeWorkflowPost).mockReturnValue(
      new Promise<void>((r) => {
        releaseDelete = r;
      }) as never,
    );
    vi.mocked(createAvulsoPost)
      .mockResolvedValueOnce({ ...draftRow, id: 30 })
      .mockResolvedValueOnce({ ...draftRow, id: 31, cliente_id: 2 });
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    // Draft 30 exists; its TikTok read is still open. Switch clients: the delete hangs.
    fireEvent.change(screen.getByDisplayValue('Client A'), { target: { value: '2' } });
    await waitFor(() => expect(removeWorkflowPost).toHaveBeenCalledWith(30));
    await act(async () => {
      openGate();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(addPostDestination).not.toHaveBeenCalledWith(expect.objectContaining({ postId: 30 }));
    await act(async () => releaseDelete());
    await waitFor(() =>
      expect(addPostDestination).toHaveBeenCalledWith(expect.objectContaining({ postId: 31 })),
    );
  });

  it('turning TikTok off drops its readiness and declaration flags', async () => {
    both();
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(addPostDestination).toHaveBeenCalled());
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sem conteúdo de marca' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    expect(screen.getByTestId('tiktok-posting-declaration')).not.toHaveTextContent(
      'Conteúdo de Marca',
    );

    fireEvent.click(screen.getByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(removePostDestination).toHaveBeenCalledWith(30, 'tiktok'));
    fireEvent.click(screen.getByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(addPostDestination).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByTestId('tiktok-posting-declaration')).toHaveTextContent(
        'Conteúdo de Marca',
      ),
    );
    expect(submit).toBeDisabled();
  });

  it('Stories stays disabled for a TikTok-only client when its Instagram read fails', async () => {
    tiktokOnly();
    db.igError = true;
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Stories' })).toBeDisabled();
  });

  it('Stories chosen before the client stays on once an Instagram client loads', async () => {
    renderWithProviders(<ExpressPostPage />);
    await waitFor(() => expect(screen.getByText('Client A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    await pickClientA();
    await screen.findAllByText('@clienta');
    expect(screen.getByText('Stories não usam legenda.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stories' })).toBeEnabled();
  });

  it('a failed account read shows an error with Tentar novamente that refetches it', async () => {
    db.igError = true;
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    await screen.findByText('Não foi possível carregar as contas do cliente.');
    fillPost();
    const submit = screen.getByTestId('express-submit');
    expect(submit).toBeDisabled();

    db.igError = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() =>
      expect(screen.queryByText('Não foi possível carregar as contas do cliente.')).toBeNull(),
    );
    await waitFor(() => expect(submit).toBeEnabled());
  });

  it('account notices write their text in the accessible danger colour', async () => {
    db.igError = true;
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar as contas do cliente.');
    expect(alert.style.color).toBe('var(--danger-text)');

    db.igError = false;
    db.igAccount = { ...okIgAccount, authorization_status: 'revoked' };
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    const warning = (await screen.findByText(/Token do Instagram foi revogado/)).parentElement!;
    expect(warning.style.color).toBe('var(--danger-text)');
    expect(within(warning).getByRole('link', { name: /Reconectar/ }).style.color).toBe(
      'var(--danger-text)',
    );
  });

  it('the Vidro TikTok section has its own titled heading like the others', async () => {
    both();
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );
    await screen.findByText('Client A');
    fireEvent.change(screen.getByRole('combobox', { name: 'Cliente' }), { target: { value: '1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    const panel = await screen.findByTestId('tiktok-panel');
    const heading = screen.getByRole('heading', { level: 2, name: 'TikTok' });
    expect(heading.closest('.express-vidro__head')).not.toBeNull();
    const section = panel.closest('section')!;
    expect(section).toHaveAttribute('aria-labelledby', heading.id);
    expect(section.contains(heading)).toBe(true);
  });

  it('a failed TikTok read shows the error in the Vidro shell too', async () => {
    both();
    db.ttError = true;
    renderWithProviders(
      <VidroToolbarHarness>
        <ExpressPostPage />
      </VidroToolbarHarness>,
    );
    await screen.findByText('Client A');
    fireEvent.change(screen.getByRole('combobox', { name: 'Cliente' }), { target: { value: '1' } });
    await screen.findByText('Não foi possível carregar as contas do cliente.');
    expect(screen.queryByText('Preparando rascunho...', { selector: 'aside p' })).toBeNull();
    db.ttError = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('button', { name: 'TikTok' })).toBeTruthy();
    expect(screen.queryByText('Não foi possível carregar as contas do cliente.')).toBeNull();
  });

  it('the confirm buttons stay disabled while the TikTok section saves', async () => {
    both();
    let releaseSave!: () => void;
    renderWithProviders(<ExpressPostPage />);
    await pickClientA();
    fireEvent.click(await screen.findByRole('button', { name: 'TikTok' }));
    await waitFor(() => expect(addPostDestination).toHaveBeenCalled());
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    const dialog = await screen.findByRole('alertdialog');
    const publish = within(dialog).getByRole('button', { name: 'Publicar' });
    expect(publish).toBeEnabled();

    vi.mocked(updateWorkflowPost).mockReturnValueOnce(
      new Promise((r) => {
        releaseSave = () => r({} as never);
      }) as never,
    );
    // A save starting under the open dialog (the panel lives outside it).
    fireEvent.click(screen.getByRole('button', { name: 'Sem conteúdo de marca', hidden: true }));
    await waitFor(() => expect(publish).toBeDisabled());
    fireEvent.click(publish);
    expect(publishInstagramPostNow).not.toHaveBeenCalled();
    await act(async () => releaseSave());
    await waitFor(() => expect(publish).toBeEnabled());
  });
});
