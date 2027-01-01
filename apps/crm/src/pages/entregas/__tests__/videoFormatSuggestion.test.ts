import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostMedia } from '@/store';
import { ratioLabel, suggestedVideoFormat } from '../videoFormatSuggestion';

const KEY = 'mesaas:video-orientacao-dismissed';

const video = (width: number | null, height: number | null, over: Partial<PostMedia> = {}) =>
  ({ id: 1, kind: 'video', width, height, media_lost_at: null, ...over }) as PostMedia;

describe('suggestedVideoFormat', () => {
  it('suggests the video format that matches the file', () => {
    expect(suggestedVideoFormat('reels', [video(1920, 1080)])).toBe('video_horizontal');
    expect(suggestedVideoFormat('video_horizontal', [video(1080, 1920)])).toBe('reels');
    expect(suggestedVideoFormat('feed', [video(1920, 1080)])).toBe('video_horizontal');
    expect(suggestedVideoFormat('feed', [video(1080, 1920)])).toBe('reels');
  });

  it('has nothing to say when the format already matches', () => {
    expect(suggestedVideoFormat('reels', [video(1080, 1920)])).toBeNull();
    expect(suggestedVideoFormat('reels', [video(1080, 1350)])).toBeNull();
    expect(suggestedVideoFormat('video_horizontal', [video(1920, 1080)])).toBeNull();
  });

  it('ignores a square or nearly square video', () => {
    expect(suggestedVideoFormat('reels', [video(1080, 1080)])).toBeNull();
    expect(suggestedVideoFormat('video_horizontal', [video(1080, 1100)])).toBeNull();
    expect(suggestedVideoFormat('feed', [video(1080, 1080)])).toBeNull();
  });

  it('ignores Stories, carousels, several files, images and lost files', () => {
    expect(suggestedVideoFormat('stories', [video(1920, 1080)])).toBeNull();
    expect(suggestedVideoFormat('carrossel', [video(1920, 1080)])).toBeNull();
    expect(suggestedVideoFormat('reels', [])).toBeNull();
    expect(suggestedVideoFormat('reels', [video(1920, 1080), video(1920, 1080)])).toBeNull();
    expect(suggestedVideoFormat('feed', [video(1920, 1080, { kind: 'image' })])).toBeNull();
    expect(
      suggestedVideoFormat('reels', [video(1920, 1080, { media_lost_at: '2026-08-01' })]),
    ).toBeNull();
  });

  it.each([
    [null, 1080],
    [1920, null],
    [null, null],
    [0, 1080],
    [1920, 0],
  ])('ignores a video measured %s x %s', (width, height) => {
    expect(suggestedVideoFormat('reels', [video(width, height)])).toBeNull();
    expect(suggestedVideoFormat('feed', [video(width, height)])).toBeNull();
  });
});

describe('ratioLabel', () => {
  it.each([
    [1920, 1080, '16:9'],
    [1080, 1920, '9:16'],
    [1280, 718, '16:9'],
    [1080, 1350, '4:5'],
    [1080, 1440, '3:4'],
    [1080, 566, '1,91:1'],
  ])('names %s x %s as %s', (width, height, label) => {
    expect(ratioLabel(width, height)).toBe(label);
  });

  it('is null away from the known ratios and for missing sizes', () => {
    expect(ratioLabel(1000, 700)).toBeNull();
    expect(ratioLabel(1080, 1080)).toBeNull();
    expect(ratioLabel(0, 1080)).toBeNull();
    expect(ratioLabel(1920, 0)).toBeNull();
  });
});

describe('dismissal', () => {
  /** A fresh copy of the module: what the page has after a reload. */
  const load = async () => {
    vi.resetModules();
    return import('../videoFormatSuggestion');
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('holds for that file in that format only', async () => {
    const m = await load();
    expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(false);
    m.dismissSuggestion(1, 2, 'reels');
    expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(true);
    expect(m.isSuggestionDismissed(1, 3, 'reels')).toBe(false);
    expect(m.isSuggestionDismissed(9, 2, 'reels')).toBe(false);
    expect(m.isSuggestionDismissed(1, 2, 'feed')).toBe(false);
  });

  it('survives a reload', async () => {
    (await load()).dismissSuggestion(1, 2, 'reels');
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['1:2:reels']);
    expect((await load()).isSuggestionDismissed(1, 2, 'reels')).toBe(true);
  });

  it('keeps 200 entries, dropping the oldest', async () => {
    const m = await load();
    for (let i = 1; i <= 201; i++) m.dismissSuggestion(1, i, 'reels');
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored).toHaveLength(200);
    expect(stored[0]).toBe('1:2:reels');
    expect(stored[199]).toBe('1:201:reels');
    const reloaded = await load();
    expect(reloaded.isSuggestionDismissed(1, 1, 'reels')).toBe(false);
    expect(reloaded.isSuggestionDismissed(1, 201, 'reels')).toBe(true);
  });

  it('does not store the same dismissal twice', async () => {
    const m = await load();
    m.dismissSuggestion(1, 2, 'reels');
    m.dismissSuggestion(1, 2, 'reels');
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['1:2:reels']);
  });

  it.each(['{not json', '{"a":1}', 'null', '"1:2:reels"', '[1, null]'])(
    'reads %s as empty and still dismisses',
    async (raw) => {
      localStorage.setItem(KEY, raw);
      const m = await load();
      expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(false);
      m.dismissSuggestion(1, 2, 'reels');
      expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(true);
      expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['1:2:reels']);
    },
  );

  it('still hides it for the session when storage cannot be written', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const m = await load();
    m.dismissSuggestion(1, 2, 'reels');
    expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(true);
    expect((await load()).isSuggestionDismissed(1, 2, 'reels')).toBe(false);
  });

  it('works for the session when the localStorage getter itself throws', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const m = await load();
    expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(false);
    m.dismissSuggestion(1, 2, 'reels');
    expect(m.isSuggestionDismissed(1, 2, 'reels')).toBe(true);
  });
});
