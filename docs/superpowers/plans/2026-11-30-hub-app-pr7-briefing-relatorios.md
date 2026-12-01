# Hub app PR 7: native Briefing and Relatórios

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, Briefing (answers with autosave and audio) and Relatórios (list and the two viewers) are built with `@mesaas/ios-kit`; the web Hub does not change.

**Architecture:** The answer logic that lives inline in `QuestionItem` (800 ms debounce, abort of the superseded save, flush before an audio action, server reconciliation, `useUnsavedWork`) and the tab and section grouping of `BriefingPage` move to two hooks; the PDF download duplicated in `Relatorios` and `RelatorioView` and their two `formatMonth` copies move to one hook and one lib function. The web pages use them with their tests untouched. Native pages then replace the web ones in app mode. The report itself (block document or legacy HTML) and the audio recorder and player are content components reused as they are.

**Tech Stack:** React 19, React Router v7, TanStack Query, `@mesaas/ios-kit`, `@mesaas/report-blocks`, `@mesaas/ui` (`AudioRecorder`, `AudioPlayer`), i18n namespace `hubApp` (plus the existing `hubBriefing`, `hubReports`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (section 3b: "Sections under Mais" rows Briefing and Relatórios; "Content the app shows but does not redraw"; "Rules for every app screen"; Delivery order item 7). Mockups: https://claude.ai/artifact/GaLZhYRNUjMUWJZCS9hxJY

**Depends on:** PR 6 merged (it edits the same shared files: `navModel.ts`, `router.tsx`, `hubApp.json`, `hub-app.css`, `appNativeRoutes.test.tsx`, `CLAUDE.md`, the spec). Tasks 1 and 2 touch none of them and may be built before, on their own branch.

## Global Constraints

- Frontend only. No migration, no edge function, no new `hub-*` endpoint, no new query key (`['hub-briefing', token]`, `['hub-report-list', token]`, `['hub-report-html', token, month]`, `['hub-report-doc', token, docId]` as today).
- The web Hub's existing tests pass **unmodified**: `apps/hub/src/pages/__tests__/briefingPage.test.tsx`, `briefingPage.readOnly.test.tsx`, `Relatorios.test.tsx`, `RelatorioDocPage.test.tsx`, `RelatorioPrintPage.test.tsx`.
- Extracted modules live in `apps/hub/src/hooks/` or `apps/hub/src/lib/` and import nothing from `src/app/` or `@mesaas/ios-kit`. Closed `api` mocks: `useBriefingAnswer` imports from `api.ts` only `retryBriefingTranscription` and `deleteBriefingAudio` (the text save is injected as `onSave`), and from `services/briefingAudio` only `uploadBriefingAudio` and `describeAudioError`; `useReportPdf` imports only `fetchReportPdfUrl`.
- No file outside `src/app/` statically imports from `src/app/` or `@mesaas/ios-kit` (`appChunkBoundary.test.ts`).
- App screens: kit patterns only (`GroupedList`, `Cell`, `ChipRow`, `PickerSheet`, `PhoneConfirmSheet`, `FormRow`). No `hub-card`, no `hub-btn-*`, no `PageHeader`, `ScrollableTabs`, skeleton components. Icons `lucide-react`. `AudioRecorder`, `AudioPlayer`, `BlockRenderer` and the sandboxed legacy iframe are the allowed content components.
- No large title on these screens (owner's ruling in PR 6): the title is in `HubNavBar`.
- Copy: pt and en in `packages/i18n/locales/{pt,en}/hubApp.json`, identical key shape; reuse `hubBriefing` / `hubReports` keys wherever the text exists. No em dashes.
- CSS only in `apps/hub/src/app/ui/hub-app.css`, selectors starting with `html[data-hub-app]`, classes prefixed `hub-app-`. No colour that works in one theme only.
- The legacy report iframe keeps `sandbox=""`. Nothing from report data is injected as HTML outside it.
- Typed text not saved, a save in flight, and an audio upload or transcription in progress hold `useUnsavedWork` (already inside the extracted hook, as today). Never `useBlocker`.
- Staff (`useReadOnly()`): answers read-only, no recorder, no "Tentar novamente", no "Remover áudio". A test.
- Implementers: no commits beyond what the controller allows, no dev servers, no `supabase` commands, no deploys. Formatters scoped to the files each task owns.

## Rulings

1. **Choosing among briefings is a cell, not the nav bar title.** The spec opens a `PickerSheet` from the nav bar title; `HubNavBar`'s title is plain text and stays so. With more than one briefing the screen starts with one cell, "Briefing" with the active title as its value, that opens the `PickerSheet`. With one briefing the cell is not shown.
2. **Sections are a `ChipRow`** (it scrolls sideways; a `SegmentedControl` does not fit five or more sections). One chip selected; hidden with one section. Changing briefing resets the section to the first, as on the web.
3. **One question, one block:** the question text as a label, then a group with the multi-line field (grows with the text, minimum three lines) and, under it, the saving / saved / error line (`hubBriefing:question.*`, `aria-live="polite"`). When there is audio: the `AudioPlayer`, the transcription status line, and the cells "Tentar novamente" (only while not `done`, with `feature_briefing_audio`) and "Remover áudio" (destructive). Then the `AudioRecorder` when `feature_briefing_audio` is on and `isRecordingSupported()`.
4. **"Remover áudio" asks first** with `PhoneConfirmSheet` (the web removes at once; the recording cannot be recovered and the cell sits under the thumb).
5. **Audio errors show inline and as a toast**; the save error stays inline only (it is the status line and repeats on every keystroke).
6. **The audio components keep their own look through `HUB_AUDIO_VARS`**, which the content mapping of PR 3 feeds with kit colours (`--hub-primary`, `--hub-primary-fg`, `--hub-tx2`, `--hub-tx3`, `--hub-bd`, `--hub-bd2`, `--hub-soft`, `--hub-txt` are mapped; `--hub-r-ctl` is not: Task 3 adds it to the mapping in `hub-app.css`, 12px). No new audio UI.
7. **Relatórios list:** one `GroupedList` per year (from the item's `month`), newest first as the server sends. A block report: label = title, subtitle = month, opens `relatorios/doc/<id>`. A legacy report: label = month, subtitle = "Gerado em <data>" when present, value = "Pronto" or "Em preparação"; ready with HTML opens `relatorios/<month>`; ready with PDF only downloads the PDF on tap (download icon instead of the chevron); not ready is a plain row.
8. **Both viewers hide the tab bar** (reading screens) and set the nav bar title: the month for a legacy report, the document title for a block report. `routeInfo('relatorios/<x>')` and `routeInfo('relatorios/doc/<id>')` get `parent: 'relatorios'`.
9. **"Baixar PDF" is the nav bar trailing button of the legacy viewer only** (block reports have no PDF in the Hub today). A failed download toasts `reports.pdfFailed` (the web fails silently and keeps doing so).
10. **The report is a document on paper.** The block document and the legacy iframe sit on a white sheet with their own colours in both themes, edge to edge under the nav bar; the app chrome around them follows the theme. The block document may be wider than the phone: the sheet scrolls sideways inside itself, the page does not.
11. **The legacy iframe fills the screen under the nav bar** (`height: calc(100dvh - <nav bar and safe areas>)`) and scrolls inside itself, as the web one does at `80vh`.
12. **`formatMonth` gets one home** (`lib/reportMonth.ts`), used by the web list, the web viewer and the app.

## Review Focus

1. Typing, then tapping "Gravar áudio" or "Tentar novamente" before the 800 ms debounce fires: the pending text is saved first; if that save fails the audio action does not start and `question.saveTextError` shows. Test in Task 1 (the web tests already cover it through the page; the hook test pins it directly).
2. A slow save superseded by a newer edit: the old request is aborted and never overwrites the newer text or the status. Test in Task 1.
3. A refetch while the user is typing must not replace the field; a refetch after a failed upload that actually landed must bring the server's text. Test in Task 1.
4. Switching section or briefing with an unsaved edit in flight: the question unmounts; the debounced save must still fire or be flushed, not be dropped. The web has the same behaviour today: the test pins whatever the web does, and the hook must not make it worse (flush on unmount only if the web already does).
5. A legacy report whose HTML fails to load, and a PDF link that fails: error cell with retry, toast for the PDF, never a blank screen. Test in Task 5.

---

### Task 1: extract the Briefing logic (web behaviour unchanged)

**Files:**
- Create: `apps/hub/src/hooks/useBriefingAnswer.ts`, `apps/hub/src/hooks/useBriefingGroups.ts`
- Create tests: `apps/hub/src/hooks/__tests__/useBriefingAnswer.test.tsx`, `useBriefingGroups.test.ts`
- Modify: `apps/hub/src/pages/BriefingPage.tsx`

**Interfaces (Produces):**

```ts
// hooks/useBriefingGroups.ts
export interface BriefingSection { name: string; questions: BriefingQuestion[] }
export function groupBySection(questions: BriefingQuestion[], generalLabel: string): BriefingSection[]; // pure
export function useBriefingGroups(briefings: HubBriefing[], generalLabel: string): {
  briefingIndex: number; setBriefingIndex: (i: number) => void;   // also resets the section to 0
  sectionIndex: number; setSectionIndex: (i: number) => void;
  activeBriefing: HubBriefing | undefined; sections: BriefingSection[];
  hasBriefingTabs: boolean; hasSectionTabs: boolean; visibleQuestions: BriefingQuestion[];
};

// hooks/useBriefingAnswer.ts
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type TranscriptionKind = 'done' | 'pending' | 'failed' | null;
export function useBriefingAnswer(args: {
  token: string; question: BriefingQuestion; readOnly: boolean;
  onSave: (answer: string, signal: AbortSignal) => Promise<void>;
  onAudioChanged: () => void;
  messages: { saveTextError: string; uploadFailed: string; transcribeFailed: string; removeFailed: string };
}): {
  answer: string; status: SaveStatus; change: (value: string) => void;
  audio: BriefingAudio | null; transcription: TranscriptionKind;
  audioError: string | null; phase: RecorderPhase; busyAction: 'retry' | 'remove' | null; locked: boolean;
  recorded: (blob: Blob, mime: string, durationSeconds: number) => Promise<void>; // rejects as today
  retry: () => Promise<void>; remove: () => Promise<void>;
};
```

`HubBriefing` is whatever type `fetchBriefing` returns per briefing today (use the existing one; do not add a type).

- [ ] **Step 1:** `useBriefingGroups.test.ts` (grouping keeps question order, the general label for a null section, index clamping when a refetch shortens the list, briefing change resets the section). FAIL, implement, PASS.
- [ ] **Step 2:** `useBriefingAnswer.test.tsx` with fake timers (mock `../../api` with `retryBriefingTranscription`, `deleteBriefingAudio`; mock `../../services/briefingAudio` as the page tests do): Review Focus 1, 2 and 3; `locked` during upload and retry; `remove` clears the audio and calls `onAudioChanged`; `useUnsavedWork` receives `true` while dirty, saving or locked (mock `@mesaas/app-lifecycle`); read-only ignores `change`. FAIL, implement by moving `QuestionItem`'s state and handlers unchanged, PASS.
- [ ] **Step 3:** `BriefingPage` and its `QuestionItem` use the hooks; markup and texts unchanged. Pin Review Focus 4 by reading what the page does on unmount today and writing that as a hook test. Run: `npx vitest run apps/hub/src/pages/__tests__/briefingPage.test.tsx apps/hub/src/pages/__tests__/briefingPage.readOnly.test.tsx` → PASS, zero test edits.

### Task 2: extract the report helpers

**Files:** Create `apps/hub/src/lib/reportMonth.ts`, `apps/hub/src/hooks/useReportPdf.ts`, tests `apps/hub/src/lib/__tests__/reportMonth.test.ts`, `apps/hub/src/hooks/__tests__/useReportPdf.test.tsx`; modify `apps/hub/src/pages/Relatorios.tsx`, `apps/hub/src/pages/RelatorioView.tsx`.

**Produces:**

```ts
export function formatMonth(month: string, locale?: string): string;            // 'YYYY-MM' → "Novembro de 2026"
export function reportYear(month: string): string;                              // 'YYYY'
export function useReportPdf(token: string): { download: (month: string) => Promise<void>; pendingMonth: string | null }; // rejects on failure
```

- [ ] **Step 1:** Tests (capitalised month in pt and en; `download` builds the temporary anchor with `relatorio-<month>.pdf`, `target=_blank`, `rel=noopener noreferrer`, and rejects when `fetchReportPdfUrl` rejects). FAIL, implement, PASS.
- [ ] **Step 2:** The two web pages use them and keep swallowing the rejection (`.catch(() => {})`). Run: `npx vitest run apps/hub/src/pages/__tests__/Relatorios.test.tsx apps/hub/src/pages/__tests__/RelatorioDocPage.test.tsx` → PASS, zero test edits.

### Task 3: nav model, copy and CSS (single owner of the shared files)

**Files:** Modify `apps/hub/src/app/ui/navModel.ts` and its test, `packages/i18n/locales/{pt,en}/hubApp.json`, `apps/hub/src/app/ui/hub-app.css`.

**Produces:**
- `routeInfo('relatorios/2026-11')` and `routeInfo('relatorios/doc/abc')` → `{ tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.relatorios', parent: 'relatorios' }`.
- Keys (pt; en mirrors): `"briefing": { "pick": "Briefing", "pickTitle": "Escolher briefing", "sections": "Seções", "removeAudioTitle": "Remover o áudio?", "removeAudioBody": "A gravação desta resposta será apagada.", "removeAudioConfirm": "Remover", "loadError": "Não foi possível carregar o briefing.", "retry": "Tentar novamente" }`, `"reports": { "pdfFailed": "Não foi possível baixar o PDF. Tente de novo.", "downloadPdf": "Baixar PDF", "preparing": "Em preparação", "retry": "Tentar novamente", "back": "Ver os relatórios" }`.
- The content mapping block of `hub-app.css` gains `--hub-r-ctl: 12px` (ruling 6).
- CSS classes: `hub-app-briefing__question`, `hub-app-briefing__field`, `hub-app-briefing__status` (+ `--error`), `hub-app-briefing__audio`, `hub-app-briefing__note`, `hub-app-report-sheet` (white ground, dark text, `overflow-x: auto`, bleeding to the screen edges), `hub-app-report-frame` (the iframe: full width, height from ruling 11, no border).

- [ ] **Step 1:** `navModel` tests first, then keys and classes. Run `navModel.test.ts`, `hubAppCss.test.ts`, `packages/i18n` → PASS.

### Task 4: native Briefing

**Files:**
- Create: `apps/hub/src/app/pages/BriefingAppPage.tsx`, `apps/hub/src/app/pages/briefing/QuestionBlock.tsx`
- Create tests: `apps/hub/src/app/pages/__tests__/BriefingAppPage.test.tsx`, `BriefingAppPage.readOnly.test.tsx`

**Interfaces:** Consumes Task 1 and Task 3. Produces `export function BriefingAppPage()`.

- [ ] **Step 1:** `BriefingAppPage.test.tsx` (mock `api`, `services/briefingAudio`, `@mesaas/ui/AudioPlayer` and `@mesaas/ui/AudioRecorder` as the web page tests do):
  - one briefing: no picker cell; two: the cell shows the active title, the sheet lists both, picking the other shows its questions and resets the section;
  - sections as chips, hidden with one; picking a chip shows only its questions;
  - typing calls `submitBriefingAnswer` after 800 ms with the latest text, the status line goes "saving" then "saved", a failure shows `hubBriefing:question.saveError`;
  - with audio: the player, the status line for `done` / `pending` / `failed`, "Tentar novamente" only when not `done` and the feature is on;
  - "Remover áudio" opens the confirm sheet; cancel calls nothing; confirm calls `deleteBriefingAudio` (ruling 4); a failure shows inline and toasts;
  - the recorder renders only with `feature_briefing_audio` and recording support; a recorded blob runs the upload; an upload failure shows inline and toasts;
  - loading renders no error, a failed load shows the error cell and retry refetches, no briefings shows `hubBriefing:page.noBriefings`, an empty section shows `page.noQuestions`.
- [ ] **Step 2:** `BriefingAppPage.readOnly.test.tsx`: fields `readOnly`, no recorder, no retry, no remove.
- [ ] **Step 3:** Implement. Tests PASS.

### Task 5: native Relatórios

**Files:**
- Create: `apps/hub/src/app/pages/RelatoriosAppPage.tsx`, `RelatorioLegacyAppPage.tsx`, `RelatorioDocAppPage.tsx`
- Create tests: `apps/hub/src/app/pages/__tests__/RelatoriosAppPage.test.tsx`, `RelatorioLegacyAppPage.test.tsx`, `RelatorioDocAppPage.test.tsx`

**Interfaces:** Consumes Task 2 and Task 3; `useAppChrome({ title, trailing, hideTabBar })`.

- [ ] **Step 1:** `RelatoriosAppPage.test.tsx`: groups by year in server order; the four row kinds of ruling 7 (block report link, legacy with HTML link, legacy PDF-only calls `fetchReportPdfUrl` on tap and a rejection toasts `reports.pdfFailed`, not-ready is not interactive and reads "Em preparação"); empty and error-with-retry states.
- [ ] **Step 2:** `RelatorioLegacyAppPage.test.tsx`: `useAppChrome` got the formatted month as title and `hideTabBar: true`; the iframe has `sandbox=""` and the `srcDoc`; the trailing "Baixar PDF" calls the download and a rejection toasts; a failed load shows the error cell with retry and a link back (Review Focus 5). `RelatorioDocAppPage.test.tsx` (mock `@mesaas/report-blocks/BlockRenderer` with a marker): title from the document, `BlockRenderer` receives `mode="view"` and the workspace language, a document without `data_snapshot` renders the unavailable state, error with retry.
- [ ] **Step 3:** Implement. Tests PASS.

### Task 6: wire the routes, guard, docs

**Files:**
- Modify: `apps/hub/src/router.tsx` (`briefing`, `relatorios`, `relatorios/doc/:docId`, `relatorios/:month` branch on `isHubAppMode()` inside `lazy`), `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx` (remove the four from `STILL_WEB`)
- Create: `apps/hub/src/app/__tests__/briefingRelatoriosNative.test.tsx`
- Modify: the spec ("As built: PR 7", with the picker-cell deviation of ruling 1), `CLAUDE.md` (one bullet: the routes now native, the two hooks and their `api.ts` import rules, the report-on-paper rule, the confirm on "Remover áudio")

- [ ] **Step 1:** Guard test: replace `PageHeader`, `ScrollableTabs` and the skeleton components with `web:*` markers, render the five app pages with data, fail if a marker appears or the native content is missing. Update `appNativeRoutes.test.tsx`, wire the router. PASS.
- [ ] **Step 2:** Docs.
- [ ] **Step 3:** Gates, all green: `npm run lint`, `npm run format:check`, the five `tsc` commands of `CLAUDE.md`, `npm run test`, `TZ=UTC npx vitest run apps/hub`.

## Execution order

Wave A in parallel: Tasks 1, 2, 3. Wave B in parallel: Tasks 4, 5. Then Task 6.

## Browser check (controller)

Against staging at `/hub/app`, light and dark, 390 wide, with a client that has two briefings (one with three sections), an answer with audio in each transcription state, a block report, a legacy report with HTML and PDF, and a legacy one still in preparation: typing and the status line, the field growing, the picker and the chips, recording (the microphone permission on the Hub route; `vercel.json`'s `Permissions-Policy` must allow it there), retry and remove with the confirm sheet; the list by year; the block report on its white sheet in dark mode with sideways scroll inside the sheet only; the legacy iframe filling the screen; "Baixar PDF"; Back from each viewer to the list. Staff view of Briefing. The Browser pane has no microphone: check recording in simulator Safari or record it as unverified in "As built".

## Two commits

1. `refactor(hub): extrai a resposta do Briefing e o download de relatórios` (Tasks 1 and 2)
2. `feat(hub): Briefing e Relatórios nativos no app Mesaas Hub (PR 7)` (Tasks 3 to 6)
