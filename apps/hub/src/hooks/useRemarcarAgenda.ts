import { useMutation, useQueryClient } from '@tanstack/react-query';
import { remarcarAgenda } from '../api';
import { setHubAgendaItem } from '../queries';
import type { HubAgendaItem } from '../types';

/**
 * "Pedir para remarcar" mutation. On success the returned item is written to the caches and
 * `onSuccess` runs; on failure `onErro` gets the server message (null when empty).
 */
export function useRemarcarAgenda(
  item: HubAgendaItem,
  token: string,
  opts: { onSuccess: () => void; onErro: (message: string | null) => void },
) {
  const qc = useQueryClient();
  const remarcar = useMutation({
    mutationFn: (v: { data: string; hora: string | null; mensagem: string }) =>
      remarcarAgenda(token, item.ocorrencia_id, v.data, v.hora, v.mensagem),
    onSuccess: (r) => {
      setHubAgendaItem(qc, token, r.item);
      opts.onSuccess();
    },
    onError: (e: Error) => opts.onErro(e.message || null),
  });
  return {
    enviar: (v: { data: string; hora: string | null; mensagem: string }) => remarcar.mutate(v),
    isPending: remarcar.isPending,
  };
}
