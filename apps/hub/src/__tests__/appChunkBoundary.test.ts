import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The Hub entry must never statically reach the app screens or the iOS kit: they live in lazy
 * chunks, so a normal Hub link downloads none of them. The walk follows static imports and
 * re-exports only (`import()` is the sanctioned boundary), from main.tsx.
 */

const ROOT = process.cwd();
const HUB = path.join(ROOT, 'apps/hub');
const SRC = path.join(HUB, 'src');

const FORBIDDEN_PREFIXES = [
  path.join(SRC, 'app/ui') + path.sep,
  path.join(SRC, 'app/pages') + path.sep,
  path.join(SRC, 'app/native') + path.sep,
  path.join(ROOT, 'packages/ios-kit') + path.sep,
];

// '@/...' plus the '@mesaas/*' aliases, read from the Hub's Vite config so they never drift.
function readAliases(): [string, string][] {
  const aliases: [string, string][] = [['@', SRC]];
  const viteConfig = readFileSync(path.join(HUB, 'vite.config.ts'), 'utf8');
  for (const m of viteConfig.matchAll(
    /'(@mesaas\/[\w-]+)':\s*path\.resolve\(\s*__dirname,\s*'([^']+)',?\s*\)/g,
  )) {
    aliases.push([m[1], path.resolve(HUB, m[2])]);
  }
  // Longest alias first so '@mesaas/ios-kit' never loses to a shorter prefix.
  return aliases.sort((a, b) => b[0].length - a[0].length);
}

const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx'];

function resolveImport(spec: string, from: string, aliases: [string, string][]): string | null {
  const clean = spec.split('?')[0];
  let base: string | null = null;
  if (clean.startsWith('.')) {
    base = path.resolve(path.dirname(from), clean);
  } else {
    for (const [alias, target] of aliases) {
      if (clean === alias || clean.startsWith(alias + '/')) {
        base = target + clean.slice(alias.length);
        break;
      }
    }
  }
  if (!base) return null; // npm package: not walked
  for (const ext of EXTENSIONS) {
    const file = base + ext;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

const isScript = (file: string) => /\.(m?[jt]sx?)$/.test(file);

/** Static import and export-from specifiers only; `import('x')` is not collected. */
function staticImportsOf(file: string, source: string): string[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out: string[] = [];
  for (const st of sf.statements) {
    if (
      (ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) &&
      st.moduleSpecifier &&
      ts.isStringLiteral(st.moduleSpecifier)
    ) {
      out.push(st.moduleSpecifier.text);
    }
  }
  return out;
}

/**
 * Value imports and re-exports of `@capacitor/*`: the entry reads `window.Capacitor` instead, so
 * a normal Hub link never loads Capacitor. `import type` and `export type ... from` pass; a
 * side-effect `import '@capacitor/x'` is a value import.
 */
function capacitorValueImportsOf(file: string, source: string): string[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out: string[] = [];
  for (const st of sf.statements) {
    if (
      !(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) ||
      !st.moduleSpecifier ||
      !ts.isStringLiteral(st.moduleSpecifier)
    ) {
      continue;
    }
    const spec = st.moduleSpecifier.text;
    if (spec !== '@capacitor' && !spec.startsWith('@capacitor/')) continue;
    const typeOnly = ts.isImportDeclaration(st)
      ? st.importClause?.isTypeOnly === true
      : st.isTypeOnly;
    if (!typeOnly) out.push(spec);
  }
  return out;
}

function capacitorViolations(
  parent: Map<string, string>,
  read: (file: string) => string,
): string[] {
  const out: string[] = [];
  for (const file of parent.keys()) {
    if (!isScript(file)) continue;
    for (const spec of capacitorValueImportsOf(file, read(file))) {
      out.push(`${chainTo(file, parent)} imports ${spec}`);
    }
  }
  return out;
}

/** BFS from `entry`. `read` and `exists` are injectable so a fixture graph can be walked. */
function reachedFrom(
  entry: string,
  resolve: (spec: string, from: string) => string | null,
  read: (file: string) => string,
): Map<string, string> {
  // file -> the file that first imported it (to print the chain)
  const parent = new Map<string, string>([[entry, '']]);
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift() as string;
    if (!isScript(file)) continue;
    for (const spec of staticImportsOf(file, read(file))) {
      const next = resolve(spec, file);
      if (next && !parent.has(next)) {
        parent.set(next, file);
        queue.push(next);
      }
    }
  }
  return parent;
}

function chainTo(file: string, parent: Map<string, string>): string {
  const chain: string[] = [];
  for (let f: string | undefined = file; f; f = parent.get(f)) {
    chain.unshift(path.relative(ROOT, f));
  }
  return chain.join(' -> ');
}

const violations = (parent: Map<string, string>) =>
  [...parent.keys()].filter((f) => FORBIDDEN_PREFIXES.some((p) => f.startsWith(p)));

describe('Hub entry chunk boundary', () => {
  it('main.tsx never statically reaches app/ui, app/pages or the iOS kit', () => {
    const aliases = readAliases();
    const parent = reachedFrom(
      path.join(SRC, 'main.tsx'),
      (spec, from) => resolveImport(spec, from, aliases),
      (f) => readFileSync(f, 'utf8'),
    );
    expect(parent.size).toBeGreaterThan(10); // the walk actually walked
    const bad = violations(parent).map((f) => chainTo(f, parent));
    expect(bad).toEqual([]);
  });

  it('main.tsx reaches no value import of @capacitor/*', () => {
    const aliases = readAliases();
    const read = (f: string) => readFileSync(f, 'utf8');
    const parent = reachedFrom(
      path.join(SRC, 'main.tsx'),
      (spec, from) => resolveImport(spec, from, aliases),
      read,
    );
    expect(capacitorViolations(parent, read)).toEqual([]);
  });

  it('main.tsx reaches the import-free bridge app/hubNative.ts (through the app session)', () => {
    const aliases = readAliases();
    const parent = reachedFrom(
      path.join(SRC, 'main.tsx'),
      (spec, from) => resolveImport(spec, from, aliases),
      (f) => readFileSync(f, 'utf8'),
    );
    expect(parent.has(path.join(SRC, 'app/hubNative.ts'))).toBe(true);
    expect(parent.has(path.join(SRC, 'app/keychainStore.ts'))).toBe(true);
  });

  it('walks the aliases the Hub declares, ios-kit included', () => {
    const aliases = readAliases();
    expect(aliases.map(([a]) => a)).toEqual(expect.arrayContaining(['@', '@mesaas/ios-kit']));
  });

  it('reports a static import into app/ui but not a dynamic one (fixture graph)', () => {
    const entry = path.join(SRC, 'fixture-entry.ts');
    const files: Record<string, string> = {
      [entry]: `import './mid'; export * from './reexport'; const lazy = () => import('./app/pages/Lazy');`,
      [path.join(SRC, 'mid.ts')]: `import { x } from './app/ui/Screen'; export { x };`,
      [path.join(SRC, 'reexport.ts')]: `export const y = 1;`,
      [path.join(SRC, 'app/ui/Screen.ts')]: `export const x = 1;`,
      [path.join(SRC, 'app/pages/Lazy.ts')]: `export const z = 1;`,
    };
    const resolve = (spec: string, from: string) => {
      const base = path.resolve(path.dirname(from), spec);
      return [base, base + '.ts'].find((f) => f in files) ?? null;
    };
    const parent = reachedFrom(entry, resolve, (f) => files[f]);
    const bad = violations(parent).map((f) => chainTo(f, parent));
    expect(bad).toEqual([
      'apps/hub/src/fixture-entry.ts -> apps/hub/src/mid.ts -> apps/hub/src/app/ui/Screen.ts',
    ]);
  });

  it('flags a value import of @capacitor/* but not import type (fixture graph)', () => {
    const entry = path.join(SRC, 'fixture-entry.ts');
    const files: Record<string, string> = {
      [entry]: `import './typed'; import './valued'; import './sideEffect'; import './reexported';`,
      [path.join(SRC, 'typed.ts')]:
        `import type { PluginListenerHandle } from '@capacitor/core'; export type { PermissionState } from '@capacitor/core'; export const a = 1;`,
      [path.join(SRC, 'valued.ts')]:
        `import { Capacitor } from '@capacitor/core'; export const b = Capacitor;`,
      [path.join(SRC, 'sideEffect.ts')]: `import '@capacitor/push-notifications';`,
      [path.join(SRC, 'reexported.ts')]: `export { registerPlugin } from '@capacitor/core';`,
    };
    const resolve = (spec: string, from: string) => {
      const base = path.resolve(path.dirname(from), spec);
      return [base, base + '.ts'].find((f) => f in files) ?? null;
    };
    const read = (f: string) => files[f];
    const parent = reachedFrom(entry, resolve, read);
    expect(capacitorViolations(parent, read)).toEqual([
      'apps/hub/src/fixture-entry.ts -> apps/hub/src/valued.ts imports @capacitor/core',
      'apps/hub/src/fixture-entry.ts -> apps/hub/src/sideEffect.ts imports @capacitor/push-notifications',
      'apps/hub/src/fixture-entry.ts -> apps/hub/src/reexported.ts imports @capacitor/core',
    ]);
  });

  it('reports a static import into app/native (fixture graph)', () => {
    const entry = path.join(SRC, 'fixture-entry.ts');
    const files: Record<string, string> = {
      [entry]: `import './app/native/push'; const lazy = () => import('./app/native/nativeBoot');`,
      [path.join(SRC, 'app/native/push.ts')]: `export const p = 1;`,
      [path.join(SRC, 'app/native/nativeBoot.ts')]: `export const n = 1;`,
    };
    const resolve = (spec: string, from: string) => {
      const base = path.resolve(path.dirname(from), spec);
      return [base, base + '.ts'].find((f) => f in files) ?? null;
    };
    const parent = reachedFrom(entry, resolve, (f) => files[f]);
    expect(violations(parent).map((f) => chainTo(f, parent))).toEqual([
      'apps/hub/src/fixture-entry.ts -> apps/hub/src/app/native/push.ts',
    ]);
  });
});
