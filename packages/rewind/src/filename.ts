// The share image's file name. Kept apart from shareCard.ts, which loads the display font.
import { rt, type RewindLang } from './i18n';
import type { RewindSnapshot } from './types';

/** "rewind-2026-clinica-vila-verde.png", with the screen ("-top-post") for any but the summary. */
export function shareFilename(snapshot: RewindSnapshot, lang: RewindLang, screen?: string): string {
  const slug = snapshot.subject.name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const base = rt(lang, 'share.filename', { year: snapshot.year });
  const suffix = screen ? `-${screen.replace(/_/g, '-')}` : '';
  return `${slug ? `${base}-${slug}` : base}${suffix}.png`;
}
