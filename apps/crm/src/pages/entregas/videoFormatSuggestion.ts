import { mediaOrientacao, type DisplayFormat } from '@mesaas/platforms';
import type { TFunction } from 'i18next';
import type { PostMedia } from '@/store';
import { TIPO_LABELS } from './postLabels';

export type VideoFormat = 'reels' | 'video_horizontal';

/** The video format that matches the post's only file, when the post is set to another one.
 *  Null when there is nothing to suggest: Stories and carousels, zero or several files, an
 *  image, a lost file, a (nearly) square video or one with no measured size. */
export function suggestedVideoFormat(
  formato: DisplayFormat,
  media: PostMedia[],
): VideoFormat | null {
  if (formato === 'stories' || formato === 'carrossel' || media.length !== 1) return null;
  const [file] = media;
  if (file.kind !== 'video' || file.media_lost_at) return null;
  const orientacao = mediaOrientacao(file.width, file.height);
  if (!orientacao) return null;
  const match: VideoFormat = orientacao === 'horizontal' ? 'video_horizontal' : 'reels';
  return match === formato ? null : match;
}

const KNOWN_RATIOS: readonly [label: string, value: number][] = [
  ['16:9', 16 / 9],
  ['9:16', 9 / 16],
  ['4:5', 4 / 5],
  ['3:4', 3 / 4],
  ['1,91:1', 1.91],
];

/** The known ratio within 2% of the file's, e.g. "16:9". */
export function ratioLabel(width: number, height: number): string | null {
  if (!(width > 0) || !(height > 0)) return null;
  const ratio = width / height;
  return KNOWN_RATIOS.find(([, known]) => Math.abs(ratio / known - 1) <= 0.02)?.[0] ?? null;
}

/** What the suggestion says, shown in its card and announced by the gallery. */
export function suggestionText(
  t: TFunction<'posts'>,
  media: PostMedia,
  formato: DisplayFormat,
  suggested: VideoFormat,
): { title: string; body: string } {
  const horizontal = suggested === 'video_horizontal';
  const known = ratioLabel(media.width ?? 0, media.height ?? 0);
  const ratio = known === '1,91:1' ? t('mediaAdjustment.landscapeRatio') : known;
  const title = ratio
    ? t(
        horizontal
          ? 'mediaGallery.videoFormat.titleHorizontalRatio'
          : 'mediaGallery.videoFormat.titleVerticalRatio',
        { ratio },
      )
    : t(
        horizontal
          ? 'mediaGallery.videoFormat.titleHorizontal'
          : 'mediaGallery.videoFormat.titleVertical',
      );
  return { title, body: t('mediaGallery.videoFormat.body', { formato: TIPO_LABELS[formato] }) };
}

// ── "Manter assim" ─────────────────────────────────────────────────────────────
// Per browser: `postId:fileId:formato`, newest last. The Set keeps the choice for the
// session when storage is blocked or full. Storage is only touched inside the functions:
// this module is also evaluated in Node at prerender.

const STORAGE_KEY = 'mesaas:video-orientacao-dismissed';
const MAX_ENTRIES = 200;
const sessionDismissed = new Set<string>();

const entryOf = (postId: number, fileId: number, formato: DisplayFormat) =>
  `${postId}:${fileId}:${formato}`;

function readStored(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((e): e is string => typeof e === 'string') : [];
  } catch {
    return [];
  }
}

export function isSuggestionDismissed(
  postId: number,
  fileId: number,
  formato: DisplayFormat,
): boolean {
  const entry = entryOf(postId, fileId, formato);
  return sessionDismissed.has(entry) || readStored().includes(entry);
}

export function dismissSuggestion(postId: number, fileId: number, formato: DisplayFormat): void {
  const entry = entryOf(postId, fileId, formato);
  sessionDismissed.add(entry);
  const next = [...readStored().filter((e) => e !== entry), entry].slice(-MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Blocked or full storage: the Set above still hides it until the page reloads.
  }
}
