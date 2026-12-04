// The language a rewind plays in. React-free and catalog-free, so entry points (cards, hooks)
// can read it without pulling the copy catalogs or the player.
export type RewindLang = 'pt' | 'en';

export function normalizeRewindLang(value: unknown): RewindLang {
  return value === 'en' ? 'en' : 'pt';
}

export function intlLocale(lang: RewindLang): string {
  return lang === 'en' ? 'en-US' : 'pt-BR';
}
