// Rewind (year in review): calls the `rewind` edge function with the user's JWT. The table is
// service-role only; the CRM never reads it directly. Response parsing lives in `toRow`, the one
// place that knows the envelope (agreed in the shared notes with the backend session).
//
// Dev only: with `localStorage['mesaas:rewind-fixtures']` set to '1' (or 'thin' for the thin client
// fixture), every call answers from the spec fixtures in memory instead of the network, so the
// screens can be built and checked before the backend is deployed.
import type { RewindSnapshot } from '@mesaas/rewind/data';
import { supabase } from './core';

export type RewindStatus = 'draft' | 'published';

export interface RewindListItem {
  id: string;
  scope: 'workspace' | 'cliente';
  cliente_id: number | null;
  year: number;
  status: RewindStatus;
  generated_at: string;
  published_at: string | null;
}

export interface RewindRow extends RewindListItem {
  snapshot: RewindSnapshot;
  hidden_slides: string[];
  /** Published, and the working copy (snapshot or hidden screens) differs from what the client sees. */
  has_unpublished_changes: boolean;
  /** Client rewind: the client has an active Hub link; null when the function does not say. */
  hub_link_active: boolean | null;
}

/**
 * An error the screens branch on (the `error` code of the function's body): `rewind_disabled`,
 * `not_enough_data`, `rewind_not_open`, `rate_limited`, `hub_required`, `forbidden`, or other.
 */
export class RewindError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = 'RewindError';
  }
}

export function rewindErrorCode(err: unknown): string | null {
  return err instanceof RewindError ? err.code : null;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;

function fixtureMode(): '1' | 'thin' | null {
  if (!import.meta.env.DEV) return null;
  try {
    const v = localStorage.getItem('mesaas:rewind-fixtures');
    return v === '1' || v === 'thin' ? v : null;
  } catch {
    return null;
  }
}

type Json = Record<string, unknown>;

function toListItem(raw: Json): RewindListItem {
  return {
    id: String(raw.id),
    scope: raw.scope === 'cliente' ? 'cliente' : 'workspace',
    cliente_id: typeof raw.cliente_id === 'number' ? raw.cliente_id : null,
    year: Number(raw.year),
    // The function answers `published: boolean`; `status` is accepted too.
    status: raw.published === true || raw.status === 'published' ? 'published' : 'draft',
    generated_at: String(raw.generated_at ?? ''),
    published_at: typeof raw.published_at === 'string' ? raw.published_at : null,
  };
}

export function toRow(raw: Json): RewindRow {
  const snapshot = (raw.snapshot ?? raw.data_snapshot) as RewindSnapshot | undefined;
  if (!snapshot || snapshot.v !== 1) throw new RewindError('bad_snapshot', 500);
  return {
    ...toListItem(raw),
    snapshot,
    hidden_slides: Array.isArray(raw.hidden_slides) ? raw.hidden_slides.map(String) : [],
    has_unpublished_changes: raw.has_unpublished_changes === true,
    hub_link_active: typeof raw.hub_link_active === 'boolean' ? raw.hub_link_active : null,
  };
}

async function call<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new RewindError('unauthenticated', 401);
  const res = await fetch(`${SUPABASE_URL}/functions/v1/rewind${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: unknown };
    throw new RewindError(
      typeof err.error === 'string' ? err.error : `http_${res.status}`,
      res.status,
    );
  }
  return (await res.json()) as T;
}

/** The row in a response, or null when the function answered `{ ok: true }` only. */
function rowOf(res: unknown): RewindRow | null {
  const r = (res as { rewind?: Json } | null)?.rewind;
  return r && typeof r === 'object' ? toRow(r) : null;
}

let switchYear: number | null = null;

/**
 * The year the function's switch is set to, from the last list answer (`year`), or null before
 * one arrived. In January the switch can still be on last year: never assume the calendar year.
 */
export function rewindSwitchYear(): number | null {
  return switchYear;
}

export async function listRewinds(): Promise<RewindListItem[]> {
  if (fixtureMode()) {
    const items = (await fixtures()).list();
    switchYear = items[0]?.year ?? switchYear;
    return items;
  }
  const res = await call<{ year?: unknown; rewinds?: Json[] }>('GET', '');
  if (typeof res.year === 'number' && Number.isInteger(res.year)) switchYear = res.year;
  return (res.rewinds ?? []).map(toListItem);
}

export async function getRewind(id: string): Promise<RewindRow> {
  if (fixtureMode()) return (await fixtures()).get(id);
  const row = rowOf(await call('GET', `/${encodeURIComponent(id)}`));
  if (!row) throw new RewindError('not_found', 404);
  return row;
}

export async function generateRewind(input: {
  scope: 'workspace' | 'cliente';
  cliente_id?: number;
}): Promise<RewindRow> {
  if (fixtureMode()) return (await fixtures()).generate(input);
  const row = rowOf(await call('POST', '/generate', input));
  if (!row) throw new RewindError('bad_response', 500);
  return row;
}

/** The updated row, or null when the response carried none. */
export async function setRewindHiddenSlides(
  id: string,
  hidden: string[],
): Promise<RewindRow | null> {
  if (fixtureMode()) return (await fixtures()).patch(id, { hidden_slides: hidden });
  return rowOf(await call('PATCH', `/${encodeURIComponent(id)}`, { hidden_slides: hidden }));
}

/** Copies the working rewind to the client's Hub (also "send changes" on a published one). */
export async function publishRewind(id: string): Promise<RewindRow | null> {
  if (fixtureMode()) return (await fixtures()).patch(id, { status: 'published' });
  return rowOf(await call('POST', `/${encodeURIComponent(id)}/publish`));
}

export async function unpublishRewind(id: string): Promise<RewindRow | null> {
  if (fixtureMode()) return (await fixtures()).patch(id, { status: 'draft' });
  return rowOf(await call('POST', `/${encodeURIComponent(id)}/unpublish`));
}

/**
 * Tells the backend this rewind was opened in the CRM (audit trail only, shown in the Admin's
 * workspace events). Best effort: never throws and never blocks the page.
 */
export async function reportRewindOpened(id: string): Promise<void> {
  if (fixtureMode()) return;
  try {
    await call('POST', `/${encodeURIComponent(id)}/opened`);
  } catch {
    // An older function answers 404; the trail entry is not worth an error.
  }
}

/** The current rewind of a subject in a list, if any. */
export function findRewind(
  list: RewindListItem[] | undefined,
  scope: 'workspace' | 'cliente',
  year: number,
  clienteId?: number,
): RewindListItem | undefined {
  return list?.find(
    (r) =>
      r.scope === scope && r.year === year && (scope === 'workspace' || r.cliente_id === clienteId),
  );
}

// ------------------------------------------------------------------ dev fixtures (memory only)

type FixtureStore = {
  list: () => RewindListItem[];
  get: (id: string) => RewindRow;
  generate: (input: { scope: 'workspace' | 'cliente'; cliente_id?: number }) => RewindRow;
  patch: (id: string, change: Partial<Pick<RewindRow, 'hidden_slides' | 'status'>>) => RewindRow;
};

let fixtureStore: FixtureStore | null = null;

async function fixtures(): Promise<FixtureStore> {
  if (fixtureStore) return fixtureStore;
  const [ws, cl, thin] = await Promise.all([
    import('@mesaas/rewind/fixtures/workspace.json'),
    import('@mesaas/rewind/fixtures/cliente.json'),
    import('@mesaas/rewind/fixtures/cliente-thin.json'),
  ]);
  const rows = new Map<string, RewindRow>();
  const make = (id: string, snapshot: RewindSnapshot, clienteId: number | null): RewindRow => ({
    id,
    scope: snapshot.scope,
    cliente_id: clienteId,
    year: snapshot.year,
    status: 'draft',
    generated_at: snapshot.generated_at,
    published_at: null,
    snapshot,
    hidden_slides: [],
    has_unpublished_changes: false,
    hub_link_active: null,
  });
  rows.set('ws', make('ws', ws.default as RewindSnapshot, null));
  fixtureStore = {
    list: () =>
      [...rows.values()].map(
        ({
          snapshot: _s,
          hidden_slides: _h,
          has_unpublished_changes: _c,
          hub_link_active: _l,
          ...item
        }) => item,
      ),
    get: (id) => {
      const row = rows.get(id);
      if (!row) throw new RewindError('not_found', 404);
      return { ...row, hidden_slides: [...row.hidden_slides] };
    },
    generate: (input) => {
      if (input.scope === 'workspace') return rows.get('ws')!;
      const id = `cl-${input.cliente_id}`;
      const existing = rows.get(id);
      const snap = (fixtureMode() === 'thin' ? thin.default : cl.default) as RewindSnapshot;
      const row = existing
        ? {
            ...existing,
            snapshot: snap,
            generated_at: new Date().toISOString(),
            has_unpublished_changes: existing.status === 'published',
          }
        : make(id, snap, input.cliente_id ?? null);
      rows.set(id, row);
      return row;
    },
    patch: (id, change) => {
      const row = rows.get(id);
      if (!row) throw new RewindError('not_found', 404);
      const next: RewindRow = {
        ...row,
        ...change,
        published_at:
          change.status === 'published'
            ? new Date().toISOString()
            : change.status === 'draft'
              ? null
              : row.published_at,
        has_unpublished_changes: change.status
          ? false
          : row.status === 'published' && change.hidden_slides !== undefined,
      };
      rows.set(id, next);
      return { ...next, hidden_slides: [...next.hidden_slides] };
    },
  };
  return fixtureStore;
}
