import { useMutation, useQueryClient } from '@tanstack/react-query';
import { agendaIcsUrl, cancelarRemarcacao, downloadAgendaIcs, responderAgenda } from '../api';
import { hubAgendaPeriodoPrefix, invalidateHubAgenda, setHubAgendaItem } from '../queries';
import type { HubAgendaItem } from '../types';

/**
 * The Hub's write actions on one occurrence (answer, cancel a reschedule request, .ics),
 * shared by the web card and the native Agenda screen. Cache rules live here.
 */
export function useAgendaActions(item: HubAgendaItem, token: string) {
  const qc = useQueryClient();

  // Moved, ended or already resolved: the view shows the message; reload what the client sees.
  const falha = () => void invalidateHubAgenda(qc, token);
  // The home calendar reads the month query: patched by setHubAgendaItem, then confirmed
  // with the server. Only the months: refetching the infinite list would spend hub-read hits.
  const atualizado = (novo: HubAgendaItem) => {
    setHubAgendaItem(qc, token, novo);
    void qc.invalidateQueries({ queryKey: hubAgendaPeriodoPrefix(token) });
  };

  // useMutation (not a bare await) so queryClient.isMutating() holds the silent deploy swap.
  const responder = useMutation({
    mutationFn: (v: { resposta: 'sim' | 'nao'; inicioVisto: string }) =>
      responderAgenda(token, item.ocorrencia_id, v.resposta, v.inicioVisto),
    onSuccess: (r) => atualizado(r.item),
    onError: falha,
  });

  const cancelar = useMutation({
    mutationFn: (remarcacaoId: number) => cancelarRemarcacao(token, remarcacaoId),
    onSuccess: () => atualizado({ ...item, remarcacao: null }),
    onError: falha,
  });

  // useMutation so a login_required answer reaches the cache-level handler.
  const baixarIcs = useMutation({
    mutationFn: () => downloadAgendaIcs(token, item.ocorrencia_id),
  });

  return {
    responder: async (resposta: 'sim' | 'nao') => {
      await responder.mutateAsync({ resposta, inicioVisto: item.inicio });
    },
    cancelarPedido: async (remarcacaoId: number) => {
      await cancelar.mutateAsync(remarcacaoId);
    },
    baixarIcs: async () => {
      await baixarIcs.mutateAsync();
    },
    icsUrl: agendaIcsUrl(token, item.ocorrencia_id),
    recarregar: falha,
  };
}
