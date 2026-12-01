# Hub app PR 8: native Ideias

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, Ideias (list, the pushed Ideia screen, and the Nova ideia / Editar sheet) is built with `@mesaas/ios-kit`; the web Hub does not change.

**Architecture:** `IdeiasPage.tsx` holds everything inline: the query, the modal's form state (pending images and audio, validation, create then audio then images, retry after a partial failure), the card's image and audio blocks, and the small rules (`isMutable`, reactions grouping, recorder labels). They move to one lib module and four hooks that the web page then uses with its tests untouched. Native pages replace the web one in app mode on the same route: `ideias` is the list, `ideias?ideia=<id>` is the Ideia screen (the Evento pattern of PR 6). The audio recorder and player are content components reused as they are; images open the existing `HubImageViewer`.

**Tech Stack:** React 19, React Router v7, TanStack Query, `@mesaas/ios-kit`, `@mesaas/ui` (`AudioRecorder`, `AudioPlayer`, `audio/validation`), `@mesaas/app-lifecycle`, `sonner`, i18n namespaces `hubApp` and `hubIdeas`, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (section 3b: "Sections under Mais" row Ideias; "Content the app shows but does not redraw"; "Hub-local app components"; "Rules for every app screen"; "Staff in the app shell"; Delivery order item 8; Test focus, the Ideias line). Mockups (provisional): https://claude.ai/artifact/RmPhxvEWvMGiKfoHq7D7rc.

**Depends on:** Task 1 builds on `main` alone (no shared file). Tasks 2 to 4 import `HubImageViewer`, `openInNewTab` and `useAppChrome({ backTo })`, which exist only in PR 6: they need PR 6 merged (or are built on top of its branch). Task 5 edits the files PRs 6 and 7 also edit (`router.tsx`, `hub-app.css`, both `hubApp.json`, `appNativeRoutes.test.tsx`, `CLAUDE.md`, the spec) and needs **PRs 6 and 7 merged** (PR 7 also adds `--hub-r-ctl` to the content mapping the audio components read). Tasks 2 to 4 create only new files.

## Global Constraints

- Frontend only. No migration, no edge function, no new `hub-*` endpoint, no new query key (`['hub-ideias', token]` as today; there is no single-idea endpoint, so the Ideia screen reads the list cache).
- The web Hub's tests pass **unmodified**: `apps/hub/src/pages/__tests__/ideiasPage.test.tsx`, `ideiasPage.readOnly.test.tsx`, `apps/hub/src/services/__tests__/ideiaMedia.test.ts`, `ideiaAudio.test.ts`.
- Closed mocks (derived from the two web test factories). Extracted modules import from `api.ts` only `fetchIdeias`, `createIdeia`, `updateIdeia`, `deleteIdeia`, `deleteIdeiaImage`, `deleteIdeiaAudio`, `retryIdeiaTranscription`; `ideiasPage.test.tsx` omits `deleteIdeiaImage`, so it is only ever read inside a handler, never at module scope. From `services/ideiaMedia` only `uploadIdeiaImage`, from `services/ideiaAudio` only `uploadIdeiaAudio`, from `@mesaas/ui/AudioRecorder` only `isRecordingSupported`, `formatDuration`, `AudioRecorder` (plus types).
- Extracted modules live in `apps/hub/src/hooks/` or `apps/hub/src/lib/` and import nothing from `src/app/` or `@mesaas/ios-kit`. No file outside `src/app/` statically imports from `src/app/` (`appChunkBoundary.test.ts`).
- The hooks hold no `useUnsavedWork` (the web modal has none today; adding it would change the web). The app sheet calls `useUnsavedWork(open && (form.dirty || form.saving))`; uploads are already wrapped in `trackUnsavedWork` inside the two services. Never `useBlocker`.
- App screens: kit patterns only (`GroupedList`, `Cell`, `SegmentedControl`, `FormRow`, `BottomSheet`, `PhoneConfirmSheet`, `PhoneIconButton`). No `hub-card`, `hub-btn-*`, `PageHeader`, `ListSkeleton`, no `alert()`. Icons `lucide-react`. `AudioRecorder` and `AudioPlayer` (inside `HUB_AUDIO_VARS`) are the only web-built pieces.
- No large title (owner's ruling in PR 6): the nav bar carries the title.
- Copy: reuse `hubIdeas:*` wherever the text exists. New strings go under `hubApp:ideias.*`; until Task 5 adds them, every new `hubApp` call passes its pt default (`t('ideias.new', 'Nova ideia')`), so the page tests run on the real catalogs. Known: `packages/i18n/__tests__/locales.test.ts` ("literal t() keys resolve") is red from Task 2 until Task 5; the two commits below keep it green at each commit. No em dashes.
- CSS only in `apps/hub/src/app/ui/hub-app.css`, selectors starting with `html[data-hub-app]`, classes prefixed `hub-app-`, no colour that works in one theme only.
- Every link and image URL goes through `sanitizeExternalUrl` (`lib/security.ts`); links open with `openInNewTab` (PR 6, `app/ui/openExternal.ts`), which does nothing for `#`.
- Staff (`useReadOnly()`): no "+", no Editar, no Excluir, no image add or remove, no recorder, no "Tentar novamente", no "Remover áudio". A test per screen.
- Implementers: no commits beyond what the controller allows, no dev servers, no `supabase` commands, no deploys. Formatters scoped to the files each task owns.

## Rulings

1. **The Ideia screen is `ideias?ideia=<id>`, the same route** (PR 6 ruling 2, Evento). `IdeiasRoute` renders `IdeiaAppPage` for a valid param (`parseIdeiaParam`) and the list otherwise, stays mounted across both, saves the list's scroll on a row tap and restores it when the param goes away. No child route, so no `vercel.json` or route-list change (`/:workspace/hub/:token/(.*)` already covers it). The page sets `useAppChrome({ backTo: <list path> })`, so a cold link goes Ideia, Ideias, Mais. List and Ideia share a pathname, so the shell's `ScrollReset` never fires: `IdeiaAppPage` calls `scrollToY(0)` in a mount layout effect, as `EventoAppPage` does. A list row is a `Cell` with both `to` and `onClick` (the scroll save), as `AgendaAppPage`'s rows.
2. **The Ideia screen reads the list cache.** A cold link waits for the list (loading note); a failed list shows the error cell with retry; an id not in the list shows "Esta ideia não está mais disponível." with a link back. The same state covers an idea deleted elsewhere while open. While the edit sheet is open the last seen idea stays on screen (a ref), so a refetch never yanks the form away.
3. **Media management follows `origem`, not the lock.** As on the web card, image add and remove and audio record, retry and remove are offered on every idea whose `origem` is `cliente` (and not staff), even when it is locked (`isIdeiaMutable` false). Only "Editar" and "Excluir" need `isIdeiaMutable`.
4. **Editar is the nav bar trailing button** (`PhoneIconButton`, pencil, label "Editar"). **Excluir is a destructive cell** at the end of the screen that opens `PhoneConfirmSheet` (itself an action sheet), one tap fewer than an action sheet followed by a confirm. The web deletes with no confirmation; the app asks.
5. **Removing an uploaded image or the audio asks first** (`PhoneConfirmSheet`): both cannot be undone and the targets are small. Removing an image still pending in the form (not uploaded) does not ask.
6. **One image per tap, no swipe.** A thumbnail opens `HubImageViewer` with that image. PR 6 ruling 14 expected PR 8 to extend the viewer with swipe; the brief for this PR is reuse as is. Flagged for the owner. Pending images in the form are `blob:` URLs, which `sanitizeExternalUrl` turns into `#` (the viewer renders nothing), so they do not open it.
7. **Nova ideia / Editar is a `BottomSheet`** (`detents={['large']}`, `repushIfStillOpen`, the `RemarcarSheet` pattern), title from `hubIdeas:tipo.<tipo>.novo|editar`, header leading "Cancelar" (or "Concluir" once the idea exists, as the web), header trailing "Enviar" / "Salvar". Inside: Tipo as `SegmentedControl` with the `modal.tipoHint` footer, then `FormRow`s for título and descrição (errors in `error`), a links group (one `FormRow` per link, a remove accessory when there is more than one, "Adicionar link" cell), an images group (thumbnails plus "Adicionar imagem" below 10), and the audio group on create only.
8. **One form per open, and the save says what happened.** The sheet stays mounted (kit history entry) but its body, which calls `useIdeiaForm`, is keyed by an open counter, so every open starts from `editing` (or empty) and never in edit mode against an idea created in an earlier open. `save()` resolves an outcome: `created` (toast, close), `updated` (toast "Alterações salvas.", close), `partial` (stay, ruling 10), `invalid` or `failed` (stay). `dirty` is measured against the last successful save, so after a partial failure only new typing counts; "Concluir" closes without the discard confirm and invalidates the list (the failed files are dropped with their inline error already shown, as the web). The web ignores the outcome.
9. **Closing a dirty form asks** ("Descartar o que você escreveu?", `PhoneConfirmSheet`); a save in flight keeps the sheet open. The web closes at once and keeps doing so.
10. **Partial failure after create** keeps the web semantics: the sheet stays open in edit mode against the created idea, shows `hubIdeas:modal.imageUploadFailed*` inline, the trailing button becomes "Salvar" and retries only the failed files, and the list is invalidated. An audio failure after create toasts the app wording (`ideias.audioCreateFailed*`: "na ideia", not the web's "no card") and the save continues, as on the web.
11. **Errors toast.** A save, delete, image or audio failure toasts; image and audio errors also stay inline in their group (`role="alert"`), validation errors stay inline only. Success toasts: "Ideia enviada." on create, "Ideia excluída." on delete (then `navigate(<list>, { replace: true })`).
12. **List row:** `Cell` with the title as label, a subtitle of two clamped lines of description (or "Áudio" when only audio) and a meta line with the tag ("Solicitação" or "Sugestão da agência") and the image count, the status as `value`. Server order. The nav bar "+" (`PhoneIconButton variant="ink"`, label "Nova ideia") for clients only. Empty: one group with "Nenhuma ideia ainda" and, for clients, a tinted "Adicionar ideia" cell.
13. **Ideia screen layout:** the title as an in-page heading (`hub-app-ideia__title`, as Evento), tags, then groups: Descrição, Links (cells with `ExternalLink`; a link that sanitizes to `#` is a disabled cell), Imagens (three-column grid), Áudio (player, status, transcript, then cells "Tentar novamente", "Gravar novamente", "Remover áudio", and the recorder), Resposta da agência (comment, author in the footer), a "Reações" cell with the emoji summary as value that opens a `BottomSheet` listing names per emoji. Nav bar title: `hubIdeas:tipoLabel.<tipo>`.
14. **No recording support** (`isRecordingSupported()` false or `feature_briefing_audio` off): no recorder anywhere, descrição is required with `modal.descricaoRequired`; an existing audio still plays and "Remover áudio" stays (web rule).

## Review Focus

1. Spec: a create whose image upload fails keeps the idea and offers the retry; the retry sends only the failed files. Tests in Task 1 (hook) and Task 2 (sheet).
2. Spec: delete asks for confirmation; Cancel calls nothing; a failure toasts and stays on the screen. Test in Task 4.
3. Spec: an idea that is not the client's (`origem === 'agencia'`) has no Editar, no Excluir and no media controls. Test in Task 4.
4. A locked client idea (reaction, comment or status) has no Editar or Excluir but still adds images and records or removes audio. Test in Task 4.
5. The 10-image cap: with 7 images, picking 5 uploads 3; "Adicionar imagem" is gone at 10; the pending queue in the form never passes 10. Tests in Task 1 and Task 2.
6. Recording unsupported: no recorder, the descrição error is `descricaoRequired`, existing audio plays and can be removed. Tests in Tasks 2 and 4.
7. The idea disappears while open (deleted in the CRM, list refetch): "indisponível" with a link back; with the edit sheet open the screen keeps the idea until the sheet closes. Test in Task 4.
8. Staff: none of the write controls on the three screens, and no write function called. Tests in Tasks 3 and 4.

---

### Task 1: extract the Ideias logic (web behaviour unchanged)

**Files:**
- Create: `apps/hub/src/lib/ideiaView.ts`, `apps/hub/src/hooks/useHubIdeias.ts`, `useIdeiaImages.ts`, `useIdeiaAudio.ts`, `useIdeiaForm.ts`
- Create tests: `apps/hub/src/lib/__tests__/ideiaView.test.ts`, `apps/hub/src/hooks/__tests__/useIdeiaImages.test.tsx`, `useIdeiaAudio.test.tsx`, `useIdeiaForm.test.tsx`
- Modify: `apps/hub/src/pages/IdeiasPage.tsx`

**Interfaces (Produces):**

```ts
// lib/ideiaView.ts (pure: no React, no api.ts)
export const MAX_IDEIA_IMAGES = 10;
export const IDEIA_STATUS_LABEL: Record<HubIdeia['status'], string>;          // the web STATUS_LABEL
export function isIdeiaMutable(ideia: HubIdeia): boolean;                     // cliente, nova, no comment, no reactions
export function canManageIdeiaMedia(ideia: HubIdeia, readOnly: boolean): boolean; // origem cliente && !readOnly
export function groupIdeiaReactions(r: IdeiaReaction[]): { emoji: string; names: string[] }[]; // first-seen order
export function ideiaRecorderLabels(t: (key: string, fallback: string, opts?: Record<string, unknown>) => string):
  { sendLabel: string; labels: AudioRecorderLabels };                         // the web recorderLabels
export function parseIdeiaParam(raw: string | null): string | null;           // trimmed non-empty id, else null

// hooks/useHubIdeias.ts (from api.ts only fetchIdeias)
export function useHubIdeias(token: string): UseQueryResult<{ ideias: HubIdeia[] }, Error>; // key ['hub-ideias', token], the web retry rule

// hooks/useIdeiaImages.ts (api: deleteIdeiaImage; services/ideiaMedia: uploadIdeiaImage)
export function useIdeiaImages(a: { token: string; ideiaId: string; images: IdeiaImage[]; onChanged: () => void }): {
  busy: boolean; error: string | null; atCap: boolean;
  addFiles: (files: FileList | File[] | null) => Promise<void>;  // slices to the free slots, sortOrder from images.length
  remove: (fileId: number) => Promise<void>;
};

// hooks/useIdeiaAudio.ts (api: retryIdeiaTranscription, deleteIdeiaAudio; services/ideiaAudio: uploadIdeiaAudio)
export function useIdeiaAudio(a: { token: string; ideia: HubIdeia; canWrite: boolean; audioEnabled: boolean; onChanged: () => void }): {
  audio: HubIdeia['audio']; phase: RecorderPhase; busy: boolean; error: string | null;
  recording: boolean; setRecording: (v: boolean) => void;
  showRecorder: boolean; canRetry: boolean; canRemove: boolean;
  recorded: (blob: Blob, mime: string, seconds: number) => Promise<void>; // rejects as today
  retry: () => Promise<void>; remove: () => Promise<void>;
};

// hooks/useIdeiaForm.ts (api: createIdeia, updateIdeia, fetchIdeias; both upload services)
export type IdeiaSaveOutcome = 'created' | 'updated' | 'partial' | 'invalid' | 'failed';
export interface PendingIdeiaAudio { blob: Blob; mime: string; durationSeconds: number; url: string }
export function useIdeiaForm(a: {
  token: string; editing: HubIdeia | null; audioEnabled: boolean;
  onListChanged: () => void;              // web: invalidate ['hub-ideias', token]
  onCreated: () => void;                  // full success of a create (web: onSaved)
  report: (message: string) => void;      // web: window.alert, app: toast.error
  audioFailed: { withText: string; noContent: string };
}): {
  titulo: string; setTitulo: (v: string) => void; descricao: string; setDescricao: (v: string) => void;
  links: string[]; setLink: (i: number, v: string) => void; addLink: () => void; removeLink: (i: number) => void;
  tipo: 'ideia' | 'solicitacao'; setTipo: (v: 'ideia' | 'solicitacao') => void;
  errors: { titulo?: string; descricao?: string };
  current: HubIdeia | null; audioSupported: boolean; showAudio: boolean;   // showAudio = audioSupported && !current
  pendingAudio: PendingIdeiaAudio | null; rerecord: boolean; setRerecord: (v: boolean) => void;
  keepRecording: (blob: Blob, mime: string, seconds: number) => void; discardPendingAudio: () => void; audioPhase: RecorderPhase;
  pendingFiles: File[]; pendingPreviews: string[]; addPendingFiles: (f: FileList | File[] | null) => void; removePendingFile: (i: number) => void;
  uploadErr: string | null; saving: boolean; dirty: boolean;
  save: () => Promise<IdeiaSaveOutcome>; refreshCurrent: () => void;   // dirty: against the last successful save
};
```

`useIdeiaImages`, `useIdeiaAudio` and `useIdeiaForm` read their own `hubIdeas` strings with `useTranslation('hubIdeas')` (same keys and defaults as today) and use no React Query; `useHubIdeias` is the only query hook. `describeAudioError` stays inside the hooks.

- [ ] **Step 1:** `ideiaView.test.ts`: `isIdeiaMutable` false for each of agency origin, status other than `nova`, a comment, a reaction; `canManageIdeiaMedia` true for a locked client idea, false for agency or staff; reactions grouped in first-seen order with names; `parseIdeiaParam` (null, empty, spaces, a uuid). FAIL, implement, PASS.
- [ ] **Step 2:** `useIdeiaImages.test.tsx` (mock `../../api` with `deleteIdeiaImage`, `../../services/ideiaMedia` with `uploadIdeiaImage`): Review Focus 5 (7 images, 5 files, 3 uploads with sort orders 7, 8, 9); `onChanged` after success; an upload error sets `error` from the message and still clears `busy`; remove calls `deleteIdeiaImage(token, ideiaId, fileId)`. `useIdeiaAudio.test.tsx`: `showRecorder` needs write, feature and support; `canRetry` only for `failed`; `recorded` rejects on failure with the described message in `error` and resets `phase`; remove and retry call `onChanged`. FAIL, implement by moving the web blocks' state unchanged, PASS.
- [ ] **Step 3:** `useIdeiaForm.test.tsx` (mocks as the page test plus `uploadIdeiaImage`): validation (titulo; descrição or audio with support, `descricaoRequired` without); trimmed payload and `descricao: null`; create then audio upload then images; Review Focus 1 (two of three images fail: `current` becomes the created idea, `pendingFiles` holds the two, `uploadErr` is the plural message, `onCreated` not called; a second `save` calls `updateIdeia` and uploads only those two); audio failure after create calls `report` with `audioFailed.withText` (or `noContent` without descrição) and the save continues; the `rerecord` stale-blob rule (an old pending blob does not count as audio while re-recording); pending queue capped at 10; `dirty` false on open, true after typing or picking, false again after a successful save; `save()` outcomes (`invalid`, `created`, `updated`, `partial`, `failed`). FAIL, implement, PASS.
- [ ] **Step 4:** `IdeiasPage` uses the module and hooks (passing `alert` as `report`, the `hubIdeas:audio.createUploadError*` strings as `audioFailed`); markup and texts unchanged. Run `npx vitest run apps/hub/src/pages/__tests__/ideiasPage.test.tsx apps/hub/src/pages/__tests__/ideiasPage.readOnly.test.tsx apps/hub/src/services/__tests__` → PASS, zero test edits.

### Task 2: the Nova ideia / Editar sheet

**Files:** Create `apps/hub/src/app/pages/ideias/IdeiaFormSheet.tsx`, test `apps/hub/src/app/pages/ideias/__tests__/IdeiaFormSheet.test.tsx`.

**Interfaces:** Consumes Task 1. Produces `export function IdeiaFormSheet(props: { open: boolean; onOpenChange: (open: boolean) => void; editing: HubIdeia | null })`. Kit: `BottomSheet`, `GroupedList`, `FormRow`, `Cell`, `SegmentedControl`, `PhoneConfirmSheet`.

- [ ] **Step 1:** Tests (mock `api`, both services, `@mesaas/ui/AudioRecorder` and `AudioPlayer` as the web page test; `sonner`; `@mesaas/app-lifecycle`): create flow with Tipo switch changing the placeholders; Enviar with empty fields shows both errors and calls nothing; success toasts "Ideia enviada." and closes; Review Focus 1 (partial failure keeps the sheet, inline message, leading "Concluir", retry uploads only the failed files); Review Focus 5 (pending thumbnails stop at 10, "Adicionar imagem" hidden); recorded audio shows the preview with "Gravar novamente" and "Descartar"; no audio group when editing; Review Focus 6 (no recorder, `descricaoRequired`); closing dirty opens the discard confirm, Cancel keeps the text, confirm closes; `useUnsavedWork` receives `true` while dirty or saving; closing and reopening starts clean (new create after a partial failure is not in edit mode); an edit save closes the sheet with "Alterações salvas."; "Concluir" after a partial failure closes without the discard confirm and invalidates the list.
- [ ] **Step 2:** Implement. PASS.

### Task 3: the list and the route

**Files:** Create `apps/hub/src/app/pages/IdeiasRoute.tsx`, `IdeiasAppPage.tsx`, tests `apps/hub/src/app/pages/__tests__/IdeiasAppPage.test.tsx`, `IdeiasAppPage.readOnly.test.tsx`, `IdeiasRoute.test.tsx`.

**Interfaces:** `export function IdeiasRoute()`; `export function IdeiasAppPage(props: { onOpenIdeia: () => void })`. Consumes `useHubIdeias`, `IdeiaFormSheet`, `getScrollY` / `scrollToY` (`app/ui/scroller.ts`), `compactHubToken` (`lib/hubLinks.ts`), `useAppChrome`.

- [ ] **Step 1:** `IdeiasAppPage.test.tsx`: rows in server order with title, description, tag, image count and status (ruling 12); a row links to `ideias?ideia=<id>`; "+" opens the sheet; empty state with "Adicionar ideia"; loading renders no error; 4xx shows the error cell, retry refetches; the retry rule matches the web (no retry on 4xx or `login_required`). `IdeiasAppPage.readOnly.test.tsx`: no "+", empty state without the add cell. `IdeiasRoute.test.tsx`: a valid `?ideia=` renders the Ideia page (marker), an empty one the list; the list's scroll offset saved on a row tap is restored when the param goes away.
- [ ] **Step 2:** Implement. PASS.

### Task 4: the Ideia screen

**Files:** Create `apps/hub/src/app/pages/IdeiaAppPage.tsx`, `apps/hub/src/app/pages/ideias/IdeiaMediaGroups.tsx` (`IdeiaImagesGroup`, `IdeiaAudioGroup`), `ideias/ReactionsSheet.tsx`; tests `apps/hub/src/app/pages/__tests__/IdeiaAppPage.test.tsx`, `IdeiaAppPage.readOnly.test.tsx`.

**Interfaces:** `export function IdeiaAppPage(props: { ideiaId: string })`. Consumes Task 1, `IdeiaFormSheet`, `HubImageViewer` (`{ src: string; alt: string; open: boolean; onOpenChange: (open: boolean) => void }`, `app/ui/HubImageViewer.tsx`), `openInNewTab(url: string): void` (`app/ui/openExternal.ts`), `useAppChrome({ title, trailing, backTo })`.

- [ ] **Step 1:** `IdeiaAppPage.test.tsx` (mock `HubImageViewer` with a marker that shows `src`): title, tags, description, links (a `javascript:` link is a disabled cell and never calls `window.open`); a thumbnail opens the viewer with that image's URL; the audio group (player, status, transcript, retry only when `failed` with the feature); the agency comment with the author; the reactions cell opens the sheet with names per emoji; Review Focus 2 (Excluir opens the confirm, Cancel calls nothing, confirm calls `deleteIdeia`, success toasts and navigates to the list with replace, failure toasts and stays); "Editar" opens the sheet with the values; Review Focus 3 and 4; removing an image or the audio asks first (ruling 5); Review Focus 6 for the detail; Review Focus 7 (an id missing from the list, and an idea dropped by a refetch while the edit sheet is open). `useAppChrome` got `backTo` = the list path; `scrollToY` was called with 0 on mount.
- [ ] **Step 2:** `IdeiaAppPage.readOnly.test.tsx`: Review Focus 8 for a client idea with images and audio (no Editar, no Excluir, no add or remove, no recorder, no retry, viewer still opens, player still renders, no write function called).
- [ ] **Step 3:** Implement. PASS.

### Task 5: wire the route, guard, copy, CSS, docs (single owner of the shared files)

**Files:**
- Modify: `apps/hub/src/router.tsx` (`ideias` branches on `isHubAppMode()` inside `lazy`, app side `IdeiasRoute`), `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx` (remove `ideias` from `STILL_WEB`), `packages/i18n/locales/{pt,en}/hubApp.json`, `apps/hub/src/app/ui/hub-app.css`
- Create: `apps/hub/src/app/__tests__/ideiasNative.test.tsx`
- Modify: the spec ("As built: PR 8", with the one-image viewer deviation of ruling 6), `CLAUDE.md` (one bullet: `ideias` native, `?ideia=`, the extracted modules and their `api.ts` import list, the media-by-origem rule, the confirms, no `useUnsavedWork` in the hooks)

**Produces:**
- Keys (pt; en mirrors; values equal to the defaults used in Tasks 2 to 4): `"ideias": { "new", "emptyBody", "unavailable", "backToList", "deleteRow", "deleteTitle", "deleteBody", "deleteConfirm", "deleted", "deleteFailed", "created", "saveFailed", "saved", "imagesCount_one", "imagesCount_other", "audioOnly", "reactions", "description", "links", "addLink", "removeImageTitle", "removeAudioTitle", "removeAudioBody", "remove", "discardTitle", "discardConfirm", "send", "save", "openImage", "audioCreateFailed", "audioCreateFailedNoContent" }`.
- CSS: `hub-app-ideia-row__desc` (two-line clamp), `hub-app-ideia-row__meta`, `hub-app-ideia__title`, `hub-app-ideia__tags`, `hub-app-ideia__tag` (`--agency`, `--wait`, `--ok`, `--no`, `--info`), `hub-app-ideia__grid`, `hub-app-ideia__thumb`, `hub-app-ideia__thumb-remove` (44px hit area), `hub-app-ideia__audio`, `hub-app-ideia__note`, `hub-app-ideia__error`.

- [ ] **Step 1:** Guard test: replace `PageHeader`, `ListSkeleton` and the web `IdeiasPage` with `web:*` markers, render the list, the Ideia screen and the open sheet with data, fail if a marker appears or the native content is missing. Update `appNativeRoutes.test.tsx`, wire the router, add keys and classes. Run `appNativeRoutes`, `hubAppCss.test.ts`, `packages/i18n` → PASS.
- [ ] **Step 2:** Docs.
- [ ] **Step 3:** Gates, all green: `npm run lint`, `npm run format:check`, the five `tsc` commands of `CLAUDE.md`, `npm run test`, `TZ=UTC npx vitest run apps/hub`.

## Execution order

Wave A: Task 1 (any time, on `main`). Wave B, after PR 6: Task 2. Wave C in parallel: Tasks 3 and 4. Then Task 5, after PRs 6 and 7.

## Browser check (controller)

Against staging at `/hub/app`, light and dark, 390 wide, with a client that has a mutable idea with three images and audio, a locked idea, an agency suggestion with comment and reactions, and an idea with only audio: list rows and "+"; create with two images and a recording (the microphone permission on the Hub route); a forced image failure (offline after create) and the retry; edit; delete with the confirm; image viewer and its Back; remove image and audio with the confirms; reactions sheet; Back from Ideia to the list at the same scroll; a cold `?ideia=` link; staff view. The Browser pane has no microphone: check recording in simulator Safari or record it as unverified in "As built".

## Two commits

1. `refactor(hub): extrai a lógica de Ideias para hooks` (Task 1)
2. `feat(hub): Ideias nativas no app Mesaas Hub (PR 8)` (Tasks 2 to 5)
