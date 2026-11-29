import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HubApiError,
  sendHubMensagem,
  fetchMensagens,
  requestLoginCode,
  deleteIdeia,
  updateIdeia,
} from '../api';
import { setStaffMode } from '../lib/staffMode';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  setStaffMode(false);
  vi.unstubAllGlobals();
});

describe('api staff write guard', () => {
  it('staff mode on: sendHubMensagem (post), updateIdeia (patch) and deleteIdeia (del) reject with staff_read_only and fetch is never called', async () => {
    setStaffMode(true);
    const calls = [
      sendHubMensagem('tok', 'oi'),
      updateIdeia('tok', 'i1', { titulo: 'x' }),
      deleteIdeia('tok', 'i1'),
    ];
    for (const c of calls) {
      await expect(c).rejects.toMatchObject({ code: 'staff_read_only', status: 403 });
      await expect(c).rejects.toBeInstanceOf(HubApiError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('staff mode on: get still calls fetch; post to hub-auth still calls fetch', async () => {
    setStaffMode(true);
    await fetchMensagens('tok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await requestLoginCode('ws', 'tok', 'a@b.c');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('staff mode off: post calls fetch as before', async () => {
    await sendHubMensagem('tok', 'oi');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
