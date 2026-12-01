# PR 7 phase 2: shared-file edits waiting for PR 6

Phase 1 (this branch) builds the extractions and the native pages in new files only. The edits
below touch files PR 6 also edits, so they are applied after PR 6 merges and this branch is
rebased on `origin/main`. Every pt string below is byte-identical to the default value the
native pages already pass to `t()`, so the phase-1 tests keep passing once the keys exist.

## 1. `apps/hub/src/app/ui/navModel.ts` (plan ruling 8)

`routeInfo('relatorios/<anything>')` (the legacy viewer `relatorios/:month` and the block viewer
`relatorios/doc/:docId`) returns `{ tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.relatorios', parent: 'relatorios' }`.
`routeInfo('relatorios')` and `routeInfo('briefing')` keep `parent: 'mais'`.

Sketch, before the `MAIS_SECTIONS` lookup:

```ts
if (first === 'relatorios' && second) {
  return { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.relatorios', parent: 'relatorios' };
}
```

`apps/hub/src/app/ui/__tests__/navModel.test.ts`: the two existing cases
`'relatorios/doc/abc'` and `'relatorios/2026-10'` change their expected `parent` from `'mais'`
to `'relatorios'`.

## 2. `packages/i18n/locales/{pt,en}/hubApp.json`

Two new top-level blocks, same key shape in both files.

pt:

```json
"briefing": {
  "pick": "Briefing",
  "pickTitle": "Escolher briefing",
  "sections": "Seções",
  "removeAudioTitle": "Remover o áudio?",
  "removeAudioBody": "A gravação desta resposta será apagada.",
  "removeAudioConfirm": "Remover",
  "loadError": "Não foi possível carregar o briefing.",
  "retry": "Tentar novamente"
},
"reports": {
  "pdfFailed": "Não foi possível baixar o PDF. Tente de novo.",
  "downloadPdf": "Baixar PDF",
  "preparing": "Em preparação",
  "retry": "Tentar novamente",
  "back": "Ver os relatórios"
}
```

en:

```json
"briefing": {
  "pick": "Briefing",
  "pickTitle": "Choose a briefing",
  "sections": "Sections",
  "removeAudioTitle": "Remove the audio?",
  "removeAudioBody": "The recording of this answer will be deleted.",
  "removeAudioConfirm": "Remove",
  "loadError": "Could not load the briefing.",
  "retry": "Try again"
},
"reports": {
  "pdfFailed": "Could not download the PDF. Try again.",
  "downloadPdf": "Download PDF",
  "preparing": "Being prepared",
  "retry": "Try again",
  "back": "See the reports"
}
```

Keys added by the Task 4 and Task 5 implementers beyond these are listed in section 7.

## 3. `apps/hub/src/app/ui/hub-app.css`

a) In the content mapping block (`html[data-hub-app] .hub-root { ... }`, section 3), after
`--hub-r-card: 16px;` (plan ruling 6):

```css
--hub-r-ctl: 12px;
```

b) New section (exact rules: see section 8, filled in from the native pages' class usage).

## 4. `apps/hub/src/router.tsx`

`briefing`, `relatorios`, `relatorios/doc/:docId` and `relatorios/:month` choose the page inside
`lazy` by `isHubAppMode()`, the same way `mensagens` does: app mode imports
`./app/pages/BriefingAppPage` (`BriefingAppPage`), `./app/pages/RelatoriosAppPage`
(`RelatoriosAppPage`), `./app/pages/RelatorioDocAppPage` (`RelatorioDocAppPage`) and
`./app/pages/RelatorioLegacyAppPage` (`RelatorioLegacyAppPage`); web mode keeps today's imports.

## 5. `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx`

Remove `'briefing'`, `'relatorios'`, `'relatorios/doc/:docId'` and `'relatorios/:month'` from
`STILL_WEB`, and add the four app modules to the test's marker mocks the way the other native
routes are (read the file: each native route mocks its app page module with a marker).

## 6. Docs

- Spec `docs/superpowers/specs/2026-11-27-hub-client-app-design.md`: new section "As built: PR 7"
  (deviation: the briefing picker is a top cell that opens a `PickerSheet`, not the nav bar
  title, ruling 1, owner not yet confirmed, the cell lives alone in
  `app/pages/briefing/BriefingPicker.tsx`; "Remover áudio" asks first; reports sit on a white
  sheet in both themes; the controller rulings recorded in the ledger).
- `CLAUDE.md`: one bullet "App Mesaas Hub, Briefing e Relatórios (PR 7 de 11)": the routes now
  native, `useBriefingAnswer` / `useBriefingGroups` / `useReportPdf` / `lib/reportMonth.ts` and
  their `api.ts` import rules (closed mocks), the report-on-paper rule and the legacy iframe
  keeping `sandbox=""`, the confirm on "Remover áudio", the guard test
  `briefingRelatoriosNative.test.tsx`.

## 7. Extra i18n keys from Tasks 4 and 5

Briefing: none. Relatórios, in the `reports` block:

| key                   | pt                        | en                    |
| --------------------- | ------------------------- | --------------------- |
| `reports.unavailable` | `Relatório indisponível.` | `Report unavailable.` |
| `reports.loading`     | `Carregando relatório...` | `Loading report...`   |

So the final `reports` block is: `pdfFailed`, `downloadPdf`, `preparing`, `retry`, `back`, `unavailable`, `loading`.

## 8. CSS rules from Tasks 4 and 5

Append to `hub-app.css` as two new sections, after the existing page sections.

### Briefing

```css
/* ---- Briefing ---- */
html[data-hub-app] .hub-app-briefing {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 12px;
}
html[data-hub-app] .hub-app-briefing__sections {
  margin: 0 calc(-1 * var(--phone-gutter));
  padding: 0 var(--phone-gutter);
}
html[data-hub-app] .hub-app-briefing__questions {
  display: flex;
  flex-direction: column;
  gap: 24px;
}
html[data-hub-app] .hub-app-briefing__empty {
  margin: 24px 0;
  color: var(--phone-label-secondary);
  font-size: var(--phone-text-subhead);
}
html[data-hub-app] .hub-app-briefing__block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
html[data-hub-app] .hub-app-briefing__question {
  display: block;
  padding: 0 4px;
  color: var(--phone-label);
  font-size: var(--phone-text-subhead);
  font-weight: 600;
  line-height: 1.35;
}
html[data-hub-app] .hub-app-briefing__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 16px 8px;
}
html[data-hub-app] .hub-app-briefing__input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  /* Three lines minimum; the page's layout effect grows it with the text. */
  min-height: calc(3 * 1.4em + 4px);
  min-height: calc(3lh + 4px);
  padding: 2px 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--phone-label);
  /* 17px: under 16px iOS zooms the page on focus. */
  font: inherit;
  font-size: var(--phone-text-body);
  line-height: 1.4;
  resize: none;
  overflow: hidden;
}
html[data-hub-app] .hub-app-briefing__input::placeholder {
  color: var(--phone-label-secondary);
  opacity: 0.7;
}
html[data-hub-app] .hub-app-briefing__input:disabled {
  opacity: 0.6;
}
html[data-hub-app] .hub-app-briefing__status {
  min-height: 1.3em;
  margin: 0;
  color: var(--phone-label-secondary);
  font-size: var(--phone-text-footnote);
  line-height: 1.3;
}
html[data-hub-app] .hub-app-briefing__status--saved {
  color: var(--phone-label-secondary);
}
html[data-hub-app] .hub-app-briefing__status--error {
  color: var(--phone-destructive);
}
/* The audio error sits under the group, aligned with the group's text. */
html[data-hub-app] .hub-app-briefing__block > .hub-app-briefing__status--error {
  padding: 0 16px;
}
html[data-hub-app] .hub-app-briefing__audio {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  color: var(--phone-label);
}
html[data-hub-app] .hub-app-briefing__player {
  width: 100%;
}
html[data-hub-app] .hub-app-briefing__note {
  margin: 0;
  color: var(--phone-label-secondary);
  font-size: var(--phone-text-footnote);
  line-height: 1.3;
}
html[data-hub-app] .hub-app-briefing__note--error {
  color: var(--phone-destructive);
}
```

Notes:

- `.hub-app-briefing__field` and `.hub-app-briefing__audio` are `<li class="phone-cell ...">`
  rows inside the kit `GroupedList`, so they inherit the cell background, separators and radius.
- The two `min-height` declarations are a fallback pair: browsers without the `lh` unit keep the
  `em` one (it comes first, so `lh` wins where supported).
- `--hub-r-ctl: 12px` in the content mapping (pending file section 3a) is still needed for the
  audio components' radius (`HUB_AUDIO_VARS`).

### Relatórios

The nav bar is a literal `min-height: 44px` plus `env(safe-area-inset-top)`; `<main class="hub-app-content px-4 pt-2 pb-6">` pads 16px / 8px / 24px, which the sheet cancels. If PR 6 changes the nav bar height or `main`'s padding, adjust the `calc()`s and the sheet margin.

```css
/* ---- Relatórios ---- */
html[data-hub-app] .hub-app-report-empty,
html[data-hub-app] .hub-app-report-note {
  margin: 24px 0;
  color: var(--phone-label-secondary);
  font-size: 15px;
}
html[data-hub-app] .hub-app-report-download {
  flex-shrink: 0;
  color: var(--phone-label-secondary);
}
/* The report is a document on paper: white with its own dark ink in both themes (ruling 10).
   The report-blocks styles inherit colour in the default theme, so pinning it here is enough. */
html[data-hub-app] .hub-app-report-sheet {
  margin: -8px -16px -24px;
  background: #ffffff;
  color: #12151a;
  color-scheme: light;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
}
html[data-hub-app] .hub-app-report-sheet__doc {
  padding: 16px;
  min-width: min-content;
}
/* A short block document still fills the screen under the nav bar, so the themed background
   never shows below the paper. Same height as the legacy frame. */
html[data-hub-app] .hub-app-report-sheet:not(.hub-app-report-sheet--frame) {
  box-sizing: border-box;
  min-height: calc(
    100dvh - 44px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)
  );
}
/* report-blocks/styles.css has one dark-host rule, `[data-theme='dark'] .rb-health` (0,2,0),
   which would repaint the health card for dark paper inside the white sheet (the app sets
   data-theme on <html>). Re-declare the light values (styles.css `.rb-health, ...` block);
   specificity (0,3,1) beats it. Themed documents get these same values in dark already. */
html[data-hub-app] .hub-app-report-sheet .rb-health {
  --rb-health-great: #166534;
  --rb-health-good: #15703a;
  --rb-health-avg: #57534e;
  --rb-health-bad: #b03a0a;
  --rb-health-worst: #b91c1c;
  --rb-health-fill-great: #22c55e;
  --rb-health-fill-good: #4ade80;
  --rb-health-fill-avg: #a8a29e;
  --rb-health-fill-bad: #f5a342;
  --rb-health-fill-worst: #f55a42;
  --rb-health-track: rgba(0, 0, 0, 0.09);
  --rb-health-ring: var(--rb-surface, var(--rb-bg, #ffffff));
  --rb-health-line: var(--rb-border, rgba(0, 0, 0, 0.08));
  --rb-health-link: var(--rb-accent-text, var(--rb-accent, inherit));
}
/* Legacy report: the iframe fills the screen under the nav bar and scrolls inside itself
   (ruling 11). The page itself does not scroll. */
html[data-hub-app] .hub-app-report-sheet--frame {
  overflow: hidden;
}
html[data-hub-app] .hub-app-report-frame {
  display: block;
  width: 100%;
  height: calc(100dvh - 44px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  border: 0;
  background: #ffffff;
}
```

## Expected phase-1 reds

None in phase 1 (no test checks that a class used in TSX exists in CSS; the phase-1 tests assert
the pt defaults).

**Phase-2 red to fix with the CSS:** `apps/hub/src/app/ui/__tests__/hubAppCss.test.ts`, test
"only defines hub-app- classes", takes the last compound of each selector and accepts only
`hub-app-*`, `phone-*`, `hub-root`, `hub-card`. The rule
`html[data-hub-app] .hub-app-report-sheet .rb-health` ends in `rb-health` and fails it. The
variables must sit on `.rb-health` itself to beat `[data-theme='dark'] .rb-health`, so widen the
guard's context regex to also accept `rb-health` (report-blocks content restyled on the white
sheet, the same reason `hub-card` is allowed), with a comment saying so:
`/^(phone-|hub-root$|hub-card$|rb-health$)/`.

Cross-check done at the end of phase 1: every `hubApp` key the native pages use is in sections 2
and 7 with identical pt text; every reused `hubBriefing:` / `hubReports:` key exists in pt and en;
every `hub-app-briefing*` / `hub-app-report*` class in the TSX has a rule in section 8.

## Router state contract (Relatórios)

The list passes `{ has_pdf }` as router `state` to `relatorios/<month>`; the legacy viewer hides "Baixar PDF" only when `has_pdf === false` (deep link keeps it).

## Open items for the browser check

- Briefing: the textarea growing and the `lh` unit in iOS WebKit; the sections `ChipRow` bleed (`--phone-gutter`) against `main`'s 16px padding (no double bleed, first chip not clipped); audio components inside a `phone-cell`.
- Relatórios: the legacy iframe height in WebKit; the block sheet's sideways scroll (may never trigger with `.rb-grid` max-width 880px); the health block in dark mode on the white sheet; tablets cap the sheet at the 680px column (not full bleed); the staff banner pushes the full-height iframe down so the page scrolls a little.
- Recording needs a microphone (simulator Safari), the Browser pane has none.
