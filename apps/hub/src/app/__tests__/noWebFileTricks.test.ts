import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Ruling 14 of PR 10: app-mode code (src/app) never saves a file or leaves the app the web way,
 * because in the Mesaas Hub shell those do nothing, or the wrong thing. Files go through
 * `saveFiles` (app/saveFile.ts), events through `addToCalendar` (app/calendar.ts) and outside
 * links through `openExternal` / `externalLinkProps` (app/externalLink.ts).
 *
 * Over every non-test file under src/app (TypeScript AST, so comments never count), it fails on:
 * a JSX `download` attribute, an assignment to `.download`, `setAttribute('download', ...)`,
 * the string `'_blank'` (a JSX `target="_blank"` included), a call to `window.open`,
 * `navigator.share` with a `files` property, and any `URL.createObjectURL` not on
 * CREATE_OBJECT_URL_ALLOWED.
 */

const APP = path.join(process.cwd(), 'apps/hub/src/app');

/** The one file allowed `'_blank'` and `window.open`: the browser branch of openExternal. */
const EXTERNAL_LINK = 'externalLink.ts';

/** File (relative to src/app) mapped to why it may call URL.createObjectURL. Starts empty. */
const CREATE_OBJECT_URL_ALLOWED: Record<string, string> = {};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const relOf = (file: string) => path.relative(APP, file).split(path.sep).join('/');

/** `window.open`, `globalThis.window.open`, `window['open']`... reduced to a dotted name. */
function dotted(node: ts.Expression): string | null {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return dotted(node.expression);
  if (ts.isPropertyAccessExpression(node)) {
    const left = dotted(node.expression);
    return left === null ? null : `${left}.${node.name.text}`;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    const left = dotted(node.expression);
    return left === null ? null : `${left}.${node.argumentExpression.text}`;
  }
  return null;
}

const endsWith = (name: string | null, tail: string) =>
  name !== null && (name === tail || name.endsWith(`.${tail}`));

function hasFilesProperty(arg: ts.Expression | undefined): boolean {
  if (!arg || !ts.isObjectLiteralExpression(arg)) return false;
  return arg.properties.some((p) => {
    if (ts.isSpreadAssignment(p) || !p.name) return false;
    return (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) && p.name.text === 'files';
  });
}

function isDownloadTarget(left: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(left)) return left.name.text === 'download';
  return (
    ts.isElementAccessExpression(left) &&
    ts.isStringLiteralLike(left.argumentExpression) &&
    left.argumentExpression.text === 'download'
  );
}

/** Every banned form in one source text, as `rule (file:line)` strings. */
function findWebFileTricks(
  fileName: string,
  text: string,
  opts: { allowBlankAndOpen?: boolean; allowCreateObjectUrl?: boolean } = {},
): string[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const out: string[] = [];
  const at = (node: ts.Node, rule: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    out.push(`${rule} (${fileName}:${line})`);
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === 'download') {
      at(node, 'JSX download attribute');
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      isDownloadTarget(node.left)
    ) {
      at(node, 'assignment to .download');
    }
    if (ts.isStringLiteralLike(node) && node.text === '_blank' && !opts.allowBlankAndOpen) {
      at(node, "'_blank'");
    }
    if (ts.isCallExpression(node)) {
      const callee = dotted(node.expression);
      if (endsWith(callee, 'window.open') && !opts.allowBlankAndOpen) at(node, 'window.open');
      const first = node.arguments[0];
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'setAttribute' &&
        first &&
        ts.isStringLiteralLike(first) &&
        first.text.toLowerCase() === 'download'
      ) {
        at(node, "setAttribute('download')");
      }
      if (endsWith(callee, 'navigator.share') && hasFilesProperty(node.arguments[0])) {
        at(node, 'navigator.share with files');
      }
      if (endsWith(callee, 'URL.createObjectURL') && !opts.allowCreateObjectUrl) {
        at(node, 'URL.createObjectURL');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

describe('noWebFileTricks (ruling 14)', () => {
  it('the real src/app tree has none', () => {
    const hits = walk(APP).flatMap((file) => {
      const rel = relOf(file);
      return findWebFileTricks(rel, readFileSync(file, 'utf8'), {
        allowBlankAndOpen: rel === EXTERNAL_LINK,
        allowCreateObjectUrl: rel in CREATE_OBJECT_URL_ALLOWED,
      });
    });
    expect(hits).toEqual([]);
  });

  it('walks the real files, externalLink.ts among them, and skips tests', () => {
    const files = walk(APP).map(relOf);
    expect(files).toContain(EXTERNAL_LINK);
    expect(files).toContain('pages/MarcaAppPage.tsx');
    expect(files.some((f) => f.includes('__tests__') || /\.test\./.test(f))).toBe(false);
  });

  it('every CREATE_OBJECT_URL_ALLOWED entry is a real file with a reason', () => {
    const files = new Set(walk(APP).map(relOf));
    for (const [file, reason] of Object.entries(CREATE_OBJECT_URL_ALLOWED)) {
      expect(files.has(file), file).toBe(true);
      expect(reason.trim().length, file).toBeGreaterThan(0);
    }
  });

  it.each([
    ['JSX download attribute', 'x.tsx', 'export const A = () => <a href="/f" download>f</a>;'],
    ['JSX download attribute', 'x.tsx', 'export const A = () => <a download="f.pdf">f</a>;'],
    ['assignment to .download', 'x.ts', 'const a = document.createElement("a"); a.download = "";'],
    [
      'assignment to .download',
      'x.ts',
      'const a = {} as Record<string, string>; a["download"] = "";',
    ],
    [
      "setAttribute('download')",
      'x.ts',
      "document.createElement('a').setAttribute('download', 'f');",
    ],
    ["'_blank'", 'x.tsx', 'export const A = () => <a href="/x" target="_blank">x</a>;'],
    ["'_blank'", 'x.tsx', "export const A = () => <a target={'_blank'}>x</a>;"],
    ["'_blank'", 'x.ts', 'const t = `_blank`;'],
    ["'_blank'", 'x.ts', "const a = document.createElement('a'); a.target = '_blank';"],
    ['window.open', 'x.ts', "window.open('https://x.test');"],
    ['window.open', 'x.ts', "globalThis.window.open('https://x.test');"],
    ['window.open', 'x.ts', "window['open']('https://x.test');"],
    ['navigator.share with files', 'x.ts', 'const files: File[] = []; navigator.share({ files });'],
    ['navigator.share with files', 'x.ts', 'navigator.share({ title: "a", files: [] });'],
    ['URL.createObjectURL', 'x.ts', 'URL.createObjectURL(new Blob([]));'],
  ])('fails on %s: %s', (rule, file, text) => {
    const hits = findWebFileTricks(file, text);
    expect(
      hits.some((h) => h.startsWith(rule)),
      hits.join(', '),
    ).toBe(true);
  });

  it('allows a link share without files', () => {
    expect(findWebFileTricks('x.ts', 'navigator.share({ url: "https://x.test" });')).toEqual([]);
  });

  it('never counts comments', () => {
    const text = [
      '// a.download = ""; window.open(url, "_blank");',
      '/* <a download target="_blank"> navigator.share({ files }) URL.createObjectURL(b) */',
      '/** window.open and _blank in a doc comment */',
      'export const ok = 1;',
    ].join('\n');
    expect(findWebFileTricks('x.tsx', text)).toEqual([]);
  });

  it('externalLink.ts may use _blank and window.open, no other file may', () => {
    const text = "window.open(href, '_blank', 'noopener,noreferrer');";
    expect(findWebFileTricks(EXTERNAL_LINK, text, { allowBlankAndOpen: true })).toEqual([]);
    expect(findWebFileTricks('other.ts', text)).toHaveLength(2);
  });

  it('an allowlisted file may call URL.createObjectURL', () => {
    const text = 'URL.createObjectURL(new Blob([]));';
    expect(findWebFileTricks('x.ts', text, { allowCreateObjectUrl: true })).toEqual([]);
  });
});
