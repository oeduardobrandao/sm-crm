import { describe, expect, it, vi } from 'vitest';

import { PublishNowError } from '../../../services/tiktok';
import type { ExpressDestination } from '../expressDestinations';
import { publishExpressNow } from '../expressPublish';

const NOW = '2026-12-09T12:00:00.000Z';

function setup(over: Partial<Parameters<typeof publishExpressNow>[1]> = {}) {
  const calls: string[] = [];
  const deps = {
    updatePost: vi.fn(async () => {
      calls.push('update');
    }),
    publishInstagram: vi.fn(async () => {
      calls.push('ig');
      return { status: 'postado' };
    }),
    publishTikTok: vi.fn(async () => {
      calls.push('tt');
    }),
    readPostStatus: vi.fn(async () => 'aprovado_cliente' as string | null),
    now: () => NOW,
    ...over,
  };
  const progress: Array<[ExpressDestination, string]> = [];
  const run = (
    destinations: ExpressDestination[],
    extra: {
      caption?: string;
      tipo?: 'feed' | 'reels' | 'carrossel' | 'stories';
      videoOrientacao?: 'vertical' | 'horizontal';
    } = {},
  ) =>
    publishExpressNow(
      {
        postId: 7,
        destinations,
        caption: extra.caption ?? 'oi',
        tipo: extra.tipo ?? 'feed',
        videoOrientacao: extra.videoOrientacao ?? 'vertical',
        onProgress: (d, p) => progress.push([d, p]),
      },
      deps,
    );
  const last = (d: ExpressDestination) => [...progress].reverse().find(([x]) => x === d)?.[1];
  return { deps, calls, progress, run, last };
}

describe('publishExpressNow', () => {
  it('stamps aprovado_cliente, caption, tipo and scheduled_at first', async () => {
    const t = setup();
    await t.run(['instagram']);
    expect(t.calls[0]).toBe('update');
    expect(t.deps.updatePost).toHaveBeenCalledWith(7, {
      status: 'aprovado_cliente',
      ig_caption: 'oi',
      tipo: 'feed',
      video_orientacao: 'vertical',
      scheduled_at: NOW,
    });
  });

  it('writes tipo and video orientation in the same update', async () => {
    const t = setup();
    await t.run(['instagram'], { tipo: 'reels', videoOrientacao: 'horizontal' });
    expect(t.deps.updatePost).toHaveBeenCalledTimes(1);
    expect(t.deps.updatePost).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ tipo: 'reels', video_orientacao: 'horizontal' }),
    );
  });

  it('both, all ok', async () => {
    const t = setup();
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'done', instagramStatus: 'postado' });
    expect(t.calls).toEqual(['update', 'ig', 'tt']);
    expect(t.last('instagram')).toBe('published');
    expect(t.last('tiktok')).toBe('published');
  });

  it('refuses without sending anything when the stamp fails', async () => {
    const t = setup({
      updatePost: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'refused', error: 'boom' });
    expect(t.deps.publishInstagram).not.toHaveBeenCalled();
    expect(t.deps.publishTikTok).not.toHaveBeenCalled();
    expect(t.last('instagram')).toBe('waiting');
    expect(t.last('tiktok')).toBe('waiting');
  });

  it('Instagram refused at validation keeps state', async () => {
    const t = setup({
      publishInstagram: vi.fn(async () => {
        throw new Error('Mídia inválida');
      }),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'refused', error: 'Mídia inválida' });
    expect(t.deps.publishTikTok).not.toHaveBeenCalled();
    expect(t.last('instagram')).toBe('waiting');
    expect(t.last('tiktok')).toBe('waiting');
  });

  it('Instagram failed at publish time', async () => {
    const t = setup({
      publishInstagram: vi.fn(async () => {
        throw new Error('falhou');
      }),
      readPostStatus: vi.fn(async () => 'falha_publicacao'),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'instagramFailed', error: 'falhou' });
    expect(t.deps.publishTikTok).not.toHaveBeenCalled();
    expect(t.last('instagram')).toBe('failed');
    expect(t.last('tiktok')).toBe('waiting');
  });

  it('treats an unreadable status after an Instagram throw as failed', async () => {
    const t = setup({
      publishInstagram: vi.fn(async () => {
        throw new Error('falhou');
      }),
      readPostStatus: vi.fn(async () => {
        throw new Error('net');
      }),
    });
    const r = await t.run(['instagram']);
    expect(r.kind).toBe('instagramFailed');
    expect(t.last('instagram')).toBe('failed');
  });

  it.each([422, 409])('TikTok racing the cron is not a failure (%i)', async (status) => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('Já está publicando no TikTok.', status);
      }),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'done', instagramStatus: 'postado' });
    expect(t.last('tiktok')).toBe('published');
    expect(t.last('instagram')).toBe('published');
  });

  it('TikTok already published counts as published', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('Já publicado no TikTok.', 422);
      }),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'done', instagramStatus: 'postado' });
    expect(t.last('tiktok')).toBe('published');
  });

  it('TikTok refused after Instagram went out is queued', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('x', 500);
      }),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'tiktokQueued' });
    expect(t.last('tiktok')).toBe('queued');
    expect(t.last('instagram')).toBe('published');
  });

  it('TikTok failed after Instagram went out (post in falha_publicacao) is tiktokFailed', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('Vídeo curto demais.', 422);
      }),
      readPostStatus: vi.fn(async () => 'falha_publicacao'),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'tiktokFailed', error: 'Vídeo curto demais.' });
    expect(t.deps.readPostStatus).toHaveBeenCalledWith(7);
    expect(t.last('tiktok')).toBe('failed');
    expect(t.last('instagram')).toBe('published');
  });

  it('TikTok still pending after Instagram went out (post agendado) is queued', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('x', 500);
      }),
      readPostStatus: vi.fn(async () => 'agendado'),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'tiktokQueued' });
    expect(t.last('tiktok')).toBe('queued');
  });

  it('an unreadable status after a TikTok throw keeps Instagram-out as queued', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('x', 500);
      }),
      readPostStatus: vi.fn(async () => {
        throw new Error('net');
      }),
    });
    const r = await t.run(['instagram', 'tiktok']);
    expect(r).toEqual({ kind: 'tiktokQueued' });
    expect(t.last('tiktok')).toBe('queued');
  });

  it('TikTok-only failure carries the TikTok error text, even with the post in falha_publicacao', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('Vídeo curto demais.', 422);
      }),
      readPostStatus: vi.fn(async () => 'falha_publicacao'),
    });
    const r = await t.run(['tiktok']);
    expect(r).toEqual({ kind: 'refused', error: 'Vídeo curto demais.' });
    expect(t.last('tiktok')).toBe('waiting');
  });

  it('TikTok-only refusal keeps state', async () => {
    const t = setup({
      publishTikTok: vi.fn(async () => {
        throw new PublishNowError('Conta inativa', 422);
      }),
    });
    const r = await t.run(['tiktok']);
    expect(r).toEqual({ kind: 'refused', error: 'Conta inativa' });
    expect(t.deps.publishInstagram).not.toHaveBeenCalled();
    expect(t.last('tiktok')).toBe('waiting');
  });

  it('TikTok-only success returns done without an Instagram status', async () => {
    const t = setup();
    const r = await t.run(['tiktok']);
    expect(r).toEqual({ kind: 'done', instagramStatus: undefined });
  });

  it('stories send an empty caption', async () => {
    const t = setup();
    await t.run(['instagram'], { tipo: 'stories', caption: 'ignored' });
    expect(t.deps.updatePost).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ ig_caption: '', tipo: 'stories' }),
    );
  });

  it('trims the caption', async () => {
    const t = setup();
    await t.run(['instagram'], { caption: '  oi  ' });
    expect(t.deps.updatePost).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ ig_caption: 'oi' }),
    );
  });
});
