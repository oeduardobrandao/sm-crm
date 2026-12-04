// fetchHubRewind against the shapes `hub-rewind` serves (rewind-backend-http-surface.md).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFetchMock } from '../../../../test/shared/fetchMock';
import { fetchHubRewind } from '../api';
import cliente from '../../../../packages/rewind/fixtures/cliente.json';

const fetchHarness = createFetchMock();

describe('fetchHubRewind', () => {
  beforeEach(() => {
    fetchHarness.reset();
    vi.stubGlobal('fetch', fetchHarness.fetchMock);
    window.history.replaceState(null, '', '/agencia/hub/0123456789abcdef0123456789abcdef');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('returns the published copy with its hidden slides', async () => {
    fetchHarness.queueResponse({
      json: {
        rewind: {
          id: 'r1',
          year: 2026,
          published_at: '2026-12-20T12:00:00Z',
          hidden_slides: ['gbp'],
          snapshot: cliente,
        },
      },
    });
    const r = await fetchHubRewind('0123456789abcdef0123456789abcdef');
    expect(r?.id).toBe('r1');
    expect(r?.hidden_slides).toEqual(['gbp']);
    expect(String(fetchHarness.calls[0].input)).toContain('/functions/v1/hub-rewind?token=');
  });

  it('is null when nothing is published ({"rewind": null})', async () => {
    fetchHarness.queueResponse({ json: { rewind: null } });
    expect(await fetchHubRewind('0123456789abcdef0123456789abcdef')).toBeNull();
  });

  it('is null while the switch is off (404 rewind_disabled)', async () => {
    fetchHarness.queueResponse({ ok: false, status: 404, json: { error: 'rewind_disabled' } });
    expect(await fetchHubRewind('0123456789abcdef0123456789abcdef')).toBeNull();
  });

  it('is null for a snapshot of another contract version', async () => {
    fetchHarness.queueResponse({
      json: { rewind: { id: 'r1', year: 2026, published_at: 'x', snapshot: { v: 2 } } },
    });
    expect(await fetchHubRewind('0123456789abcdef0123456789abcdef')).toBeNull();
  });

  it('rethrows other failures (the query errors, the card stays hidden)', async () => {
    fetchHarness.queueResponse({ ok: false, status: 500, json: { error: 'internal' } });
    await expect(fetchHubRewind('0123456789abcdef0123456789abcdef')).rejects.toBeTruthy();
  });
});
