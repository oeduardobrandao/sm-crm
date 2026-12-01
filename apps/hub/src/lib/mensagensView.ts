import type { MensagemFeedItem } from '../types';

export const MENSAGENS_PAGE_SIZE = 50;

export function itemKey(m: MensagemFeedItem): string {
  return `${m.source}-${m.item_id}`;
}

/** Centered event row: commentless approvals/corrections and edit suggestions. */
export function isEventRow(m: MensagemFeedItem): boolean {
  if (m.source === 'edit_suggestion') return true;
  return m.source === 'post_feedback' && m.action !== 'mensagem' && !m.content?.trim();
}

export type EventKind = 'editSuggestion' | 'approved' | 'correctionRequested';

export function eventKind(m: MensagemFeedItem): EventKind {
  if (m.source === 'edit_suggestion') return 'editSuggestion';
  return m.action === 'aprovado' ? 'approved' : 'correctionRequested';
}

export type MediaNoteKind = 'mediaNote' | 'mediaNoteReply' | null;

/** Media-note rows read as bubbles with a small label above, never as event rows. */
export function mediaNoteKind(m: MensagemFeedItem): MediaNoteKind {
  if (m.source === 'media_note') return 'mediaNote';
  if (m.source === 'media_note_reply') return 'mediaNoteReply';
  return null;
}

export function postSuffixKind(m: MensagemFeedItem): 'correction' | 'approved' | null {
  if (m.action === 'correcao') return 'correction';
  if (m.action === 'aprovado') return 'approved';
  return null;
}

/** Another logged-in person of the same client, else null. The viewer's own rows stay unlabeled. */
export function otherPersonName(m: MensagemFeedItem): string | null {
  const mine = !m.is_workspace_user;
  return mine && m.client_person_name && m.is_mine !== true ? m.client_person_name : null;
}

export interface DayGroup {
  /** 'YYYY-MM-DD' in local time (or whatever `dayKey` returns). */
  key: string;
  items: MensagemFeedItem[];
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const defaultDayKey = (iso: string) => localDayKey(new Date(iso));

/** Groups consecutive items by day, keeping the given order. */
export function groupByDay(
  items: MensagemFeedItem[],
  dayKey: (iso: string) => string = defaultDayKey,
): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const key = dayKey(item.created_at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, items: [item] });
  }
  return groups;
}

export function dayLabelKind(key: string, now: Date): 'today' | 'yesterday' | 'date' {
  if (key === localDayKey(now)) return 'today';
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === localDayKey(y)) return 'yesterday';
  return 'date';
}
