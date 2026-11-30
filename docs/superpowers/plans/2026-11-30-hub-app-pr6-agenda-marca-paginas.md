# Hub app PR 6: native Agenda, Marca and Páginas

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, Agenda (list, event screen, reschedule sheet), Marca and Páginas (list and page) are built with `@mesaas/ios-kit`; the web Hub does not change.

**Architecture:** The list logic inline in `AgendaPage` (merge, sort, past/future split, deep-link fetch), the three mutations wired in `AgendaCard` and the validation in `RemarcarDialog` move to hooks and one pure file that the web components and the app share. The page body renderer of `PaginaPage` moves to a shared content component (the spec's "content the app shows but does not redraw"). Native pages then replace the web ones in app mode: a grouped agenda list that pushes an Evento screen, a Marca list, and a Páginas list that pushes the page under the nav bar.

**Tech Stack:** React 19, React Router v7, TanStack Query, `@mesaas/ios-kit`, i18n namespace `hubApp` (plus the existing `hubAgenda`, `hubBrand`, `hubPages`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (section 3b: "Sections under Mais" rows Agenda, Marca, Páginas; "Content the app shows but does not redraw"; "Rules for every app screen"; Delivery order item 6). Mockups: https://claude.ai/artifact/E5hspkskATXvGAX3NP66fV

**Depends on:** PR 5 merged. This PR edits files PR 5 also edits (`navModel.ts`, `router.tsx`, `hubApp.json`, `hub-app.css`, `appNativeRoutes.test.tsx`, `AppChromeContext.tsx` consumers, `CLAUDE.md`, the spec). Branch from `main` after PR 5 is in.

## Global Constraints

- Frontend only. No migration, no edge function, no new `hub-*` endpoint, no new query key (`hubAgendaQuery`, `hubAgendaItemQuery`, `hubAgendaPeriodoPrefix`, `['hub-brand', token]`, `['hub-pages', token]`, `['hub-page', token, pageId]` as today).
- The web Hub's existing tests pass **unmodified**: no edit to `apps/hub/src/pages/__tests__/AgendaPage.test.tsx`, `PaginaPage.test.tsx`, `apps/hub/src/pages/agenda/__tests__/*`, nor to the guest invite page tests under `apps/hub/src/pages/convite/` (it uses `AgendaCardView`, which this PR does not touch).
- Extracted modules live in `apps/hub/src/hooks/`, `apps/hub/src/lib/`, `apps/hub/src/pages/agenda/` or `apps/hub/src/components/` and import nothing from `src/app/` or `@mesaas/ios-kit`. The web tests mock `api` with closed factories: `useAgendaList` imports from `api.ts` nothing (it goes through `queries.ts`); `useAgendaActions` imports only `responderAgenda`, `cancelarRemarcacao`, `downloadAgendaIcs`, `agendaIcsUrl`; `useRemarcarAgenda` imports only `remarcarAgenda`.
- No file outside `src/app/` statically imports from `src/app/` or `@mesaas/ios-kit` (`appChunkBoundary.test.ts`).
- App screens: kit patterns only (`GroupedList`, `Cell`, `BottomSheet`, `ActionSheet`, `BottomActionBar`, `FormRow`, `PhoneConfirmSheet`). No `hub-card`, no `hub-btn-*`, no `PageHeader`, `StatusPill`, `HubDialog`, Radix popover or dropdown. Icons `lucide-react`.
- Copy: pt and en in `packages/i18n/locales/{pt,en}/hubApp.json`, identical key shape; reuse `hubAgenda` / `hubBrand` / `hubPages` keys wherever the text exists. No em dashes.
- CSS only in `apps/hub/src/app/ui/hub-app.css`, selectors starting with `html[data-hub-app]`, classes prefixed `hub-app-` (`hubAppCss.test.ts`). No colour that works in one theme only.
- Every `href` and `src` from data goes through `sanitizeExternalUrl` (`lib/security`).
- Unsent text and in-flight mutations call `useUnsavedWork` in the app page or sheet; never `useBlocker`.
- Staff (`useReadOnly()`): no "Confirmar", "Não vou", "Pedir para remarcar" or "Cancelar pedido"; the meeting link and the calendar actions stay. A test.
- Implementers: no commits, no dev servers, no `supabase` commands, no deploys. Formatters scoped to the files each task owns.

## Rulings

1. **No large title on pushed sections (owner approved, 2026-11-30; also the rule for Briefing and Ideias in PRs 7 and 8).** The spec's "large title" for Agenda cannot coexist with the nav bar PR 3 built for Mais sections (the title would show twice; the kit has no collapsing title). Agenda, Marca and Páginas show their title in `HubNavBar` only.
2. **Evento is `agenda?ocorrencia=<id>`, the same route.** With a valid `?ocorrencia=` the app renders `EventoAppPage` instead of the list (spec: "`?ocorrencia=` pushes Evento directly"; `hub-push-cron` sends `agenda?ocorrencia=<id>` and Início's agenda row links to the same). A row in the list links to it with a normal push, so Back returns to the list.
3. **`useAppChrome` gains `backTo?: string`** (a full path). The shell uses `chrome.backTo ?? <the route model's parent>`. Evento sets it to the Agenda list; a cold deep link therefore goes Evento → Agenda → Mais. The equality check in `AppChromeProvider` includes `backTo`.
4. **Evento hides the tab bar** (as Post does). `BottomActionBar` with "Não vou" and "Confirmar" while the event has not ended and the viewer is not staff; as on the web both stay after an answer, the chosen one `aria-pressed` and disabled.
5. **Nav bar "Mais" on Evento opens an `ActionSheet`:** "Pedir para remarcar" (only when not started and no pending request, not staff), "Adicionar ao calendário" (always `downloadAgendaIcs`: app mode always sends a session, so the plain `.ics` link never authenticates; the shell's `addCalendarEvent` is PR 10), "Abrir no Google Agenda" (`window.open(linkGoogleAgenda(...), '_blank', 'noopener')`, `immediate: true`), and "Cancelar pedido" (destructive, only with a pending request, not staff; no confirm sheet, as on the web).
6. **The description is shown in full** on Evento (the web card collapses it; a screen has the room).
7. **Reschedule is a `BottomSheet`** with system `date` and `time` inputs in `FormRow`s (no time row for all-day events), the fuso or all-day helper, the optional message (`maxLength` 1000), and the same three validations. The server refusal shows inline and as a toast, and reloads the agenda (as the web `onErro`).
8. **Errors toast and stay inline.** A failed answer or cancel toasts the server message (else `hubAgenda:erros.generico`), shows it in a `role="alert"` line above the bar, and invalidates the agenda, as the web card does.
9. **Agenda off in app mode redirects to Início**, per the spec rule for a push to a missing section. The web "não está disponível" text is not shown in the app.
10. **List rows:** `Cell` with the time ("14:00 às 15:00" or "Dia inteiro", from `textoQuando(quando(item), t, false)`) as the label's subtitle, the title as label, and the answer badge text as `value` (coloured by a class: confirmed, refused, waiting). One `GroupedList` per day with the day title as header. "Carregar mais" is a `Cell` in its own group after "Próximos". "Anteriores (n)" is one collapsed `Cell`; opened, its day groups follow. A deep link whose event is not found shows `hubAgenda:deepLink.indisponivel` on the Evento screen with a link back to the list.
11. **Marca:** one `GroupedList` per section, headers from `hubBrand:sections.*`. Logo: a cell with the image; a tap opens `HubImageViewer` (new, hub-local: one image, full screen, close button, Escape, a history entry so Back closes it; pinch through the browser's own zoom). Colours: swatch as the cell icon, the label, the hex as `value`; a tap copies the hex (`navigator.clipboard.writeText` inside the tap, toast "Copiado", toast on rejection). Fonts: plain cells with the value. Files: a tap downloads through a temporary anchor (`target="_blank" rel="noopener" download`); the shell share sheet is PR 10. The web page has no error state; the app adds an error cell with retry.
12. **Páginas:** list is one `GroupedList` of titles linking to `paginas/<id>`. `routeInfo('paginas/<id>')` gets `parent: 'paginas'` (today it goes to Mais). The page screen sets the nav bar title to the page title and renders the shared `PageBlocks`. Not found and load error are kit cells with a link back and retry.
13. **`PageBlocks` is content, not layout.** `renderBlock` and `markdownComponents` move out of `PaginaPage` to `components/PageBlocks.tsx` unchanged (same classes); the app shows it through the content mapping of PR 3. It is the one web-built piece on these screens and the guard test allows it by name.
14. **The list keeps its place across Evento.** List and Evento are one route, so `AgendaRoute` stays mounted: it owns the "Anteriores" open state and the list's scroll offset (read through PR 5's `app/ui/scroller.ts` when a row is tapped, restored when `?ocorrencia=` goes away). Evento scrolls to the top on mount through the same helper, since nothing in the app resets scroll on navigation.
15. **`HubImageViewer` is deliberately minimal.** The spec's `HubMediaViewer` (swipe between items, video) is needed by Ideias and the Post notes (PRs 8 and 9), which will extend or replace it. Post keeps `PostMediaLightbox` until then.

## Review Focus

1. The event moved, ended or was already resolved while the screen was open: the answer fails, the message shows, the agenda reloads, and the bar reflects the new state (gone if ended). Test in Task 1 (hook) and Task 4.
2. A deep link to an event beyond the first page, to a past event, and to one that no longer exists: Evento renders from `hubAgendaItemQuery`, and the missing one shows the unavailable state without an endless spinner. Test in Task 1 and Task 4.
3. Reschedule: same date and time, a time in the past in the **event's** time zone (not the device's), and an all-day event (no time sent). Test in Task 1 (`validarRemarcacao`) under `TZ=UTC` too.
4. Staff on Evento: no bar, no reschedule or cancel in the action sheet, the calendar actions and "Entrar na reunião" present. Test in Task 4.
5. A page whose blocks carry hostile `href` / `src` (`javascript:`): rendered through `sanitizeExternalUrl` exactly as today. The existing `PaginaPage.test.tsx` covers the web; Task 5 repeats the assertion for the app page.

---

### Task 1: extract the Agenda logic (web behaviour unchanged)

**Files:**
- Create: `apps/hub/src/hooks/useAgendaList.ts`, `apps/hub/src/hooks/useAgendaActions.ts`, `apps/hub/src/hooks/useRemarcarAgenda.ts`, `apps/hub/src/pages/agenda/remarcar.ts`, `apps/hub/src/pages/agenda/agendaTexto.ts`
- Create tests: `apps/hub/src/hooks/__tests__/useAgendaList.test.tsx`, `useAgendaActions.test.tsx`, `apps/hub/src/pages/agenda/__tests__/remarcar.test.ts`
- Modify: `apps/hub/src/pages/AgendaPage.tsx`, `apps/hub/src/pages/agenda/AgendaCard.tsx`, `apps/hub/src/pages/agenda/RemarcarDialog.tsx`, `apps/hub/src/pages/agenda/AgendaCardView.tsx` (only: `T`, `localeDe`, `textoQuando`, `selo` and `AgendaCardRotulos` move to `agendaTexto.ts`, a pure file with type-only imports of `PillTone` / `PillSemantic`, and are re-exported from `AgendaCardView` so no web or convite import changes)

**Interfaces (Produces):**

```ts
// hooks/useAgendaList.ts
export function parseOcorrencia(raw: string | null): number | null;
export function useAgendaList(token: string, opts: { enabled: boolean; alvo: number | null; agora: number }): {
  isLoading: boolean; isError: boolean; error: Error | null; retry: () => void;
  itens: HubAgendaItem[];          // merged with the deep-link item, sorted by compararInicio
  proximos: HubAgendaItem[];       // fim > agora
  anteriores: HubAgendaItem[];     // fim <= agora, most recent first
  alvoItem: HubAgendaItem | null;  // the deep-link target once known
  alvoPendente: boolean;           // the target is neither loaded nor failed yet
  alvoIndisponivel: boolean; alvoNosAnteriores: boolean;
  hasMore: boolean; isLoadingMore: boolean; loadMore: () => void;
};

// hooks/useAgendaActions.ts
export function useAgendaActions(item: HubAgendaItem, token: string): {
  responder: (resposta: 'sim' | 'nao') => Promise<void>;   // sends item.inicio as inicioVisto; on success setHubAgendaItem + invalidate the month prefix; on error invalidateHubAgenda, then rejects
  cancelarPedido: (remarcacaoId: number) => Promise<void>; // same cache rules
  baixarIcs: () => Promise<void>;
  icsUrl: string;
  recarregar: () => void;                                  // invalidateHubAgenda
};

// pages/agenda/remarcar.ts (pure)
export const MAX_MENSAGEM_REMARCAR = 1000;
export function valoresAtuais(item: HubAgendaItem): { data: string; hora: string | null };
export type ErroRemarcar = 'obrigatorio' | 'igual' | 'passado';
export function validarRemarcacao(item: HubAgendaItem, data: string, hora: string): ErroRemarcar | null;

// hooks/useRemarcarAgenda.ts
export function useRemarcarAgenda(item: HubAgendaItem, token: string, opts: { onSuccess: () => void; onErro: (message: string | null) => void }): {
  enviar: (v: { data: string; hora: string | null; mensagem: string }) => void; isPending: boolean;
};
```

- [ ] **Step 1:** `remarcar.test.ts`: required (empty date; empty time on a timed event), equal to the current wall time in the event's tz, in the past in the event's tz with the device in another zone, an all-day event accepts a date with no time. FAIL, implement by moving the checks of `RemarcarDialog.enviar`, PASS (also `TZ=UTC`).
- [ ] **Step 2:** `useAgendaList.test.tsx` (mock `../../api` with `fetchAgenda`, `fetchAgendaItem`): merge and sort; the split uses the injected `agora`; a target outside the pages triggers `fetchAgendaItem` only after the list succeeded and is merged; a failing target sets `alvoIndisponivel` and clears `alvoPendente`; `hasMore` / `loadMore`. FAIL, implement, PASS.
- [ ] **Step 3:** `useAgendaActions.test.tsx` (mock with the four functions): success patches the item cache and invalidates the month prefix only; failure invalidates the agenda and rejects with the server error (Review Focus 1). FAIL, implement, PASS.
- [ ] **Step 4:** `AgendaPage`, `AgendaCard` and `RemarcarDialog` use the hooks and `remarcar.ts`; markup, texts and props unchanged. Run: `npx vitest run apps/hub/src/pages/__tests__/AgendaPage.test.tsx apps/hub/src/pages/agenda apps/hub/src/pages/convite` → PASS, zero test edits.

### Task 2: extract the page body

**Files:** Create `apps/hub/src/components/PageBlocks.tsx`; modify `apps/hub/src/pages/PaginaPage.tsx`.

**Produces:** `export function PageBlocks({ blocks }: { blocks: HubContentBlock[] })`: `renderBlock` and `markdownComponents` moved as they are.

- [ ] **Step 1:** Move, use it in `PaginaPage`. Run: `npx vitest run apps/hub/src/pages/__tests__/PaginaPage.test.tsx` → PASS, zero test edits.

### Task 3: chrome, nav model, copy and CSS (single owner of the shared files)

**Files:** Modify `apps/hub/src/app/ui/AppChromeContext.tsx`, `HubAppShell.tsx`, `navModel.ts`, `apps/hub/src/app/ui/__tests__/navModel.test.ts` (+ the chrome context test if one exists), `packages/i18n/locales/{pt,en}/hubApp.json`, `apps/hub/src/app/ui/hub-app.css`. Create `apps/hub/src/app/ui/HubImageViewer.tsx`, `apps/hub/src/app/ui/openExternal.ts` and their tests.

**Produces:**
- `AppChrome.backTo?: string` (ruling 3).
- `routeInfo('paginas/7')` → `{ tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.paginas', parent: 'paginas' }`; `routeInfo('paginas')` and `routeInfo('agenda')` unchanged.
- `HubImageViewer({ src, alt, open, onOpenChange })` (ruling 11); `downloadFile(url: string): void` and `openInNewTab(url: string): void` in `openExternal.ts` (both sanitize first, no-op on `#`).
- Keys (pt; en mirrors): `"agenda": { "event": "Evento", "more": "Mais opções", "addToCalendar": "Adicionar ao calendário", "openGoogle": "Abrir no Google Agenda", "when": "Quando", "where": "Local", "description": "Descrição", "backToList": "Ver a agenda", "send": "Enviar pedido" }`, `"brand": { "copied": "Copiado.", "copyFailed": "Não foi possível copiar.", "openLogo": "Ampliar logo", "retry": "Tentar novamente", "loadError": "Não foi possível carregar a marca." }`, `"pages": { "loadError": "Não foi possível carregar.", "retry": "Tentar novamente", "back": "Ver as páginas" }`, `"viewer": { "close": "Fechar" }`. Everything else is read from `hubAgenda`, `hubBrand`, `hubPages`.
- CSS classes: `hub-app-agenda__badge` (+ `--ok`, `--no`, `--wait`), `hub-app-event__title`, `hub-app-event__note` (the pending reschedule), `hub-app-event__error`, `hub-app-swatch`, `hub-app-brand-logo`, `hub-app-viewer` (+ `__img`, `__close`), `hub-app-doc` (the page body wrapper: side padding 0, system font through the content mapping).

- [ ] **Step 1:** Tests first for `navModel` (the new case), `backTo` (a page setting it changes the nav bar's link; unset falls back to the model), `HubImageViewer` (opens, Escape and the close button call `onOpenChange(false)`) and `openExternal` (a `javascript:` URL does nothing). Implement. Run those plus `hubAppCss.test.ts` and `packages/i18n` → PASS.

### Task 4: native Agenda

**Files:**
- Create: `apps/hub/src/app/pages/AgendaRoute.tsx`, `AgendaAppPage.tsx`, `EventoAppPage.tsx`, `apps/hub/src/app/pages/agenda/RemarcarSheet.tsx`, `agendaRow.ts`
- Create tests: `apps/hub/src/app/pages/__tests__/AgendaAppPage.test.tsx`, `EventoAppPage.test.tsx`, `EventoAppPage.readOnly.test.tsx`, `apps/hub/src/app/pages/agenda/__tests__/RemarcarSheet.test.tsx`

**Interfaces:**
- Consumes: Task 1 and Task 3; `textoQuando`, `selo`, `localeDe` from `pages/agenda/agendaTexto` (never from `AgendaCardView`, which the guard replaces and which would pull Radix and `StatusPill` into the app chunk), `quando`, `agruparPorDia`, `formatarDiaTitulo`, `formatarSugestao`, `linkGoogleAgenda`, `rotuloFuso` from `pages/agenda/formatar`.
- Produces: `AgendaRoute()` (feature off → `<Navigate to={base} replace />`; valid `?ocorrencia=` → `EventoAppPage`; else `AgendaAppPage`); `agendaRow.ts`: `badgeOf(item, agora, t): { text: string; tone: 'ok' | 'no' | 'wait' | 'none' }` over `selo`.

- [ ] **Step 1:** `AgendaAppPage.test.tsx` (faked `Date` only, as the web test): day groups under "Próximos" in order, each row a link to `…/agenda?ocorrencia=<id>` with time, title and badge; "Carregar mais" only with a next page; "Anteriores (2)" collapsed, opening shows the past groups most recent first; opening an event and coming back keeps "Anteriores" open and calls `scrollToY` with the saved offset, and Evento calls `scrollToY(0)` on mount (ruling 14); empty, no-upcoming, loading and error-with-retry states; feature off navigates home and fetches nothing.
- [ ] **Step 2:** `EventoAppPage.test.tsx`: renders from the list cache and, for an id outside it, from `fetchAgendaItem`; an event that came only from `fetchAgendaItem` still flips "Confirmar" to pressed after answering (`setHubAgendaItem` patches the item key); unavailable state for a failing id (Review Focus 2); "Confirmar" calls `responderAgenda(token, id, 'sim', inicio)` and the button becomes pressed and disabled while "Não vou" stays enabled; a rejected answer toasts, shows the alert line and refetches (Review Focus 1); an ended event has no bar; the action sheet lists the four actions by state (reschedule hidden once started or with a pending request; "Cancelar pedido" only with one and it calls `cancelarRemarcacao`); "Adicionar ao calendário" calls `downloadAgendaIcs`; the pending request note shows `hubAgenda:pedido.pendente` with the formatted suggestion and its message; "Entrar na reunião" only with a link that survives `sanitizeExternalUrl`; `useAppChrome` got `hideTabBar: true` and `backTo` ending in `/agenda`.
- [ ] **Step 3:** `EventoAppPage.readOnly.test.tsx` (Review Focus 4). `RemarcarSheet.test.tsx`: the three validation messages (`hubAgenda:remarcar.erro*`), no time row for an all-day event, success closes and patches the cache, a server refusal shows inline and calls the reload, `useUnsavedWork(true)` while dirty or sending.
- [ ] **Step 4:** Implement. Tests PASS.

### Task 5: native Marca and Páginas

**Files:**
- Create: `apps/hub/src/app/pages/MarcaAppPage.tsx`, `PaginasAppPage.tsx`, `PaginaAppPage.tsx`
- Create tests: `apps/hub/src/app/pages/__tests__/MarcaAppPage.test.tsx`, `PaginasAppPage.test.tsx`, `PaginaAppPage.test.tsx`

**Interfaces:** Consumes Task 2 (`PageBlocks`) and Task 3 (`HubImageViewer`, `openExternal`, `useAppChrome({ title })`).

- [ ] **Step 1:** `MarcaAppPage.test.tsx`: each section only when it has data; the logo cell opens the viewer; a tap on a colour calls `navigator.clipboard.writeText('#1f6f5c')` and toasts `brand.copied`, a rejection toasts `brand.copyFailed`; a file cell calls `downloadFile` with the sanitized URL; empty shows `hubBrand:empty`; a failed load shows the error cell and retry refetches.
- [ ] **Step 2:** `PaginasAppPage.test.tsx` (rows link to `…/paginas/<id>`, empty text, error with retry) and `PaginaAppPage.test.tsx` (the nav title is the page title via `useAppChrome`; blocks render through `PageBlocks`; a `javascript:` link is neutralized (Review Focus 5); not found shows `hubPages:paginaPage.notFound` with the link back; error with retry).
- [ ] **Step 3:** Implement. Tests PASS.

### Task 6: wire the routes, guard, docs

**Files:**
- Modify: `apps/hub/src/router.tsx` (`agenda`, `marca`, `paginas`, `paginas/:pageId` branch on `isHubAppMode()` inside `lazy`), `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx` (remove the four from `STILL_WEB`; add the app markers)
- Create: `apps/hub/src/app/__tests__/agendaMarcaPaginasNative.test.tsx`
- Modify: `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` ("As built: PR 6" with the rulings above, including the large-title deviation), `CLAUDE.md` (one bullet: the routes now native, `backTo`, Evento as `?ocorrencia=`, the three hooks and their `api.ts` import rules, `PageBlocks` as shared content, `HubImageViewer` minimal until PR 8/9)

- [ ] **Step 1:** Guard test: replace `AgendaCard`, `AgendaCardView`, `RemarcarDialog`, `PageHeader`, `HubDialog` and `StatusPill` with `web:*` markers, render the five app pages with data, fail if a marker appears or the native content is missing. Update `appNativeRoutes.test.tsx`, wire the router. PASS.
- [ ] **Step 2:** Docs.
- [ ] **Step 3:** Gates, all green: `npm run lint`, `npm run format:check`, the five `tsc` commands of `CLAUDE.md`, `npm run test`, `TZ=UTC npx vitest run apps/hub`.

## Execution order

Wave A in parallel: Tasks 1, 2, 3 (disjoint files). Wave B in parallel: Tasks 4, 5. Then Task 6.

## Browser check (controller)

Against staging at `/hub/app`, light and dark, 390 wide, with seeded agenda events (one upcoming unanswered with a meeting link and description, one all-day, one past, one with a pending reschedule), a brand with logo, two colours, fonts and a file, and two pages (rich text, markdown with a table and an image): the list and its sections, Evento with the bar over the home indicator, answering both ways, the action sheet, reschedule with the system pickers, cancel request, Back from Evento to the list (same scroll offset, "Anteriores" still open; Evento itself opens at the top) and from a cold `?ocorrencia=` link, the logo viewer and its Back, copying a colour, a file download, a long page under the nav bar (tables scroll inside themselves, no horizontal page scroll). Staff view of Evento. Clean up the seed.

## Two commits

1. `refactor(hub): extrai a lógica da Agenda e o corpo das Páginas` (Tasks 1 and 2)
2. `feat(hub): Agenda, Marca e Páginas nativas no app Mesaas Hub (PR 6)` (Tasks 3 to 6)
