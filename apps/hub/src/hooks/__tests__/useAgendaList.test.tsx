import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubAgendaItem, HubAgendaResponse } from '../../types';

vi.mock('../../api', () => ({
  fetchAgenda: vi.fn(),
  fetchAgendaItem: vi.fn(),
}));

import { fetchAgenda, fetchAgendaItem } from '../../api';
import { parseOcorrencia, useAgendaList } from '../useAgendaList';

const mockedLista = vi.mocked(fetchAgenda);
const mockedItem = vi.mocked(fetchAgendaItem);

function ev(id: number, inicio: string, fim: string): HubAgendaItem {
  return {
    ocorrencia_id: id,
    sequencia: 1,
    inicio,
    fim,
    dia_inteiro: false,
    data_inicio_local: inicio.slice(0, 10),
    data_fim_local: fim.slice(0, 10),
    tz: 'America/Sao_Paulo',
    titulo: `Evento ${id}`,
    descricao: null,
    local: null,
    link_reuniao: null,
    resposta: null,
    remarcacao: null,
  };
}

const AGORA = Date.parse('2026-10-10T12:00:00Z');
const PASSADO = ev(1, '2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z');
const PASSADO2 = ev(2, '2026-10-05T10:00:00Z', '2026-10-05T11:00:00Z');
const FUTURO = ev(3, '2026-10-20T10:00:00Z', '2026-10-20T11:00:00Z');
const FUTURO2 = ev(4, '2026-10-15T10:00:00Z', '2026-10-15T11:00:00Z');

function page(itens: HubAgendaItem[], proximo: HubAgendaResponse['proximo'] = null) {
  return { itens, proximo };
}

function setup(opts: { enabled?: boolean; alvo?: number | null } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(
    () =>
      useAgendaList('tk', {
        enabled: opts.enabled ?? true,
        alvo: opts.alvo ?? null,
        agora: AGORA,
      }),
    { wrapper },
  );
}

describe('parseOcorrencia', () => {
  it('accepts positive integers only', () => {
    expect(parseOcorrencia('12')).toBe(12);
    expect(parseOcorrencia(null)).toBeNull();
    expect(parseOcorrencia('')).toBeNull();
    expect(parseOcorrencia('abc')).toBeNull();
    expect(parseOcorrencia('0')).toBeNull();
    expect(parseOcorrencia('-3')).toBeNull();
  });
});

describe('useAgendaList', () => {
  beforeEach(() => {
    mockedLista.mockReset();
    mockedItem.mockReset();
  });

  it('sorts the list and splits it around the injected "now"', async () => {
    mockedLista.mockResolvedValue(page([FUTURO, PASSADO2, FUTURO2, PASSADO]));
    const { result } = setup();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.itens.map((i) => i.ocorrencia_id)).toEqual([1, 2, 4, 3]);
    expect(result.current.proximos.map((i) => i.ocorrencia_id)).toEqual([4, 3]);
    // Most recent first.
    expect(result.current.anteriores.map((i) => i.ocorrencia_id)).toEqual([2, 1]);
    expect(result.current.alvoPendente).toBe(false);
    expect(result.current.alvoItem).toBeNull();
    expect(mockedItem).not.toHaveBeenCalled();
  });

  it('does not fetch while disabled', () => {
    const { result } = setup({ enabled: false, alvo: 9 });
    expect(mockedLista).not.toHaveBeenCalled();
    expect(result.current.alvoPendente).toBe(false);
  });

  it('never leaves a target pending when the list itself fails', async () => {
    mockedLista.mockRejectedValue(new Error('boom'));
    const { result } = setup({ alvo: 9 });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mockedItem).not.toHaveBeenCalled();
    expect(result.current.alvoPendente).toBe(false);
  });

  it('fetches a target outside the pages only after the list succeeded, and merges it', async () => {
    mockedLista.mockResolvedValue(page([FUTURO]));
    mockedItem.mockResolvedValue({ item: PASSADO });
    const { result } = setup({ alvo: 1 });
    expect(mockedItem).not.toHaveBeenCalled();
    expect(result.current.alvoPendente).toBe(true);
    await waitFor(() => expect(result.current.alvoItem?.ocorrencia_id).toBe(1));
    expect(mockedItem).toHaveBeenCalledWith('tk', 1);
    expect(result.current.itens.map((i) => i.ocorrencia_id)).toEqual([1, 3]);
    expect(result.current.alvoNosAnteriores).toBe(true);
    expect(result.current.alvoPendente).toBe(false);
    expect(result.current.alvoIndisponivel).toBe(false);
  });

  it('does not fetch a target that is already in the list', async () => {
    mockedLista.mockResolvedValue(page([FUTURO, PASSADO]));
    const { result } = setup({ alvo: 3 });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockedItem).not.toHaveBeenCalled();
    expect(result.current.alvoItem?.ocorrencia_id).toBe(3);
    expect(result.current.alvoNosAnteriores).toBe(false);
  });

  it('flags an unavailable target and clears the pending state', async () => {
    mockedLista.mockResolvedValue(page([FUTURO]));
    mockedItem.mockRejectedValue(new Error('not found'));
    const { result } = setup({ alvo: 99 });
    await waitFor(() => expect(result.current.alvoIndisponivel).toBe(true));
    expect(result.current.alvoPendente).toBe(false);
    expect(result.current.alvoItem).toBeNull();
  });

  it('pages with hasMore / loadMore', async () => {
    mockedLista.mockImplementation(async (_t, apos) =>
      apos ? page([FUTURO2]) : page([FUTURO], { inicio: FUTURO.inicio, id: FUTURO.ocorrencia_id }),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.itens).toHaveLength(2));
    expect(result.current.hasMore).toBe(false);
    expect(result.current.isLoadingMore).toBe(false);
  });

  it('surfaces a list error and retries through the agenda prefix', async () => {
    mockedLista.mockRejectedValueOnce(new Error('boom'));
    mockedLista.mockResolvedValue(page([FUTURO]));
    const { result } = setup();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('boom');
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.itens).toHaveLength(1));
    expect(result.current.isError).toBe(false);
  });
});
