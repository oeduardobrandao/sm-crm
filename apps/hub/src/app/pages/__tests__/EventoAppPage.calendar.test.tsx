import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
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

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubAgenda from '../../../../../../packages/i18n/locales/pt/hubAgenda.json';
import { downloadAgendaIcs, fetchAgenda, fetchAgendaItem } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubAgendaItem, HubBootstrap } from '../../../types';
import { installHubShell, removeHubShell } from '../../__tests__/nativeTestShell';
import { AgendaRoute } from '../AgendaRoute';

const listar = vi.mocked(fetchAgenda);
const buscarItem = vi.mocked(fetchAgendaItem);
const baixar = vi.mocked(downloadAgendaIcs);
const mToast = vi.mocked(toast);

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

const openMore = () =>
  fireEvent.click(
    within(screen.getByTestId('chrome')).getByRole('button', { name: 'Mais opções' }),
  );

const tzOriginal = process.env.TZ;

const tapAddToCalendar = async () => {
  await screen.findByRole('heading', { name: 'Gravação de reels' });
  openMore();
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Adicionar ao calendário',
    }),
  );
};

describe('EventoAppPage "Adicionar ao calendário" in the Mesaas Hub shell', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubAgenda', ptHubAgenda, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    process.env.TZ = 'America/Sao_Paulo';
    listar.mockReset().mockResolvedValue({
      itens: [item({ link_reuniao: 'https://meet.test/abc' })],
      proximo: null,
    });
    buscarItem.mockReset();
    baixar.mockReset().mockResolvedValue(undefined);
    mToast.error.mockReset();
  });
  afterEach(() => {
    removeHubShell();
    vi.useRealTimers();
    process.env.TZ = tzOriginal;
    vi.restoreAllMocks();
  });

  it('opens the system event screen with the occurrence, never the .ics download', async () => {
    const addCalendarEvent = vi.fn().mockResolvedValue({ saved: true });
    installHubShell({ addCalendarEvent });
    renderEvento(10);
    await tapAddToCalendar();
    await waitFor(() => expect(addCalendarEvent).toHaveBeenCalledTimes(1));
    expect(addCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Gravação de reels',
        location: 'Estúdio Centro',
        url: 'https://meet.test/abc',
        allDay: false,
        start: '2026-10-20T18:00:00+00:00',
        end: '2026-10-20T19:00:00+00:00',
        notes: expect.stringContaining('Link da reunião: https://meet.test/abc'),
      }),
    );
    expect(baixar).not.toHaveBeenCalled();
    expect(mToast.error).not.toHaveBeenCalled();
  });

  it('a cancelled event screen shows no toast and no alert', async () => {
    const addCalendarEvent = vi.fn().mockResolvedValue({ saved: false });
    installHubShell({ addCalendarEvent });
    renderEvento(10);
    await tapAddToCalendar();
    await waitFor(() => expect(addCalendarEvent).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(mToast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a refused calendar access toasts the Settings hint', async () => {
    installHubShell({
      addCalendarEvent: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error('x'), { code: 'DENIED' })),
    });
    renderEvento(10);
    await tapAddToCalendar();
    const denied = 'Permita o acesso ao Calendário nos Ajustes do aparelho.';
    await waitFor(() => expect(mToast.error).toHaveBeenCalledWith(denied));
    expect(screen.getByRole('alert')).toHaveTextContent(denied);
  });

  it('any other native failure toasts the generic calendar error', async () => {
    installHubShell({ addCalendarEvent: vi.fn().mockRejectedValue(new Error('boom')) });
    renderEvento(10);
    await tapAddToCalendar();
    await waitFor(() =>
      expect(mToast.error).toHaveBeenCalledWith('Não foi possível adicionar ao calendário.'),
    );
  });

  it('outside the shell keeps the .ics download', async () => {
    renderEvento(10);
    await tapAddToCalendar();
    await waitFor(() => expect(baixar).toHaveBeenCalledWith(TOKEN, 10));
  });

  it('"Entrar na reunião" and "Abrir no Google Agenda" open Safari through openUrl', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar na reunião' }));
    expect(openUrl).toHaveBeenCalledWith({ url: 'https://meet.test/abc' });
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Abrir no Google Agenda',
      }),
    );
    expect(openUrl).toHaveBeenCalledTimes(2);
    expect(String(openUrl.mock.calls[1][0].url)).toMatch(/^https:\/\/calendar\.google\.com\//);
    expect(open).not.toHaveBeenCalled();
  });
});
