import { selo, type T } from '../../../pages/agenda/agendaTexto';
import type { HubAgendaItem } from '../../../types';

export type BadgeTone = 'ok' | 'no' | 'wait' | 'none';

/** The answer badge of a list row: the web card's `selo` text, toned for the app's classes. */
export function badgeOf(
  item: Pick<HubAgendaItem, 'resposta' | 'fim'>,
  agora: number,
  t: T,
): { text: string; tone: BadgeTone } {
  const s = selo(item, Date.parse(item.fim) <= agora, t);
  const tone: BadgeTone =
    s.semantic === 'ok'
      ? 'ok'
      : s.semantic === 'fix'
        ? 'no'
        : s.semantic === 'wait'
          ? 'wait'
          : 'none';
  return { text: s.texto, tone };
}

/** `hub-app-agenda__badge` plus its tone modifier (none: the base colour). */
export function badgeClass(tone: BadgeTone): string {
  return tone === 'none'
    ? 'hub-app-agenda__badge'
    : `hub-app-agenda__badge hub-app-agenda__badge--${tone}`;
}
