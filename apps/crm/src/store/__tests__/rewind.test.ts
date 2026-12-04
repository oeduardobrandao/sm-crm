// store/rewind.ts against the shapes the `rewind` function serves
// (side-session note rewind-backend-http-surface.md, PR A).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../core', () => ({
  supabase: {
    auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'jwt' } } })) },
  },
}));

import cliente from '../../../../../packages/rewind/fixtures/cliente.json';
import {
  RewindError,
  generateRewind,
  getRewind,
  listRewinds,
  publishRewind,
  rewindErrorCode,
  rewindSwitchYear,
} from '../rewind';

const fetchMock = vi.fn();
function answer(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

const DETAIL = {
  id: 'r1',
  scope: 'cliente',
  cliente_id: 7,
  cliente_nome: 'Clínica Vila Verde',
  year: 2026,
  hidden_slides: ['gbp'],
  generated_at: '2026-12-20T10:00:00Z',
  published: true,
  published_at: '2026-12-20T11:00:00Z',
  has_unpublished_changes: true,
  hub_link_active: false,
  snapshot: cliente,
};

describe('store/rewind envelope', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('maps the list: `published` boolean (no `status`), and keeps the switch year', async () => {
    answer(200, {
      year: 2026,
      rewinds: [
        { ...DETAIL, snapshot: undefined, has_unpublished_changes: undefined },
        { ...DETAIL, id: 'r2', published: false, published_at: null },
      ],
    });
    const list = await listRewinds();
    expect(list.map((r) => [r.id, r.status])).toEqual([
      ['r1', 'published'],
      ['r2', 'draft'],
    ]);
    expect(rewindSwitchYear()).toBe(2026);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer jwt');
  });

  it('maps the detail: working snapshot, hidden slides, pending changes and Hub link', async () => {
    answer(200, { rewind: DETAIL });
    const row = await getRewind('r1');
    expect(row.status).toBe('published');
    expect(row.hidden_slides).toEqual(['gbp']);
    expect(row.has_unpublished_changes).toBe(true);
    expect(row.hub_link_active).toBe(false);
    expect(row.snapshot.subject.name).toBe(cliente.subject.name);
  });

  it('publish returns the updated row', async () => {
    answer(200, { rewind: { ...DETAIL, has_unpublished_changes: false } });
    const row = await publishRewind('r1');
    expect(row?.has_unpublished_changes).toBe(false);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/functions\/v1\/rewind\/r1\/publish$/);
  });

  it.each([
    [403, 'hub_required'],
    [422, 'not_enough_data'],
    [404, 'rewind_disabled'],
    [409, 'rewind_not_open'],
    [429, 'rate_limited'],
  ])('a %i carries its code (%s)', async (status, code) => {
    answer(status, { error: code });
    const err = await generateRewind({ scope: 'cliente', cliente_id: 7 }).catch((e) => e);
    expect(err).toBeInstanceOf(RewindError);
    expect(rewindErrorCode(err)).toBe(code);
  });

  it('refuses a snapshot of another contract version', async () => {
    answer(200, { rewind: { ...DETAIL, snapshot: { v: 2 } } });
    await expect(getRewind('r1')).rejects.toMatchObject({ code: 'bad_snapshot' });
  });
});
