import { describe, expect, it } from 'vitest';
import type { HubPostMedia } from '../../../../types';
import type { ReferenceItem } from '../../../../types/postReferences';
import { viewerItemFromReference, viewerItemsFromMedia } from '../viewerItems';

describe('viewerItems', () => {
  it('maps post media, with the HLS source and the lost flag', () => {
    const media = [
      {
        id: 5,
        kind: 'video',
        url: 'https://x.test/v.mp4',
        thumbnail_url: 'https://x.test/p.jpg',
        width: 1080,
        height: 1920,
        playback: { hls: 'https://x.test/v.m3u8', expires_at: '' },
        media_lost_at: null,
      },
      {
        id: 6,
        kind: 'image',
        url: null,
        thumbnail_url: null,
        width: null,
        height: null,
        media_lost_at: '2026-08-01',
      },
    ] as unknown as HubPostMedia[];
    expect(viewerItemsFromMedia(media, (i) => `Mídia ${i + 1}`)).toEqual([
      {
        id: 5,
        kind: 'video',
        url: 'https://x.test/v.mp4',
        hls: 'https://x.test/v.m3u8',
        poster: 'https://x.test/p.jpg',
        width: 1080,
        height: 1920,
        lost: false,
        alt: 'Mídia 1',
      },
      {
        id: 6,
        kind: 'image',
        url: null,
        hls: null,
        poster: null,
        width: null,
        height: null,
        lost: true,
        alt: 'Mídia 2',
      },
    ]);
  });

  it('maps image and video references, and refuses documents and links', () => {
    const base = {
      id: 1,
      kind: 'file',
      file_kind: 'image',
      name: 'ref.png',
      url: 'https://x.test/r.png',
      thumbnail_url: null,
      width: 10,
      height: 20,
    } as unknown as ReferenceItem;
    expect(viewerItemFromReference(base)).toMatchObject({
      id: 1,
      kind: 'image',
      alt: 'ref.png',
      lost: false,
    });
    expect(viewerItemFromReference({ ...base, file_kind: 'video' })?.kind).toBe('video');
    expect(viewerItemFromReference({ ...base, file_kind: 'document' })).toBeNull();
    expect(viewerItemFromReference({ ...base, kind: 'link', url: null })).toBeNull();
  });
});
