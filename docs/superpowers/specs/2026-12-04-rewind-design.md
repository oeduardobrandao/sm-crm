# Mesaas Rewind: year in review for agencies and clients

Date: 2026-12-04. Status: approved by the owner from the prototype.

- Prototype (approved look and screens): https://claude.ai/artifact/DTQMkbqWw4RJ9Ty9P89Cm8
- Prototype sources: `assets/2026-12-04-rewind/prototype/` (`template.html` is the player, `ws.js` and `cl.js` the sample slides)
- Data contract: `assets/2026-12-04-rewind/rewind-snapshot.ts`
- Fixtures: `assets/2026-12-04-rewind/fixtures/` (`workspace.json`, `cliente.json`, `cliente-thin.json`)

## Intent

A tap-through "year in review" in the story format, a homage to the format Spotify pioneered, in two versions:

1. **Agency rewind** (workspace level): what the team put on air for all clients. Seen inside the CRM.
2. **Client rewind** (client level): the client's own year. The agency generates and reviews it, then sends it to the client, who opens it in the Hub and can post the final card.

Why: a December moment that makes the agency's work visible to its clients (retention for the agency) and puts a Mesaas-made artefact in front of the client's audience (reach for Mesaas, kept subtle).

## Goals, non-goals, anti-goals

Goals

- Both rewinds play from a stored snapshot; the screens and look match the prototype.
- Every number comes from data we store. A screen without data, or with an unflattering number, is skipped.
- The client can save or share the final card as an image, including inside the Mesaas Hub iOS app.
- Ship in time for December 2026: screens are ordered by data readiness and late ones can drop (see Phasing).

Non-goals (v1)

- No public, no-login share page. The client opens the rewind in the Hub; what leaves is an image.
- No push notification or e-mail for "your rewind is ready". The agency shares the Hub link as it does today.
- No auto-advance, no sound, no video export.
- No peer comparison lines ("more than 9 in 10 profiles"): the peer benchmark switch is off pending its poisoning guard.
- No new plan flag.

Anti-goals

- Mesaas branding as the focus. At most one "feito com mesaas" watermark per screen, single tone, low opacity, no logo.
- A copy of Spotify's assets, name or layouts. The feature is called "Rewind"; never "Wrapped" or "Retrospectiva".
- Client names, revenue, team stats or anything internal in something a client or the public can see.
- Invented or estimated numbers.

## Decisions made without asking (owner can overturn)

| #   | Call                                                                                                                                                                                                                                                                                                                                                     | Reason                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Year = calendar year in America/Sao_Paulo. Generation opens on 1 December; `data_through` is the day before generation.                                                                                                                                                                                                                                  | Matches how the agency thinks about the year.                                                        |
| 2   | Stored snapshot (`rewinds` table), regenerated on demand, never computed on view.                                                                                                                                                                                                                                                                        | Same model as `report_documents`; the Hub must not run heavy queries.                                |
| 3   | Available on every plan. The client rewind reaches the client through the Hub, so it needs `feature_hub_portal` and an active Hub link. A workspace that cannot issue one (for example `max_hub_tokens = 0`) can still generate and review; the review screen says the client has no active Hub link and points to the Acesso tab. No limit is bypassed. | It is a retention moment, not a paid feature.                                                        |
| 4   | Kill switch `platform_settings.rewind_enabled` (`{enabled, year, pilot_contas?}`), read on every call; `pilot_contas` turns it on for listed workspaces before release (see Rollout).                                                                                                                                                                    | Seasonal feature; instant rollback.                                                                  |
| 5   | Agency rewind: owner and admins only. `team` screen for both; `portfolio` screen owner only. A member with `client_scope = 'atribuidos'` never sees it.                                                                                                                                                                                                  | It aggregates every client.                                                                          |
| 6   | Client rewind: any member who can access the client (`can_access_cliente`, any role including `agent`) can generate, hide screens, publish and unpublish. There is no separate publish permission.                                                                                                                                                       | Sending a post to the client works the same way today: it is governed by client access, not by role. |
| 7   | The agency can hide screens per rewind before publishing (`hidden_slides`).                                                                                                                                                                                                                                                                              | Lets a human veto a number the rules did not catch.                                                  |
| 8   | Client rewind accent comes from `workspaces.brand_color` (the Hub's whitelabel colour) with the prototype palette as fallback.                                                                                                                                                                                                                           | The client rewind is the agency's artefact.                                                          |
| 9   | Share image is drawn on a `<canvas>` (1080x1920), not captured from the DOM. No new dependency.                                                                                                                                                                                                                                                          | Blur, blend and grain do not survive DOM capture in iOS WebKit.                                      |
| 10  | Display font Unbounded 800, self-hosted through `@fontsource/unbounded`, loaded only by the rewind chunk.                                                                                                                                                                                                                                                | No Google Fonts request from the CRM; the font must be loaded before the canvas draws.               |
| 11  | Copy in pt and en through `packages/i18n` (namespace `rewind`), following the workspace language.                                                                                                                                                                                                                                                        | Workspace language rule.                                                                             |
| 12  | Reels watch time is a best-effort addition. If Meta's API does not give it, or it is not in by the deadline, the `watch` screen uses YouTube only or is skipped.                                                                                                                                                                                         | Not stored today.                                                                                    |

## What we store today (and what we do not)

This comes from a codebase survey on 2026-12-04. The builder must re-check each source before relying on it.

- **Posts:** `workflow_posts` (`tipo`, `status`, `published_at`, `scheduled_at`, `cliente_id`, `responsavel_id`). "Published in the year" = `status = 'postado'` and `published_at` inside the year. The `workflow_posts_set_published_at` trigger (migration `20260601000001`) fills `published_at` whenever a post becomes `postado`, so a NULL there is a corrupt row: exclude it. Never fall back to `scheduled_at`.
- **Followers:** `instagram_follower_history`, one row per account per day (`date` is text), full year.
- **Views, likes, saves, shares, comments:** lifetime totals on `instagram_posts` (the `impressions` column holds Graph `views`). The sync only refreshes the latest 50 media, so older posts carry their last synced totals. The spec accepts this.
- **Yearly unique reach does not exist** (Meta keeps 90 days). Use summed views, and call them "visualizações", never "contas alcançadas".
- **Reels watch time is not stored.** `_shared/instagram-metrics.ts` fetches only `reach,views,saved,shares`. See PR A.
- **YouTube:** `youtube_channel_daily.estimated_minutes_watched`, 365-day backfill on connect.
- **Google Meu Negócio:** `gbp_metrics_daily` (calls, direction requests), `gbp_rating_daily`, `gbp_reviews`; a year is available. Purged 30 days after disconnect.
- **TikTok:** lifetime views per video in `tiktok_posts`; daily per-video history only since 2026-11-03. Add TikTok views to `views.total` only for videos posted in the year.
- **Approvals:** `post_approvals` (since April 2026) for counts and hour of day. Turnaround and first-pass rate need `post_status_events`, which starts mid-2026. `get_workflow_analytics` cannot be called from the service role (it is `SECURITY INVOKER`, reads the workspace from `get_my_conta_id()` and requires `feature_analytics_reports`), so compute the same pairing (enviado_cliente to the next transition) directly, pinned to the workspace, and take `since` from the earliest event found for that workspace or client, never a hard-coded date.
- **Team:** posts worked on. A counted post credits its `workflow_posts.responsavel_id` and every member who is `responsavel_id` of at least one step of its workflow (`workflow_etapas.workflow_id = workflow_posts.workflow_id`, tenant-filtered through `workflows.conta_id`), each member at most once per post; totals overlap across members by design. A post outside any workflow credits its responsavel only, and only members of the workspace count. (Counting the post's responsavel alone undercounted: in production few posts carry it, the work is recorded on the steps.) On-time from `tarefas.concluida_em` against `data_limite`.
- **Clients:** `clientes.created_at`, `status`. No status history, so "new in year" is by `created_at`.
- **Best time:** the existing `best-times.ts` is a 90-day grid. For the rewind compute weekday x hour over the year's `instagram_posts` (`posted_at`, reach) and require at least 20 posts.

## Screens

Slide ids and order are in `rewind-snapshot.ts` (`WORKSPACE_SLIDES`, `CLIENTE_SLIDES`). The prototype is the reference for layout and tone; its copy is the starting copy.

Skip rules (frontend, from the snapshot; the backend sends `null` when it cannot compute a block):

- Block absent or null: skip.
- `followers.gained <= 0`: skip `followers`. `clients_growth` drops rows with `pct <= 0` and is skipped under 3 rows.
- `posts` is always computed and never null. `posts.total < 12`: no rewind at all for that subject (generation answers 422 `not_enough_data` and stores nothing). A query failure is a 500, never a rewind without posts.
- `top_post.views` under 2x the average: skip `top_post`.
- `approvals.approved < 10`: skip `approvals`.
- `team` with a single member: skip.
- `persona` null: skip. `summary` shows up to 6 stats from the screens that survived; under 3 stats, skip `summary` and end on the last surviving screen.
- A slide id in `hidden_slides`: skip.
- `since` present: the screen adds the line "desde <mês>".

Persona (deterministic, computed in the backend):

- Client: `educador` when saves per like >= 0.12, `conversador` when comments per like >= 0.05, `viral` when shares per like >= 0.10, else `constante` when the week streak >= 8. First match in that order; none: null.
- Workspace: `maquina_de_reels` (reels >= 40% of posts), `carrossel_lovers` (carrossel >= 40%), `aprovacao_relampago` (median approval <= 120 min), `ritmo_constante` (week streak >= 40). First match; none: null.
- Thresholds are a starting point; keep them in one constants module.

Audience per screen

- Agency rewind, in-app: all screens (subject to decision 5).
- Share: every screen of every rewind can be shared from the header menu, including the agency's `clients_growth`, `top_post`, `team` and `portfolio` (owner decision, 2026-12-04; it replaces the earlier rule that only the summary was exportable and never named a client). The shared summary carries the same stats as the screen.
- Each screen auto-advances after 7 s in full screen (hold, the share sheet, a hidden tab or the pause button pause it; off inline, on the last screen and under reduced motion).
- Client rewind: every screen is client-safe by construction; never add agency-internal data to the `cliente` snapshot.

## Look (what the code must implement, beyond copying the prototype)

- Dark tinted grounds, blurred neon rings top and bottom, a drifting orb and band, grain. Wide heavy display type with a soft glow. Iridescent "foil" cards for the top post and the summary.
- Everything respects the 28px side margins. Nothing with a percentage width may also carry a side margin (the ranking-bar bug fixed in the prototype).
- Big numbers scale with their length so they never wrap or clip.
- One watermark per screen, bottom centre, lowercase "feito com mesaas", text only, around 55% opacity. The summary card credits the agency ("Preparado por <agência>") on the client rewind and carries no credit on the agency rewind.
- All motion stops under `prefers-reduced-motion`.
- Navigation: tap right or left half, arrow keys on desktop, a close button to leave. Real `<button>`s, visible focus, `aria-label`s.
- The prototype's hand-drawn buttons are placeholders: use the app's own button primitives where a standard control is needed.

## Architecture

Two PRs with disjoint trees, built in parallel against the contract.

### PR A: backend (owns everything under `supabase/`, and is the only one adding migrations)

- **Migration** (one file, version above main's tail at PR time):
  - `rewinds`: `id`, `conta_id`, `scope` (`workspace` | `cliente`), `cliente_id` (null for workspace), `year`, `data_snapshot jsonb`, `hidden_slides text[]`, `generated_at`, `generated_by`, and the published copy: `published_snapshot jsonb`, `published_hidden_slides text[]`, `published_at`, `published_by` (all null while unpublished). "Published" means `published_at is not null`.
  - Unique on (`conta_id`, `scope`, `cliente_id`, `year`) with `NULLS NOT DISTINCT`. A CHECK ties scope to `cliente_id` (`workspace` means null, `cliente` means not null). Composite foreign key (`cliente_id`, `conta_id`) to `clientes (id, conta_id)` (`clientes_id_conta_uq` exists), so a row can never hold another workspace's client.
  - Service role only: `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (name the roles). The CRM reads and writes through the edge function, never directly.
  - `cliente_id` cascades on client delete. Add the table to `CLIENTE_CASCADE_CHILDREN` in `data-import`, and give it the treatment the acesso-por-cliente drift suite (`99_acesso_por_cliente_drift.sql`) demands (predicate or commented exemption).
  - `platform_settings.rewind_enabled` seeded as `{"enabled": false, "year": 2026}`.
  - New nullable columns on `instagram_posts` for Reels watch time, only if Meta's docs confirm the metric.
- **`_shared/rewind/`**: `types.ts` (mirror of the contract), `compute-workspace.ts`, `compute-cliente.ts`, `persona.ts`: pure functions over fetched rows, unit-tested. Generation reads the database only; it never calls Meta, TikTok or Google.
- **`rewind` edge function** (verifies the user JWT itself; deployed with `--no-verify-jwt`), CORS through `buildCorsHeaders`, generic error bodies:
  - `GET /` lists the workspace's rewinds and their status, filtered by client access.
  - `POST /generate` `{scope, cliente_id?}`: checks membership, role (decision 5) and client access, computes, and writes the working copy (`data_snapshot`, and resets nothing else). It never touches the published copy: what the client sees changes only on publish.
  - `GET /:id`: the working snapshot plus `hidden_slides`, whether a published copy exists, and whether it differs from the working copy (so the review screen can say "há alterações não enviadas"). The `team` and `portfolio` blocks are stripped server-side for roles that may not see them.
  - `PATCH /:id` `{hidden_slides}` (working copy); `POST /:id/publish` copies the working snapshot and hidden slides into the published columns; `POST /:id/unpublish` clears them (client scope only).
  - Every route answers 404 `rewind_disabled` while the switch is off.
- **`hub-rewind` edge function** (`--no-verify-jwt`): `GET` only, through `resolveHubAccess`, returns the published copy for the token's client, with the data of hidden slides removed. It reads the same kill switch: while it is off it answers 404 `rewind_disabled`, so a published rewind is not reachable through an existing Hub link and the Início card (which fails closed on any non-200) disappears. Add it to `hub-access-structural_test.ts`.
- **Reels watch time:** take the metric names, and whether they are lifetime values that can be fetched for older Reels, from Meta's current Instagram media insights documentation, not from memory. If confirmed: fetch them for Reels in the existing sync (tolerating a refusal, as `fetchCore` does for shares) and add a bounded backfill for the year's Reels to `instagram-sync-cron`. The rest of PR A must not depend on this.
- **Tests:** Deno unit tests for the compute modules (the three fixtures show the expected shapes, including the thin case); an entitlement SQL suite for the `rewinds` grants and access rules; `check:functions` clean.

### PR B: frontend (owns `apps/`, `packages/`, `vercel.json`)

Phase 1, the player:

- **`packages/rewind`**: `RewindPlayer` (props: `snapshot`, `hiddenSlides`, `viewer` = `owner` | `admin` | `member` | `client`, `lang`, `onClose`, `onShare`); slide builders that turn a snapshot into the ordered slide list (skip rules above); the art layer; formatting and comparison lines; the canvas share-card renderer; types copied from the contract.
- No module-scope `window`, `document` or storage access (the landing prerender runs every CRM module in Node). No router dependency. The package's CSS is imported only from the lazy pages.
- Tests: slide building for the three fixtures (the thin one must skip `followers`, `watch`, `gbp` and `best_time`), number sizing, pt/en key parity.

Phase 2, wiring (same session and branch):

- **CRM**
  - Routes `/rewind` (agency) and `/rewind/cliente/:id` (review a client's rewind), lazy, behind `ProtectedRoute`. Add `rewind` to the named list in `vercel.json` and to `APP_ROUTE_PREFIXES`.
  - Entry points: a dismissible dashboard card while the switch is on; a "Rewind 2026" action on the client page.
  - Review screen for the client rewind: play it, toggle screens off, "Enviar ao cliente" (publish; "Enviar alterações" when a published copy exists and differs), "Recolher" (unpublish), copy the Hub link, and the no-active-Hub-link notice from decision 3.
  - Works in the phone shell and on desktop; the player is a full-screen takeover at 9:16, centred on desktop.
  - Store functions call the `rewind` edge function, wrapped in TanStack Query. Until PR A is deployed, develop against the fixtures behind the same function signatures.
- **Hub**
  - Child route `rewind` under `/:workspace/hub/:token`, in web and app mode, and a card on the Início while a published rewind exists.
  - The app-mode guards must pass: `appNativeRoutes`, `noWebLayoutInApp`, `appChunkBoundary`, `fetchAllowlist`. In the app shell, saving the image goes only through `saveFiles` (`app/saveFile.ts`); on the web, `navigator.share` with files where available, else a download.
  - Requests go through the existing `hubHeaders()`; no new session code. Staff ("Ver como cliente") can view.
- **Share card:** canvas 1080x1920, drawn from the screen on display, after `document.fonts.load` resolves for the display font. Acceptance: the image saves correctly from iOS Safari and from the Mesaas Hub app. The session checks what it can in the browser pane and states plainly what only a device can confirm.

## Rollout

Order: migration → `rewind` and `hub-rewind` (both `--no-verify-jwt`), plus `data-import` (cascade list) and `instagram-sync-cron` if the watch-time change is in → merge PR B (frontend, switch still off) → pilot on one workspace → release (`enabled: true`).

**Pilot before release.** The switch value takes an optional `pilot_contas` (workspace UUIDs): `{"enabled": false, "year": 2026, "pilot_contas": ["<conta uuid>"]}`. Rewind is on for a workspace when `enabled` is `true` or its id is in the list; anywhere else it behaves exactly as off (the same 404 `rewind_disabled`, also for auth and membership failures while not released, so nothing hints that a pilot exists). A missing or malformed list, or an entry that is not a UUID, is ignored. `rewind` and `hub-rewind` share one gate (`_shared/rewind/gate.ts`), and the CRM entry points read `GET /` of `rewind`, so a workspace outside the pilot sees nothing. Read per request: changing the list needs no deploy.

- Add a workspace: `update platform_settings set value = jsonb_set(value, '{pilot_contas}', coalesce(value->'pilot_contas', '[]'::jsonb) || to_jsonb('<conta uuid>'::text)) where key = 'rewind_enabled';`
- Release: `update platform_settings set value = jsonb_set(value, '{enabled}', 'true') where key = 'rewind_enabled';` (the list may stay; it is ignored while released).
  Functions before the migration: both answer 500. Frontend before the functions: the card queries fail closed (no card).
  Rollback: switch off (every route answers `rewind_disabled`, the cards disappear), then frontend, then functions. The table can stay.
  Neither session deploys, pushes migrations or merges: each stops at an open PR.

## Phasing for the December deadline

1. Must ship: posts, formats, followers, views, top post, engagement, approvals, persona, summary, share card, client publish flow.
2. Ship if ready: best time, GBP, team, portfolio, clients growth, YouTube minutes.
3. May slip to a follow-up: Reels watch time.

## Left to the builder

- Exact SQL for each block, indexes if a query is slow, and batching for workspaces with many clients.
- The precise role check behind decision 5.
- Final copy in pt and en (no em dashes, sentence case, no emoji), including the comparison lines ("81 dias seguidos").
- Canvas art for the share card (a simplified version of the screen art is fine).
- Whether the Hub Início card needs a native variant in app mode or one shared component passes the guards.
