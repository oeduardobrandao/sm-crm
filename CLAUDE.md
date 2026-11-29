# Mesaas CRM

Social media agency CRM (React + Supabase). Three apps: **CRM** (internal dashboard), **Hub** (client-facing portal), and **Admin** (platform admin). Portuguese-language UI.

## Workflow skills (superpowers)

Reserve the superpowers workflow skills (`brainstorming`, `writing-plans`, `executing-plans`, `subagent-driven-development`, TDD) for **substantial work**: new features or subsystems, multi-file refactors, backend/schema changes, anything touching auth, billing, or migrations, and anything the user frames as an initiative or asks to plan.

Do NOT run them for small, well-understood changes — UI tweaks, copy changes, styling, single-component behavior adjustments, small bug fixes. Just make the change, typecheck, and verify it in the browser. If a "small" change turns out to be bigger than expected, stop and escalate to brainstorming/planning then.

`systematic-debugging` is still fair game any time a bug's cause isn't obvious, regardless of size.

## Commands

```bash
# Development (default = PROD via .env; :staging overlays .env.staging)
npm run dev              # CRM app on :5173      (prod)
npm run dev:env          # same, but loads VITE_* from the main checkout's .env (git worktrees have none)
npm run dev:all:env      # CRM + Hub + Admin (prod), same .env fallback for worktrees
npm run dev:hub          # Hub app on :5175      (prod)
npm run dev:admin        # Admin app on :5177    (prod)
npm run dev:staging      # CRM   against staging Supabase
npm run dev:hub:staging  # Hub   against staging Supabase
npm run dev:admin:staging# Admin against staging Supabase
npm run dev:all          # CRM + Hub + Admin together (prod)    via concurrently
npm run dev:all:staging  # CRM + Hub + Admin together (staging) via concurrently

# Build (always typecheck first)
npm run build            # tsc + vite build for CRM
npm run build:hub        # tsc + vite build for Hub

# Tests
npm run test             # Vitest frontend/unit suite
npm run test:watch       # Vitest in watch mode
npm run test:coverage    # Vitest with V8 coverage
deno test supabase/functions/    # Deno edge-function suite
npm run check:functions  # deno check over the edge functions (test:functions runs --no-check)

# Lint & format (both enforced in CI)
npm run lint             # eslint apps/ packages/ (runs in the lint-and-typecheck job)
npm run format           # prettier --write  (auto-fix apps/** and packages/**)
npm run format:check     # prettier --check  (format-check job gate; run before pushing)

# Supabase
npx supabase functions serve                    # local edge functions
npx supabase functions deploy <name>
npx supabase db push --linked                   # push migrations to staging
```

### What CI actually runs

`.github/workflows/ci.yml` is the source of truth. It fires on pull requests and
pushes to `main` and `staging`, with **ten** jobs:

| Job | Runs |
|---|---|
| `lint-and-typecheck` | `npm run lint`, then `tsc` for **all five** projects (crm, hub, admin, `apps/mcp-widgets`, `tsconfig.scripts.json`), then rebuilds the MCP cards bundle (`npm run build:mcp-widgets`) and fails on `git diff --exit-code supabase/functions/mcp/ui/generated/cards.ts` |
| `unit-tests` (4 shards) | `vitest run --shard=N/4 --coverage --reporter=blob`; each shard uploads its blob |
| `edge-function-tests` | `npm run check:functions` (`deno check` over every `*/index.ts` and `_shared` module), then `npm run test:functions` (Deno) |
| `entitlement-tests` | `supabase start` + `bash scripts/test-entitlements.sh` — the psql RLS/entitlement suites |
| `coverage-threshold` | merges the 4 shard blobs (`vitest --merge-reports`, re-reports any failure) and applies the `vitest.coverage.config.ts` floor, same gate as `npm run coverage:check` |
| `format-check` | `npm run format:check` |
| `migration-version-guard` | fails on duplicate migration version prefixes |
| `e2e` | Playwright |
| `e2e-secrets-guard` | warns when E2E secrets are absent |
| `landing-prerender-smoke` | `vite build` + `npm run prerender` with placeholder `VITE_*`, then asserts `dist/index.html` has `data-ssr="landing"` and `lp2-hero` |

Four things this list is here to prevent:

- **`npm run build` is not the typecheck.** It only covers the CRM. CI
  typechecks five projects separately, so a Hub, Admin, mcp-widgets or scripts break passes
  locally and fails in CI. Run the five `tsc` commands, not `build`. Anything under
  `apps/mcp-widgets/` also needs `npm run build:mcp-widgets` and the regenerated
  `cards.ts` committed, or the diff check fails.
- **`supabase/tests/entitlements/*.sql` IS gated by CI.** It is easy to assume
  otherwise because it needs a local database to run by hand. It does not need
  one to be enforced.
- **A green `e2e` does not always mean e2e ran.** Without the E2E secrets the
  job skips silently, which is exactly why `e2e-secrets-guard` exists: it emits
  a warning naming the missing secrets. Check that warning before trusting a
  green e2e.
- **`test:functions` does not type-check.** It runs `deno test --no-check`, so a
  reference to an out-of-scope variable in an edge function passes the test
  suite. `check:functions` is the only type gate for `supabase/functions/`; it
  runs first in the same job.

Before pushing, run `npm run lint`, `npm run format:check` (`npm run format`
auto-fixes), the five `tsc` commands, `npm run test`, `npm run check:functions`
and `npm run test:functions`.
`npm run test:db` needs Docker locally; CI covers it either way.

Migration filenames must use a unique timestamp version prefix (the digits before the first `_`). Two files sharing a prefix collide in Supabase's `schema_migrations` history table — only the first applies and the second is silently skipped. The `migration-version-guard` CI job fails the build on duplicates.

## Architecture

Monorepo with npm workspaces:

- `apps/crm/` -- Internal CRM dashboard (React 19, React Router v7, TanStack Query)
- `apps/hub/` -- Client-facing portal (React 19, createBrowserRouter)
- `packages/ui/` -- Shared UI primitives
- `apps/mcp-widgets/` -- Cards do MCP (React + Vite, build em arquivo único); `npm run build:mcp-widgets` gera `supabase/functions/mcp/ui/generated/cards.ts`, que se commita e nunca se edita à mão
- `supabase/functions/` -- Deno edge functions (backend)
- `supabase/migrations/` -- SQL migrations

### CRM app structure (`apps/crm/src/`)

- `App.tsx` -- Routes (React Router v7, lazy-loaded pages)
- `main.tsx` -- Bootstrap: `createBrowserRouter` + `RouterProvider` (a data router). Swapping it back to `<BrowserRouter>` is a behaviour change -- data-router APIs like blockers and loaders depend on it
- `store.ts` -- Data layer: types + Supabase CRUD functions (NOT a state manager)
- `lib/supabase.ts` -- Supabase client singleton, auth helpers, profile cache
- `context/AuthContext.tsx` -- Auth provider with roles (owner | admin | agent)
- `router.ts` -- Legacy shim: `showToast()`, `escapeHTML()`, `sanitizeUrl()`
- `services/` -- API service modules (instagram.ts, analytics.ts, postMedia.ts)
- `components/ui/` -- shadcn/ui components (32 components, Radix + Tailwind)
- `pages/` -- Page components organized by route (one folder per page)
- `utils/security.ts` -- URL sanitization utility

### Hub app structure (`apps/hub/src/`)

- Route pattern: `/:workspace/hub/:token` (token-based auth, no login)
- `router.tsx` -- createBrowserRouter with HubShell wrapper
- Pages: Home, Aprovacoes, Postagens, Marca, Paginas, Briefing, Ideias

### Edge functions (`supabase/functions/`)

- Runtime: **Deno** (NOT Node.js). Imports use `npm:` specifier or relative `.ts` paths
- `_shared/cors.ts` -- `buildCorsHeaders(req)` for CORS (never use wildcard `*`)
- `_shared/audit.ts` -- `insertAuditLog()` for audit trail
- `_shared/r2.ts` -- Cloudflare R2 storage client (presigned URLs)
- `mcp/` -- MCP do workspace (chaves `mcp-keys` e OAuth `mcp-oauth-consent`). Escopos em `_shared/mcp-token.ts` (`MCP_ALLOWED_SCOPES`), espelhados no CRM (`apps/crm/src/lib/mcp-scopes.ts`). Os escopos `financeiro:*` são só do dono (`OWNER_ONLY_SCOPES`): a emissão recusa não-dono (`owner_only_scope`, papel de `workspace_members` do workspace da chave/grant) e a ferramenta confere o papel a cada chamada, então um dono rebaixado perde acesso na chamada seguinte. Mudar escopo = redeploy de `mcp`, `mcp-keys` e `mcp-oauth-consent` + CRM
  - Cards (MCP Apps, spec `docs/superpowers/specs/2026-10-29-mcp-apps-cards-design.md`, runbook `docs/mcp-apps-rollout.md`, listagens `docs/mcp-apps-directory-submission.md`): ligados por `MCP_APPS` (`off` padrão | `pilot` | `on`, ver Environment variables); desligado, o `mcp` não registra ferramenta de card nem recurso `ui://` e se comporta como antes. Ferramentas de card: `preview_post`, `show_caption_options`, `show_client_calendar`, `show_attach_image` (todas `client_id`, não `cliente_id`, e `structuredContent` com `card` e `v: 1`)
  - **O agente não envia sozinho.** `send_post_to_client` e `attach_image_to_post` são só do widget (`_meta.ui.visibility: ["app"]`), registradas apenas em conexão OAuth (`key_id` começa com `oauth:`; chave `mesaas_sk_` nunca as vê) e o envio exige o nonce HMAC que o card recebe em `_meta["mesaas/sendNonce"]` do resultado de `create_post`/`update_post` (só deles: `preview_post` não emite nonce, então o card só envia depois de salvar nele mesmo, a partir do status que esse save devolveu; 30 min, nunca no `audit_log`). O `UPDATE` de status e o anexo passam só pelas RPCs `mcp_send_post_to_client` e `mcp_attach_post_file_v2` (EXECUTE só `service_role`, membership por `workspace_members`; a v2 confere sob o lock o slide ou a contagem que o card viu, `stale_post`, para um retry ou uma edição no CRM nunca duplicar nem sobrescrever o slide errado, e faz o trim de "Substituir os slides atuais" na mesma transação; a v1 `mcp_attach_post_file` só atende card antigo em cache). Várias imagens: um card só (`show_attach_image` com `images`), anexadas uma por chamada, em ordem. Toda ferramenta nova do `mcp` precisa de entrada em `TOOL_META` (título e annotations; teste estrutural) e de `auditArgs` sem texto de post, legenda, nonce ou `download_url`
  - **Revogar conexão OAuth encerra também o lado do Supabase.** O trigger `trg_mcp_oauth_grant_revoked` (em `mcp_oauth_grants` e `admin_mcp_oauth_grants`, migration `20261107000001`) chama `mcp_revoke_oauth_client_access` quando `revoked_at` sai de nulo: revoga o `auth.oauth_consents` e apaga as `auth.sessions` daquele cliente, se não sobrar grant ativo dele em nenhuma das duas tabelas. Sem isso o Supabase reaprovava o consentimento velho e o cliente entrava em loop de 401. A `ConsentPage` chama `prepare-authorization` (`mcp-oauth-consent`) antes do `getAuthorizationDetails` pelo mesmo motivo; não inverta essa ordem
  - **URI versionada:** o recurso é `CARDS_URI` em `mcp/apps.ts` (hoje `ui://mesaas/cards-v3.html`) e hosts guardam o HTML em cache pela URI: o ChatGPT seguiu mostrando o card antigo depois de um redeploy do v1. Toda mudança em `apps/mcp-widgets/` sobe a versão da URI e passa a anterior para `LEGACY_CARDS_URIS` (continua servida, com o HTML atual, para quem guardou a listagem velha). Mudou o widget = `npm run build:mcp-widgets`, commit do `cards.ts`, versão nova em `CARDS_URI` e redeploy de `mcp`; no ChatGPT em modo dev ainda é preciso "Refresh" no app. Sem `_meta.ui.domain` de propósito (Claude e ChatGPT pedem valores incompatíveis); só `openai/widgetDomain`
  - Agenda no MCP (spec `docs/superpowers/specs/2026-11-27-mcp-agenda-design.md`): ferramentas `list_agenda_events`, `get_agenda_event`, `create_agenda_event`, `update_agenda_event`, `delete_agenda_event`; escopos `agenda:read`/`agenda:write` equivalem a `calendario` ver/editar
  - **As RPCs da Agenda têm núcleo `_agenda_*_core(p_conta, p_user, p_privados, …)`:** as do CRM são wrappers finos e as `*_as` (só `service_role`) servem o MCP. Mudança de regra da Agenda vai no núcleo, e as duas portas herdam. Os gatilhos `zz_client_scope_guard` e os helpers `agenda_cliente_substituir_pedidos`/`agenda_definir_convidados` leem o ator por `_agenda_actor()` (`auth.uid()`, senão `mesaas.agenda_actor`, que só as `_as` gravam, local à transação). `can_see_cliente_context(bigint)` é wrapper de `_can_see_cliente_context_core(p_user, p_conta, cli)`
  - Chave de API (`mesaas_sk_`) nunca vê o conteúdo de evento privado (nem o do criador): aparece como "Ocupado"; OAuth vê como no CRM. Convidados externos ficam fora do MCP, que nunca devolve e-mail de convidado
  - Ordem de deploy: migration `20261212000001` → redeploy de `mcp`, `mcp-keys` e `mcp-oauth-consent` → merge. Rollback: frontend, depois functions; a migration pode ficar. Conexões existentes não ganham os escopos novos: crie uma chave nova ou reautorize o conector marcando "Agenda"
- `mcp-admin/` -- MCP do Admin da plataforma (OAuth-only; `platform_admins` + `admin_mcp_oauth_grants`; banners, popups, artigos da KB em Markdown, leituras de workspaces/planos/dashboard, rascunhos do blog). Escopos em `_shared/mcp-admin-scopes.ts`, bundlados também em `mcp-oauth-consent` e espelhados no CRM (`apps/crm/src/lib/mcp-scopes.ts`) e no Admin (`apps/admin/src/lib/mcp-admin-scopes.ts`): mudar escopo = redeploy dos dois + CRM + Admin
- Cron functions authenticate via `x-cron-secret` header (not JWT)
- All other functions verify JWT via `Authorization: Bearer <token>` header

## Code style

- ES modules (`import/export`), never CommonJS
- Path alias: `@/` maps to `./src/` in both CRM and Hub apps
- UI components: shadcn/ui (Radix primitives + Tailwind + `class-variance-authority`)
- Add new shadcn components with `npx shadcn@latest add <component>` (configured in `components.json`)
- Icons: `lucide-react` exclusively
- Date handling: `date-fns` for formatting, `dayjs` for manipulation. Do NOT add moment.js
- Forms: `react-hook-form` + `zod` for validation
- Rich text: TipTap editor
- Toasts: `sonner` via `toast()` from `sonner` (NOT the legacy `showToast()` from router.ts for new code)
- Tailwind theme uses CSS variables (`hsl(var(--primary))` etc.) with dark mode via `[data-theme='dark']` class
- Fonts: SF Pro Text (body/mono) and SF Pro Display (headings) in CRM and Admin; Fraunces + Instrument Sans in Hub. DM Sans/Playfair references left in a few files are dead fallbacks

## Security rules -- NEVER violate these

- ALWAYS use `escapeHTML()` when interpolating user data into raw HTML strings
- ALWAYS use `sanitizeUrl()` for `href` attributes derived from external/user data
- NEVER use wildcard `*` for CORS. Use `buildCorsHeaders(req)` from `_shared/cors.ts`
- NEVER log or return raw error details to clients in edge functions. Return generic messages, log internally
- `TOKEN_ENCRYPTION_KEY` env var is REQUIRED with no fallback -- throw if missing
- Edge function crons MUST verify `x-cron-secret` header before executing
- Edge functions MUST verify workspace ownership (check `conta_id`) before returning data
- NEVER commit `.env`, `.env.local`, `.env.staging`, or credential files

## Environment variables

### CRM app (Vite, prefixed with `VITE_`)
- `VITE_SUPABASE_URL` -- Supabase project URL
- `VITE_SUPABASE_ANON_KEY` -- Supabase anon key
- `VITE_GOOGLE_ADS_ID` -- Google Ads tag ID (`AW-…`). Optional: unset, gtag.js never loads. Vercel **Production** only, so preview/staging/dev clicks stay out of the Ads account. Loads only with the `marketing` ("Publicidade") cookie consent via `lib/googleAdsLoader.ts`; conversions go through `trackGoogleAdsConversion(label)`. Build-time, so a change needs a redeploy
- `VITE_META_PIXEL_ID` -- Meta Pixel (dataset) ID. Same rules as `VITE_GOOGLE_ADS_ID` (Production only, `marketing` consent, build-time), via `lib/metaPixelLoader.ts`; events go through `trackMetaEvent(name, params)` (standard) or `trackMetaCustomEvent(name, params)` (`trackCustom`, e.g. `IniciouCadastro` on the first focus in the signup form, once per page load, `pages/login/signupStarted.ts`). `autoConfig` and SPA PageView tracking (`disablePushState`) are off on purpose, so signed-in CRM URLs never reach Meta. Checkout returns send Google "Compra" and Meta `Purchase` together from `reportPurchaseConversion()`
- `VITE_OPENAI_PIXEL_ID` -- ChatGPT ads pixel (OpenAI `oaiq`). Same rules as `VITE_GOOGLE_ADS_ID` (Production only, `marketing` consent, build-time), via `lib/openaiAdsLoader.ts`; sends one `page_viewed` on load, `registration_completed` next to Meta `CompleteRegistration`, `checkout_started` from `captureCheckoutStarted()`, `trial_started` on a reverse-trial start and `subscription_created` (amount in centavos, BRL) from `reportPurchaseConversion()`. Conversion events carry the person's OWN email, phone, name and user id, SHA-256 hashed in the parent (`setOpenAiAdsIdentity`, fed by AuthContext; signup passes them explicitly) and handed to the SDK as `init`'s `user`; never a client's data, and the privacy pages say so. An `eventId` goes out as `sha256(eventId)`, so a future Conversions API event must send that same hash as its `id` to deduplicate. **The SDK never runs on the app's page**: it lives in a hidden, empty, same-origin iframe (`public/oaiq-frame.html` + `oaiq-frame.js`) and the loader talks to it by `postMessage`. Reason: "automatic advanced matching" is on server-side with no toggle outside Japan, and it hashes emails/phones/names found in the document the SDK runs in (in the signed-in CRM, the agency's clients). Keep that page empty (`oaiqFrame.test.ts` checks it). The landing's `?oppref=` click id is read at boot (`captureOpenAiClickId`, memory only) and passed to `init`; the frame uses `referrerPolicy=origin` so CRM paths never reach OpenAI; `vercel.json` overrides `X-Frame-Options: DENY` with `SAMEORIGIN` for `/oaiq-frame.html` only (last matching header rule wins)

### Edge functions (Deno.env)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `TOKEN_ENCRYPTION_KEY` -- REQUIRED, no default
- `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` -- Instagram/Meta OAuth
- `IG_COLLAB_PROBE_IMAGE_URL` -- opcional. Imagem JPEG pública do teste de colaboradores no agendamento (`probeCollaborators` em `_shared/instagram-publish-utils.ts`). Sem ela, usa `${APP_BASE_URL}/ig-collab-probe.jpg` (arquivo em `public/`); sem as duas, o teste é pulado e o agendamento segue. Secret comum: mudar não precisa de deploy
- `OAUTH_REDIRECT_BASE` -- Production URL for OAuth redirects (default: http://localhost:5173)
- `ALLOWED_ORIGINS` -- Comma-separated allowed CORS origins
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` -- Cloudflare R2
- `CRON_SECRET` -- Shared secret for cron function authentication
- `ORPHAN_SCAN_PAGES_PER_RUN` -- listing pages the post-media-cleanup-cron orphan scan
  consumes per prefix per run (default 10, ~1000 keys each). The scan is checkpointed in
  `cron_scan_state`, so this bounds ONE run's memory and wall clock, not how much of the
  bucket eventually gets swept -- a full sweep just spans several runs. It does NOT make
  the cron reap faster either: `MAX_TRASH_PER_RUN` caps removals at 50 per prefix per run
  regardless. Raise it only when `cron_scan_state.cycle_started_at` shows a sweep taking
  too long
- `STREAM_INGEST_BATCH` / `STREAM_SETTLE_BATCH` -- throughput dials for post-media-cleanup-cron's
  Stream ingest-catch-up / settle-pending sweeps (defaults 20 / 50, see stream-steps.ts). Lower
  these if Cloudflare Stream's shared per-account rate-limit budget keeps 429ing (logged as
  `stream-steps:ingest`/`stream-steps:settle`/`stream-steps:reap`); `_shared/stream.ts` already
  retries a lone 429 with backoff, so a 429 reaching these logs means the retry budget was
  exhausted under sustained throttling, not a one-off blip
- `STREAM_RELEASE_GRACE_DAYS` / `STREAM_RELEASE_IDLE_DAYS` / `STREAM_RELEASE_BATCH` -- retention
  dials for the same cron (defaults 7 / 60 / 50). A video stays in Cloudflare Stream only while a
  post it belongs to is "live" (`stream_post_is_live`, migration 20261113000001): `agendado` or
  `falha_publicacao` is always live; `postado` is live for GRACE days after `published_at` (NULL `published_at` counts as not live; GRACE=0 is honored); any
  other status is live only if it changed status in the last IDLE days. When no post is live the
  next run deletes the Stream copy and sets `stream_status = 'parked'` (out of Stream by policy,
  not an error). A `parked` video is re-ingested automatically once a post makes it live again,
  and playback falls back to R2 meanwhile. GRACE/IDLE also drive the ingest eligibility RPC (one
  shared predicate), so change them knowing both sides move. BATCH caps Stream deletes per run:
  50/run on the hourly prod job caps a backlog at about 1,200 deletes/day. Plain edge secrets, no
  deploy needed. The release step runs whenever `STREAM_ACCOUNT_ID` + `STREAM_API_TOKEN` are set,
  so also in the cleanup-only kill-switch mode. Rolling the cron back to a pre-retention version
  is safe but leaves the migration's insert trigger in place, and the old cron never ingests
  `parked`: post videos linked by any path other than `file-upload-finalize` (file-manage
  `/links`, duplicating a post, MCP, picking from the library) stay on R2 until the new cron is back
- `STREAM_REAP_INTERVAL_HOURS` -- hours between the same cron's Stream orphan-reap runs (default
  6). Reap lists the WHOLE Cloudflare Stream account every time it runs -- as the video library
  grows this is the main driver of the account's Stream API request volume, so it's the lever to
  raise if 429s persist. Gated via `cron_scan_state` (scan_key `stream-reap`, migration
  20260913000001 -- reused as-is, `updated_at` alone is the "last successful reap" marker, no new
  migration needed); a missing/never-written row means reap has never run and it runs immediately
  regardless of this interval. `cron_scan_state.updated_at` for that key shows the last actual run.
  The reap's "known" set is `files` + `file_deletions` + `kb_videos` (Central de Ajuda
  tutorials, public playback). Rolling the cron back to a version that doesn't read
  `kb_videos` deletes every tutorial: set this interval to `876000` BEFORE such a deploy
- `SYNC_BATCH_LIMIT` / `SYNC_CONCURRENCY` / `BACKFILL_BATCH_LIMIT` -- throughput dials
  for instagram-sync-cron (defaults 25 / 5 / 3). These, not the customer count, set the
  platform's Instagram capacity: the cron runs hourly, so it performs
  `24 * SYNC_BATCH_LIMIT` account-syncs per day, and the 6h per-account staleness window
  needs 4 of those per account -- **`6 * SYNC_BATCH_LIMIT` connected accounts** before
  metrics start aging past the window (150 at the default 25). Raise both dials together:
  the run is `SYNC_BATCH_LIMIT / SYNC_CONCURRENCY` waves of ~4-8s, so 100/5 is a ~160s
  run while 100/10 keeps it near 40-80s for the same 4x capacity. Batch size is safe to
  raise on the failure side -- the per-account callback swallows its own errors, so
  `runPool`'s abort-on-first-error path is unreachable, and `last_sync_attempt_at` is
  stamped for the whole batch BEFORE any work, so a dead account can never re-claim the
  queue head. Both are plain edge-function secrets: changing them needs no deploy.
  `tiktok-sync-cron` reads the same two dials (`SYNC_BATCH_LIMIT`, `SYNC_CONCURRENCY`): it runs
  hourly at minute 30 with the same 6h window, so TikTok capacity is also `6 * SYNC_BATCH_LIMIT`
  connected accounts. It stamps `tiktok_accounts.last_sync_attempt_at` with a conditional
  UPDATE before any TikTok call (two overlapping runs cannot sync the same account), so a
  failing TikTok account is retried once every 6 hours, never every run
- `GEOAPIFY_API_KEY` -- Geoapify key for address suggestions in the Agenda "Local" field
  (geo-autocomplete, which proxies Geoapify's autocomplete so the key never reaches the
  browser). Optional, no default: unset, the function answers 503, the CRM pauses its calls
  for 10 minutes and the field stays plain text. Free plan = 3000 requests/day and requires
  the "Powered by Geoapify" / OpenStreetMap credit the suggestion list shows. Limits: 60/min
  per user (`geo-autocomplete:<user>`) and a platform-wide hourly cap
- `GEOAPIFY_HOURLY_CAP` -- platform-wide geo-autocomplete calls per hour (default 120, i.e.
  at most 2880/day, under the free plan's 3000). Hourly because `rate_limit_log` is pruned
  every hour (`rate-limit-cleanup`), so a daily window would never count past one hour.
  Raise it together with the Geoapify plan; changing it needs no deploy
- `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID` -- Apple Push
  Notification service token auth for `notification-push-cron` (push channel of the iOS app,
  `apps/mobile`). `APNS_PRIVATE_KEY` is the whole `AuthKey_XXXX.p8` file (literal `\n` for
  newlines is accepted); `APNS_BUNDLE_ID` is `br.com.mesaas.app`. Optional as a set, no default:
  without all four the cron claims nothing and returns `skipped`, so it can be deployed and
  scheduled before the Apple Developer account exists. The cron is scheduled every minute by
  migration 20261015000002, which must be applied AFTER the function is deployed. Sandbox vs
  production is per device (`push_devices.environment`, reported by the app build), not a secret
- `MCP_APPS` -- liga os cards do MCP (`mcp`): `off` (padrão, vale também para qualquer valor desconhecido) |
  `pilot` (só os `conta_id` de `MCP_APPS_PILOT_CONTAS`) | `on` (todos). Lida a cada requisição, então mudar não
  precisa de deploy; desligar é o rollback instantâneo. Passo a passo e verificações do piloto em
  `docs/mcp-apps-rollout.md`
- `MCP_APPS_PILOT_CONTAS` -- `conta_id`s separados por vírgula, lidos só com `MCP_APPS=pilot`. Opcional, sem default
- `MCP_IMAGE_HOSTS` -- hostnames (separados por vírgula, igualdade exata) de onde o `attach_image_to_post` aceita
  baixar a imagem do chat. Opcional, sem default: **vazio recusa toda imagem**, então o card de anexar não funciona
  até o piloto preencher (o host sai do log `[mcp] image host refused: <host>`). As mesmas origens entram na CSP do
  card (`resourceDomains`), para as miniaturas das imagens do chat aparecerem. Sem deploy ao mudar
- `NURTURE_UNSUB_SECRET` -- HMAC secret of the nurture-email unsubscribe links. REQUIRED, no default. `nurture-unsub` throws at module load if missing; `lifecycle-email-cron` reads it lazily inside the nurture path, so a missing secret fails each nurture send (and the preview) through cron triage while welcome, thank-you and trial reminder keep running. Rotating it invalidates every link already sent
- `HUB_APP_LOGIN` -- liga o login do app Mesaas Hub no `hub-auth` (`app_request_code`, `app_verify_code`, `app_hubs`): `on` liga; qualquer outro valor, ou ausente, é desligado (padrão). Lida a cada requisição, então mudar não precisa de deploy; desligar é o rollback imediato. As ações web do `hub-auth` não dependem dela
- `NURTURE_EMAILS` -- liga a varredura de nurture do `lifecycle-email-cron` (e-mails para donos que nunca assinaram): `off` (padrão) | `on`; qualquer valor diferente de `on` é desligado. Lida a cada execução, então mudar não precisa de deploy; desligar é o rollback. A prévia manual (`{"nurture_preview_to": ...}`) funciona com ela desligada. Runbook: `docs/nurture-emails.md`
- `OPENAI_CAPI_KEY`, `OPENAI_PIXEL_ID` -- chave e id do pixel da Conversions API de anúncios do ChatGPT, lidos só pelo `openai-capi-cron`. Opcionais, sem default: ausentes, o cron não envia nada. Só prod. Nunca na linha de comando: use `--env-file` com arquivo temporário. Secrets comuns: mudar não precisa de deploy
- `OPENAI_CAPI_SEND` -- chave geral do envio server-side: só `on` envia; `off` (padrão) e qualquer outro valor não enviam. Lida a cada execução do cron, então ligar e desligar não precisa de deploy; desligar é o rollback instantâneo
- `GEMINI_API_KEY` -- Google Gemini key for AI narrative generation in analytics reports (instagram-analytics, instagram-report-generator-v2). Optional, no default -- AI narrative is skipped when unset
- `WORKERS_AI_ACCOUNT_ID`, `WORKERS_AI_API_TOKEN` -- Cloudflare account id + API token (permissões `Workers AI - Read` e `Workers AI - Edit`) da leitura de comentários do Instagram (`instagram-analytics`, rotas `comments-analysis*`, modelo `COMMENTS_MODEL` em `comments-ai.ts`). Opcionais, sem default: sem os dois, as análises respondem 503 `ai_unavailable` e a lista de comentários segue funcionando. O plano gratuito do Workers AI dá 10 mil neurons/dia (zera 00:00 UTC; esgotado, erro 3036 vira `ai_unavailable` até o dia seguinte). Secrets comuns: mudar não precisa de deploy
- `GSC_SERVICE_ACCOUNT_JSON` -- chave JSON (uma linha) da conta de serviço do Google com acesso
  **Restrito** à propriedade do Search Console; lida só pelo `blog-search-console-cron`
  (cliques, impressões, posição e indexação por post, para o Admin do blog). Opcional, sem
  default: ausente (staging, local), o cron responde 200 `skipped: not_configured` sem tocar em
  nada e o Admin mostra "Search Console não configurado". Nunca na linha de comando: use
  `--env-file` com arquivo temporário. Passo a passo: `docs/search-console-service-account.md`;
  spec `docs/superpowers/specs/2026-10-27-blog-metrics-design.md`
- `GSC_SITE_URL` -- propriedade do Search Console consultada pelo mesmo cron (padrão
  `sc-domain:mesaas.com.br`). Só defina se o site estiver registrado de outra forma (prefixo de
  URL). Secret comum: mudar não precisa de deploy
- `REPORT_PRINT_BASE` -- origem pública que serve a página de print do relatório
  de blocos (ex.: https://mesaas.com.br). Usada por report-docs POST /:id/pdf
  para montar a URL que o Gotenberg imprime. Opcional: sem ela (ou sem
  GOTENBERG_URL / INTERNAL_FUNCTION_SECRET) o export responde 503
  pdf_not_configured; as demais rotas seguem normais
- `VERCEL_BLOG_DEPLOY_HOOK` -- URL do Deploy Hook da Vercel (branch `main`, produção) que o
  `platform-admin` dispara ao aprovar, editar ou despublicar um post do blog: o build seguinte
  roda `blog:sync` e põe o post no ar. Só prod recebe. Opcional, sem default: ausente (staging,
  local), aprovar responde 503 `publish_unavailable` e o Admin mostra "Publicação indisponível
  neste ambiente"; o resto do fluxo do blog segue normal. Spec:
  `docs/superpowers/specs/2026-10-23-blog-automatico-design.md`
- `STRIPE_SECRET_KEY` -- Stripe API secret key. REQUIRED by billing functions, no default -- throw if missing. Also used (optionally) by billing-downgrade-cron for the switch's leg D enforcement; absent, that leg is skipped with `switchSkipped: true`
- `STRIPE_WEBHOOK_SECRET` -- Stripe webhook signing secret. REQUIRED by stripe-webhook, no default -- throw if missing
- `AFFILIATE_MIN_PAYOUT_CENTS` -- repasse mínimo do programa de afiliados, em centavos
  (padrão 5000 = R$ 50; valores inválidos ou abaixo de 100 caem no padrão). Lido pelo
  `affiliate-payout-cron` (saldo abaixo disso acumula para o mês seguinte) e pelo
  `affiliate-public` (só para exibir no painel). Mudar não precisa de deploy
- `PAGARME_SECRET_KEY` -- Pagar.me v5 API secret for 12x installment billing (pagarme-client). No default; shared client throws on first call when missing
- `PAGARME_WEBHOOK_TOKEN` -- secret path segment of the Pagar.me webhook URL
  (`/pagarme-webhook/{token}`). REQUIRED by pagarme-webhook, no default -- throws at module load
- `PAGARME_WEBHOOK_BASIC` -- `user:password` pair configured in the Pagar.me dashboard webhook
  "Habilitar autenticação" toggle, verified timing-safe on every delivery. REQUIRED by
  pagarme-webhook, no default -- throws at module load
- `PAGARME_DASHBOARD_BASE` -- Pagar.me dashboard prefix up to the account, e.g.
  `https://dash.pagar.me/merch_xxx/acc_yyy`. platform-admin appends
  `/subscriptions/{id}/info` to build the "Abrir no Pagar.me" link on the workspace
  detail. Optional, no default: unset or not `https://` means no link (everything else
  still works). Differs per environment (live account in prod, sandbox account in staging)
- `PAGARME_RECIPIENT_ID` -- id do recebedor (`rp_…` em contratos antigos, `re_…` nos novos) da conta Pagar.me, usado por
  platform-admin `get-deposits` para ler saldo, recebíveis (`/payables`) e transferências
  do painel de Depósitos do Admin. Opcional, sem default: ausente, o cartão Pagar.me da
  página Métricas mostra "Não configurado" e o resto da página segue normal. Diferente
  por ambiente (recebedor live em prod, sandbox em staging). O cartão Stripe do mesmo
  painel usa `STRIPE_SECRET_KEY` (Balance, Payouts, Balance Transactions, Account)
- `METRICS_BACKFILL_ALLOWED` -- `true` libera a ação `backfill-metrics` do platform-admin
  (reconstrução do histórico de MRR/churn da página Métricas a partir da Stripe e do Pagar.me).
  Só prod recebe: prod e staging compartilham a conta Stripe, e o handler responde 403 sem
  nenhuma chamada remota quando a secret não é exatamente `true`. O snapshot diário é do
  `metrics-snapshot-cron` (pg_cron `44 2 * * *` UTC = 23:44 em São Paulo), que não depende dela.
- `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` -- TikTok Login Kit OAuth (tiktok-integration)
- `TIKTOK_APP_AUDITED` -- unset until TikTok's Content Posting audit passes; while unset, scheduling enforces SELF_ONLY privacy
- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` -- Google OAuth client for the YouTube + Google Meu Negócio connect flow (google-integration). Both REQUIRED, no default -- throw if missing. Two Cloud projects: prod and staging use different OAuth clients
- `GOOGLE_REDIRECT_URI` -- optional; falls back to `${SUPABASE_URL}/functions/v1/google-integration/callback`. The same string must go in the auth request and the code exchange, and be registered in that Cloud project's OAuth client
- `GOOGLE_SYNC_BATCH_LIMIT` / `GOOGLE_SYNC_CONCURRENCY` -- throughput dials for `youtube-sync-cron` and
  `gbp-sync-cron` (defaults 25 / 4; GMN concurrency is capped at 4 regardless, to stay under the
  Business Profile APIs' 300 QPM). Both crons run hourly and claim units not synced in 20 h, so
  capacity is `24 × GOOGLE_SYNC_BATCH_LIMIT` unit-syncs per product per day. Plain secrets: changing
  them needs no deploy
- `RESEND_WEBHOOK_SECRET` -- Svix signing secret (`whsec_...`) of the Resend webhook endpoint
  (`resend-webhook`, feeds the Admin email metrics). REQUIRED, no default -- throws at module
  load if missing. Never set it on the command line: use `--env-file`
- `TIKTOK_URL_VERIFY_FILENAME`, `TIKTOK_URL_VERIFY_CONTENT` -- TikTok URL-prefix verification file (optional; 404 until set)
- `LOOPS_API_KEY` -- Loops REST API key for marketing lifecycle emails. REQUIRED by
  loops-sync-cron, no default -- `_shared/loops.ts` throws if missing
- `CRISP_WEBSITE_ID`, `CRISP_IDENTIFIER`, `CRISP_KEY` -- Crisp API token for the
  support-chat customer sync (crisp-sync-cron). All three REQUIRED by that function,
  no defaults -- index.ts throws at module load if any is missing. Default path is a
  **Website Token** (Crisp app > Settings > Workspace Settings > Advanced Configuration >
  API Token): no Marketplace review, no scopes, 10k req/day
- `CRISP_TIER` -- token family sent as the `X-Crisp-Tier` header. Optional, defaults to
  `website`. Set to `plugin` ONLY for a Marketplace plugin token (multi-workspace,
  configurable quota, scopes `website:people:profiles` + `website:people:data`, 5k/day
  base). Crisp rejects a token presented under the wrong tier
- `CRISP_IDENTITY_SECRET` -- HMAC secret for Crisp chatbox identity verification
  (crisp-identity). REQUIRED, no default -- throws at module load if missing. Must match
  the secret configured in the Crisp dashboard under Settings > Identity Verification
- `POSTHOG_PROJECT_KEY` -- PostHog **project write key** (same value as the frontend's
  `VITE_POSTHOG_KEY`, NOT a personal API key). Optional: server-side capture is a
  silent no-op when unset
- `WHATSAPP_SUPPORT_NUMBER` -- WhatsApp support number for the welcome-email CTA.
  Digits only, no `+` or punctuation. Optional: the CTA is omitted when unset or
  malformed. Must be kept in sync by hand with the CRM's
  `VITE_WHATSAPP_SUPPORT_NUMBER`; nothing verifies the two agree. The CRM
  counterpart is inlined at Vite build time and needs a redeploy to pick up a
  change; this Deno-side one only needs the function itself redeployed
- `META_WEBHOOK_VERIFY_TOKEN` -- Meta webhook verify token for the Instagram
  comment-to-DM automation (instagram-webhook). REQUIRED, no default -- throws
  at module load if missing
- `TRANSCRIBE_WORKER_URL`, `TRANSCRIBE_SECRET` -- Cloudflare Worker `workers/transcribe`
  (Workers AI, Whisper turbo) that transcribes Hub briefing audio answers. Both
  optional, no default: when unset, hub-briefing still stores the audio and marks
  the transcription `failed` (the client sees "Tentar novamente"). The secret must
  match the one set on the worker with `wrangler secret put TRANSCRIBE_SECRET`.
  Also read by `hub-ideias` and `ideia-media-manage` for ideia audio; the worker's
  key allowlist covers `briefing-audio/` and `ideia-audio/`
- `IG_AUTOMATION_SCOPES_LIVE` -- optional, default off (unset/`false`). While off, the
  Instagram OAuth URL only requests the approved trio of base scopes; flipping it to
  `true` adds the optional `instagram_business_manage_comments` AND
  `instagram_business_manage_messages` scopes to the request (Meta's private-replies
  doc lists only the former, but the POST /messages endpoint 403s without the latter --
  proven empirically on staging 2026-08-15). Turn on only after Meta's Advanced Access
  for BOTH scopes is approved, or in staging to test with an account that has a role
  on the app
- `STREAM_ACCOUNT_ID`, `STREAM_API_TOKEN` -- Cloudflare Stream account + API
  token, used by `_shared/stream.ts` to copy videos in, list, and delete them
- `STREAM_CUSTOMER_CODE`, `STREAM_SIGNING_KEY_ID`, `STREAM_SIGNING_KEY_JWK`,
  `STREAM_WEBHOOK_SECRET` -- signed HLS playback (JWT signing) + webhook
  verification for Cloudflare Stream
- All six are optional with no default. `STREAM_ACCOUNT_ID` + `STREAM_API_TOKEN`
  alone gate cleanup (`isStreamCleanupEnabled()` -- list/delete, the
  post-media-cleanup-cron orphan reap and queued-deletion drain); all six
  together additionally gate ingest + signed playback (`isStreamEnabled()`).
  Unsetting only the other four (`STREAM_CUSTOMER_CODE`, `STREAM_SIGNING_KEY_ID`,
  `STREAM_SIGNING_KEY_JWK`, `STREAM_WEBHOOK_SECRET`) is the kill switch --
  ingest and playback stop while cleanup keeps draining queued deletions.
  Losing `STREAM_ACCOUNT_ID` or `STREAM_API_TOKEN` is what disables the whole
  feature, cleanup included. Central de Ajuda tutorial videos (`kb_videos`) are gated only on
  `isStreamCleanupEnabled()` because their playback is public/unsigned, so the four-var kill
  switch above does NOT stop tutorial uploads; without `STREAM_WEBHOOK_SECRET` the webhook
  401s every delivery, so tutorial uploads only settle via the Admin editor's
  `refresh-kb-video` poll

## Gotchas

- Client detail route is `/clientes/:id` (plural). OAuth redirects MUST use `/clientes/` not `/cliente/`
- `store.ts` exports plain async functions, not hooks. Wrap with `useQuery`/`useMutation` from TanStack Query in components
- `clientId` from URL params: use `parseInt(param, 10)` with `isNaN()` guard, never bare `Number()`
- Page param validation: `Math.max(1, parseInt(pageStr) || 1)`
- localStorage iteration: collect keys first, then remove. Modifying during iteration skips items
- Roles are `owner | admin | agent` -- always check via `AuthContext`, never hardcode
- Supabase edge function deploy always needs `--no-verify-jwt` flag for functions that handle their own auth (OAuth callbacks, cron, hub). `nurture-unsub` (one-click opt-out dos e-mails de nurture, token HMAC), `hub-briefing`, `hub-agenda`, `hub-post-references`, `hub-media-notes` and `hub-linha-editorial` (token do hub), `agenda-convite` (token do convidado externo), `agenda-cliente-email` (cron, `x-cron-secret`), `briefing-audio`, `geo-autocomplete` and `post-references` (verify the user JWT themselves) need it too, and so do `affiliate-public` (programa de afiliados, link mágico por e-mail trocado por sessão) and `affiliate-payout-cron` (cron, `x-cron-secret`), `blog-view` (contador de views do blog, público e anônimo) and `blog-search-console-cron` (cron, `x-cron-secret`), `tiktok-analytics` (verifies the user JWT itself), and `google-integration` (OAuth callback plus routes that verify the user JWT themselves), plus `youtube-analytics` and `gbp-analytics` (verify the user JWT themselves) and `youtube-sync-cron`, `gbp-sync-cron` and `notification-push-cron` (cron, `x-cron-secret`), plus `resend-webhook` (Resend webhook, Svix signature) and `hub-auth` (login do cliente no Hub, código por e-mail), plus `openai-capi-cron` (cron, `x-cron-secret`)
- Hub app uses token-based access (no Supabase auth), builds to `dist/hub/` with base path `/hub/`
- Vercel rewrites in `vercel.json` route Hub URLs to `/hub/index.html` and CRM URLs to `/index.html`
- `membros` and `clientes` use column-level `GRANT SELECT` allowlists (Migration `20260728000002`). Any column added to either table is invisible to the CRM until it is added to the grant, to `membros_v`/`clientes_v`, and to the `*_SAFE_COLUMNS` constants in `store/team.ts` / `store/clients.ts`. The failure surfaces as a confusing missing-column error. The same allowlist also keeps six PostgREST embeds, ten dependent RLS policies and `get_client_health_aggregates()` working -- none of which a `from('clientes')` grep finds.
- Deploys trocam de versão em silêncio (`installSilentUpdate` em `packages/app-lifecycle`). Todo editor fora de modal com conteúdo não persistido ou save em voo chama `useUnsavedWork(condição)`, e toda função de upload envolve a promise em `trackUnsavedWork`. Modais com `confirmClose` já estão cobertos pelo `DialogContent`. A heurística de DOM só segura diálogo aberto, campo focado e controle de formulário que o usuário alterou nesta sessão; um save silencioso em voo só o registro vê. Nunca use `useBlocker` nos apps: o React Router honra só o último blocker registrado e `installSilentUpdate` já registra um, então um segundo desliga a troca silenciosa sem aviso. Spec: `docs/superpowers/specs/2026-09-05-seamless-updates-design.md`

- Login do cliente no Hub (spec `docs/superpowers/specs/2026-11-23-hub-client-login-design.md`, plano `docs/superpowers/plans/2026-11-23-hub-client-login.md`): por cliente, a agência cadastra pessoas (`hub_client_people`) e liga "Exigir login" (`hub_client_settings.require_login`, padrão desligado); com a chave ligada, o link do Hub sozinho não abre mais o portal e a pessoa entra por código de 6 dígitos enviado por e-mail (`hub-auth`, `hub_login_codes` guarda só o hash, vale 10 min). As quatro tabelas (`hub_client_people`, `hub_client_settings`, `hub_login_codes`, `hub_sessions`) são só do service role: o CRM escreve apenas pelas RPCs `hub_people_list`/`hub_people_add`/`hub_people_remove` e `hub_set_require_login` (membership e escopo de cliente conferidos dentro delas), nunca direto. A sessão viaja no header `x-hub-session` (já liberado no CORS de `_shared/cors.ts`) e o servidor só guarda o hash. Toda function `hub-*` tem que passar por `resolveHubAccess` (`_shared/hub-token.ts`), nunca por `resolveHubToken` direto (a exceção é o `hub-auth`): o teste estrutural `hub-access-structural_test.ts` falha se uma nova pular isso. O Hub nunca recebe `hub_person_id`: as linhas (aprovações, mensagens, histórico do post) trazem `is_mine`, calculado pela function ("Você" é decisão do servidor, nunca comparação de nomes no cliente). Remover uma pessoa encerra as sessões dela. Tabela nova de filho de `clientes` entra no `CLIENTE_CASCADE_CHILDREN` do `data-import` (as três já estão lá). Ordem de deploy: migration `20261129000001` → `hub-auth` (com `--no-verify-jwt`) + as 18 functions `hub-*` (todas já `--no-verify-jwt`) → merge; sem a migration antes, toda requisição do Hub falha. Em qualquer momento depois da migration, redeploye também `resend-webhook` e `platform-admin` (empacotam `_shared/email-classify.ts`, que ganha o tipo `hub_login_code`; sem isso os e-mails de código entram como notificação genérica nas métricas de e-mail do Admin) e `data-import` (o `CLIENTE_CASCADE_CHILDREN` ganha as três tabelas de filho de cliente; o bundle antigo não as conhece no guard do desfazer). Rollback: primeiro `update hub_client_settings set require_login = false`, depois o frontend, depois as functions (function antiga ignora a chave, então voltar function com a chave ligada reabre o link em silêncio; ficam por último porque o CORS da antiga recusa o header `x-hub-session` no preflight, um erro de rede que nunca limpa a sessão guardada, e quem tem sessão no navegador quebra); a migration pode ficar. Endurecimento (migration `20261211000001`): cada par (cliente, e-mail) tem 20 tentativas de código por 24 horas, contadas em `hub_login_codes` (nunca em `rate_limit_log`, podado de hora em hora); no teto, `hub_login_verify` responde como código errado e `hub_login_issue` para de emitir, sem resposta própria de bloqueio (revelaria quem está na lista). O `hub_login_cleanup` apaga também as sessões cujo e-mail saiu de todas as listas (cascade de excluir cliente ou workspace). Uma sessão enviada e recusada debita `hub-badsession:<ip>` (30 por 10 min) no `hubAccessDenied`; o 401 do `hub-bootstrap` nunca é limitado, senão a tela de login some. No navegador a sessão fica numa chave por link (`mesaas:hub-session:<token canônico>`, `apps/hub/src/lib/hubSession.ts`): leia e grave só por `getHubSession`/`setHubSession`/`clearHubSession`. Ordem de deploy do endurecimento: migration (aditiva) → `hub-auth` + as 18 `hub-*` (empacotam `_shared/hub-token.ts`) → merge, em qualquer ordem entre si
- Login do app Mesaas Hub (PR 1 de 11 do app do cliente; spec `docs/superpowers/specs/2026-11-27-hub-client-app-design.md`, plano `docs/superpowers/plans/2026-11-28-hub-app-pr1-login-backend.md`): a pessoa entra só com o e-mail, sem link do Hub. `hub_app_login_codes` é só do service role e não tem `cliente_id` (o código é por e-mail); o teto é de 20 tentativas por e-mail em 24 horas, contadas nessa tabela, e no teto `hub_app_login_verify` responde como código errado e `hub_app_login_issue` para de emitir, sem resposta de bloqueio. As três ações do `hub-auth` (`app_request_code`, `app_verify_code`, `app_hubs`) não recebem link (nem workspace nem token) e `app_request_code` responde sempre os mesmos bytes. O header `x-hub-app: 1` faz o `resolveHubAccess` exigir uma pessoa em toda requisição, seja qual for o "Exigir login" do cliente; ele está na lista de headers do `_shared/cors.ts`, e sem o header o Hub web não muda. **O claim:** com a lista de pessoas de um cliente vazia e `clientes.email` sendo um único endereço válido, esse endereço pode entrar e vira pessoa (`auto_added`) na verificação do código ou no `app_hubs`; `hub_client_settings.auto_added_email` é a marca e nunca se limpa, porque é ela que mantém removida a pessoa adicionada automaticamente (`hub_people_remove` também a grava quando o e-mail removido é o do próprio cliente, para quem a agência adicionou à mão não voltar pelo claim); workspace pausado não recebe auto-adição. `hub_app_hubs` devolve cada Hub como `open`, `paused` ou `unavailable` (a pausa é conferida antes do recurso do plano, como no `resolveHubToken`, então quem só tem Hub pausado ainda entra). Tipo novo de e-mail `hub_app_login_code` em `_shared/email-classify.ts`. Ordem de deploy: migration `20261214000001` → `hub-auth` (com `--no-verify-jwt`) + as 18 `hub-*` (empacotam `_shared/hub-token.ts` e `_shared/cors.ts`) → `resend-webhook` + `platform-admin` (os únicos que importam `_shared/email-classify.ts`; sem eles o e-mail de código do app entra como notificação genérica nas métricas do Admin) → merge. O secret `HUB_APP_LOGIN` tem que estar em `on` para as ações funcionarem (`on` liga; qualquer outro valor ou ausente = desligado; lido a cada requisição, sem deploy; desligar é o rollback imediato). Desligado, `app_request_code` responde `{"ok":true}` (os mesmos bytes de ligado, sem limite, RPC, e-mail nem trabalho adiado), `app_verify_code` responde `{"ok":false}` (sem limite nem RPC) e `app_hubs` responde o 401 `login_required` de sessão ausente (sem RPC e sem débito de `hub-badsession`); as três ações web não mudam. `cors.ts` está em quase toda function, mas só o conjunto `hub-*` precisa de redeploy neste PR, porque só o app manda `x-hub-app`. Sem a migration antes, `app_verify_code` e `app_hubs` respondem 500 e `app_request_code` responde ok e não envia nada (o CRM aguenta o `hub_people_list` antigo, só não mostra o e-mail do cliente nem a marca de auto-adição). Rollback: frontend, depois as functions; a migration pode ficar.
- Acesso da equipe ao Hub do cliente (S1, backend; spec `docs/superpowers/specs/2026-11-28-hub-staff-access-design.md`, plano `docs/superpowers/plans/2026-11-28-hub-staff-access-s1-backend.md`): quem é da equipe abre o Hub de um cliente com a própria identidade, só para ler. Equipe = `auth.users` confirmado com linha em `workspace_members`, e o escopo de cliente vem de `can_access_cliente` (acesso por cliente). Há dois tipos de sessão: e-mail + código (a mesma do app) e `hub_sessions.staff_only`, criada pela RPC `hub_staff_session_start` a partir do CRM (12 h, nunca renovada, nunca vira pessoa do cliente). Em sessão de e-mail + código, pessoa listada vence (entra como cliente); membro sem acesso àquele cliente é recusado como `login_required` (`staff_denied` do `hub_access_context`). **Equipe é só leitura por método HTTP, no `resolveHubAccess`:** qualquer requisição que não seja GET/HEAD/OPTIONS de sessão de equipe recebe 403 `staff_read_only` antes do handler (sem débito de rate limit), então **toda rota de escrita de uma function `hub-*` tem que ser não GET**; o teste estrutural `hub-access-structural_test.ts` confere, e uma `hub-*` nova entra na tabela dele. O `hub-bootstrap` não chama `hub_token_touch` para equipe (a visita dela não prolonga o link do cliente) e devolve `viewer` (`{kind: "staff", nome}` ou `{kind: "client"}`, nunca o id do usuário). O e-mail de um membro não é auto-adicionado como pessoa num cliente do próprio workspace: o claim (`_hub_app_claimable`) ignora qualquer linha de `workspace_members`, inclusive de convidado sem confirmar e de banido (os filtros estritos de confirmado/banido ficam só em `_hub_staff_user`, que dá o acesso de equipe). `app_hubs` com `HUB_APP_LOGIN` desligado ainda atende equipe (só entradas de equipe, `p_staff_entries_only`; para qualquer outro, os mesmos bytes do 401 de sessão ausente, sem débito); em sessão de e-mail + código, cliente onde o e-mail é pessoa listada nunca sai como entrada de equipe (lá a sessão é a pessoa): sai como `client` com a chave ligada e fica de fora com ela desligada. Sessão `staff_only` vencida fica 7 dias em `hub_sessions` (`hub_login_cleanup`) e o `hub_access_context` a responde como `staff_denied`, então ela vira `login_required`, nunca visita anônima pelo link. `hub_staff_session_start` recusa (42501, mensagem genérica) quem já tem 20 sessões `staff_only` vivas (contadas pelo e-mail, sob lock) e apaga antes as dele vencidas há mais de 7 dias. Uma sessão `staff_only` nunca é apagada antes desse prazo: nem a regra de órfãs do `hub_login_cleanup` (dono deixou de ser da equipe) nem o `hub_people_remove` a tocam, porque apagada ela viraria visita anônima, com escrita, num Hub sem "Exigir login"; viva ou vencida, ela responde `staff_denied` para quem perdeu o acesso. O `hub_people_remove` também poupa a sessão de e-mail + código de quem é da equipe (a mesma regra do cleanup): tirado da lista de pessoas, o membro passa a ver aquele cliente como equipe. Modo equipe não é fronteira de acesso num Hub com "Exigir login" desligado: o link sozinho já abre. Ordem de deploy: migration `20261215000001` → `hub-auth` + as 18 `hub-*` (todas com `--no-verify-jwt`) → merge; o S2 (login web e botão no CRM) só depois de todas no ar. Functions novas sobre banco sem a migration: o `app_hubs` manda `p_staff_entries_only`, então responde 500 com `HUB_APP_LOGIN` ligado e o 401 de sessão ausente com ele desligado; o Hub web não muda. Rollback: antes do S2, as functions primeiro é seguro (a antiga ignora as chaves novas); com o S2 no ar, o frontend volta primeiro, porque a function antiga ignora `staff`/`staff_denied` e uma sessão de "Ver como cliente" viraria um portador de link comum, com escrita, num Hub sem "Exigir login". A migration pode ficar.
- Acesso da equipe ao Hub do cliente (S2, Hub web e CRM; plano `docs/superpowers/plans/2026-11-28-hub-staff-access-s2-web-crm.md`): no CRM, "Ver como cliente" (aba Acesso, atrás do `HubRoleGate`, só com `configuracoes:editar`; `Visualizar` segue ao lado, como visitante anônimo) chama `hub_staff_session_start` e grava um registro `crm` na chave `mesaas:hub-account-session` (`apps/hub/src/lib/hubSession.ts`, literal espelhado em `apps/crm/src/lib/hubStaffSession.ts`, fixado por teste nos dois). Fontes: `crm` (equipe) e `login` (código por e-mail, `/hub/entrar`). **`resolveSentSession`** escolhe: conta `crm`, depois a entrada do link (`mesaas:hub-session:<token>`), depois conta `login`; link ignorado (por impressão do token) nunca manda a conta. Modo equipe vem do `viewer.kind === 'staff'` do `hub-bootstrap` do link, nunca da sessão guardada; as páginas leem `useReadOnly()`. Tela "encerrada" (nada se repete até o clique) para: `crm` recusada (401), `login` recusada onde o bootstrap em cache era de equipe, bootstrap com `crm` que volta sem `viewer` de equipe (registro morto) e conta removida em outra aba. O "Sair" do cliente encerra e apaga também a sessão de conta. `fetchAllowlist.test.ts` é só uma varredura textual de `apps/hub/src`: arquivo que chame rede entra na lista com razão e contagem, honrando `assertCanWrite`. Só com `import.meta.env.DEV`: a troca para a porta 5175 (`VITE_HUB_DEV_ORIGIN`), a escrita do `#staff=` no CRM e a leitura dele no Hub; em produção Hub de outra origem é recusado antes de criar a sessão e o registro vai só por `localStorage`. O CRM apaga o registro `crm` ao trocar de usuário, no logout e na partida fria sem sessão e sem erro. `/hub/entrar` exige o rewrite do `vercel.json` e só funciona com `HUB_APP_LOGIN=on`. Deploy: S1 (migration `20261215000001`, as 18 `hub-*` e `hub-auth`) antes; o S2 é só frontend, merge = deploy; rollback: frontend primeiro.
- Lembretes de confirmação de e-mail (spec `docs/superpowers/specs/2026-11-27-signup-confirm-reminder-design.md`): 1 h e 24 h depois do cadastro, o `lifecycle-email-cron` lembra o dono que nunca confirmou o e-mail. Os tipos `confirm_reminder_1h` e `confirm_reminder_24h` em `lifecycle_emails` só são gravados por `claim_confirm_reminder` (service role), e nunca se apagam essas linhas (são o registro de envio único). A varredura só roda com `RESEND_API_KEY` definida, então nunca em staging. Ordem de deploy: migration `20261213000001` → `resend-webhook` + `platform-admin` (`classifyEmail` só honra tags do `EMAIL_TYPES` empacotado) → `lifecycle-email-cron` (`--no-verify-jwt`) → merge. Rollback: redeploy do `lifecycle-email-cron` anterior (não há chave para desligar); as RPCs podem ficar. O aviso de link vencido no `/login` lê `error_code` do hash da URL.

- Idioma por workspace (spec `docs/superpowers/specs/2026-11-26-workspace-language-design.md`, plano `docs/superpowers/plans/2026-11-26-workspace-language.md`): `workspaces.language` (`pt` | `en`) só muda por `workspace_set_language()` (só o dono) ou pelo service role; o trigger `trg_workspaces_guard_language` recusa `anon` e `authenticated` num UPDATE direto de `language`/`language_set_at`. No navegador há duas chaves: `mesaas-language` (escolha explícita, gravada só pelo seletor pt/EN e pelo select de Configurações) e `mesaas-site-language` (dica, gravada ao visitar `/en` e alinhada ao idioma do workspace pelo `WorkspaceLanguageSync`). A resolução em `effectiveLanguage()` é explícita → workspace → dica → pt. `noHardcodedPortuguese.test.ts` guarda o CRM logado contra português novo fixo no JSX (só pega texto com acento) e o baseline só encolhe. Ordem de deploy: migration `20261210000001` → `hub-bootstrap` + `hub-auth` (ambas com `--no-verify-jwt`) → merge (frontend e as duas functions selecionam a coluna nova; sem a migration antes o Hub dá 404 e as abas de Configurações ficam vazias). Rollback: frontend, depois as functions; a migration pode ficar. Edge (PR 2 e 4): `_shared/i18n/` expõe `workspaceLang`/`ownerLang`, que nunca lançam (falha vira `pt`); nunca ponha `language` num select existente (coluna ausente derrubaria a query inteira), leia por consulta própria (as únicas exceções são `hub-bootstrap` e `hub-auth`, que leem a coluna no select do workspace desde o PR 1, deployado junto com a migration). Catálogos em `_shared/i18n/catalogs/` com o teste de paridade `edge-i18n-catalogs_test.ts`; builders recebem `lang` obrigatório e a saída `pt` é travada byte a byte por fixtures `__tests__/fixtures/*-pt.json`. Remetente novo carrega o idioma do workspace do evento (dono: o workspace mais antigo que ele possui); as tags Resend não mudam. Os templates do Supabase Auth ramificam por `.Data.language` (`market` só vale quando `language` não existe). O print do relatório em bloco recebe `language` do `hub-report-docs` e o Hub precisa aplicá-lo; a narrativa de IA dos relatórios segue o idioma. Ordem de deploy das fases de e-mail e relatório: `docs/workspace-language-runbook.md`

- ChatGPT ads Conversions API (spec `docs/superpowers/specs/2026-11-28-openai-conversions-api-design.md`): o `openai-capi-cron` esvazia a fila de eventos (cadastro, teste e primeira assinatura) e os envia ao servidor da OpenAI com os mesmos dados hasheados do pixel. O consentimento vale no momento da conversão (gravado no servidor, nunca presumido depois), e só a primeira assinatura de cada workspace conta: reassinatura depois de churn não gera evento. Teste iniciado no app iOS nunca é enviado (ATT da Apple): o `trial_started` só entra na fila quando o bundle web chama `start_reverse_trial(p_source, p_client => 'web')` (só fora de `isNativeApp()`); sem a dica, nada. Chave recusada (401/403) volta a linha para a fila sem gastar tentativa, para o run e dispara a triagem, assim como qualquer linha marcada `failed`. Ordem de deploy (nunca enviar antes de os ids do navegador estarem no ar): (1) migration `20261216000001` (tabelas, triggers, RPCs; antes do frontend, senão a chave `ads` fica em `raw_user_meta_data` e todo início de teste reverso falha, porque o frontend novo manda `p_client`; antes do `stripe-webhook` e do `pagarme-checkout`, senão todo bind grava a coluna inexistente `bound_by_user_id`: 5xx em todo `checkout.session.completed` e checkout do Pagar.me quebrado); (2) `openai-capi-cron` (com `--no-verify-jwt`) com os secrets via `--env-file` e `OPENAI_CAPI_SEND` em `off`, e redeploy de `billing-checkout`, `stripe-webhook` e `pagarme-checkout`; (3) migration de agendamento `20261216000002` (o cron roda, acha a chave desligada e não faz nada); (4) merge e espera do deploy de produção da Vercel; (5) uma requisição sintética `validate_only` e só então `OPENAI_CAPI_SEND=on`. Rollback: `OPENAI_CAPI_SEND` em `off` primeiro, depois o frontend, depois as functions; as tabelas podem ficar

- Google (YouTube + Google Meu Negócio, spec `docs/superpowers/specs/2026-10-29-youtube-google-meu-negocio-design.md`): um workspace tem UMA identidade Google em `google_connections`, compartilhada pelos dois produtos. Nunca apague uma linha de `google_connections` fora das RPCs de revogação (`_google_revoke_if_unused` via `google_unlink_*`/`google_release_sub`, o trigger de exclusão de workspace e `google_disconnect_identity`): são elas que aplicam a regra do §4.2 (só revoga no Google quando nenhum produto ainda usa a identidade) sob o lock do sub e gravam `google_revocations`. `google_disconnect_identity` ("Desconectar conta" em Configurações > Contas conectadas) é a única que apaga a linha do workspace mesmo quando a identidade segue em uso em outro workspace (aí não revoga no Google). Um delete direto deixa o refresh token vivo no Google e perde o controle dos prazos de exclusão que a política de privacidade promete (YouTube 7 dias, GMN 30 dias). Prod e staging usam projetos Google Cloud separados (clientes OAuth, tela de consentimento e verificação próprios): `GOOGLE_REDIRECT_URI` tem que bater com o registrado no projeto com o qual você está falando. Ordem de deploy: migrations `20261108000001`..`20261108000003` → `google-integration` (com `--no-verify-jwt`) + os oito importadores de `_shared/entitlements.ts` (`automation-media`, `data-import`, `equipe-chat-media`, `mcp-keys`, `mcp-oauth-consent`, `paywall-report`, `platform-admin`, `workspace-limits`) → merge. Redeployar `platform-admin` antes da migration `20261108000001` faz todo save de plano no Admin dar 400. A política de privacidade e os termos citam YouTube e Google Meu Negócio por `GOOGLE_LEGAL_TEXT_LIVE` (`apps/crm/src/lib/googleLegalLaunch.ts`), ligado desde a Fase 2, que entregou as exclusões que o texto promete
  - **Fase 2 (sync, exclusões, abas; plano `docs/superpowers/plans/2026-10-30-youtube-gmn-phase2-sync-analytics.md`).** Ordem de deploy: (1) migrations `20261112000010`..`20261112000012` (tabelas de histórico, `maps_uri`, `last_sync_attempt_at`, RPCs de purge/expiração/liberação); `db push` aplica tudo o que estiver pendente, então rode de um checkout descartável sem `…20`/`…21`; (2) as cinco functions: `google-integration`, `youtube-analytics` e `gbp-analytics` (as três com `--no-verify-jwt`), `youtube-sync-cron` e `gbp-sync-cron` (também `--no-verify-jwt`); (3) migrations `20261112000020` + `20261112000021` (agendam os crons, `35 * * * *` e `40 * * * *`; agendadas antes do deploy, o pg_cron bate numa function inexistente); (4) merge. `google-integration` novo antes da `…11` quebra o salvar do seletor de unidades (grava `maps_uri`)
  - **`gbp-sync-cron` carrega os deveres de exclusão da política de privacidade** (`google_expire_units`, retentativa de `google_revocations`, liberação de identidades órfãs), rodando independentemente das flags. Desagendar ou desligar esse cron quebra a promessa de 30 dias; `youtube-sync-cron` drena a fila `youtube_pdf_purges`. As tabelas de histórico não têm FK para os vínculos (de propósito): excluir um cliente apaga `youtube_channels`/`gbp_locations` em cascata e o histórico que sobra sai pela passada de órfãos do `google_expire_units` (até 10 mil linhas por tabela por execução). Excluir um workspace dispara o trigger `trg_workspaces_google_release` (migration `20261112000012`), que solta cada identidade Google do workspace pela mesma `google_release_sub` (regra do §4.2: só revoga se nenhum outro workspace usa a identidade) antes do cascade apagar `google_connections`; a revogação vai para `google_revocations` e sai no próximo `gbp-sync-cron`. Raro: uma exclusão de workspace concorrente com um relink, com um `invalid_grant` daquela identidade ou com um "Desconectar conta" dela pode cair em `deadlock_detected`; repetir a exclusão resolve. A migration cria trigger em `workspaces`, então o `db push` pode estourar o `lock_timeout` de 5 s com um save concorrente: é só rodar de novo
  - **Fases seguintes:** a Fase 4 recria `youtube_purge_channel` com a remoção dos blocos `youtube_*` do layout e `youtube_channel_id = NULL`, mantendo a ordem histórico → lock → fila de PDF → update, e torna condicional a gravação de `pdf_storage_path` em `report-docs/pdf.ts` (um export renderizado antes do purge não pode gravar o PDF depois dele). A Fase 3 recria `google_unlink_youtube` com os passos de alvo/upload e tem que manter a chamada de purge; `google_disconnect_identity` repete esses passos por canal (ou os dois chamam o mesmo helper por canal), então a Fase 3 recria as duas. A Fase 4 mantém a assinatura `(uuid, text, bigint)` de `youtube_purge_channel`, que `google_disconnect_identity` também chama
  - **Desconectar conta** (Configurações > Contas conectadas, spec `docs/superpowers/specs/2026-11-04-google-account-disconnect-design.md`): `GET /accounts` e `POST /accounts/:connectionId/disconnect` do `google-integration`, gate por `configuracoes:ver`/`editar` (`has_permission_for`), sem flag de plano. Ordem de deploy: migration `20261116000001` (aditiva, segura antes de qualquer código) → `google-integration` (com `--no-verify-jwt`; antes da migration o POST novo responde 500 e o GET funciona) → merge. Rollback: frontend primeiro; a RPC pode ficar

- Programa de afiliados (spec `docs/superpowers/specs/2026-10-10-programa-de-afiliados-design.md`): só pagamentos Stripe geram comissão, via `stripe-webhook`, com percentual e janela de meses por plano em `affiliate_commission_rules` (editável no Admin). O repasse é por Stripe Connect (conta Express do afiliado, transfer mensal do `affiliate-payout-cron`), então o Connect precisa estar ativado na conta Stripe. O endpoint do webhook no painel do Stripe precisa ter `invoice.paid`, `charge.refunded`, `charge.dispute.created` e `charge.dispute.closed` ativos, senão nenhuma comissão é registrada. A atribuição é o trigger `on_auth_user_created_zz_affiliate_referral`, que depende de rodar DEPOIS de `on_auth_user_created_workspace` (ordem alfabética): não renomeie nenhum dos dois sem conferir isso
- Origem de aquisição do workspace (spec `docs/superpowers/specs/2026-11-26-workspace-acquisition-source-design.md`): o CRM manda `acq` nos metadados do signUp; o trigger `on_auth_user_created_aaa_acquisition_stash` tira `acq` do metadata (e `on_auth_identity_acquisition_strip` tira de `auth.identities`) e o `on_auth_user_created_zzz_acquisition` grava a linha em `workspace_acquisition`. Ele depende de rodar DEPOIS de `on_auth_user_created_workspace` e `on_auth_user_created_zz_affiliate_referral` (ordem alfabética): não renomeie nenhum deles sem conferir isso. `workspace_acquisition` e `acquisition_pending` são só do service role. A regra de canal vive só em `acquisition_channel()`: mudar = migration nova + `UPDATE` de reclassificação das linhas existentes. Rotas com token no caminho (`/afiliados/painel/:token`, `/conectar/:token`, `/descadastrar/:token`, `/cancelar-avisos/:token`) ficam fora do `landing_path`: a lista vive em `TOKEN_ROUTE` (`apps/crm/src/lib/acquisition.ts`) e em `acquisition_sanitize_touch`, e as duas mudam juntas (rota nova com token entra nas duas). Ordem de deploy: migrations `20261209000001` + `20261209000002` → `platform-admin` + `mcp-admin` → merge. Rollback: frontend primeiro; tabelas e functions podem ficar (tirar os três triggers devolve o cadastro ao estado anterior)
- Site em inglês dos EUA, `/en` (spec `docs/superpowers/specs/2026-11-25-us-english-site-design.md`, runbook `docs/us-english-site-runbook.md`): `landing.content.en.ts` tem que manter o mesmo formato do conteúdo em português (o teste de paridade falha se divergir). O GPC (`navigator.globalPrivacyControl`) é aplicado dentro de `getConsent()`, então desliga a publicidade em qualquer página e antes de qualquer efeito do React. A base de consentimento `us_default` (opt-out) só vale em `/en`: fora dele `getConsent()` lê o registro como indeciso, e a navegação no cliente para fora de `/en` chama `consentPathChanged()`. Rota nova sob `/en` precisa de `PUBLIC_ROUTES` (`content/site-meta.ts`), do rewrite no `vercel.json` ANTES do catch-all do app, de entrada em `scripts/seo/routePreload.ts` e, se o prerender importar um `.tsx` de `pages/en/`, desse arquivo no `include` de `tsconfig.scripts.json`. Ordem de deploy: migration `20261207000001` → template "Confirm signup" do Supabase (ramifica em `.Data.market`) e `price_usd*` no Admin, staging e depois prod → merge → cadastro real por `/en`. Anúncios só depois da Parte 3, dos `currency_options` na Stripe e da revisão jurídica
- Cobrança em USD (spec `docs/superpowers/specs/2026-11-25-usd-billing-design.md`, runbook `docs/usd-billing-runbook.md`): o dólar é `currency_options.usd` nos seis preços Stripe existentes, e `workspaces.billing_currency` (`brl` | `usd`) é guardada por trigger e travada no primeiro checkout (`billing_currency_locked_at`; destravar só por SQL manual, sem customer Stripe). O checkout tem que sempre mandar `currency` (e `locale`) à Stripe; plano pago sem `price_usd*` aparece como "Plano exclusivo" para workspace USD. Nunca some `monthly_cents`/`amount_cents` entre moedas: agrupe por moeda. Promo em USD só `percent_off`, fatura USD não gera comissão de afiliado e o Pagar.me 12x é só BRL. Staging e prod dividem a conta Stripe live: `billing-checkout` novo tem que estar nos dois ANTES de qualquer `currency_options` entrar num preço live. Ordem de deploy: migrations `20261205000001` → `20261205000002` → `billing-checkout` (prod + staging) → `stripe-webhook`, `pagarme-checkout`, `pagarme-subscription`, `metrics-snapshot-cron`, `lifecycle-email-cron`, os importadores de `_shared/affiliate-commission.ts` e de `_shared/entitlements.ts`, `mcp-admin` → merge → `currency_options` na Stripe (só com aprovação do dono) → `price_usd*` no Admin → compra real + reembolso num workspace interno
- Financeiro v2 (flag `feature_financeiro_v2`, spec `docs/superpowers/specs/2026-10-23-financeiro-rentabilidade-design.md`): as tabelas `financeiro_*` só aceitam escrita pelas RPCs SECURITY DEFINER (`financeiro_*_salvar`, `financeiro_seed`, reabrir/fechar); nunca escreva nelas direto. As RPCs regravam as colunas legadas (`clientes.valor_mensal`/`data_pagamento`/`status`, `membros.custo_mensal`/`data_pagamento`) a partir da versão vigente no período `aberto`, e os triggers `trg_financeiro_v2_*_legado` fazem o caminho inverso: uma escrita legada (CSV, MCP, conversão de lead, telas antigas) vira versão no início do período aberto, com compare-and-skip como trava contra loop. `_financeiro_calcular` é a única função de rateio; `financeiro_rolar_periodos` (pg_cron `29 * * * *`) fecha períodos com snapshot e abre o próximo, e toda escrita v2 pega `pg_advisory_xact_lock_shared(_financeiro_lock_key(conta))` contra o lock exclusivo do job. Com a flag ligada, os formulários legados de cliente não gravam mensalidade, dia de pagamento nem status (isso vai pela aba Financeiro, que pede "Vale a partir de"). Contratos dos acordos ficam no bucket privado `financeiro-acordos` (`<conta_id>/<membro_id>/<uuid>.<ext>`, URL assinada de 300 s, sem UPDATE/DELETE)
- Acesso por cliente (flag `feature_acesso_por_cliente`, spec `docs/superpowers/specs/2026-11-03-acesso-por-cliente-design.md`, plano `docs/superpowers/plans/2026-11-03-acesso-por-cliente.md`): `workspace_members.client_scope` (`todos` | `atribuidos`) + `workspace_member_clientes` restringem um membro aos clientes atribuídos, no banco (RLS, RPCs SECURITY DEFINER, triggers `zz_*`):
  - **Predicado:** `(SELECT my_client_scope_all()) OR can_access_cliente(<cliente>) OR <é dele>`, com o initplan sempre primeiro (quem vê todos não paga nada por linha). Dono nunca é restrito; restrito com zero linhas = zero clientes; `auth.uid()` nulo (cron, service role) = sem restrição. O predicado **nunca** lê a flag: a flag só controla pôr alguém em `atribuidos` e a UI. "É dele" (responsável/criador/participante, via `membros.crm_user_id`) vale para ler e editar, nunca para criar, apagar ou mover: item dele em cliente oculto não sai do cliente e não é repassado (o SELECT USING recusa a linha nova com 42501, inclusive quando uma automação reatribui). Contexto (`can_see_cliente_context`) só abre marca, briefing e identidade. Notificação de cliente oculto aparece no sino e sai por e-mail ou push (o push e o badge do app seguem o claim do e-mail, migration `20261120000001`) só se o item dela (chave mais específica do metadata: `post_id` > `task_id` > `idea_id` > `linha_id` > `etapa_id` > `workflow_id`) é legível por ele (`notification_item_visible`, sob a RLS dele; `notification_item_visible_for` no claim e na discussão do post); emissor novo grava a chave do item no metadata, senão a notificação vira só de escopo. `audit_log` e o detalhe por cliente de `workspace_usage()` ficam fechados para o restrito
  - **Tabela nova com `cliente_id`** (ou filha de uma) quebra o `99_acesso_por_cliente_drift.sql` até ganhar o predicado ou uma isenção comentada. O drift só olha `public`: policy nova em `storage.objects` precisa ser conferida à mão (o bucket `financeiro-acordos` já exige `my_client_scope_all()`). Função SECURITY DEFINER nova que lê ou grava dado de cliente precisa do mesmo filtro (helpers `scope_check_*`, só service_role). Coluna nova em `analytics_reports` precisa de GRANT por coluna para o CRM gravar (caminhos do PDF são só dos geradores). A isenção `pg_trigger_depth() > 1` do guard de `folders` só é segura enquanto `folder_sync_*` forem os únicos triggers que gravam pastas
  - **Financeiro:** `_financeiro_calcular` e `financeiro_rolar_periodos` não mudam; o filtro é na leitura. Restrito vê só os clientes dele (sem custo sem cliente, sem custo total de membro) e não grava nada que mexa no rateio (atribuições, acordo, config, status do cliente, períodos)
  - **Ordem de deploy:** (0) em prod, antes: rode `docs/superpowers/plans/2026-11-03-acesso-por-cliente-prod-precheck.sql` (tem que dar 0 linhas: toda policy que as migrations reescrevem existe com o nome esperado e nenhuma policy fora do repo sobra numa tabela de cliente; rode depois da `20261116100000`, que converge o drift conhecido de prod, a 20260315 que nunca rodou: antes dela a checagem lista justamente essas policies) e confira o tamanho de `notifications` (a `…13` faz o backfill de `cliente_id` em lotes, com lock de linha até o commit, e a `…14` cria o índice com SHARE, que segura os INSERTs de notificação durante a construção); (1) migrations `20261116100000` (reconcilia as policies legadas de prod; sem ela a `…02` falha no ALTER POLICY de `clientes_*` e as legadas FOR ALL somam com OR e anulam o escopo) e `20261117000000`..`…15` (`db push`; a `…15` tira o SELECT público de `avatars`, `post-media` e `tiktok-posts`: arquivo segue servido pela URL pública, só a listagem pela API fecha); (2) edge: as funções do branch de edge (leem `client_scope`; antes da `…01` dão 500), `manage-workspace-user`, `mcp`, `notification-deadline-cron`, `instagram-automation-cron` e `instagram-webhook` (mandam `p_cliente_id`; antes da `…11` perdem notificação) e os oito importadores de `_shared/entitlements.ts` (`automation-media`, `data-import`, `equipe-chat-media`, `mcp-keys`, `mcp-oauth-consent`, `paywall-report`, `platform-admin`, `workspace-limits`; a coluna `plans.feature_acesso_por_cliente` tem que existir antes, senão todo save de plano no Admin dá 400); (3) merge; (4) ligar a flag por workspace via override
  - **Rollback:** ponha todo mundo em `todos` antes de reverter qualquer coisa; com todos em `todos` as policies e RPCs voltam a se comportar como antes. Ordem: frontend e edge functions primeiro, banco por último (edge antigo sobre o banco novo funciona; edge novo sobre o banco antigo lê `client_scope` e dá 500). Continua valendo mesmo com todos em `todos`, e um revert das migrations precisa decidir sobre cada um: os triggers de autor imutável, a guarda `zz_briefing_cliente_guard` (pergunta e briefing do mesmo cliente), o REVOKE de escrita nas colunas de caminho de `analytics_reports`, o UPDATE de `notifications` só em `read_at`/`dismissed_at`, o REVOKE de `anon` nas RPCs de `mensagens`, o fim da listagem pública de `avatars`/`post-media`/`tiktok-posts` e as sobrecargas antigas removidas (`resolve_notification_targets` de 3 argumentos, `insert_notification_batch` de 6, `_financeiro_rentabilidade_core(uuid, uuid, date)`). Nenhum deles depende do escopo, então mantê-los é o padrão
- Métricas de e-mail (spec `docs/superpowers/specs/2026-11-06-email-metrics-design.md`): todo envio de remetente compartilhado leva a tag Resend `type` (`sendViaResend` aceita `tags` como 9º argumento; `_shared/email-classify.ts` é o catálogo, e `tagValue` vive em `_shared/email-tag.ts` para não criar ciclo de import com os assuntos de `lifecycle-emails.ts`). Envio novo fora de `notify.ts`, `dunning-email.ts`, `invite-email.ts`, `affiliate-public/email.ts` e `retention-radar-cron` (esses já classificam pelo remetente) precisa de tag e de entrada em `EMAIL_TYPES`. Ordem de deploy (PR A): (1) migration (aditiva); (2) no painel do Resend, endpoint `https://<ref>.supabase.co/functions/v1/resend-webhook` com os sete eventos `email.*` da spec e cópia do segredo de assinatura; (3) `RESEND_WEBHOOK_SECRET` via `--env-file` temporário (nunca na linha de comando) e depois deploy de `resend-webhook` com `--no-verify-jwt`, conferindo uma entrega 200 no painel; (4) remetentes com tags, `lifecycle-email-cron` primeiro (prazo do nurture), depois `notification-email-cron`, `client-event-email-cron`, `agenda-cliente-email`, `agenda-lembretes-email`, `instagram-connect-link`, `instagram-integration`, `report-worker` e `instagram-analytics` (na janela, evento sem tag classifica pelo fallback); (5) merge do PR A. PR B: redeploy de `platform-admin` (antes da migration as ações dão 500) e merge do frontend do Admin; depois, o backfill uma vez pela página. Staging não tem `RESEND_API_KEY`: só sobem a migration e o `platform-admin`, e não se cria endpoint de webhook para staging (se um dia ganhar chave, tem que ser outra conta Resend ou uma tag de ambiente em todo envio). Rollback: tirar o endpoint do Resend também para a limpeza oportunista de 1% do webhook, então rode `select email_sends_cleanup();` à mão (service role) ou agende, senão a promessa de 90 dias para dados pessoais deixa de valer.
- Linha editorial (flag `feature_linha_editorial`, spec `docs/superpowers/specs/2026-10-26-linha-editorial-design.md`): as quatro tabelas (`linhas_editoriais`, `linha_editorial_colunas`, `linha_editorial_itens`, `linha_editorial_respostas`) têm `REVOKE ALL FROM PUBLIC, anon, authenticated` e grants por coluna para `authenticated`; `status`, `rodada`, `enviada_*`, `decidida_at`, `post_id` e `convertido_*` só mudam pelas RPCs (`linha_editorial_criar`/`enviar`/`recolher`/`converter` no CRM, as de decisão no Hub), e o bloco DO da migration confere o ACL. A flag vale nas policies de escrita e em toda RPC. Ordem de deploy: migrations → `hub-linha-editorial` + `hub-bootstrap` → os oito importadores de `_shared/entitlements.ts` que a spec §9 lista (a coluna `plans.feature_linha_editorial` tem que existir antes, senão todo save de plano no Admin dá 400) → `notification-email-cron` + `client-event-email-cron` → merge. Depois do push em staging, rode `\dp linha_editorial_itens` e espere `authenticated=rd` na tabela (DELETE de linha não convertida) mais os ACLs por coluna
- Posts aguardando material (spec `docs/superpowers/specs/2026-11-06-posts-aguardando-material-design.md`): `post_material_requests`, `post_material_items` e `post_references.material_item_id` são só do service role (escrita apenas pelas RPCs, sob o lock do post). O Hub lê os pedidos só por `GET hub-post-references/requests`, nunca pelo `hub-posts`. Ordem de deploy: migration `20261121000001` → `hub-post-references` (com `--no-verify-jwt`) + `post-references` + `notification-push-cron` → merge. Rollback: frontend primeiro; functions e migration podem ficar
- Hub: contas conectadas (spec `docs/superpowers/specs/2026-11-10-hub-contas-conectadas-design.md`): o Início do Hub mostra um cartão por conta conectada (Instagram e TikTok) e o Desempenho troca de plataforma. Tudo vem do `hub-dashboard` (`accounts` sempre; `platform` opcional na query, padrão = primeira conta com cartão; bloco `tiktok` só quando a plataforma resolvida é TikTok). Conta `disconnected` não aparece; `revoked`/`expired`/token vencido aparece como "Reconexão necessária" com os últimos números; TikTok só com `feature_tiktok`. Um `platform=tiktok` sem cartão de TikTok responde `platform: 'tiktok'` sem o bloco, e é o frontend que volta para a primeira conta. A faixa e o Desempenho dividem a mesma query (`hubDashboardQuery`, chave `['hub-dashboard', token, period, platform]`): não crie outra chave para o mesmo endpoint, senão o Início passa a fazer duas chamadas. Ordem de deploy: migration `20261126000001` (coluna `last_sync_attempt_at` + cron do TikTok de hora em hora) → `tiktok-sync-cron` (com `--no-verify-jwt`; antes da migration todo run dá 500, porque seleciona a coluna nova) → `hub-dashboard` (com `--no-verify-jwt`; aditivo, o bundle antigo do Hub ignora as chaves novas) → merge. Rollback: frontend primeiro; as functions e a coluna podem ficar. Para voltar ao sync diário do TikTok, reagende o job por SQL. O `.select()` do claim do `tiktok-sync-cron` tem que manter `last_sync_attempt_at`: o PostgREST de produção resolve as colunas de um filtro `or` de UPDATE contra a projeção (42703; o staging não reproduz), então valide em produção antes de deployar com um `PATCH` sem mutação em `tiktok_accounts` usando um id que não casa. Falha no claim aborta aquele run do TikTok (responde 500 e tenta de novo na hora seguinte).

- Métricas do blog (spec `docs/superpowers/specs/2026-10-27-blog-metrics-design.md`, chave do Google em `docs/search-console-service-account.md`). Ordem de deploy: aplique a migration `20261101000001` (views) ANTES de redeployar `platform-admin` (sem ela `blog-metrics` responde 500) e `blog-view` (sem ela nenhuma view é gravada). A `20261101000002` (Search Console) pode vir depois: até lá `blog-metrics` loga a falha de leitura do Google e o Admin mostra as views com "Search Console não configurado". Deploye `blog-search-console-cron` ANTES de aplicar a `20261101000003` (que agenda o cron `38 7 * * *` UTC; agendada antes, o pg_cron bate numa função inexistente todo dia)
- Relatórios multi-plataforma (TikTok nos relatórios, spec `docs/superpowers/specs/2026-10-28-tiktok-analytics-and-multiplatform-reports-design.md` Parte B): a migration `20261103000002` (`report_documents.tiktok_account_id`) vem ANTES de qualquer deploy de `report-docs`: sem a coluna todo `/generate` dá 500 e todo `/refresh-data` falha, inclusive em relatório só de Instagram, porque o insert e o select sempre citam a coluna. A ordem de deploy da function em relação ao merge é a do item de seções abaixo, que vai no mesmo PR e a substitui
- Seções por plataforma nos relatórios (spec `docs/superpowers/specs/2026-10-28-report-platform-sections-design.md`): o layout ganha o marcador `section` (Instagram, TikTok, Geral) e cada widget de plataforma só vive na seção dela. Ordem de deploy: migrations `20261103000002` + `20261103000003` (o trigger `validate_report_layout()` passa a aceitar e exigir as regras de seção) → merge → `report-docs` só depois que o deploy de produção da Vercel desse merge estiver no ar (`instagram-report-generator-v2` não lê layout; só precisa de deploy pelas mudanças da Parte B em `_shared/report-template`). Na ordem inversa o editor antigo (a aba aberta antes do deploy) recebe um relatório com `section`, o `validateLayout` dele recusa e todo autosave falha com toast. Layouts antigos sem `section` seguem válidos e são convertidos na leitura, então a migration antes do merge é segura. Na janela entre o merge e o deploy da function, um modelo padrão do workspace salvo pelo editor novo (já com `section`) é recusado pelo `report-docs` antigo, que loga "template default com layout inválido; usando o padrão do sistema" e gera pelo padrão do sistema: esperado, some com o deploy. **Rollback:** depois que existir um relatório ou modelo com `section` (qualquer geração do `report-docs` novo ou qualquer save do editor novo), nunca volte o frontend para antes desse merge (instant rollback da Vercel ou revert): o editor antigo não salva essas linhas. Voltar só o `report-docs` é seguro (com modelo seccionado ele volta a gerar pelo padrão do sistema, como na janela acima); as linhas seccionadas não precisam de migration de volta
- Seção Google Meu Negócio nos relatórios (spec `docs/superpowers/specs/2026-11-04-gmn-report-section-design.md`): plataforma de seção `google`, blocos com prefixo `gbp_`, dados em `data_snapshot.google` (as unidades usadas ficam no snapshot; não há coluna de conta), carregados por `report-docs/google-section.ts` com o `_shared/gbp-analytics` (mesma janela e mesmas contas da aba para o período personalizado do mês: fim no `data_through`, anterior = mesmo número de dias logo antes). Só com `feature_google_business`. Ordem de deploy: migration `20261118000001` (o trigger passa a aceitar a seção `google` e o prefixo `gbp_`; segura antes de tudo) → merge → `report-docs` só depois que o deploy de produção da Vercel desse merge estiver no ar (a mesma regra das seções: um bundle antigo não salva layout com `gbp_*`). Rollback depois que existir documento com GMN: volte só o `report-docs`, nunca o frontend para antes do merge. `youtube` fica reservado entre `tiktok` e `google` em `PLATFORM_ORDER`, fora de qualquer validador até os blocos dele existirem
- Onboarding com teste primeiro (spec `docs/superpowers/specs/2026-10-27-trial-first-onboarding-design.md`): o `/comecar` aparece uma vez por workspace, controlado por `workspaces.trial_offer_seen_at` (gravado por `mark_trial_offer_seen()`); o redirecionamento vem de `useTrialOfferRedirect` no `ProtectedRoute`, só para dono elegível (workspace ativo lido, Free resolvido, `plan_source` diferente de `manual`, nunca testou). O lembrete de fim de teste é uma varredura do `lifecycle-email-cron` (`get_trial_reminder_candidates`, `lifecycle_emails.email_type = 'trial_reminder'`, `ref_at` = data da primeira cobrança); o lembrete nativo de trial da Stripe precisa ficar **desligado** (Dashboard > Billing > Customer emails), senão o cliente recebe dois. No Pagar.me `amount_cents` é o total anual e a parcela é `amount_cents / 12`. Páginas estáticas não citam nenhum número de plano que uma edição no Admin mude; se algum dia citarem, editar o plano passa a exigir redeploy do frontend. Ordem de deploy: migration `20261102000001` → `lifecycle-email-cron` + `pagarme-checkout` → merge. Nenhum dos dois lados falha aberto sem a migration: o frontend antes dela quebra a leitura do plano efetivo (`trial_offer_seen_at`), com erro na Cobrança, no `/comecar`, no aviso de teste e nos preços logados; o `pagarme-checkout` antes dela derruba todo checkout do Pagar.me, porque sempre grava `switched_from_trialing`. Rollback: frontend primeiro, depois as functions; nunca apague linhas de `lifecycle_emails`
- Teste reverso (14 dias de Pro sem cartão, spec `docs/superpowers/specs/2026-11-24-reverse-trial-design.md`): `workspaces.plan_source = 'trial'` com as colunas `reverse_trial_*` e `profiles.reverse_trial_used_at` (um teste por pessoa). O dono elegível entra no Pro na primeira visita ao app (`start_reverse_trial`, chamado pelo `ProtectedRoute`, também no app iOS); Free antigo entra pelo cartão do painel. No fim, `reverse-trial-cron` volta o workspace para o Free: nada é apagado, Financeiro e Contratos ficam só leitura (triggers `before update`), as respostas automáticas de DM param e os links do Hub pausam 7 dias depois (`hub_workspace_paused`, via `resolveHubAccess`). Cartão cadastrado no teste é cobrado na data do fim (Stripe `trial_end`, Pagar.me `start_at` à meia-noite UTC). **Chave:** `platform_settings.reverse_trial_enabled` (`{enabled, enabled_at}`), lida a cada chamada; desligada, ninguém novo entra e os testes em curso seguem até o fim. **Ordem de deploy:** migration de schema → edge functions da spec (`reverse-trial-cron` e todas as `hub-*` + `hub-auth` com `--no-verify-jwt`) → migration do cron → merge do frontend com a chave desligada → ligar a chave → só então o deploy da copy pública (landing, preços, páginas de marketing, meta e a cláusula dos Termos). **Regra da copy:** as páginas pré-renderizadas não leem a chave, então prometem "14 dias de Pro grátis, sem cartão" só enquanto ela está ligada; desligada por mais de um dia, reverta essa copy num deploy. Os botões de plano pago seguem no checkout com o teste de 30 dias com cartão, e todo "30 dias grátis" público diz "com cartão" (`trial-claims.test.ts`). **Rollback:** desligue a chave; nunca limpe as colunas `reverse_trial_*` nem `reverse_trial_used_at` (são o registro de um teste por pessoa); para tirar o cron, encerre antes cada teste em curso com `end_reverse_trial`
- Blog automático (spec `docs/superpowers/specs/2026-10-23-blog-automatico-design.md`, brief da rotina em `docs/routines/blog-diario.md`). Os posts da rotina vivem em `blog_posts` e entram no build por `npm run blog:sync`, que roda antes do `build` no `vercel.json`:
  - **Regra de rollback:** com algum post do banco no ar, nunca volte o frontend (instant rollback da Vercel ou revert) para antes do deploy que introduziu o `blog-sync`. Um build mais antigo não tem posts do banco e `/blog/:slug` dá 404 para todos eles. Voltar para qualquer deploy posterior é seguro: cada build sincroniza de novo a partir do banco
  - **Build falhando em `blog:sync`** com post inválido ou slug repetido (arquivo e banco): a mensagem do build nomeia o slug. Despublique ou edite esse post no Admin (`/admin/blog`) e rode o deploy de novo. Enquanto isso todo deploy (inclusive hotfix e preview) segue bloqueado, porque o sync falha fechado
  - `apps/crm/src/content/blog-db/` é gerado por `npm run blog:sync` (um `.json` por post, gitignored). Não edite nem commite: o próximo sync sobrescreve
  - Post escrito à mão novo em `apps/crm/src/content/blog/` exige adicionar slug, título, `description`, `category` e `date` em `supabase/functions/_shared/blog-file-posts.ts` (a rotina lê essa lista para não repetir tema nem slug). O teste de paridade `apps/crm/src/content/__tests__/blog-rules-parity.test.ts` falha se faltar. Essa lista vai empacotada em `blog-view`, `blog-search-console-cron`, `platform-admin` e `mcp-admin`: depois do deploy do frontend, redeploye as quatro, senão `blog-view` descarta em silêncio as views do post novo e ele fica fora da lista do Admin e da inspeção do Google
  - Mudar os escopos `blog:*` (como qualquer escopo do MCP do Admin) = redeploy de `mcp-admin` + `mcp-oauth-consent` + CRM + Admin, e reautorizar o conector com os escopos novos marcados, senão a rotina perde acesso

## Deployment

- Hosting: **Vercel** (CRM + Hub static apps)
- Backend: **Supabase** (Postgres + Edge Functions + Auth)
- Media storage: **Cloudflare R2** (presigned upload URLs)
- `vercel.json` configures rewrites and runs both `build` and `build:hub`
- `npm run prerender` server-renders the landing (`/`): it runs a Vite SSR build of
  `apps/crm/src/entry-server.tsx` (`apps/crm/vite.ssr.config.ts`) into
  `node_modules/.cache/landing-ssr` (never `dist/`), writes the result into `dist/index.html`
  as `<div id="root" data-ssr="landing">`, and `main.tsx` hydrates it. Landing render code must
  be hydration-stable: no browser reads during render (storage, `document`, `matchMedia`); the
  server and the first client render show the anonymous first-visit state, effects adjust after.
  Only `/` is server-rendered; the other prerendered routes keep their `.seo.ts` mirrors
  The SSR bundle is single-file (`inlineDynamicImports`), so every CRM module's top-level code,
  every lazy page and not just the landing, runs in Node at prerender: a module-level
  `window`/`document`/`localStorage` access anywhere breaks the Vercel build (the
  `landing-prerender-smoke` CI job catches it)

## Reference files

See @DESIGN_SYSTEM.md for colors, typography, spacing, and component styling.
See @README.md for project overview.
