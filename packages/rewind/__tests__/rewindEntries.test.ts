// The entry points the apps import outside the lazy Rewind pages (dashboard banner, client
// card, Hub Início, hooks) must never pull the player, its CSS or the display font, or the font
// would load on every Início. `card.tsx` must not pull the copy catalogs either.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');

/** Value imports (type-only imports erased), resolved to files, transitively. */
function reach(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [resolve(ROOT, entry)];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const src = readFileSync(file, 'utf8');
    const re =
      /^\s*(import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;
    for (const m of src.matchAll(re)) {
      const spec = m[2] ?? m[3];
      if (!spec.startsWith('.')) continue;
      const base = resolve(dirname(file), spec);
      const hit = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
        (c) => existsSync(c) && !c.endsWith('/'),
      );
      if (hit) stack.push(hit);
    }
    // Bare CSS or font packages count too.
    for (const m of src.matchAll(/^\s*import\s+['"](@fontsource[^'"]*|[^'"]+\.css)['"]/gm)) {
      seen.add(`pkg:${m[1]}`);
    }
  }
  return seen;
}

const heavy = (files: Set<string>) =>
  [...files].filter(
    (f) =>
      f.endsWith('.css') ||
      f.startsWith('pkg:') ||
      /\/src\/(fonts|RewindPlayer|SlideView|shareCard)\.tsx?$/.test(f),
  );

describe('light Rewind entries', () => {
  it('data.ts never reaches the player, its CSS or the display font', () => {
    expect(heavy(reach('data.ts'))).toEqual([]);
  });

  it('card.tsx reaches neither the player nor the copy catalogs', () => {
    const files = reach('card.tsx');
    expect(heavy(files)).toEqual([]);
    expect([...files].filter((f) => /\/src\/i18n\.ts$|\.json$/.test(f))).toEqual([]);
  });

  it('the full entry does load the player (sanity check of the walker)', () => {
    expect(heavy(reach('index.ts')).length).toBeGreaterThan(0);
  });
});
