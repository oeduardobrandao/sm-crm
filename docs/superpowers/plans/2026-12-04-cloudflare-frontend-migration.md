# Frontend hosting: Vercel to Cloudflare Workers, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve www.mesaas.com.br (CRM, Hub, Admin, landing, blog) from a Cloudflare Worker with static assets instead of Vercel. Behavior must match Vercel for every route, rollback must stay instant, and the frontend bill should drop from about $47/month to about $5–6.

**Architecture:** The same `npm` build produces `dist/`. A Worker (`workers/site`) serves `dist/` through the `ASSETS` binding. It reads the **existing `vercel.json`** at bundle time and reproduces Vercel's semantics: redirects, then the filesystem, then rewrites in order, then `404.html` with status 404, with header rules where every match applies and the last one wins. So `vercel.json` stays the single routing contract while both hosts are live, and `vercel-routing.test.ts` keeps guarding it. Hashed `/assets/*` bypass the Worker, so they are free static requests, and get their headers from a generated `_headers` file. The migration runs in phases: move the DNS zone with no traffic change, run in parallel on `cf.mesaas.com.br` with an automated parity diff against live Vercel, cut over with Worker routes on proxied records (rollback = delete the routes), then clean up.

**Tech Stack:** Cloudflare Workers + static assets, Workers Builds, Wrangler 4, TypeScript, Vitest, tsx scripts.

**Spec:** No separate spec. Decisions come from the 2026-12-04 session (Vercel invoice Oct 16–Nov 15, 2026: $47.28 = Pro $20 + Flat Rate CDN 10M $20 + 6,496 build CPU minutes $5.57 + storage $0.87 + Web Analytics $0.84; 12,667,733 edge requests). They are recorded in Global Constraints below.

## Global Constraints

- DNS for `mesaas.com.br` is on Vercel's nameservers (`ns1/ns2.vercel-dns.com`), and the registrar is registro.br. The apex answers `308` to `https://www.mesaas.com.br/` (path and query preserved). `www` is canonical.
- Cloudflare per-file asset limit: **25 MiB**. Asset files per version: 20,000 (Free) / 100,000 (Paid). Today's build has 1,028 files, and one exceeds the limit: `dist/assets/ffmpeg-core-*.wasm` at 32,232,419 bytes.
- Workers Paid plan ($5/month) is required. Worker-first requests are billed as Worker requests (10M/month included, then $0.30 per million), and the free plan answers 429 past 100k/day.
- Workers Builds (Paid): 6,000 build minutes/month included, then $0.005/min; 6 concurrent builds; **20-minute timeout**; 4 vCPU / 8 GB. A local build of the three apps plus the prerender takes about 50 s.
- `html_handling: "none"` and `not_found_handling: "none"`. Never use `"404-page"` or `"single-page-application"`: with them set, navigation requests skip the Worker on a compatibility date of 2025-04-01 or later.
- `_headers` is not applied to responses the Worker generates. Every Worker-served response gets its headers in code.
- Old asset versions are not retained across deploys. The same is true on Vercel today (no Skew Protection), so `packages/app-lifecycle` stale-chunk recovery must keep working. Not a regression to fix here.
- Production-only build variables (`VITE_GOOGLE_ADS_ID`, `VITE_META_PIXEL_ID`, `VITE_OPENAI_PIXEL_ID`, `VITE_CF_BEACON_TOKEN`, plus any Task 0 marks production-only) must never reach a preview build.
- `blog:sync` must fail closed in production on both hosts (today it keys on `VERCEL_ENV === 'production'`).
- Secrets never go on the command line. Supabase secrets use `--env-file` with a temporary `chmod 600` file that is deleted afterwards.
- User-facing copy: Portuguese for the PT pages, no em-dashes in new copy (use a period or colon).
- Every step is tagged **[User]** (needs dashboard, registrar, billing or production-secret access) or **[Agent]**. A [User] step is followed by an [Agent] verification command.
- Merging to `main` deploys the frontend on Vercel immediately, and after Task 7 on Cloudflare too.

## Review Focus

1. **Case and trailing slashes** (`/Precos`, `/precos/`, `/clientes/`, `/admin`, `/admin/`): path-to-regexp is case-insensitive by default. The compiler is too (`i` flag), and the parity corpus includes these URLs so live Vercel settles it. Test in Task 3 and corpus in Task 5.
2. **Browser navigations vs curl**: a request with `Sec-Fetch-Mode: navigate` / `Sec-Fetch-Dest: document` must get the same status, body shell and headers as a plain request. The Worker test (Task 4) and the parity harness (Task 5) send both.
3. **Missing hashed chunk after a deploy** (`/assets/does-not-exist-abc123.js`): must be a 404 that is not HTML and not `immutable`, or a stale tab caches an HTML page as JS. Parity corpus (Task 5) and local check (Task 4 Step 5).
4. **Google OAuth callback proxy** (`/oauth/google/callback?code=…&state=…`): query string intact, upstream `302` and `Location` passed through unfollowed, `Set-Cookie` preserved. Worker test (Task 4) and parity (Task 5).
5. **Third-party fetchers**: Meta fetching `/ig-collab-probe.jpg`, email clients loading `/logo-black-email.png`, Gotenberg printing `/relatorios/print/:id`, OG crawlers. All must get `200` with the right `Content-Type` and no bot challenge. Zone settings (Task 7 Step 1) and parity corpus (Task 5).

---

## Phase 0: Inventory and prerequisites

### Task 0: Capture what lives only in dashboards

**Files:**
- Create: `docs/cloudflare-migration-inventory.md` (no secret values, names and environments only)

- [ ] **Step 1 [User]:** Export the DNS zone from Vercel (Dashboard > Domains > mesaas.com.br > DNS records, or `vercel dns ls mesaas.com.br`). Note that Vercel's own apex/`www` records are implicit and may be missing from the export.
- [ ] **Step 2 [User]:** List Vercel environment variables with their environments (Production / Preview / Development / branch-specific, e.g. a `staging` branch override) from `vercel env ls`. Names only.
- [ ] **Step 3 [User]:** Record from the Vercel dashboard: the Node.js version, every domain attached to the project and its redirect settings, whether preview deployments are used and by whom, and any Vercel Firewall or password-protection settings.
- [ ] **Step 4 [User]:** At registro.br, record whether DNSSEC is enabled for `mesaas.com.br` (DS records present).
- [ ] **Step 5 [User]:** In the existing Cloudflare account (the one with R2, Stream and Workers AI), confirm the Workers plan (Paid needed). Pick the public HTTPS host for vendor files in R2: a bucket's `*.r2.dev` URL or a custom domain. `cdn.mesaas.com` appears in the CSP but does not resolve today, so don't assume it. Record the base URL as `FFMPEG_CDN_BASE` in the inventory.
- [ ] **Step 5b [User]:** From the Vercel Domains page, record the values Vercel tells external DNS providers to use for the apex and `www` (A / CNAME). Also record the expiry date of the current `www` certificate (`echo | openssl s_client -connect www.mesaas.com.br:443 -servername www.mesaas.com.br 2>/dev/null | openssl x509 -noout -enddate`).
- [ ] **Step 6 [Agent]:** Write `docs/cloudflare-migration-inventory.md`: the record table (type, name, value, TTL, proxied=no), the env-var table (name, environments, production-only yes/no), the Node version, and the DNSSEC status. Cross-check the DNS table against `dig @ns1.vercel-dns.com <name> <type>` for each record, plus `MX`, `TXT` (SPF, DMARC, Google/Apple/Meta verification), Resend DKIM (`resend._domainkey`), `CAA`, and the `_dmarc` subdomain.
- [ ] **Step 7:** Commit.

```bash
git add docs/cloudflare-migration-inventory.md
git commit -m "docs: inventário da migração do frontend para Cloudflare"
```

---

## Phase 1: Code (ships on Vercel first, no behavior change there)

### Task 1: Move the ffmpeg wasm off the bundle and guard asset limits

**Files:**
- Modify: `apps/crm/src/pages/entregas/media-editor/exportVideo.ts:3-4,67`
- Create: `apps/crm/src/pages/entregas/media-editor/ffmpegCdn.ts`
- Create: `scripts/deploy/asset-limits.ts`
- Test: `apps/crm/src/pages/entregas/media-editor/__tests__/ffmpegCdn.test.ts`, `scripts/deploy/__tests__/asset-limits.test.ts`
- Modify: `.github/workflows/ci.yml` (job `landing-prerender-smoke`, after the prerender step), `tsconfig.scripts.json` (`include` += `"scripts/deploy/**/*.ts"`)

**Interfaces:**
- Produces: `FFMPEG_CDN_BASE: string` (the value Task 0 recorded, `https://`, no trailing slash), `FFMPEG_CORE_VERSION: string`, `FFMPEG_WASM_URL: string` (`ffmpegCdn.ts`); `findAssetLimitViolations(dir: string, opts?: { maxBytes?: number; maxFiles?: number }): { path: string; reason: 'too_large' | 'too_many_files'; bytes?: number }[]` (`asset-limits.ts`, default `maxBytes = 25 * 1024 * 1024`, `maxFiles = 20_000`). When run as a CLI (`tsx scripts/deploy/asset-limits.ts dist`) it exits 1 on any violation and prints each one.

- [ ] **Step 1: Write the failing tests**

```ts
// ffmpegCdn.test.ts
import pkg from '<repo-root>/package.json'; // relative path from the test file
import { FFMPEG_CDN_BASE, FFMPEG_CORE_VERSION, FFMPEG_WASM_URL } from '../ffmpegCdn';
test('wasm version matches the installed @ffmpeg/core (bump = re-upload)', () => {
  expect(FFMPEG_CORE_VERSION).toBe(pkg.dependencies['@ffmpeg/core']);
});
test('wasm URL is versioned on the CDN', () => {
  expect(FFMPEG_CDN_BASE).toMatch(/^https:\/\/[^/]+$/);
  expect(FFMPEG_WASM_URL).toBe(`${FFMPEG_CDN_BASE}/vendor/ffmpeg-core/${FFMPEG_CORE_VERSION}/ffmpeg-core.wasm`);
});

// asset-limits.test.ts (tmp dir fixtures)
test('flags a file over the byte limit', ...)          // 11-byte file, maxBytes 10 -> [{ reason: 'too_large', bytes: 11 }]
test('flags a tree over the file-count limit', ...)    // 3 files, maxFiles 2 -> one 'too_many_files'
test('passes a compliant tree', ...)                   // -> []
```

- [ ] **Step 2: Run them and confirm they fail** — `npx vitest run apps/crm/src/pages/entregas/media-editor/__tests__/ffmpegCdn.test.ts scripts/deploy/__tests__/asset-limits.test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement.** In `exportVideo.ts`, remove `import wasmURL from '@ffmpeg/core/wasm?url'` and pass `wasmURL: FFMPEG_WASM_URL`. `coreURL` stays a local `?url` import. Then `vite build` no longer emits the wasm.
- [ ] **Step 4 [User]:** Upload `node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm` (byte-identical to the file Vite emits today, checked with `cmp`) to the R2 bucket behind `FFMPEG_CDN_BASE` at `vendor/ffmpeg-core/0.12.10/ffmpeg-core.wasm` with `Content-Type: application/wasm` and `Cache-Control: public, max-age=31536000, immutable`. Add a bucket CORS rule allowing `GET` from `https://www.mesaas.com.br`, `https://cf.mesaas.com.br` and `http://localhost:5173`. If the host is a custom domain, add it to `connect-src` in `vercel.json`'s CSP (`*.r2.dev` is already there).
- [ ] **Step 5 [Agent]: Verify the upload** — `curl -sI -H 'Origin: https://www.mesaas.com.br' "$FFMPEG_CDN_BASE/vendor/ffmpeg-core/0.12.10/ffmpeg-core.wasm"` → `200`, `content-type: application/wasm`, `access-control-allow-origin` present.
- [ ] **Step 6: Run tests, build, and check limits** — the tests PASS; then `VITE_SUPABASE_URL=https://placeholder.supabase.co VITE_SUPABASE_ANON_KEY=placeholder npx vite build --config apps/crm/vite.config.ts && npx tsx --tsconfig tsconfig.scripts.json scripts/deploy/asset-limits.ts dist` → exit 0, and `ls dist/assets/*.wasm` → none.
- [ ] **Step 7:** Add the `asset-limits.ts dist` command to `landing-prerender-smoke` after the prerender step.
- [ ] **Step 8: Browser check** — `npm run dev:env`, open a post's media editor, export a short video, and confirm the wasm loads from `FFMPEG_CDN_BASE` in the network panel and the export finishes.
- [ ] **Step 9:** Commit (`feat(crm): ffmpeg wasm servido pelo CDN e guarda de limite de assets`), then open the PR and merge. This ships on Vercel by itself.

### Task 2: Host-neutral deploy environment and build wrapper

**Files:**
- Create: `scripts/deploy/deploy-env.ts`, `scripts/deploy/cf-build.ts`, `.node-version` (content `22`, or the version Task 0 recorded)
- Modify: `scripts/seo/blog-sync.ts:21,45` (use `resolveDeployEnv`)
- Modify: `apps/crm/src/lib/acquisition.ts:88` (also ignore `host.endsWith('.workers.dev')`)
- Test: `scripts/deploy/__tests__/deploy-env.test.ts`, `scripts/deploy/__tests__/cf-build.test.ts`, `scripts/seo/__tests__/blog-sync.test.ts` (extend), `apps/crm/src/lib/__tests__/acquisition.test.ts` (extend)

**Interfaces:**
- Produces: `type DeployEnv = 'production' | 'preview' | 'development'`; `resolveDeployEnv(env: Record<string, string | undefined>): DeployEnv`; `PRODUCTION_ONLY_VARS: readonly string[]`; `buildEnvFor(env: Record<string, string | undefined>): Record<string, string | undefined>` (returns a copy with `DEPLOY_ENV` set and, unless production, the `PRODUCTION_ONLY_VARS` deleted).
- Consumes (Task 3): `renderAssetHeadersFile(cfg: VercelConfig): string` from `workers/site/src/routing.ts`. Do Task 3 before running `cf-build.ts` end to end.

- [ ] **Step 1: Write the failing tests**

```ts
// deploy-env.test.ts
test.each([
  [{ DEPLOY_ENV: 'preview', VERCEL_ENV: 'production' }, 'preview'],   // explicit wins
  [{ VERCEL_ENV: 'production' }, 'production'],
  [{ VERCEL_ENV: 'preview' }, 'preview'],
  [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }, 'production'],
  [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'staging' }, 'preview'],
  [{}, 'development'],
])('resolveDeployEnv(%o) = %s', (env, expected) => expect(resolveDeployEnv(env)).toBe(expected));

// cf-build.test.ts
test('preview build drops every production-only var', () => {
  const out = buildEnvFor({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feat/x', VITE_META_PIXEL_ID: '1', VITE_SUPABASE_URL: 'u' });
  expect(out.VITE_META_PIXEL_ID).toBeUndefined();
  expect(out.VITE_SUPABASE_URL).toBe('u');
  expect(out.DEPLOY_ENV).toBe('preview');
});
test('production build keeps them', ...);  // WORKERS_CI_BRANCH 'main' -> VITE_META_PIXEL_ID '1', DEPLOY_ENV 'production'
test('PRODUCTION_ONLY_VARS covers the pixels and the analytics token', () =>
  expect(PRODUCTION_ONLY_VARS).toEqual(expect.arrayContaining(['VITE_GOOGLE_ADS_ID', 'VITE_META_PIXEL_ID', 'VITE_OPENAI_PIXEL_ID', 'VITE_CF_BEACON_TOKEN'])));

// blog-sync.test.ts (extend): env { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' } with missing Supabase vars -> throws (fails closed)
// acquisition.test.ts (extend): referrer https://feat-x-mesaas-site.acct.workers.dev is ignored like *.vercel.app
```

- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** `deploy-env.ts`. Change `blog-sync.ts` to take `env: Record<string, string | undefined>` and compute `prod = resolveDeployEnv(env) === 'production'`. Add `.workers.dev` to `isIgnoredHost`. Add any extra production-only names from Task 0's inventory to `PRODUCTION_ONLY_VARS`.
- [ ] **Step 4: Implement** `cf-build.ts`, the Workers Builds build command. It runs `vercel.json`'s `buildCommand` through `sh -c` with `buildEnvFor(process.env)`, so the step list stays in one place. Then it runs `findAssetLimitViolations('dist')` and exits 1 on any violation. Then it writes `dist/_headers` from `renderAssetHeadersFile(vercelConfig)` and `dist/.assetsignore` with the line `**/.gitkeep`. At startup it logs `deploy env: <env>, branch: <WORKERS_CI_BRANCH>` (no other variables).
- [ ] **Step 5: Run the tests** → PASS. Run `npm run test -- scripts/seo` → PASS.
- [ ] **Step 6:** Commit (`feat(deploy): ambiente de deploy neutro e build do Cloudflare`).

### Task 3: Compile vercel.json routing into a pure module

**Files:**
- Create: `workers/site/src/routing.ts`
- Test: `workers/site/src/__tests__/routing.test.ts` (`// @vitest-environment node`)
- Modify: `vitest.config.ts` (`include` += `'workers/site/**/__tests__/**/*.test.ts'`), `tsconfig.scripts.json` (`include` += `"workers/site/src/**/*.ts"`)

**Interfaces:**
- Produces:
  - `type VercelConfig = { headers: { source: string; headers: { key: string; value: string }[] }[]; redirects: { source: string; destination: string; permanent: boolean }[]; rewrites: { source: string; destination: string }[] }`
  - `class UnsupportedPatternError extends Error`
  - `compileSource(source: string): RegExp`: `:name` → named group `[^/#?]+?`, `( … )` groups pass through as regex, other characters escaped (so `.` is literal), anchored `^…$`, flag `i`. Throws `UnsupportedPatternError` on `*`, `{`, `+`, `?` outside a group, or `:name(` custom params.
  - `DEFAULT_HEADERS: Record<string, string>` = `{ 'Cache-Control': 'public, max-age=0, must-revalidate', 'Access-Control-Allow-Origin': '*' }` (what live Vercel sends today on static responses; Task 7's parity run confirms or corrects it)
  - `resolveHeaders(cfg: VercelConfig, path: string): Headers`: starts from `DEFAULT_HEADERS`, then applies every matching rule in file order, a later rule overriding the same key (case-insensitive)
  - `matchRedirect(cfg, path): { location: string; status: 307 | 308 } | null` (`permanent` → 308)
  - `matchRewrite(cfg, path): { destination: string; external: boolean } | null`: first match in order; `:name` in the destination is replaced by the captured value; `external` = destination starts with `https://`
  - `renderAssetHeadersFile(cfg: VercelConfig): string`: a `_headers` block for each of `/assets/*`, `/hub/assets/*`, `/admin/assets/*`, using `resolveHeaders(cfg, '<prefix>x.js')`

- [ ] **Step 1: Write the failing tests** (they import the real `vercel.json`)

```ts
test('every source in vercel.json compiles', () => {
  for (const s of [...cfg.headers, ...cfg.redirects, ...cfg.rewrites].map((r) => r.source))
    expect(() => compileSource(s)).not.toThrow();
});
test('unsupported syntax fails loudly', () => expect(() => compileSource('/a/*')).toThrow(UnsupportedPatternError));
test('literal dot', () => expect(compileSource('/(.*).html').test('/fooXhtml')).toBe(false));
test('case-insensitive like path-to-regexp', () => expect(compileSource('/precos').test('/Precos')).toBe(true));
test('hub params do not cross segments', () => {
  expect(compileSource('/:workspace/hub/:token').test('/acme/hub/tok')).toBe(true);
  expect(compileSource('/:workspace/hub/:token').test('/acme/hub/tok/postagens')).toBe(false);
});
test('blog slug rewrite substitutes the param', () =>
  expect(matchRewrite(cfg, '/blog/meu-post')).toEqual({ destination: '/blog/meu-post.html', external: false }));
test('print rewrites to hub, not the app shell', () =>
  expect(matchRewrite(cfg, '/relatorios/print/9')?.destination).toBe('/hub/index.html'));
test('oauth callback is external and wins over the app-shell regex', () =>
  expect(matchRewrite(cfg, '/oauth/google/callback')).toEqual({ destination: expect.stringMatching(/^https:\/\/.*supabase\.co\//), external: true }));
test('unknown path has no rewrite', () => expect(matchRewrite(cfg, '/nao-existe')).toBeNull());
test('/en/ redirects 308 to /en', () => expect(matchRedirect(cfg, '/en/')).toEqual({ location: '/en', status: 308 }));
test('last matching header rule wins', () => {
  expect(resolveHeaders(cfg, '/oaiq-frame.html').get('x-frame-options')).toBe('SAMEORIGIN');
  expect(resolveHeaders(cfg, '/precos').get('x-frame-options')).toBe('DENY');
  expect(resolveHeaders(cfg, '/acme/hub/tok/ideias').get('permissions-policy')).toContain('microphone=(self)');
  expect(resolveHeaders(cfg, '/dashboard').get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
});
test('hashed assets are immutable and keep security headers', () => {
  const h = resolveHeaders(cfg, '/hub/assets/a.js');
  expect(h.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(h.get('strict-transport-security')).toContain('preload');
});
test('_headers file has the three asset prefixes', () => {
  const f = renderAssetHeadersFile(cfg);
  for (const p of ['/assets/*', '/hub/assets/*', '/admin/assets/*']) expect(f).toContain(`${p}\n`);
  expect(f).toContain('  Cache-Control: public, max-age=31536000, immutable');
});
```

- [ ] **Step 2: Run them and confirm they fail** — `npx vitest run workers/site` → FAIL.
- [ ] **Step 3: Implement `routing.ts`.**
- [ ] **Step 4: Run the tests** → PASS. `npx tsc -p tsconfig.scripts.json` → clean.
- [ ] **Step 5:** Commit (`feat(site-worker): roteamento compilado do vercel.json`).

### Task 4: The site Worker

**Files:**
- Create: `workers/site/src/index.ts`, `wrangler.jsonc` (repo root)
- Test: `workers/site/src/__tests__/worker.test.ts` (`// @vitest-environment node`)
- Modify: `package.json` (devDependency `wrangler@^4`)

**Interfaces:**
- Consumes: everything Task 3 produces.
- Produces: `interface Env { ASSETS: { fetch(req: Request): Promise<Response> }; CANONICAL_HOST: string; APEX_HOST: string }`; `default { fetch(request: Request, env: Env): Promise<Response> }`. The Worker never rewrites response bodies (analytics is mounted client-side in Task 8).

Request order, which is the contract:
1. Host is `APEX_HOST` → `308` to `https://${CANONICAL_HOST}${path}${search}`.
2. `matchRedirect` → that status with `Location` (query preserved).
3. Filesystem: `ASSETS.fetch` on `path` (with `index.html` appended when the path ends in `/`). If that misses and the path has no extension, try `${path}/index.html`. A `200` or `304` is served. The original request's headers are forwarded so conditional requests still get `304`.
4. `matchRewrite`: external → `fetch(destination + search, { method, headers + X-Forwarded-For: CF-Connecting-IP, body, redirect: 'manual' })`, response passed through; internal → `ASSETS.fetch(destination)`.
5. Otherwise `ASSETS.fetch('/404.html')` with status `404`.
6. Every response except the external proxy's: headers = `resolveHeaders(cfg, originalPath)` set over the asset response's headers. For the proxy, only the security headers from `resolveHeaders` are added; upstream `Location`, `Set-Cookie` and `Cache-Control` are kept.
7. Host is neither `CANONICAL_HOST` nor `APEX_HOST` (the test host, any preview or version URL) → `X-Robots-Tag: noindex, nofollow` on every Worker response. This rule is permanent.

`wrangler.jsonc`: `name: "mesaas-site"`, `main: "workers/site/src/index.ts"`, `compatibility_date: "2026-11-01"`, `workers_dev: false`, `preview_urls: false` (no public version URLs; turn them on later only behind Cloudflare Access), `assets: { directory: "./dist", binding: "ASSETS", html_handling: "none", not_found_handling: "none", run_worker_first: ["/*", "!/assets/*", "!/hub/assets/*", "!/admin/assets/*"] }`, `vars: { CANONICAL_HOST: "www.mesaas.com.br", APEX_HOST: "mesaas.com.br" }`, `routes: [{ pattern: "cf.mesaas.com.br", custom_domain: true }]`.

- [ ] **Step 1: Write the failing tests.** The fake `ASSETS` is a `Map<path, { body, contentType }>` built from a small fixture (`/index.html`, `/app.html`, `/hub/index.html`, `/admin/index.html`, `/precos.html`, `/404.html`, `/oaiq-frame.html`, `/ig-collab-probe.jpg`). `fetch` is stubbed with `vi.stubGlobal`.

```ts
test('apex redirects 308 with path and query', ...)       // https://mesaas.com.br/precos?a=1 -> 308, location https://www.mesaas.com.br/precos?a=1
test('/en/ -> 308 /en', ...)
test('/ serves index.html with must-revalidate', ...)
test('/precos serves precos.html (rewrite after filesystem miss)', ...)
test('/precos.html is served directly, not redirected', ...)   // html_handling none
test('app route serves app.html with noindex', ...)            // /clientes/12 -> app.html, x-robots-tag noindex
test('hub link serves hub shell with mic allowed', ...)        // /acme/hub/tok/ideias
test('/admin and /admin/x serve the admin shell', ...)
test('unknown path -> 404 status with 404.html body', ...)
test('navigation headers do not change the result', ...)       // same as above with Sec-Fetch-Mode: navigate
test('oauth callback proxies with query, no redirect follow, Set-Cookie kept', ...)
  // stubbed fetch receives https://<ref>.supabase.co/functions/v1/google-integration/callback?code=c&state=s, init.redirect === 'manual';
  // upstream 302 Location X + Set-Cookie Y reach the client unchanged
test('If-None-Match is forwarded so 304 passes through', ...)
test('non-canonical hosts are noindex, www is not', ...)       // cf.mesaas.com.br/precos -> x-robots-tag noindex; www.mesaas.com.br/precos -> none
test('response bodies pass through byte-identical', ...)       // /oaiq-frame.html body === fixture body (the frame must stay empty)
test('wrangler.jsonc keeps the routing invariants', ...)       // parse JSONC (strip // comments): html_handling 'none', not_found_handling 'none',
                                                               // run_worker_first excludes the three asset prefixes, workers_dev false, preview_urls false
```

- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** `index.ts` and `wrangler.jsonc`.
- [ ] **Step 4: Run the tests** → PASS. Then `npx tsc -p tsconfig.scripts.json`, `npm run lint` and `npm run format:check` → clean.
- [ ] **Step 5: Local end-to-end run.** Run `WORKERS_CI=1 WORKERS_CI_BRANCH=feat/x VITE_SUPABASE_URL=https://placeholder.supabase.co VITE_SUPABASE_ANON_KEY=placeholder npx tsx --tsconfig tsconfig.scripts.json scripts/deploy/cf-build.ts`, then `npx wrangler dev --local`. Spot-check with `curl -sI localhost:8787/precos`, `/clientes/1`, `/acme/hub/tok`, `/nao-existe` (404) and `/assets/missing.js` (404, no `immutable`, not `text/html`). `blog:sync` with placeholder variables skips DB posts in preview mode, which is expected.
- [ ] **Step 6:** Commit (`feat(site-worker): worker do site sobre os assets estáticos`).

### Task 5: Parity harness against live Vercel

**Files:**
- Create: `scripts/deploy/parity.ts`, `scripts/deploy/parity-corpus.ts`
- Test: `scripts/deploy/__tests__/parity.test.ts`

**Interfaces:**
- Produces:
  - `COMPARED_HEADERS = ['cache-control','content-type','x-frame-options','x-robots-tag','permissions-policy','content-security-policy-report-only','strict-transport-security','cross-origin-opener-policy','referrer-policy','x-content-type-options','access-control-allow-origin'] as const`
  - `type Probe = { status: number; location: string | null; headers: Record<string, string>; shell: string | null }`
  - `fingerprintHtml(html: string): string`: `<title>` text + the base of the first module script (`/assets/`, `/hub/assets/` or `/admin/assets/`), never hashes
  - `compareProbes(url: string, a: Probe, b: Probe, originA: string, originB: string): string[]`: one line per difference; `Location` compared after swapping `originB` for `originA`
  - `buildCorpus(): string[]`: every `PUBLIC_ROUTES` path, one URL per `APP_ROUTE_PREFIXES` entry (`/<prefix>` and `/<prefix>/1`), `/`, `/Precos`, `/precos/`, `/precos.html`, `/en/`, `/admin`, `/admin/`, `/admin/workspaces`, `/acme/hub/tok`, `/acme/hub/tok/ideias`, `/hub/entrar`, `/hub/app`, `/hub/app/ajustes`, `/relatorios/print/1`, `/convite/x`, `/clientes/1/hub/ideias`, `/oaiq-frame.html`, `/ig-collab-probe.jpg`, `/logo-black-email.png`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/build-manifest.json`, `/nao-existe`, `/assets/nao-existe-abc123.js`, `/oauth/google/callback?state=parity`
- CLI: `npx tsx --tsconfig tsconfig.scripts.json scripts/deploy/parity.ts <originA> <originB>`. It adds URLs at run time: `/blog/<first slug from originA's sitemap.xml>`, and one real hashed asset from each shell's HTML (`/assets/*.js` from `/`, `/hub/assets/*.js` from `/acme/hub/tok`, `/admin/assets/*.js` from `/admin/`), since each prefix has its own `_headers` block. A URL that exists only on one origin (a different build) is reported as a build mismatch, not a routing diff. Each URL is fetched from both origins with `redirect: 'manual'`, once plain and once with `Sec-Fetch-Mode: navigate` + `Sec-Fetch-Dest: document`. It prints the differences and exits 1 if there are any.

- [ ] **Step 1: Write the failing tests:** `fingerprintHtml` ignores the hash (`/assets/index-AAA.js` vs `/assets/index-BBB.js` → same fingerprint, `/hub/assets/...` → different); `compareProbes` reports a status mismatch, a header mismatch and a missing header, and treats `https://cf.mesaas.com.br/x` vs `https://www.mesaas.com.br/x` Locations as equal; `buildCorpus` contains `/Precos`, `/assets/nao-existe-abc123.js` and every `PUBLIC_ROUTES` path.
- [ ] **Step 2: Run them and confirm they fail.** **Step 3: Implement.** **Step 4: Run them** → PASS.
- [ ] **Step 5:** Commit (`feat(deploy): harness de paridade Vercel x Cloudflare`).

---

## Phase 2: DNS move with no traffic change

### Task 6: Move the zone to Cloudflare

Nothing about hosting changes in this task. `www` and the apex keep pointing at Vercel, DNS-only.

- [ ] **Step 1 [User]:** Add `mesaas.com.br` to the Cloudflare account (Free zone plan is enough). Import Task 0's records with **every record set to DNS-only (grey cloud)**. Create the apex and `www` with the external-DNS values Task 0 Step 5b recorded from Vercel's Domains page.
- [ ] **Step 2 [Agent]: Diff before the switch.** For every name and type in the inventory except the apex and `www`, `diff <(dig +short @ns1.vercel-dns.com NAME TYPE | sort) <(dig +short @<assigned>.ns.cloudflare.com NAME TYPE | sort)` must be empty. Include `MX`, all `TXT`, `resend._domainkey`, `_dmarc`, and `CAA`. The apex and `www` are implicit on Vercel's nameservers (anycast answers), so check them by serving through the Cloudflare-zone values instead: `curl -sI --resolve www.mesaas.com.br:443:<ip from dig @<assigned>.ns.cloudflare.com www.mesaas.com.br> https://www.mesaas.com.br` → `200` with `server: Vercel`, and the same for the apex → `308`. CAA must allow the CA that issues Vercel's certificate (Let's Encrypt) and, for Phase 4, the ones Cloudflare uses (Let's Encrypt, Google Trust Services). Any diff blocks Step 3.
- [ ] **Step 3 [User]:** If DNSSEC is on at registro.br (Task 0), remove the DS record and wait for it to expire. Then change the nameservers at registro.br to the two Cloudflare ones. Leave Cloudflare's DNSSEC off until Step 5.
- [ ] **Step 4 [Agent]: Verify the cutover is invisible.** `dig +short NS mesaas.com.br` shows Cloudflare (allow up to 48 h). `curl -sI https://www.mesaas.com.br` still shows `server: Vercel`. `curl -sI https://mesaas.com.br` → `308` to www. Send a test email through the CRM's notification path and check Resend delivery. Run a Hub login code on a test account. Rollback before Step 5: point the nameservers back to Vercel at registro.br. This is slow (up to the NS TTL), which is the reason for the soak below.
- [ ] **Step 5 [User]:** After at least 7 days with no email or DNS issues, turn on DNSSEC in Cloudflare and add the DS record at registro.br.

---

## Phase 3: Parallel run

### Task 7: Deploy to cf.mesaas.com.br and reach zero parity diffs

- [ ] **Step 1 [User]:** In the zone, turn off Email Obfuscation, Rocket Loader, Bot Fight Mode and Browser Integrity Check. Set SSL/TLS to **Full (strict)**. Leave the zone's HSTS setting off (the Worker sends HSTS).
- [ ] **Step 2 [User]:** Create Workers Builds for `mesaas-site` from this GitHub repo: production branch `main`, root directory `/`, build command `npx tsx --tsconfig tsconfig.scripts.json scripts/deploy/cf-build.ts`, deploy command `npx wrangler deploy`. Preview builds use `npx wrangler versions upload`; enable them only if Task 0 says previews are used. Copy every build variable from Task 0 with **production values only**. If Task 0 found a Preview-only Supabase target (staging), set it in the Builds API `previews_base_config.environment_variables`.
- [ ] **Step 3 [Agent]: Verify the first build.** Its log shows `deploy env: production, branch: main`, its duration is under 10 min, and `curl -sI https://cf.mesaas.com.br/precos` → `200`. Confirm the injected variable names (`WORKERS_CI`, `WORKERS_CI_BRANCH`) match `resolveDeployEnv`; if they differ, fix Task 2 and rebuild. Multiply the build duration by the number of `main` pushes in the last 30 days (`git log --since=30.days --first-parent main --oneline | wc -l`), add preview builds if enabled, and check the total stays under 6,000 min.
- [ ] **Step 4 [Agent]:** Confirm `curl -sI https://cf.mesaas.com.br/precos | grep -i x-robots-tag` → `noindex, nofollow` (Task 4 rule 7).
- [ ] **Step 5 [User]:** Add `https://cf.mesaas.com.br` to the production Supabase `ALLOWED_ORIGINS` secret (via `--env-file`) and to the Supabase Auth redirect URL allowlist. The test host is not in the `media-proxy` Worker or R2 upload CORS allowlists, so media uploads and protected media are out of scope for Step 7. A CORS error there is expected, not a parity failure.
- [ ] **Step 6 [Agent]: Parity** — `npx tsx --tsconfig tsconfig.scripts.json scripts/deploy/parity.ts https://www.mesaas.com.br https://cf.mesaas.com.br` must exit 0, apart from the test host's own `X-Robots-Tag`. Any other difference is fixed in `workers/site` (with a test that pins it), not by editing the corpus. A difference in `DEFAULT_HEADERS` means updating the constant and the Task 3 test.
- [ ] **Step 7 [Agent]: Browser pass on the test host** (built-in browser, signed in with the seed login): landing hydrates with no console errors; `/en`; a blog post; login and dashboard; open a client; Agenda; Hub link (`/:workspace/hub/:token`) without approving anything; Hub microphone permission on Ideias; Admin loads; report print page `/relatorios/print/:id` renders; media editor video export (ffmpeg wasm from the CDN). Then deploy a trivial change and confirm an open tab recovers through the silent update and does not show "Algo deu errado".
- [ ] **Step 8:** Commit any fixes and open a PR. Its merge deploys to both hosts.

### Task 8: Analytics loader and legal copy

Cloudflare Web Analytics replaces Vercel Analytics. It mounts client-side at the same three places `<Analytics />` sits today, so the existing gates stay: the Hub skips it in app mode (`apps/hub/src/main.tsx:130`, `!appMode`), and `oaiq-frame.html` never loads app code. It only runs on `www.mesaas.com.br` with a production-only token, so neither Vercel (no token there) nor the test host counts.

**Files:**
- Create: `packages/ui/src/cfBeacon.ts` (export it the way `packages/ui` exports `FlagIcon`)
- Modify: `apps/crm/src/App.tsx`, `apps/hub/src/main.tsx`, `apps/admin/src/main.tsx` (call `mountCloudflareBeacon` next to `<Analytics />`, under the same conditions; Vercel's component stays until Task 10)
- Modify: `vercel.json` CSP: `script-src` += `https://static.cloudflareinsights.com`, `connect-src` += `https://cloudflareinsights.com`
- Modify: `apps/crm/src/pages/lgpd/LgpdPage.tsx:220-223,314,468-476`, `apps/crm/src/pages/en/PrivacyPageEn.tsx:213-216`, the Portuguese privacy policy page (`apps/crm/src/pages/politica-privacidade/`) if it names Vercel
- Test: `packages/ui/src/__tests__/cfBeacon.test.ts`, `apps/crm/src/pages/en/__tests__/legal-en.test.tsx` (extend the expected subprocessor list)

**Interfaces:**
- Produces: `CANONICAL_HOST = 'www.mesaas.com.br'`; `mountCloudflareBeacon(opts: { token: string | undefined; hostname: string; doc?: Document }): boolean`. It appends one `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"…"}'>` to `<head>` and returns true only when the token is non-empty, `hostname === CANONICAL_HOST`, and no beacon script is present yet. Callers read `import.meta.env.VITE_CF_BEACON_TOKEN` and `window.location.hostname` inside an effect (never at module scope, because the prerender runs in Node).

- [ ] **Step 1: Write the failing tests.** `cfBeacon.test.ts`: mounts on `www.mesaas.com.br` with a token (one script, `data-cf-beacon` JSON parses to `{ token }`); does nothing on `cf.mesaas.com.br`, on `localhost`, or with an empty token; a second call does not add a second script. `legal-en.test.tsx`: the EN privacy page lists Cloudflare for "application hosting" and "Cloudflare Web Analytics" for aggregate visit counts, with Vercel still listed during the transition.
- [ ] **Step 2:** Run them and confirm they fail. **Step 3:** Implement the loader, wire the three apps, update the CSP, and update the copy in PT and EN: Cloudflare (hosting, aggregate visit counts via Web Analytics, cookieless) next to Vercel, including the cookie/analytics row in `LgpdPage.tsx`. No em-dashes in new sentences. **Step 4:** Run them → PASS. Run the five `tsc` commands and `npm run prerender`, and check that `dist/lgpd.html` contains the new text and `dist/index.html` has no beacon script (it is added at runtime only).
- [ ] **Step 5 [User]:** Create the site in Cloudflare Web Analytics (manual setup, no automatic injection) and set `VITE_CF_BEACON_TOKEN` as a Workers Builds build variable. Do not add it to Vercel.
- [ ] **Step 6:** Commit (`feat: Cloudflare Web Analytics no lugar da Vercel e textos legais`) and merge **before** Task 9.

---

## Phase 4: Cutover

### Task 9: Switch www and the apex to the Worker

- [ ] **Step 1 [Agent]: Go/no-go.** Parity exits 0 on the commit that is live on both hosts; Task 7's browser pass done; Task 8 live; `dig` shows Cloudflare nameservers for 7 days or more. The Cloudflare edge certificate shows **Active** for the apex and `www` (SSL/TLS > Edge Certificates) [User confirms]; with HSTS preload, any certificate gap is an outage. The Vercel certificate expiry from Task 0 Step 5b is more than 21 days away: while the Worker routes are on, Vercel cannot renew it, and rollback depends on it.
- [ ] **Step 2 [User]:** In Cloudflare DNS, switch `www` and the apex to **Proxied** (they still point at Vercel). This is "Cloudflare in front of Vercel": nothing should change for users.
- [ ] **Step 3 [Agent]:** Run `parity.ts https://www.mesaas.com.br https://cf.mesaas.com.br` again (it must exit 0), check that `curl -sI https://www.mesaas.com.br` still has `x-vercel-id` with `server: cloudflare` in front, and check the certificate issuer: `curl -vI https://www.mesaas.com.br 2>&1 | grep -i issuer`.
- [ ] **Step 4 [Agent]:** Add `{ pattern: "www.mesaas.com.br/*", zone_name: "mesaas.com.br" }` and `{ pattern: "mesaas.com.br/*", zone_name: "mesaas.com.br" }` to `wrangler.jsonc` `routes`. Commit and merge; Workers Builds deploys.
- [ ] **Step 5 [Agent]: Verify the cutover.**
  - `curl -sI https://www.mesaas.com.br/precos` has no `x-vercel-id`.
  - `curl -sI 'https://mesaas.com.br/blog?x=1'` → `308` to `https://www.mesaas.com.br/blog?x=1`.
  - Parity of the old Vercel deployment URL (`https://<project>.vercel.app`, if deployment protection allows it) against www exits 0.
  - In the browser, the landing loads exactly one `cloudflareinsights` beacon, and `/hub/app` loads none.
  - The Google OAuth connect flow completes on a test workspace.
  - **[User]** Open both iOS apps (Mesaas and Mesaas Hub, which load `www` live) and sign in. Export one report PDF (Gotenberg prints `REPORT_PRINT_BASE`, which is www).
- [ ] **Step 6 [User]:** Create a Workers Builds deploy hook for `main` and set it as the value of the existing Supabase secret `VERCEL_BLOG_DEPLOY_HOOK` (prod, via `--env-file`). The name stays, and `platform-admin` reads it on every call. Then approve or edit a draft blog post in `/admin/blog` and confirm a Cloudflare build starts and the post is live afterwards.
- [ ] **Step 7 [Agent]: Watch for 48 h.** Supabase function logs for CORS errors, PostHog `Algo deu errado` events, Resend delivery, Workers analytics for 5xx and 429. Before Vercel's next invoice, check that Cloudflare billing shows only Workers Paid.

**Rollback, at any point in the 14 days after Task 9:**
1. **[User]** Pause Workers Builds for `mesaas-site` (so a merge to `main` can't re-add the routes), then delete the two Worker routes in Cloudflare (Workers > mesaas-site > Routes). Traffic falls through to Vercel via the proxied records within seconds.
2. **[Agent]** Revert the Task 9 Step 4 commit; the user resumes builds after the revert is on `main`.
3. **[User]** Set `VERCEL_BLOG_DEPLOY_HOOK` back to the Vercel URL.
4. Optional: grey-cloud `www` and the apex again.

Keep the Vercel project and Pro plan running until the window closes.

---

## Phase 5: Cleanup (after the 14-day window)

### Task 10: Remove Vercel

**Files:**
- Modify: `apps/crm/src/App.tsx:7`, `apps/hub/src/main.tsx:9`, `apps/admin/src/main.tsx:5` (remove `@vercel/analytics`), `package.json` (drop the dependency)
- Modify: the legal pages from Task 8 (remove Vercel and the Vercel Analytics row), `legal-en.test.tsx`
- Modify: `wrangler.jsonc` (drop the `cf.mesaas.com.br` custom domain; the non-canonical noindex rule stays)
- Modify: `CLAUDE.md`, `README.md`, `docs/*.md` runbooks that say "Vercel" for hosting or deploys, and comments in `supabase/functions/_shared/vercel-deploy-hook.ts`, `scripts/seo/prerender.tsx`, `packages/app-lifecycle/src/new-version.ts`, `.github/workflows/ci.yml:82`
- Keep: the `vercel.json` filename (the Worker, `cf-build.ts` and the routing tests read it). Note it in CLAUDE.md: "`vercel.json` is the routing contract the Cloudflare Worker compiles; Vercel no longer hosts".

- [ ] **Step 1:** Remove the Vercel analytics component, the test-host domain and the Vercel copy. Run the five `tsc` commands, `npm run test`, `npm run lint` and `npm run format:check` → clean.
- [ ] **Step 2 [User]:** Remove `https://cf.mesaas.com.br` from `ALLOWED_ORIGINS` and from the Auth redirect allowlist.
- [ ] **Step 3 [Agent]:** Confirm that `grep -rniI vercel apps packages scripts supabase/functions CLAUDE.md README.md` leaves only intended mentions (the `vercel.json` contract, the `VERCEL_BLOG_DEPLOY_HOOK` secret name, `.vercel.app` in `acquisition.ts`).
- [ ] **Step 4:** Commit (`chore: remove Vercel do frontend`), then open the PR and merge.
- [ ] **Step 5 [User]:** Delete the Vercel project, downgrade the Vercel team to Hobby or delete it, and confirm no further invoice.
