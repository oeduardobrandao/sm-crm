import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * App-mode code (src/app) may reach the web Hub's components/ and pages/ only for content and
 * helpers, never for a web layout, dialog or page. Every import (static, re-export, type-only or
 * dynamic `import()`) from a non-test file under src/app that lands in components/ or pages/
 * must be on ALLOWED, with a reason. An entry nothing imports fails too, so the list only
 * describes what is really used.
 */

const SRC = path.join(process.cwd(), 'apps/hub/src');
const APP = path.join(SRC, 'app');

/** Target, relative to src and without extension, mapped to why the app may import it. */
const ALLOWED: Record<string, string> = {
  'components/WorkspaceMark': 'HubAppShell: the workspace logo mark, content only',
  'components/OptimizedImage': 'PostMediaPager: the image element with sizing, content only',
  'components/MediaUnavailable': 'PostMediaPager and the viewer stage: the lost-file placeholder',
  'components/PostCard': 'formatDate and getPlatformLabel helpers only',
  'components/posts/PlatformCaptions': 'usePlatformNames hook only',
  'components/PageBlocks': 'PR 6: page content blocks, rendered as content',
  'components/dashboard/DashboardCharts': 'Desempenho: the charts themselves, content',
  'components/posts/mediaNotes/MediaPinLayer': 'viewer stage: pins over the media, content',
  'components/TextDiff': 'suggestion editor: the text diff, content',
  'components/RichTextContent': 'suggestion editor: rich text rendering, content',
  'components/posts/SuggestionDiff': 'suggestionDiffBlocks and hasFormatOnlyChange helpers only',
  'components/posts/references/referenceErrors': 'referenceErrorCode and referenceErrorMessage',
  'components/posts/references/referenceFormat': 'referenceTitle and formatMegabytes helpers',
  'components/StatusFilterChips': 'PR 5 Postagens filters: the StatusFilter type only',
  'components/MediaFilterDropdown': 'PR 5 Postagens filters: the MediaFilter type only',
  'components/MonthFilterDropdown': 'PR 5 Postagens filters: the MonthFilterOption type only',
  'pages/agenda/AgendaCard': 'localeDe helper only (Início needs-you row)',
  'pages/agenda/formatar': 'date and time formatting helpers',
  'pages/agenda/agendaTexto': 'Agenda text helpers',
  'pages/agenda/remarcar': 'reschedule validation helpers',
  'pages/aprovacoes/linhaFormat': 'Linha editorial formatting helpers',
};

/** Web layouts and dialogs that app mode replaces with native screens; never on ALLOWED. */
const NEVER: RegExp[] = [
  /^components\/posts\/PostDetailDialog$/,
  /^components\/posts\/CorrectionPanel$/,
  /^components\/material\/MaterialRequestDialog$/,
  /^components\/PostMediaLightbox$/,
  /^components\/dashboard\/ConnectedAccounts$/,
  /^components\/posts\/references\/(ReferencePicker|ReferenceViewer)$/,
  /^components\/ui\/Hub\w*Dialog$/,
  /^pages\/[^/]+$/,
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

function specifiers(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push(node.arguments[0].text);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      out.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** The import target relative to src, without extension, when it lands in components/ or pages/. */
function webTarget(spec: string, from: string): string | null {
  let abs: string;
  if (spec.startsWith('@/')) abs = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) abs = path.resolve(path.dirname(from), spec);
  else return null;
  const rel = path
    .relative(SRC, abs)
    .split(path.sep)
    .join('/')
    .replace(/\.(tsx?|jsx?)$/, '')
    .replace(/\/index$/, '');
  return rel.startsWith('components/') || rel.startsWith('pages/') ? rel : null;
}

function collect(): Map<string, string[]> {
  const used = new Map<string, string[]>();
  for (const file of walk(APP)) {
    for (const spec of specifiers(file)) {
      const target = webTarget(spec, file);
      if (!target) continue;
      used.set(target, [...(used.get(target) ?? []), path.relative(SRC, file)]);
    }
  }
  return used;
}

describe('src/app never imports a web layout', () => {
  const used = collect();

  it('finds imports to check (the walk works)', () => {
    expect(used.size).toBeGreaterThan(0);
  });

  it('every import into components/ or pages/ is allowed', () => {
    const offending = [...used.entries()]
      .filter(([target]) => !(target in ALLOWED))
      .map(([target, files]) => `${target} <- ${files.join(', ')}`);
    expect(offending).toEqual([]);
  });

  it('every allowed entry is still imported', () => {
    const unused = Object.keys(ALLOWED).filter((target) => !used.has(target));
    expect(unused).toEqual([]);
  });

  it('every allowed entry has a reason and none is a web layout or page', () => {
    for (const [target, reason] of Object.entries(ALLOWED)) {
      expect(reason.trim().length, target).toBeGreaterThan(0);
      for (const rule of NEVER) expect(rule.test(target), target).toBe(false);
    }
  });
});
