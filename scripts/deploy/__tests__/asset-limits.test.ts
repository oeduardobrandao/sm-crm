import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { findAssetLimitViolations } from '../asset-limits';

function tree(files: Record<string, number>): string {
  const dir = mkdtempSync(join(tmpdir(), 'asset-limits-'));
  for (const [rel, size] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, Buffer.alloc(size));
  }
  return dir;
}

describe('findAssetLimitViolations', () => {
  test('flags a file over the byte limit, with its relative path', () => {
    const dir = tree({ 'assets/big.wasm': 11, 'ok.js': 3 });
    expect(findAssetLimitViolations(dir, { maxBytes: 10 })).toEqual([
      { path: 'assets/big.wasm', reason: 'too_large', bytes: 11 },
    ]);
  });

  test('flags a tree over the file-count limit', () => {
    const dir = tree({ a: 1, 'b/c': 1, 'b/d': 1 });
    expect(findAssetLimitViolations(dir, { maxFiles: 2 })).toEqual([
      { path: '.', reason: 'too_many_files' },
    ]);
  });

  test('passes a compliant tree with the default limits', () => {
    expect(findAssetLimitViolations(tree({ 'index.html': 100 }))).toEqual([]);
  });

  test('a file exactly at the limit passes', () => {
    expect(findAssetLimitViolations(tree({ a: 10 }), { maxBytes: 10 })).toEqual([]);
  });
});
