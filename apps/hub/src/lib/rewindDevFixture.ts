// Dev only: a published client rewind from the spec fixtures, so the Hub screens can be checked
// before `hub-rewind` is deployed. `localStorage['mesaas:rewind-fixtures']`: '1' = full client
// fixture, 'thin' = the thin one, 'en' / 'thin-en' = the same in English (the workspace language).
import type { HubRewind } from '../api';

/** The fixture rewind, or undefined when fixture mode is off. */
export async function devHubRewind(): Promise<HubRewind | null | undefined> {
  let mode: string | null = null;
  try {
    mode = localStorage.getItem('mesaas:rewind-fixtures');
  } catch {
    return undefined;
  }
  if (!mode || !['1', 'thin', 'en', 'thin-en'].includes(mode)) return undefined;
  const mod = mode.startsWith('thin')
    ? await import('@mesaas/rewind/fixtures/cliente-thin.json')
    : await import('@mesaas/rewind/fixtures/cliente.json');
  return {
    id: 'dev-fixture',
    year: mod.default.year,
    published_at: '2026-12-28T12:00:00Z',
    snapshot: mod.default as HubRewind['snapshot'],
    hidden_slides: [],
  };
}

/** The language the fixture mode asks for, when it asks for one. */
export function devRewindLang(): 'en' | null {
  if (!import.meta.env.DEV) return null;
  try {
    return localStorage.getItem('mesaas:rewind-fixtures')?.endsWith('en') ? 'en' : null;
  } catch {
    return null;
  }
}
