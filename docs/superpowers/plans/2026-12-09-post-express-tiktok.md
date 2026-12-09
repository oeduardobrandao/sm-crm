# Post Express com TikTok Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Post Express publishes, or sends for approval, one post to Instagram, TikTok or both. The auto-publish-on-approval switch works for TikTok-only clients.

**Architecture:** The page gets pure destination rules (`expressDestinations.ts`), a destination hook that writes `post_targets` through the existing store functions, and a publish sequence (`expressPublish.ts`) that runs the two existing `publish-now` endpoints in order and reports each destination's outcome. The TikTok audit UI is the existing `TikTokSettingsPanel`, wrapped by a small section component. hub-approve validates each destination of the post before auto-scheduling. The auto-publish switch moves from `InstagramSection` to its own component in `RedesSociaisTab`. The post editor stops hiding destinations for Express posts.

**Tech Stack:** React 19, TanStack Query, Vitest + Testing Library, Deno edge functions, i18next (`packages/i18n/locales/{pt,en}`).

**Spec:** `docs/superpowers/specs/2026-12-09-post-express-tiktok-design.md`. Approved mockups (owner-only): https://claude.ai/artifact/GJNhQ3AqLfWTK36fZcBVQW (boards `Main`, `Phone`, `Confirm`, `ClientRedes`).

## Global Constraints

- No migration. Destinations are written only through `addPostDestination` / `removePostDestination` (`apps/crm/src/store/postTargets.ts`); never write `workflow_posts.platform` for an Express post expecting targets to follow (trigger a2 ignores it).
- TikTok chip and section only with `features?.feature_tiktok === true` (fail closed while `useWorkspaceLimits` loads) AND `tiktok_accounts.authorization_status === 'active'` for the selected client.
- TikTok audit rules live in `TikTokSettingsPanel` / `tiktokComposerRules.ts`: do not reimplement them. No default privacy level. `TikTokPostingDeclaration` is visible next to every send action whenever TikTok is a chosen destination.
- One caption, saved to `ig_caption` (TikTok publisher falls back `tiktok_caption ?? ig_caption`). `MAX_CAPTION` stays 2200.
- Publish now always starts with `updateWorkflowPost(postId, { status: 'aprovado_cliente', ig_caption, tipo, scheduled_at: <now ISO> })`.
- Instagram-only users see today's page plus the destinations row; nothing else changes for them.
- All new copy in `packages/i18n/locales/{pt,en}/*.json`, pt and en together. No em-dashes in user copy.
- Edge: `hub-approve` deploys with `--no-verify-jwt` BEFORE the frontend merge. Rollback: frontend first, then the function.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Work in `/Users/eduardosouza/projects/sm-crm/.claude/worktrees/mesas-shortened-links-tree-f89abd`.
- Run Vitest per file with `npx vitest run <path>`; run CI-flaky date tests with `TZ=UTC`.

## Review Focus

1. **Client switch while a destination write is in flight**: switching client deletes the draft; a late `addPostDestination` for the old draft must not update the new draft's state. Test in Task 3 (`ignores a settle for a stale postId`).
2. **Formato → Stories with TikTok on**: TikTok goes off and Instagram on in one pass, even if TikTok was the only destination. If the client has no Instagram, Stories is disabled. Tests in Task 1 and Task 5.
3. **TikTok `publish-now` racing the cron** (`target_publishing`, 409 or the "Já está publicando no TikTok." message): counts as "on its way", never "Falhou". Test in Task 2.
4. **Instagram refused at validation vs failed at publish**: refused keeps the page state for a retry; failed resets the page and never calls TikTok. Tests in Task 2.
5. **Regular (non-Express) `both` post with incomplete TikTok settings under auto-publish**: stops auto-scheduling (the spec accepts this side effect); an Instagram-only post auto-schedules exactly as today. Tests in Task 9.

---

### Task 1: Destination rules (pure)

**Files:**
- Create: `apps/crm/src/pages/post-express/expressDestinations.ts`
- Test: `apps/crm/src/pages/post-express/__tests__/expressDestinations.test.ts`

**Interfaces:**
- Produces:
  - `type ExpressDestination = 'instagram' | 'tiktok'`
  - `availableExpressDestinations(a: { hasInstagram: boolean; hasActiveTikTok: boolean; tiktokFeature: boolean }): ExpressDestination[]` (order: instagram, tiktok)
  - `defaultExpressDestinations(available: ExpressDestination[]): ExpressDestination[]` → `['instagram']` if available has it, else `['tiktok']` if available has it, else `[]`
  - `toggleExpressDestination(current: ExpressDestination[], d: ExpressDestination, on: boolean): ExpressDestination[]` → never returns `[]` (turning off the last one returns `current`), order kept as instagram, tiktok
  - `destinationsForFormat(current: ExpressDestination[], isStory: boolean): ExpressDestination[]` → Stories returns `['instagram']`; otherwise `current`
  - `expressPlatform(d: ExpressDestination[]): 'instagram' | 'tiktok' | 'both'`
  - `type ExpressBlocker = 'needClient' | 'needDestination' | 'needMedia' | 'needCaption' | 'accountWarning' | 'tiktokSettings' | 'hubLink' | 'busy'`
  - `expressBlocker(i: { hasDraft: boolean; destinations: ExpressDestination[]; mediaCount: number; isStory: boolean; caption: string; igAccountWarning: boolean; tiktokReady: boolean; mode: 'now' | 'approval'; hubTokenUsable: boolean; loading: boolean }): ExpressBlocker | null`. Check order: busy, needClient, needDestination, needMedia, needCaption, accountWarning (only when instagram is chosen), tiktokSettings (only when tiktok is chosen), hubLink (approval only). `null` = can send.

- [ ] **Step 1: Write the failing tests**

```ts
describe('availableExpressDestinations', () => {
  it('lists TikTok only with the feature and an active account', () => {
    expect(availableExpressDestinations({ hasInstagram: true, hasActiveTikTok: true, tiktokFeature: false })).toEqual(['instagram']);
    expect(availableExpressDestinations({ hasInstagram: true, hasActiveTikTok: true, tiktokFeature: true })).toEqual(['instagram', 'tiktok']);
    expect(availableExpressDestinations({ hasInstagram: false, hasActiveTikTok: true, tiktokFeature: true })).toEqual(['tiktok']);
  });
});
it('defaults to Instagram, else TikTok', () => {
  expect(defaultExpressDestinations(['instagram', 'tiktok'])).toEqual(['instagram']);
  expect(defaultExpressDestinations(['tiktok'])).toEqual(['tiktok']);
});
it('never turns off the last destination', () => {
  expect(toggleExpressDestination(['tiktok'], 'tiktok', false)).toEqual(['tiktok']);
  expect(toggleExpressDestination(['tiktok'], 'instagram', true)).toEqual(['instagram', 'tiktok']);
});
it('Stories forces Instagram only, even from TikTok only', () => {
  expect(destinationsForFormat(['tiktok'], true)).toEqual(['instagram']);
  expect(destinationsForFormat(['instagram', 'tiktok'], false)).toEqual(['instagram', 'tiktok']);
});
it('maps to platform', () => {
  expect(expressPlatform(['instagram', 'tiktok'])).toBe('both');
  expect(expressPlatform(['tiktok'])).toBe('tiktok');
});
describe('expressBlocker', () => {
  const base = { hasDraft: true, destinations: ['instagram'] as ExpressDestination[], mediaCount: 1, isStory: false, caption: 'oi', igAccountWarning: false, tiktokReady: false, mode: 'now' as const, hubTokenUsable: false, loading: false };
  it('ready Instagram-only ignores TikTok readiness', () => expect(expressBlocker(base)).toBeNull());
  it('TikTok chosen needs readiness', () => expect(expressBlocker({ ...base, destinations: ['tiktok'] })).toBe('tiktokSettings'));
  it('IG account warning only blocks when Instagram is chosen', () => {
    expect(expressBlocker({ ...base, igAccountWarning: true })).toBe('accountWarning');
    expect(expressBlocker({ ...base, igAccountWarning: true, destinations: ['tiktok'], tiktokReady: true })).toBeNull();
  });
  it('stories need no caption', () => expect(expressBlocker({ ...base, isStory: true, caption: '' })).toBeNull());
  it('approval needs a usable hub link', () => expect(expressBlocker({ ...base, mode: 'approval' })).toBe('hubLink'));
});
```

- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express/__tests__/expressDestinations.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the functions above in `expressDestinations.ts`. No React, no imports from `store`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(post-express): regras de destino do Post Express`.

---

### Task 2: Publish sequence

**Files:**
- Modify: `apps/crm/src/services/tiktok.ts` (`publishTikTokPostNow`, around line 289)
- Create: `apps/crm/src/pages/post-express/expressPublish.ts`
- Test: `apps/crm/src/pages/post-express/__tests__/expressPublish.test.ts`, plus one case in the existing TikTok service test if there is one (`grep -rl publishTikTokPostNow apps/crm/src/services/__tests__`)

**Interfaces:**
- Consumes: `ExpressDestination` (Task 1).
- Produces:
  - In `services/tiktok.ts`: `export class PublishNowError extends Error { status: number }` (thrown by `publishTikTokPostNow` on `!res.ok`, same message as today, so existing `err.message` callers keep working); `export const TIKTOK_TARGET_PUBLISHING_MESSAGE = 'Já está publicando no TikTok.'` (mirrors `TARGET_REFUSALS.target_publishing` in `supabase/functions/tiktok-publish/handler.ts:97`; add a comment there pointing back); `export function isTikTokAlreadyPublishing(err: unknown): boolean` → `err instanceof PublishNowError && (err.status === 409 || err.message === TIKTOK_TARGET_PUBLISHING_MESSAGE)`.
  - In `expressPublish.ts`:
    - `type DestinationProgress = 'waiting' | 'publishing' | 'published' | 'queued' | 'failed'`
    - `type ExpressPublishResult = { kind: 'done'; instagramStatus?: string } | { kind: 'refused'; error: string } | { kind: 'instagramFailed'; error: string } | { kind: 'tiktokQueued' }`
    - `publishExpressNow(args: { postId: number; destinations: ExpressDestination[]; caption: string; tipo: 'feed' | 'reels' | 'carrossel' | 'stories'; onProgress: (d: ExpressDestination, p: DestinationProgress) => void }, deps: { updatePost: (id: number, fields: Record<string, unknown>) => Promise<unknown>; publishInstagram: (id: number) => Promise<{ status: string }>; publishTikTok: (id: number) => Promise<unknown>; readPostStatus: (id: number) => Promise<string | null>; now: () => string }): Promise<ExpressPublishResult>`

Sequence (the spec's "Publish now" section):
1. All chosen destinations `waiting`. `updatePost(postId, { status: 'aprovado_cliente', ig_caption: tipo === 'stories' ? '' : caption.trim(), tipo, scheduled_at: now() })`. A throw → `refused` (nothing sent).
2. Instagram chosen: `publishing`, then `publishInstagram`. Success → `published`, keep `status`. Throw → `readPostStatus`: still `aprovado_cliente` → Instagram row back to `waiting`, return `refused`. Any other status (or the read throws) → Instagram `failed`, TikTok stays `waiting`, return `instagramFailed`. TikTok is never called after an Instagram throw.
3. TikTok chosen: `publishing`, then `publishTikTok`. Success, or `isTikTokAlreadyPublishing(err)` → `published`. Other throw: if Instagram went out → TikTok `queued`, return `tiktokQueued`; TikTok-only → TikTok back to `waiting`, return `refused` with the error message.
4. Otherwise return `done` with Instagram's status (undefined when Instagram wasn't chosen).

- [ ] **Step 1: Write the failing tests** (fake deps with `vi.fn()`; record `onProgress` calls):
  - `stamps aprovado_cliente, caption, tipo and scheduled_at first` → `updatePost` called first with `{ status: 'aprovado_cliente', ig_caption: 'oi', tipo: 'feed', scheduled_at: '2026-12-09T12:00:00.000Z' }`.
  - `both, all ok` → result `{ kind: 'done', instagramStatus: 'postado' }`; Instagram called before TikTok; final progress both `published`.
  - `Instagram refused at validation keeps state` → `publishInstagram` rejects, `readPostStatus` → `'aprovado_cliente'` → `{ kind: 'refused', error }`, `publishTikTok` not called.
  - `Instagram failed at publish time` → `readPostStatus` → `'falha_publicacao'` → `{ kind: 'instagramFailed' }`, `publishTikTok` not called, Instagram progress `failed`.
  - `TikTok racing the cron is not a failure` → `publishTikTok` rejects `new PublishNowError('Já está publicando no TikTok.', 422)` → `done`, TikTok `published`; same for `status: 409`.
  - `TikTok refused after Instagram went out is queued` → generic `PublishNowError('x', 500)` → `{ kind: 'tiktokQueued' }`, TikTok progress `queued`.
  - `TikTok-only refusal keeps state` → `{ kind: 'refused' }`, `publishInstagram` never called.
  - `stories send an empty caption`.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express/__tests__/expressPublish.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `PublishNowError` / `isTikTokAlreadyPublishing` in `services/tiktok.ts` (`publishTikTokPostNow` throws `new PublishNowError(message, res.status)`), then `publishExpressNow`.
- [ ] **Step 4: Run** the test file plus `npx vitest run apps/crm/src/pages/entregas/components/__tests__/ScheduleButton` (existing callers of `publishTikTokPostNow`). Expected: PASS.
- [ ] **Step 5: Commit** `feat(post-express): sequência de publicação com Instagram e TikTok`.

---

### Task 3: Destination hook

**Files:**
- Create: `apps/crm/src/pages/post-express/useExpressDestinations.ts`
- Test: `apps/crm/src/pages/post-express/__tests__/useExpressDestinations.test.tsx`

**Interfaces:**
- Consumes: Task 1 helpers; `addPostDestination`, `removePostDestination`, `getPostTargets` from `../../store`.
- Produces: `useExpressDestinations(): { destinations: ExpressDestination[]; pending: boolean; init(draft: { postId: number; contaId: string }, initial: ExpressDestination[]): Promise<void>; setDestinations(next: ExpressDestination[]): Promise<void>; reset(): void }`.
  - `init`: the DB seeded `{instagram}`; for `['tiktok']` it adds tiktok first, then removes instagram (never zero rows). For `['instagram']` it writes nothing.
  - `setDestinations`: updates local state at once, then adds the new ones before removing the old ones. On any error: `toast.error(err.message)`, then sets local state from `getPostTargets(postId)` filtered to instagram/tiktok.
  - A settle (success or reconcile) for a `postId` other than the current draft is dropped.
  - `reset()` clears the draft and sets `[]`.

- [ ] **Step 1: Write the failing tests** (`vi.mock('../../../store')` with the three functions; `renderHook`):
  - `init to TikTok adds tiktok before removing instagram` (assert call order through `mock.invocationCallOrder`).
  - `init to Instagram writes nothing`.
  - `turning TikTok on adds the row` → `addPostDestination({ postId: 7, contaId: 'c1', platform: 'tiktok', seedCaption: null })`.
  - `a failed write reconciles from getPostTargets` → `addPostDestination` rejects; `getPostTargets` resolves `[{ platform: 'instagram', ... }]`; `destinations` ends `['instagram']`; `toast.error` called.
  - `ignores a settle for a stale postId` → start `setDestinations` on post 7 with a held promise, `init` post 8, resolve the old promise with a reconcile; state is post 8's.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express/__tests__/useExpressDestinations.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook (`useRef` for the current postId; `seedCaption: null` always, because Express keeps one caption in `ig_caption`).
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(post-express): destinos gravados em post_targets`.

---

### Task 4: Presentational pieces and their copy

**Files:**
- Create: `apps/crm/src/pages/post-express/ExpressDestinationChips.tsx`, `ExpressPublishProgress.tsx`, `ExpressTikTokSection.tsx`
- Modify: `packages/i18n/locales/pt/posts.json`, `packages/i18n/locales/en/posts.json`
- Test: `apps/crm/src/pages/post-express/__tests__/ExpressPieces.test.tsx`

**Interfaces:**
- Consumes: Task 1 types, Task 2 `DestinationProgress`.
- Produces:
  - `ExpressDestinationChips(props: { available: ExpressDestination[]; selected: ExpressDestination[]; isStory: boolean; disabled: boolean; onChange: (next: ExpressDestination[]) => void })`: one `aria-pressed` toggle button per available destination, label from `PLATFORM_DEFS[d].label` (`@mesaas/platforms`). With Stories on, TikTok is disabled with `title` = `t('entregas:destinationToggle.storiesTikTok')`. The only selected chip is disabled with `title` = `t('destinations.lastOne')`. Uses `toggleExpressDestination`. Styling: Vidro `data-slot="toggle-group"` markup like the Formato row; the page passes a `variant: 'vidro' | 'classic'` prop to pick classes (match the `Main` board).
  - `ExpressPublishProgress(props: { rows: { destination: ExpressDestination; progress: DestinationProgress }[] })`: one row per destination: network name, a thin bar (indeterminate animation while `publishing`, full while `published`/`queued`/`failed`, empty while `waiting`), status word `t('progress.<progress>')`. `role="status"` on the list. Honors `prefers-reduced-motion` (no animation). CSS next to `expressPostPhone.css` in a new `expressPublishProgress.css`.
  - `ExpressTikTokSection(props: { clientId: number; postId: number; tipo: WorkflowPost['tipo']; platform: 'tiktok' | 'both'; caption: string; media: PostMedia[] | undefined; layout: 'default' | 'phone'; onReadinessChange: (r: TikTokReadiness) => void; onSettingsChange: (settings: unknown) => void })`: holds local `tiktok_settings` and `tiktok_title` (start `null`), renders `TikTokSettingsPanel` with `hideCaption`, `post = { id: postId, tipo, platform, ig_caption: caption, tiktok_caption: null, tiktok_settings, tiktok_title }`. Its `onFieldChange(field, value)` updates local state and calls `updateWorkflowPost(postId, { [field]: value })` (toast on error). It calls `onSettingsChange` with each new `tiktok_settings` (the page feeds `declarationBrandedFlag`). `onThumbnailUpdated` invalidates `['post-media', postId]`.
- Copy (pt / en):
  - `destinations.label`: "Destinos" / "Destinations"
  - `destinations.lastOne`: "Escolha pelo menos um destino." / "Choose at least one destination."
  - `format.storiesInstagramOnly`: "Stories só no Instagram" / "Stories are Instagram only"
  - `progress.waiting` "Aguardando" / "Waiting"; `progress.publishing` "Publicando" / "Publishing"; `progress.published` "Publicado" / "Published"; `progress.queued` "Na fila" / "Queued"; `progress.failed` "Falhou" / "Failed"
  - `labels.tiktok`: "TikTok" / "TikTok" (section heading)

- [ ] **Step 1: Write the failing tests**: chips (`TikTok disabled under Stories with the stories reason`; `last selected chip is disabled`; `clicking TikTok calls onChange(['instagram','tiktok'])`); progress (`renders one row per destination with its status word`); section (`panel writes go to updateWorkflowPost and settings are reported up`, with `TikTokSettingsPanel` mocked to a button that calls `onFieldChange('tiktok_settings', { privacy_level: 'SELF_ONLY' })`).
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express/__tests__/ExpressPieces.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the three components and the copy.
- [ ] **Step 4: Run** it plus the i18n parity test (`npx vitest run packages/i18n/__tests__/locales.test.ts`). Expected: PASS.
- [ ] **Step 5: Commit** `feat(post-express): chips de destino, progresso e seção do TikTok`.

---

### Task 5: Desktop page (classic and Vidro)

**Files:**
- Modify: `apps/crm/src/pages/post-express/ExpressPostPage.tsx`, `packages/i18n/locales/{pt,en}/posts.json`
- Test: `apps/crm/src/pages/post-express/__tests__/ExpressPostPage.test.tsx` (add `addPostDestination`, `removePostDestination`, `getPostTargets` to its closed `store` mock, and mock `../../../services/tiktok`)

**Interfaces:**
- Consumes: Tasks 1-4.
- Produces (for Task 6): the same `ExpressPostPhone` props plus `available`, `destinations`, `onDestinationsChange`, `tiktokSection: ReactNode | null`, `progressRows`, `publishResult: ExpressPublishResult | null`, `onCloseResult`, `ttAccount: { name: string | null; avatar: string | null } | null`, `tiktokBranded: boolean | undefined`, `storyDisabledReason: string | null`.

Changes:
- New query `['tt-account-express', selectedClientId]`: `tiktok_accounts` `id, username, display_name, avatar_url, authorization_status` by `client_id`, `maybeSingle`. Header name = `display_name ?? username` (my call: the table instead of a creator-info call; creator problems still show inside the panel).
- `clients-with-ig` stays; add `['clients-with-tt']` (`client_id` where `authorization_status = 'active'`), enabled only with `feature_tiktok`. `eligibleClients` = IG ∪ (TikTok when the feature is on).
- After `createDraft`: `init({ postId, contaId: post.conta_id }, defaultExpressDestinations(available))`. `available` comes from `igAccount`, the TikTok query and `features`; wait until both account queries for the client have settled before `init`.
- Formato: setting Stories calls `setDestinations(destinationsForFormat(destinations, true))`. With no Instagram account the Stories option is disabled, `title` = `t('format.storiesInstagramOnly')`.
- Destinations row right under Formato (classic: a second row inside the Formato step card, labeled `destinations.label`; Vidro: its own section after Formato). Hidden when only one destination is available.
- `handleClientChange` and `resetPage` also call the hook's `reset()`.
- Media: `mediaMaxFiles` keeps today's rule; when TikTok is chosen and the post is a carousel, pass `tiktokCarouselMax(expressPlatform(destinations))`.
- TikTok section (`ExpressTikTokSection`, `layout="default"`) after Caption when TikTok is chosen.
- Preview only when Instagram is chosen.
- `canPublish = expressBlocker(...) === null`; the readiness line maps blockers to `steps.needClient`, `readiness.needDestination`, `readiness.needMedia`, `readiness.needCaption`, `readiness.needAccount`, the panel's `reason` (fallback `readiness.needTikTokSettings`), `approval.noHubLink`.
- `TikTokPostingDeclaration brandedContent={declarationBrandedFlag(tiktokSettings)}` under the send button (classic), in the Send section (Vidro), and in the confirm dialog, whenever TikTok is chosen.
- Confirm dialog: shows the chosen networks as chips. While publishing it shows `ExpressPublishProgress` instead of today's percent bar (remove `publishPct` and its timer). It cannot close while a call is in flight. Results: `done` → close after 600 ms, success toast, `resetPage()`. `refused` → close, `toast.error(error)`, keep state. `instagramFailed` / `tiktokQueued` → stay open with the final rows and one "Fechar" button (`tc('actions.close')`); the toast fires right away; closing resets the page.
- `handleSendForApproval`: unchanged apart from awaiting any pending destination write first (`pending`).
- `deps` for `publishExpressNow`: `updateWorkflowPost`, `publishInstagramPostNow`, `publishTikTokPostNow`, `readPostStatus` = `supabase.from('workflow_posts').select('status').eq('id', id).maybeSingle()` → `data?.status ?? null`, `now` = `() => new Date().toISOString()`.
- Copy changes (pt / en), interpolating `{{networks}}` built with `new Intl.ListFormat(getIntlLocale(), { type: 'conjunction' })` over `PLATFORM_DEFS[d].label`:
  - `subtitle`: "Publique rapidamente no Instagram e no TikTok" / "Publish quickly to Instagram and TikTok"
  - `labels.caption`: "Legenda" / "Caption"
  - `publish.note`: "O post será publicado imediatamente em {{networks}}." / "The post will be published right away on {{networks}}."
  - `publish.confirmDescription`: "O post será publicado imediatamente em {{networks}}. Esta ação não pode ser desfeita." / "The post will be published right away on {{networks}}. This can't be undone."
  - `publish.publishingDescription`: "Aguarde enquanto o post é publicado." / "Please wait while the post is published."
  - `approval.note`: "O post será enviado para o cliente aprovar no portal. Nada será publicado agora." / "The post goes to the client to approve in the portal. Nothing is published now."
  - `approval.confirmDescription`: "O post ficará disponível para o cliente aprovar no portal. Nada será publicado agora." / "The post will be available for the client to approve in the portal. Nothing is published now."
  - `toast.published`: "Post publicado em {{networks}}!" / "Post published on {{networks}}!"
  - `toast.tiktokDelay`: "O TikTok pode levar alguns minutos para mostrar o vídeo." / "TikTok can take a few minutes to show the video." (description on the success toast when TikTok was chosen)
  - `toast.tiktokQueued`: "Instagram publicado. O TikTok sai em instantes; acompanhe em Entregas." / "Published on Instagram. TikTok goes out shortly; follow it in Deliveries."
  - `toast.instagramFailed`: "Instagram: {{error}}" / "Instagram: {{error}}", with description `toast.tiktokNotSent` "O TikTok não foi enviado. Reenvie em Entregas." / "TikTok was not sent. Retry it in Deliveries." when TikTok was chosen; action `toast.viewDeliveries`.
  - `readiness.needDestination`: "Escolha um destino." / "Choose a destination."; `readiness.needAccount`: "Reconecte a conta do Instagram para publicar." / "Reconnect the Instagram account to publish."; `readiness.needTikTokSettings`: "Complete as configurações do TikTok." / "Complete the TikTok settings."
  - `empty.noClientsWithIg`: "Nenhum cliente com Instagram ou TikTok conectado." / "No client with Instagram or TikTok connected."; `empty.connectDescription`: "Conecte o Instagram ou o TikTok de um cliente para começar a publicar." / "Connect a client's Instagram or TikTok to start publishing."; `empty.noneConfiguredTitle`: "Nenhum cliente com rede conectada" / "No client with a connected network"; `empty.noneConfiguredDescription`: "Para usar o Post Express, conecte o Instagram ou o TikTok de pelo menos um cliente." / "To use Post Express, connect Instagram or TikTok for at least one client."

- [ ] **Step 1: Write the failing tests** in `ExpressPostPage.test.tsx`:
  - `TikTok-only client is eligible and starts with TikTok` (IG query empty, TT query active, feature on) → `addPostDestination` with `platform: 'tiktok'`, then `removePostDestination(id, 'instagram')`; the preview is not rendered.
  - `TikTok chip hidden without feature_tiktok`.
  - `Stories turns TikTok off`.
  - `Stories is disabled for a client without Instagram` (title `Stories só no Instagram`).
  - `send stays disabled until the TikTok panel reports complete` (mock `TikTokSettingsPanel` to call `onReadinessChange({ complete: true })` on a button click).
  - `declaration shows next to send when TikTok is chosen`.
  - `publish both shows one progress row per network and resets on success`.
  - `partial TikTok queued keeps the dialog open with Fechar`.
  - Existing Instagram-only tests stay green with no change to their assertions except copy that the spec changed.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express/__tests__/ExpressPostPage.test.tsx`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** the file again, then `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(post-express): TikTok no Post Express (desktop)`.

---

### Task 6: Phone shell

**Files:**
- Modify: `apps/crm/src/pages/post-express/ExpressPostPhone.tsx`, `expressPostPhone.css`, and the `isPhone` branch of `ExpressPostPage.tsx`
- Test: `apps/crm/src/pages/post-express/__tests__/ExpressPostPage.phone.test.tsx`

**Interfaces:**
- Consumes: Task 5's added props.

Changes (match the `Phone` board):
- A `GroupedList` "Destinos" with one switch `Cell` per available destination (same rules as the chips: Stories disables TikTok with the stories reason as `subtitle`, the last one can't be turned off). Hidden when one destination is available.
- Account `Cell`s: IG `@username` and TikTok name.
- `tiktokSection` rendered as its own group after Caption (`ExpressTikTokSection layout="phone"`).
- Preview group only when Instagram is chosen.
- Bottom bar: the declaration above the button when TikTok is chosen.
- Confirm sheet: network chips, the declaration when TikTok is chosen, `ExpressPublishProgress` while publishing (replaces the percent bar; drop `publishPct`), and the same result handling as desktop (sheet stays with "Fechar" on `instagramFailed` / `tiktokQueued`).

- [ ] **Step 1: Write the failing tests**: `destination switches render for an IG+TikTok client`; `Stories disables the TikTok switch`; `confirm sheet shows progress rows while publishing`; `declaration in bottom bar when TikTok is chosen`.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express/__tests__/ExpressPostPage.phone.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it, plus `npx vitest run apps/crm/src/__tests__/phoneShellCss.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(post-express): TikTok no Post Express (celular)`.

---

### Task 7: Auto-publish switch on the client page

**Files:**
- Create: `apps/crm/src/pages/cliente-detalhe/components/AutoPublishSetting.tsx`
- Modify: `InstagramSection.tsx` (remove the state, effect, handler, phone `Cell` and desktop card for auto-publish), `tabs/RedesSociaisTab.tsx`
- Test: `apps/crm/src/pages/cliente-detalhe/components/__tests__/AutoPublishSetting.test.tsx`; update `InstagramSection.test.tsx` (its auto-publish cases move to the new test)

**Interfaces:**
- Produces: `AutoPublishSetting(props: { clienteId: number; visible: boolean })`. Same read (`clientes.auto_publish_on_approval`) and write as `InstagramSection` today. Desktop: the same card markup; phone (`!useIsDesktop(768)`): a `GroupedList` with the switch `Cell`. On a failed write, revert the switch and `toast.error(t('detail.autoPublishError'))` (today the error is swallowed).
- `RedesSociaisTab` renders it once, right after `{tabs}`, with `visible = igSynced || (features?.feature_tiktok === true && hasActiveTikTokAccount)`, where `igSynced = !!igSummary?.account?.last_synced_at` and `hasActiveTikTokAccount` comes from `useClienteSocialAccounts(clienteId)`.
- Copy: keep `detail.autoPublishTitle`; `detail.autoPublishDesc` → "Quando o cliente aprovar, o post será agendado automaticamente em todas as redes dele, se tiver data e legenda definidas." / "When the client approves, the post is scheduled automatically on all of its networks, if it has a date and caption."; new `detail.autoPublishError`: "Não foi possível salvar. Tente de novo." / "Couldn't save. Try again."

- [ ] **Step 1: Write the failing tests**: `reads and writes auto_publish_on_approval`; `reverts and toasts on a failed write`; `renders nothing when not visible`; in a `RedesSociaisTab` test, `shows the switch on the TikTok tab for a TikTok-only client`.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/cliente-detalhe`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** and remove the old code from `InstagramSection`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clientes): publicar após aprovação fora da seção do Instagram`.

---

### Task 8: Post editor shows Express destinations

**Files:**
- Modify: `apps/crm/src/pages/entregas/postDestinations.ts:161-162`, `apps/crm/src/pages/entregas/components/PlatformSelector.tsx` (remove the `isExpress` prop and every use), `apps/crm/src/pages/entregas/components/PostEditorBody.tsx` (both `PlatformSelector` call sites, around 1135 and 1532), `apps/crm/src/store/postTargets.ts`
- Test: `apps/crm/src/store/__tests__/postTargets.test.ts` (create if missing), existing `postDestinations` and `PlatformSelector` tests

**Decision (the spec's builder check):** keep the a2 trigger's Express guard; for Express posts the `PlatformSelector` path writes `post_targets` directly. It is the smaller change: no migration, and `feature_multiplatform`'s `DestinationToggles` path already writes `post_targets`.

**Interfaces:**
- Produces: `setPostPlatformTargets(args: { postId: number; contaId: string; from: 'instagram' | 'tiktok' | 'both'; to: 'instagram' | 'tiktok' | 'both' }): Promise<void>` in `postTargets.ts`: adds the rows `to` has and `from` lacks first, then removes the rows `from` has and `to` lacks (`seedCaption: null`).
- `PostEditorBody`: the `PlatformSelector` `onChange` for a post with `is_express === true` awaits `setPostPlatformTargets({ postId: post.id!, contaId: post.conta_id!, from: post.platform ?? 'instagram', to: platform })` and on success runs the existing `onFieldChange('platform', ...)` lines (local state); on error `toast.error(err.message)` and nothing else. Non-Express posts are unchanged.
- Drop `isExpress` from `destinationToggleOptions`'s args type and its callers.

- [ ] **Step 1: Write the failing tests**: `setPostPlatformTargets instagram→both adds tiktok only`; `both→tiktok removes instagram only`; `tiktok→instagram adds before it removes`; `destinationToggleOptions lists destinations for an Express post`; `PlatformSelector renders for an Express post`.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/store apps/crm/src/pages/entregas/components/__tests__/PlatformSelector apps/crm/src/pages/entregas/__tests__/postDestinations`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command plus `npx vitest run apps/crm/src/pages/entregas/components/__tests__/PostEditorBody`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(entregas): destinos editáveis em posts do Post Express`.

---

### Task 9: hub-approve validates each destination

**Files:**
- Modify: `supabase/functions/hub-approve/handler.ts` (post select at line 199; the auto-publish block at 277-315; `HubApproveHandlerDeps` at 128)
- Test: `supabase/functions/__tests__/hub-functions_test.ts` (next to the existing auto-publish tests around line 832)

**Interfaces:**
- `HubApproveHandlerDeps` gains optional `validateTikTok?: typeof validateForTikTokScheduling` and `planFeature?: (db: DbClient, contaId: string, feature: string) => Promise<boolean>`. Defaults inside the handler: `validateForTikTokScheduling` from `../_shared/tiktok-publish-utils.ts` and `effectivePlanFeature` from `../_shared/entitlements-rpc.ts`. `index.ts` does not change.
- The post select adds `platform`. `igOn = platform == null || platform === 'instagram' || platform === 'both'`; `ttOn = platform === 'tiktok' || platform === 'both'`; neither (`other`) → no schedule.
- Order: Instagram check (today's call, `recordRefusedCollaborators` included) only when `igOn`. TikTok only when `ttOn` and Instagram passed: both `feature_post_scheduling` and `feature_tiktok` on `post.conta_id`, then `validateTikTok(db, post_id, isExpress ? { skipDateCheck: true } : undefined)`. Schedule (`record_post_status_change`, unchanged call) only when every check ran and passed. A throw from either TikTok dep: log `[hub-approve] tiktok auto-publish check failed:` and do not schedule; the approval still returns 200 with `scheduled: false`.

- [ ] **Step 1: Write the failing tests**:
  - `auto-publish schedules a TikTok-only Express post` → platform `'tiktok'`, `is_express: true`, fake `validateTikTok` → `{ ok: true, errors: [] }`, `planFeature` → true; expect the `record_post_status_change` rpc with `p_fields.scheduled_at` = `now()`, body `scheduled: true`, and `validateTikTok` called with `{ skipDateCheck: true }`.
  - `TikTok-only post never runs the Instagram validator` (no `post_file_links` / Instagram queries queued; the mock throws on unexpected tables).
  - `both with incomplete TikTok settings does not schedule` → `validateTikTok` → `{ ok: false, errors: ['x'] }`; `scheduled: false`; no status rpc.
  - `TikTok without feature_tiktok does not schedule`.
  - The existing Instagram-only auto-publish tests pass unchanged (only `platform: 'instagram'` added to their queued post rows if the mock needs it).
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/hub-functions_test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same test file, then `npm run check:functions`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hub-approve): auto-publicar valida cada destino do post`.

---

### Task 10: Full gates and browser check

- [ ] **Step 1:** `npm run lint`, `npm run format:check` (fix with the lockfile prettier: `npx prettier --write <changed files>`), the five `tsc` commands from CLAUDE.md, `npm run test`, `npm run check:functions`, `npm run test:functions`. Expected: all green.
- [ ] **Step 2:** `npm run dev:env`, open `/post-express` in the Browser pane with a seeded login (staging data only, never publish to a real account). Check, in light and dark, Vidro and classic, and at 390 px: the destinations row, Stories turning TikTok off, the TikTok section and declaration, the readiness line, and the confirm dialog's chips. Do not press the final publish against prod; check progress rows with the fixture-free unit tests instead and say so.
- [ ] **Step 3:** Open a client's Redes sociais tab: the switch sits above the network tabs' content on the Instagram and TikTok tabs.
- [ ] **Step 4:** Commit any fixes; report what the browser check could not cover (real publish, hub-approve against a live post).

Deploy order for the PR description: `hub-approve` (`--no-verify-jwt`) on staging and prod, then merge. No migration. Rollback: frontend first, then the function.
