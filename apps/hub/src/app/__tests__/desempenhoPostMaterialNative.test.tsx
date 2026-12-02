import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Guard: in app mode the Post (viewer, note sheets, references sheet, suggestion editor), the
// material request screen, Desempenho and Início's accounts are native (PR 9). Every web-only
// component those screens used to open is replaced by a `web:*` marker; none may appear, and the
// native content must.
const marker = vi.hoisted(() => (name: string) => () => <div data-testid={`web:${name}`} />);

vi.mock('../../components/posts/PostDetailDialog', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/PostDetailDialog')>()),
  PostDetailDialog: marker('PostDetailDialog'),
}));
vi.mock('../../components/PostMediaLightbox', async (orig) => ({
  ...(await orig<typeof import('../../components/PostMediaLightbox')>()),
  PostMediaLightbox: marker('PostMediaLightbox'),
}));
vi.mock('../../components/material/MaterialRequestDialog', async (orig) => ({
  ...(await orig<typeof import('../../components/material/MaterialRequestDialog')>()),
  MaterialRequestDialog: marker('MaterialRequestDialog'),
}));
vi.mock('../../components/dashboard/ConnectedAccounts', async (orig) => ({
  ...(await orig<typeof import('../../components/dashboard/ConnectedAccounts')>()),
  ConnectedAccounts: marker('ConnectedAccounts'),
}));
vi.mock('../../components/dashboard/AccountCard', async (orig) => ({
  ...(await orig<typeof import('../../components/dashboard/AccountCard')>()),
  AccountCard: marker('AccountCard'),
}));
vi.mock('../../components/dashboard/DashboardSection', async (orig) => ({
  ...(await orig<typeof import('../../components/dashboard/DashboardSection')>()),
  DashboardSection: marker('DashboardSection'),
}));
vi.mock('../../components/dashboard/TopPostsRow', async (orig) => ({
  ...(await orig<typeof import('../../components/dashboard/TopPostsRow')>()),
  TopPostsRow: marker('TopPostsRow'),
}));
vi.mock('../../components/dashboard/TopVideosRow', async (orig) => ({
  ...(await orig<typeof import('../../components/dashboard/TopVideosRow')>()),
  TopVideosRow: marker('TopVideosRow'),
}));
vi.mock('../../components/dashboard/PeriodSelector', async (orig) => ({
  ...(await orig<typeof import('../../components/dashboard/PeriodSelector')>()),
  PeriodSelector: marker('PeriodSelector'),
}));
vi.mock('../../components/posts/references/ReferencePicker', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/references/ReferencePicker')>()),
  ReferencePicker: marker('ReferencePicker'),
}));
vi.mock('../../components/posts/references/ReferenceViewer', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/references/ReferenceViewer')>()),
  ReferenceViewer: marker('ReferenceViewer'),
}));
vi.mock('../../components/posts/CorrectionPanel', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/CorrectionPanel')>()),
  CorrectionPanel: marker('CorrectionPanel'),
}));
vi.mock('../../components/posts/mediaNotes/MediaNoteComposer', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/mediaNotes/MediaNoteComposer')>()),
  MediaNoteComposer: marker('MediaNoteComposer'),
}));
vi.mock('../../components/posts/mediaNotes/MediaNotesList', async (orig) => ({
  ...(await orig<typeof import('../../components/posts/mediaNotes/MediaNotesList')>()),
  MediaNotesList: marker('MediaNotesList'),
}));
// The charts are content the app is allowed to render; a plain stand-in keeps jsdom away from
// the chart library. It is not a web marker.
vi.mock('../../components/dashboard/DashboardCharts', () => ({
  default: (props: { platform: string }) => (
    <div data-testid="charts" data-platform={props.platform} />
  ),
}));

vi.mock('@mesaas/app-lifecycle', () => ({
  useUnsavedWork: () => undefined,
  trackUnsavedWork: <T,>(p: T) => p,
}));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../ui/openExternal', () => ({ openInNewTab: vi.fn(), downloadFile: vi.fn() }));
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  fetchPosts: vi.fn(),
  fetchPost: vi.fn(),
  fetchPostHistory: vi.fn(),
  fetchLinhas: vi.fn(),
  fetchAgenda: vi.fn(),
  fetchDashboard: vi.fn(),
}));
vi.mock('../../services/postReferences', async (orig) => ({
  ...(await orig<typeof import('../../services/postReferences')>()),
  fetchPostReferences: vi.fn(),
  uploadPostReference: vi.fn(),
}));
vi.mock('../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../services/materialRequests')>()),
  fetchMaterialRequests: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubMaterial from '../../../../../packages/i18n/locales/pt/hubMaterial.json';
import ptHubPosts from '../../../../../packages/i18n/locales/pt/hubPosts.json';
import {
  fetchAgenda,
  fetchDashboard,
  fetchLinhas,
  fetchPost,
  fetchPostHistory,
  fetchPosts,
} from '../../api';
import { AccountCard } from '../../components/dashboard/AccountCard';
import { ConnectedAccounts } from '../../components/dashboard/ConnectedAccounts';
import { DashboardSection } from '../../components/dashboard/DashboardSection';
import { PeriodSelector } from '../../components/dashboard/PeriodSelector';
import { TopPostsRow } from '../../components/dashboard/TopPostsRow';
import { TopVideosRow } from '../../components/dashboard/TopVideosRow';
import { MaterialRequestDialog } from '../../components/material/MaterialRequestDialog';
import { PostMediaLightbox } from '../../components/PostMediaLightbox';
import { CorrectionPanel } from '../../components/posts/CorrectionPanel';
import { MediaNoteComposer } from '../../components/posts/mediaNotes/MediaNoteComposer';
import { MediaNotesList } from '../../components/posts/mediaNotes/MediaNotesList';
import { PostDetailDialog } from '../../components/posts/PostDetailDialog';
import { ReferencePicker } from '../../components/posts/references/ReferencePicker';
import { ReferenceViewer } from '../../components/posts/references/ReferenceViewer';
import { HubContext } from '../../HubContext';
import { fetchMaterialRequests, type HubMaterialRequest } from '../../services/materialRequests';
import { fetchPostReferences } from '../../services/postReferences';
import type {
  HubAccountSummary,
  HubBootstrap,
  HubDashboardResponse,
  HubMediaNote,
  HubPost,
} from '../../types';
import type { ReferenceItem } from '../../types/postReferences';
import { resetAppSessionForTests, setAppSession } from '../appSession';
import { AprovacoesAppPage } from '../pages/AprovacoesAppPage';
import { DesempenhoAppPage } from '../pages/DesempenhoAppPage';
import { InicioPage } from '../pages/InicioPage';
import { PostAppPage } from '../pages/PostAppPage';
import { AppChromeProvider } from '../ui/AppChromeContext';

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
    media: [image(101), image(102)],
    cover_media: null,
    platform: 'instagram',
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  } as unknown as HubPost;
}

const note: HubMediaNote = {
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
} as HubMediaNote;

const reference: ReferenceItem = {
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
};

const materialEntry: HubMaterialRequest = {
  post_id: 5,
  titulo: 'Novembro Azul',
  tipo: 'carrossel',
  scheduled_at: '2026-11-14T15:00:00.000Z',
  platform: 'instagram',
  client_visible: false,
  files_by_item: {},
  request: {
    id: 1,
    post_id: 5,
    status: 'aberto',
    closed_by: null,
    closed_at: null,
    opened_at: '2026-11-01T10:00:00.000Z',
    items: [
      {
        id: 10,
        label: 'Foto do consultório',
        detail: null,
        position: 0,
        file_count: 0,
        done: false,
      },
    ],
  },
} as HubMaterialRequest;

const igAccount: HubAccountSummary = {
  platform: 'instagram',
  state: 'connected',
  username: 'clinica',
  followerCount: 1000,
  followersDelta: { value: 12, since: '2026-10-11', fullWindow: true },
  lastSyncedAt: '2026-11-10T10:00:00Z',
  instagram: { reach28d: 4100, impressions28d: 9200, mediaCount: 37 },
};

const dashboard: HubDashboardResponse = {
  topPosts: [
    {
      id: 'p1',
      thumbnailUrl: null,
      mediaType: 'IMAGE',
      permalink: 'https://instagram.com/p/1',
      postedAt: '2026-11-01T00:00:00Z',
      likes: 1,
      comments: 1,
      reach: 1,
      impressions: 1500,
      saved: 4,
      shares: 1,
      engagementRate: 3.5,
    },
  ],
  followerHistory: [{ date: '2026-10-12', followerCount: 900 }],
  reachHistory: [],
  account: {
    followerCount: 1000,
    followingCount: 1,
    mediaCount: 37,
    reach28d: 4100,
    impressions28d: 9200,
    lastSyncedAt: '2026-11-10T10:00:00Z',
  },
  period: 30,
  platform: 'instagram',
  accounts: [igAccount],
};

const postsRes = (posts: HubPost[], mediaNotes: HubMediaNote[] = []) =>
  ({
    posts,
    postApprovals: [],
    mediaNotes,
    propertyValues: [],
    workflowSelectOptions: [],
  }) as never;

function renderAt(entries: string[], routes: React.ReactNode, readOnly = false) {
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
    viewer: readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly,
  } as never;
  return render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
          <AppChromeProvider>
            <Routes>
              <Route path="/:workspace/hub/:token">{routes}</Route>
            </Routes>
          </AppChromeProvider>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

const renderPost = (search = '', readOnly = false) =>
  renderAt(
    [`${BASE}/aprovacoes`, `${BASE}/aprovacoes/5${search}`],
    <>
      <Route path="aprovacoes/:postId" element={<PostAppPage parent="aprovacoes" />} />
      <Route path="aprovacoes" element={<p>lista</p>} />
    </>,
    readOnly,
  );

function expectNoWebMarker() {
  expect(document.querySelector('[data-testid^="web:"]')).toBeNull();
}

describe('Desempenho, Post and material in app mode are native', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    setAppSession('tok');
    vi.mocked(fetchPosts)
      .mockReset()
      .mockResolvedValue(postsRes([post()], [note]));
    vi.mocked(fetchPost).mockReset();
    vi.mocked(fetchPostHistory).mockReset().mockResolvedValue({ events: [], approvals: [] });
    vi.mocked(fetchLinhas)
      .mockReset()
      .mockResolvedValue({ linhas: [] } as never);
    vi.mocked(fetchAgenda).mockReset().mockResolvedValue({ itens: [], proximo: null });
    vi.mocked(fetchDashboard).mockReset().mockResolvedValue(dashboard);
    vi.mocked(fetchPostReferences)
      .mockReset()
      .mockResolvedValue({ can_add: true, items: [reference] } as never);
    vi.mocked(fetchMaterialRequests).mockReset().mockResolvedValue([]);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
  });

  it('the markers are live (each mocked web component renders its marker)', () => {
    const web = [
      PostDetailDialog,
      PostMediaLightbox,
      MaterialRequestDialog,
      ConnectedAccounts,
      AccountCard,
      DashboardSection,
      TopPostsRow,
      TopVideosRow,
      PeriodSelector,
      ReferencePicker,
      ReferenceViewer,
      CorrectionPanel,
      MediaNoteComposer,
      MediaNotesList,
    ] as unknown as React.ComponentType[];
    const { container } = render(
      <>
        {web.map((C, i) => (
          <C key={i} />
        ))}
      </>,
    );
    expect(container.querySelectorAll('[data-testid^="web:"]')).toHaveLength(14);
  });

  it('Post: the viewer and the note composer sheet', async () => {
    renderPost();
    fireEvent.click(await screen.findByRole('button', { name: /Notas na mídia/ }));
    const viewer = await screen.findByRole('dialog', { name: /Slide|Comentários na mídia/ });
    expect(within(viewer).getByRole('img')).toHaveAttribute('src', 'https://cdn.test/102.jpg');
    expectNoWebMarker();
    fireEvent.click(screen.getByRole('button', { name: /Comentar o slide inteiro/ }));
    const box = await screen.findByRole('textbox');
    expect(box.closest('[role="dialog"]')).not.toBeNull();
    expectNoWebMarker();
  });

  it('Post: the notes list sheet', async () => {
    renderPost();
    fireEvent.click(await screen.findByRole('button', { name: /Notas na mídia/ }));
    await screen.findByRole('dialog', { name: /Slide|Comentários na mídia/ });
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (1)' }));
    const list = await screen.findByRole('dialog', { name: /Comentários/ });
    expect(await within(list).findByText('Trocar a cor')).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('Post: the references sheet and a reference in the viewer', async () => {
    renderPost();
    const row = await screen.findByRole('button', { name: /Referências/ });
    await waitFor(() => expect(row).toHaveTextContent('1'));
    fireEvent.click(row);
    const sheet = await screen.findByRole('dialog', { name: 'Referências' });
    expect(within(sheet).getByRole('button', { name: /Fotos e vídeos/ })).toBeInTheDocument();
    expectNoWebMarker();
    fireEvent.click(within(sheet).getByRole('button', { name: /referencia\.jpg/ }));
    const viewer = await screen.findByRole('dialog', { name: 'referencia.jpg' });
    expect(within(viewer).getByRole('img')).toHaveAttribute('src', 'https://cdn.test/ref.jpg');
    expectNoWebMarker();
  });

  it('Post: ?editar=1 opens the native suggestion editor', async () => {
    renderPost('?editar=1');
    expect(await screen.findByRole('textbox', { name: 'Legenda do post' })).toHaveValue(
      'Legenda do post 5',
    );
    expect(screen.getByRole('button', { name: 'Salvar edição' })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it.each([false, true])('the material request screen (readOnly=%s)', async (readOnly) => {
    vi.mocked(fetchMaterialRequests).mockResolvedValue([materialEntry]);
    renderAt(
      [`${BASE}/aprovacoes?aba=material&pedido=5`],
      <Route path="aprovacoes" element={<AprovacoesAppPage />} />,
      readOnly,
    );
    expect(await screen.findByRole('list', { name: 'Foto do consultório' })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('Desempenho: tiles, the top row and the charts', async () => {
    renderAt([`${BASE}/desempenho`], <Route path="desempenho" element={<DesempenhoAppPage />} />);
    expect((await screen.findByTestId('charts')).dataset.platform).toBe('instagram');
    expect(screen.getByText('Seguidores')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Melhores Posts' })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('Início: the native accounts group links to Desempenho', async () => {
    renderAt([BASE], <Route index element={<InicioPage />} />);
    const link = await screen.findByRole('link', { name: /Instagram/ });
    expect(link).toHaveAttribute('href', `${BASE}/desempenho?plataforma=instagram`);
    expectNoWebMarker();
  });
});
