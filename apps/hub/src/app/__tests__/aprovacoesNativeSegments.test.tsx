import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Guard: in app mode the Linha editorial and Material segments of Aprovações are native (PR 4b).
// The web tabs and their cards are replaced by markers; none may appear.
const { fetchPostsMock, fetchLinhasMock, fetchMaterialMock } = vi.hoisted(() => ({
  fetchPostsMock: vi.fn(),
  fetchLinhasMock: vi.fn(),
  fetchMaterialMock: vi.fn(),
}));

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return {
    ...actual,
    fetchPosts: fetchPostsMock,
    fetchLinhas: fetchLinhasMock,
    submitLinhaAcao: vi.fn(),
    submitApproval: vi.fn(),
  };
});
vi.mock('../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../services/materialRequests')>()),
  fetchMaterialRequests: fetchMaterialMock,
}));
vi.mock('../../pages/aprovacoes/LinhaEditorialTab', () => ({
  LinhaEditorialTab: () => <div data-testid="web:LinhaEditorialTab" />,
}));
vi.mock('../../pages/aprovacoes/LinhaCard', () => ({
  LinhaCard: () => <div data-testid="web:LinhaCard" />,
}));
vi.mock('../../pages/aprovacoes/MaterialTab', () => ({
  MaterialTab: () => <div data-testid="web:MaterialTab" />,
}));
vi.mock('../../pages/aprovacoes/MaterialTile', () => ({
  MaterialTile: () => <div data-testid="web:MaterialTile" />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubLinha from '../../../../../packages/i18n/locales/pt/hubLinha.json';
import ptHubMaterial from '../../../../../packages/i18n/locales/pt/hubMaterial.json';
import { HubContext } from '../../HubContext';
import type { HubMaterialRequest } from '../../services/materialRequests';
import type { HubLinha } from '../../types';
import { AprovacoesAppPage } from '../pages/AprovacoesAppPage';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555/aprovacoes';

const LINHA: HubLinha = {
  id: 'l1',
  periodo: '2026-11-01',
  status: 'enviada',
  enviada_at: '2026-10-28T13:00:00.000Z',
  decidida_at: null,
  rodada: 1,
  titulo: null,
  itens: [
    {
      id: 'i1',
      data: '2026-11-03',
      tipo: 'feed',
      titulo: 'Post do mês',
      direcao: 'Direção do post',
      valores: {},
      aprovacao: null,
    },
  ],
  colunas: [],
  respostas: [],
};

const REQUEST: HubMaterialRequest = {
  post_id: 1,
  titulo: 'Novembro Azul',
  tipo: 'carrossel',
  scheduled_at: '2026-11-14T15:00:00.000Z',
  platform: 'instagram',
  client_visible: false,
  files_by_item: {},
  request: {
    id: 1,
    post_id: 1,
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
};

function renderAt(search: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      workspace: { name: 'Aurora', logo_url: '', brand_color: '#0f766e' },
      feature_linha_editorial: true,
    },
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  } as never;
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[`${BASE}${search}`]}>
          <Routes>
            <Route path="/:workspace/hub/:token/aprovacoes" element={<AprovacoesAppPage />} />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

function expectNoWebMarker() {
  expect(document.querySelector('[data-testid^="web:"]')).toBeNull();
}

describe('Aprovações segments in app mode are native', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    fetchPostsMock.mockResolvedValue({
      posts: [],
      postApprovals: [],
      mediaNotes: [],
      propertyValues: [],
      workflowSelectOptions: [],
      instagramProfile: null,
    });
    fetchLinhasMock.mockResolvedValue({ linhas: [LINHA] });
    fetchMaterialMock.mockResolvedValue([REQUEST]);
  });

  it('renders the native Linha editorial segment at ?aba=linha', async () => {
    renderAt('?aba=linha');
    expect(await screen.findByText('Linha editorial de novembro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Abrir Post do mês,/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('tablist')).toBeInTheDocument());
    expectNoWebMarker();
  });

  it('names a horizontal video in the Linha segment, count and row', async () => {
    fetchLinhasMock.mockResolvedValue({
      linhas: [
        {
          ...LINHA,
          itens: [{ ...LINHA.itens[0], tipo: 'reels', video_orientacao: 'horizontal' }],
        },
      ],
    });
    renderAt('?aba=linha');
    expect(await screen.findByText('1 Vídeo horizontal')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Abrir Post do mês, Vídeo horizontal/ }),
    ).toBeInTheDocument();
  });

  it('names a horizontal video on a material request', async () => {
    fetchMaterialMock.mockResolvedValue([
      { ...REQUEST, tipo: 'reels', video_orientacao: 'horizontal' },
    ]);
    renderAt('?aba=material');
    expect(await screen.findByText(/^Vídeo horizontal · /)).toBeInTheDocument();
  });

  it('renders the native Material segment at ?aba=material', async () => {
    renderAt('?aba=material');
    expect(await screen.findByRole('list', { name: 'Novembro Azul' })).toBeInTheDocument();
    expect(screen.getByText('Foto do consultório')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('tab', { name: /Material/ })).toBeInTheDocument());
    expectNoWebMarker();
  });
});
