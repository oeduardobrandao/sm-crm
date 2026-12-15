import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { makeCan, fakeMembership } from '@/test/makeCan';
import { VidroToolbarHarness } from '@/test/vidroToolbar';

const {
  mockGetAutomations,
  mockGetClientes,
  mockGetSends,
  mockUpdate,
  mockDelete,
  mockDeleteMedia,
  hasFeatureMock,
  mockUseAuth,
  mockHasReadyAccount,
  entitlementsMock,
  mockGetContactCounts,
  mockCountContacts,
  viewport,
} = vi.hoisted(() => ({
  viewport: { width: 899 },
  mockGetAutomations: vi.fn(),
  mockGetClientes: vi.fn(),
  mockGetSends: vi.fn(),
  mockUpdate: vi.fn().mockResolvedValue(undefined),
  mockDelete: vi.fn().mockResolvedValue(undefined),
  mockDeleteMedia: vi.fn().mockResolvedValue(undefined),
  hasFeatureMock: vi.fn(() => true),
  mockUseAuth: vi.fn(),
  mockHasReadyAccount: vi.fn(),
  entitlementsMock: vi.fn(),
  mockGetContactCounts: vi.fn(),
  mockCountContacts: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Tablet/desktop markup: true for the 768 phone gate, false for the 901 table gate, so
// this suite keeps asserting the 768-900 card list it was written against. The phone
// branch (below 768) has its own suite, AutomacoesPage.phone.test.tsx. A test that needs
// the table widens `viewport` and puts it back.
vi.mock('../../../hooks/useIsDesktop', () => ({
  useIsDesktop: (minWidth = 768) => minWidth <= viewport.width,
}));

// Mesmo padrão do ConectarPage.test: t devolve a CHAVE (com vars serializadas),
// então os asserts abaixo verificam chaves do namespace, não strings pt/en.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
    i18n: { language: 'pt' },
  }),
}));

vi.mock('../../../store', async () => {
  const actual = await vi.importActual<typeof import('../../../store')>('../../../store');
  return {
    ...actual,
    getInstagramAutomations: mockGetAutomations,
    getClientes: mockGetClientes,
    getInstagramAutomationSends: mockGetSends,
    updateInstagramAutomation: mockUpdate,
    deleteInstagramAutomation: mockDelete,
    hasAutomationReadyAccount: mockHasReadyAccount,
    getContactCounts: mockGetContactCounts,
    countInstagramContacts: mockCountContacts,
  };
});

vi.mock('../contacts/ContactsTab', () => ({
  ContactsTab: ({ showOrigin }: { showOrigin?: boolean }) => (
    <div data-testid="contacts-tab" data-show-origin={String(showOrigin === true)} />
  ),
}));

vi.mock('../../../context/AuthContext', () => ({ useAuth: mockUseAuth }));

vi.mock('../../../services/automationMedia', () => ({
  deleteAutomationMedia: mockDeleteMedia,
}));

vi.mock('../../../hooks/useEntitlements', () => ({
  useEntitlements: () => entitlementsMock(),
}));

vi.mock('@/components/paywall/UpgradeLockedScreen', () => ({
  UpgradeLockedScreen: ({ children }: { children?: ReactNode }) => (
    <div data-testid="upgrade-locked-screen">{children}</div>
  ),
}));

// FeatureGate normally reads the live entitlements query (a real fetch); a
// controllable stub lets the "flag off" test drive it directly without
// standing up that whole network chain.
vi.mock('@/components/paywall/FeatureGate', () => ({
  FeatureGate: ({
    flag,
    label,
    children,
  }: {
    flag: string;
    label?: string;
    children: ReactNode;
  }) =>
    hasFeatureMock(flag) ? (
      <>{children}</>
    ) : (
      <p data-testid="feature-gate-locked">{label} não está disponível no seu plano.</p>
    ),
}));

// The dialog has its own client-select / posts-grid / keyword-chip surface --
// out of scope for the list test, which only needs to know it opened. Also
// exposes `tour` and `initialTab` (as data attributes) and the `onSaved` path
// so the tour/retarget wiring tests below can drive them without the real
// dialog internals.
vi.mock('../AutomationFormDialog', () => ({
  default: ({
    open,
    onSaved,
    tour,
    initialTab,
  }: {
    open: boolean;
    onSaved: () => void;
    tour?: { step: { id: string } };
    initialTab?: 'production' | 'published';
  }) =>
    open ? (
      <div
        data-testid="automation-dialog"
        data-tour-step={tour?.step.id ?? ''}
        data-initial-tab={initialTab ?? ''}
      >
        <button onClick={onSaved}>salvar-mock</button>
      </div>
    ) : null,
}));

import AutomacoesPage from '../AutomacoesPage';
import { TOUR_STEPS } from '../tour/tourSteps';
import { tourSeenKey } from '../tour/useAutomationTour';

const AUTOMATIONS = [
  {
    id: 'auto-1',
    conta_id: 'w-1',
    client_id: 14,
    name: 'Promo de agosto',
    ig_media_id: null,
    media_permalink: null,
    media_caption: null,
    workflow_post_id: null,
    pending_post_deleted_at: null,
    keywords: ['preco', 'valor'],
    dm_message: 'Segue o link!',
    dm_buttons: [
      { title: 'Agendar', url: 'https://agenda.x' },
      { title: 'Site', url: 'https://site.x' },
    ],
    public_reply: null,
    ativo: true,
    dms_sent_count: 12,
    last_triggered_at: '2026-08-10T12:00:00.000Z',
    created_at: '2026-08-01T09:00:00.000Z',
    updated_at: '2026-08-01T09:00:00.000Z',
  },
];

const AUTOMATION_PENDING = {
  id: 'auto-pending',
  conta_id: 'w-1',
  client_id: 14,
  name: 'Lançamento de sexta',
  ig_media_id: null,
  media_permalink: null,
  media_caption: 'Chamada para o evento de sexta',
  workflow_post_id: 501,
  pending_post_deleted_at: null,
  target_unlinked_at: null,
  keywords: ['evento'],
  dm_message: 'Segue o link!',
  public_reply: null,
  ativo: true,
  dms_sent_count: 0,
  last_triggered_at: null,
  created_at: '2026-08-15T09:00:00.000Z',
  updated_at: '2026-08-15T09:00:00.000Z',
};

// Same shape as AUTOMATION_PENDING (still no ig_media_id), but the target
// post published outside the app -- marked "postado" by hand without ever
// going through the publish flow -- so it will NEVER get a media id. Task 5's
// cron stamps target_unlinked_at when it detects this.
const AUTOMATION_UNLINKED = {
  ...AUTOMATION_PENDING,
  id: 'auto-unlinked',
  name: 'Story de sábado',
  workflow_post_id: 4038,
  target_unlinked_at: '2026-08-31T23:55:44.000Z',
};

const AUTOMATION_TOMBSTONE = {
  id: 'auto-tombstone',
  conta_id: 'w-1',
  client_id: 14,
  name: 'Promo antiga',
  ig_media_id: null,
  media_permalink: null,
  media_caption: 'Promoção de julho',
  workflow_post_id: null,
  pending_post_deleted_at: '2026-08-16T10:00:00.000Z',
  target_unlinked_at: null,
  keywords: ['julho'],
  dm_message: 'Segue o link!',
  public_reply: null,
  ativo: false,
  dms_sent_count: 3,
  last_triggered_at: '2026-07-20T12:00:00.000Z',
  created_at: '2026-07-01T09:00:00.000Z',
  updated_at: '2026-08-16T10:00:00.000Z',
};

const AUTOMATION_LINKED_NO_PERMALINK = {
  id: 'auto-linked',
  conta_id: 'w-1',
  client_id: 14,
  name: 'Reels recém-ligado',
  ig_media_id: '17895695668004550',
  media_permalink: null,
  media_caption: 'Bastidores do lançamento',
  workflow_post_id: null,
  pending_post_deleted_at: null,
  keywords: ['bastidores'],
  dm_message: 'Segue o link!',
  public_reply: null,
  ativo: true,
  dms_sent_count: 1,
  last_triggered_at: null,
  created_at: '2026-08-17T09:00:00.000Z',
  updated_at: '2026-08-17T09:00:00.000Z',
};

const AUTOMATION_STORY = {
  id: 'auto-story',
  conta_id: 'w-1',
  client_id: 14,
  name: 'Boas-vindas do story',
  trigger_kind: 'story_reply',
  ig_media_id: null,
  media_permalink: null,
  media_caption: null,
  workflow_post_id: null,
  target_unlinked_at: null,
  pending_post_deleted_at: null,
  story_media_ids: null,
  story_expires_at: null,
  keywords: [],
  dm_message: 'Oi! Que bom que você respondeu.',
  dm_buttons: [],
  public_reply: null,
  public_replies: [],
  ativo: true,
  dms_sent_count: 214,
  last_triggered_at: null,
  created_at: '2026-12-14T09:00:00.000Z',
  updated_at: '2026-12-14T09:00:00.000Z',
};

const CLIENTES = [{ id: 14, nome: 'ACME', sigla: 'AC', cor: '#3ecf8e' }];

const SENDS = [
  {
    id: 'send-1',
    comment_id: 'c-1',
    automation_id: 'auto-1',
    conta_id: 'w-1',
    media_id: 'media-1',
    commenter_id: 'ig-1',
    commenter_username: 'fulano',
    comment_text: 'Qual o preço?',
    comment_created_at: '2026-08-10T11:00:00.000Z',
    status: 'sent' as const,
    skip_reason: null,
    error_code: null,
    dm_status: 'sent' as const,
    dm_kind: 'buttons_fallback_text' as const,
    public_reply_status: null,
    attempts: 1,
    created_at: '2026-08-10T11:00:05.000Z',
  },
];

function renderPage(url = '/automacoes') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <AutomacoesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function setAuth(overrides: Record<string, unknown> = {}) {
  const role = (overrides.role as 'owner' | 'admin' | 'agent' | undefined) ?? 'owner';
  mockUseAuth.mockReturnValue({
    role,
    profile: { id: 'user-1', conta_id: 'w-1', role },
    // Default: same role drives `can`, via the real derivePermission truth
    // table (never a hand-rolled reimplementation) -- a test overriding
    // `role` alone (e.g. 'agent') still gets a `can` consistent with it.
    // Tests exercising a custom role pass their own `can` override instead.
    can: makeCan(fakeMembership({ role })),
    ...overrides,
  });
}

describe('AutomacoesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    hasFeatureMock.mockReturnValue(true);
    mockGetAutomations.mockResolvedValue(AUTOMATIONS);
    mockGetClientes.mockResolvedValue(CLIENTES);
    mockGetSends.mockResolvedValue(SENDS);
    mockUpdate.mockResolvedValue(undefined);
    mockDelete.mockResolvedValue(undefined);
    mockDeleteMedia.mockResolvedValue(undefined);
    entitlementsMock.mockReturnValue({ isLoading: false, hasFeature: () => true });
    mockHasReadyAccount.mockResolvedValue(false);
    mockGetContactCounts.mockResolvedValue([]);
    mockCountContacts.mockResolvedValue(0);
    setAuth();
  });

  it('renders the mocked automation list with client, target, keywords and counters', async () => {
    renderPage();

    expect(await screen.findByText('Promo de agosto')).toBeInTheDocument();
    expect(screen.getByText('ACME')).toBeInTheDocument();
    expect(screen.getByText('allPosts')).toBeInTheDocument();
    expect(screen.getByText('preco')).toBeInTheDocument();
    expect(screen.getByText('valor')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeChecked();
    // chip de botões (t serializa vars: chave + JSON)
    expect(screen.getByText('table.buttonsCount:{"count":2}')).toBeInTheDocument();
  });

  it('shows the empty state with the FeatureGate upsell when the flag is off and there are no automations', async () => {
    hasFeatureMock.mockReturnValue(false);
    mockGetAutomations.mockResolvedValue([]);

    renderPage();

    expect(await screen.findByText('emptyNone')).toBeInTheDocument();
    expect(screen.getByTestId('feature-gate-locked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /newAutomation/ })).not.toBeInTheDocument();
  });

  it('shows mutation controls (create button, switch, edit/delete menu) for the agent role too', async () => {
    setAuth({ role: 'agent', profile: { id: 'user-1', conta_id: 'w-1', role: 'agent' } });

    renderPage();

    expect(await screen.findByText('Promo de agosto')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /newAutomation/ })).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /rowActions/ })).toBeInTheDocument();
  });

  it('expands a row to load and show its sends log', async () => {
    renderPage();

    const row = (await screen.findByText('Promo de agosto')).closest('[aria-expanded]')!;
    fireEvent.click(row);

    expect(await screen.findByText('@fulano')).toBeInTheDocument();
    expect(screen.getByText('sendStatus.sent')).toBeInTheDocument();
    // dm_kind='buttons_fallback_text' ganha o badge "enviado como texto"
    expect(screen.getByText('sendStatus.buttons_fallback_text')).toBeInTheDocument();
    await waitFor(() => expect(mockGetSends).toHaveBeenCalledWith('auto-1'));
  });

  it('shows the pending target (post title + badge) for an automation still awaiting publication, never "allPosts"', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_PENDING]);

    renderPage();

    const row = (await screen.findByText('Lançamento de sexta')).closest('[aria-expanded]')!;
    expect(within(row).getByText('Chamada para o evento de sexta')).toBeInTheDocument();
    expect(within(row).getByText('pendingBadge')).toBeInTheDocument();
    expect(within(row).queryByText('allPosts')).not.toBeInTheDocument();
  });

  it('shows unlinkedTargetBadge (never pendingBadge) when the target post published without a media id', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_UNLINKED]);

    renderPage();

    const row = (await screen.findByText('Story de sábado')).closest('[aria-expanded]')!;
    expect(within(row).getByText('unlinkedTargetBadge')).toBeInTheDocument();
    expect(within(row).queryByText('pendingBadge')).not.toBeInTheDocument();
  });

  it('keeps pendingBadge while the target post has not published yet', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_PENDING]);

    renderPage();

    const row = (await screen.findByText('Lançamento de sexta')).closest('[aria-expanded]')!;
    expect(within(row).getByText('pendingBadge')).toBeInTheDocument();
    expect(within(row).queryByText('unlinkedTargetBadge')).not.toBeInTheDocument();
  });

  it('hides the retarget action without automacoes:editar, but still shows the badge', async () => {
    setAuth({
      can: makeCan(fakeMembership({ role_id: 'r1', permissions: { automacoes: 'ver' } })),
    });
    mockGetAutomations.mockResolvedValue([AUTOMATION_UNLINKED]);

    renderPage();

    const row = (await screen.findByText('Story de sábado')).closest('[aria-expanded]')!;
    expect(within(row).getByText('unlinkedTargetBadge')).toBeInTheDocument();
    expect(within(row).queryByText('unlinkedTargetAction')).not.toBeInTheDocument();
  });

  it('hides the retarget action while membership is still hydrating (can === "unknown"), but still shows the badge', async () => {
    // `can()` returns 'unknown' (truthy) before the membership fetch settles
    // -- `makeCan(null)` reproduces that exact state, same as a fresh
    // AuthContext (see AppLayout.test.tsx and useIsWorkspaceOwner.test.tsx).
    // This is the actual reason the row uses `=== true` and not a truthy
    // check: a truthy check would let the action flash on screen for a user
    // who turns out to lack the permission once hydration resolves.
    setAuth({ can: makeCan(null) });
    mockGetAutomations.mockResolvedValue([AUTOMATION_UNLINKED]);

    renderPage();

    const row = (await screen.findByText('Story de sábado')).closest('[aria-expanded]')!;
    expect(within(row).getByText('unlinkedTargetBadge')).toBeInTheDocument();
    expect(within(row).queryByText('unlinkedTargetAction')).not.toBeInTheDocument();
  });

  it('shows the retarget action with automacoes:editar and opens the dialog on the "published" tab for that automation', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_UNLINKED]);

    renderPage();

    const row = (await screen.findByText('Story de sábado')).closest('[aria-expanded]')!;
    fireEvent.click(within(row).getByText('unlinkedTargetAction'));

    const dialog = await screen.findByTestId('automation-dialog');
    expect(dialog).toHaveAttribute('data-initial-tab', 'published');

    // Saving closes the dialog; a subsequent NORMAL edit must not inherit the
    // "published" tab from the retarget flow (state has to reset on close).
    fireEvent.click(screen.getByText('salvar-mock'));
    await waitFor(() => expect(screen.queryByTestId('automation-dialog')).not.toBeInTheDocument());

    // jsdom não modela PointerEvent, então o Radix DropdownMenu não abre com
    // fireEvent.click no trigger -- mesmo caminho onKeyDown/Enter usado pelos
    // outros testes de rowActions desta suíte.
    fireEvent.keyDown(screen.getByRole('button', { name: /rowActions/ }), { key: 'Enter' });
    fireEvent.click(await screen.findByText('edit'));

    const secondDialog = await screen.findByTestId('automation-dialog');
    expect(secondDialog).toHaveAttribute('data-initial-tab', '');
  });

  it('tombstone (deleted target) wins over the unlinked-target mark', async () => {
    mockGetAutomations.mockResolvedValue([
      { ...AUTOMATION_UNLINKED, pending_post_deleted_at: '2026-09-01T00:00:00.000Z' },
    ]);

    renderPage();

    const row = (await screen.findByText('Story de sábado')).closest('[aria-expanded]')!;
    expect(within(row).getByText('deletedPostBadge')).toBeInTheDocument();
    expect(within(row).queryByText('unlinkedTargetBadge')).not.toBeInTheDocument();
  });

  it('shows the deletedPostBadge and an off switch for a tombstoned automation', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_TOMBSTONE]);

    renderPage();

    const row = (await screen.findByText('Promo antiga')).closest('[aria-expanded]')!;
    expect(within(row).getByText('deletedPostBadge')).toBeInTheDocument();
    expect(within(row).getByRole('switch')).not.toBeChecked();
  });

  it('shows the caption without a link for a linked automation with no permalink yet, never "allPosts"', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_LINKED_NO_PERMALINK]);

    renderPage();

    const row = (await screen.findByText('Reels recém-ligado')).closest('[aria-expanded]')!;
    expect(within(row).getByText('Bastidores do lançamento')).toBeInTheDocument();
    expect(within(row).queryByText('allPosts')).not.toBeInTheDocument();
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
  });

  describe.each([
    ['lista de cartões', 899],
    ['tabela', 1200],
  ])('gatilho (%s)', (_, width) => {
    beforeEach(() => {
      viewport.width = width;
      // The workspace has the story flag: every row names its trigger.
      entitlementsMock.mockReturnValue({
        isLoading: false,
        hasFeature: () => true,
        features: { feature_instagram_story_automation: true },
      });
    });
    afterEach(() => {
      viewport.width = 899;
    });

    const row = async (name: string) =>
      (await screen.findByText(name)).closest('tr, .team-card') as HTMLElement;

    it('mostra o rótulo do gatilho com ícone; linha sem trigger_kind é comentário', async () => {
      mockGetAutomations.mockResolvedValue([...AUTOMATIONS, AUTOMATION_STORY]);
      renderPage();

      const story = within(await row('Boas-vindas do story')).getByText('trigger.storyReply');
      expect(story.querySelector('svg')).not.toBeNull();
      const comment = within(await row('Promo de agosto')).getByText('trigger.comment');
      expect(comment.querySelector('svg')).not.toBeNull();
    });

    it('story sem alvo e sem palavras-chave: "Todos os stories" e "Qualquer resposta"', async () => {
      mockGetAutomations.mockResolvedValue([AUTOMATION_STORY]);
      renderPage();

      const story = within(await row('Boas-vindas do story'));
      expect(story.getByText('form.storyTarget.all')).toBeInTheDocument();
      expect(story.getByText('anyReply')).toBeInTheDocument();
      expect(story.queryByText('allPosts')).not.toBeInTheDocument();
    });

    it('palavras-chave de um story aparecem no lugar de "Qualquer resposta"', async () => {
      mockGetAutomations.mockResolvedValue([{ ...AUTOMATION_STORY, keywords: ['quero'] }]);
      renderPage();

      const story = within(await row('Boas-vindas do story'));
      expect(story.getByText('quero')).toBeInTheDocument();
      expect(story.queryByText('anyReply')).not.toBeInTheDocument();
    });

    it.each([
      ['frames', { story_media_ids: ['s-1'] }],
      ['post agendado', { workflow_post_id: 602, media_caption: 'Story do dia' }],
      [
        'post marcado como postado à mão',
        { workflow_post_id: 602, target_unlinked_at: '2026-12-14T10:00:00.000Z' },
      ],
      ['post excluído', { pending_post_deleted_at: '2026-12-14T10:00:00.000Z' }],
    ])(
      'story com alvo salvo (%s) é "Um story específico", sem re-mirar post',
      async (_t, target) => {
        mockGetAutomations.mockResolvedValue([{ ...AUTOMATION_STORY, ...target }]);
        renderPage();

        const story = within(await row('Boas-vindas do story'));
        expect(story.getByText('form.storyTarget.specific')).toBeInTheDocument();
        expect(story.queryByText('form.storyTarget.all')).not.toBeInTheDocument();
        expect(story.queryByRole('button', { name: 'unlinkedTargetAction' })).toBeNull();
        expect(story.queryByText('unlinkedTargetBadge')).not.toBeInTheDocument();
      },
    );
  });

  it('toggling a tombstoned automation shows the reactivateNeedsTarget toast instead of the generic error', async () => {
    mockGetAutomations.mockResolvedValue([AUTOMATION_TOMBSTONE]);
    mockUpdate.mockRejectedValueOnce({
      code: '23514',
      message:
        'new row for relation "instagram_comment_automations" violates check constraint "ica_tombstone_inactive"',
    });

    renderPage();

    const row = (await screen.findByText('Promo antiga')).closest('[aria-expanded]')!;
    fireEvent.click(within(row).getByRole('switch'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('reactivateNeedsTarget'));
  });

  describe('cartão de mídia na DM', () => {
    const MEDIA = {
      key: 'automation-media/w-1/img.jpg',
      content_type: 'image/jpeg',
      size_bytes: 12345,
    };

    it('mostra o chip de cartão (table.cardBadge) para uma automação com dm_media', async () => {
      mockGetAutomations.mockResolvedValue([{ ...AUTOMATIONS[0], dm_media: MEDIA }]);
      renderPage();

      const row = (await screen.findByText('Promo de agosto')).closest('[aria-expanded]')!;
      expect(within(row).getByText('table.cardBadge')).toBeInTheDocument();
    });

    it('não mostra o chip de cartão para uma automação sem dm_media', async () => {
      renderPage();

      const row = (await screen.findByText('Promo de agosto')).closest('[aria-expanded]')!;
      expect(within(row).queryByText('table.cardBadge')).not.toBeInTheDocument();
    });

    it('mostra os badges de fallback do cartão (card_fallback_buttons e card_fallback_text) no log de envios', async () => {
      mockGetSends.mockResolvedValue([
        { ...SENDS[0], id: 'send-2', dm_kind: 'card_fallback_buttons' as const },
        { ...SENDS[0], id: 'send-3', dm_kind: 'card_fallback_text' as const },
      ]);
      renderPage();

      const row = (await screen.findByText('Promo de agosto')).closest('[aria-expanded]')!;
      fireEvent.click(row);

      expect(await screen.findByText('sendStatus.card_fallback_buttons')).toBeInTheDocument();
      expect(screen.getByText('sendStatus.card_fallback_text')).toBeInTheDocument();
    });

    /** Abre o menu de ações da linha (mesmo caminho onKeyDown/Enter usado no
     * teste do tour, já que jsdom não modela PointerEvent), clica em
     * "Excluir" e devolve o botão de confirmação do AlertDialog -- que nesse
     * ponto é o ÚNICO elemento com o texto "delete" na tela, porque o Radix
     * fecha o dropdown ao selecionar o item. */
    async function openDeleteConfirm() {
      fireEvent.keyDown(screen.getByRole('button', { name: /rowActions/ }), { key: 'Enter' });
      fireEvent.click(await screen.findByText('delete'));
      return screen.findByRole('button', { name: 'delete' });
    }

    it('exclusão com dm_media: deleteAutomationMedia só dispara DEPOIS que deleteInstagramAutomation resolve', async () => {
      mockGetAutomations.mockResolvedValue([{ ...AUTOMATIONS[0], dm_media: MEDIA }]);
      let resolveDelete: (() => void) | undefined;
      mockDelete.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveDelete = resolve;
          }),
      );
      renderPage();
      await screen.findByText('Promo de agosto');

      fireEvent.click(await openDeleteConfirm());

      await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
      // O delete ainda está pendente -- a mídia não pode ter sido liberada
      // enquanto a linha ainda pode não ter sumido do banco.
      expect(mockDeleteMedia).not.toHaveBeenCalled();

      resolveDelete?.();
      await waitFor(() => expect(mockDeleteMedia).toHaveBeenCalledWith(MEDIA));
    });

    it('exclusão sem dm_media nunca chama deleteAutomationMedia', async () => {
      renderPage(); // AUTOMATIONS[0] não tem dm_media
      await screen.findByText('Promo de agosto');

      fireEvent.click(await openDeleteConfirm());

      await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
      expect(mockDeleteMedia).not.toHaveBeenCalled();
    });
  });

  describe('gate de página (flag off)', () => {
    beforeEach(() => {
      entitlementsMock.mockReturnValue({
        isLoading: false,
        hasFeature: (f: string) => f !== 'feature_instagram_automation',
      });
    });

    it('0 automações (sucesso) → paywall com pitch', async () => {
      mockGetAutomations.mockResolvedValue([]);
      renderPage();
      expect(await screen.findByTestId('upgrade-locked-screen')).toBeInTheDocument();
      expect(screen.getByText('locked.pitch')).toBeInTheDocument();
    });

    it('query em erro → estado de erro com retry, NUNCA paywall', async () => {
      mockGetAutomations.mockRejectedValue(new Error('boom'));
      renderPage();
      expect(await screen.findByText('loadError')).toBeInTheDocument();
      expect(screen.queryByTestId('upgrade-locked-screen')).not.toBeInTheDocument();
    });

    it('automações legadas → página normal, sem paywall', async () => {
      mockGetAutomations.mockResolvedValue(AUTOMATIONS);
      renderPage();
      expect(await screen.findByText('title')).toBeInTheDocument();
      expect(screen.queryByTestId('upgrade-locked-screen')).not.toBeInTheDocument();
    });

    it('query ainda pendente → skeleton, NUNCA paywall', async () => {
      mockGetAutomations.mockReturnValue(new Promise(() => {}));
      renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('crm-skeleton')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('upgrade-locked-screen')).not.toBeInTheDocument();
    });

    it('0 automações mas com contatos → página abre em Contatos, sem paywall', async () => {
      mockGetAutomations.mockResolvedValue([]);
      mockCountContacts.mockResolvedValue(5);
      renderPage();
      expect(await screen.findByTestId('contacts-tab')).toBeInTheDocument();
      expect(screen.queryByTestId('upgrade-locked-screen')).not.toBeInTheDocument();
    });

    it('contagem de contatos pendente → skeleton, NUNCA paywall', async () => {
      mockGetAutomations.mockResolvedValue([]);
      mockCountContacts.mockReturnValue(new Promise(() => {}));
      renderPage();
      await waitFor(() => expect(screen.getByTestId('crm-skeleton')).toBeInTheDocument());
      expect(screen.queryByTestId('upgrade-locked-screen')).not.toBeInTheDocument();
    });

    it('contagem de contatos em erro → fail open (página, sem paywall)', async () => {
      mockGetAutomations.mockResolvedValue([]);
      mockCountContacts.mockRejectedValue(new Error('boom'));
      renderPage();
      expect(await screen.findByTestId('contacts-tab')).toBeInTheDocument();
      expect(screen.queryByTestId('upgrade-locked-screen')).not.toBeInTheDocument();
    });
  });

  describe('contatos', () => {
    it('switches to the Contatos tab from the tab bar', async () => {
      renderPage();
      // Radix Tabs activate on mouseDown/keyDown/focus, not click.
      fireEvent.mouseDown(await screen.findByRole('tab', { name: 'contacts.tabContacts' }));
      expect(await screen.findByTestId('contacts-tab')).toBeInTheDocument();
    });

    it('opens on Contatos from ?aba=contatos', async () => {
      renderPage('/automacoes?aba=contatos');
      expect(await screen.findByTestId('contacts-tab')).toBeInTheDocument();
    });

    it('shows "Ver contatos (N)" in the expanded card with a deep link, hidden when N = 0', async () => {
      mockGetContactCounts.mockResolvedValue([
        {
          automation_id: 'auto-1',
          automation_name: 'Promo de agosto',
          client_id: 14,
          automation_deleted: false,
          reached_count: 3,
          total_count: 4,
        },
      ]);
      renderPage();
      // The expandable row is a TableRow/div with aria-expanded, not a button.
      // jsdom's matchMedia stub is false, so the page renders the MOBILE branch.
      const row = (await screen.findByText('Promo de agosto')).closest('[aria-expanded]')!;
      fireEvent.click(row);
      const link = await screen.findByRole('link', { name: 'contacts.viewContacts:{"count":3}' });
      expect(link).toHaveAttribute('href', '/automacoes?aba=contatos&cliente=14&automacao=auto-1');
    });
  });

  describe('checklist', () => {
    it('aparece com passos incompletos e some ao dispensar (persistido por workspace)', async () => {
      mockGetAutomations.mockResolvedValue([]);
      mockHasReadyAccount.mockResolvedValue(true);
      renderPage(); // flag ON (default)
      expect(await screen.findByTestId('automacoes-checklist')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'checklist.dismiss' }));
      expect(screen.queryByTestId('automacoes-checklist')).not.toBeInTheDocument();
      expect(localStorage.getItem('automacoes_checklist_dismissed:w-1')).toBe('1');
    });

    it('não aparece enquanto a query de automações nunca resolve (nenhum dos dois sinais pronto)', async () => {
      mockGetAutomations.mockReturnValue(new Promise(() => {}));
      renderPage();

      // Ponto estável pós-primeira-renderização: título sempre aparece na
      // página normal (flag ON), independente do estado das queries de
      // sinal -- sem isso o assert abaixo passaria trivialmente mesmo que a
      // guarda `isSuccess && isSuccess` não existisse.
      await screen.findByText('title');
      expect(screen.queryByTestId('automacoes-checklist')).not.toBeInTheDocument();
    });

    it('não aparece com automações resolvidas mas o sinal de conta pronta ainda pendente', async () => {
      mockGetAutomations.mockResolvedValue([]);
      mockHasReadyAccount.mockReturnValue(new Promise(() => {}));
      renderPage();

      // Aguarda a query de automações assentar (isSuccess) antes de
      // verificar -- caso genuinamente independente do anterior, onde
      // ambos os sinais ficavam pendentes ao mesmo tempo.
      expect(await screen.findByText('emptyNone')).toBeInTheDocument();
      expect(screen.queryByTestId('automacoes-checklist')).not.toBeInTheDocument();
    });
  });

  describe('tour guiado', () => {
    beforeEach(() => {
      mockGetAutomations.mockResolvedValue([]);
      mockGetClientes.mockResolvedValue([]);
      mockHasReadyAccount.mockResolvedValue(true);
    });

    it('auto-inicia no passo 1 na visita elegível e grava a chave', async () => {
      renderPage();
      expect(await screen.findByText('tour.step1Title')).toBeInTheDocument();
      expect(localStorage.getItem(tourSeenKey('w-1'))).toBe('1');
    });

    it('não auto-inicia com a chave gravada', async () => {
      localStorage.setItem(tourSeenKey('w-1'), '1');
      renderPage();
      // Espera a página assentar (checklist visível) antes do assert negativo.
      expect(await screen.findByTestId('automacoes-checklist')).toBeInTheDocument();
      expect(screen.queryByText('tour.step1Title')).not.toBeInTheDocument();
    });

    it('não auto-inicia com automações existentes', async () => {
      mockGetAutomations.mockResolvedValue(AUTOMATIONS);
      renderPage();
      expect(await screen.findByText('Promo de agosto')).toBeInTheDocument();
      expect(screen.queryByText('tour.step1Title')).not.toBeInTheDocument();
    });

    it('agente também vê o tour (mesma paridade de owner/admin)', async () => {
      setAuth({ role: 'agent', profile: { id: 'user-1', conta_id: 'w-1', role: 'agent' } });
      renderPage();
      expect(await screen.findByText('tour.step1Title')).toBeInTheDocument();
    });

    it('CTA do passo 1 abre o dialog e avança para o passo 2', async () => {
      renderPage();
      fireEvent.click(await screen.findByText('tour.step1Cta'));
      const dialog = await screen.findByTestId('automation-dialog');
      expect(dialog).toHaveAttribute('data-tour-step', TOUR_STEPS[1].id);
      expect(screen.queryByText('tour.step1Title')).not.toBeInTheDocument();
    });

    it('clicar direto no botão real "Nova automação" (spotlight do passo 1) também avança o tour', async () => {
      renderPage();
      await screen.findByText('tour.step1Title');
      // O spotlight destaca o botão real com pointer-events: none no overlay
      // ("interação livre") -- clicar nele em vez do CTA "Abrir formulário"
      // do card é o caminho natural. O dialog deve abrir E o tour deve
      // avançar para o passo 2, senão o overlay de página fica preso por
      // cima do dialog recém-aberto.
      fireEvent.click(screen.getByRole('button', { name: /newAutomation/ }));
      const dialog = await screen.findByTestId('automation-dialog');
      expect(dialog).toHaveAttribute('data-tour-step', TOUR_STEPS[1].id);
      expect(screen.queryByText('tour.step1Title')).not.toBeInTheDocument();
    });

    it('salvar com sucesso (onSaved) encerra o tour', async () => {
      renderPage();
      fireEvent.click(await screen.findByText('tour.step1Cta'));
      fireEvent.click(await screen.findByText('salvar-mock'));
      await waitFor(() =>
        expect(screen.queryByTestId('automation-dialog')).not.toBeInTheDocument(),
      );
      // Reabrir pelo botão da página: o tour NÃO volta.
      fireEvent.click(screen.getByRole('button', { name: /newAutomation/ }));
      expect(screen.getByTestId('automation-dialog')).toHaveAttribute('data-tour-step', '');
    });

    it('link da checklist reinicia o tour mesmo com a chave gravada', async () => {
      localStorage.setItem(tourSeenKey('w-1'), '1');
      renderPage();
      fireEvent.click(await screen.findByText('checklist.seeTour'));
      expect(await screen.findByText('tour.step1Title')).toBeInTheDocument();
    });

    it('abrir um dialog não relacionado (editar linha existente) desmonta o overlay de página', async () => {
      // Automação existente com dms_sent_count 0 -- o auto-início do tour
      // exige automations.length === 0, então essa visita não auto-inicia;
      // o tour é reaberto manualmente pelo link da checklist, elegível
      // independente de haver automações (achado 1 do review final). Manter
      // dms_sent_count 0 evita que hasFirstDm derrube a checklist inteira
      // (accountReady && hasAutomation && hasFirstDm -> null).
      mockGetAutomations.mockResolvedValue([{ ...AUTOMATIONS[0], dms_sent_count: 0 }]);
      mockGetClientes.mockResolvedValue(CLIENTES);
      renderPage();

      fireEvent.click(await screen.findByText('checklist.seeTour'));
      expect(await screen.findByText('tour.step1Title')).toBeInTheDocument();

      // Caminho completamente diferente do botão "Nova automação" ou do CTA
      // do tour: abre o menu de ações da linha e clica em "Editar".
      // Radix DropdownMenuTrigger abre no onPointerDown, e jsdom não tem
      // window.PointerEvent -- fireEvent.pointerDown vira um Event genérico
      // sem `button`, então o handler do Radix nunca dispara. onKeyDown
      // (Enter) é o caminho alternativo suportado pelo próprio Radix e
      // funciona normalmente em jsdom.
      fireEvent.keyDown(screen.getByRole('button', { name: /rowActions/ }), { key: 'Enter' });
      fireEvent.click(await screen.findByText('edit'));

      const dialog = await screen.findByTestId('automation-dialog');
      // O tour não avança nesse caminho (não é surface "dialog" que o
      // acompanha) -- o ponto do teste é que o overlay de página some assim
      // que QUALQUER dialog abre, não que o tour avançou.
      expect(dialog).toHaveAttribute('data-tour-step', '');
      expect(screen.queryByText('tour.step1Title')).not.toBeInTheDocument();
    });

    it('CTA "Criar" da checklist também abre o dialog e avança o tour', async () => {
      renderPage();
      await screen.findByText('tour.step1Title');

      fireEvent.click(await screen.findByText('checklist.step2Cta'));

      const dialog = await screen.findByTestId('automation-dialog');
      expect(dialog).toHaveAttribute('data-tour-step', TOUR_STEPS[1].id);
      expect(screen.queryByText('tour.step1Title')).not.toBeInTheDocument();
    });
  });

  describe.each([
    ['lista de cartões', 899],
    ['tabela', 1200],
  ])('sem a flag do gatilho de story (%s)', (_, width) => {
    beforeEach(() => {
      viewport.width = width;
    });
    afterEach(() => {
      viewport.width = 899;
    });

    const row = async (name: string) =>
      (await screen.findByText(name)).closest('tr, .team-card') as HTMLElement;

    it('nenhum gatilho nas linhas de comentário, e o aviso é o de comentário', async () => {
      renderPage();
      const comment = within(await row('Promo de agosto'));
      expect(comment.queryByText(/^trigger\./)).toBeNull();
      expect(screen.getByText('tiebreakHint')).toBeInTheDocument();
      expect(screen.queryByText('tiebreakHintStory')).toBeNull();
      expect(screen.queryByRole('columnheader', { name: 'table.trigger' })).toBeNull();
    });

    it('uma linha de story ainda mostra o próprio gatilho, e só ela', async () => {
      mockGetAutomations.mockResolvedValue([...AUTOMATIONS, AUTOMATION_STORY]);
      renderPage();
      const story = within(await row('Boas-vindas do story'));
      expect(story.getByText('trigger.storyReply')).toBeInTheDocument();
      expect(story.getByText('form.storyTarget.all')).toBeInTheDocument();
      expect(within(await row('Promo de agosto')).queryByText(/^trigger\./)).toBeNull();
      expect(screen.getByText('tiebreakHintStory')).toBeInTheDocument();
    });
  });

  describe('contatos e exclusão com e sem stories', () => {
    it('sem a flag e sem story, Contatos não mostra a origem', async () => {
      renderPage('/automacoes?aba=contatos');
      expect(await screen.findByTestId('contacts-tab')).toHaveAttribute(
        'data-show-origin',
        'false',
      );
    });

    it('com a flag, Contatos mostra a origem', async () => {
      entitlementsMock.mockReturnValue({
        isLoading: false,
        hasFeature: () => true,
        features: { feature_instagram_story_automation: true },
      });
      renderPage('/automacoes?aba=contatos');
      expect(await screen.findByTestId('contacts-tab')).toHaveAttribute('data-show-origin', 'true');
    });

    it('sem a flag mas com uma automação de story, Contatos mostra a origem', async () => {
      mockGetAutomations.mockResolvedValue([...AUTOMATIONS, AUTOMATION_STORY]);
      renderPage('/automacoes?aba=contatos');
      await waitFor(() =>
        expect(screen.getByTestId('contacts-tab')).toHaveAttribute('data-show-origin', 'true'),
      );
    });

    it('excluir um story usa o texto que não fala só de comentários', async () => {
      mockGetAutomations.mockResolvedValue([AUTOMATION_STORY]);
      renderPage();
      fireEvent.keyDown(
        await screen.findByRole('button', { name: 'rowActions:{"name":"Boas-vindas do story"}' }),
        { key: 'Enter' },
      );
      fireEvent.click(await screen.findByText('delete'));
      expect(await screen.findByText('deleteDescriptionStory')).toBeInTheDocument();
      expect(screen.queryByText('deleteDescription')).toBeNull();
    });
  });
});

describe('AutomacoesPage in the Vidro toolbar', () => {
  function renderInHarness(vidroShell: boolean) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/automacoes']}>
          <VidroToolbarHarness vidroShell={vidroShell}>
            <AutomacoesPage />
          </VidroToolbarHarness>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    hasFeatureMock.mockReturnValue(true);
    mockGetAutomations.mockResolvedValue(AUTOMATIONS);
    mockGetClientes.mockResolvedValue(CLIENTES);
    mockGetSends.mockResolvedValue(SENDS);
    entitlementsMock.mockReturnValue({ isLoading: false, hasFeature: () => true });
    mockHasReadyAccount.mockResolvedValue(false);
    mockGetContactCounts.mockResolvedValue([]);
    mockCountContacts.mockResolvedValue(0);
    setAuth();
  });

  it('puts the title and the tour-tagged primary action in the toolbar, once', async () => {
    renderInHarness(true);

    const h1s = await screen.findAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0].closest('.vidro-toolbar')).not.toBeNull();
    expect(h1s[0]).toHaveTextContent('title');
    expect(screen.getAllByRole('button', { name: /newAutomation/ })).toHaveLength(1);
    expect(document.querySelectorAll('[data-tour="nova-automacao"]')).toHaveLength(1);
    expect(document.querySelector('.vidro-toolbar [data-tour="nova-automacao"]')).not.toBeNull();
    // The hint and the tabs stay in the content.
    expect(screen.getByText('tiebreakHint').closest('.vidro-toolbar')).toBeNull();
    expect(screen.getByRole('tab', { name: 'contacts.tabAutomations' })).toBeInTheDocument();
  });

  it('keeps the in-page header when the Vidro shell is off', async () => {
    renderInHarness(false);

    const h1s = await screen.findAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0].closest('.header')).not.toBeNull();
    expect(document.querySelector('.vidro-toolbar')).toBeNull();
    expect(screen.getAllByRole('button', { name: /newAutomation/ })).toHaveLength(1);
    expect(document.querySelectorAll('[data-tour="nova-automacao"]')).toHaveLength(1);
  });

  it('registers nothing on the upgrade screen (flag off, no automations)', async () => {
    entitlementsMock.mockReturnValue({
      isLoading: false,
      hasFeature: (f: string) => f !== 'feature_instagram_automation',
    });
    mockGetAutomations.mockResolvedValue([]);
    renderInHarness(true);

    expect(await screen.findByTestId('upgrade-locked-screen')).toBeInTheDocument();
    expect(document.querySelector('.vidro-toolbar h1')).toBeNull();
    expect(document.querySelector('[data-tour="nova-automacao"]')).toBeNull();
  });
});
