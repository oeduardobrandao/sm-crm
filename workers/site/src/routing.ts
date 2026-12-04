/**
 * vercel.json routing, compiled for the Cloudflare site Worker.
 *
 * vercel.json stays the single routing contract (vercel-routing.test.ts guards it). This module
 * reproduces the subset of Vercel's semantics the file uses, so both hosts serve the same thing:
 * header rules all apply in file order with the last one winning per key, the first matching
 * redirect or rewrite wins, and sources follow path-to-regexp (case-sensitive, as live Vercel is: /Precos is a 404; `:name` is one
 * segment, `( … )` is a raw regex group). Anything outside that subset throws, so a new
 * vercel.json rule the Worker can't honor fails the tests instead of silently misrouting.
 */

export type VercelConfig = {
  headers: { source: string; headers: { key: string; value: string }[] }[];
  redirects: { source: string; destination: string; permanent: boolean }[];
  rewrites: { source: string; destination: string }[];
};

export class UnsupportedPatternError extends Error {
  constructor(source: string, reason: string) {
    super(`unsupported vercel.json source "${source}": ${reason}`);
    this.name = 'UnsupportedPatternError';
  }
}

/** What Vercel sends on static responses when no rule sets the header (checked against live). */
export const DEFAULT_HEADERS: Record<string, string> = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'Access-Control-Allow-Origin': '*',
};

const ASSET_PREFIXES = ['/assets/', '/hub/assets/', '/admin/assets/'] as const;

const compiled = new Map<string, RegExp>();

export function compileSource(source: string): RegExp {
  const cached = compiled.get(source);
  if (cached) return cached;
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ':') {
      const m = /^:([A-Za-z_]\w*)/.exec(source.slice(i));
      if (!m) throw new UnsupportedPatternError(source, `bare ":" at ${i}`);
      i += m[0].length;
      if (source[i] === '(') throw new UnsupportedPatternError(source, 'custom param pattern');
      out += `(?<${m[1]}>[^/#?]+?)`;
    } else if (ch === '(') {
      let depth = 0;
      const start = i;
      for (; i < source.length; i++) {
        if (source[i] === '\\') {
          i++;
          continue;
        }
        if (source[i] === '(') depth++;
        if (source[i] === ')' && --depth === 0) break;
      }
      if (depth !== 0) throw new UnsupportedPatternError(source, 'unbalanced group');
      i++;
      out += source.slice(start, i);
      // A modifier right after a group (`(/.*)?`) applies to the group, as in path-to-regexp.
      if (source[i] === '?' || source[i] === '*' || source[i] === '+') out += source[i++];
    } else if ('*+?{}'.includes(ch)) {
      throw new UnsupportedPatternError(source, `"${ch}" outside a group`);
    } else {
      out += ch.replace(/[.\\^$|[\]/]/g, '\\$&');
      i++;
    }
  }
  const re = new RegExp(`^${out}$`);
  compiled.set(source, re);
  return re;
}

function substitute(destination: string, groups: Record<string, string> | undefined): string {
  if (!groups) return destination;
  return destination.replace(/:([A-Za-z_]\w*)/g, (token, name: string) =>
    name in groups ? groups[name] : token,
  );
}

/** Only what vercel.json's header rules set for `path` (every match, last one wins per key). */
export function matchRuleHeaders(cfg: VercelConfig, path: string): Headers {
  const headers = new Headers();
  for (const rule of cfg.headers) {
    if (!compileSource(rule.source).test(path)) continue;
    for (const { key, value } of rule.headers) headers.set(key, value);
  }
  return headers;
}

/** Headers of a static response: Vercel's defaults, then the rules. */
export function resolveHeaders(cfg: VercelConfig, path: string): Headers {
  const headers = new Headers(DEFAULT_HEADERS);
  matchRuleHeaders(cfg, path).forEach((value, key) => headers.set(key, value));
  return headers;
}

export function matchRedirect(
  cfg: VercelConfig,
  path: string,
): { location: string; status: 307 | 308 } | null {
  for (const r of cfg.redirects) {
    const m = compileSource(r.source).exec(path);
    if (m)
      return { location: substitute(r.destination, m.groups), status: r.permanent ? 308 : 307 };
  }
  return null;
}

export function matchRewrite(
  cfg: VercelConfig,
  path: string,
): { destination: string; external: boolean } | null {
  for (const r of cfg.rewrites) {
    const m = compileSource(r.source).exec(path);
    if (m) {
      const destination = substitute(r.destination, m.groups);
      return { destination, external: destination.startsWith('https://') };
    }
  }
  return null;
}

/** `_headers` for the hashed-asset paths the Worker never sees (excluded from run_worker_first). */
export function renderAssetHeadersFile(cfg: VercelConfig): string {
  const blocks = ASSET_PREFIXES.map((prefix) => {
    const lines: string[] = [];
    resolveHeaders(cfg, `${prefix}x.js`).forEach((value, key) => {
      lines.push(`  ${canonicalName(key)}: ${value}`);
    });
    return `${prefix}*\n${lines.join('\n')}\n`;
  });
  return blocks.join('\n');
}

function canonicalName(key: string): string {
  return key.replace(/(^|-)([a-z])/g, (_, dash: string, c: string) => dash + c.toUpperCase());
}
