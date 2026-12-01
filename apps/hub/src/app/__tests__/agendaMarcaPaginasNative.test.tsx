import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Guard: in app mode Agenda, Marca and Páginas are native (PR 6). Every web component those
// screens could fall back to is replaced by a `web:*` marker; none may appear, and the native
// content must. PageBlocks is the one web-built piece (content, not layout) and is allowed.
const { fetchAgendaMock, fetchAgendaItemMock, fetchBrandMock, fetchPagesMock, fetchPageMock } =
  vi.hoisted(() => ({
    fetchAgendaMock: vi.fn(),
    fetchAgendaItemMock: vi.fn(),
    fetchBrandMock: vi.fn(),
    fetchPagesMock: vi.fn(),
    fetchPageMock: vi.fn(),
  }));

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return {
    ...actual,
    fetchAgenda: fetchAgendaMock,
    fetchAgendaItem: fetchAgendaItemMock,
    fetchBrand: fetchBrandMock,
    fetchPages: fetchPagesMock,
    fetchPage: fetchPageMock,
    responderAgenda: vi.fn(),
    remarcarAgenda: vi.fn(),
    cancelarRemarcacao: vi.fn(),
    downloadAgendaIcs: vi.fn(),
  };
});
vi.mock('../ui/scroller', () => ({
  getScrollY: () => 0,
  scrollToY: vi.fn(),
}));

const marker = vi.hoisted(() => (name: string) => () => <div data-testid={`web:${name}`} />);
vi.mock('../../pages/agenda/AgendaCard', () => ({ AgendaCard: marker('AgendaCard') }));
vi.mock('../../pages/agenda/AgendaCardView', () => ({
  AgendaCardView: marker('AgendaCardView'),
}));
vi.mock('../../pages/agenda/RemarcarDialog', () => ({
  RemarcarDialog: marker('RemarcarDialog'),
}));
vi.mock('../../components/PageHeader', () => ({ PageHeader: marker('PageHeader') }));
vi.mock('../../components/StatusPill', async (orig) => ({
  ...(await orig<typeof import('../../components/StatusPill')>()),
  StatusPill: marker('StatusPill'),
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubAgenda from '../../../../../packages/i18n/locales/pt/hubAgenda.json';
import { HubContext } from '../../HubContext';
import { AgendaCard } from '../../pages/agenda/AgendaCard';
import { AgendaCardView } from '../../pages/agenda/AgendaCardView';
import { RemarcarDialog } from '../../pages/agenda/RemarcarDialog';
import { PageHeader } from '../../components/PageHeader';
import { StatusPill } from '../../components/StatusPill';
import type { HubAgendaItem } from '../../types';
import { AgendaRoute } from '../pages/AgendaRoute';
import { MarcaAppPage } from '../pages/MarcaAppPage';
import { PaginaAppPage } from '../pages/PaginaAppPage';
import { PaginasAppPage } from '../pages/PaginasAppPage';
import { AppChromeProvider, useAppChromeState } from '../ui/AppChromeContext';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function evento(over: Partial<HubAgendaItem> = {}): HubAgendaItem {
  const inicio = new Date(Date.now() + 5 * 86_400_000);
  const fim = new Date(inicio.getTime() + 3_600_000);
  const dia = inicio.toISOString().slice(0, 10);
  return {
    ocorrencia_id: 10,
    sequencia: 1,
    inicio: inicio.toISOString(),
    fim: fim.toISOString(),
    dia_inteiro: false,
    data_inicio_local: dia,
    data_fim_local: dia,
    tz: 'America/Sao_Paulo',
    titulo: 'Gravação de reels',
    descricao: 'Levar o roteiro',
    local: null,
    link_reuniao: null,
    resposta: null,
    remarcacao: null,
    ...over,
  } as HubAgendaItem;
}

// The shell renders the nav bar; here the chrome's trailing action is shown by hand.
function ChromeTrailing() {
  return <div>{useAppChromeState().trailing}</div>;
}

function renderAt(path: string, element: React.ReactNode, routePath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Aurora', logo_url: '', brand_color: '#0f766e' },
      feature_agenda: true,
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
        <AppChromeProvider>
          <ChromeTrailing />
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={routePath} element={element} />
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

function expectNoWebMarker() {
  expect(document.querySelector('[data-testid^="web:"]')).toBeNull();
}

describe('Agenda, Marca and Páginas in app mode are native', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubAgenda', ptHubAgenda, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    fetchAgendaMock.mockResolvedValue({ itens: [evento()], proximo: null });
    fetchAgendaItemMock.mockResolvedValue({ item: evento() });
    fetchBrandMock.mockResolvedValue({
      brand: {
        id: 'b1',
        cliente_id: 1,
        logo_url: 'https://cdn.example.com/logo.png',
        primary_color: '#1f6f5c',
        secondary_color: null,
        font_primary: 'Fraunces',
        font_secondary: null,
      },
      files: [
        { id: 'f1', cliente_id: 1, name: 'Manual', file_url: 'https://cdn.example.com/m.pdf' },
      ],
    });
    fetchPagesMock.mockResolvedValue({ pages: [{ id: '42', title: 'Plano Editorial' }] });
    fetchPageMock.mockResolvedValue({
      page: {
        id: '42',
        title: 'Plano Editorial',
        display_order: 1,
        created_at: '',
        content: [{ type: 'text', content: 'Corpo da página' }],
      },
    });
  });

  it('the markers are live (each mocked web component renders its marker)', () => {
    const web = [
      AgendaCard,
      AgendaCardView,
      RemarcarDialog,
      PageHeader,
      StatusPill,
    ] as unknown as React.ComponentType[];
    const { container } = render(
      <>
        {web.map((C, i) => (
          <C key={i} />
        ))}
      </>,
    );
    expect(container.querySelectorAll('[data-testid^="web:"]')).toHaveLength(5);
  });

  it('renders the native Agenda list as kit rows linking to Evento', async () => {
    renderAt(`${BASE}/agenda`, <AgendaRoute />, '/:workspace/hub/:token/agenda');
    const row = await screen.findByRole('link', { name: /Gravação de reels/ });
    expect(row.getAttribute('href')).toMatch(/\/agenda\?ocorrencia=10$/);
    expect(document.querySelector('.phone-group')).not.toBeNull();
    expectNoWebMarker();
  });

  it('renders the native Evento with its action bar and action sheet', async () => {
    renderAt(`${BASE}/agenda?ocorrencia=10`, <AgendaRoute />, '/:workspace/hub/:token/agenda');
    expect(await screen.findByRole('heading', { name: 'Gravação de reels' })).toBeInTheDocument();
    expect(screen.getByText('Levar o roteiro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeInTheDocument();
    expectNoWebMarker();

    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir para remarcar' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('renders the native Marca sections', async () => {
    renderAt(`${BASE}/marca`, <MarcaAppPage />, '/:workspace/hub/:token/marca');
    expect(await screen.findByText('Cor primária')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ampliar logo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Manual/ })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('renders the native Páginas list and a page (PageBlocks content allowed)', async () => {
    const { unmount } = renderAt(
      `${BASE}/paginas`,
      <PaginasAppPage />,
      '/:workspace/hub/:token/paginas',
    );
    const link = await screen.findByRole('link', { name: /Plano Editorial/ });
    expect(link).toHaveAttribute('href', `${BASE}/paginas/42`);
    expectNoWebMarker();
    unmount();

    renderAt(`${BASE}/paginas/42`, <PaginaAppPage />, '/:workspace/hub/:token/paginas/:pageId');
    await waitFor(() => expect(screen.getByText('Corpo da página')).toBeInTheDocument());
    expectNoWebMarker();
  });
});
