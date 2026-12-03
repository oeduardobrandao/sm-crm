# Hub app PR 9: native Desempenho, the rest of Post and the material request

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, Desempenho, the three pieces of Post that still open the web dialog (media notes, the edit-suggestion editor, references) and the material request are built with `@mesaas/ios-kit`. After this PR no web page layout is reachable in app mode, and two tests assert it. The web Hub does not change.

**Architecture:** The logic these screens share with the web lives inline in five web components: notes in `PostDetailContent`, the suggestion staging in `CorrectionPanelBody`, the file and link adding in `ReferencePicker`, the request state in `MaterialRequestDialog`'s `DialogBody`, and the view resolution in `DashboardSection`. It moves into hooks and libs first, and the web tests pass with no edits. Then come new native pieces in new files: a full-screen `HubMediaViewer` built on a frame extracted from PR 6's `HubImageViewer`, the note sheets, the suggestion editor, the references sheet, the material screen and Desempenho. A last phase wires them into the shared files, removes `PostWebFallback`, the lazy `MaterialRequestDialog` and `ConnectedAccounts` from app mode, and turns the route guard into the final assertion.

**Tech Stack:** React 19, React Router v7, TanStack Query, `@mesaas/ios-kit`, `@mesaas/ui` (`VideoPlayer`, `mediaPins/geometry`), Chart.js through the existing `DashboardCharts`, i18n namespaces `hubApp` (new keys), `hubPosts`, `hubMaterial`, `hubHome` (reused), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md`: 3b ("Post screen (my calls)", the Desempenho row of "Sections under Mais", "Content the app shows but does not redraw", "Hub-local app components", "Rules for every app screen", "Staff in the app shell"), Delivery order item 9, Test focus ("After PR 9, every Hub route rendered in app mode mounts a component under `src/app/pages/`"), and "As built" PR 4 items 5, 6, 12, 13 and PR 4b item 5, which name exactly what this PR replaces. Mockups: `hub-app-pr9-mockups.html` (scratchpad; publish with the plan).

**Depends on:**
- **Phase 1, wave A** (Tasks 1 to 4): extractions on `main` alone. They touch no shared file and none of PR 6's files.
- **Phase 1, waves B and C** (Tasks 5 to 10): new files, plus `HubImageViewer.tsx` and `PostAppPage.tsx`. They import PR 6's `HubImageViewer`, `openInNewTab` and `useAppChrome({ backTo })`, so they need PR 6 merged or a branch built on top of it, the same arrangement PR 8 uses.
- **Phase 2** (Tasks 11 and 12): edits the files PRs 6, 7 and 8 also edit (`router.tsx`, `navModel.ts`, `HubAppShell.tsx`, `hub-app.css`, both `hubApp.json`, `appNativeRoutes.test.tsx`, `CLAUDE.md`, the spec). It needs **PRs 6, 7 and 8 merged**, because it deletes the last `STILL_WEB` entries.

## Global Constraints

- Frontend only: no migration, no edge function, no new `hub-*` endpoint, no new query key. The keys stay as they are today: `['hub-dashboard', token, period, platform]`, `['hub-posts', token]`, `postReferencesKey(postId)`, `[HUB_MATERIAL_KEY, token]`.
- The web tests pass **unmodified**. This covers every `components/posts/__tests__/PostDetailDialog*.test.tsx` and `CorrectionPanel*.test.tsx`, `components/posts/mediaNotes/__tests__/*`, `components/posts/references/__tests__/*`, `components/material/__tests__/MaterialRequestDialog*.test.tsx`, `components/__tests__/DashboardSection.test.tsx`, `ConnectedAccounts.test.tsx`, the `pages/__tests__/home*.test.tsx` files, and `hooks/__tests__/usePostReferences*.test.tsx` and `useEditSuggestion*.test.tsx`.
- **Closed mocks** set the import budget of each extracted module:
  - `useMediaNotes`: only `createMediaNote` and `replyMediaNote` from `services/mediaNotes`, and nothing from `api.ts`. This is the dialog tests' factory.
  - `useSuggestionDraft`: no imports from `api.ts` or any service. It receives `edit`, because the `CorrectionPanel` tests build that object themselves.
  - `useReferenceAdd`: only `PostReferenceError` from `services/postReferences`.
  - `useMaterialRequestState`: only `closeMaterialRequest` from `services/materialRequests` and `MAX_REFERENCES_PER_POST` from `services/postReferences`, and nothing from `api.ts`.
  - `useDashboardView`: only `hubDashboardQuery` from `queries.ts`.
  - The `PostDetailDialog` harness has no `QueryClientProvider`, so `useMediaNotes` must not use React Query.
- Extracted modules live in `apps/hub/src/hooks/` or `apps/hub/src/lib/` and import nothing from `src/app/` or `@mesaas/ios-kit`. No file outside `src/app/` statically imports `src/app/` (`appChunkBoundary.test.ts`).
- **App screens use kit patterns only:** `GroupedList`, `Cell`, `SegmentedControl`, `PickerCell`, `BottomSheet`, `ActionSheet`, `PhoneConfirmSheet`, `BottomActionBar`, `FormRow`, `PhoneIconButton`.
  - None of `hub-card`, `hub-btn-*`, `HubDialog`, `HubConfirmDialog`, `window.confirm`, `alert()` or `Skeleton`. Icons come from `lucide-react`.
  - Allowed content components: `DashboardCharts`, `MediaPinLayer`, `VideoPlayer`, `TextDiff` and, for the text-post body only, `RichTextContent` (ruling 6).
- No large title (owner's ruling in PR 6): the title is in `HubNavBar`.
- **Copy:** pt and en go in `packages/i18n/locales/{pt,en}/hubApp.json` with an identical key shape.
  - Reuse `hubPosts:mediaNotes.*`, `hubPosts:references.*`, `hubPosts:shared.*`, `hubPosts:captions.*`, `hubMaterial:*` and `hubHome:dashboard.*` / `accounts.*` wherever the text exists.
  - Until Task 11 adds the new `hubApp` keys, every new call passes its pt default (the PR 8 rule). `packages/i18n/__tests__/locales.test.ts` is red from Task 5 until Task 11, and the commits below keep it green at each commit.
  - No em dashes.
- **CSS:** only in `apps/hub/src/app/ui/hub-app.css`, with selectors starting `html[data-hub-app]` and classes prefixed `hub-app-`. No colour that works in one theme only; the viewer is black in both themes on purpose.
- **Scroll:** only through `app/ui/scroller.ts`, never `window.scrollTo` or `innerHeight`.
- **Unsaved work:**
  - Unsent note text, the suggestion draft, reference uploads and a material close in flight call `useUnsavedWork`. Uploads already go through `trackUnsavedWork` inside the services.
  - Never `useBlocker`.
- **Files:** no new download code. Reference documents and links, and top-post permalinks, open with `openInNewTab` (PR 6, `app/ui/openExternal.ts`). PR 10's `app/saveFile.ts` will take these over.
- **Staff** (`useReadOnly()`): no note composer, no reply, no editor fields, no add, remove or note on references, no "Enviar" or "Enviei o que tenho". They can view, and notes and references stay readable. Each screen has a read-only test.
- Implementers: no commits beyond what the controller allows, no dev servers, no `supabase` commands, no deploys. Formatters run only on the files each task owns.

## Rulings

1. **Two phases, as the brief asks.** Wave A extracts the web logic. Waves B and C add new native files and touch only `HubImageViewer.tsx` (PR 6's file, which no other PR edits), `PostAppPage.tsx` and `PostHistorySheet.tsx`. Every shared-file edit, the removal of the web fallbacks and the final assertion come in Tasks 11 and 12.

2. **The viewer extends `HubImageViewer` and does not duplicate it.**
   - `HubImageViewer`'s effect (focus, body scroll lock, the history entry deferred to a microtask, Escape, the popping of its own entry) moves into `app/ui/HubViewerFrame.tsx`. `HubImageViewer` keeps its props and renders its `<img>` inside the frame. Its PR 6 tests pass unmodified, and Marca and Ideias do not change.
   - The frame fixes one thing. Its `onPop` currently closes on any `popstate`. Closing a kit sheet opened above it (the note sheet) pops that sheet's own entry, which would close the viewer too and orphan the viewer's entry. The frame now ignores a pop that lands back on its own marked entry (`history.state[MARK]` present), and it lets the parent refuse a close (`onRequestClose` returns `false`), re-pushing its entry when that happens.
   - `HubMediaViewer` is the frame plus a swipeable `MediaStage` (images, videos, pins). It replaces `PostMediaLightbox` on Post. Kit sheets sit above it (`z-index: 9011` against the viewer's `100`).

3. **Writing a note.**
   - **Image:** in the viewer, a tap on the image places a pin and opens the note sheet. There is no separate placing mode, because a tap has nothing else to do there; `MediaPinLayer`'s drag threshold keeps a swipe from placing a pin. A toolbar button, "Comentar o slide inteiro", opens the sheet with no spot.
   - **Video:** a tap belongs to the player. The toolbar shows "Comentar em m:ss", which pauses and opens the sheet at that moment, and "Marcar um ponto", which turns on placing; the next tap places a pin at the current moment.
   - **Video, as the web lightbox does today** (`PostMediaLightbox`, read): turning on "Marcar um ponto" pauses, the moment is the live `currentTime` rounded to 0.01 s, the mode resets when the item changes, the pin layer keeps 56 px free for the native controls (`CONTROLS_INSET_PX`), and video notes show as markers on a row under the player that seek on tap.
   - **Pins:** pins come from the existing `MediaPinLayer`, reused as a content component for its geometry, its letterbox and its numbering, which matches the list. A video pin shows only near its moment.
   - **The notes list:** the toolbar's "Comentários (n)" opens a `BottomSheet` listing every note of the post, grouped by `anchorLabel`, with its replies, a reply field (staff: none) and a jump (an image goes to its slide, a video seeks).
   - **The Post row:** "Notas na mídia" opens the viewer on the first slide with an open note, else the first slide. A tap on the pager opens it on that slide.

4. **The note sheet** is a `BottomSheet` (`repushIfStillOpen`).
   - It has a title from `composerPoint`, `composerSlide`, `composerMoment` or `composerMomentPoint`, a textarea of up to 2,000 characters and a "Enviar comentário" button.
   - A failed send keeps the text and shows `mediaNotes.sendError` inline and as a toast.
   - Closing it with text asks first (`PhoneConfirmSheet`, `hubPosts:shared.discardCorrectionConfirm`). A send in flight cannot be closed. It holds `useUnsavedWork(open && (body.trim() !== '' || sending))`.

5. **The suggestion editor is `?editar=1` on the Post route, rendered by `PostBody` itself.**
   - It is not a child route, because unmounting `PostBody` aborts reference uploads (`usePostReferences` aborts on unmount) and drops the approval state and the draft. `PostAppPage` keeps one `PostBody` per post id, so the draft lives in `PostBody` (`useSuggestionDraft`) and survives going back to the post and coming in again.
   - `PostBody` stays the only caller of `useAppChrome`, since a nested caller would reset the chrome on unmount. While editing it sets `title` ("Sugerir edição", or `hubPosts:shared.editSuggestion` when a suggestion is pending), `backTo` (the post path without the param) and `hideTabBar: true`.
   - `ScrollReset` keys on the pathname only, so the body scrolls to the top on entry and back to the saved position on exit, through `scroller.ts`.

6. **Editor layout.**
   - **Fields:** one `FormRow` textarea per frozen caption group (the web's groups), labelled like the web (`captions.fieldLabel.*`, `captions.groupFieldLabel`). The TikTok group gets a counter against `captionMaxFor('tiktok', post.tipo)`, and `captions.appliesTo` appears when a group covers several destinations.
   - **Text posts** edit their body with the same `RichTextContent` editable (lazy TipTap) as a content component inside a cell. A native rich editor is out of scope. **Flagged for the owner.**
   - **Saving:** "Salvar edição" sits in a `BottomActionBar` (disabled per `saveDisabled`, "Salvando..." while saving). On failure the screen shows the web's `saveErrorText` line (moved to `lib/suggestionText.ts` in Task 2, it is not exported today) with "Tentar novamente" and "Descartar".
   - **The diff:** the saved suggestion against the original, from `suggestionDiffBlocks(post, suggestion)` with one group per block and `TextDiff` inside. While the draft has unsaved changes, a footer note says the diff updates after saving. A live diff of the unsaved draft is not built.
   - **Staff,** and posts no longer pending, see the diff only.
   - **An unsaved draft:** Aprovar is disabled while `draft.contentDirty || edit.dirty` (the web disables it on `dirty || panelDirty`), with a note under the bar. Leaving Post drops the draft (only a failed save is remembered, by `useEditSuggestion`'s module memory); `useUnsavedWork` covers a silent reload only.

7. **A pending or rejected suggestion on Post (closing a gap PR 4 left).** The web blocks Aprovar and the correction while a suggestion is pending (`approvalBlocked`, `correctionBlockedBySuggestion`), and so will the native screen.
   - **Pending:** a group with `shared.suggestionPendingReviewFull` and a "Ver alterações" cell that opens the editor. Aprovar and Pedir ajuste are disabled, and the line under the bar uses `shared.correctionBlockedBySuggestion`. The captions show the suggestion (`postCaptions(post, edit.showsSuggestion ? edit.suggestion : null)`).
   - **Rejected:** a note from `rejectedSuggestionWarningText` (moved to `lib/suggestionText.ts` in Task 2; `CorrectionPanel` re-exports it, so its importers do not change).
   - **Not covered here:** `ApprovalCard` on the Aprovações list also ignores a pending suggestion (its Aprovar is active). **Flagged for the owner**; the server's answer is unverified.

8. **References open as a `BottomSheet` ("Referências") from Post.**
   - **The row:** its value is the count.
   - **Rows:** a file or link `Cell` (thumbnail, `referenceTitle`, size or domain, the material item label when present). A tap opens an `ActionSheet` with "Abrir", "Editar nota" (a note sheet, 500 characters) and "Remover" (only with `can_remove`, confirmed with `removeConfirmFile` / `removeConfirmLink`).
   - **Opening:** images and videos open in `HubMediaViewer` (no notes); documents and links open through `openInNewTab`.
   - **Adding:** while `canAdd`, a group "Adicionar" with "Fotos e vídeos", "Arquivos" and "Link". The two file inputs are mounted by the screen outside any sheet (`ReferenceInputs`) and clicked synchronously inside the tap, as `ReferencePicker` does, or iOS drops the picker. "Fotos e vídeos" accepts only the image and video types of `REFERENCE_MIME`; "Arquivos" accepts `REFERENCE_ACCEPT`.
   - **Closing:** with an upload in flight, closing the sheet asks first (`references.leaveWhileUploading`), and confirming cancels the uploads. The sheet covers the nav bar, so this is the only way off Post while an upload runs.

9. **`AjusteSheet` stays without attachments.** The web composer can stage references with a correction (`referenceIds`); the app attaches them to the post only. **Flagged for the owner.**

10. **The material request is a pushed screen on the existing `?pedido=`.** The push payload already opens `aprovacoes?aba=material&pedido=<id>`.
    - **Rendering:** `AprovacoesAppPage` renders `MaterialRequestAppPage` instead of the list. `routeInfo` gains an optional `search`, so `aprovacoes` with `pedido` is a pushed screen whose back goes to `aprovacoes?aba=material`.
    - **Opening:** "Enviar material" now pushes (`navigate`), not `useMaterialPedido.open`, which replaces. The hook does not change.
    - **The screen:**
      - The header group: title, status ("Aguardando material" or "Material enviado"), type, platform and date, and progress.
      - One group per item: its files, its uploads and an "Enviar" cell that opens an `ActionSheet` with "Fotos e vídeos", "Arquivos" and "Link". The two file actions are `immediate: true` (the kit otherwise runs `onSelect` after the close animation, outside the tap, and iOS drops the picker).
      - Cells for "Ver post" and "Comentários e histórico" (the existing `PostHistorySheet`), when the post is client-visible. The in-production note otherwise.
      - A `BottomActionBar` with "Enviei o que tenho" (confirmed with `PhoneConfirmSheet`). The bar is replaced by the closed note once the request closes.
    - **While `?pedido=` is set but the entry is not there yet:** a loading note inside the pushed screen (the shell already draws the nav bar); a stale id is dropped by `useMaterialPedido` (replace) and the list shows. The body scrolls to the top on entry and back on exit, through `scroller.ts`.
    - **Leaving during an upload:** the nav bar Back is reachable and unmounting aborts the uploads with no question (the web asks `dialogo.saindoComEnvio`). Without `useBlocker` there is no clean way to ask; the screen shows `dialogo.saindoComEnvio`'s wording as a note under the uploads instead. **Flagged for the owner.**
    - **From Post:** a "Pedido de material" cell opens this screen with `state.back` set to the post.

11. **Desempenho is the child route `desempenho?plataforma=<instagram|tiktok>`.**
    - **The route:** app mode only, like `mais` (outside it, it redirects to the Hub home, so it joins `APP_ONLY`). `routeInfo('desempenho')` is `{ tab: 'inicio', isTabRoot: false, titleKey: 'hubApp:nav.desempenho', parent: '' }`. `vercel.json` needs no change, because `/:workspace/hub/:token/(.*)` already rewrites it (verified).
    - **Layout:**
      - A `SegmentedControl` when there are two accounts.
      - The account group (@username, status as value, the sync line as subtitle), with the value `hubHome:accounts.status.needsReconnect` and the footer `hubHome:accounts.reconnect.stopped` (or `.never`) when reconnection is needed.
      - `PickerCell` "Período" with 30, 60 and 90 days.
      - Four tiles: followers with the delta, then the platform's three stats.
      - The charts (`DashboardCharts`) inside a cell group.
      - Top posts or videos as a native horizontal row, opening the permalink with `openInNewTab`.
    - **Tiles:** the only KPI data is `accounts[]` (fixed 28 or 30-day windows), so the tiles do not follow the period picker and carry the existing `hubHome:accounts.stats.*` labels, which name their windows.
    - **One request per visit:** the `'default'` platform key rule of `DashboardSection` is kept, so Início's accounts and this screen share the cache entry.

12. **Início's connected accounts become native** (`AccountsGroup`: one `Cell` per account, linking to `desempenho?plataforma=<p>`). The web `ConnectedAccounts` stays for the web, so no web layout component remains on Início.

13. **Native history** (`PostHistorySheet`) gains reference tiles on corrections (native thumbnails that open the viewer), now that references are native. The version diffs and the KPI line stay out: the editor shows the pending diff, and past versions read poorly in a sheet. **Flagged for the owner.**

14. **"Texto do post" on media posts.** When `hasDistinctPostText(post)` holds, Post gets a "Texto do post" group (`conteudo_plain`), which the web dialog showed as a tab and the fallback was the only way to reach.

15. **The final assertion has two layers** (Task 12):
    - **The route test:** `appNativeRoutes.test.tsx` without `STILL_WEB`. Every case in app mode mounts an `app:` marker, a check makes the explicit route table cover every case, and a test checks that every `./pages/*` module named in `router.tsx` is mocked as `web:`, so a new web page cannot hide.
    - **The import guard:** `noWebLayoutInApp.test.ts` walks the static and dynamic imports of every non-test file under `src/app/` and fails on any target under `src/components/` or `src/pages/` that is not in a shrink-only allowlist. Type-only imports are skipped. Each allowlist entry has a reason (content component, or pure helper) and must still be imported.
    - **Helpers stay in the allowlist** rather than moving, to avoid churn across PRs 6 to 8: `pages/agenda/*`, `pages/aprovacoes/linhaFormat`, `components/PostCard` for `formatDate` and `getPlatformLabel`.

## Review Focus

1. **A note pinned on a video.** The send carries `{ link_id, t_seconds, x, y, body }`. The pin shows only near its moment, and a list jump seeks there. Tests in Task 5.
2. **An unsent note when the viewer closes.** Back with text in the sheet asks first. Cancel keeps the sheet and the viewer, which must not close from the sheet's own pop. Confirm drops the text, and the viewer stays until the next Back. `useUnsavedWork` is held while text exists. Tests in Task 5.
3. **A reference upload that fails midway, or a leave during an upload.**
   - A failure leaves an error cell with retry and discard, and the sheet closes freely once nothing is in flight.
   - Closing with an upload in flight asks first, and confirming calls `cancelUpload` for each.
   - A sheet reopened after a failure still shows the error.
   - Tests in Task 7.
4. **A material item uploaded, then the request closed by the agency.** The refetch drops the request, and the sticky entry keeps the screen with `closed`. An upload still running ends as `request_closed` (`post_not_pending` mapped), files lose remove and note, "Enviei o que tenho" gives way to the closed note, and the screen never goes blank. Tests in Task 8.
5. **A TikTok-only client, and an account that needs reconnection, in Desempenho.**
   - TikTok only: one request with no platform param lands on TikTok, with no segmented control, the TikTok tiles, "Melhores vídeos", TikTok charts and the follower caption.
   - Reconnection: the footer, the last update, the last numbers in the tiles and no delta.
   - Tests in Task 9.

---

### Task 1: extract the media notes logic (web unchanged)

**Files:**
- Create: `apps/hub/src/hooks/useMediaNotes.ts`, tests `apps/hub/src/hooks/__tests__/useMediaNotes.test.tsx` and `apps/hub/src/lib/__tests__/mediaNotes.ability.test.ts`.
- Modify: `apps/hub/src/lib/mediaNotes.ts` (add one export) and `apps/hub/src/components/posts/PostDetailDialog.tsx`.

**Produces:**

```ts
// lib/mediaNotes.ts
export function slideNoteAbility(post: HubPost, index: number, readOnly: boolean): { pin: boolean; moment: boolean };
// pin: image slide, writable, not lost; moment: video slide, same rules (PostDetailContent's canComment / canCommentVideo)
export function firstOpenNoteIndex(post: HubPost, notes: HubMediaNote[]): number; // 0 when none
// hooks/useMediaNotes.ts
export function useMediaNotes(args: {
  token: string; post: HubPost; allNotes: HubMediaNote[]; readOnly: boolean; onChanged: () => void;
}): {
  notes: HubMediaNote[]; openCount: number; writable: boolean; // !readOnly && canWriteNotes(post)
  write: (input: Omit<CreateMediaNoteInput, 'post_id'>) => Promise<void>; // rejects as createMediaNote does; then onChanged
  reply: (noteId: number, body: string) => Promise<void>;
};
```

- [ ] **Step 1:** Write the tests. Ability: image versus video, a lost file, staff, a non-writable status, `em_producao`. Hook (mock `../../services/mediaNotes` with the two functions): `write` sends `post_id` with the input and calls `onChanged` after it resolves, and a rejection propagates without calling `onChanged`. `reply` behaves the same way. `notes` and `openCount` are filtered to the post. Run them, see them FAIL, implement, and see them PASS.
- [ ] **Step 2:** `PostDetailContent` uses the hook: `postNotes`, `noteCount`, `notesWritable`, `writeNote` and `sendReply` become hook values, and `canComment` and `canCommentVideo` come from `slideNoteAbility`. Run `npx vitest run apps/hub/src/components/posts apps/hub/src/components/__tests__` and expect PASS with zero test edits.

### Task 2: extract the suggestion draft (web unchanged)

**Files:**
- Create: `apps/hub/src/hooks/useSuggestionDraft.ts`, `apps/hub/src/lib/suggestionText.ts` (`saveErrorText` and `rejectedSuggestionWarningText`, moved unchanged; `CorrectionPanel` re-exports the second) and `apps/hub/src/hooks/__tests__/useSuggestionDraft.test.tsx`.
- Modify: `apps/hub/src/components/posts/CorrectionPanel.tsx`.

**Produces:**

```ts
type EditSuggestion = ReturnType<typeof useEditSuggestion>; // type import from ./useEditSuggestion
export interface SuggestionDraft {
  isText: boolean; groupMode: boolean; showCaptionField: boolean;
  captionGroups: EditCaptionGroup[]; groupValue: (g: EditCaptionGroup) => string;
  setGroupValue: (g: EditCaptionGroup, text: string) => void; groupDirty: boolean[];
  activeGroup: number; setActiveGroup: (i: number) => void;
  caption: string; setCaption: (text: string) => void;                 // single-field mode
  body: { conteudo: unknown; plain: string; version: number };          // version remounts TipTap
  setBody: (conteudo: unknown, plain: string) => void;
  contentDirty: boolean; saving: boolean; showFailure: boolean; saveDisabled: boolean;
  tiktokMax: number | null; submit: () => void; discardFailed: () => void;
}
export function useSuggestionDraft(args: {
  post: HubPost; edit: EditSuggestion;
  otherUnsent: boolean;          // the panel's comentário / motivo; gates onSavedClean as today
  onSavedClean?: () => void;
}): SuggestionDraft;
```

The move covers, unchanged, everything in `CorrectionPanelBody` between the destructuring of `edit` and `saveButton`: the seed bases, the touched fields, the frozen groups, the three render-time resyncs, `sentStagedRef`, `submitStaged`, `discardFailedEdit`, the `saved` effect, `showCaptionField`, `contentDirty`, `showFailure`, `saving` and `saveDisabled`. The comentário, motivo and staged references stay in the panel.

- [ ] **Step 1:** Hook tests (the `edit` object built as the panel tests build it):
  - A caption edit marks `legenda` touched and sends only its base.
  - A refetch moves an untouched group and leaves a typed one alone.
  - A save that lands after more typing keeps the newer text and does not call `onSavedClean`.
  - `discardFailed` restores the baseline and bumps `body.version`.
  - Group mode sends `tiktok_caption` and `geral_caption`, and a removed destination drops its touched field.
  - Run them, see them FAIL, implement by moving the code, and see them PASS.
- [ ] **Step 2:** The panel uses the hook. Run `npx vitest run apps/hub/src/components/posts/__tests__/CorrectionPanel apps/hub/src/components/posts/__tests__/PostDetailDialog apps/hub/src/hooks/__tests__/useEditSuggestion` and expect PASS with zero test edits. This is the riskiest move: if a test needs an edit, stop and report.

### Task 3: extract reference adding and the material request state (web unchanged)

**Files:**
- Create: `apps/hub/src/hooks/useReferenceAdd.ts`, `apps/hub/src/hooks/useMaterialRequestState.ts` and their tests in `apps/hub/src/hooks/__tests__/`.
- Modify: `apps/hub/src/components/posts/references/ReferencePicker.tsx` and `apps/hub/src/components/material/MaterialRequestDialog.tsx`.

**Produces:**

```ts
export function useReferenceAdd(args: {
  refs: PostReferencesState; source: UploadSource; materialItemId?: number; onAdded?: (item: ReferenceItem) => void;
}): {
  addFiles: (list: FileList | File[] | null) => void; // refs.startUploads with onUploaded/source/materialItemId
  addLink: (input: AddReferenceLinkInput) => Promise<ReferenceItem>; // item: post_not_pending -> request_closed; then onAdded
};
export function useMaterialRequestState(args: { token: string; entry: HubMaterialRequest; closed: boolean }): {
  refs: PostReferencesState; items: MaterialItem[]; total: number; done: number;
  filesFor: (itemId: number) => ReferenceItem[]; isDone: (itemId: number, serverDone: boolean) => boolean;
  uploadsFor: (itemId: number) => UploadEntry[]; // post_not_pending mapped to request_closed
  atCap: boolean; removeFile: (id: number) => Promise<void>; invalidateRequests: () => void;
  closing: boolean; closeErrorCode: ReferenceErrorCode | null;
  close: () => Promise<boolean>; // true after closeMaterialRequest + both invalidations; false sets closeErrorCode
};
```

`useMaterialRequestState` takes no `readOnly`: `refs` is already inert for staff, and the components skip the close.

- [ ] **Step 1:** Tests:
  - `addFiles` resets nothing, but forwards the item id and the source.
  - `addLink` maps `post_not_pending` to `request_closed` only for an item.
  - `done` and `isDone` follow the per-post list once it has loaded, and the server's `done` before that.
  - `uploadsFor` maps the error.
  - `close` with `request_closed` re-invalidates the requests and resolves `false`.
  - `atCap` counts in-flight uploads.
  - Run them, see them FAIL, implement, and see them PASS.
- [ ] **Step 2:** Both web components use the hooks. The dialog maps `closeErrorCode` with `referenceErrorMessage` and keeps its toast and `onOpenChange(false)`. Run `npx vitest run apps/hub/src/components/material apps/hub/src/components/posts apps/hub/src/hooks/__tests__/usePostReferences` and expect PASS with zero test edits.

### Task 4: extract the Desempenho view (web unchanged)

**Files:**
- Create: `apps/hub/src/hooks/useDashboardView.ts`, `apps/hub/src/lib/accountSummary.ts` and their tests.
- Modify: `apps/hub/src/components/dashboard/DashboardSection.tsx` and `AccountCard.tsx`.

**Produces:**

```ts
export function resolveView(data: HubDashboardResponse | undefined): { data: HubDashboardResponse; platform: DashboardPlatform } | null;
export function useDashboardView(args: {
  token: string; selectedPlatform: DashboardPlatform | null; onSelectPlatform: (p: DashboardPlatform | null) => void;
}): {
  period: number; setPeriod: (p: number) => void; loading: boolean; pending: boolean;
  view: { data: HubDashboardResponse; platform: DashboardPlatform } | null;
  accounts: HubAccountSummary[]; account: HubAccountSummary | undefined; switchValue: DashboardPlatform;
  historySince: string | null; // the first TikTok follower date when it is more than a day after the period start
};
// lib/accountSummary.ts (moved from AccountLine / AccountCard, same branches)
export type SyncLine = { kind: 'last'; iso: string } | { kind: 'minutes' | 'hours'; n: number } | { kind: 'date'; iso: string } | { kind: 'never' };
export function accountSync(account: HubAccountSummary, now: Date): SyncLine | null; // null: reconnect with no sync
export function accountStats(account: HubAccountSummary): { key: string; labelKey: string; value: number | null | undefined }[];
export function followersDelta(account: HubAccountSummary): { kind: 'window' | 'since' | 'noneWindow' | 'noneSince'; value: number; since: string; positive: boolean } | null;
```

- [ ] **Step 1:** Tests. Hook: the `'default'` key when the pick equals the default, with one fetch when `ConnectedAccounts`' query and the hook share a client. The three resets (failure, a pick that is gone, a pick that is missing). `historySince`. Lib: every branch, read off `AccountLine` and `AccountCard`. Run them, see them FAIL, implement, and see them PASS.
- [ ] **Step 2:** Run `npx vitest run apps/hub/src/components/__tests__/DashboardSection.test.tsx apps/hub/src/components/__tests__/ConnectedAccounts.test.tsx apps/hub/src/pages/__tests__` and expect PASS with zero test edits.

### Task 5: the viewer frame, `HubMediaViewer` and the note sheets (needs PR 6)

**Files:**
- Create:
  - `apps/hub/src/app/ui/HubViewerFrame.tsx`, `HubMediaViewer.tsx`, `viewer/MediaStage.tsx`, `viewer/viewerItems.ts`.
  - `apps/hub/src/app/pages/post/NoteComposerSheet.tsx`, `NotesListSheet.tsx`.
  - Tests in the matching `__tests__/` folders.
- Modify: `apps/hub/src/app/ui/HubImageViewer.tsx`.

**Produces:**

```ts
export function HubViewerFrame(props: { open: boolean; label: string; onRequestClose: () => boolean | void; toolbar?: ReactNode; children: ReactNode }): JSX.Element | null;
export interface ViewerItem { id: number; kind: 'image' | 'video'; url: string | null; hls: string | null; poster: string | null; width: number | null; height: number | null; lost: boolean; alt: string }
export function viewerItemsFromMedia(media: HubPostMedia[], alt: (i: number) => string): ViewerItem[];
export function viewerItemFromReference(item: ReferenceItem): ViewerItem | null; // null for documents and links
export function HubMediaViewer(props: {
  open: boolean; onOpenChange: (open: boolean) => void; items: ViewerItem[]; initialIndex: number;
  notes?: { list: HubMediaNote[]; writable: boolean; write: ReturnType<typeof useMediaNotes>['write']; reply: ReturnType<typeof useMediaNotes>['reply'] };
  onStaleUrl?: () => void;
}): JSX.Element | null;
export function NoteComposerSheet(props: { open: boolean; title: string; onOpenChange: (o: boolean) => void; onSubmit: (body: string) => Promise<void> }): JSX.Element;
export function NotesListSheet(props: { open: boolean; onOpenChange: (o: boolean) => void; notes: HubMediaNote[]; canReply: boolean; onJump: (n: HubMediaNote) => void; onReply: (id: number, body: string) => Promise<void> }): JSX.Element;
```

- [ ] **Step 1:** Frame tests (the `HubImageViewer` test pattern): a pop that lands on the frame's own entry (a sheet above closing) does not close it; a refused close re-pushes the entry. `HubImageViewer.test.tsx` from PR 6 runs unmodified.
- [ ] **Step 2:** Viewer tests (mock `VideoPlayer` with a marker that exposes a fake `<video>`, and `MediaPinLayer` with one that calls `onPlace`):
  - The swipe index.
  - An image tap opens the composer with `composerPoint`, and the send carries `x` and `y`.
  - "Comentar o slide inteiro".
  - Video: "Comentar em 0:42" sends `t_seconds`, and "Marcar um ponto" then a tap sends both (Review Focus 1).
  - "Comentários (n)" opens the list; a list jump on a video seeks and on an image changes the slide.
  - Reply sends `reply`.
  - Without `notes`, there is no toolbar.
  - Staff has no composer and no reply.
  - Review Focus 2.
- [ ] **Step 3:** Sheet tests: a failure keeps the text and toasts; a dirty close asks; `useUnsavedWork` gets `true` while text exists (mock `@mesaas/app-lifecycle`). Implement and run to PASS.

### Task 6: the suggestion editor (needs Tasks 2 and 5)

**Files:**
- Create: `apps/hub/src/app/pages/post/SuggestionEditor.tsx` and `__tests__/SuggestionEditor.test.tsx`, `SuggestionEditor.readOnly.test.tsx`.

**Produces:** `export function SuggestionEditor(props: { post: HubPost; edit: EditSuggestion; draft: SuggestionDraft }): JSX.Element` (ruling 6). It renders no chrome.

- [ ] **Step 1:** Tests (mock `RichTextContent` with a textarea marker):
  - One field per group, with the TikTok counter turning red over the limit.
  - A typed caption enables "Salvar edição", and saving calls `draft.submit`.
  - The failure line offers retry and discard.
  - The diff groups render `TextDiff` with the saved suggestion, and the unsaved footer note appears while `contentDirty`.
  - A text post renders the body editor.
  - Read-only: diff only.
  - Implement and run to PASS.

### Task 7: references (needs Tasks 3 and 5)

**Files:**
- Create in `apps/hub/src/app/pages/references/`: `ReferenceInputs.tsx`, `ReferenceLinkSheet.tsx`, `ReferenceNoteSheet.tsx`, `ReferenceCells.tsx`, `ReferenceActions.tsx`.
- Create `apps/hub/src/app/pages/post/ReferencesSheet.tsx` and the tests.

**Produces:**

```ts
export interface ReferenceInputsHandle { pickPhotos: () => void; pickFiles: () => void } // synchronous .click()
export const ReferenceInputs: ForwardRefExoticComponent<{ onFiles: (files: File[]) => void } & RefAttributes<ReferenceInputsHandle>>;
export function ReferenceLinkSheet(p: { open: boolean; onOpenChange: (o: boolean) => void; onSubmit: (i: AddReferenceLinkInput) => Promise<unknown> }): JSX.Element;
export function ReferenceCell(p: { item: ReferenceItem; itemLabel?: string; onSelect: (item: ReferenceItem) => void }): JSX.Element;
export function UploadCell(p: { entry: UploadEntry; onCancel: (id: string) => void; onRetry: (id: string) => void }): JSX.Element;
export function ReferenceActions(p: { item: ReferenceItem | null; closed?: boolean; onClose: () => void; onOpen: (i: ReferenceItem) => void; refs: PostReferencesState; onRemoved?: () => void }): JSX.Element;
export function ReferencesSheet(p: { open: boolean; onOpenChange: (o: boolean) => void; post: HubPost; refs: PostReferencesState; itemLabels?: Record<number, string>; onOpenMedia: (item: ReferenceItem) => void; onPickPhotos: () => void; onPickFiles: () => void }): JSX.Element;
```

- [ ] **Step 1:** Tests:
  - `pickPhotos` clicks the photo input synchronously, and its `accept` lists only the image and video types.
  - The link sheet rejects an invalid URL with `invalid_url` and keeps its fields on a server error.
  - The upload cell shows a percentage, and its error text comes from `referenceErrorMessage`.
  - The actions: "Remover" asks and calls `refs.remove`; "Editar nota" saves through `refs.updateNote` with at most 500 characters; "Abrir" on a PDF calls `openInNewTab` (mocked) and on an image calls `onOpenMedia`.
  - The sheet's add rows show only with `canAdd`.
  - Review Focus 3.
  - Staff: rows open, nothing else.
  - Implement and run to PASS.

### Task 8: the material request screen (needs Tasks 3, 5 and 7)

**Files:**
- Create: `apps/hub/src/app/pages/aprovacoes/MaterialRequestAppPage.tsx` and its tests (`.test.tsx`, `.readOnly.test.tsx`).

**Produces:** `export function MaterialRequestAppPage(props: { entry: HubMaterialRequest; closed: boolean; onDone: () => void }): JSX.Element` (ruling 10). It calls `useAppChrome({ title, hideTabBar: true })` and holds `useUnsavedWork(refs.uploadsInFlight || closing)`.

- [ ] **Step 1:** Tests (mock `services/postReferences` and `services/materialRequests` partially, as the dialog tests do):
  - Groups per item, with files, uploads and "Enviar".
  - "Enviar", then "Fotos e vídeos", clicks the photo input inside the same tap (the action is `immediate`) and uploads with the item id.
  - The progress values.
  - At the cap, "Enviar" is disabled with `dialogo.limite10`.
  - "Enviei o que tenho" is disabled at `done === 0`, then confirm, `closeMaterialRequest`, the `dialogo.avisada` toast and `onDone`.
  - `request_closed` on close shows the error and re-invalidates.
  - A post that is not client-visible shows the in-production note and no "Ver post" or history cell.
  - Review Focus 4.
  - Staff: no "Enviar", no bar, files open.
  - Implement and run to PASS.

### Task 9: Desempenho and the native accounts group (needs Task 4)

**Files:**
- Create in `apps/hub/src/app/pages/`: `DesempenhoAppPage.tsx`, `desempenho/TopRow.tsx`, `inicio/AccountsGroup.tsx`, and the tests.

**Produces:** `export function DesempenhoAppPage(): JSX.Element`. It reads `?plataforma=` (an invalid value means `null`), writes it with `replace`, and redirects to the Hub home outside app mode. Also `export function AccountsGroup(props: { base: string }): JSX.Element | null` and `export function TopRow(props: { platform: DashboardPlatform; posts?: DashboardTopPost[]; videos?: DashboardTopVideo[] }): JSX.Element`.

- [ ] **Step 1:** Tests (mock `api.fetchDashboard`, and `DashboardCharts` with a marker that shows its `platform`):
  - Instagram: tiles with `accounts.stats.*` labels, the top posts row, the charts marker.
  - Two accounts: the segmented control, and picking TikTok requests `platform=tiktok` and writes the param.
  - The period picker refetches with the same platform.
  - Review Focus 5 (TikTok only; reconnection).
  - The no-Instagram case shows `dashboard.connectInstagram`.
  - A failed explicit request falls back to the default.
  - `AccountsGroup`: no accounts renders nothing; a cell links to `desempenho?plataforma=tiktok`; the reconnect subtitle; one request when it and the page share a client.
  - Implement and run to PASS.

### Task 10: the Post screen wired to the native pieces (needs Tasks 1, 2, 5, 6 and 7)

**Files:**
- Modify: `apps/hub/src/app/pages/PostAppPage.tsx`, `apps/hub/src/app/pages/post/PostHistorySheet.tsx`, `apps/hub/src/app/pages/__tests__/PostAppPage.test.tsx`, `PostAppPage.ajuste.test.tsx`.
- Delete: `apps/hub/src/app/pages/post/PostWebFallback.tsx`.
- Create: `apps/hub/src/app/pages/__tests__/PostAppPage.notes.test.tsx`, `PostAppPage.suggestion.test.tsx`, `PostAppPage.references.test.tsx`.

**Changes:**
- `PostBody` gains `useMediaNotes`, `useEditSuggestion` and `useSuggestionDraft`, and keeps `usePostReferences` and `usePostApproval`.
- "Mais opções" now has these cells: "Notas na mídia" (opens the viewer, value = open count), "Sugerir edição" (`?editar=1`; for staff, only when a suggestion exists), "Referências" (the sheet), and "Pedido de material" when `useOpenMaterialRequest` returns one (it links to `aprovacoes?aba=material&pedido=<id>` with `state.back`).
- The pager opens `HubMediaViewer`. `PostMediaLightbox` and the fallback arming code (`fallbackOpen`, `fallbackArmed`, `markFallbackTick`) are deleted.
- Rulings 5, 7 and 14 apply.
- `PostHistorySheet` takes `references?: ReferenceItem[]` and `onOpenReference?` (ruling 13).
- `busy` (which keeps the body on screen) now also counts the viewer, the note sheet, the references sheet, the editor and uploads in flight.

- [ ] **Step 1:** The fallback tests in `PostAppPage.test.tsx` ("a decision taken in the web fallback leaves like the native actions", "(A)", "(B)" and their siblings) are deleted, because their subject is gone. Every other existing test stays as it is.
- [ ] **Step 2:** New tests:
  - A pager tap opens the viewer; the notes row opens it on the first open note.
  - A pending suggestion disables Aprovar and Pedir ajuste with the note, and the caption shows the suggestion.
  - `?editar=1` renders the editor; `useAppChrome` gets the title, `backTo` (the post path) and `hideTabBar`; leaving keeps the draft.
  - A reference upload holds the body when a refetch drops the post.
  - The material cell link.
  - "Texto do post" on a media post with distinct text.
  - The history sheet shows reference tiles on a correction.
  - Staff sees no write controls.
  - Implement and run to PASS.

### Task 11: wire the shared files, copy and CSS (phase 2: PRs 6, 7 and 8 merged)

**Files:**
- Modify the route model and routes:
  - `apps/hub/src/router.tsx`: the `desempenho` child. It always loads `DesempenhoAppPage`, like `mais`.
  - `apps/hub/src/app/ui/navModel.ts` and `__tests__/navModel.test.ts`: `routeInfo(subpath, search?)` with `desempenho`, and `aprovacoes` + `pedido`.
  - `apps/hub/src/app/ui/HubAppShell.tsx`: it passes `location.search`.
- Modify the pages:
  - `apps/hub/src/app/pages/AprovacoesAppPage.tsx`: it renders `MaterialRequestAppPage` when `useMaterialPedido` has an entry, without the large title or the segments.
  - `aprovacoes/MaterialSegment.tsx`: the lazy dialog is removed, and "Enviar material" pushes.
  - `aprovacoes/__tests__/MaterialSegment.test.tsx`: the dialog mock goes, and the test asserts the push.
  - `InicioPage.tsx`: `AccountsGroup` replaces `ConnectedAccounts`, and the `noop` goes.
  - `__tests__/InicioPage.test.tsx`.
- Modify the copy and CSS: `packages/i18n/locales/{pt,en}/hubApp.json` and `apps/hub/src/app/ui/hub-app.css`.

**Produces:**
- Keys (pt; en mirrors; values equal the defaults used in Tasks 5 to 10):
  - `nav.desempenho` ("Desempenho"), `nav.material` ("Pedido de material").
  - `"viewer": { "notes", "commentSlide", "commentAt", "markSpot", "prev", "next" }` (merged into PR 6's `viewer`).
  - `"post": { "suggestionTitle", "suggestionUnsavedDiff", "seeChanges", "materialRequest", "postText", "uploading" }`.
  - `"references": { "title", "add", "photos", "files", "link", "actions", "editNote" }`.
  - `"dashboard": { "period", "periodDays", "followers" }` (the reconnect footer reuses `hubHome:accounts.reconnect.*`).
  - `"material": { "screenTitle", "loading" }` (closed and leaving texts reuse `hubMaterial:dialogo.tudoEnviado`, `encerrado`, `saindoComEnvio`).
- CSS classes:
  - Viewer: `hub-app-viewer__stage`, `__item`, `__toolbar`, `__btn`, `__count`, `__markers`, `__marker`.
  - `hub-app-note` (`__body`, `__meta`, `__reply`).
  - `hub-app-suggestion` (`__field`, `__counter` `--over`, `__diff`, `__note`).
  - `hub-app-refcell` (`__thumb`, `__meta`), `hub-app-upload` (`__bar`).
  - `hub-app-material` (`__head`, `__note`), reusing `hub-app-material__progress`.
  - `hub-app-desempenho` (`__tiles`, `__chart` (it restyles a nested `.hub-card` to the cell look), `__top`, `__topitem`).
  - `hub-app-accounts`.

- [ ] **Step 1:** Run the `navModel` tests first, then wire everything and add the keys and classes. Run `navModel.test.ts`, `HubAppShell.test.tsx`, `appModeChrome.test.tsx` and `src/__tests__/router.test.tsx` (both unread here; they render every child route, so `desempenho` may need a case), `hubAppCss.test.ts`, `packages/i18n`, `InicioPage.test.tsx`, `AprovacoesAppPage.test.tsx` and `MaterialSegment.test.tsx`, and expect PASS.

### Task 12: the final assertion, docs, gates

**Files:**
- Modify: `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx`.
- Create: `apps/hub/src/app/__tests__/noWebLayoutInApp.test.ts` and `apps/hub/src/app/__tests__/desempenhoPostMaterialNative.test.tsx`.
- Modify: the spec ("As built: PR 9") and `CLAUDE.md` (one bullet).

**Steps:**
- [ ] **Step 1: `appNativeRoutes.test.tsx`.**
  - Delete `STILL_WEB`. `APP_ONLY` becomes `['mais', 'desempenho']`.
  - Add `vi.mock('../pages/DesempenhoAppPage', ...)`.
  - The app-mode case asserts `app:` for every case.
  - The explicit `it.each` table names every case, and a new test asserts that its labels equal the `CASES` labels.
  - A new test reads `router.tsx` as text, collects every `import('./pages/...')` and asserts that each has a `vi.mock` with a `web:` marker in this file.
  - What PR 9 itself removes: nothing beyond whatever PRs 6 to 8 leave. If any entry remains, its owning PR was not merged and phase 2 must wait.
- [ ] **Step 2: `noWebLayoutInApp.test.ts`** (ruling 15).
  - **Allowed**, each with a reason; this list is verified against `main` plus PR 6:
    - `components/WorkspaceMark` (HubAppShell).
    - `components/OptimizedImage` and `components/MediaUnavailable` (PostMediaPager).
    - `components/PostCard` (the `formatDate` and `getPlatformLabel` helpers).
    - `components/posts/PlatformCaptions` (`usePlatformNames`).
    - `components/PageBlocks` (PR 6 content).
    - `components/dashboard/DashboardCharts`, `components/posts/mediaNotes/MediaPinLayer`, `components/TextDiff` and `components/RichTextContent` (content).
    - `components/posts/SuggestionDiff` (`suggestionDiffBlocks` only).
    - `components/posts/references/referenceErrors` and `referenceFormat` (`referenceErrorCode`, `referenceErrorMessage`, `referenceTitle`, `formatMegabytes`: helpers).
    - `components/posts/CorrectionPanel` is **not** allowed: its two text helpers move to `lib/suggestionText.ts` in Task 2.
    - `pages/agenda/AgendaCard`, `pages/agenda/formatar`, `pages/agenda/agendaTexto` and `pages/agenda/remarcar` (helpers).
    - `pages/aprovacoes/linhaFormat` (helpers).
  - **PR 7 and PR 8 entries** (audio components, report blocks, any Ideias helper) are unverified until those PRs merge; add them then, with reasons.
  - **Never allowed:** `components/posts/PostDetailDialog`, `components/material/MaterialRequestDialog`, `components/PostMediaLightbox`, `components/dashboard/ConnectedAccounts`, `components/posts/references/ReferencePicker`, `ReferenceViewer`, any `components/ui/Hub*Dialog`, and any top-level `pages/*.tsx`.
  - The test also fails on an allowlist entry that nothing imports.
- [ ] **Step 3: `desempenhoPostMaterialNative.test.tsx`.**
  - Replace `PostDetailDialog`, `PostMediaLightbox`, `MaterialRequestDialog`, `ConnectedAccounts`, `AccountCard`, `DashboardSection`, `TopPostsRow`, `TopVideosRow`, `PeriodSelector`, `ReferencePicker`, `ReferenceViewer`, `CorrectionPanel`, `MediaNoteComposer` and `MediaNotesList` with `web:*` markers.
  - Render with data: Post with the viewer, note sheet, references sheet and editor open; the material screen; Desempenho; Início.
  - Fail if a marker appears or the native content is missing.
- [ ] **Step 4: Docs.** The spec gets "As built: PR 9" with every flagged ruling. The `CLAUDE.md` bullet covers:
  - the routes and params: `desempenho?plataforma=`, `?editar=1` and `?pedido=` as a pushed screen;
  - the extracted modules and their import budgets;
  - `HubViewerFrame` and its pop rule;
  - the references inputs rule;
  - the two guards;
  - that `ConnectedAccounts` is web only.
- [ ] **Step 5: Gates**, all green: `npm run lint`, `npm run format:check`, the five `tsc` commands of `CLAUDE.md`, `npm run test`, `TZ=UTC npx vitest run apps/hub`.

## Execution order

1. **Wave A** (on `main`, in parallel): Tasks 1, 2, 3 and 4.
2. **Wave B** (after PR 6): Task 5. Then Tasks 6, 7 and 9 in parallel, then Task 8.
3. **Wave C:** Task 10.
4. **Phase 2** (after PRs 6, 7 and 8 merge): Task 11, then Task 12.

## Browser check (controller)

Against staging at `/hub/app`, in light and dark, at 390 wide, with this data:
- a dental clinic client with Instagram and TikTok accounts, and one that needs reconnection;
- a carousel with notes on two slides, and a reel with a pinned note;
- a pending post with a suggestion, and a rejected one;
- an open material request with three items.

What to check:
- **Viewer:** swipe; pins in place over letterboxed media; tap to note; video moment and spot; the list jump and seek; Back with an open sheet (the sheet closes, the viewer stays).
- **Editor:** a caption edit, save, the diff, a failure (offline); a TikTok counter over the limit.
- **References:** "Fotos e vídeos" and "Arquivos" each open the right iOS picker (in simulator Safari; WKWebView is unverified until PR 10); an upload with progress, offline mid-upload, retry; close during an upload.
- **Material:** upload per item; "Enviei o que tenho"; the request closed from the CRM while the screen is open.
- **Desempenho:** from Início; the period picker; the charts' dark ink (`chartInk` reads `useHub().theme`, and whether that follows `data-theme` in app mode is unverified); the top row's sideways scroll; the reconnect footer.
- **Staff:** every screen.
- **Push path:** a cold `aprovacoes?aba=material&pedido=<id>` and a cold `desempenho`.

## Two commits

1. `refactor(hub): extrai notas na mídia, rascunho de sugestão, referências, pedido de material e desempenho` (Tasks 1 to 4)
2. `feat(hub): Desempenho, notas, sugestão, referências e pedido de material nativos no app Mesaas Hub (PR 9)` (Tasks 5 to 12)
