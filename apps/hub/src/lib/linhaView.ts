import type { TFunction } from 'i18next';
import { DISPLAY_FORMATS, displayFormat, type DisplayFormat } from '@mesaas/platforms';
import type { HubLinha, HubLinhaResposta } from '../types';
import { monthName } from '../pages/aprovacoes/linhaFormat';
import {
  currentPeriodo,
  groupByWeek,
  type LinhaWeek,
  type LinhaWeekGroup,
} from '../pages/aprovacoes/linhaWeeks';

/** The order the format counts are listed in. */
export const LINHA_FORMATOS: readonly DisplayFormat[] = DISPLAY_FORMATS;

/**
 * A comment of the client in the current rodada (the GET returns only that rodada), whatever
 * its acao: team replies never count. The server's "a comment is required unless..." rules use
 * the same predicate, per linha and per row (§13.2).
 */
export function isClientComment(r: HubLinhaResposta): boolean {
  return !r.is_workspace_user && !!r.comentario?.trim();
}

/** The finish refused because a row has an ajuste (409 from a stale tab). */
export function isItensComAjustes(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'itens_com_ajustes';
}

/**
 * Past months already decided sit under "Anteriores". Everything else, the linhas waiting
 * for the client and the decided ones of this month or later, stays in view so the client
 * sees the outcome of what they just sent.
 */
export function splitLinhas(
  linhas: HubLinha[],
  now: Date = new Date(),
): { main: HubLinha[]; previous: HubLinha[] } {
  const current = currentPeriodo(now);
  const byPeriodo = (a: HubLinha, b: HubLinha) => a.periodo.localeCompare(b.periodo);
  const isPrevious = (l: HubLinha) =>
    l.status !== 'enviada' && l.periodo.slice(0, 7) < current.slice(0, 7);
  const main = linhas.filter((l) => !isPrevious(l));
  return {
    main: [
      ...main.filter((l) => l.status === 'enviada').sort(byPeriodo),
      ...main.filter((l) => l.status !== 'enviada').sort(byPeriodo),
    ],
    previous: linhas.filter(isPrevious).sort((a, b) => byPeriodo(b, a)),
  };
}

export interface LinhaSummary {
  total: number;
  aprovados: number;
  comAjuste: number;
  pendentes: number;
  /** A row is in ajuste: the finish can only be "Enviar ajustes" (the server refuses aprovado). */
  hasAjuste: boolean;
  /** Client comments in the current rodada, on the linha or on any row. */
  clientComments: number;
  /** Only the formats present, in LINHA_FORMATOS order. */
  formatos: { f: DisplayFormat; n: number }[];
  /** Notes on the whole linha (team replies included) that carry text. */
  generalNotes: HubLinhaResposta[];
}

export function linhaSummary(linha: HubLinha): LinhaSummary {
  const total = linha.itens.length;
  const aprovados = linha.itens.filter((i) => i.aprovacao === 'aprovado').length;
  const comAjuste = linha.itens.filter((i) => i.aprovacao === 'ajustes').length;
  return {
    total,
    aprovados,
    comAjuste,
    pendentes: total - aprovados - comAjuste,
    hasAjuste: comAjuste > 0,
    clientComments: linha.respostas.filter(isClientComment).length,
    formatos: LINHA_FORMATOS.map((f) => ({
      f,
      n: linha.itens.filter((i) => displayFormat(i.tipo, i.video_orientacao) === f).length,
    })).filter((c) => c.n > 0),
    generalNotes: linha.respostas.filter((r) => r.item_id === null && !!r.comentario?.trim()),
  };
}

/** The notes of one row that carry text, team replies included. */
export function itemNotes(linha: HubLinha, itemId: string): HubLinhaResposta[] {
  return linha.respostas.filter((r) => r.item_id === itemId && !!r.comentario?.trim());
}

/** The client already commented on this row in the current rodada (§13.2). */
export function itemHasClientComment(linha: HubLinha, itemId: string): boolean {
  return linha.respostas.some((r) => r.item_id === itemId && isClientComment(r));
}

/** The linha's rows grouped by week, labelled through the hubLinha copy. */
export function linhaWeeks(
  linha: HubLinha,
  lang: string,
  t: TFunction<'hubLinha'>,
): LinhaWeekGroup[] {
  const formatWeek = (w: LinhaWeek) => {
    if (w.semData) return t('semData');
    const mes = monthName(w.mes, lang);
    if (w.mesInicio === w.mes) return t('semana', { inicio: w.inicio, fim: w.fim, mes });
    const mesInicio = monthName(w.mesInicio, lang);
    return t('semanaEntreMeses', { inicio: w.inicio, mesInicio, fim: w.fim, mes });
  };
  return groupByWeek(linha.itens, linha.periodo, formatWeek);
}
