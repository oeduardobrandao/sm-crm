# Post Express: TikTok — Design

## Intent

Post Express (`/post-express`, `apps/crm/src/pages/post-express/`) is the one-page "pick a client,
drop media, write a caption, send" flow. Today it only publishes to Instagram. Agencies also manage
TikTok for many clients and want the same speed there: one Express post that goes to Instagram,
TikTok, or both at once.

## Goals

- In Post Express, choose the destinations of the post: Instagram, TikTok, or both (at least one).
- "Publicar agora" publishes to every chosen destination; "Enviar para aprovação" sends one post that
  goes to every chosen destination once the client approves.
- TikTok goes through the same audit-mandated UI the post editor uses (creator info, privacy level
  with no default, interaction toggles, commercial-content disclosure, posting declaration).
- Clients with only a TikTok account become eligible for Express.
- Both shells: desktop (classic + Vidro) and phone (`ExpressPostPhone`).

## Non-goals

- Per-network captions. One caption for both; TikTok uses it through the publisher's existing
  fallback (`tiktok_caption ?? ig_caption`). Per-network captions can come later.
- Scheduling for a future date (Express stays "now" or "approval").
- Other destinations (YouTube, GMN, Geral).
- A TikTok-styled preview frame.

## Anti-goals

- Never publish to TikTok without the audit-mandated choices made by the user on this page (no
  default privacy level, declaration visible next to the action). Failing the TikTok audit rules is
  worse than not shipping.
- Never leave a post silently stuck: a partial failure (Instagram out, TikTok failed) must say which
  side failed and leave the post retryable from Entregas, as `ScheduleButton` already does.
- No regression for Instagram-only users: a client with only Instagram sees the page as today
  apart from the destination row.

## How it works today (relevant parts)

- The page creates an avulso draft with `createAvulsoPost({ is_express: true })`. DB triggers
  (`post_seed_targets`, `post_targets_seed`, migration `20261010100002`) seed Express posts with
  exactly `{instagram}` in `post_targets`, and `workflow_posts_platform_to_targets` (a2, latest copy in
  `20261014000001`) ignores legacy `platform` writes on Express posts.
- **Inserting or deleting `post_targets` rows directly is not blocked for Express posts.**
  `addPostDestination` / `removePostDestination` (`apps/crm/src/store/postTargets.ts`) insert/delete
  the row and `post_targets_sync_platform` re-derives `workflow_posts.platform` under the
  `app.post_targets_sync` GUC, which skips a2. So no migration is needed to give an Express post a
  TikTok destination.
- Publishing now: `publishInstagramPostNow` (instagram-publish) and `publishTikTokPostNow`
  (tiktok-publish `publish-now`, accepts `aprovado_cliente` or `agendado`, requires
  `feature_post_scheduling` AND `feature_tiktok`, validates with `validateForTikTokScheduling`,
  refuses when `platform` is not `tiktok`/`both`). `ScheduleButton` already sequences both for
  `platform === 'both'` and handles per-side failure and retry.
- TikTok UI: `TikTokSettingsPanel` (needs `clientId`, a post shape with `id, tipo, tiktok_settings,
  tiktok_caption, tiktok_title, ig_caption, platform`, an `onFieldChange` writer, `media`,
  `onReadinessChange`, `hideCaption`, `layout`) and `TikTokPostingDeclaration`. Media rules mirror
  the server in `tiktokComposerRules.ts` (`tiktokMediaIssues`, `tiktokCarouselMax`).
- Approval mode: hub-approve's auto-publish (`auto_publish_on_approval`) runs only the Instagram
  `validateForScheduling` (with `skipDateCheck` for Express) and, if it passes, moves the post to
  `agendado` with `scheduled_at = now` for Express. The Instagram and TikTok crons then publish each
  pending destination.
- The post editor hides destination controls for Express posts (`destinationToggleOptions` returns
  `[]` when `isExpress`; `PlatformSelector` returns null).

## Approaches considered

- **A. Reuse the post editor's pieces (picked).** Destination toggles in Express, the existing
  `TikTokSettingsPanel` when TikTok is on, one shared caption, the same two-call publish sequence as
  `ScheduleButton`, no new endpoints. Fastest form, reuses audited code.
- B. A plus per-network caption tabs. More flexible (TikTok photo captions go to 4,000 characters,
  different hashtags), but a longer form on a page whose point is speed. Deferred.
- C. A new server endpoint that publishes everywhere in one request. Cleaner partial-failure model
  but duplicates `instagram-publish`/`tiktok-publish` logic for little gain.

## Design

### Page

1. **Destinations row** (new, right under Formato): two toggle chips, Instagram and TikTok.
   - Shown only for chips that apply: TikTok only with `feature_tiktok` (fail closed until
     `useWorkspaceLimits` resolves, as the approval gate already does) and an active TikTok account
     on the selected client; Instagram only when the client has an Instagram account.
   - Stories: TikTok chip disabled with the existing `entregas:destinationToggle.storiesTikTok`
     reason; switching Formato to Stories turns TikTok off (and Instagram on) automatically. For a
     client with no Instagram account the Stories format option is disabled with a reason ("Stories
     só no Instagram"), my call.
   - The last remaining chip can't be turned off.
   - Default on client pick (my call): Instagram on if the client has Instagram, otherwise TikTok.
     This keeps today's behavior for every existing user.
   - Toggling writes through `addPostDestination` / `removePostDestination` on the draft. The page
     keeps a local destination list for rendering and reconciles from `getPostTargets` on error.
2. **Client picker**: eligible = clients with an Instagram account OR an active TikTok account.
   Account header shows each connected network (IG `@username`, TikTok nickname from creator info).
   Account warnings per selected destination (IG: existing revoked/expired/permission checks; TikTok:
   creator info `can_post === false` / token issues, as the panel already reports).
3. **Media**: unchanged gallery. With TikTok on, the detected-type chip stays, and TikTok media
   problems from `tiktokMediaIssues` show under the gallery and block sending. Carousel max follows
   `tiktokCarouselMax(platform)` when TikTok is on.
4. **Caption**: unchanged single textarea (`ig_caption`). When TikTok is the only destination the
   label still reads "Legenda" and the value is saved to `ig_caption` (the publisher falls back).
   Caption is required whenever a non-Stories post is sent, as today.
5. **TikTok settings** (new step/section, only when TikTok is on): `TikTokSettingsPanel` with
   `hideCaption`, `layout="phone"` on the phone shell, `onFieldChange` writing straight to the draft
   via `updateWorkflowPost`. Its readiness (`complete`, `reason`) gates the send button and feeds the
   readiness line. `TikTokPostingDeclaration` sits next to the send action (toolbar/button area and
   the confirm dialog), as in `ScheduleButton`.
6. **Preview**: the Instagram preview when Instagram is on; hidden when TikTok is the only
   destination (non-goal: TikTok frame).
7. **Send button**: `canPublish` also requires: at least one destination, every chosen destination's
   account OK, TikTok readiness complete when TikTok is on.

### Publish now

Same order as `ScheduleButton`'s `'both'` branch, with one fix (my call, client-only, after the
builder check):

1. `updateWorkflowPost(postId, { status: 'aprovado_cliente', ig_caption, tipo, scheduled_at: now })`.
   **Stamping `scheduled_at` is what makes a refused TikTok side recoverable.** Instagram's immediate
   success never writes `scheduled_at`, the recompute leaves the post `agendado` with the TikTok
   destination `pendente`, and the TikTok cron only claims `scheduled_at <= now()`
   (`20261014000003_tiktok_target_claim.sql:64-66`). With the date stamped, a TikTok `publish-now`
   that refuses before its claim (403, 422, 500, network) is picked up by the cron on its next run,
   and a real failure there lands in `falha_publicacao` with TikTok failed, which the editor can retry.
2. Instagram on → `publishInstagramPostNow`. If it refuses at validation (422, post still
   `aprovado_cliente`), stop: nothing was sent, TikTok is not attempted, the page keeps its state and
   shows the error. If Instagram fails at publish time the post goes to `falha_publicacao` and TikTok
   is not attempted either (its `publish-now` would refuse); toast names Instagram, "Ver em Entregas".
3. TikTok on (and Instagram sent or off) → `publishTikTokPostNow`. A `target_publishing` refusal
   means the cron already claimed it: treat as "on its way", not a failure. Any other refusal after
   Instagram went out: info toast "Instagram publicado; o TikTok sai em instantes" style copy, the
   cron retries per step 1; page resets.
4. All OK → published toast; page resets.

**Progress (approved in the mockups, `Confirm` board):** while publishing, the confirm dialog shows one
row per chosen destination: network icon, name, a thin progress bar and a status word ("Aguardando",
"Publicando", "Publicado", "Na fila" for the cron-retry case, "Falhou"). The bars are indeterminate,
because neither publish call reports progress. A row switches to its final state when its call settles.
The dialog cannot be closed while a call is in flight. It closes itself on step 4; in the partial cases
it shows the final rows next to the toast. The phone shell shows the same rows in its confirm sheet.
Approved mockups (owner-only link): https://claude.ai/artifact/GJNhQ3AqLfWTK36fZcBVQW, boards `Main`,
`Phone`, `Confirm` and `ClientRedes`.

The shared helper between Express and `ScheduleButton` stays the builder's call. `ScheduleButton`'s
own `'both'` publish-now has the same latent gap when the post has no `scheduled_at`; fixing it there
is out of scope here (follow-up).

### Approval mode

Client side: unchanged apart from the destinations being saved on the draft before
`enviado_cliente`, and the approval copy (`posts.json` `approval.note`, `approval.confirmDescription`)
made network-neutral ("Nada será publicado agora...").

Auto-publish only happens when the client has `clientes.auto_publish_on_approval` on (unchanged).
**Decided: the switch moves out of the Instagram section** (see "Client page" below) so TikTok-only
clients can turn it on.

hub-approve auto-publish validates **each destination the post has**: Instagram via
`validateForScheduling`, TikTok via `validateForTikTokScheduling` (`skipDateCheck` for Express, as
Instagram already does), skipping the Instagram check when the post has no Instagram destination.
It schedules (`agendado`; `scheduled_at = now` for Express) only when every check passes. The TikTok
side also needs `feature_tiktok` + `feature_post_scheduling` on the post's workspace; failing either,
the approval stands and nothing is scheduled (today's "silently skipped" behavior).

This applies to **all posts, not only Express** (my call, follows from moving the switch): once the
switch reads as network-neutral, a regular TikTok-only post with the switch on must auto-schedule
too, or the switch lies. Side effect worth knowing: a regular `both` post whose TikTok settings are
incomplete stops auto-scheduling on approval (today Instagram is scheduled and TikTok fails later in
the cron). The `autoScheduleNudge` / `AutoScheduleBatchDialog` / `useWorkflowStageCommands` gates
that read the switch on the CRM side keep working unchanged; builder checks whether any of them also
assume Instagram and aligns them.

### Client page: auto-publish switch

Move "Publicar automaticamente após aprovação" (`detail.autoPublishTitle` / `autoPublishDesc`) out of
`InstagramSection` (`apps/crm/src/pages/cliente-detalhe/components/InstagramSection.tsx`, both the
phone `Cell` and the desktop card) into its own component rendered once by `RedesSociaisTab`, above
the per-network content so it shows whichever network tab is open. Shown when the client has a
synced Instagram account or an active TikTok account (with `feature_tiktok`); same read/write of
`clientes.auto_publish_on_approval` as today. Description copy becomes network-neutral. Desktop: a
card; phone: a `GroupedList` cell, matching the current look.

### Post editor

Lift the Express exception in `destinationToggleOptions` and `PlatformSelector` so an Express post
opened in Entregas shows and edits its destinations like any other post (needed to fix or retry a
TikTok side). Which control the editor shows depends on `feature_multiplatform` (`PostEditorBody.tsx:322`); with it off, `PlatformSelector` is the path in most workspaces. The a2 trigger's Express guard stays: it only affects the legacy `platform` write, and
`PlatformSelector` would then write it. Builder check: if `PlatformSelector` (non-multiplatform
workspaces) is the editor path, either drop the a2 Express guard in a migration or have the editor
use `addPostDestination` for Express posts; pick the smaller change and say which.

### Copy

All new strings in `packages/i18n/locales/{pt,en}/posts.json` (and `entregas` if reused). No
em-dashes in user copy. The page subtitle becomes network-neutral ("Publique rapidamente no
Instagram e no TikTok").

## Constraints

- Plan gates: TikTok needs `feature_tiktok`. `feature_post_scheduling`, which `publish-now` also
  requires, is already guaranteed: `/post-express` is gated on it (`ProtectedRoute.tsx:29`).
- TikTok app audit rules as implemented in `TikTokSettingsPanel` / `tiktokComposerRules.ts`; do not
  reimplement them.
- hub-approve change ships as an edge deploy (`hub-approve`, `--no-verify-jwt` like the other hub
  functions) before the frontend merge. No migration expected. Rollback: frontend first, then the
  function (the old function only skips TikTok-only auto-publish, which is today's behavior).
- Known pre-existing risk, out of scope: cancelling an `agendado` post (`cancel_target_publish`)
  clears the Instagram container fields but not `instagram_media_id`, and Instagram `publish-now`
  checks only status, so cancel-then-publish could double-post to Instagram. Unverified; follow-up.
- Express cleanup cron (`express-post-cleanup-cron`) concludes workflows of `postado` Express posts
  and deletes empty Express drafts; destinations don't change that. Avulso Express posts have no
  workflow.
- Phone shell parity: every control exists in `ExpressPostPhone` too.

## Left to the builder

- The shared publish-sequence seam between Express and `ScheduleButton`.
- How the page fetches TikTok account status (reuse whatever `PostEditorBody` uses for
  `hasActiveTikTokAccount`).
- Exact layout of the destinations row and the TikTok section in the classic stepper, Vidro and
  phone shells (a mockups artifact ships with the plan).
- Tests: unit tests for the new gating (`canPublish`, chip availability, stories auto-off), the
  publish sequence's partial-failure handling, and a Deno test for the hub-approve Express TikTok
  branch.
