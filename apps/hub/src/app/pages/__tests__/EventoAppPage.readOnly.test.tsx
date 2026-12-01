import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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
vi.mock('../../ui/scroller', () => ({ getScrollY: vi.fn(() => 0), scrollToY: vi.fn() }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubAgenda from '../../../../../../packages/i18n/locales/pt/hubAgenda.json';
import { fetchAgenda } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubAgendaItem, HubBootstrap } from '../../../types';
import { AgendaRoute } from '../AgendaRoute';

const listar = vi.mocked(fetchAgenda);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';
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
    descricao: 'Linha 1\nLinha 2 completa da descrição',
    local: 'Estúdio Centro',
    link_reuniao: null,
    resposta: null,
    remarcacao: null,
    ...over,
  };
}

function ChromeProbe() {
  const chrome = useAppChromeState();
  return (
    <div
      data-testid="chrome"
      data-title={chrome.title ?? ''}
      data-hide-tabs={String(!!chrome.hideTabBar)}
      data-back={chrome.backTo ?? ''}
    >
      {chrome.trailing}
    </div>
  );
}

function renderEvento(id: number, opts: { readOnly?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      feature_agenda: true,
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
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <ChromeProbe />
          <MemoryRouter initialEntries={[`${BASE}/agenda?ocorrencia=${id}`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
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

// Review Focus 4: a team member sees the event, never answers or asks for anything.
describe('EventoAppPage (staff, read only)', () => {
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
  });
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = tzOriginal;
  });

  it('no bar, no reschedule or cancel; the meeting link and calendar actions stay', async () => {
    listar.mockResolvedValue({
      itens: [
        item({
          link_reuniao: 'https://meet.test/abc',
          remarcacao: {
            id: 77,
            inicio_sugerido: '2026-10-21T17:00:00+00:00',
            fim_sugerido: '2026-10-21T18:00:00+00:00',
            mensagem: null,
            criado_em: '2026-10-06T12:00:00Z',
          },
        }),
      ],
      proximo: null,
    });
    renderEvento(10, { readOnly: true });
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Não vou' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Entrar na reunião' })).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByTestId('chrome')).getByRole('button', { name: 'Mais opções' }),
    );
    const sheet = await screen.findByRole('dialog');
    expect(
      within(sheet).getByRole('button', { name: 'Adicionar ao calendário' }),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByRole('button', { name: 'Abrir no Google Agenda' }),
    ).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Pedir para remarcar' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'Cancelar pedido' })).toBeNull();
  });

  it('no reschedule for staff even without a pending request', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    renderEvento(10, { readOnly: true });
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    fireEvent.click(
      within(screen.getByTestId('chrome')).getByRole('button', { name: 'Mais opções' }),
    );
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByRole('button', { name: 'Pedir para remarcar' })).toBeNull();
  });
});
