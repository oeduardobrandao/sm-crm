// The share image's file name. Kept apart from shareCard.ts, which loads the display font.
import { rt, type RewindLang } from './i18n';
import type { RewindSnapshot } from './types';

/** "rewind-2026-clinica-vila-verde.png". */
export function shareFilename(snapshot: RewindSnapshot, lang: RewindLang): string {
  const slug = snapshot.subject.name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const base = rt(lang, 'share.filename', { year: snapshot.year });
  return `${slug ? `${base}-${slug}` : base}.png`;
}
