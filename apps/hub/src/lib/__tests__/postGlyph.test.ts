import { describe, expect, it } from 'vitest';
import type { HubPost, HubPostMedia } from '../../types';
import { postGlyph } from '../postView';

const media = (kind: 'image' | 'video'): HubPostMedia => ({ kind }) as HubPostMedia;
const p = (over: Partial<HubPost>): HubPost => ({ tipo: 'feed', media: [], ...over }) as HubPost;

describe('postGlyph', () => {
  it('carousel for the carrossel type or more than one slide', () => {
    expect(postGlyph(p({ tipo: 'carrossel' }))).toBe('carousel');
    expect(postGlyph(p({ media: [media('image'), media('image')] }))).toBe('carousel');
  });
  it('video for reels or a single video', () => {
    expect(postGlyph(p({ tipo: 'reels' }))).toBe('video');
    expect(postGlyph(p({ media: [media('video')] }))).toBe('video');
  });
  it('story for stories with one image', () => {
    expect(postGlyph(p({ tipo: 'stories', media: [media('image')] }))).toBe('story');
  });
  it('none for a single-image feed post or no media', () => {
    expect(postGlyph(p({ media: [media('image')] }))).toBeNull();
    expect(postGlyph(p({ media: undefined }))).toBeNull();
  });
});
