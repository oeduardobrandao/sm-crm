import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `tipo` alone cannot tell the two video formats apart: every label, color and icon is keyed by
 * `postFormat(post)`. This scan keeps a `post.tipo` (or a destructured `tipo`) lookup from
 * coming back.
 */
const ROOT = 'apps/crm/src';

const BAD = [
  /\bTIPO_(LABELS|COLORS|BADGE_COLORS|ICONS)\s*\[[^\]]*\.tipo\s*\]/,
  /\bTIPO_(LABELS|COLORS|BADGE_COLORS|ICONS)\s*\[\s*tipo\s*\]/,
  /\btipo(Colors|Labels)\s*\[\s*(\w+\.)?tipo\s*\]/,
  /\bTIPO_(LABELS|COLORS)\s*\[\s*\w+(\.\w+)*\.tipo\s*\]/,
];

/** Exact paths a later task owns. */
const EXCLUDED = new Set([
  // Task 6 (linha editorial): the plan's items do not carry the orientation here yet.
  'pages/entregas/linha/CriarPostsDialog.tsx',
  'pages/entregas/linha/FormatoPill.tsx',
]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('tipo maps are keyed by the display format', () => {
  it('no source file indexes a format map with a stored tipo', () => {
    const offenders = sources(ROOT)
      .map((path) => relative(ROOT, path))
      .filter((path) => !EXCLUDED.has(path))
      .filter((path) => {
        const source = readFileSync(join(ROOT, path), 'utf8');
        return BAD.some((pattern) => pattern.test(source));
      });
    expect(offenders).toEqual([]);
  });
});
