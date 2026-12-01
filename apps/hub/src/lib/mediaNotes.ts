import type { TFunction } from 'i18next';
import { formatMoment } from '@mesaas/ui/mediaPins/geometry';
import type { HubMediaNote, HubPost } from '../types';

/** Mirrors hub-approve's HUB_VISIBLE_STATUSES: the statuses a client can see (and so write on). */
const NOTE_WRITABLE_STATUSES: ReadonlySet<HubPost['status']> = new Set([
  'enviado_cliente',
  'aprovado_cliente',
  'correcao_cliente',
  'agendado',
  'postado',
  'falha_publicacao',
]);

export function notesForPost(all: HubMediaNote[], postId: number): HubMediaNote[] {
  return all.filter((n) => n.post_id === postId);
}

/** Every open note, previous versions included: they still await the team's answer. */
export function openNoteCount(notes: HubMediaNote[]): number {
  return notes.filter((n) => n.status === 'open').length;
}

/** Open notes per current link id. Previous-version notes have no link and are left out. */
export function openCountByLink(notes: HubMediaNote[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const n of notes) {
    if (n.status !== 'open' || n.is_previous_version || n.link_id === null) continue;
    counts.set(n.link_id, (counts.get(n.link_id) ?? 0) + 1);
  }
  return counts;
}

/** The client may comment only on a post it can see that is not back with the agency. */
export function canWriteNotes(post: HubPost): boolean {
  return NOTE_WRITABLE_STATUSES.has(post.status) && !post.em_producao;
}

/**
 * "Slide 3 · ponto 1", "0:42 · ponto na cena", "Slide 2 (versão anterior)".
 * `pointNumber` is the pin's 1-based position among the slide's pinned notes: the note
 * alone cannot know it, so without it a pinned image note falls back to the slide label.
 */
export function anchorLabel(
  note: HubMediaNote,
  t: TFunction<'hubPosts'>,
  pointNumber?: number,
): string {
  const pinned = note.x !== null && note.y !== null;
  const parts: string[] = [];
  if (note.media_kind === 'video' && note.t_seconds !== null) {
    parts.push(formatMoment(note.t_seconds));
    if (pinned) parts.push(t('mediaNotes.pointInScene'));
  } else {
    // An image note, or a video note with no moment: both sit on a slide position.
    parts.push(t('mediaNotes.slide', { n: note.slide_index + 1 }));
    if (pinned && pointNumber !== undefined) parts.push(t('mediaNotes.point', { n: pointNumber }));
  }
  const label = parts.join(' · ');
  return note.is_previous_version ? `${label} (${t('mediaNotes.previousVersion')})` : label;
}

/**
 * What the client may do on one slide: pin a spot (image) or comment on a moment (video).
 * Staff, a lost file, a status the client cannot write on and a post back in production
 * all turn both off.
 */
export function slideNoteAbility(
  post: HubPost,
  index: number,
  readOnly: boolean,
): { pin: boolean; moment: boolean } {
  const media = post.media[index];
  const writable = !readOnly && canWriteNotes(post) && !!media && !media.media_lost_at;
  return {
    pin: writable && media.kind === 'image',
    moment: writable && media.kind === 'video',
  };
}

/** Index of the first slide that carries an open note of the post's current media; 0 when none. */
export function firstOpenNoteIndex(post: HubPost, notes: HubMediaNote[]): number {
  const open = new Set<number>();
  for (const n of notes) {
    if (n.post_id !== post.id || n.status !== 'open' || n.link_id === null) continue;
    open.add(n.link_id);
  }
  const index = post.media.findIndex((m) => open.has(m.id));
  return index < 0 ? 0 : index;
}
