/**
 * mesaas-site: serves dist/ (CRM, Hub, Admin, landing, blog) with Vercel's semantics.
 *
 * Order, the contract (plan 2026-12-04-cloudflare-frontend-migration, Task 4):
 * 1. apex -> 308 to the canonical host, path and query kept
 * 2. vercel.json redirects
 * 3. filesystem (path, path + index.html for a trailing slash, path/index.html for a directory)
 * 4. vercel.json rewrites (external ones are proxied, redirects not followed)
 * 5. 404.html with status 404
 * Then vercel.json headers (matched on the request path, last rule wins), and noindex on any host
 * that is not the canonical one. Bodies are never rewritten.
 *
 * Hashed /assets/* never reach this code (run_worker_first excludes them); their headers come
 * from dist/_headers, which cf-build.ts renders from the same rules.
 */
import vercelJson from '../../../vercel.json';
import { matchRedirect, matchRewrite, resolveHeaders, type VercelConfig } from './routing';

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  CANONICAL_HOST: string;
  APEX_HOST: string;
}

const cfg = vercelJson as VercelConfig;

/** Headers the proxy never overrides on an upstream response. */
const PROXY_KEEP = new Set(['cache-control', 'access-control-allow-origin']);

function assetRequest(request: Request, path: string): Request {
  return new Request(new URL(path, request.url), {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET',
    headers: request.headers,
  });
}

function served(res: Response): boolean {
  return res.ok || res.status === 304;
}

async function fromFilesystem(request: Request, env: Env, path: string): Promise<Response | null> {
  const candidates = path.endsWith('/') ? [`${path}index.html`] : [path];
  const last = path.slice(path.lastIndexOf('/') + 1);
  if (!path.endsWith('/') && !last.includes('.')) candidates.push(`${path}/index.html`);
  for (const candidate of candidates) {
    const res = await env.ASSETS.fetch(assetRequest(request, candidate));
    if (served(res)) return res;
  }
  return null;
}

async function proxy(request: Request, destination: string, search: string): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.delete('host');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstream = await fetch(destination + search, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
  });
  return new Response(upstream.body, upstream);
}

type Routed = { res: Response; proxied: boolean };

async function route(request: Request, env: Env, url: URL): Promise<Routed> {
  const path = url.pathname;

  const redirect = matchRedirect(cfg, path);
  if (redirect) {
    const res = new Response(null, {
      status: redirect.status,
      headers: { location: redirect.location + url.search },
    });
    return { res, proxied: false };
  }

  const file = await fromFilesystem(request, env, path);
  if (file) return { res: new Response(file.body, file), proxied: false };

  const rewrite = matchRewrite(cfg, path);
  if (rewrite?.external) {
    return { res: await proxy(request, rewrite.destination, url.search), proxied: true };
  }
  if (rewrite) {
    const res = await env.ASSETS.fetch(assetRequest(request, rewrite.destination));
    if (served(res)) return { res: new Response(res.body, res), proxied: false };
  }

  const notFound = await env.ASSETS.fetch(assetRequest(request, '/404.html'));
  const res = new Response(notFound.body, { status: 404, headers: notFound.headers });
  return { res, proxied: false };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === env.APEX_HOST) {
      return new Response(null, {
        status: 308,
        headers: { location: `https://${env.CANONICAL_HOST}${url.pathname}${url.search}` },
      });
    }

    const { res, proxied } = await route(request, env, url);
    resolveHeaders(cfg, url.pathname).forEach((value, key) => {
      if (proxied && PROXY_KEEP.has(key)) return;
      res.headers.set(key, value);
    });
    if (url.hostname !== env.CANONICAL_HOST) res.headers.set('x-robots-tag', 'noindex, nofollow');
    return res;
  },
};
