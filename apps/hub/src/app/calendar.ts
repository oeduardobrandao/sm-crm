import { sanitizeExternalUrl } from '../lib/security';
import type { AgendaItemBase } from '../types';
import { getHubNative, hasHubNativeMethod } from './hubNative';
import { isHubAppNative } from './mode';

/**
 * iOS 16 refused calendar access (the plugin rejects with code DENIED). The page toasts
 * `hubApp:calendar.denied`, which points to the device's Settings.
 */
export class CalendarDeniedError extends Error {
  readonly code = 'DENIED';
  constructor() {
    super('Calendar access denied');
    this.name = 'CalendarDeniedError';
  }
}

/** The `hubApp` key a page toasts for an `addToCalendar` rejection. */
export function calendarErrorKey(err: unknown): 'calendar.denied' | 'calendar.failed' {
  return err instanceof CalendarDeniedError ? 'calendar.denied' : 'calendar.failed';
}

function isDenied(err: unknown): boolean {
  return !!err && typeof err === 'object' && 'code' in err && err.code === 'DENIED';
}

/** The description, then the meeting-link line, as the .ics feed and the CRM write them. */
function notesOf(item: AgendaItemBase, linkLabel: string): string | undefined {
  const notes = [
    item.descricao?.trim() || null,
    item.link_reuniao ? `${linkLabel}: ${item.link_reuniao}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');
  return notes || undefined;
}

/**
 * "Adicionar ao calendário". In the Mesaas Hub shell: the system "New Event" screen filled with
 * the occurrence (the mapping of the CRM's baixarIcs.ts: all-day events by their local days, end
 * already exclusive; timed ones by their instants), resolving `added` or `cancelled`. Outside
 * the shell, or in a binary without the method, it runs `fallback` (the .ics download) and
 * resolves `fallback`. `linkLabel` is the translated "Link da reunião".
 *
 * Rejects on failure, for the page to toast `calendarErrorKey(err)`: a CalendarDeniedError on an
 * iOS 16 refusal, else the original error (a failing `fallback` included). React-free.
 */
export async function addToCalendar(
  item: AgendaItemBase,
  fallback: () => Promise<void>,
  linkLabel: string,
): Promise<'added' | 'cancelled' | 'fallback'> {
  const plugin = isHubAppNative() && hasHubNativeMethod('addCalendarEvent') ? getHubNative() : null;
  if (!plugin) {
    await fallback();
    return 'fallback';
  }
  const link = item.link_reuniao ? sanitizeExternalUrl(item.link_reuniao) : '#';
  try {
    const result = await plugin.addCalendarEvent({
      title: item.titulo,
      notes: notesOf(item, linkLabel),
      location: item.local?.trim() || undefined,
      url: link === '#' ? undefined : link,
      allDay: item.dia_inteiro,
      ...(item.dia_inteiro
        ? { startDay: item.data_inicio_local, endDay: item.data_fim_local }
        : { start: item.inicio, end: item.fim }),
    });
    return result?.saved ? 'added' : 'cancelled';
  } catch (err) {
    if (isDenied(err)) throw new CalendarDeniedError();
    throw err;
  }
}
