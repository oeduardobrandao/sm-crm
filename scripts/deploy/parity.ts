/**
 * Parity harness: the same URLs against two origins (live Vercel vs the Cloudflare Worker),
 * comparing what a browser and a crawler would see: status, Location, the routing-relevant
 * headers, and which HTML shell answered (title + asset base, never hashes).
 *
 * Each URL goes out twice per origin, plain and as a browser navigation (Sec-Fetch-Mode:
 * navigate), because a navigation can take a different path on Cloudflare.
 *
 * CLI: tsx --tsconfig tsconfig.scripts.json scripts/deploy/parity.ts <originA> <originB> [--test-host]
 * Exits 1 when any difference is found. --test-host lets originB add noindex (cf.mesaas.com.br).
 */
import { fileURLToPath } from 'node:url';
import { APP_ROUTE_PREFIXES, PUBLIC_ROUTES } from '../../apps/crm/src/content/site-meta';

export const COMPARED_HEADERS = [
  'cache-control',
  'content-type',
  'x-frame-options',
  'x-robots-tag',
  'permissions-policy',
  'content-security-policy-report-only',
  'strict-transport-security',
  'cross-origin-opener-policy',
  'referrer-policy',
  'x-content-type-options',
  'access-control-allow-origin',
] as const;

export type Probe = {
  status: number;
  location: string | null;
  headers: Record<string, string>;
  shell: string | null;
};

const MISSING_ASSET = '/assets/nao-existe-abc123.js';

/**
 * Differences that are intended. Vercel answers a missing hashed JS file with the HTML 404 page;
 * the Worker answers with an empty 404 (no HTML parsed as a script).
 */
const KNOWN_DIFFS: { url: string; field: string }[] = [
  { url: MISSING_ASSET, field: 'content-type' },
  { url: MISSING_ASSET, field: 'shell' },
];

export function fingerprintHtml(html: string): string {
  const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  const base =
    /<script[^>]*type="module"[^>]*src="(\/(?:hub\/|admin\/)?assets\/)/i.exec(html)?.[1] ?? '';
  return `${title}|${base}`;
}

function normalize(header: string, value: string | undefined): string | undefined {
  if (header !== 'content-type' || value === undefined) return value;
  return value.replace(/;\s*charset=utf-8$/i, '');
}

/** `url` may carry a " [navigate]" tag; known differences match on the path alone. */
function known(url: string, field: string): boolean {
  const path = url.split(' ')[0];
  return KNOWN_DIFFS.some((d) => d.url === path && d.field === field);
}

export function compareProbes(
  url: string,
  a: Probe,
  b: Probe,
  originA: string,
  originB: string,
  opts: { testHost?: boolean } = {},
): string[] {
  const diffs: string[] = [];
  if (a.status !== b.status) diffs.push(`${url}: status ${a.status} vs ${b.status}`);
  const locB = b.location?.split(originB).join(originA) ?? null;
  if (a.location !== locB) diffs.push(`${url}: location ${a.location} vs ${b.location}`);
  // A redirect is its status and Location; Vercel sends redirects without the custom headers.
  const redirect = a.status >= 300 && a.status < 400 && a.status === b.status;
  for (const h of redirect ? [] : COMPARED_HEADERS) {
    const va = normalize(h, a.headers[h]);
    const vb = normalize(h, b.headers[h]);
    if (va === vb || known(url, h)) continue;
    if (h === 'x-robots-tag' && opts.testHost && va === undefined && vb?.includes('noindex')) {
      continue;
    }
    const show = (v: string | undefined) => (v === undefined ? '(missing)' : `"${v}"`);
    diffs.push(`${url}: ${h} ${show(va)} vs ${show(vb)}`);
  }
  if (a.shell !== b.shell && !known(url, 'shell')) {
    diffs.push(`${url}: shell "${a.shell}" vs "${b.shell}"`);
  }
  return diffs;
}

export function buildCorpus(): string[] {
  const urls = [
    ...PUBLIC_ROUTES.map((r) => r.path),
    ...APP_ROUTE_PREFIXES.flatMap((p) => [`/${p}`, `/${p}/1`]),
    '/',
    '/Precos',
    '/precos/',
    '/precos.html',
    '/en/',
    '/admin',
    '/admin/',
    '/admin/workspaces',
    '/acme/hub/tok',
    '/acme/hub/tok/ideias',
    '/hub/entrar',
    '/hub/app',
    '/hub/app/ajustes',
    '/relatorios/print/1',
    '/convite/x',
    '/clientes/1/hub/ideias',
    '/oaiq-frame.html',
    '/ig-collab-probe.jpg',
    '/logo-black-email.png',
    '/robots.txt',
    '/sitemap.xml',
    '/llms.txt',
    '/build-manifest.json',
    '/nao-existe',
    MISSING_ASSET,
    '/oauth/google/callback?state=parity',
  ];
  return [...new Set(urls)];
}

const NAVIGATE = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

async function probeUrl(origin: string, url: string, headers: Record<string, string>) {
  const res = await fetch(origin + url, { redirect: 'manual', headers });
  const picked: Record<string, string> = {};
  for (const h of COMPARED_HEADERS) {
    const v = res.headers.get(h);
    if (v !== null) picked[h] = v;
  }
  const isHtml = res.headers.get('content-type')?.includes('text/html') ?? false;
  const body = isHtml ? await res.text() : '';
  if (!isHtml) await res.body?.cancel();
  const probe: Probe = {
    status: res.status,
    location: res.headers.get('location'),
    headers: picked,
    shell: isHtml ? fingerprintHtml(body) : null,
  };
  return probe;
}

/** URLs that depend on the live build: a blog post and one hashed asset per shell. */
async function liveUrls(origin: string): Promise<string[]> {
  const urls: string[] = [];
  const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
  const post = /<loc>https?:\/\/[^<]*?(\/blog\/[^<]+)<\/loc>/.exec(sitemap)?.[1];
  if (post) urls.push(post);
  for (const page of ['/', '/acme/hub/tok', '/admin/']) {
    const html = await (await fetch(origin + page)).text();
    const asset = /src="(\/(?:hub\/|admin\/)?assets\/[^"]+\.js)"/.exec(html)?.[1];
    if (asset) urls.push(asset);
  }
  return urls;
}

async function main(): Promise<void> {
  const [originA, originB] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const testHost = process.argv.includes('--test-host');
  if (!originA || !originB) {
    console.error('usage: parity.ts <originA> <originB> [--test-host]');
    process.exit(2);
  }
  const corpus = [...buildCorpus(), ...(await liveUrls(originA))];
  const diffs: string[] = [];
  for (const url of corpus) {
    for (const headers of [{}, NAVIGATE]) {
      const [a, b] = await Promise.all([
        probeUrl(originA, url, headers),
        probeUrl(originB, url, headers),
      ]);
      const tag = headers === NAVIGATE ? `${url} [navigate]` : url;
      if (
        a.status === 200 &&
        b.status === 404 &&
        url.includes('/assets/') &&
        url !== MISSING_ASSET
      ) {
        diffs.push(`${tag}: build mismatch (asset only on ${originA}); deploy the same commit`);
        continue;
      }
      diffs.push(...compareProbes(tag, a, b, originA, originB, { testHost }));
    }
  }
  for (const d of diffs) console.log(d);
  console.log(`${corpus.length} URLs x 2, ${diffs.length} difference(s)`);
  process.exit(diffs.length ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  });
}
