/**
 * Cloudflare Workers static-asset limits: 25 MiB per file, 20,000 files per version on the free
 * plan (100,000 on paid; the lower bound is the safe default). A file over the limit fails the
 * deploy, so the build checks first and names the file.
 *
 * CLI: tsx scripts/deploy/asset-limits.ts dist  (exits 1 on any violation)
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export type AssetLimitViolation = {
  path: string;
  reason: 'too_large' | 'too_many_files';
  bytes?: number;
};

export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
export const MAX_ASSET_FILES = 20_000;

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.isFile()) out.push(p);
  }
}

export function findAssetLimitViolations(
  dir: string,
  opts: { maxBytes?: number; maxFiles?: number } = {},
): AssetLimitViolation[] {
  const maxBytes = opts.maxBytes ?? MAX_ASSET_BYTES;
  const maxFiles = opts.maxFiles ?? MAX_ASSET_FILES;
  const files: string[] = [];
  walk(dir, files);
  const violations: AssetLimitViolation[] = [];
  for (const f of files) {
    const bytes = statSync(f).size;
    if (bytes > maxBytes) violations.push({ path: relative(dir, f), reason: 'too_large', bytes });
  }
  if (files.length > maxFiles) violations.push({ path: '.', reason: 'too_many_files' });
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'dist';
  const violations = findAssetLimitViolations(dir);
  for (const v of violations) {
    console.error(
      v.reason === 'too_large'
        ? `asset-limits: ${v.path} is ${v.bytes} bytes (limit ${MAX_ASSET_BYTES})`
        : `asset-limits: ${dir} has more than ${MAX_ASSET_FILES} files`,
    );
  }
  process.exit(violations.length ? 1 : 0);
}
