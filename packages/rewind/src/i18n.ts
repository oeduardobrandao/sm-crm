// The player's own translator over packages/i18n/locales/*/rewind.json. The player renders in the
// rewind's language (a prop), never the app's i18next state, so it works the same in the CRM,
// the Hub web and the Hub app. `_one` keys are the singular, picked when `count === 1`.
import pt from '../../i18n/locales/pt/rewind.json';
import en from '../../i18n/locales/en/rewind.json';

export type RewindLang = 'pt' | 'en';

type Tree = { [k: string]: string | string[] | Tree };
const CATALOGS: Record<RewindLang, Tree> = { pt: pt as Tree, en: en as Tree };

export function normalizeRewindLang(value: unknown): RewindLang {
  return value === 'en' ? 'en' : 'pt';
}

export function intlLocale(lang: RewindLang): string {
  return lang === 'en' ? 'en-US' : 'pt-BR';
}

function lookup(lang: RewindLang, key: string): string | string[] | Tree | undefined {
  let node: string | string[] | Tree | undefined = CATALOGS[lang];
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string' || Array.isArray(node)) return undefined;
    node = node[part];
  }
  return node;
}

export function hasRewindKey(lang: RewindLang, key: string): boolean {
  return typeof lookup(lang, key) === 'string';
}

export type Vars = Record<string, string | number>;

/** Translated string with `{{var}}` filled. A missing key returns the key (tests catch it). */
export function rt(lang: RewindLang, key: string, vars?: Vars): string {
  let value = lookup(lang, key);
  if (vars?.count === 1) {
    const one = lookup(lang, `${key}_one`);
    if (typeof one === 'string') value = one;
  }
  if (typeof value !== 'string') return key;
  if (!vars) return value;
  return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    vars[name] === undefined ? '' : String(vars[name]),
  );
}

/** One entry of a list key (weekday, month...). */
export function rtList(lang: RewindLang, key: string, index: number): string {
  const value = lookup(lang, key);
  return Array.isArray(value) ? (value[index] ?? '') : '';
}
