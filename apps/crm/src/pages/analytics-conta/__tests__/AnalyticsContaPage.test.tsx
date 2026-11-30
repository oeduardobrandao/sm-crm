import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import i18n from 'i18next';
import ptComments from '../../../../../../packages/i18n/locales/pt/analyticsComments.json';
import enComments from '../../../../../../packages/i18n/locales/en/analyticsComments.json';

i18n.addResourceBundle('pt', 'analyticsComments', ptComments, true, true);
i18n.addResourceBundle('en', 'analyticsComments', enComments, true, true);

const {
  paramsState,
  navigateMock,
  queryClientMock,
  queryState,
  toastSuccessMock,
  toastErrorMock,
  accountAIMock,
  chartCalls,
  deleteReportDocMock,
} = vi.hoisted(() => {
  const queryState: Record<
    string,
    {
      data?: unknown;
      isLoading?: boolean;
      error?: unknown;
      isSuccess?: boolean;
      isFetching?: boolean;
      isPlaceholderData?: boolean;
    }
  > = {};
  const chartCalls: Array<unknown[]> = [];

  class ChartMock {
    static register = vi.fn();
    destroy = vi.fn();
    constructor(...args: unknown[]) {
      chartCalls.push(args);
    }
  }

  return {
    paramsState: { id: '42' },
    navigateMock: vi.fn(),
    queryClientMock: { invalidateQueries: vi.fn(), fetchQuery: vi.fn(), cancelQueries: vi.fn() },
    queryState,
    toastSuccessMock: vi.fn(),
    toastErrorMock: vi.fn(),
    accountAIMock: vi.fn(),
    chartCalls,
    ChartMock,
    deleteReportDocMock: vi.fn(),
  };
});

// These tests assert the desktop layout; jsdom's matchMedia matches nothing, which would
// render the phone branch (below 768px). The phone layout has its own suite.
vi.mock('@/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigateMock,
  useParams: () => paramsState,
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn((options: { queryKey: unknown[] }) => {
    const key = String(options.queryKey[0]);
    const state = queryState[key];
    if (!state) return { data: undefined, isLoading: false, error: undefined };
    // A query with data has settled unless a test says it is still fetching.
    return {
      ...state,
      isSuccess: state.isSuccess ?? state.data !== undefined,
      isFetching: state.isFetching ?? false,
    };
  }),
  useQueryClient: () => queryClientMock,
}));

vi.mock('chart.js', () => {
  class ChartMock {
    static register = vi.fn();
    destroy = vi.fn();
    constructor(...args: unknown[]) {
      chartCalls.push(args);
    }
  }

  return { Chart: ChartMock, registerables: [] };
});

vi.mock('sonner', () => ({
  toast: {
    success: toastSuccessMock,
    error: toastErrorMock,
  },
}));

vi.mock('../../../store', () => ({
  getClientes: vi.fn(),
  getCurrentWorkspace: vi.fn(),
}));

vi.mock('../../../services/instagram', () => ({
  getInstagramSummary: vi.fn(),
  syncInstagramData: vi.fn(),
}));

vi.mock('../../../services/analytics', () => ({
  getAnalyticsOverview: vi.fn(),
  getAccountMetrics: vi.fn(),
  makeDelta: (current: number, previous: number) => ({
    current,
    previous,
    delta: current - previous,
    deltaPercent:
      previous !== 0 ? ((current - previous) / Math.abs(previous)) * 100 : current > 0 ? 100 : 0,
    direction: current > previous ? 'up' : current < previous ? 'down' : ('stable' as const),
  }),
  getPostsAnalytics: vi.fn(),
  getFollowerHistory: vi.fn(),
  getAudienceDemographics: vi.fn(),
  getBestPostingTimes: vi.fn(),
  getTags: vi.fn(),
  createTag: vi.fn(),
  deleteTag: vi.fn(),
  assignTagToPost: vi.fn(),
  removeTagFromPost: vi.fn(),
  getClientReports: vi.fn(),
  getAccountAIAnalysis: accountAIMock,
  upsertManualFollowerCount: vi.fn(),
  getClientRateBaseline: vi.fn(),
  getAccountHealth: vi.fn(),
  getPostAnalyticsById: vi.fn(),
}));

// The card has its own suite; here only where the page mounts it and what "Ver o post" does.
vi.mock('../health/AccountHealthCard', () => ({
  AccountHealthCard: ({
    health,
    layout = 'desktop',
    onOpenPost,
  }: {
    health: { bestPost: { id: string } | null } | null | undefined;
    layout?: string;
    onOpenPost: (postId: string) => void;
  }) =>
    health ? (
      <section aria-label="Seu Instagram está indo bem?" data-layout={layout}>
        {health.bestPost && (
          <button type="button" onClick={() => onOpenPost(health.bestPost!.id)}>
            Ver o post
          </button>
        )}
      </section>
    ) : null,
}));

// The dialog has its own suite; here we only care whether the page opens it.
vi.mock('../reports/NewReportDialog', () => ({
  NewReportDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="Novo relatório" /> : null,
}));

vi.mock('../../../services/reportDocs', () => ({
  listReportDocs: vi.fn(),
  deleteReportDoc: deleteReportDocMock,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    type = 'button',
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type={type} {...props}>
      {children}
    </button>
  ),
}));

vi.mock('@/components/ui/input', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock('@/components/ui/label', () => ({
  Label: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
}));

vi.mock('@/components/ui/spinner', () => ({
  Spinner: ({ size }: { size?: string }) => (
    <div data-testid={`spinner-${size ?? 'md'}`}>Spinner</div>
  ),
}));

vi.mock('@/components/ui/dialog', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');

  interface DialogContextValue {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
  }

  const DialogContext = ReactModule.createContext<DialogContextValue>({ open: false });

  function Dialog({
    open = false,
    onOpenChange,
    children,
  }: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    children: React.ReactNode;
  }) {
    return (
      <DialogContext.Provider value={{ open, onOpenChange }}>
        <div>{children}</div>
      </DialogContext.Provider>
    );
  }

  function DialogContent({ children }: { children: React.ReactNode }) {
    const { open, onOpenChange } = ReactModule.useContext(DialogContext);
    return open ? (
      <div role="dialog">
        {children}
        <button type="button" onClick={() => onOpenChange?.(false)}>
          mock-fechar-dialog
        </button>
      </div>
    ) : null;
  }

  function DialogHeader({ children }: { children: React.ReactNode }) {
    return <div>{children}</div>;
  }

  function DialogFooter({ children }: { children: React.ReactNode }) {
    return <div>{children}</div>;
  }

  function DialogTitle({ children }: { children: React.ReactNode }) {
    return <h2>{children}</h2>;
  }

  return {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogFooter,
    DialogTitle,
  };
});

vi.mock('@/components/ui/sheet', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');

  interface SheetContextValue {
    open: boolean;
  }

  const SheetContext = ReactModule.createContext<SheetContextValue>({ open: false });

  function Sheet({
    open = false,
    children,
  }: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    children: React.ReactNode;
  }) {
    return (
      <SheetContext.Provider value={{ open }}>
        <div>{children}</div>
      </SheetContext.Provider>
    );
  }

  function SheetContent({
    children,
    className,
    overlayClassName,
  }: {
    children: React.ReactNode;
    className?: string;
    overlayClassName?: string;
  }) {
    const { open } = ReactModule.useContext(SheetContext);
    return open ? (
      <aside className={className} data-overlay-class={overlayClassName}>
        {children}
      </aside>
    ) : null;
  }

  function SheetHeader({ children }: { children: React.ReactNode }) {
    return <div>{children}</div>;
  }

  function SheetTitle({ children }: { children: React.ReactNode }) {
    return <h2>{children}</h2>;
  }

  function SheetDescription({ children }: { children: React.ReactNode }) {
    return <p>{children}</p>;
  }

  return {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetDescription,
  };
});

// Its own suite covers the panel; here only whether the metrics dialog mounts it.
vi.mock('../comments/PostCommentsPanel', () => ({
  PostCommentsPanel: ({ clientId, post }: { clientId: number; post: { id: string } }) => (
    <div data-testid="post-comments-panel">{`painel ${clientId}/${post.id}`}</div>
  ),
}));

import { InstagramAnalyticsTab } from '../AnalyticsContaPage';
import {
  getAccountAIAnalysis,
  getAccountMetrics,
  getClientReports,
  getTags,
  getBestPostingTimes,
  getAudienceDemographics,
  getFollowerHistory,
  getPostsAnalytics,
  getAnalyticsOverview,
  getClientRateBaseline,
  getPostAnalyticsById,
} from '../../../services/analytics';
import { getClientes, getCurrentWorkspace } from '../../../store';
import { getInstagramSummary, syncInstagramData } from '../../../services/instagram';
import { VidroToolbarHarness } from '@/test/vidroToolbar';

const mockedGetClientes = vi.mocked(getClientes);
const mockedGetInstagramSummary = vi.mocked(getInstagramSummary);
const mockedSyncInstagramData = vi.mocked(syncInstagramData);
const mockedGetAnalyticsOverview = vi.mocked(getAnalyticsOverview);
const mockedGetAccountMetrics = vi.mocked(getAccountMetrics);
const mockedGetPostsAnalytics = vi.mocked(getPostsAnalytics);
const mockedGetFollowerHistory = vi.mocked(getFollowerHistory);
const mockedGetTags = vi.mocked(getTags);
const mockedGetClientReports = vi.mocked(getClientReports);
const mockedGetAudienceDemographics = vi.mocked(getAudienceDemographics);
const mockedGetBestPostingTimes = vi.mocked(getBestPostingTimes);
const mockedGetCurrentWorkspace = vi.mocked(getCurrentWorkspace);
const mockedGetAccountAIAnalysis = vi.mocked(getAccountAIAnalysis);
const mockedGetClientRateBaseline = vi.mocked(getClientRateBaseline);
const mockedGetPostAnalyticsById = vi.mocked(getPostAnalyticsById);

function resetQueryState() {
  for (const key of Object.keys(queryState)) delete queryState[key];
}

/**
 * The Instagram tab as the client shell mounts it (AnalyticsClientShell owns the client
 * lookup, header and tabs; its own suite covers them).
 */
function AnalyticsContaPage() {
  const clientes = (queryState.clientes?.data as Array<{ id: number }> | undefined) ?? [];
  const cliente = clientes.find((c) => c.id === 42) ?? { id: 42, nome: 'Clinica Aurora' };
  return <InstagramAnalyticsTab clientId={42} cliente={cliente} />;
}

function seedCommonAnalyticsData() {
  const client = { id: 42, nome: 'Clinica Aurora' };
  const account = {
    username: 'clinicaaurora',
    profile_picture_url: 'https://example.com/avatar.jpg',
  };

  queryState.clientes = { data: [client] };
  queryState['client-rate-baseline'] = { data: undefined };
  queryState['ig-summary'] = { data: { account } };
  queryState['account-metrics'] = {
    data: {
      period: { start: '2026-03-19', end: '2026-04-18', effectiveEnd: '2026-04-18' },
      current: {
        reach: 4567,
        views: 45678,
        saves: 120,
        accounts_engaged: 98,
        profile_views: 60,
        website_clicks: 17,
        follows_and_unfollows: { follows: 20, unfollows: 5, net: 15 },
        followers: { start: 1094, end: 1234, delta: 140 },
      },
      previous: {
        reach: 4800,
        views: 40000,
        saves: 100,
        accounts_engaged: 90,
        profile_views: 55,
        website_clicks: 17,
        follows_and_unfollows: { follows: 18, unfollows: 6, net: 12 },
        followers: { start: 970, end: 1094, delta: 124 },
      },
      source: { reach: 'live', views: 'live' },
    },
    isLoading: false,
  };
  queryState['analytics-overview'] = {
    data: {
      fromCache: false,
      fetchedAt: '2026-04-18T12:00:00Z',
      data: {
        followerCount: 1234,
        followers: { direction: 'up', deltaPercent: 12.5, current: 140, previous: 124 },
        engagement: { direction: 'up', deltaPercent: 3.2, current: 12.34, previous: 11.9 },
        reach: { direction: 'down', deltaPercent: -4.1, current: 4567, previous: 4800 },
        websiteClicks: { direction: 'flat', deltaPercent: 0, current: 17, previous: 17 },
        savesRate: { direction: 'up', deltaPercent: 2.2, current: 6.78, previous: 6.1 },
        postsPublished: { direction: 'up', deltaPercent: 25, current: 8, previous: 6 },
      },
    },
  };
  const posts = [
    {
      id: 'post-1',
      posted_at: '2026-04-15T12:00:00Z',
      media_type: 'VIDEO',
      reach: 2500,
      impressions: 4000,
      views: 4000,
      engagement_rate: 7.2,
      likes: 320,
      saved: 48,
      saves_rate: 12.4,
      comments: 12,
      shares: 5,
      caption: 'Post em reels com alta performance',
      thumbnail_url: 'https://example.com/1.jpg',
      permalink: 'https://instagram.com/p/1',
      tags: [{ id: 1, tag_name: 'Educação', color: '#3ecf8e' }],
    },
    {
      id: 'post-2',
      posted_at: '2026-04-12T12:00:00Z',
      media_type: 'IMAGE',
      reach: 3000,
      impressions: 2100,
      views: 2100,
      engagement_rate: 4.6,
      likes: 180,
      saved: 36,
      saves_rate: 8.9,
      comments: 8,
      shares: 3,
      caption: 'Conteúdo institucional',
      thumbnail_url: 'https://example.com/2.jpg',
      permalink: 'https://instagram.com/p/2',
      tags: [{ id: 2, tag_name: 'Institucional', color: '#f5a342' }],
    },
  ];
  queryState['analytics-posts'] = {
    data: { posts },
  };
  queryState['analytics-history'] = {
    data: {
      history: [
        { date: '2026-04-16T00:00:00Z', follower_count: 1200 },
        { date: '2026-04-17T00:00:00Z', follower_count: 1234 },
      ],
      postDates: [{ date: '2026-04-15T00:00:00Z' }],
    },
  };
  queryState['analytics-tags'] = {
    data: [
      { id: 1, tag_name: 'Educação', color: '#3ecf8e' },
      { id: 2, tag_name: 'Institucional', color: '#f5a342' },
    ],
  };
  queryState['analytics-reports'] = {
    data: [
      {
        id: 10,
        report_month: '2026-04',
        generated_at: '2026-04-17T09:00:00Z',
        status: 'ready',
        report_url: 'https://example.com/report.pdf',
      },
    ],
  };
  queryState['analytics-demo'] = {
    data: {
      data: {
        gender_split: { male: 41, female: 59 },
        age_gender: [
          { age_range: '18-24', male: 12, female: 18 },
          { age_range: '25-34', male: 20, female: 26 },
        ],
        cities: [
          { name: 'Fortaleza', count: 310 },
          { name: 'Recife', count: 180 },
        ],
        countries: [{ code: 'BR', count: 500 }],
      },
    },
  };
  queryState['analytics-times'] = {
    data: {
      data: {
        totalPosts: 4,
        labels_days: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
        labels_hours: ['00h', '03h', '06h', '09h', '12h', '15h', '18h', '21h'],
        heatmap: [
          [0, 0, 1, 2, 0, 0, 3, 1],
          [1, 2, 0, 4, 0, 0, 1, 0],
          [0, 1, 0, 2, 4, 0, 0, 1],
          [0, 0, 3, 5, 2, 1, 0, 0],
          [0, 1, 0, 0, 3, 4, 0, 0],
          [0, 0, 2, 0, 1, 3, 4, 0],
          [1, 0, 0, 0, 2, 0, 3, 5],
        ],
        counts: [
          [0, 0, 1, 1, 0, 0, 2, 1],
          [1, 1, 0, 1, 0, 0, 1, 0],
          [0, 1, 0, 1, 1, 0, 0, 1],
          [0, 0, 1, 2, 1, 1, 0, 0],
          [0, 1, 0, 0, 1, 1, 0, 0],
          [0, 0, 1, 0, 1, 1, 1, 0],
          [1, 0, 0, 0, 1, 0, 1, 1],
        ],
        topSlots: [],
      },
    },
  };
  return { client, account, posts };
}

beforeEach(() => {
  resetQueryState();
  navigateMock.mockReset();
  toastSuccessMock.mockReset();
  toastErrorMock.mockReset();
  accountAIMock.mockReset();
  queryClientMock.invalidateQueries.mockReset();
  queryClientMock.fetchQuery.mockReset();
  queryClientMock.cancelQueries.mockReset();
  queryClientMock.cancelQueries.mockResolvedValue(undefined);
  deleteReportDocMock.mockReset();
  mockedGetClientes.mockReset();
  mockedGetInstagramSummary.mockReset();
  mockedSyncInstagramData.mockReset();
  mockedGetAccountMetrics.mockReset();
  mockedGetAnalyticsOverview.mockReset();
  mockedGetPostsAnalytics.mockReset();
  mockedGetFollowerHistory.mockReset();
  mockedGetTags.mockReset();
  mockedGetClientReports.mockReset();
  mockedGetAudienceDemographics.mockReset();
  mockedGetBestPostingTimes.mockReset();
  mockedGetCurrentWorkspace.mockReset();
  mockedGetAccountAIAnalysis.mockReset();
  mockedGetClientRateBaseline.mockReset();
  mockedGetPostAnalyticsById.mockReset();
  mockedGetPostAnalyticsById.mockResolvedValue(null);
  chartCalls.length = 0;

  mockedGetClientes.mockResolvedValue([{ id: 42, nome: 'Clinica Aurora' }]);
  mockedGetInstagramSummary.mockResolvedValue({
    account: { username: 'clinicaaurora', profile_picture_url: 'https://example.com/avatar.jpg' },
  });
  mockedSyncInstagramData.mockResolvedValue(undefined);
  mockedGetAnalyticsOverview.mockResolvedValue({ data: {} });
  mockedGetPostsAnalytics.mockResolvedValue({ posts: [] });
  mockedGetFollowerHistory.mockResolvedValue({ history: [], postDates: [] });
  mockedGetTags.mockResolvedValue([]);
  mockedGetClientReports.mockResolvedValue([]);
  mockedGetAudienceDemographics.mockResolvedValue({ data: null });
  mockedGetBestPostingTimes.mockResolvedValue({ data: null });
  mockedGetCurrentWorkspace.mockResolvedValue({ name: 'Workspace', logo_url: '' });
  mockedGetAccountAIAnalysis.mockResolvedValue({
    analysis: {},
    generatedAt: '2026-04-18T12:00:00Z',
  });
  mockedGetClientRateBaseline.mockResolvedValue({
    sampleSize: 0,
    dists: { overall: {}, byFormat: {} },
    baseline: { sample_size: 0, weights: {}, weights_note: '', overall: {}, by_format: {} },
  });
});

describe('AnalyticsContaPage', () => {
  it('shows a loading skeleton while the initial queries are pending', () => {
    queryState['ig-summary'] = { isLoading: true };

    render(<AnalyticsContaPage />);

    expect(screen.getByTestId('crm-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('spinner-lg')).toBeNull();
  });

  it('renders the Visualizações card first, before Seguidores', () => {
    seedCommonAnalyticsData();

    const { container } = render(<AnalyticsContaPage />);

    // jsdom renders the phone branch: StatCardGrid's cards are `.phone-stat-tile` there.
    const labels = Array.from(
      container.querySelectorAll('.kpi-label, .phone-stat-tile__label'),
    ).map((el) => el.textContent);
    expect(labels[0]).toBe('Visualizações');
    expect(labels[1]).toBe('Seguidores');
    const card = container.querySelector('.kpi-card, .phone-stat-tile');
    expect(card?.textContent).toContain((45678).toLocaleString('pt-BR'));
    expect(card?.textContent).toContain('vs período anterior');
  });

  it('omits the views delta when there is no previous period', () => {
    seedCommonAnalyticsData();
    queryState['account-metrics'] = {
      data: {
        period: { start: '2026-03-19', end: '2026-04-18', effectiveEnd: '2026-04-18' },
        current: {
          reach: 4567,
          views: 999999,
          saves: 120,
          accounts_engaged: 98,
          profile_views: 60,
          website_clicks: 17,
          follows_and_unfollows: { follows: 20, unfollows: 5, net: 15 },
          followers: { start: 1094, end: 1234, delta: 140 },
        },
        previous: null,
        source: { reach: 'live', views: 'live' },
      },
      isLoading: false,
    };

    const { container } = render(<AnalyticsContaPage />);

    const card = container.querySelector('.kpi-card, .phone-stat-tile');
    expect(card?.textContent).toContain((999999).toLocaleString('pt-BR'));
    expect(card?.textContent).not.toContain('vs período anterior');
  });

  it('shows the Instagram token recovery state when the summary query fails with TOKEN_EXPIRED', () => {
    queryState.clientes = { data: [{ id: 42, nome: 'Clinica Aurora' }] };
    queryState['ig-summary'] = { error: new Error('TOKEN_EXPIRED') };

    render(<AnalyticsContaPage />);

    expect(screen.getByText('Token do Instagram expirado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reconectar Conta/i }));
    expect(navigateMock).toHaveBeenCalledWith('/clientes/42/redes-sociais');
  });

  it('shows the disconnected state when the Instagram summary is missing', () => {
    queryState.clientes = { data: [{ id: 42, nome: 'Clinica Aurora' }] };
    queryState['ig-summary'] = { data: null };

    render(<AnalyticsContaPage />);

    expect(screen.getByText('Instagram não conectado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ir para o perfil do cliente/i }));
    expect(navigateMock).toHaveBeenCalledWith('/clientes/42/redes-sociais');
  });

  it('renders the main summaries and generates the AI analysis on demand', async () => {
    const { client, account, posts } = seedCommonAnalyticsData();
    mockedGetAccountAIAnalysis.mockResolvedValue({
      analysis: {
        healthScore: {
          score: 82,
          summary: 'Conta saudável e consistente.',
          breakdown: {
            engagement: 'bom',
            audience: 'crescendo',
          },
        },
        performanceMap: {
          topPerformer: 'Reels com taxa de salvamento forte',
          worstPerformer: 'Posts institucionais com baixa retenção',
          contentMix: 'Manter mix com mais reels educativos',
        },
        captionDiagnostic: 'Captações curtas e objetivas estão performando melhor.',
        growthAnalysis: {
          trajectory: 'Crescimento estável nas ultimas semanas.',
          projection: 'Mantendo o ritmo, a conta tende a seguir crescendo.',
        },
        actionPlan: [
          {
            prioridade: 'alta',
            acao: 'Publicar mais reels',
            porque: 'Eles puxam o melhor engajamento.',
          },
        ],
      },
      generatedAt: '2026-04-18T12:00:00Z',
    });

    render(<AnalyticsContaPage />);

    // The client name is the shell's header now; the tab shows the Instagram handle.
    expect(screen.queryByText(client.nome)).toBeNull();
    expect(screen.getByText(`@${account.username}`)).toBeTruthy();
    expect(screen.getByText('Seguidores')).toBeTruthy();
    // The follower chart repeats the current total in its summary row.
    expect(screen.getAllByText('1.234').length).toBeGreaterThan(0);
    expect(screen.getByText('12.34%')).toBeTruthy();
    // Matched by its description: the title also exists as a KPI card label
    expect(screen.getByText(/métrica mais subestimada/)).toBeTruthy();
    expect(screen.getByText('Melhores Posts')).toBeTruthy();
    expect(screen.getByText('Precisam de Atenção')).toBeTruthy();
    expect(posts.map((post) => post.caption)).toEqual([
      'Post em reels com alta performance',
      'Conteúdo institucional',
    ]);
    const bestPostsRegion = screen.getByRole('region', { name: 'Melhores Posts' });
    expect(
      within(bestPostsRegion)
        .getAllByText(/Post em reels com alta performance|Conteúdo institucional/)
        .map((item) => item.textContent),
    ).toEqual(['Post em reels com alta performance', 'Conteúdo institucional']);
    expect(screen.getByText(/Top posts por visualizações/i)).toBeTruthy();
    // The reports card moved to the Relatórios tab (ClientReportsPanel).
    expect(screen.queryByText('Relatórios Gerados')).toBeNull();
    expect(await screen.findByRole('img', { name: /^Seguidores de / })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Gerar Análise IA/i }));

    await waitFor(() => {
      expect(mockedGetAccountAIAnalysis).toHaveBeenCalledWith(42, 30);
    });

    expect(await screen.findByText('82')).toBeTruthy();
    expect(screen.getByText('Conta saudável e consistente.')).toBeTruthy();
    expect(screen.getByText('Publicar mais reels')).toBeTruthy();
  });

  it('renders the Baseline Instagram card and an ig_score badge', () => {
    const q = { p25: 0.01, p50: 0.02, p75: 0.03 };
    const bucket = {
      share_rate: { n: 6, quartiles: q },
      like_rate: { n: 6, quartiles: q },
      save_rate: { n: 6, quartiles: q },
      comment_rate: { n: 6, quartiles: q },
      reach: { n: 6, quartiles: { p25: 50, p50: 100, p75: 150 } },
    };
    seedCommonAnalyticsData();
    queryState['client-rate-baseline'] = {
      data: {
        sampleSize: 6,
        dists: { overall: {}, byFormat: {} },
        baseline: {
          sample_size: 6,
          weights: { share_rate: 0.4, like_rate: 0.3, save_rate: 0.2, comment_rate: 0.1 },
          weights_note:
            "Internal IG-aligned heuristic (shares>likes>saves>comments), not Instagram's published weights.",
          overall: bucket,
          by_format: { VIDEO: bucket },
        },
      },
    };
    queryState['analytics-posts'] = {
      data: {
        posts: [
          {
            id: 'post-1',
            instagram_post_id: 'x',
            caption: '',
            media_type: 'VIDEO',
            permalink: 'https://x',
            posted_at: '2026-06-20T00:00:00Z',
            likes: 10,
            comments: 1,
            reach: 90,
            impressions: 100,
            saved: 2,
            shares: 3,
            thumbnail_url: null,
            engagement_rate: 5,
            saves_rate: 2,
            views: 100,
            unavailable_metrics: [],
            rates: { share_rate: 0.03, like_rate: 0.1, save_rate: 0.02, comment_rate: 0.01 },
            ig_score: 80,
            tags: [],
          },
        ],
      },
    };
    render(<AnalyticsContaPage />);
    expect(screen.getByText('Baseline Instagram')).toBeInTheDocument();
    expect(screen.getByText(/não são os pesos oficiais/)).toBeInTheDocument();
    expect(screen.getByText('IG Score')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
  });

  it('hides the Baseline Instagram card when there is no baseline data', () => {
    seedCommonAnalyticsData();
    queryState['client-rate-baseline'] = { data: undefined };
    render(<AnalyticsContaPage />);
    expect(screen.queryByText('Baseline Instagram')).not.toBeInTheDocument();
  });

  it('shows the "Novos seg." column and the insights in the metrics dialog', () => {
    seedCommonAnalyticsData();
    const base = {
      instagram_post_id: 'x',
      permalink: 'https://instagram.com/p/x',
      likes: 4512,
      comments: 17,
      impressions: 66656,
      views: 66656,
      saved: 630,
      shares: 1502,
      thumbnail_url: null,
      engagement_rate: 18.4,
      saves_rate: 1.7,
      rates: { share_rate: null, like_rate: null, save_rate: null, comment_rate: null },
      ig_score: null,
      tags: [],
    };
    queryState['analytics-posts'] = {
      data: {
        posts: [
          {
            ...base,
            id: 'post-1',
            caption: 'Dá preguiça. Dá medo.',
            media_type: 'CAROUSEL_ALBUM',
            posted_at: '2026-09-23T12:00:00Z',
            reach: 37600,
            profile_visits: 328,
            follows: 75,
            bio_link_clicks: 1,
            follows_per_mil_reach: 1.99,
            unavailable_metrics: [],
          },
          {
            ...base,
            id: 'post-2',
            caption: 'Reel sem dados de ação',
            media_type: 'VIDEO',
            posted_at: '2026-09-19T12:00:00Z',
            reach: 9214,
            profile_visits: null,
            follows: null,
            bio_link_clicks: null,
            follows_per_mil_reach: null,
            unavailable_metrics: ['follows', 'profile_visits', 'bio_link_clicks'],
          },
        ],
      },
    };

    const { container } = render(<AnalyticsContaPage />);
    const table = container.querySelector('#posts-table') as HTMLTableElement;
    expect(within(table).getByText('Novos seg.')).toBeInTheDocument();

    const cells = table.querySelectorAll('td[data-label="Novos seg."]');
    expect(cells[0]).toHaveTextContent('75');
    expect(cells[1]).toHaveTextContent('—');
    expect(cells[1].querySelector('[title]')).toHaveAttribute(
      'title',
      'O Instagram não fornece este dado para Reels',
    );

    fireEvent.click(
      within(table).getByRole('button', { name: 'Ver métricas do post de 23 de set. às 09:00' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Métricas do post')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Engajamento' }));
    const actions = within(dialog).getByRole('region', { name: 'Ações após a visualização' });
    expect(within(actions).getByText('Novos seguidores').nextSibling).toHaveTextContent('75');
    expect(within(dialog).queryByText('Reposts')).not.toBeInTheDocument();
  });

  function seedOneOpenablePost() {
    seedCommonAnalyticsData();
    queryState['analytics-posts'] = {
      data: {
        posts: [
          {
            id: 'post-7',
            instagram_post_id: 'ig-7',
            permalink: 'https://instagram.com/p/7',
            caption: 'Rotina de skincare',
            media_type: 'VIDEO',
            posted_at: '2026-10-28T12:00:00Z',
            likes: 1284,
            comments: 142,
            reach: 18200,
            impressions: 20000,
            views: 20000,
            saved: 10,
            shares: 3,
            profile_visits: 3,
            follows: 2,
            bio_link_clicks: null,
            follows_per_mil_reach: 1,
            thumbnail_url: null,
            engagement_rate: 5,
            saves_rate: 1,
            rates: { share_rate: null, like_rate: null, save_rate: null, comment_rate: null },
            unavailable_metrics: [],
            ig_score: null,
            tags: [],
          },
        ],
      },
    };
  }

  function openFromTable(container: HTMLElement) {
    const table = container.querySelector('#posts-table') as HTMLTableElement;
    fireEvent.click(table.querySelector('tbody tr') as HTMLTableRowElement);
    return screen.getByRole('dialog');
  }

  it('flag desligada: o pop-up não tem aba nem painel de comentários', () => {
    seedOneOpenablePost();
    const { container } = render(<AnalyticsContaPage />);
    const dialog = openFromTable(container);
    expect(within(dialog).getByRole('tab', { name: 'Visão geral' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'Engajamento' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('tab', { name: /Comentários/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('post-comments-panel')).not.toBeInTheDocument();
  });

  it('pop-up tem as abas Visão geral, Engajamento e Comentários com a flag', () => {
    seedOneOpenablePost();
    queryState['workspace-limits'] = {
      data: { plan_name: null, limits: null, features: { feature_instagram_comments_ai: true } },
    };
    const { container } = render(<AnalyticsContaPage />);
    const dialog = openFromTable(container);

    const overview = within(dialog).getByRole('tab', { name: 'Visão geral' });
    const comments = within(dialog).getByRole('tab', { name: 'Comentários · 142' });
    expect(overview).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('region', { name: 'Resumo' })).toBeInTheDocument();
    expect(screen.queryByTestId('post-comments-panel')).not.toBeInTheDocument();

    fireEvent.click(comments);
    expect(comments).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('post-comments-panel')).toHaveTextContent('painel 42/post-7');
    expect(within(dialog).queryByRole('region', { name: 'Resumo' })).not.toBeInTheDocument();
  });

  it('a Melhores Posts card opens the metrics dialog; its Instagram chip links out', () => {
    seedCommonAnalyticsData();
    render(<AnalyticsContaPage />);
    const best = screen.getByRole('region', { name: 'Melhores Posts' });
    const open = within(best).getByRole('button', {
      name: 'Ver métricas: Post em reels com alta performance',
    });
    const card = open.closest('.analytics-post-card') as HTMLElement;
    const link = within(card).getByRole('link', { name: 'Abrir no Instagram' });
    expect(link).toHaveAttribute('href', 'https://instagram.com/p/1');
    expect(link).toHaveAttribute('target', '_blank');

    fireEvent.click(link);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(open);
    expect(within(screen.getByRole('dialog')).getByText('Métricas do post')).toBeInTheDocument();
  });

  it('a "Ver mais" row opens the dialog above the sheet, which steps down a layer meanwhile', () => {
    seedCommonAnalyticsData();
    queryState['analytics-posts'] = {
      data: {
        posts: Array.from({ length: 6 }, (_, index) => ({
          id: `ranked-${index + 1}`,
          instagram_post_id: `ig-${index + 1}`,
          posted_at: `2020-01-0${index + 1}T12:00:00Z`,
          media_type: 'IMAGE',
          reach: 1000 + index,
          impressions: 1400 + index,
          views: 1400 + index,
          engagement_rate: 5,
          likes: 10,
          saved: 1,
          saves_rate: 1,
          comments: 1,
          shares: 1,
          caption: `Post ranqueado ${index + 1}`,
          thumbnail_url: null,
          permalink: `https://instagram.com/p/ranked-${index + 1}`,
          rates: { share_rate: null, like_rate: null, save_rate: null, comment_rate: null },
          unavailable_metrics: [],
          synced_at: null,
          tags: [],
        })),
      },
    };
    render(<AnalyticsContaPage />);
    fireEvent.click(screen.getAllByText('Ver mais')[0]);
    const drawer = screen.getByText('6 de 6 posts de @clinicaaurora').closest('aside')!;
    const open = within(drawer).getByRole('button', { name: 'Ver métricas: Post ranqueado 6' });
    const row = open.parentElement as HTMLElement;
    expect(within(row).getByRole('link', { name: 'Abrir no Instagram' })).toHaveAttribute(
      'href',
      'https://instagram.com/p/ranked-6',
    );

    expect(drawer.className).not.toContain('z-[9005]');
    expect(drawer).not.toHaveAttribute('data-overlay-class');

    fireEvent.click(open);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Métricas do post')).toBeInTheDocument();
    expect(within(dialog).getByText('Post ranqueado 6')).toBeInTheDocument();
    expect(screen.getByText('6 de 6 posts de @clinicaaurora').closest('aside')).toBeInTheDocument();
    // The comment menus and the idea modal portal at the Dialog layer (9010/9011): while a post
    // is open the drawer goes under it, so they stack above the pop-up, not behind it.
    expect(drawer.className).toContain('z-[9005]');
    expect(drawer).toHaveAttribute('data-overlay-class', 'z-[9004]');

    fireEvent.click(within(dialog).getByRole('button', { name: 'mock-fechar-dialog' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(drawer.className).not.toContain('z-[9005]');
    expect(drawer).not.toHaveAttribute('data-overlay-class');
  });

  it('a posts table row opens the dialog; clicking a tag does not', () => {
    seedCommonAnalyticsData();
    const { container, unmount } = render(<AnalyticsContaPage />);
    let table = container.querySelector('#posts-table') as HTMLTableElement;
    fireEvent.click(within(table).getByText('Educação'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const rows = table.querySelectorAll('tbody tr');
    fireEvent.click(rows[1].querySelector('td[data-label="Alcance"]') as HTMLElement);
    expect(
      within(screen.getByRole('dialog')).getByText('Conteúdo institucional'),
    ).toBeInTheDocument();
    unmount();

    const second = render(<AnalyticsContaPage />);
    table = second.container.querySelector('#posts-table') as HTMLTableElement;
    fireEvent.click(
      within(table).getByRole('button', { name: 'Ver métricas do post de 15 de abr. às 09:00' }),
    );
    expect(
      within(screen.getByRole('dialog')).getByText('Post em reels com alta performance'),
    ).toBeInTheDocument();
  });

  it('closes the dialog when the open post leaves a settled list, not while refetching', () => {
    const { posts } = seedCommonAnalyticsData();
    const { container, rerender } = render(<AnalyticsContaPage />);
    openFromTable(container);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // A baseline refetch moves the posts query to a new key. Its placeholderData
    // (keepPostsAcrossBaselineRefresh) keeps the previous posts, so react-query reports them as
    // placeholder data while fetching, never isLoading: no skeleton, and the dialog stays.
    queryState['analytics-posts'] = {
      data: { posts },
      isFetching: true,
      isLoading: false,
      isSuccess: true,
      isPlaceholderData: true,
    };
    rerender(<AnalyticsContaPage />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    queryState['analytics-posts'] = { data: { posts: [] }, isFetching: true };
    rerender(<AnalyticsContaPage />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    queryState['analytics-posts'] = { data: { posts: [] }, isFetching: false };
    rerender(<AnalyticsContaPage />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a post with an empty permalink still opens; no Instagram link', () => {
    const { posts } = seedCommonAnalyticsData();
    queryState['analytics-posts'] = { data: { posts: [{ ...posts[0], permalink: '' }] } };
    render(<AnalyticsContaPage />);
    expect(screen.queryByRole('link', { name: 'Abrir no Instagram' })).not.toBeInTheDocument();
    const best = screen.getByRole('region', { name: 'Melhores Posts' });
    fireEvent.click(
      within(best).getByRole('button', {
        name: 'Ver métricas: Post em reels com alta performance',
      }),
    );
    expect(within(screen.getByRole('dialog')).getByText('Métricas do post')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Abrir no Instagram' })).not.toBeInTheDocument();
  });

  it('opens the reach-ranked posts drawer using only this client account posts', () => {
    seedCommonAnalyticsData();
    queryState['analytics-posts'] = {
      data: {
        posts: Array.from({ length: 6 }, (_, index) => ({
          id: `post-${index + 1}`,
          posted_at: `2020-01-${String(index + 1).padStart(2, '0')}T12:00:00Z`,
          media_type: index % 2 === 0 ? 'VIDEO' : 'IMAGE',
          reach: 1000 + index * 100,
          impressions: 1400 + index * 120,
          views: 1400 + index * 120,
          engagement_rate: 6 - index,
          likes: 100 - index,
          saved: 20 + index,
          saves_rate: 3 + index,
          comments: 8 + index,
          shares: 2 + index,
          caption: `Post ranqueado ${index + 1}`,
          thumbnail_url: `https://example.com/ranked-${index + 1}.jpg`,
          permalink: `https://instagram.com/p/ranked-${index + 1}`,
          tags: [],
        })),
      },
    };

    render(<AnalyticsContaPage />);

    const seeMoreButtons = screen.getAllByText('Ver mais');
    expect(seeMoreButtons.length).toBeGreaterThanOrEqual(2);

    fireEvent.click(seeMoreButtons[0]);

    expect(screen.getByText('Melhores posts')).toBeTruthy();
    expect(screen.getByText('6 de 6 posts de @clinicaaurora')).toBeTruthy();
    const drawer = screen.getByText('6 de 6 posts de @clinicaaurora').closest('aside');
    expect(drawer).toBeTruthy();
    expect(within(drawer!).getAllByText(/Post ranqueado/)[0]).toHaveTextContent('Post ranqueado 6');
  });

  it('sorts the "Ver mais" drawer by Novos seguidores with missing values last', () => {
    seedCommonAnalyticsData();
    const follows = [5, null, 20, null, 1, 8];
    queryState['analytics-posts'] = {
      data: {
        posts: follows.map((f, index) => ({
          id: `post-${index + 1}`,
          posted_at: `2020-01-${String(index + 1).padStart(2, '0')}T12:00:00Z`,
          media_type: 'IMAGE',
          reach: 1000,
          impressions: 1400,
          views: 1400,
          engagement_rate: 5,
          likes: 10,
          saved: 1,
          saves_rate: 1,
          comments: 1,
          shares: 1,
          follows: f,
          caption: `Post ranqueado ${index + 1}`,
          thumbnail_url: `https://example.com/ranked-${index + 1}.jpg`,
          permalink: `https://instagram.com/p/ranked-${index + 1}`,
          unavailable_metrics: [],
          tags: [],
        })),
      },
    };

    render(<AnalyticsContaPage />);
    fireEvent.click(screen.getAllByText('Ver mais')[0]);
    const drawer = screen.getByText('6 de 6 posts de @clinicaaurora').closest('aside')!;
    fireEvent.change(within(drawer).getByLabelText('Ordenar posts'), {
      target: { value: 'follows' },
    });

    const order = within(drawer)
      .getAllByText(/Post ranqueado/)
      .map((el) => el.textContent);
    expect(order.slice(0, 4)).toEqual([
      'Post ranqueado 3',
      'Post ranqueado 6',
      'Post ranqueado 1',
      'Post ranqueado 5',
    ]);
    expect(order.slice(4).sort()).toEqual(['Post ranqueado 2', 'Post ranqueado 4']);
  });

  it('shows the followers chip on ranked cards only when the value exists', () => {
    seedCommonAnalyticsData();
    queryState['analytics-posts'] = {
      data: {
        posts: [75, null].map((f, index) => ({
          id: `post-${index + 1}`,
          posted_at: `2020-01-0${index + 1}T12:00:00Z`,
          media_type: 'IMAGE',
          reach: 1000,
          impressions: 1400,
          views: 1400,
          engagement_rate: 5,
          likes: 10,
          saved: 1,
          saves_rate: 1,
          comments: 1,
          shares: 1,
          follows: f,
          caption: `Chip ${index + 1}`,
          thumbnail_url: null,
          permalink: `https://instagram.com/p/chip-${index + 1}`,
          unavailable_metrics: [],
          tags: [],
        })),
      },
    };

    render(<AnalyticsContaPage />);
    const chips = screen.getAllByTitle('Novos seguidores');
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) expect(chip).toHaveTextContent('75');
  });

  it('Gerar Relatório (header) opens the interactive report dialog', () => {
    seedCommonAnalyticsData();
    render(<AnalyticsContaPage />);

    expect(screen.queryByRole('dialog', { name: 'Novo relatório' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Relatório' }));
    expect(screen.getByRole('dialog', { name: 'Novo relatório' })).toBeTruthy();
  });

  it('Sincronizar Dados: after a successful sync, bypasses the account-metrics cache via fetchQuery({refresh:true})', async () => {
    seedCommonAnalyticsData();
    mockedGetAccountMetrics.mockResolvedValue({
      period: { start: '2026-03-19', end: '2026-04-18', effectiveEnd: '2026-04-18' },
      current: {
        reach: 1,
        views: 1,
        saves: 1,
        accounts_engaged: 1,
        profile_views: 1,
        website_clicks: 1,
        follows_and_unfollows: null,
        followers: null,
      },
      previous: null,
      source: {},
    });

    render(<AnalyticsContaPage />);
    fireEvent.click(screen.getByTitle('Sincronizar Dados'));

    await waitFor(() =>
      expect(toastSuccessMock).toHaveBeenCalledWith('Dados sincronizados com sucesso!'),
    );

    expect(mockedSyncInstagramData).toHaveBeenCalledWith(42);
    expect(queryClientMock.fetchQuery).toHaveBeenCalledTimes(1);
    const call = queryClientMock.fetchQuery.mock.calls[0][0] as {
      queryKey: unknown[];
      queryFn: () => unknown;
      staleTime?: number;
    };
    expect(call.queryKey[0]).toBe('account-metrics');
    expect(call.queryKey[1]).toBe(42);

    // cancelQueries MUST run on the SAME key, and BEFORE fetchQuery: if the
    // page's own initial useQuery for this key is still in flight when
    // "Sincronizar" is clicked, fetchQuery would dedupe onto that in-flight
    // (non-refresh) request instead of firing its own refresh:true one --
    // same stale-data bug as the missing staleTime override, one layer down.
    expect(queryClientMock.cancelQueries).toHaveBeenCalledTimes(1);
    const cancelCall = queryClientMock.cancelQueries.mock.calls[0][0] as { queryKey: unknown[] };
    expect(cancelCall.queryKey).toEqual(call.queryKey);
    expect(queryClientMock.cancelQueries.mock.invocationCallOrder[0]).toBeLessThan(
      queryClientMock.fetchQuery.mock.invocationCallOrder[0],
    );

    // MUST be 0: the app's global QueryClient default is staleTime: 30_000
    // (App.tsx). fetchQuery only invokes queryFn when the cached entry is
    // stale by that threshold, so without this override a "Sincronizar"
    // click within 30s of the page mounting (or a previous fetch) would
    // silently resolve from cache and skip the refresh=1 request entirely --
    // this mock doesn't enforce staleTime itself, so this assertion is what
    // actually guards against that regression.
    expect(call.staleTime).toBe(0);

    // A plain invalidateQueries would refetch through the ORIGINAL (non-refresh)
    // queryFn and just hit the 6h server cache again -- the fix's whole point is
    // that the account-metrics refetch after a sync goes through THIS queryFn,
    // which forwards refresh:true to bypass that cache.
    call.queryFn();
    expect(mockedGetAccountMetrics).toHaveBeenCalledWith(
      42,
      expect.any(String),
      expect.any(String),
      { refresh: true },
    );

    // Every other affected query still gets a plain invalidation.
    expect(queryClientMock.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['analytics-overview', 42],
    });
    expect(queryClientMock.invalidateQueries).not.toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: expect.arrayContaining(['account-metrics']) }),
    );
  });

  it('Sincronizar Dados: sync failure shows a toast and never calls fetchQuery', async () => {
    seedCommonAnalyticsData();
    mockedSyncInstagramData.mockRejectedValue(new Error('Falha de rede'));

    render(<AnalyticsContaPage />);
    fireEvent.click(screen.getByTitle('Sincronizar Dados'));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('Erro na sincronização: Falha de rede'),
    );
    expect(queryClientMock.cancelQueries).not.toHaveBeenCalled();
    expect(queryClientMock.fetchQuery).not.toHaveBeenCalled();
  });

  it('orders the stories table by most recent first and sorts by a clicked column', () => {
    seedCommonAnalyticsData();
    const story = (id: string, posted_at: string, reach: number) => ({
      instagram_media_id: id,
      media_type: 'IMAGE',
      thumbnail_url: null,
      posted_at,
      reach,
      impressions: reach + 100,
      replies: 0,
      taps_forward: 0,
      taps_back: 0,
      exits: 0,
      shares: 0,
      retention_rate: 0.9,
      skip_rate: 0,
      back_rate: 0,
    });
    const kpis = {
      stories_count: 3,
      total_reach: 0,
      avg_retention_rate: 0.9,
      total_replies: 0,
    };
    // The API returns stories ranked by reach.
    queryState['stories-analytics'] = {
      data: {
        stories: [
          story('a', '2026-10-07T12:00:00Z', 732),
          story('b', '2026-10-28T12:00:00Z', 640),
          story('c', '2026-10-16T12:00:00Z', 600),
        ],
        kpis: { current: kpis, previous: null },
      },
    };

    render(<AnalyticsContaPage />);

    const table = screen.getByText('Detalhamento por story').parentElement!.querySelector('table')!;
    const reachColumn = () =>
      Array.from(table.querySelectorAll('tbody tr')).map((tr) => tr.children[1].textContent);

    // Collapsed: only the 7 days ending at the newest story (Oct 28).
    expect(reachColumn()).toEqual(['640']);
    const showMore = screen.getByRole('button', { name: /Ver mais 2 stories anteriores/ });
    expect(showMore.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(showMore);

    expect(reachColumn()).toEqual(['640', '600', '732']);
    const dateHeader = within(table).getByRole('button', { name: /Data/ });
    expect(dateHeader.textContent).toBe('Data ↓');

    const reachHeader = within(table).getByRole('button', { name: /Alcance/ });
    fireEvent.click(reachHeader);
    expect(reachColumn()).toEqual(['732', '640', '600']);
    expect(reachHeader.closest('th')!.getAttribute('aria-sort')).toBe('descending');

    fireEvent.click(reachHeader);
    expect(reachColumn()).toEqual(['600', '640', '732']);
    expect(reachHeader.textContent).toBe('Alcance ↑');

    // Collapsing keeps the chosen sort and goes back to the last 7 days.
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar só os últimos 7 dias' }));
    expect(reachColumn()).toEqual(['640']);
  });
});

describe('AnalyticsContaPage: Seu Instagram está indo bem?', () => {
  const HEALTH_NAME = 'Seu Instagram está indo bem?';
  const healthWithBest = (id: string) => ({ bestPost: { id, ratio: 1.43 } });

  it('mounts the health card right before the KPI grid', () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-1') };
    const { container } = render(<AnalyticsContaPage />);

    const card = screen.getByRole('region', { name: HEALTH_NAME });
    expect(card).toHaveAttribute('data-layout', 'desktop');
    const firstKpi = container.querySelector('.kpi-card, .phone-stat-tile') as HTMLElement;
    expect(card.compareDocumentPosition(firstKpi) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a failed health query hides the card and leaves the page intact', () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: undefined, error: new Error('rpc failed') };
    const { container } = render(<AnalyticsContaPage />);

    expect(screen.queryByRole('region', { name: HEALTH_NAME })).toBeNull();
    expect(container.querySelector('.kpi-card, .phone-stat-tile')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Melhores Posts' })).toBeInTheDocument();
  });

  it('a failed refetch keeps the card already shown', () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = {
      data: healthWithBest('post-1'),
      error: new Error('rpc failed'),
    };
    render(<AnalyticsContaPage />);

    expect(screen.getByRole('region', { name: HEALTH_NAME })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver o post' })).toBeInTheDocument();
  });

  it('"Ver o post" opens a post already in the list without fetching it', () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-1') };
    render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Métricas do post')).toBeInTheDocument();
    expect(mockedGetPostAnalyticsById).not.toHaveBeenCalled();
  });

  it('"Ver o post" fetches a post outside the list by id and keeps the dialog open', async () => {
    const { posts } = seedCommonAnalyticsData();
    const dists = { overall: {}, byFormat: {} };
    queryState['client-rate-baseline'] = {
      data: { sampleSize: 0, dists, baseline: { sample_size: 0 } },
    };
    queryState['ig-account-health'] = { data: healthWithBest('post-old') };
    mockedGetPostAnalyticsById.mockResolvedValue({
      ...posts[0],
      id: 'post-old',
      caption: 'Post antigo fora do período',
    } as never);
    const { rerender } = render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    const dialog = await screen.findByRole('dialog');
    // The baseline's distributions go along, so the post gets its IG Score.
    expect(mockedGetPostAnalyticsById).toHaveBeenCalledWith(42, 'post-old', dists);
    expect(within(dialog).getByText('Métricas do post')).toBeInTheDocument();
    expect(within(dialog).getAllByText(/Post antigo fora do período/).length).toBeGreaterThan(0);

    // The settled list never contains it: the dialog must not close itself.
    rerender(<AnalyticsContaPage />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(toastErrorMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByText('mock-fechar-dialog'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"Ver o post" shows a toast when the post no longer exists', async () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-gone') };
    mockedGetPostAnalyticsById.mockResolvedValue(null);
    render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('Não foi possível abrir o post.'),
    );
    expect(mockedGetPostAnalyticsById).toHaveBeenCalledWith(42, 'post-gone', undefined);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a stale by-id fetch that finds nothing shows no toast', async () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-gone') };
    let resolveFetch: (value: unknown) => void = () => {};
    mockedGetPostAnalyticsById.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }) as never,
    );
    render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    const best = screen.getByRole('region', { name: 'Melhores Posts' });
    fireEvent.click(
      within(best).getByRole('button', {
        name: 'Ver métricas: Post em reels com alta performance',
      }),
    );
    await act(async () => {
      resolveFetch(null);
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('"Ver o post" shows a toast when fetching the post fails', async () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-old') };
    mockedGetPostAnalyticsById.mockRejectedValue(new Error('network'));
    render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('Não foi possível abrir o post.'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores a by-id fetch that resolves after another post was opened or the dialog closed', async () => {
    const { posts } = seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-old') };
    let resolveFetch: (value: unknown) => void = () => {};
    mockedGetPostAnalyticsById.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }) as never,
    );
    render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    expect(mockedGetPostAnalyticsById).toHaveBeenCalledWith(42, 'post-old', undefined);

    // Another post opened while the fetch is pending.
    const best = screen.getByRole('region', { name: 'Melhores Posts' });
    fireEvent.click(
      within(best).getByRole('button', {
        name: 'Ver métricas: Post em reels com alta performance',
      }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(/Post antigo fora do período/)).toBeNull();

    // ...and closed again before the stale response lands.
    fireEvent.click(within(dialog).getByText('mock-fechar-dialog'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => {
      resolveFetch({ ...posts[0], id: 'post-old', caption: 'Post antigo fora do período' });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Post antigo fora do período/)).toBeNull();
  });

  it('a stale by-id fetch that fails shows no toast', async () => {
    seedCommonAnalyticsData();
    queryState['ig-account-health'] = { data: healthWithBest('post-old') };
    let rejectFetch: (err: unknown) => void = () => {};
    mockedGetPostAnalyticsById.mockReturnValue(
      new Promise((_, reject) => {
        rejectFetch = reject;
      }) as never,
    );
    render(<AnalyticsContaPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver o post' }));
    const best = screen.getByRole('region', { name: 'Melhores Posts' });
    fireEvent.click(
      within(best).getByRole('button', {
        name: 'Ver métricas: Post em reels com alta performance',
      }),
    );
    await act(async () => {
      rejectFetch(new Error('network'));
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Sincronizar Dados invalidates the health query', async () => {
    seedCommonAnalyticsData();
    render(<AnalyticsContaPage />);
    fireEvent.click(screen.getByTitle('Sincronizar Dados'));

    await waitFor(() =>
      expect(queryClientMock.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ['ig-account-health', 42],
      }),
    );
  });
});

describe('AnalyticsContaPage in the Vidro toolbar', () => {
  // The shell registers the toolbar (client photo, name, back link); the tab never does, so
  // its Instagram-only actions and the handle stay in the page, once.
  it('never registers the toolbar and keeps the handle and actions in the tab, once', () => {
    seedCommonAnalyticsData();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { container } = render(
      <VidroToolbarHarness>
        <AnalyticsContaPage />
      </VidroToolbarHarness>,
    );

    const toolbar = container.querySelector('.vidro-toolbar');
    expect(toolbar?.textContent ?? '').not.toContain('Clinica Aurora');
    expect(screen.queryAllByRole('heading', { level: 1 })).toHaveLength(0);
    const handle = screen.getByRole('link', { name: '@clinicaaurora' });
    expect(handle.closest('.vidro-toolbar')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Gerar Relatório' })).toHaveLength(1);
    expect(screen.getAllByTitle('Sincronizar Dados')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Voltar/ })).toBeNull();
    expect(container.querySelector('.conta-identity')).toBeNull();
    // The period tabs stay in the page content.
    const tabs = screen.getByRole('tab', { name: '7 dias' });
    expect(tabs.closest('.vidro-toolbar')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('keeps the same in-tab actions when the Vidro shell is off', () => {
    seedCommonAnalyticsData();

    const { container } = render(
      <VidroToolbarHarness vidroShell={false}>
        <AnalyticsContaPage />
      </VidroToolbarHarness>,
    );

    expect(screen.queryAllByRole('heading', { level: 1 })).toHaveLength(0);
    expect(container.querySelector('.vidro-toolbar')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Gerar Relatório' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: '@clinicaaurora' })).toBeTruthy();
  });

  it('renders the not-connected state without a header of its own', () => {
    queryState.clientes = { data: [{ id: 42, nome: 'Clinica Aurora' }] };
    queryState['ig-summary'] = { data: null };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { container } = render(
      <VidroToolbarHarness>
        <AnalyticsContaPage />
      </VidroToolbarHarness>,
    );

    expect(screen.getByText('Instagram não conectado')).toBeTruthy();
    expect(screen.queryAllByRole('heading', { level: 1 })).toHaveLength(0);
    expect(container.querySelector('.header')).toBeNull();
    expect(screen.queryByRole('button', { name: /Voltar/ })).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

// Inline-style escapes (spec "Inline-style escapes"): the three inline var(--card-bg) surfaces drop
// their background under the Vidro shell, so cards.css / forms.css paint them; with the shell off
// the inline style stays byte-identical.
describe('AnalyticsContaPage card-bg escapes', () => {
  function seedRankedPosts() {
    seedCommonAnalyticsData();
    queryState['analytics-posts'] = {
      data: {
        posts: Array.from({ length: 6 }, (_, index) => ({
          id: `post-${index + 1}`,
          instagram_post_id: `x${index}`,
          posted_at: `2020-01-0${index + 1}T12:00:00Z`,
          media_type: 'IMAGE',
          reach: 1000 + index,
          impressions: 1400,
          views: 1400,
          engagement_rate: 5,
          likes: 10,
          saved: 1,
          saves_rate: 1,
          comments: 1,
          shares: 1,
          caption: `Post ranqueado ${index + 1}`,
          thumbnail_url: null,
          permalink: `https://instagram.com/p/ranked-${index + 1}`,
          unavailable_metrics: [],
          tags: [],
        })),
      },
    };
  }

  function surfaces(vidroShell: boolean) {
    seedRankedPosts();
    const { container } = render(
      <VidroToolbarHarness vidroShell={vidroShell}>
        <AnalyticsContaPage />
      </VidroToolbarHarness>,
    );
    expect(container.querySelector('#posts-table')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('Ver mais')[0]);
    const drawer = screen.getByText(/de 6 posts de @clinicaaurora/).closest('aside')!;
    const order = within(drawer).getByLabelText('Ordenar posts');
    const format = within(drawer).getByLabelText('Filtrar formato');
    const item = within(drawer)
      .getAllByText(/Post ranqueado/)[0]
      .closest('.ranked-drawer-row') as HTMLElement;
    return { order, format, item };
  }

  const SELECT_TAIL =
    'border: 1px solid var(--border-color); background: var(--card-bg); color: var(--text-main); padding: 0px 0.6rem; font-size: 0.85rem;';

  it('drops the three inline backgrounds under the Vidro shell', () => {
    const { order, format, item } = surfaces(true);
    for (const el of [order, format, item]) {
      expect(el.getAttribute('style'), el.tagName).not.toContain('background');
    }
    expect(order.getAttribute('style')).toBe(
      'height: 36px; border-radius: 8px; border: 1px solid var(--border-color); color: var(--text-main); padding: 0px 0.6rem; font-size: 0.85rem;',
    );
  });

  it('keeps the inline backgrounds byte-identical with the shell off', () => {
    const { order, format, item } = surfaces(false);
    expect(order.getAttribute('style')).toBe(`height: 36px; border-radius: 8px; ${SELECT_TAIL}`);
    expect(format.getAttribute('style')).toBe(`height: 36px; border-radius: 8px; ${SELECT_TAIL}`);
    expect(item.getAttribute('style')).toContain(
      'border: 1px solid var(--border-color); background: var(--card-bg);',
    );
  });
});
