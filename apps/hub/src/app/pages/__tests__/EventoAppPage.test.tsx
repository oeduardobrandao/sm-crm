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
import {
  cancelarRemarcacao,
  downloadAgendaIcs,
  fetchAgenda,
  fetchAgendaItem,
  remarcarAgenda,
  responderAgenda,
} from '../../../api';
import { HubContext } from '../../../HubContext';
import { scrollToY } from '../../ui/scroller';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubAgendaItem, HubBootstrap } from '../../../types';
import { AgendaRoute } from '../AgendaRoute';

const listar = vi.mocked(fetchAgenda);
const buscarItem = vi.mocked(fetchAgendaItem);
const responder = vi.mocked(responderAgenda);
const cancelar = vi.mocked(cancelarRemarcacao);
const baixar = vi.mocked(downloadAgendaIcs);
const remarcar = vi.mocked(remarcarAgenda);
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

const confirmar = () => screen.queryByRole('button', { name: 'Confirmar' });
const naoVou = () => screen.queryByRole('button', { name: 'Não vou' });
const openMore = () =>
  fireEvent.click(
    within(screen.getByTestId('chrome')).getByRole('button', { name: 'Mais opções' }),
  );

const tzOriginal = process.env.TZ;

describe('EventoAppPage', () => {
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
    responder.mockReset();
    cancelar.mockReset();
    baixar.mockReset();
    remarcar.mockReset();
    unsaved.mockReset();
    mToast.error.mockReset();
    vi.mocked(scrollToY).mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = tzOriginal;
    vi.restoreAllMocks();
  });

  it('renders from the list cache, full description, and sets the chrome', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    renderEvento(10);
    expect(await screen.findByRole('heading', { name: 'Gravação de reels' })).toBeInTheDocument();
    expect(buscarItem).not.toHaveBeenCalled();
    expect(screen.getByText(/15:00 às 16:00/)).toBeInTheDocument();
    expect(screen.getByText('Estúdio Centro')).toBeInTheDocument();
    expect(screen.getByText(/Linha 2 completa da descrição/)).toBeInTheDocument();
    expect(screen.getByText('Aguardando sua resposta')).toBeInTheDocument();
    const chrome = screen.getByTestId('chrome');
    expect(chrome).toHaveAttribute('data-title', 'Evento');
    expect(chrome).toHaveAttribute('data-hide-tabs', 'true');
    expect(chrome.getAttribute('data-back')).toMatch(/\/agenda$/);
    expect(chrome.getAttribute('data-back')).toBe(`${BASE}/agenda`);
    expect(vi.mocked(scrollToY)).toHaveBeenCalledWith(0);
  });

  it('an event outside the list comes from fetchAgendaItem and still flips after answering', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    const fora = item({ ocorrencia_id: 99, titulo: 'Evento distante' });
    buscarItem.mockResolvedValue({ item: fora });
    responder.mockResolvedValue({ item: { ...fora, resposta: 'sim' } } as never);
    renderEvento(99);
    expect(await screen.findByRole('heading', { name: 'Evento distante' })).toBeInTheDocument();
    expect(buscarItem).toHaveBeenCalledWith(TOKEN, 99);

    fireEvent.click(confirmar()!);
    await waitFor(() => expect(confirmar()).toHaveAttribute('aria-pressed', 'true'));
    expect(confirmar()).toBeDisabled();
    expect(naoVou()).toBeEnabled();
    expect(responder).toHaveBeenCalledWith(TOKEN, 99, 'sim', fora.inicio);
  });

  it('a failing id shows the unavailable state with a way back, no endless spinner', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    buscarItem.mockRejectedValue(new Error('Não encontrado'));
    renderEvento(404);
    expect(await screen.findByText('Este evento não está mais disponível.')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver a agenda' })).toHaveAttribute(
      'href',
      `${BASE}/agenda`,
    );
    expect(within(screen.getByTestId('chrome')).queryByRole('button')).toBeNull();
  });

  it('a failed list load offers a retry', async () => {
    listar.mockRejectedValueOnce(new Error('Sem rede'));
    renderEvento(10);
    expect(await screen.findByText('Erro ao carregar a agenda')).toBeInTheDocument();
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { name: 'Gravação de reels' })).toBeInTheDocument();
  });

  it('"Confirmar" answers with the start it saw; pressed and disabled, "Não vou" stays enabled', async () => {
    const it10 = item();
    listar.mockResolvedValue({ itens: [it10], proximo: null });
    let resolve!: (v: unknown) => void;
    responder.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }) as never,
    );
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(responder).toHaveBeenCalledWith(TOKEN, 10, 'sim', it10.inicio));
    // In flight: both disabled and the silent update held.
    expect(naoVou()).toBeDisabled();
    expect(unsaved).toHaveBeenCalledWith(true);
    unsaved.mockClear();
    resolve({ item: { ...it10, resposta: 'sim' } });
    await waitFor(() => expect(confirmar()).toHaveAttribute('aria-pressed', 'true'));
    expect(confirmar()).toBeDisabled();
    expect(naoVou()).toBeEnabled();
    expect(naoVou()).toHaveAttribute('aria-pressed', 'false');
    expect(unsaved).toHaveBeenCalled();
    expect(unsaved).not.toHaveBeenCalledWith(true);
  });

  it('a rejected answer toasts, shows the alert line and reloads the agenda', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    responder.mockRejectedValue(new Error('O evento mudou de horário.'));
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Não vou' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O evento mudou de horário.');
    expect(mToast.error).toHaveBeenCalledWith('O evento mudou de horário.');
    await waitFor(() => expect(listar).toHaveBeenCalledTimes(2));
  });

  it('a rejected answer with no message uses the generic text', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    responder.mockRejectedValue(new Error(''));
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar. Tente novamente.',
    );
  });

  it('the event ended while open: the answer fails, the reload drops the bar', async () => {
    listar.mockResolvedValueOnce({ itens: [item()], proximo: null });
    responder.mockRejectedValue(new Error('O evento já terminou.'));
    // The reload brings it back moved into the past.
    listar.mockResolvedValue({
      itens: [
        item({
          inicio: '2026-10-07T13:00:00+00:00',
          fim: '2026-10-07T14:00:00+00:00',
          data_inicio_local: '2026-10-07',
          data_fim_local: '2026-10-07',
        }),
      ],
      proximo: null,
    });
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O evento já terminou.');
    await waitFor(() => expect(confirmar()).toBeNull());
    expect(naoVou()).toBeNull();
  });

  it('the event was removed while open: toast, then the unavailable state', async () => {
    listar.mockResolvedValueOnce({ itens: [item()], proximo: null });
    responder.mockRejectedValue(new Error('Evento indisponível.'));
    listar.mockResolvedValue({ itens: [], proximo: null });
    buscarItem.mockRejectedValue(new Error('404'));
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText('Este evento não está mais disponível.')).toBeInTheDocument();
    expect(mToast.error).toHaveBeenCalledWith('Evento indisponível.');
  });

  it('an ended event has no bar', async () => {
    listar.mockResolvedValue({
      itens: [
        item({
          inicio: '2026-10-01T13:00:00+00:00',
          fim: '2026-10-01T14:00:00+00:00',
          data_inicio_local: '2026-10-01',
          data_fim_local: '2026-10-01',
        }),
      ],
      proximo: null,
    });
    renderEvento(10);
    expect(await screen.findByText('Sem resposta')).toBeInTheDocument();
    expect(confirmar()).toBeNull();
    expect(naoVou()).toBeNull();
  });

  it('the action sheet before the start, without a request', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    openMore();
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('button', { name: 'Pedir para remarcar' })).toBeInTheDocument();
    expect(
      within(sheet).getByRole('button', { name: 'Adicionar ao calendário' }),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByRole('button', { name: 'Abrir no Google Agenda' }),
    ).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Cancelar pedido' })).toBeNull();
  });

  it('started events cannot be rescheduled', async () => {
    listar.mockResolvedValue({
      itens: [
        item({
          inicio: '2026-10-07T14:00:00+00:00',
          fim: '2026-10-07T16:00:00+00:00',
          data_inicio_local: '2026-10-07',
          data_fim_local: '2026-10-07',
        }),
      ],
      proximo: null,
    });
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    // Still running: the bar stays.
    expect(confirmar()).toBeInTheDocument();
    openMore();
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByRole('button', { name: 'Pedir para remarcar' })).toBeNull();
  });

  it('a pending request: the note, no reschedule, and "Cancelar pedido" cancels it', async () => {
    const pedido = {
      id: 77,
      inicio_sugerido: '2026-10-21T17:00:00+00:00',
      fim_sugerido: '2026-10-21T18:00:00+00:00',
      mensagem: 'Nesse dia estou viajando.',
      criado_em: '2026-10-06T12:00:00Z',
    };
    const it10 = item({ remarcacao: pedido });
    listar.mockResolvedValue({ itens: [it10], proximo: null });
    cancelar.mockResolvedValue(undefined as never);
    renderEvento(10);
    const note = await screen.findByTestId('evento-pedido');
    expect(note).toHaveTextContent(/Você pediu para remarcar para .*21 de out.*14:00/);
    expect(note).toHaveTextContent('Aguardando a equipe.');
    expect(note).toHaveTextContent('Nesse dia estou viajando.');

    openMore();
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByRole('button', { name: 'Pedir para remarcar' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancelar pedido' }));
    await waitFor(() => expect(cancelar).toHaveBeenCalledWith(TOKEN, 77));
    await waitFor(() => expect(screen.queryByTestId('evento-pedido')).toBeNull());
  });

  it('"Adicionar ao calendário" downloads the .ics with the session', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    baixar.mockResolvedValue(undefined);
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Adicionar ao calendário',
      }),
    );
    await waitFor(() => expect(baixar).toHaveBeenCalledWith(TOKEN, 10));
  });

  it('a failed .ics download toasts and shows the alert line', async () => {
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    baixar.mockRejectedValue(new Error('Servidor fora do ar'));
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Adicionar ao calendário',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Servidor fora do ar');
    expect(mToast.error).toHaveBeenCalledWith('Servidor fora do ar');
  });

  it('"Abrir no Google Agenda" opens the prefilled link in a new tab', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    listar.mockResolvedValue({ itens: [item()], proximo: null });
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Abrir no Google Agenda',
      }),
    );
    expect(open).toHaveBeenCalledTimes(1);
    const [url, target, features] = open.mock.calls[0];
    expect(String(url)).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?/);
    expect(String(url)).toContain('Grava%C3%A7%C3%A3o+de+reels');
    expect(target).toBe('_blank');
    expect(features).toBe('noopener,noreferrer');
  });

  it('"Entrar na reunião" only with a link that survives sanitizeExternalUrl', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    listar.mockResolvedValue({
      itens: [item({ link_reuniao: 'https://meet.test/abc' })],
      proximo: null,
    });
    renderEvento(10);
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar na reunião' }));
    expect(open).toHaveBeenCalledWith('https://meet.test/abc', '_blank', 'noopener,noreferrer');
  });

  it('a hostile meeting link is not shown', async () => {
    listar.mockResolvedValue({
      itens: [item({ link_reuniao: 'javascript:alert(1)' })],
      proximo: null,
    });
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    expect(screen.queryByRole('button', { name: 'Entrar na reunião' })).toBeNull();
  });

  it('a refused reschedule keeps the sheet and its message while the reload moves the event', async () => {
    listar.mockResolvedValueOnce({ itens: [item()], proximo: null });
    remarcar.mockRejectedValue(new Error('O evento mudou de horário.'));
    // The reload brings the event moved one hour later.
    listar.mockResolvedValue({
      itens: [item({ inicio: '2026-10-20T19:00:00+00:00', fim: '2026-10-20T20:00:00+00:00' })],
      proximo: null,
    });
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Pedir para remarcar',
      }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Pedir para remarcar' });
    fireEvent.change(within(sheet).getByLabelText('Nova data'), {
      target: { value: '2026-10-22' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => expect(listar).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText(/16:00 às 17:00/)).toBeInTheDocument());
    const still = screen.getByRole('dialog', { name: 'Pedir para remarcar' });
    expect(within(still).getByRole('alert')).toHaveTextContent('O evento mudou de horário.');
    expect(within(still).getByLabelText('Nova data')).toHaveValue('2026-10-22');
    expect(mToast.error).toHaveBeenCalledWith('O evento mudou de horário.');
  });

  it('a reload that brings a pending request closes the sheet for good', async () => {
    const pedido = {
      id: 77,
      inicio_sugerido: '2026-10-21T17:00:00+00:00',
      fim_sugerido: '2026-10-21T18:00:00+00:00',
      mensagem: null,
      criado_em: '2026-10-06T12:00:00Z',
    };
    listar.mockResolvedValueOnce({ itens: [item()], proximo: null });
    remarcar.mockRejectedValue(new Error('Já existe um pedido pendente.'));
    listar.mockResolvedValue({ itens: [item({ remarcacao: pedido })], proximo: null });
    cancelar.mockResolvedValue(undefined as never);
    renderEvento(10);
    await screen.findByRole('heading', { name: 'Gravação de reels' });
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Pedir para remarcar',
      }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Pedir para remarcar' });
    fireEvent.change(within(sheet).getByLabelText('Nova data'), {
      target: { value: '2026-10-22' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enviar pedido' }));
    await screen.findByTestId('evento-pedido');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Pedir para remarcar' })).toBeNull(),
    );

    // Cancelling the request later must not bring the sheet back by itself.
    openMore();
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar pedido' }),
    );
    await waitFor(() => expect(screen.queryByTestId('evento-pedido')).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Pedir para remarcar' })).toBeNull();
  });
});
