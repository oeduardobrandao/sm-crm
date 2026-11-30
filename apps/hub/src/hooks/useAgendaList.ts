import { useMemo } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { compararInicio } from '../pages/agenda/formatar';
import { hubAgendaItemQuery, hubAgendaQuery, HUB_AGENDA_KEY } from '../queries';
import type { HubAgendaItem } from '../types';

/** `?ocorrencia=` -> a positive id, or null. */
export function parseOcorrencia(raw: string | null): number | null {
  if (!raw) return null;
  const n = parseInt(raw, 10);
  return isNaN(n) || n <= 0 ? null : n;
}

/**
 * The shared Agenda list: pages merged with the deep-link occurrence, sorted, and split around
 * `agora` (injected so every card and both sections agree on past/future).
 * Imports nothing from api.ts: it goes through the query options in queries.ts.
 */
export function useAgendaList(
  token: string,
  opts: { enabled: boolean; alvo: number | null; agora: number },
) {
  const { enabled, alvo, agora } = opts;
  const qc = useQueryClient();

  const lista = useInfiniteQuery({ ...hubAgendaQuery(token), enabled });
  const carregados = useMemo(() => lista.data?.pages.flatMap((p) => p.itens) ?? [], [lista.data]);
  const alvoCarregado = alvo !== null && carregados.some((i) => i.ocorrencia_id === alvo);

  // Deep link to an occurrence beyond the first page(s): fetch it on its own.
  const alvoQuery = useQuery({
    ...hubAgendaItemQuery(token, alvo ?? 0),
    enabled: enabled && alvo !== null && lista.isSuccess && !alvoCarregado,
  });

  const itens = useMemo(() => {
    const porId = new Map<number, HubAgendaItem>();
    for (const i of carregados) porId.set(i.ocorrencia_id, i);
    if (alvoQuery.data && !porId.has(alvoQuery.data.ocorrencia_id)) {
      porId.set(alvoQuery.data.ocorrencia_id, alvoQuery.data);
    }
    return [...porId.values()].sort(compararInicio);
  }, [carregados, alvoQuery.data]);

  const proximos = itens.filter((i) => Date.parse(i.fim) > agora);
  // Most recent first: the client looks back from today.
  const anteriores = itens.filter((i) => Date.parse(i.fim) <= agora).reverse();
  const alvoNosAnteriores = alvo !== null && anteriores.some((i) => i.ocorrencia_id === alvo);
  const alvoIndisponivel = alvo !== null && !alvoCarregado && alvoQuery.isError;
  const alvoItem =
    alvo === null
      ? null
      : (carregados.find((i) => i.ocorrencia_id === alvo) ?? alvoQuery.data ?? null);
  // Pending only while the target can still arrive: a disabled hook or a failed list never
  // fetches it, so the caller must not wait on it.
  const alvoPendente =
    enabled && alvo !== null && alvoItem === null && !alvoIndisponivel && !lista.isError;

  return {
    isLoading: lista.isLoading,
    isError: lista.isError,
    error: lista.error as Error | null,
    retry: () => void qc.invalidateQueries({ queryKey: [HUB_AGENDA_KEY, token] }),
    itens,
    proximos,
    anteriores,
    alvoItem,
    alvoPendente,
    alvoIndisponivel,
    alvoNosAnteriores,
    hasMore: lista.hasNextPage === true,
    isLoadingMore: lista.isFetchingNextPage,
    loadMore: () => void lista.fetchNextPage(),
  };
}
