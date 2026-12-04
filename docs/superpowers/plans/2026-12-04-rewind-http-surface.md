# Rewind backend (PR A): HTTP surface for PR B

Rewind backend (PR A), 2026-12-04. The snapshot shape is the contract, unchanged.
This note covers what the contract does not: routes, envelopes, status codes, persona trait keys.

## `rewind` (CRM, `Authorization: Bearer <user JWT>`)

Base: `${SUPABASE_URL}/functions/v1/rewind`. Workspace = `profiles.active_workspace_id` (must have a `workspace_members` row).
Every route: rewind off for the caller's workspace -> `404 {"error":"rewind_disabled"}`. On = released (`enabled: true`) or the workspace is in `pilot_contas`. While not released, a missing JWT or a non-member also gets `rewind_disabled` (not 401/403). The CRM decides whether to show entry points from `GET /` (200 = on for this workspace).

| Route | Body | 200 response |
|---|---|---|
| `GET /` | | `{"year":2026,"rewinds":[RewindSummary]}` |
| `POST /generate` | `{"scope":"workspace"}` or `{"scope":"cliente","cliente_id":123}` | `{"rewind":RewindDetail}` |
| `GET /:id` | | `{"rewind":RewindDetail}` |
| `PATCH /:id` | `{"hidden_slides":["top_post"]}` | `{"rewind":RewindDetail}` |
| `POST /:id/publish` | | `{"rewind":RewindDetail}` |
| `POST /:id/unpublish` | | `{"rewind":RewindDetail}` |

```ts
type RewindSummary = { id: string; scope: 'workspace'|'cliente'; cliente_id: number|null;
  cliente_nome: string|null; year: number;
  hidden_slides: string[];          // working copy
  generated_at: string;
  published: boolean;               // a published copy exists (published_at not null)
  published_at: string|null };
type RewindDetail = RewindSummary & {
  has_unpublished_changes: boolean; // published, and the working snapshot or hidden slides differ from it
  hub_link_active: boolean|null;    // client rewind: client has an active Hub link; null for the agency rewind
  snapshot: RewindSnapshot;         // working copy, role-stripped
};
```

`GET /` lists only the switch year, and only what the caller may see: the workspace row for owner/admin with
unrestricted client scope; client rows the caller can access.

Errors (body always `{"error": "<code>"}`):
- 401 `unauthorized`, 403 `forbidden` (not a member, agency rewind for agent/restricted admin)
- 403 `hub_required` (publish on a plan without `feature_hub_portal`; generate and review work without it)
- 404 `not_found` (unknown id, or a row the caller may not see), 404 `rewind_disabled`
- 400 `invalid_request` (bad scope, cliente_id, hidden_slides with an id not in that scope's slide list), 400 `invalid_scope` (publish/unpublish on a workspace rewind)
- 409 `rewind_not_open` (before 1 December of the switch year, São Paulo)
- 422 `not_enough_data` (fewer than 12 posts published in the year; nothing stored)
- 429 `rate_limited` (generate: 20 per 10 minutes per user)
- 500 `internal`

Role stripping in the returned snapshot: `portfolio` only for owner; `team` only for owner/admin. A client snapshot never has either.

Two copies per row. Generate and PATCH write the working copy only; `publish` copies the working snapshot and hidden slides
into the published copy; `unpublish` clears it. The client only ever sees the published copy. Any member with access to the
client (any role) may generate, hide, publish and unpublish a client rewind (decision 6).

## `hub-rewind` (Hub, same headers as every hub-* call via `hubHeaders()`)

`GET ${SUPABASE_URL}/functions/v1/hub-rewind?token=<hub token>`
- off for the token's workspace (not released and not a pilot): `404 {"error":"rewind_disabled"}`
- nothing published for this client in the switch year: `200 {"rewind": null}`
- published: `200 {"rewind": {"id","year","published_at","hidden_slides":[...],"snapshot":RewindSnapshot}}`, all from the published
  copy; the data blocks of its hidden slides are removed server-side, and `hidden_slides` is returned too so the player can skip a
  slide whose block is shared.
- access refusals: the usual `resolveHubAccess` answers (401 login_required etc.).

Hidden slide -> removed block (cliente): posts->posts, followers->followers, views->views, watch->watch, top_post->top_post,
engagement->engagement, gbp->gbp, best_time->best_time, approvals->approvals, persona->persona. intro and summary remove nothing.
(Workspace, CRM only: formats removes nothing, since posts still feeds other slides; clients_growth, team, portfolio as named.)

## Persona traits (`persona.traits[].key`)

Cliente: first trait is the rule that matched: `saves_per_like` | `comments_per_like` | `shares_per_like` (ratio, 3 decimals) or `week_streak`;
then `top_tipo` (PostTipo string) when posts exist, then `week_streak` (if not already first).
Workspace: `video_share_pct` (reels %, integer) | `carrossel_share_pct` | `approval_median_minutes` | `week_streak` first; then `week_streak`
and `approval_median_minutes` when known (no duplicates).

## Fixture mismatch to know about

`cliente-thin.json` has persona `constante` with `week_streak` 6, but the spec rule is streak >= 8. The backend follows the spec:
that thin client would get `persona: null`. Don't assert the thin persona in frontend tests as a backend truth.

## Other notes

- `top_post.thumbnail_url` is null when the stored URL is Instagram's expiring CDN (only our cached copy is sent).
- `watch.sources` is `['youtube']` only: Reels watch time is not stored (Meta's doc gives no unit for the metric).
- `views.avg_per_post` and `top_post.multiple_of_avg` divide by the number of Instagram + TikTok media of the year with views, not by `posts.total`.
