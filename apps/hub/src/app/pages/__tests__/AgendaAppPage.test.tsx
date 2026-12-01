import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', () => ({
  fetchAgenda: vi.fn(),
  fetchAgendaItem: vi.fn(),
  responderAgenda: vi.fn(),
  remarcarAgenda: vi.fn(),
  cancelarRemarcacao: vi.fn(),
  downloadAgendaIcs: vi.fn(),
  agendaIcsUrl: (token: string, id: number) => `https://x.test/ics/${id}?token=${token}`,
}));
vi.mock('../../ui/scroller', () => ({
  getScrollY: vi.fn(() => 420),
  scrollToY: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubAgenda from '../../../../../../packages/i18n/locales/pt/hubAgenda.json';
import { fetchAgenda, fetchAgendaItem } from '../../../api';
import { HubContext } from '../../../HubContext';
import { getScrollY, scrollToY } from '../../ui/scroller';
import { AppChromeProvider } from '../../ui/AppChromeContext';
import type { HubAgendaItem, HubBootstrap } from '../../../types';
import { AgendaRoute } from '../AgendaRoute';

const listar = vi.mocked(fetchAgenda);
const buscarItem = vi.mocked(fetchAgendaItem);
const mScrollTo = vi.mocked(scrollToY);
const mGetScroll = vi.mocked(getScrollY);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

// "Now" is 2026-10-07 12:00 in São Paulo (15:00 UTC). Only Date is faked.
const AGORA = new Date('2026-10-07T15:00:00Z');

function item(over: Partial<HubAgendaItem> = {}): HubAgendaItem {
  return {
    ocorrencia_id: 10,
    sequencia: 1,
    inicio: '2026-10-20T18:00:00+00:00',
    fim: '2026-10-20T19:00:00+00:00',
    dia_inteiro: false,
    data_inicio_local: '2026-10-20',
    data_fim_local: '2026-10-20',
    tz: 'America/Sao_Paulo',
    titulo: 'Gravação de reels',
    descricao: null,
    local: null,
    link_reuniao: null,
    resposta: null,
    remarcacao: null,
    ...over,
  };
}

const passado1 = item({
  ocorrencia_id: 1,
  titulo: 'Reunião de agosto',
  inicio: '2026-08-25T13:00:00+00:00',
  fim: '2026-08-25T14:00:00+00:00',
  data_inicio_local: '2026-08-25',
  data_fim_local: '2026-08-25',
  resposta: 'sim',
});
const passado2 = item({
  ocorrencia_id: 2,
  titulo: 'Reunião de setembro',
  inicio: '2026-09-25T13:00:00+00:00',
  fim: '2026-09-25T14:00:00+00:00',
  data_inicio_local: '2026-09-25',
  data_fim_local: '2026-09-25',
});

const upcoming = [
  item({ ocorrencia_id: 10, titulo: 'Gravação de reels', resposta: 'sim' }),
  item({
    ocorrencia_id: 11,
    titulo: 'Sessão de fotos',
    inicio: '2026-10-20T20:00:00+00:00',
    fim: '2026-10-20T21:00:00+00:00',
    resposta: 'nao',
  }),
  item({
    ocorrencia_id: 12,
    titulo: 'Planejamento',
    inicio: '2026-10-22T00:00:00+00:00',
    fim: '2026-10-23T00:00:00+00:00',
    dia_inteiro: true,
    data_inicio_local: '2026-10-22',
    data_fim_local: '2026-10-22',
  }),
];

function Probe() {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div data-testid="probe" data-path={loc.pathname} data-search={loc.search}>
      <button type="button" onClick={() => navigate(-1)}>
        probe back
      </button>
    </div>
  );
}

function renderRoute(path = `${BASE}/agenda`, feature = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      feature_agenda: feature,
    } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  };
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <MemoryRouter initialEntries={[path]}>
            <Probe />
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route index element={<p>HOME</p>} />
                <Route path="agenda" element={<AgendaRoute />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return client;
}

const tzOriginal = process.env.TZ;

describe('AgendaAppPage (via AgendaRoute)', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubAgenda', ptHubAgenda, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    process.env.TZ = 'America/Sao_Paulo';
    listar.mockReset();
    buscarItem.mockReset();
    mScrollTo.mockReset();
    mGetScroll.mockReset().mockReturnValue(420);
  });
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = tzOriginal;
  });

  it('groups upcoming events by day, each row a link with time, title and badge', async () => {
    listar.mockResolvedValue({ itens: [passado1, passado2, ...upcoming], proximo: null });
    renderRoute();

    const day20 = await screen.findByRole('list', { name: /20 de outubro/i });
    const rows = within(day20).getAllByRole('link');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('href', `${BASE}/agenda?ocorrencia=10`);
    expect(rows[0]).toHaveTextContent('Gravação de reels');
    expect(rows[0]).toHaveTextContent('15:00 às 16:00');
    expect(within(rows[0]).getByText('Confirmado')).toHaveClass('hub-app-agenda__badge--ok');
    expect(within(rows[1]).getByText('Você recusou')).toHaveClass('hub-app-agenda__badge--no');

    const day22 = screen.getByRole('list', { name: /22 de outubro/i });
    const row = within(day22).getByRole('link');
    expect(row).toHaveTextContent('Dia inteiro');
    expect(within(row).getByText('Aguardando sua resposta')).toHaveClass(
      'hub-app-agenda__badge--wait',
    );

    // Day groups in order, under "Próximos".
    const headers = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headers[0]).toMatch(/20 de outubro/i);
    expect(headers[1]).toMatch(/22 de outubro/i);
    expect(screen.getByRole('heading', { level: 2, name: 'Próximos' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });

  it('"Carregar mais" only with a next page', async () => {
    listar.mockResolvedValueOnce({
      itens: [upcoming[0]],
      proximo: { inicio: upcoming[0].inicio, id: 10 },
    });
    listar.mockResolvedValueOnce({ itens: [upcoming[2]], proximo: null });
    renderRoute();
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Planejamento')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull());
    expect(listar).toHaveBeenLastCalledWith(TOKEN, { inicio: upcoming[0].inicio, id: 10 });
  });

  it('"Anteriores (2)" starts collapsed and opens with the most recent first', async () => {
    listar.mockResolvedValue({ itens: [passado1, passado2, ...upcoming], proximo: null });
    renderRoute();
    const toggle = await screen.findByRole('button', { name: 'Anteriores (2)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Reunião de setembro')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const set = screen.getByText('Reunião de setembro');
    const ago = screen.getByText('Reunião de agosto');
    expect(set.compareDocumentPosition(ago) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A past event without an answer reads "Sem resposta" (no tone).
    const rowSet = set.closest('a')!;
    expect(within(rowSet).getByText('Sem resposta')).toHaveAttribute(
      'class',
      'hub-app-agenda__badge',
    );
  });

  it('keeps "Anteriores" open and the scroll offset across Evento; Evento starts at the top', async () => {
    listar.mockResolvedValue({ itens: [passado1, passado2, ...upcoming], proximo: null });
    renderRoute();
    fireEvent.click(await screen.findByRole('button', { name: 'Anteriores (2)' }));
    fireEvent.click(screen.getByText('Reunião de setembro').closest('a')!);

    expect(await screen.findByRole('heading', { name: 'Reunião de setembro' })).toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveAttribute('data-search', '?ocorrencia=2');
    expect(mGetScroll).toHaveBeenCalled();
    expect(mScrollTo).toHaveBeenLastCalledWith(0);

    mScrollTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'probe back' }));
    const toggle = await screen.findByRole('button', { name: 'Anteriores (2)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Reunião de setembro')).toBeInTheDocument();
    expect(mScrollTo).toHaveBeenLastCalledWith(420);
  });

  it('empty agenda', async () => {
    listar.mockResolvedValue({ itens: [], proximo: null });
    renderRoute();
    expect(await screen.findByText('Nenhum evento por aqui ainda.')).toBeInTheDocument();
  });

  it('only past events: "Próximos" says there is nothing ahead', async () => {
    listar.mockResolvedValue({ itens: [passado1], proximo: null });
    renderRoute();
    expect(await screen.findByText('Nenhum evento marcado daqui para frente.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anteriores (1)' })).toBeInTheDocument();
  });

  it('loading, then error with retry', async () => {
    let reject!: (e: Error) => void;
    listar.mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    );
    renderRoute();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando');
    reject(new Error('Falhou a rede'));
    expect(await screen.findByText('Erro ao carregar a agenda')).toBeInTheDocument();
    expect(screen.getByText('Falhou a rede')).toBeInTheDocument();

    listar.mockResolvedValue({ itens: upcoming, proximo: null });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Gravação de reels')).toBeInTheDocument();
  });

  it('feature off: goes to Início and fetches nothing', async () => {
    renderRoute(`${BASE}/agenda?ocorrencia=10`, false);
    expect(await screen.findByText('HOME')).toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveAttribute('data-path', BASE);
    expect(listar).not.toHaveBeenCalled();
    expect(buscarItem).not.toHaveBeenCalled();
  });
});
