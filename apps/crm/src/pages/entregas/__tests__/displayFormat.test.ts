import { TIPO_ICONS } from '../tipoIcons';
import { describe, expect, it } from 'vitest';
import {
  CONTENT_FORMATS,
  DISPLAY_FORMATS,
  displayFormat,
  fromDisplayFormat,
  mediaOrientacao,
} from '@mesaas/platforms';

describe('displayFormat', () => {
  it('only reels + horizontal is video_horizontal', () => {
    expect(displayFormat('reels', 'horizontal')).toBe('video_horizontal');
    expect(displayFormat('reels', 'vertical')).toBe('reels');
    expect(displayFormat('reels')).toBe('reels');
    expect(displayFormat('reels', null)).toBe('reels');
    expect(displayFormat('feed', 'horizontal')).toBe('feed');
  });

  it('round-trips every display format', () => {
    for (const f of DISPLAY_FORMATS) {
      const { tipo, video_orientacao } = fromDisplayFormat(f);
      expect(CONTENT_FORMATS).toContain(tipo);
      expect(displayFormat(tipo, video_orientacao)).toBe(f);
    }
  });
});

describe('mediaOrientacao', () => {
  it.each([
    [1920, 1080, 'horizontal'],
    [1080, 1920, 'vertical'],
    [1080, 1350, 'vertical'],
    [1080, 1080, null],
    [1050, 1000, null],
    [1051, 1000, 'horizontal'],
    [950, 1000, null],
    [949, 1000, 'vertical'],
    [0, 1080, null],
    [1920, 0, null],
    [null, null, null],
    [undefined, 1080, null],
  ])('mediaOrientacao(%s, %s) is %s', (w, h, expected) => {
    expect(mediaOrientacao(w, h)).toBe(expected);
  });
});

describe('TIPO_ICONS', () => {
  it('draws the two video formats differently', () => {
    expect(TIPO_ICONS.reels).not.toBe(TIPO_ICONS.video_horizontal);
  });
});
