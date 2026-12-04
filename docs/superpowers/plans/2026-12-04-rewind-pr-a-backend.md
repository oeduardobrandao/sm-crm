# Mesaas Rewind, PR A (backend) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store, generate and serve the agency and client rewind snapshots (contract v1) from data we already keep, behind the `rewind_enabled` switch.

**Architecture:** One migration adds `rewinds` (service role only) and the switch. Pure modules in `_shared/rewind/` turn fetched rows into a `RewindSnapshot`; a loader in the `rewind` function fetches those rows (paginated, scoped to the workspace or client). The `rewind` function (user JWT) generates, lists, reviews and publishes; `hub-rewind` (Hub token) serves the published client rewind with hidden slides' data removed.

**Tech Stack:** Postgres (Supabase), Deno edge functions, `deno test`, psql entitlement suites.

**Spec:** `docs/superpowers/specs/2026-12-04-rewind-design.md`, contract `docs/superpowers/specs/assets/2026-12-04-rewind/rewind-snapshot.ts`.

## Global Constraints

- Only `supabase/` (plus this plan and CLAUDE.md). Never `apps/`, `packages/`, `vercel.json`.
- One migration, version above main's tail (main tail on 2026-12-04: `20261218000001`; use `20261219000001`, re-check before the PR).
- `types.ts` mirrors the contract exactly; no shape change.
- Blocks that cannot be computed are `null`, never zero-filled. `since` comes from real data horizons, never a hard-coded date.
- Generation reads the database only; never Meta, TikTok or Google.
- Year = calendar year in America/Sao_Paulo (fixed UTC-3). `data_through` = SP yesterday, capped at 31 Dec of the year. Generation opens on 1 December of the switch year (`409 rewind_not_open` before).
- `posts.total < 12` (or no posts block): generation answers `422 not_enough_data` and stores nothing.
- Every `rewind` route answers `404 {"error":"rewind_disabled"}` while `platform_settings.rewind_enabled.enabled` is not `true` (read error = off).
- CORS through `buildCorsHeaders`; generic error bodies; deploy flag `--no-verify-jwt` for both functions.

## Revision after the spec review (commit 46ca4f4d1)

Supersedes the matching lines below: no `status` column (working copy + published copy; publish copies, unpublish clears, generate never touches the published copy, `hub-rewind` serves only the published copy); "published in the year" = `published_at` in the year, no `scheduled_at` fallback; any member with client access generates, hides, publishes and unpublishes (no `entregas:editar`); publishing needs `feature_hub_portal`, generating does not; `posts` is always present; the approvals `since` is the earliest event of the workspace or client.

## Decisions taken here (source-checked)

- **Published in the year:** `workflow_posts.status = 'postado'` and `COALESCE(published_at, scheduled_at)` inside the SP year and `<= data_through`. The trigger `workflow_posts_set_published_at` (20260601000001) stamps `now()` when a row becomes `postado` without a date, and 20260601000000 backfilled older rows with `COALESCE(scheduled_at, updated_at)`, so a NULL date is now an anomaly; such rows are excluded. A hand-marked post carries the moment it was marked, not the real publish time (known, accepted).
- **Approvals `since`:** `get_workflow_analytics` is SECURITY INVOKER, reads `get_my_conta_id()` and is gated on `feature_analytics_reports`, so it cannot be called from the service role and would hide the block on plans without that feature. The rewind uses the same definition as its `horizonte.post_events_since` (min `post_status_events.created_at` of the workspace) and the same cycle pairing (open on `to_status='enviado_cliente'` with `from<>to`; close on the next event of the same post with `from_status='enviado_cliente'`, unbounded; client-closed = `source='client' OR post_approval_id IS NOT NULL`).
- **Subject start:** `since` of a block = the latest of (block's first data point, subject start), only when it is after 1 January. Subject start = earliest of `clientes.created_at` / `workspaces.created_at` and the first counted post.
- **Upsert:** RPC `rewind_upsert` (EXECUTE service_role only) with `ON CONFLICT` on a `NULLS NOT DISTINCT` unique constraint, so a published row keeps `published` and takes the new snapshot atomically.
- **Agency rewind access:** role `owner` or `admin` with an unrestricted client scope (`loadClientScope(...).all`). `portfolio` is stripped for non-owners; `team` for anyone not owner/admin (defence in depth).
- **Client rewind:** generate/review = member with client access; publish/unpublish additionally `has_permission_for(entregas, editar)` (the CRM gates post actions with `can('entregas','editar')`); generate and publish need `effective_plan_feature(conta,'feature_hub_portal')` (`403 hub_required`).
- **hub-rewind:** `200 {"rewind": null}` when nothing is published, `404 rewind_disabled` while the switch is off.

## File structure

- `supabase/migrations/20261219000001_rewind.sql` table, constraints, RPC, switch seed.
- `supabase/functions/_shared/rewind/types.ts` contract mirror plus slide ids.
- `supabase/functions/_shared/rewind/constants.ts` every threshold (persona included).
- `supabase/functions/_shared/rewind/common.ts` SP year bounds, months, ISO-week streak, median, initials, title cut, tipo mapping.
- `supabase/functions/_shared/rewind/inputs.ts` row types the compute modules take.
- `supabase/functions/_shared/rewind/blocks.ts` one pure function per block.
- `supabase/functions/_shared/rewind/persona.ts` persona rules.
- `supabase/functions/_shared/rewind/compute-cliente.ts`, `compute-workspace.ts` assemble a snapshot.
- `supabase/functions/_shared/rewind/visibility.ts` `stripForViewer`, `removeHiddenSlides`, `validHiddenSlides`.
- `supabase/functions/rewind/{index,handler,load}.ts`, `supabase/functions/hub-rewind/{index,handler}.ts`.
- Tests: `supabase/functions/__tests__/rewind-compute_test.ts`, `rewind-persona_test.ts`, `rewind-handler_test.ts`, `hub-rewind_test.ts`; `supabase/tests/entitlements/99_rewinds.sql`.
- Modify: `data-import/handler.ts` + its test list, `99_acesso_por_cliente_drift.sql` (`rewinds` in `v_exempt_no_policy`), `hub-access-structural_test.ts` (`"hub-rewind": get-only`), `supabase/config.toml` (two `verify_jwt = false`), CLAUDE.md.

## Review Focus

1. Thin client (joined in September, followers down): `followers.since` set, `posts.by_month` null before September, no zero-filled `watch`/`gbp`/`best_time`. Test in Task 2.
2. A restricted member (`atribuidos`) or an agent asks for the agency rewind by id: 404, never the snapshot. Test in Task 3.
3. A published rewind regenerated: stays `published`, takes the new snapshot. Entitlement test in Task 1.
4. Hidden slide `top_post` on a published client rewind: Hub body has no `top_post` key. Test in Task 4.
5. A workspace with more than 1000 posts or follower rows: loader pages through (`fetchAllRows`), never truncates. Test in Task 3.

---

### Task 1: Migration, cascade, drift exemption, entitlement suite

- [ ] Write `99_rewinds.sql`: RLS on, no policies, anon/authenticated have none of the seven privileges, service_role has select/insert/update/delete; `rewind_upsert` EXECUTE only service_role; uniqueness with `cliente_id` NULL; `scope='workspace'` with a cliente fails, `scope='cliente'` without fails, `published` on workspace scope fails; regenerating a published row keeps `published` and replaces the snapshot; deleting the cliente deletes its rewind; switch seeded `{"enabled": false, "year": 2026}`.
- [ ] Write the migration. `rewind_upsert(p_conta uuid, p_scope text, p_cliente bigint, p_year int, p_snapshot jsonb, p_user uuid) returns rewinds`.
- [ ] Add `rewinds` to `CLIENTE_CASCADE_CHILDREN` (scope `conta_id`) in the handler and the test list; add `rewinds` to `v_exempt_no_policy` with a comment.
- [ ] Run `deno test` for data-import; run the SQL suite if a local DB is available.
- [ ] Commit.

### Task 2: Shared rewind modules (pure) + tests

Interfaces produced:
- `computeClienteSnapshot(input: ClienteInput): RewindSnapshot`
- `computeWorkspaceSnapshot(input: WorkspaceInput): RewindSnapshot`
- `clientePersona(stats)`, `workspacePersona(stats)` -> `{id, traits} | null`
- `stripForViewer(snapshot, role)`, `removeHiddenSlides(snapshot, hidden)`, `validHiddenSlides(scope, raw): string[] | null`

- [ ] Tests over synthetic rows: post counting (status, NULL date excluded, year edges in SP), by_month null before since, week streak, followers start/end/pct/best_month and negative growth, views with TikTok only for videos posted in the year, top_post multiple_of_avg, best_time null under 20 posts, gbp null without rows, approvals cycle pairing and first-pass, persona order and each threshold, thin client shape, workspace team/portfolio/clients_growth, hidden-slide removal and role stripping.
- [ ] Implement; run `deno test supabase/functions/__tests__/rewind-*`.
- [ ] Commit.

### Task 3: `rewind` edge function + handler tests

Routes: `GET /`, `POST /generate`, `GET /:id`, `PATCH /:id`, `POST /:id/publish`, `POST /:id/unpublish`. Deps injected: `createDb`, `buildCorsHeaders`, `now`, `loadClientScope`, `loadInputs`, `rateLimit`.

- [ ] Tests: switch off -> 404 on every route (before auth); no JWT 401; non-member 403; agent / admin-atribuidos cannot list, generate or read a workspace rewind; admin reads it without `portfolio`; owner reads it whole; client outside scope -> 404; `not_enough_data` stores nothing; generate before 1 Dec -> 409; publish needs `entregas:editar` and the hub feature; publish on workspace scope -> 400; PATCH rejects unknown slide ids.
- [ ] Implement; `deno check`; run tests.
- [ ] Commit.

### Task 4: `hub-rewind` + structural test

- [ ] Tests: non-GET 405; access denied passes through `hubAccessDenied`; switch off 404; nothing published `{rewind:null}`; published with hidden `top_post` has no `top_post`; the query pins `scope='cliente'`, the token's client and the switch year.
- [ ] Implement (GET only, no writes); add to `SHAPES` as `get-only`; config.toml entries.
- [ ] Commit.

### Task 5: Reels watch time (optional, last)

Meta's media insights reference (read 2026-12-04, v27.0) lists `ig_reels_video_view_total_time` and `ig_reels_avg_watch_time` for REELS, lifetime, stored up to 2 years, on graph.instagram.com with `instagram_business_manage_insights`. It does not state the unit. Without the unit the minutes cannot be computed honestly, so this task is skipped unless the unit can be confirmed against a live response; the `watch` block uses YouTube only.

### Task 6: Checks, docs, PR

- [ ] `npm run check:functions`, `npm run test:functions`, `npm run test`, `npm run lint`, `npm run format:check`.
- [ ] CLAUDE.md entry (deploy order, switch, rollback). Re-check the migration version against `origin/main`. Open the PR.
