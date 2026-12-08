import { beforeEach, describe, expect, it, vi } from 'vitest';

const retryInstagramPublish = vi.fn();
const retryTikTokPublish = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock('@/services/instagram', () => ({
  retryInstagramPublish: (...a: unknown[]) => retryInstagramPublish(...a),
}));
vi.mock('@/services/tiktok', () => ({
  retryTikTokPublish: (...a: unknown[]) => retryTikTokPublish(...a),
}));
vi.mock('sonner', () => ({
  toast: {
    success: (...a: unknown[]) => toastSuccess(...a),
    error: (...a: unknown[]) => toastError(...a),
  },
}));

import { failedSidesToRequeue, requeueFailedPostAfterReschedule } from '../requeueOnReschedule';

const NOW = Date.parse('2026-12-07T18:00:00Z');
const FUTURE = '2026-12-07T21:00:00.000Z';
const PAST = '2026-12-07T16:00:00.000Z';

type Shape = Parameters<typeof failedSidesToRequeue>[0];
function mk(over: Partial<Shape> = {}): Shape {
  return {
    id: 23628,
    status: 'falha_publicacao',
    platform: 'instagram',
    publish_error: 'Error validating access token',
    instagram_media_id: null,
    tiktok_publish_status: null,
    ...over,
  };
}

describe('failedSidesToRequeue', () => {
  it('requeues an Instagram post moved to a future date', () => {
    expect(failedSidesToRequeue(mk(), FUTURE, NOW)).toEqual({ instagram: true, tiktok: false });
  });

  it('treats a null platform as Instagram', () => {
    expect(failedSidesToRequeue(mk({ platform: null }), FUTURE, NOW).instagram).toBe(true);
  });

  it('ignores posts that are not in falha_publicacao', () => {
    for (const status of ['aprovado_cliente', 'agendado', 'postado', 'rascunho'] as const) {
      expect(failedSidesToRequeue(mk({ status }), FUTURE, NOW)).toEqual({
        instagram: false,
        tiktok: false,
      });
    }
  });

  it('does not requeue for a past or cleared date', () => {
    expect(failedSidesToRequeue(mk(), PAST, NOW)).toEqual({ instagram: false, tiktok: false });
    expect(failedSidesToRequeue(mk(), null, NOW)).toEqual({ instagram: false, tiktok: false });
    expect(failedSidesToRequeue(mk(), 'not a date', NOW)).toEqual({
      instagram: false,
      tiktok: false,
    });
  });

  it('requeues a TikTok-only post on TikTok', () => {
    expect(failedSidesToRequeue(mk({ platform: 'tiktok' }), FUTURE, NOW)).toEqual({
      instagram: false,
      tiktok: true,
    });
  });

  it('requeues only the failed side(s) of a both post', () => {
    expect(
      failedSidesToRequeue(
        mk({ platform: 'both', tiktok_publish_status: 'published' }),
        FUTURE,
        NOW,
      ),
    ).toEqual({ instagram: true, tiktok: false });
    expect(
      failedSidesToRequeue(
        mk({
          platform: 'both',
          publish_error: null,
          instagram_media_id: '123',
          tiktok_publish_status: 'failed',
        }),
        FUTURE,
        NOW,
      ),
    ).toEqual({ instagram: false, tiktok: true });
  });
});

describe('requeueFailedPostAfterReschedule', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    retryInstagramPublish.mockReset().mockResolvedValue({ ok: true });
    retryTikTokPublish.mockReset().mockResolvedValue({ ok: true });
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it('calls the Instagram retry and confirms', async () => {
    await expect(requeueFailedPostAfterReschedule(mk(), FUTURE)).resolves.toBe(true);
    expect(retryInstagramPublish).toHaveBeenCalledWith(23628);
    expect(retryTikTokPublish).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledTimes(1);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('does nothing for a post that did not fail', async () => {
    await expect(
      requeueFailedPostAfterReschedule(mk({ status: 'aprovado_cliente' }), FUTURE),
    ).resolves.toBe(false);
    expect(retryInstagramPublish).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('retries Instagram before TikTok on a both post with both sides failed', async () => {
    const order: string[] = [];
    retryInstagramPublish.mockImplementation(async () => order.push('ig'));
    retryTikTokPublish.mockImplementation(async () => order.push('tt'));
    await requeueFailedPostAfterReschedule(
      mk({ platform: 'both', tiktok_publish_status: 'failed' }),
      FUTURE,
    );
    expect(order).toEqual(['ig', 'tt']);
  });

  it('warns (without throwing) when the retry is refused', async () => {
    retryInstagramPublish.mockRejectedValue(new Error('nope'));
    await expect(requeueFailedPostAfterReschedule(mk(), FUTURE)).resolves.toBe(false);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
