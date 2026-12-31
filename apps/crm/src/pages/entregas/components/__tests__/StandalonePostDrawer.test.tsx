import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeCan, fakeMembership } from '@/test/makeCan';

// ── Mocks ─────────────────────────────────────────────────────────────────────
// Follows WorkflowDrawer.test.tsx's pattern: stub every heavy leaf component so
// only StandalonePostDrawer's own logic (query wiring, field-change/status-confirm/
// delete flows) is actually exercised. AttachToFluxoDialog is stubbed away entirely --
// its own behavior is covered by AttachToFluxoDialog.test.tsx.

// Desktop editor: jsdom's matchMedia reports no match, which would render the phone editor.
// Feedback em mídia: the drawers fetch client notes by path (not through the mocked '@/store').
vi.mock('@/store/mediaNotes', () => ({
  getMediaNotes: async () => [],
  mediaNotesKey: (ids: number[]) => ['media-notes', ids.join(',')],
  replyToMediaNote: async () => undefined,
  setMediaNoteStatus: async () => undefined,
}));

vi.mock('@/pages/entregas/components/postEditorPhone/useIsPhoneEditor', () => ({
  useIsPhoneEditor: () => false,
}));
// Same for the dialogs (ApprovalExitDialog switches to a phone sheet below 768px).
vi.mock('@/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// `can` e um vi.fn() para cada teste poder negar uma permissao especifica.
const authMock = vi.hoisted(() => ({ can: vi.fn(), membership: null as unknown }));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1' },
    role: 'owner',
    loading: false,
    profile: null,
    can: authMock.can,
    membership: authMock.membership,
  }),
}));

const limitsMock = vi.hoisted(() => ({ features: null as Record<string, boolean> | null }));
vi.mock('@/hooks/useWorkspaceLimits', () => ({
  useWorkspaceLimits: () => ({
    limits: null,
    features: limitsMock.features,
    planName: null,
    isLoading: false,
    isUnlimited: true,
  }),
}));

// useClienteSocialAccounts (instagram_accounts/tiktok_accounts) and the drawer's own
// hub-token lookup (client_hub_tokens) both go through this client directly.
const hubTokenRows = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'client_hub_tokens') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: hubTokenRows.data }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null }),
          }),
        }),
      };
    },
  },
}));

vi.mock('@/store', () => ({
  getStandalonePost: vi.fn(),
  getClienteContexto: vi.fn(),
  getPostApprovals: vi.fn(async () => []),
  getPostStatusEvents: vi.fn(async () => []),
  getPostCommentThreads: vi.fn(async () => []),
  getPostEditSuggestions: vi.fn(async () => []),
  getWorkspaceUsers: vi.fn(async () => []),
  getClientePosts: vi.fn(async () => []),
  getWorkspaceSlug: vi.fn(async () => null),
  getPostStatusDefinitions: vi.fn(async () => []),
  updateWorkflowPost: vi.fn(),
  removeWorkflowPost: vi.fn(),
  replyToPostApproval: vi.fn(),
  createCommentThread: vi.fn(),
  saveIgCaption: vi.fn(),
  addPostComment: vi.fn(),
  updatePostComment: vi.fn(),
  deletePostComment: vi.fn(),
  resolveCommentThread: vi.fn(),
  reopenCommentThread: vi.fn(),
  deleteCommentThread: vi.fn(),
  acceptEditSuggestion: vi.fn(),
  rejectEditSuggestion: vi.fn(),
  syncMentions: vi.fn(),
  getVigentePostProcess: vi.fn(async () => null),
  getPostProcessEvents: vi.fn(async () => []),
  transitionPostProcess: vi.fn(),
  removePostProcess: vi.fn(),
  resolvePostProcessRascunhoBanner: vi.fn(),
  CLIENT_CLEARED_STATUSES: ['aprovado_cliente', 'agendado', 'postado', 'falha_publicacao'],
  // Consumed by ApplyProcessDialog, which this drawer mounts in its header for the
  // "Aplicar processo" action -- the module-namespace mock below must list every
  // export imported anywhere in that subtree, even in tests that never open it.
  getWorkflowTemplates: vi.fn(async () => []),
  getClientes: vi.fn(async () => []),
  applyPostProcess: vi.fn(),
  // Consumed by DuplicateDialog ("Duplicar post" no cabecalho).
  clonePost: vi.fn(),
  cloneWorkflow: vi.fn(),
}));

vi.mock('@/services/postMedia', () => ({ listPostMedia: vi.fn(async () => []) }));

// The suggestion move guard reads this by path (not through the '@/store' barrel).
vi.mock('@/store/posts', () => ({ hasPendingEditSuggestion: vi.fn(async () => false) }));
// PostEditorBody and WorkflowDrawer read client references from this module by path.
vi.mock('@/store/postReferences', () => ({
  getPostReferences: vi.fn(async () => []),
  getPostReferencesData: vi.fn(async () => ({ items: [], request: null })),
  getPostReferenceCounts: vi.fn(async () => ({})),
  deletePostReference: vi.fn(),
}));

vi.mock('@/services/inlineImage', () => ({
  uploadInlineImage: vi.fn(),
  extractR2Keys: vi.fn(() => []),
  injectSignedUrls: vi.fn((content: unknown) => content),
  stripSignedUrls: vi.fn((content: unknown) => content),
  resolveInlineImageUrls: vi.fn(async () => ({})),
}));

// Heavy leaf components -- stubbed out so only StandalonePostDrawer/PostEditorBody's own
// logic runs (same stub set as WorkflowDrawer.test.tsx).
// O stub expõe um botão que dispara onUpdate, para armar o autosave do conteúdo.
vi.mock('@/pages/entregas/components/PostEditor', () => ({
  PostEditor: ({
    onUpdate,
    onDeleteComment,
  }: {
    onUpdate?: (json: Record<string, unknown>, plain: string) => void;
    onDeleteComment?: (commentId: number, threadId: number) => Promise<void>;
  }) => (
    <div data-testid="post-editor-stub">
      <button type="button" onClick={() => onUpdate?.({ type: 'doc' }, 'novo texto')}>
        Editar conteúdo
      </button>
      <button type="button" onClick={() => void onDeleteComment?.(10, 1)}>
        delete comment stub
      </button>
    </div>
  ),
}));
vi.mock('@/pages/entregas/components/PropertyPanel', () => ({
  PropertyPanel: () => <div data-testid="property-panel-stub" />,
}));
vi.mock('@/pages/entregas/components/PostCommentSummary', () => ({
  default: () => <div data-testid="post-comment-summary-stub" />,
}));
// The post's team discussion mounts a MentionEditor (needs getMembros on the @/store mock)
// and useDiscussao opens a realtime channel (this supabase stub has no channel/rpc):
// stub both, they have their own suites.
vi.mock('@/pages/entregas/discussao/DiscussaoEquipe', () => ({
  DiscussaoEquipe: ({
    focusRequest,
    onFocusHandled,
  }: {
    focusRequest?: number;
    onFocusHandled?: () => void;
  }) => (
    <div data-testid="discussao-equipe-stub" data-autofocus={String(!!focusRequest)}>
      <button type="button" onClick={onFocusHandled}>
        stub focused
      </button>
    </div>
  ),
  DiscussaoTimeline: () => null,
}));
vi.mock('@/pages/entregas/discussao/useDiscussao', () => ({
  useDiscussao: () => ({
    participacao: undefined,
    isParticipant: false,
    naoLidas: 0,
    unreadAnchorId: null,
    send: async () => {},
    sending: false,
    toggleSeguir: async () => {},
    sectionRef: () => {},
  }),
}));
vi.mock('@/pages/entregas/components/PostMediaGallery', () => ({
  PostMediaGallery: () => <div data-testid="post-media-gallery-stub" />,
  hasVideoMissingThumbnail: () => false,
}));
vi.mock('@/pages/entregas/components/InstagramCaptionField', () => ({
  InstagramCaptionField: () => <div data-testid="ig-caption-stub" />,
}));
vi.mock('@/pages/entregas/components/PlatformSelector', () => ({
  PlatformSelector: () => <div data-testid="platform-selector-stub" />,
}));
vi.mock('@/pages/entregas/components/TikTokSettingsPanel', () => ({
  TikTokSettingsPanel: () => <div data-testid="tiktok-settings-stub" />,
}));
vi.mock('@/pages/entregas/components/ScheduleButton', () => ({
  useScheduleActions: () => ({}),
  ScheduleButton: () => <div data-testid="schedule-button-stub" />,
}));
vi.mock('@/components/ui/date-time-picker', () => ({
  DateTimePicker: () => <div data-testid="date-time-picker-stub" />,
}));
vi.mock('@/components/CopyPostLinkButton', () => ({
  CopyPostLinkButton: ({ hubUrl }: { hubUrl?: string }) => (
    <div data-testid="copy-post-link-stub" data-hub-url={hubUrl ?? ''} />
  ),
}));
vi.mock('@/pages/entregas/components/DiffView', () => ({
  DiffView: () => <div data-testid="diff-view-stub" />,
}));
vi.mock('@/pages/entregas/components/ReadOnlyTipTap', () => ({
  ReadOnlyTipTap: () => <div data-testid="read-only-tiptap-stub" />,
}));
vi.mock('../AttachToFluxoDialog', () => ({
  AttachToFluxoDialog: () => <div data-testid="attach-to-fluxo-stub" />,
}));
// A view do calendário tem DnD, queries próprias e grade de mês -- só interessa
// aqui QUE ela é montada, e com qual escopo de posse (currentWorkflowId).
vi.mock('../WorkflowCalendarView', () => ({
  WorkflowCalendarView: ({ currentWorkflowId }: { currentWorkflowId: number | null }) => (
    <div data-testid="calendar-view-stub" data-current-workflow={String(currentWorkflowId)} />
  ),
}));

import { StandalonePostDrawer } from '../StandalonePostDrawer';
import {
  getStandalonePost,
  getClienteContexto,
  getVigentePostProcess,
  getPostStatusEvents,
  getWorkspaceSlug,
  updateWorkflowPost,
  removeWorkflowPost,
  transitionPostProcess,
  resolvePostProcessRascunhoBanner,
  getPostCommentThreads,
  deleteCommentThread,
  deletePostComment,
  getPostEditSuggestions,
  acceptEditSuggestion,
  syncMentions,
} from '@/store';
import { hasPendingEditSuggestion } from '@/store/posts';
import { invalidateHubTokenQueries } from '@/store/hub';
import { hubTokenRowQuery } from '@/lib/hubTokenQueries';
import { toast } from 'sonner';

// Passthrough that records the drawer's `onPatch`, to assert what it resolves to.
const editorProps = vi.hoisted(() => ({
  onPatch: null as null | ((patch: Record<string, unknown>) => Promise<boolean>),
}));
vi.mock('@/pages/entregas/components/PostEditorBody', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../PostEditorBody')>();
  return {
    ...actual,
    PostEditorBody: (props: import('../PostEditorBody').PostEditorBodyProps) => {
      editorProps.onPatch = props.onPatch;
      return <actual.PostEditorBody {...props} />;
    },
  };
});
const mockGetStandalonePost = vi.mocked(getStandalonePost);
const mockGetVigentePostProcess = vi.mocked(getVigentePostProcess);
const mockGetPostStatusEvents = vi.mocked(getPostStatusEvents);
const mockUpdate = vi.mocked(updateWorkflowPost);
const mockHasPending = vi.mocked(hasPendingEditSuggestion);
const mockRemove = vi.mocked(removeWorkflowPost);
const mockTransition = vi.mocked(transitionPostProcess);
const mockResolveBanner = vi.mocked(resolvePostProcessRascunhoBanner);

function basePost(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    workflow_id: null,
    cliente_id: 42,
    cliente_nome: 'Marca X',
    titulo: 'Post avulso',
    conteudo: null,
    conteudo_plain: '',
    tipo: 'feed',
    ordem: 0,
    status: 'rascunho',
    responsavel_id: null,
    scheduled_at: null,
    ig_caption: null,
    platform: 'instagram',
    ...overrides,
  };
}

function renderDrawer(qc: QueryClient, props: Partial<Record<string, unknown>> = {}) {
  const onClose = vi.fn();
  const onRefresh = vi.fn();
  const onAttached = vi.fn();
  const tree = (extra: Partial<Record<string, unknown>>) => (
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <StandalonePostDrawer
          postId={5}
          membros={[]}
          onClose={onClose}
          onRefresh={onRefresh}
          onAttached={onAttached}
          {...props}
          {...extra}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const utils = render(tree({}));
  /** Re-renders the SAME drawer instance with other props (no remount). */
  const rerenderWith = (extra: Partial<Record<string, unknown>>) => utils.rerender(tree(extra));
  return { ...utils, onClose, onRefresh, onAttached, rerenderWith };
}

// ── Fixtures dos comandos do processo individual (Task 7) ────────────────────
const postFixture = basePost();

function processStep(ordem: number, estado: string, overrides: Record<string, unknown> = {}) {
  return {
    id: ordem + 1,
    ordem,
    nome: `Etapa ${ordem}`,
    estado,
    tipo: 'padrao',
    responsavel_id: null,
    prazo_dias: null,
    tipo_prazo: null,
    prazo_efetivo: null,
    iniciado_em: null,
    ...overrides,
  };
}

// Etapa 1 ativa de 3 (0 concluída, 1 ativa, 2 pendente): tem etapa anterior
// (Voltar etapa) e uma pendente adiante (Avançar etapa, não Concluir).
const processFixture = {
  id: 9,
  post_id: 5,
  estado: 'ativo',
  etapa_atual: 1,
  revisao: 3,
  template_id: null,
  template_nome: null,
  origem_descricao: null,
  steps: [processStep(0, 'concluido'), processStep(1, 'ativo'), processStep(2, 'pendente')],
};

// Última etapa ativa (nenhuma pendente adiante): canConcluir() = true.
const lastStepActiveSteps = [
  processStep(0, 'concluido'),
  processStep(1, 'concluido'),
  processStep(2, 'ativo'),
];

// Etapa ativa de aprovação do cliente, para a dica da seção de produção.
const approvalActiveProcessFixture = {
  ...processFixture,
  steps: [processStep(0, 'concluido'), processStep(1, 'ativo', { tipo: 'aprovacao_cliente' })],
};

describe('StandalonePostDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.membership = null;
    limitsMock.features = null;
    authMock.can.mockImplementation(makeCan(fakeMembership({ role: 'owner' })));
    mockGetStandalonePost.mockResolvedValue(basePost() as never);
    mockUpdate.mockResolvedValue({} as never);
    mockRemove.mockResolvedValue(undefined as never);
    mockHasPending.mockResolvedValue(false);
  });

  it('renders the post editor without a PropertyPanel (posts avulsos have no template)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    expect(await screen.findByTestId('post-editor-stub')).toBeInTheDocument();
    expect(screen.queryByTestId('property-panel-stub')).not.toBeInTheDocument();
  });

  it('deleting the last message of the general thread removes the comment, never the thread', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(getPostCommentThreads).mockResolvedValue([
      {
        id: 1,
        post_id: 5,
        field: 'geral',
        post_comments: [{ id: 10, thread_id: 1, content: 'x' }],
      },
    ] as never);
    renderDrawer(qc);
    await waitFor(() => expect(vi.mocked(getPostCommentThreads)).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: 'delete comment stub' }));
    await waitFor(() => expect(vi.mocked(deletePostComment)).toHaveBeenCalledWith(10));
    expect(vi.mocked(deleteCommentThread)).not.toHaveBeenCalled();
  });

  it('discussao=1 deep link: asks the discussion section to focus and relays the report', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onDiscussaoFocused = vi.fn();
    renderDrawer(qc, { focusRequest: 1, onDiscussaoFocused });

    const stub = await screen.findByTestId('discussao-equipe-stub');
    expect(stub).toHaveAttribute('data-autofocus', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'stub focused' }));
    expect(onDiscussaoFocused).toHaveBeenCalledTimes(1);
  });

  describe('aba Calendário', () => {
    it('troca o editor pelo calendário do cliente e volta, marcando a aba ativa', async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderDrawer(qc);

      const calendarTab = await screen.findByRole('tab', { name: 'Calendário' });
      const postTab = screen.getByRole('tab', { name: 'Post' });
      expect(postTab.getAttribute('aria-selected')).toBe('true');
      expect(await screen.findByTestId('post-editor-stub')).toBeInTheDocument();

      fireEvent.click(calendarTab);

      expect(screen.getByTestId('calendar-view-stub')).toBeInTheDocument();
      expect(screen.queryByTestId('post-editor-stub')).not.toBeInTheDocument();
      expect(calendarTab.getAttribute('aria-selected')).toBe('true');

      fireEvent.click(postTab);

      expect(await screen.findByTestId('post-editor-stub')).toBeInTheDocument();
      expect(screen.queryByTestId('calendar-view-stub')).not.toBeInTheDocument();
    });

    it('discussao=1 deep link com o Calendário aberto volta ao post e pede o foco', async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { rerenderWith } = renderDrawer(qc);

      fireEvent.click(await screen.findByRole('tab', { name: 'Calendário' }));
      expect(screen.getByTestId('calendar-view-stub')).toBeInTheDocument();

      rerenderWith({ focusRequest: 2 });

      expect(await screen.findByTestId('post-editor-stub')).toBeInTheDocument();
      expect(screen.queryByTestId('calendar-view-stub')).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Post' })).toHaveAttribute('aria-selected', 'true');
      expect(await screen.findByTestId('discussao-equipe-stub')).toHaveAttribute(
        'data-autofocus',
        'true',
      );
    });

    it('escopa a posse nos posts avulsos do cliente (currentWorkflowId null), não num fluxo', async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderDrawer(qc);

      fireEvent.click(await screen.findByRole('tab', { name: 'Calendário' }));

      expect(screen.getByTestId('calendar-view-stub').getAttribute('data-current-workflow')).toBe(
        'null',
      );
    });
  });

  it('shows the Avulso chip in the header subtitle', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    expect(await screen.findByText('Avulso')).toBeInTheDocument();
    expect(screen.getByText('Marca X', { exact: false })).toBeInTheDocument();
  });

  it('copies the universal CRM link (?post=) for the post', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    fireEvent.click(await screen.findByRole('button', { name: 'Copiar link do post' }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/entregas?post=5`),
    );
  });

  describe('link do Hub', () => {
    const tokenRow = (token: string) => ({
      id: 'tok-1',
      cliente_id: 42,
      token,
      is_active: true,
      expires_at: '2999-01-01T00:00:00Z',
    });
    const OLD = '11111111-2222-3333-4444-555555555555';
    const NEW = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const hubUrlFor = (token: string) =>
      `${window.location.origin}/acme/hub/${token.replace(/-/g, '')}`;

    beforeEach(() => {
      vi.mocked(getWorkspaceSlug).mockResolvedValue('acme');
      hubTokenRows.data = [tokenRow(OLD)];
    });
    afterEach(() => {
      vi.mocked(getWorkspaceSlug).mockResolvedValue(null as never);
      hubTokenRows.data = [];
    });

    // The client pages cache the whole token row in the same family; the drawer once shared that
    // key and produced links like /hub/[object Object]/postagens/5.
    it('usa o token mesmo com a linha inteira já em cache pela página do cliente', async () => {
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
      });
      qc.setQueryData(hubTokenRowQuery(42).queryKey, tokenRow(OLD));
      // The pre-fix bare key too, as an older bundle in another tab would have left it.
      qc.setQueryData(['hub-token', 42], tokenRow(OLD));
      renderDrawer(qc);

      const button = await screen.findByTestId('copy-post-link-stub');
      await waitFor(() => expect(button.getAttribute('data-hub-url')).not.toBe(''));
      expect(button).toHaveAttribute('data-hub-url', hubUrlFor(OLD));
      expect(qc.getQueryData(hubTokenRowQuery(42).queryKey)).toEqual(tokenRow(OLD));
    });

    it('acompanha a troca do token feita na página de Acesso', async () => {
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
      });
      renderDrawer(qc);
      const button = await screen.findByTestId('copy-post-link-stub');
      await waitFor(() => expect(button).toHaveAttribute('data-hub-url', hubUrlFor(OLD)));

      hubTokenRows.data = [tokenRow(NEW)];
      invalidateHubTokenQueries(qc, 42);

      await waitFor(() => expect(button).toHaveAttribute('data-hub-url', hubUrlFor(NEW)));
    });
  });

  it("renders a Histórico button populated with the post's real status events", async () => {
    mockGetPostStatusEvents.mockResolvedValue([
      {
        id: 1,
        post_id: 5,
        from_status: 'rascunho',
        to_status: 'aprovado_cliente',
        source: 'client',
        actor_user_id: null,
        actor_name: null,
        post_approval_id: null,
        from_custom_status_id: null,
        to_custom_status_id: null,
        from_custom_nome: null,
        to_custom_nome: null,
        created_at: '2026-06-03T12:00:00Z',
      },
    ] as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    await screen.findByTestId('post-editor-stub');
    fireEvent.click(screen.getByTitle('Histórico do post'));

    expect(await screen.findByText('Histórico')).toBeInTheDocument();
    expect(screen.getByText('Aprovado pelo cliente')).toBeInTheDocument();
    expect(screen.getByText('Cliente')).toBeInTheDocument();
  });

  it('Duplicar post abre o diálogo quando pode editar entregas', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    fireEvent.click(await screen.findByTitle('Duplicar post'));
    expect(await screen.findByRole('heading', { name: 'Duplicar post' })).toBeInTheDocument();
  });

  it('com o conteúdo salvando, o botão Duplicar post fica desabilitado', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    const btn = await screen.findByTitle('Duplicar post');
    expect(btn).toBeEnabled();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar conteúdo' }));
    expect(screen.getByTitle('Duplicar post')).toBeDisabled();

    // Depois do debounce o save termina e o botão volta.
    await waitFor(() => expect(screen.getByTitle('Duplicar post')).toBeEnabled(), {
      timeout: 3000,
    });
  });

  it('sem permissão de editar entregas não mostra o botão Duplicar post', async () => {
    const owner = makeCan(fakeMembership({ role: 'owner' }));
    authMock.can.mockImplementation((module, action) =>
      module === 'entregas' && action === 'editar' ? false : owner(module, action),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    await screen.findByTitle('Remover post');
    expect(screen.queryByTitle('Duplicar post')).not.toBeInTheDocument();
  });

  it('deletes the post through the confirm dialog and closes the drawer', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { onClose, onRefresh } = renderDrawer(qc);

    await screen.findByTestId('post-editor-stub');

    fireEvent.click(screen.getByTitle('Remover post'));
    expect(await screen.findByText('Remover post?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));

    await waitFor(() => expect(mockRemove).toHaveBeenCalledWith(5));
    expect(onRefresh).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('does not delete when the confirm dialog is cancelled', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    await screen.findByTestId('post-editor-stub');

    fireEvent.click(screen.getByTitle('Remover post'));
    expect(await screen.findByText('Remover post?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('saves a format change in one write and reports the outcome', async () => {
    renderDrawer(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await screen.findByRole('radio', { name: 'Imagem', checked: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Vídeo horizontal' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith(5, { tipo: 'reels', video_orientacao: 'horizontal' });

    const patch = { tipo: 'feed', video_orientacao: 'vertical' };
    await expect(editorProps.onPatch!(patch)).resolves.toBe(true);
    expect(toast.error).not.toHaveBeenCalled();

    mockUpdate.mockRejectedValueOnce(new Error('boom'));
    await expect(editorProps.onPatch!(patch)).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledWith('Erro ao atualizar post');
  });

  it('asks for confirmation before changing the status of an approved post, then applies it', async () => {
    mockGetStandalonePost.mockResolvedValue(basePost({ status: 'aprovado_interno' }) as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderDrawer(qc);
    await screen.findByTestId('post-editor-stub');

    const statusSelect = Array.from(container.querySelectorAll('select')).find((s) =>
      s.querySelector('option[value="rascunho"]'),
    ) as HTMLSelectElement;
    expect(statusSelect).toBeTruthy();

    fireEvent.change(statusSelect, { target: { value: 'revisao_interna' } });

    expect(await screen.findByText('Post aprovado')).toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(5, {
        status: 'revisao_interna',
        custom_status_id: null,
      }),
    );
  });

  it('applies a status change immediately when the post is not approved', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderDrawer(qc);
    await screen.findByTestId('post-editor-stub');

    const statusSelect = Array.from(container.querySelectorAll('select')).find((s) =>
      s.querySelector('option[value="rascunho"]'),
    ) as HTMLSelectElement;

    fireEvent.change(statusSelect, { target: { value: 'revisao_interna' } });

    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(5, {
        status: 'revisao_interna',
        custom_status_id: null,
      }),
    );
    expect(screen.queryByText('Post aprovado')).not.toBeInTheDocument();
  });

  describe('suggestion move guard', () => {
    const statusSelectOf = (container: HTMLElement) =>
      Array.from(container.querySelectorAll('select')).find((s) =>
        s.querySelector('option[value="rascunho"]'),
      ) as HTMLSelectElement;

    beforeEach(() => {
      mockHasPending.mockResolvedValue(false);
    });

    it('asks before moving to agendado with a pending suggestion, and writes only after "Mover mesmo assim"', async () => {
      mockHasPending.mockResolvedValue(true);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { container } = renderDrawer(qc);
      await screen.findByTestId('post-editor-stub');

      fireEvent.change(statusSelectOf(container), { target: { value: 'agendado' } });

      expect(await screen.findByText('Mover para Agendado?')).toBeInTheDocument();
      expect(mockHasPending).toHaveBeenCalledWith(5);
      expect(mockUpdate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Mover mesmo assim' }));
      await waitFor(() =>
        expect(mockUpdate).toHaveBeenCalledWith(5, { status: 'agendado', custom_status_id: null }),
      );
    });

    it('Cancelar does not write', async () => {
      mockHasPending.mockResolvedValue(true);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { container } = renderDrawer(qc);
      await screen.findByTestId('post-editor-stub');

      fireEvent.change(statusSelectOf(container), { target: { value: 'postado' } });
      await screen.findByText('Mover para Postado?');
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      await waitFor(() =>
        expect(screen.queryByText('Mover para Postado?')).not.toBeInTheDocument(),
      );
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('runs after the "post aprovado" confirm, not instead of it', async () => {
      mockGetStandalonePost.mockResolvedValue(basePost({ status: 'aprovado_cliente' }) as never);
      mockHasPending.mockResolvedValue(true);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { container } = renderDrawer(qc);
      await screen.findByTestId('post-editor-stub');

      fireEvent.change(statusSelectOf(container), { target: { value: 'agendado' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
      expect(await screen.findByText('Mover para Agendado?')).toBeInTheDocument();
      expect(mockUpdate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Mover mesmo assim' }));
      await waitFor(() =>
        expect(mockUpdate).toHaveBeenCalledWith(5, { status: 'agendado', custom_status_id: null }),
      );
    });
  });

  it('flag desligada sem processo: tag "Avulso" (consulta o processo, que vem nulo)', async () => {
    limitsMock.features = { feature_post_processes: false };
    const { getVigentePostProcess } = await import('@/store');
    (getVigentePostProcess as any).mockResolvedValueOnce(null);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    expect(await screen.findByText('Avulso')).toBeInTheDocument();
    expect(getVigentePostProcess).toHaveBeenCalledWith(5);
    expect(screen.queryByText(/Avulso · Sem processo/)).toBeNull();
  });

  it('flag desligada com processo existente: tag "Individual · <etapa>" e seção de produção visíveis', async () => {
    limitsMock.features = { feature_post_processes: false };
    const { getVigentePostProcess } = await import('@/store');
    (getVigentePostProcess as any).mockResolvedValueOnce({
      id: 9,
      post_id: 5,
      estado: 'ativo',
      etapa_atual: 1,
      template_id: null,
      template_nome: null,
      origem_descricao: null,
      steps: [
        {
          id: 1,
          ordem: 0,
          nome: 'Copy',
          estado: 'ignorado',
          tipo: 'padrao',
          responsavel_id: null,
          prazo_dias: null,
          tipo_prazo: null,
          prazo_efetivo: null,
          iniciado_em: null,
        },
        {
          id: 2,
          ordem: 1,
          nome: 'Design',
          estado: 'ativo',
          tipo: 'padrao',
          responsavel_id: null,
          prazo_dias: null,
          tipo_prazo: null,
          prazo_efetivo: null,
          iniciado_em: null,
        },
      ],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    expect(await screen.findByText('Individual · Design')).toBeInTheDocument();
    expect(screen.getByText('Produção')).toBeInTheDocument();
  });

  it('flag ligada sem processo: tag "Avulso · Sem processo"', async () => {
    limitsMock.features = { feature_post_processes: true };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    expect(await screen.findByText('Avulso · Sem processo')).toBeInTheDocument();
    const { getVigentePostProcess } = await import('@/store');
    expect(getVigentePostProcess).toHaveBeenCalledWith(5);
  });

  it('flag ligada com processo ativo: tag "Individual · <etapa>" e seção Produção', async () => {
    limitsMock.features = { feature_post_processes: true };
    const { getVigentePostProcess } = await import('@/store');
    // Set the value BEFORE mounting: the query fires on mount, and a `Once`
    // value is consumed by whichever call happens next.
    (getVigentePostProcess as any).mockResolvedValueOnce({
      id: 9,
      post_id: 5,
      estado: 'ativo',
      etapa_atual: 1,
      template_id: null,
      template_nome: null,
      origem_descricao: null,
      steps: [
        {
          id: 1,
          ordem: 0,
          nome: 'Copy',
          estado: 'ignorado',
          tipo: 'padrao',
          responsavel_id: null,
          prazo_dias: null,
          tipo_prazo: null,
          prazo_efetivo: null,
          iniciado_em: null,
        },
        {
          id: 2,
          ordem: 1,
          nome: 'Design',
          estado: 'ativo',
          tipo: 'padrao',
          responsavel_id: null,
          prazo_dias: null,
          tipo_prazo: null,
          prazo_efetivo: null,
          iniciado_em: null,
        },
      ],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc, { membros: [{ id: 1, nome: 'Ana' }] }); // the select (and its label) only renders with membros
    expect(await screen.findByText('Individual · Design')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Produção/ })).toBeInTheDocument();
    expect(screen.getByText('Responsável do post')).toBeInTheDocument();
  });

  it('processo ativo sem etapa ativa: activeStepName cai em etapa_atual em vez de "Processo concluído"', async () => {
    // Mirrors toPostEntity's fallback in boardEntity.ts (`steps.find(estado ===
    // 'ativo') ?? steps.find(ordem === etapa_atual)`): a DB invariant keeps an
    // ativo process with exactly one ativo etapa, but the header must not
    // mislabel it as concluded if that invariant is ever violated.
    limitsMock.features = { feature_post_processes: true };
    const { getVigentePostProcess } = await import('@/store');
    (getVigentePostProcess as any).mockResolvedValueOnce({
      id: 9,
      post_id: 5,
      estado: 'ativo',
      etapa_atual: 1,
      template_id: null,
      template_nome: null,
      origem_descricao: null,
      steps: [
        {
          id: 1,
          ordem: 0,
          nome: 'Copy',
          estado: 'concluido',
          tipo: 'padrao',
          responsavel_id: null,
          prazo_dias: null,
          tipo_prazo: null,
          prazo_efetivo: null,
          iniciado_em: null,
        },
        {
          id: 2,
          ordem: 1,
          nome: 'Design',
          estado: 'pendente',
          tipo: 'padrao',
          responsavel_id: null,
          prazo_dias: null,
          tipo_prazo: null,
          prazo_efetivo: null,
          iniciado_em: null,
        },
      ],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc, { membros: [{ id: 1, nome: 'Ana' }] });
    expect(await screen.findByText('Individual · Design')).toBeInTheDocument();
    expect(screen.queryByText('Individual · Processo concluído')).not.toBeInTheDocument();
  });

  it('processo ativo: cabeçalho com Voltar etapa / Avançar etapa / Remover processo, mesmo com a flag desligada', async () => {
    limitsMock.features = { feature_post_processes: false };
    mockGetVigentePostProcess.mockResolvedValueOnce(processFixture as never); // etapa 1 ativa de 3, próxima pendente
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    await screen.findByRole('button', { name: 'Avançar etapa' });
    expect(screen.getByRole('button', { name: 'Voltar etapa' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remover processo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Concluir processo' })).toBeNull();
  });

  it('última etapa ativa: "Concluir processo" no lugar de "Avançar etapa"; concluído: "Reabrir processo"', async () => {
    mockGetVigentePostProcess.mockResolvedValueOnce({
      ...processFixture,
      etapa_atual: 2,
      steps: lastStepActiveSteps,
    } as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    await screen.findByRole('button', { name: 'Concluir processo' });
    expect(screen.queryByRole('button', { name: 'Avançar etapa' })).toBeNull();
  });

  it('post aprovado_cliente em etapa de aprovação: dica "Cliente aprovou. Avançar etapa?" na seção', async () => {
    mockGetStandalonePost.mockResolvedValueOnce({
      ...postFixture,
      status: 'aprovado_cliente',
    } as never);
    mockGetVigentePostProcess.mockResolvedValueOnce(approvalActiveProcessFixture as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    await screen.findByText('Cliente aprovou. Avançar etapa?');
  });

  // Reviewer finding on Task 7 round 1: `approvalActiveProcessFixture`'s active
  // aprovacao_cliente step (ordem 1) has no later pendente step, so canConcluir()
  // is already true here -- this IS the last-step case. The hint used to always
  // wire onProcessAvancar to commands.avancar, so clicking it on this exact
  // fixture opened ForwardConfirmDialog with an empty next-step name and the RPC
  // rejected with no_next_step. Clicking through actually exercises that path
  // instead of only asserting the hint's text appears.
  it('post aprovado_cliente na última etapa de aprovação: clicar na dica CONCLUI o processo, não avança', async () => {
    mockGetStandalonePost.mockResolvedValueOnce({
      ...postFixture,
      status: 'aprovado_cliente',
    } as never);
    mockGetVigentePostProcess.mockResolvedValueOnce(approvalActiveProcessFixture as never);
    mockTransition.mockResolvedValueOnce({
      ok: true,
      revisao: 4,
      post_status: 'aprovado_cliente',
      post_status_changed: false,
      steps: [],
    } as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderDrawer(qc);
    await screen.findByText('Cliente aprovou. Avançar etapa?');

    const hintButton = container.querySelector('.post-production-hint button') as HTMLButtonElement;
    expect(hintButton).toBeTruthy();
    expect(hintButton).toHaveTextContent('Concluir processo');
    fireEvent.click(hintButton);

    fireEvent.click(await screen.findByRole('button', { name: 'Concluir' }));

    await waitFor(() => expect(mockTransition).toHaveBeenCalledTimes(1));
    expect(mockTransition.mock.calls[0][0]).toMatchObject({
      command: 'concluir',
    });
    expect(mockTransition.mock.calls[0][0]).not.toMatchObject({ command: 'avancar' });
  });

  it('sem processo + flag ligada: "Aplicar processo" no cabeçalho; flag desligada: ausente', async () => {
    limitsMock.features = { feature_post_processes: true };
    mockGetVigentePostProcess.mockResolvedValueOnce(null);
    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = renderDrawer(qc1);
    await screen.findByRole('button', { name: 'Aplicar processo' });
    unmount();

    limitsMock.features = { feature_post_processes: false };
    mockGetVigentePostProcess.mockResolvedValueOnce(null);
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc2);
    await screen.findByText('Avulso');
    expect(screen.queryByRole('button', { name: 'Aplicar processo' })).toBeNull();
  });
  // Saída de etapa de aprovação: o post continua aprovado_cliente numa etapa
  // padrão entre duas aprovações -> aviso para voltar a rascunho.
  describe('banner de rascunho', () => {
    // Microssegundos de propósito: o ciclo precisa chegar à RPC intacto.
    const CICLO = '2026-10-20T10:00:00.123456+00:00';
    const bannerProcess = (dispensadoEm: string | null = null) => ({
      ...processFixture,
      aviso_rascunho_dispensado_em: dispensadoEm,
      steps: [
        processStep(0, 'concluido', { tipo: 'aprovacao_cliente', concluido_em: CICLO }),
        processStep(1, 'ativo'),
        processStep(2, 'pendente', { tipo: 'aprovacao_cliente' }),
      ],
    });
    const approvedPost = () => ({ ...postFixture, status: 'aprovado_cliente' });

    it('aparece com o post aprovado entre duas aprovações; o X dispensa com o ciclo intacto e some', async () => {
      mockGetStandalonePost.mockResolvedValue(approvedPost() as never);
      mockGetVigentePostProcess.mockResolvedValue(bannerProcess() as never);
      mockResolveBanner.mockResolvedValueOnce(true);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const invalidate = vi.spyOn(qc, 'invalidateQueries');
      const { onRefresh } = renderDrawer(qc);
      expect(await screen.findByText('Este post continua aprovado.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Dispensar aviso' }));
      expect(mockResolveBanner).toHaveBeenCalledWith(9, CICLO, false);
      expect(screen.queryByText('Este post continua aprovado.')).toBeNull();
      await waitFor(() =>
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['post-process', 5] }),
      );
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['standalone-post', 5] });
      expect(onRefresh).toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('"Voltar para rascunho" confirmado chama a RPC com reset e avisa', async () => {
      mockGetStandalonePost.mockResolvedValue(approvedPost() as never);
      mockGetVigentePostProcess.mockResolvedValue(bannerProcess() as never);
      mockResolveBanner.mockResolvedValueOnce(true);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderDrawer(qc);
      await screen.findByText('Este post continua aprovado.');
      fireEvent.click(screen.getByRole('button', { name: 'Voltar para rascunho' }));
      expect(await screen.findByText('Voltar o post para rascunho?')).toBeInTheDocument();
      const confirm = screen
        .getAllByRole('button', { name: 'Voltar para rascunho' })
        .find((b) => b.closest('[role="alertdialog"]'))!;
      fireEvent.click(confirm);
      await waitFor(() => expect(mockResolveBanner).toHaveBeenCalledWith(9, CICLO, true));
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('O post voltou para rascunho.'),
      );
    });

    it('não aparece quando o aviso já foi dispensado neste ciclo', async () => {
      mockGetStandalonePost.mockResolvedValue(approvedPost() as never);
      mockGetVigentePostProcess.mockResolvedValue(
        bannerProcess('2026-10-20T11:00:00+00:00') as never,
      );
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderDrawer(qc);
      await screen.findByText('Individual · Etapa 1');
      expect(screen.queryByText('Este post continua aprovado.')).toBeNull();
    });

    it('ciclo_changed: o aviso volta, mostra a mensagem e recarrega', async () => {
      mockGetStandalonePost.mockResolvedValue(approvedPost() as never);
      mockGetVigentePostProcess.mockResolvedValue(bannerProcess() as never);
      mockResolveBanner.mockRejectedValueOnce({ message: 'ciclo_changed', code: 'P0001' });
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { onRefresh } = renderDrawer(qc);
      await screen.findByText('Este post continua aprovado.');
      fireEvent.click(screen.getByRole('button', { name: 'Dispensar aviso' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(await screen.findByText('Este post continua aprovado.')).toBeInTheDocument();
      expect(onRefresh).toHaveBeenCalled();
    });
  });
});

describe('StandalonePostDrawer edit suggestions', () => {
  const mentionDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'mention', attrs: { entityType: 'membro', id: 7, label: 'Ana', parentId: null } },
        ],
      },
    ],
  };
  const suggestion = {
    id: 300,
    post_id: 5,
    suggested_conteudo: mentionDoc,
    suggested_conteudo_plain: '@Ana confere',
    suggested_ig_caption: 'Legenda do cliente',
    original_conteudo: null,
    original_conteudo_plain: '',
    original_ig_caption: 'Legenda base',
    changed_fields: ['conteudo', 'ig_caption'],
    status: 'pending' as const,
    updated_at: '2026-08-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    authMock.membership = null;
    mockGetStandalonePost.mockResolvedValue(basePost({ ig_caption: 'Legenda da equipe' }) as never);
    vi.mocked(getPostEditSuggestions).mockResolvedValue([suggestion] as never);
    vi.mocked(acceptEditSuggestion).mockResolvedValue(undefined as never);
  });

  it('shows the conflict line and the "Aceitar…" button when the team edited the caption', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    expect(await screen.findByRole('button', { name: 'Aceitar…' })).toBeInTheDocument();
    expect(
      screen.getByText('A equipe editou a legenda depois desta sugestão.'),
    ).toBeInTheDocument();
  });

  it('keeps the team caption by default: applies texto only and syncs its mentions', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceitar…' }));
    expect(vi.mocked(acceptEditSuggestion)).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Aceitar a sugestão?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aceitar sugestão' }));

    await waitFor(() =>
      expect(vi.mocked(acceptEditSuggestion)).toHaveBeenCalledWith(
        300,
        '2026-08-01T00:00:00Z',
        ['texto'],
        [],
      ),
    );
    await waitFor(() =>
      expect(vi.mocked(syncMentions)).toHaveBeenCalledWith('workflow_post', 5, [7]),
    );
  });

  it('a caption-only accept leaves the team mentions alone', async () => {
    vi.mocked(getPostEditSuggestions).mockResolvedValue([
      { ...suggestion, original_ig_caption: 'Legenda da equipe', changed_fields: ['ig_caption'] },
    ] as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceitar' }));

    await waitFor(() =>
      expect(vi.mocked(acceptEditSuggestion)).toHaveBeenCalledWith(
        300,
        '2026-08-01T00:00:00Z',
        ['legenda'],
        [],
      ),
    );
    expect(vi.mocked(syncMentions)).not.toHaveBeenCalled();
  });

  it('a no-conflict accept that the server rejects as suggestion_conflict shows the review-again toast and refetches', async () => {
    // Stale drawer: the team caption changed after it opened, so the card sent no acknowledgement.
    mockGetStandalonePost.mockResolvedValue(basePost({ ig_caption: 'Legenda base' }) as never);
    vi.mocked(acceptEditSuggestion).mockRejectedValue({ message: 'suggestion_conflict' });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    renderDrawer(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceitar' }));

    await waitFor(() =>
      expect(vi.mocked(acceptEditSuggestion)).toHaveBeenCalledWith(
        300,
        '2026-08-01T00:00:00Z',
        ['texto', 'legenda'],
        [],
      ),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'O post mudou desde que você abriu. Revise a sugestão de novo.',
      ),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['standalone-post', 5] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['post-edit-suggestions'] });
    expect(vi.mocked(syncMentions)).not.toHaveBeenCalled();
  });

  it('suggestion_conflict shows the review-again toast and refetches the post and suggestion', async () => {
    vi.mocked(acceptEditSuggestion).mockRejectedValue({ message: 'suggestion_conflict' });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    renderDrawer(qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceitar…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Aceitar a sugestão?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aceitar sugestão' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'O post mudou desde que você abriu. Revise a sugestão de novo.',
      ),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['standalone-post', 5] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['post-edit-suggestions'] });
    expect(vi.mocked(syncMentions)).not.toHaveBeenCalled();
  });
});

describe('StandalonePostDrawer: client identity for a restricted member', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.membership = null;
    limitsMock.features = null;
    authMock.can.mockImplementation(makeCan(fakeMembership({ role: 'agent' })));
    mockHasPending.mockResolvedValue(false);
    vi.mocked(getClienteContexto).mockResolvedValue({
      id: 42,
      nome: 'Clínica Sol',
      sigla: 'CS',
      cor: null,
      foto_url: null,
    });
  });

  const subtitle = () => document.querySelector('.drawer-header-subtitle') as HTMLElement;

  it('post_detail_uses_context_rpc_for_hidden_client: names the client the embed hid', async () => {
    authMock.membership = fakeMembership({ role: 'agent', client_scope: 'atribuidos' });
    mockGetStandalonePost.mockResolvedValue(basePost({ cliente_nome: '' }) as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    await waitFor(() => expect(subtitle()).toHaveTextContent('Clínica Sol'));
    expect(getClienteContexto).toHaveBeenCalledWith(42);
  });

  it('hides "Remover processo" on the own post in a hidden client (remove_post_process is refused)', async () => {
    authMock.membership = fakeMembership({ role: 'agent', client_scope: 'atribuidos' });
    mockGetStandalonePost.mockResolvedValue(basePost({ cliente_nome: '' }) as never);
    mockGetVigentePostProcess.mockResolvedValueOnce(processFixture as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    await screen.findByRole('button', { name: 'Avançar etapa' });
    expect(screen.queryByRole('button', { name: 'Remover processo' })).toBeNull();
  });

  it('keeps "Remover processo" for a restricted member on a visible client', async () => {
    authMock.membership = fakeMembership({ role: 'agent', client_scope: 'atribuidos' });
    mockGetStandalonePost.mockResolvedValue(basePost() as never);
    mockGetVigentePostProcess.mockResolvedValueOnce(processFixture as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    await screen.findByRole('button', { name: 'Avançar etapa' });
    expect(screen.getByRole('button', { name: 'Remover processo' })).toBeInTheDocument();
  });

  it('todos_unchanged: an unscoped member never calls the RPC', async () => {
    authMock.membership = fakeMembership({ role: 'agent', client_scope: 'todos' });
    mockGetStandalonePost.mockResolvedValue(basePost({ cliente_nome: '' }) as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderDrawer(qc);

    await screen.findByTestId('post-editor-stub');
    expect(subtitle()).toHaveTextContent('—');
    expect(getClienteContexto).not.toHaveBeenCalled();
  });
});
