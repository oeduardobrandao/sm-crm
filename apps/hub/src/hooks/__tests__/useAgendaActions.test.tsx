import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubAgendaItem } from '../../types';

vi.mock('../../api', () => ({
  responderAgenda: vi.fn(),
  cancelarRemarcacao: vi.fn(),
  downloadAgendaIcs: vi.fn(),
  agendaIcsUrl: (token: string, id: number) => `https://x/ocorrencia/${id}.ics?token=${token}`,
}));

import { cancelarRemarcacao, downloadAgendaIcs, responderAgenda } from '../../api';
import { HUB_AGENDA_ITEM_KEY, HUB_AGENDA_KEY, hubAgendaPeriodoPrefix } from '../../queries';
import { useAgendaActions } from '../useAgendaActions';

const mockedResponder = vi.mocked(responderAgenda);
const mockedCancelar = vi.mocked(cancelarRemarcacao);
const mockedIcs = vi.mocked(downloadAgendaIcs);

const ITEM: HubAgendaItem = {
  ocorrencia_id: 10,
  sequencia: 1,
  inicio: '2026-10-20T18:00:00+00:00',
  fim: '2026-10-20T19:00:00+00:00',
  dia_inteiro: false,
  data_inicio_local: '2026-10-20',
  data_fim_local: '2026-10-20',
  tz: 'America/Sao_Paulo',
  titulo: 'Gravação',
  descricao: null,
  local: null,
  link_reuniao: null,
  resposta: null,
  remarcacao: { id: 5 } as unknown as HubAgendaItem['remarcacao'],
};

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData([HUB_AGENDA_KEY, 'tk'], {
    pages: [{ itens: [ITEM], proximo: null }],
    pageParams: [undefined],
  });
  qc.setQueryData([HUB_AGENDA_KEY, 'tk', 'periodo', '2026-10-01'], [ITEM]);
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useAgendaActions(ITEM, 'tk'), { wrapper });
  return { qc, invalidate, ...hook };
}

describe('useAgendaActions', () => {
  beforeEach(() => {
    mockedResponder.mockReset();
    mockedCancelar.mockReset();
    mockedIcs.mockReset();
  });

  it('responder: sends item.inicio, patches the caches, invalidates only the month prefix', async () => {
    const novo = { ...ITEM, resposta: 'sim' as const };
    mockedResponder.mockResolvedValue({ item: novo });
    const { result, qc, invalidate } = setup();
    await act(() => result.current.responder('sim'));
    expect(mockedResponder).toHaveBeenCalledWith('tk', 10, 'sim', ITEM.inicio);
    const data = qc.getQueryData<{ pages: { itens: HubAgendaItem[] }[] }>([HUB_AGENDA_KEY, 'tk']);
    expect(data?.pages[0].itens[0].resposta).toBe('sim');
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: hubAgendaPeriodoPrefix('tk') });
  });

  it('responder: on failure invalidates the agenda and rejects with the server error', async () => {
    mockedResponder.mockRejectedValue(new Error('Evento remarcado'));
    const { result, invalidate } = setup();
    await expect(act(() => result.current.responder('nao'))).rejects.toThrow('Evento remarcado');
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_AGENDA_KEY, 'tk'] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_AGENDA_ITEM_KEY, 'tk'] });
    });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: hubAgendaPeriodoPrefix('tk') });
  });

  it('cancelarPedido: patches the item without its request, invalidates the month prefix', async () => {
    mockedCancelar.mockResolvedValue(undefined as never);
    const { result, qc, invalidate } = setup();
    await act(() => result.current.cancelarPedido(5));
    expect(mockedCancelar).toHaveBeenCalledWith('tk', 5);
    const data = qc.getQueryData<{ pages: { itens: HubAgendaItem[] }[] }>([HUB_AGENDA_KEY, 'tk']);
    expect(data?.pages[0].itens[0].remarcacao).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: hubAgendaPeriodoPrefix('tk') });
  });

  it('cancelarPedido: failure invalidates the agenda and rejects', async () => {
    mockedCancelar.mockRejectedValue(new Error('já resolvido'));
    const { result, invalidate } = setup();
    await expect(act(() => result.current.cancelarPedido(5))).rejects.toThrow('já resolvido');
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_AGENDA_KEY, 'tk'] }),
    );
  });

  it('baixarIcs, icsUrl and recarregar', async () => {
    mockedIcs.mockResolvedValue(undefined as never);
    const { result, invalidate } = setup();
    expect(result.current.icsUrl).toBe('https://x/ocorrencia/10.ics?token=tk');
    await act(() => result.current.baixarIcs());
    expect(mockedIcs).toHaveBeenCalledWith('tk', 10);
    act(() => result.current.recarregar());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_AGENDA_KEY, 'tk'] });
  });
});
