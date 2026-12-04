import { describe, expect, it } from 'vitest';
import { bigFontSize, estimatedWidth } from '../src/sizing';
import { contrastRatio, PALETTE, resolveThemes } from '../src/theme';

describe('bigFontSize', () => {
  it('never exceeds 112px and keeps the estimated width inside the column', () => {
    for (let len = 1; len <= 14; len++) {
      const text = '8'.repeat(len);
      expect(bigFontSize(text)).toBeLessThanOrEqual(112);
      expect(estimatedWidth(text)).toBeLessThanOrEqual(340);
    }
  });
  it('shrinks as the number grows', () => {
    expect(bigFontSize('24')).toBe(112);
    expect(bigFontSize('2026')).toBe(101);
    expect(bigFontSize('1.284')).toBe(80);
    expect(bigFontSize('18,4 mi')).toBe(57);
    expect(bigFontSize('1.234.567.890')).toBeLessThan(bigFontSize('18,4 mi'));
  });
});

describe('resolveThemes', () => {
  it('the agency rewind keeps the prototype palette', () => {
    expect(resolveThemes('workspace', '#c2410c')).toBe(PALETTE);
  });
  for (const brand of ['#1a1a2e', '#c2410c', '#ffe600', '#0047ff']) {
    it(`${brand}: text clears 4.5:1 on every ground and the accent glows`, () => {
      const themes = resolveThemes('cliente', brand);
      expect(themes).not.toBe(PALETTE);
      for (const t of Object.values(themes)) {
        expect(contrastRatio(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.g1, t.bg)).toBeGreaterThanOrEqual(3);
      }
    });
  }
  it('grey, missing or invalid colours fall back to the palette', () => {
    for (const c of ['#808080', '#ffffff', null, undefined, 'red', '#12']) {
      expect(resolveThemes('cliente', c)).toBe(PALETTE);
    }
  });
  it('the palette itself clears 4.5:1', () => {
    for (const t of Object.values(PALETTE))
      expect(contrastRatio(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5);
  });
});
