import type { PillSemantic, PillTone } from '../../components/StatusPill';
import type { AgendaItemBase } from '../../types';
import type { Quando } from './formatar';

/** The `t` of useTranslation('hubAgenda'), narrowed to the call shape used here. */
export type T = (key: string, fallback: string, opts?: Record<string, unknown>) => string;

export function localeDe(language: string): string {
  return language === 'en' ? 'en-US' : 'pt-BR';
}

/** "qui., 9 de out. · 14:00 às 15:00 (America/Manaus)", or without the day under a day heading. */
export function textoQuando(q: Quando, t: T, comDia: boolean): string {
  let texto: string;
  if (q.diaInteiro) {
    texto = q.diaFim
      ? t('quando.diaInteiroPeriodo', '{{inicio}} a {{fim}} · Dia inteiro', {
          inicio: q.dia,
          fim: q.diaFim,
        })
      : comDia
        ? t('quando.diaInteiroDia', '{{dia}} · Dia inteiro', { dia: q.dia })
        : t('quando.diaInteiro', 'Dia inteiro');
  } else if (q.diaFim) {
    texto = t('quando.horarioPeriodo', '{{dia}}, {{inicio}} até {{diaFim}}, {{fim}}', {
      dia: q.dia,
      inicio: q.horaInicio,
      diaFim: q.diaFim,
      fim: q.horaFim,
    });
  } else {
    const horas = t('quando.horario', '{{inicio}} às {{fim}}', {
      inicio: q.horaInicio,
      fim: q.horaFim,
    });
    texto = comDia ? `${q.dia} · ${horas}` : horas;
  }
  return q.fuso ? `${texto} (${q.fuso})` : texto;
}

/** Overrides for the answer badge (the invite page says "Você confirmou", the Hub "Confirmado"). */
export interface AgendaCardRotulos {
  seloSim?: string;
  seloNao?: string;
  seloAguardando?: string;
  seloSemResposta?: string;
}

export function selo(
  item: Pick<AgendaItemBase, 'resposta'>,
  encerrado: boolean,
  t: T,
  rotulos: AgendaCardRotulos = {},
): { tone: PillTone; semantic: PillSemantic; texto: string } {
  if (item.resposta === 'sim')
    return {
      tone: 'accent',
      semantic: 'ok',
      texto: rotulos.seloSim ?? t('selo.sim', 'Confirmado'),
    };
  if (item.resposta === 'nao')
    return {
      tone: 'danger',
      semantic: 'fix',
      texto: rotulos.seloNao ?? t('selo.nao', 'Você recusou'),
    };
  return encerrado
    ? {
        tone: 'neutral',
        semantic: 'neutral',
        texto: rotulos.seloSemResposta ?? t('selo.semResposta', 'Sem resposta'),
      }
    : {
        tone: 'neutral',
        semantic: 'wait',
        texto: rotulos.seloAguardando ?? t('selo.aguardando', 'Aguardando sua resposta'),
      };
}
