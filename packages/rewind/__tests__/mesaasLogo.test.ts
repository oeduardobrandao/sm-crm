// The watermark's logo is the real one: the inline geometry matches public/logo-white.svg.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MESAAS_LOGO } from '../src/mesaasLogoGeometry';

describe('MESAAS_LOGO', () => {
  it('matches public/logo-white.svg (every path and tile)', () => {
    const svg = readFileSync(resolve(__dirname, '../../../public/logo-white.svg'), 'utf8');
    expect(svg).toContain(`viewBox="${MESAAS_LOGO.viewBox}"`);
    const paths = [...svg.matchAll(/<path\s+d="([^"]+)"/g)].map((m) => m[1]);
    expect(MESAAS_LOGO.paths).toEqual(paths);
    const rects = [...svg.matchAll(/<rect\b([^>]*)>/g)].map((m) => {
      const a = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
      return { x: Number(a.x ?? 0), y: Number(a.y ?? 0), w: Number(a.width), h: Number(a.height) };
    });
    expect(MESAAS_LOGO.rects).toEqual(rects);
  });
});
