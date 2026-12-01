import type { HubAgendaItem } from '../../types';
import { diaLocal, paredeNoFuso, sugestaoNoPassado } from './formatar';

export const MAX_MENSAGEM_REMARCAR = 1000;

/** The occurrence's current wall time in its own tz (all-day: no time). */
export function valoresAtuais(item: HubAgendaItem): { data: string; hora: string | null } {
  return item.dia_inteiro
    ? { data: diaLocal(item), hora: null }
    : paredeNoFuso(item.inicio, item.tz);
}

export type ErroRemarcar = 'obrigatorio' | 'igual' | 'passado';

/**
 * Checks a reschedule suggestion typed as wall time in the occurrence's tz.
 * The server still re-checks; this only spares an obvious round trip.
 */
export function validarRemarcacao(
  item: HubAgendaItem,
  data: string,
  hora: string,
): ErroRemarcar | null {
  const atual = valoresAtuais(item);
  const h = item.dia_inteiro ? null : hora;
  if (!data || (!item.dia_inteiro && !h)) return 'obrigatorio';
  if (data === atual.data && h === atual.hora) return 'igual';
  if (sugestaoNoPassado(data, h, item.tz)) return 'passado';
  return null;
}
