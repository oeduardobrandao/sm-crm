# Hub app PR 5: native Postagens and Mensagens

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, the Postagens list and the Mensagens conversation are built with `@mesaas/ios-kit`; the web Hub does not change.

**Architecture:** The filter rules that live inline in `PostagensPage` (cross-faceted counts, month options, the two reset rules, the "publicando" poll) move to one pure lib file; the feed, mark-seen and send logic of `MensagensPage` moves to one hook plus one pure lib file. Both web pages then use them, with their tests untouched. Two native pages replace the web ones in app mode: a three-column grid with a stories strip and a filters sheet, and a chat with day separators and a composer pinned above the keyboard.

**Tech Stack:** React 19, React Router v7, TanStack Query, `@mesaas/ios-kit`, i18n namespace `hubApp` (plus the existing `hubPosts`, `hubMessages`, `hubPostCard`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (section 3b rows "Postagens" and "Mensagens", "Rules for every app screen", Delivery order item 5, "As built: PR 4"). Mockups: https://claude.ai/artifact/J8v4gtbk4RwACHkdW1G25y

## Global Constraints

- Frontend only. No migration, no edge function, no new `hub-*` endpoint, no new query key (`hubPostsQuery`, `hubPostsHistoryKey`, `['hub-mensagens', token]`, `['hub-mensagens-count', token]` as today).
- The web Hub's existing tests pass **unmodified**: no edit under `apps/hub/src/pages/__tests__/`, `apps/hub/src/components/__tests__/`, `apps/hub/src/components/posts/__tests__/`, `apps/hub/src/hooks/__tests__/` (new test files there are fine).
- Extracted modules live in `apps/hub/src/hooks/` or `apps/hub/src/lib/` and import nothing from `src/app/` or `@mesaas/ios-kit`. `useMensagensFeed` imports from `api.ts` **only** `fetchMensagens`, `sendHubMensagem`, `markMensagensSeen` and `submitApproval` (the web tests mock `api` with a closed factory). `lib/postFilters.ts` and `lib/mensagensView.ts` are pure: no React, no `api.ts`.
- No file outside `src/app/` statically imports from `src/app/` or `@mesaas/ios-kit` (`appChunkBoundary.test.ts`).
- App screens: kit patterns only (`LargeTitleHeader`, `GroupedList`, `Cell`, `PhoneFiltersSheet`). No `hub-card`, no `hub-btn-*`, no `PageHeader`, `FloatingFilterBar`, `PostGrid`, `PostTile`, `StoriesRail`, `StatusTag`, `HubPostChip`, `PostDetailDialog`, `InstagramGridPreview`. Icons `lucide-react`.
- Copy: pt and en in `packages/i18n/locales/{pt,en}/hubApp.json`, identical key shape; reuse `hubPosts` / `hubMessages` / `hubPostCard` keys wherever the text already exists. No em dashes.
- CSS only in `apps/hub/src/app/ui/hub-app.css`, every selector starting with `html[data-hub-app]`, classes prefixed `hub-app-` (`hubAppCss.test.ts`). No colour that works in one theme only. Fixed bars pad with `env(safe-area-inset-*)`. Nothing relies on `position: sticky` inside the page body.
- Unsent text and in-flight sends call `useUnsavedWork` (`@mesaas/app-lifecycle`) **in the app page**, not in the shared hook (the web page has none today; adding it there is a behaviour change). Never `useBlocker`.
- Staff (`useReadOnly()`): no composer, no "Responder", no `markMensagensSeen`; Postagens is unchanged for staff (it has no write).
- The page is expected to scroll on the **window** (`.hub-app-shell` is `min-height: 100dvh`, no inner scroller; the CRM globals pin `html, body, #root` to `overflow-x: hidden`, and no code in `apps/hub/src/app` scrolls today). All scroll access goes through one helper, `apps/hub/src/app/ui/scroller.ts` (`getScrollY()`, `scrollToY(y)`, `scrollToBottom()`, `scrollHeight()`), created in Task 3, stubbed in tests, so the browser check can correct the scroller in one place. No page calls `window.scrollTo` directly.
- Implementers: no commits, no dev servers, no `--linked` commands (controller only). Formatters scoped to the files each task owns.

## Rulings

1. **Mensagens is a pushed screen, not a tab root.** With the tab bar hidden (spec) a tab root has no way out: the shell draws the workspace header with no back. `routeInfo('mensagens')` becomes `{ tab: 'mensagens', isTabRoot: false, titleKey: 'hubApp:tabs.mensagens', parent: '' }`, so the shell draws `HubNavBar` with back to Início. The tab still exists in the tab bar on every other screen, with its badge.
2. **`feature_mensagens` off in app mode redirects to Início** (`<Navigate to={base} replace />`), per "a push for a section the workspace no longer has opens Início". The web "not in your plan" text is not shown in the app.
3. **The Postagens filter button lives in the page**, in a toolbar row under the large title ("Filtros" with the active count, and the result count beside it). The tab-root header has no trailing slot and does not gain one.
4. **Postagens remembers its view across the Post screen.** Post is a route in the app, so the list unmounts. Filters, window scroll and "older posts were loaded" are kept in an in-memory store per token (`app/pages/postagens/viewState.ts`): restored on mount, lost on reload. `useHubPosts` gains one additive option, `resumeCursor`, as the initial value of its `startedCursor` state (history pages have `staleTime: Infinity`, so restoring is a cache read). Web callers do not pass it. The Hub's `QueryClient` default `gcTime` may drop the history pages during a long stay on Post: then resume refetches page 1, the saved scroll clamps to the shorter page, and nothing else breaks (tested).
5. **Select mode and the Instagram feed preview are not in the app in v1.** `InstagramGridPreview` (select posts, reorder, reschedule) is not in the spec's Postagens row and is a drag-and-drop web modal. The spec gains one line under Non-goals naming it; the web Hub keeps it. Flagged to the owner.
6. **Three columns, 4:5 tiles, at about 120px wide.** A tile with a cover shows the image, a status dot (bottom left) and the type glyph (top right), no title overlay. A tile without media shows the title (4 lines, 12px) on the cell colour with the same dot and glyph. "Mídia removida" shows the `ImageOff` icon over the title (2 lines); its "Ver no Instagram" link is not on the tile (the Post screen has the post). The status text is in the button's accessible name: "Abrir {{title}}, {{status}}".
7. **Filters sheet:** `PhoneFiltersSheet` with chips "Status" (the three statuses, single pick, tapping the picked one clears it), chips "Mídia" ("Com mídia", "Sem mídia", single pick) and a drill-in list "Mês" (single pick: `onChange` keeps only the value that was not selected before; hidden with one month or fewer, as the web dropdown). Chip and month labels carry the cross-faceted counts. `resultCount` is the filtered post count; `activeCount` counts non-default filters.
8. **Chat layout.** Agency on the left with the author name above the bubble (no initials avatar: there is no room to gain from it at this width, and photos never reach the Hub), the client on the right in the tint (`--hub-app-tint` / `--hub-app-on-tint`); another person of the same client is on the right with their name above. Day separators ("Hoje", "Ontem", else the date) from the device's local day. Event rows (approval, correction, edit suggestion without text) are centred small text with the post chip. Time under each bubble; "Responder" under bubbles that carry a post.
9. **The app has its own post chip** (`PostLinkChip`): a `Link` to `postagens/<id>` with the title and the existing suffix, no hover preview.
10. **Composer:** `position: fixed` at the bottom, lifted by the keyboard inset from `visualViewport` (new hub-local `useKeyboardInset`, 0 where the layout viewport already shrinks, as in the Capacitor shell). A multi-line `textarea` that grows to 5 lines; Enter inserts a new line, the send button sends (a phone keyboard has no Shift). A spacer of the composer's height ends the list. A failed send shows `messages.sendFailed` inline in the composer (`role="alert"`, the toaster sits under the keyboard) and as a toast, and keeps the draft and the reply target.
11. **Scroll.** First load lands at the bottom. After a successful send, and when new items arrive while the user is within 120px of the bottom, it scrolls to the bottom. "Carregar mensagens anteriores" keeps the reading position (restore `scrollHeight` delta after the prepend).
12. **New messages without new polling.** The tab-bar count query (`['hub-mensagens-count', token]`, every 60 s) keeps running under the hook; when the count **rises after mount** (compared with the previous value in a ref; the first value is the baseline), the app invalidates the feed and marks seen again. Opening with a badge marks seen once. No new interval.

## Review Focus

1. A background refetch moves a post out of the active status filter, or deletes the last post of the selected month: the grid must not be left empty with no way to clear. The month rule resets to all months; the app has no "open post" on the list, so the first web rule is not ported. Tests in Task 1 (`monthVanished`) and Task 4.
2. Returning from a Post with filters set and older posts loaded: same filters, same posts, same scroll. A stored month that no longer exists falls back to all months. Test in Task 4.
3. Send fails (network, 429): toast, draft and "Respondendo sobre" stay, the button re-enables, `useUnsavedWork` still holds. Test in Task 5.
4. Staff opens Mensagens: no composer, no "Responder", `markMensagensSeen` never called, the unread badge of the client untouched. Test in Task 5.
5. Day separators at midnight and under `TZ=UTC` in CI: `groupByDay` takes `now` and a `dayKey` function as arguments; tests inject both. Test in Task 2.

---

### Task 1: extract the Postagens rules (web behaviour unchanged)

**Files:**
- Create: `apps/hub/src/lib/postFilters.ts`, `apps/hub/src/lib/__tests__/postFilters.test.ts`
- Modify: `apps/hub/src/pages/PostagensPage.tsx`, `apps/hub/src/components/posts/PostTile.tsx`, `apps/hub/src/lib/postView.ts`, `apps/hub/src/hooks/useHubPosts.ts`
- Create test: `apps/hub/src/hooks/__tests__/useHubPosts.resume.test.tsx`

**Interfaces (Produces):**

```ts
// lib/postFilters.ts (pure; type-only imports of StatusFilter, MediaFilter, MonthFilterOption from the components)
export interface PostFilters { status: StatusFilter; month: string; media: MediaFilter }
export const DEFAULT_POST_FILTERS: PostFilters; // { status: 'all', month: ALL_MONTHS, media: 'all' }
export function clientVisibleNewestFirst(posts: HubPost[]): HubPost[];
export function applyPostFilters(all: HubPost[], f: PostFilters): HubPost[];
export function statusCounts(all: HubPost[], f: PostFilters): Record<StatusFilter, number>;
export function mediaCounts(all: HubPost[], f: PostFilters): { with: number; without: number };
export function monthOptions(all: HubPost[], f: PostFilters): MonthFilterOption[];
export function monthVanished(f: PostFilters, options: MonthFilterOption[]): boolean;
export function activeFilterCount(f: PostFilters): number;
export function publishingRefetchInterval(query: { state: { data?: HubPostsResponse } }): number | false; // 15000 while any post is 'publicando'

// lib/postView.ts
export type PostGlyph = 'carousel' | 'video' | 'story' | null;
export function postGlyph(post: HubPost): PostGlyph; // the rule of PostTile's typeGlyph

// hooks/useHubPosts.ts: opts gains
resumeCursor?: string | null; // initial startedCursor; ignored when it differs from the shell's olderCursor
// and the result gains
startedCursor: string | null;
```

- [ ] **Step 1:** Write `postFilters.test.ts`: counts are cross-faceted (status counts respect month and media, media counts respect month and status, month counts respect status and media while the month **list** comes from every visible post); `monthVanished` true when the selected month is not in the options or only one option is left, false for `ALL_MONTHS`; `publishingRefetchInterval` 15000 / false; `activeFilterCount` 0..3. Run: `npx vitest run apps/hub/src/lib/__tests__/postFilters.test.ts` → FAIL (module missing).
- [ ] **Step 2:** Implement `postFilters.ts` by moving the expressions out of `PostagensPage` (lines 80-137 today), and `postGlyph` in `postView.ts`. Tests PASS.
- [ ] **Step 3:** `PostagensPage` uses the lib functions (state stays three `useState`s; the two `useEffect` resets stay in the page, the second through `monthVanished`); `PostTile` maps `postGlyph` to its icons. Run: `npx vitest run apps/hub/src/pages/__tests__/postagensPage.test.tsx apps/hub/src/components/posts apps/hub/src/components/__tests__` → PASS, zero test edits.
- [ ] **Step 4:** `useHubPosts.resume.test.tsx`: with `resumeCursor` equal to the shell's `olderCursor` and the history pages already in the query cache, the first render after the shell loads returns the merged older posts and calls `fetchOlderPosts` zero times; with a different cursor, history stays off. Implement. Existing `useHubPosts` tests PASS.

### Task 2: extract the Mensagens feed (web behaviour unchanged)

**Files:**
- Create: `apps/hub/src/lib/mensagensView.ts`, `apps/hub/src/hooks/useMensagensFeed.ts`
- Create tests: `apps/hub/src/lib/__tests__/mensagensView.test.ts`, `apps/hub/src/hooks/__tests__/useMensagensFeed.test.tsx`
- Modify: `apps/hub/src/pages/MensagensPage.tsx`

**Interfaces (Produces):**

```ts
// lib/mensagensView.ts (pure)
export const MENSAGENS_PAGE_SIZE = 50;
export function itemKey(m: MensagemFeedItem): string;
export function isEventRow(m: MensagemFeedItem): boolean;
export type EventKind = 'editSuggestion' | 'approved' | 'correctionRequested';
export function eventKind(m: MensagemFeedItem): EventKind;
export type MediaNoteKind = 'mediaNote' | 'mediaNoteReply' | null;
export function mediaNoteKind(m: MensagemFeedItem): MediaNoteKind;
export function postSuffixKind(m: MensagemFeedItem): 'correction' | 'approved' | null;
/** Another logged-in person of the same client, else null. */
export function otherPersonName(m: MensagemFeedItem): string | null;
export interface DayGroup { key: string; items: MensagemFeedItem[] } // key 'YYYY-MM-DD' in local time
export function groupByDay(items: MensagemFeedItem[], dayKey?: (iso: string) => string): DayGroup[];
export function dayLabelKind(key: string, now: Date): 'today' | 'yesterday' | 'date';

// hooks/useMensagensFeed.ts
export function useMensagensFeed(token: string, opts: { enabled: boolean; markSeen: boolean }): {
  items: MensagemFeedItem[];            // oldest first
  isLoading: boolean; isError: boolean;
  hasOlder: boolean; isLoadingOlder: boolean; loadOlder: () => void;
  send: (text: string, replyPostId: number | null) => Promise<void>; // rejects on failure; invalidates ['hub-mensagens', token] on success
  isSending: boolean;
  markSeenNow: () => void;              // no-op when markSeen is false
};
```

- [ ] **Step 1:** Write `mensagensView.test.ts` (event rows: edit suggestion always; `post_feedback` with action other than `mensagem` and blank content; media-note rows are never event rows; `otherPersonName` only when the row is the client's, has `client_person_name` and `is_mine !== true`; `groupByDay` with an injected `dayKey` splits at midnight and keeps order; `dayLabelKind` with an injected `now`). FAIL, implement, PASS.
- [ ] **Step 2:** Write `useMensagensFeed.test.tsx` (mock `../../api` with exactly the four functions): items sorted oldest first across pages; `hasOlder` only when the last page has 50 items, cursor from its last item; mount with `markSeen: true` calls `markMensagensSeen` once and then invalidates the count key; `markSeen: false` never calls it; `send(text, 7)` calls `submitApproval(token, 7, 'mensagem', text)`, `send(text, null)` calls `sendHubMensagem(token, text)`; a rejected send rejects and does not invalidate. FAIL, implement, PASS.
- [ ] **Step 3:** `MensagensPage` uses the hook and the lib (its own `draft` and `replyTo` state stay; it clears them after `send` resolves and swallows the rejection, as today where a failed mutation shows nothing). Run: `npx vitest run apps/hub/src/pages/__tests__/mensagensPage.test.tsx apps/hub/src/pages/__tests__/mensagensPage.readOnly.test.tsx` → PASS, zero test edits.

### Task 3: copy and CSS (single owner of the shared files)

**Files:** Modify `packages/i18n/locales/pt/hubApp.json`, `packages/i18n/locales/en/hubApp.json`, `apps/hub/src/app/ui/hub-app.css`. Create `apps/hub/src/app/ui/scroller.ts` (four functions over `window` / `document.documentElement`).

**Produces (pt; en mirrors the shape):**

```json
"posts": {
  "filters": "Filtros", "filtersActive_one": "Filtros ({{count}})", "filtersActive_other": "Filtros ({{count}})",
  "count_one": "{{count}} post", "count_other": "{{count}} posts",
  "filterStatus": "Status", "filterMedia": "Mídia", "filterMonth": "Mês",
  "chipCount": "{{label}} ({{count}})",
  "openTile": "Abrir {{title}}, {{status}}",
  "mediaRemoved": "Mídia removida", "stories": "Stories", "retry": "Tentar novamente"
},
"messages": {
  "today": "Hoje", "yesterday": "Ontem",
  "composerLabel": "Mensagem", "send": "Enviar",
  "sendFailed": "Não foi possível enviar a mensagem. Tente de novo.",
  "retry": "Tentar novamente"
}
```

Everything else (titles, empty and error texts, "Carregar posts anteriores", status and tipo labels, "Responder", "Respondendo sobre:", "Cancelar resposta", event labels, media-note labels, post suffixes, placeholders, "Equipe") is read from `hubPosts`, `hubMessages` and `hubPostCard`, which already have it.

**CSS classes (all `html[data-hub-app] .…`):** `hub-app-posts__toolbar`, `hub-app-posts__filter-btn`, `hub-app-posts__count`, `hub-app-stories`, `hub-app-stories__item`, `hub-app-stories__ring`, `hub-app-stories__dot`, `hub-app-stories__label`, `hub-app-grid` (3 equal columns, 2px gap, bleeding to the screen edges with negative inline margin equal to the content padding), `hub-app-tile` (aspect-ratio 4 / 5, `--phone-cell` ground), `hub-app-tile__img`, `hub-app-tile__dot`, `hub-app-tile__glyph`, `hub-app-tile__text`, `hub-app-tile--removed`, `hub-app-chat`, `hub-app-chat__day`, `hub-app-chat__event`, `hub-app-chat__row`, `hub-app-chat__row--mine`, `hub-app-chat__author`, `hub-app-chat__bubble`, `hub-app-chat__bubble--mine` (tint ground, on-tint text), `hub-app-chat__note`, `hub-app-chat__meta`, `hub-app-chat__reply`, `hub-app-chip`, `hub-app-composer` (fixed, `bottom: var(--hub-app-kb, 0px)`, ground `--phone-bg`, hairline top, padding with safe-area bottom and sides), `hub-app-composer__reply`, `hub-app-composer__field`, `hub-app-composer__send`, `hub-app-composer-spacer`.

- [ ] **Step 1:** Add the keys to both locales, then the classes. Run: `npx vitest run apps/hub/src/app/__tests__/hubAppCss.test.ts packages/i18n` → PASS.

### Task 4: native Postagens

**Files:**
- Create: `apps/hub/src/app/pages/PostagensAppPage.tsx`, `apps/hub/src/app/pages/postagens/viewState.ts`, `StoriesStrip.tsx`, `PostGridTile.tsx`, `postagensFilterSections.ts`
- Create tests: `apps/hub/src/app/pages/__tests__/PostagensAppPage.test.tsx`, `apps/hub/src/app/pages/postagens/__tests__/viewState.test.ts`, `postagensFilterSections.test.ts`

**Interfaces:**
- Consumes: everything Task 1 produces; `useHubPosts(token, { history: true, refetchInterval: publishingRefetchInterval, resumeCursor })`.
- Produces: `export function PostagensAppPage()`;
  `viewState.ts`: `interface PostagensView { filters: PostFilters; scrollY: number; startedCursor: string | null }`, `readPostagensView(token): PostagensView | null`, `savePostagensView(token, view): void`, `clearPostagensViews(): void` (tests);
  `postagensFilterSections.ts`: `buildSections(args: { filters, setFilters, statusCounts, mediaCounts, monthOptions, t, monthLabel }): FilterSection[]` (ruling 7).

- [ ] **Step 1:** Tests for `viewState` (round trip per token, no cross-token leak) and `buildSections` (single-pick chips clear on second tap; month list hidden with one option; month `onChange` keeps the newly picked value; `[]` means all months). FAIL, implement, PASS.
- [ ] **Step 2:** `PostagensAppPage.test.tsx` (mock `../../../api` as the web page test does; render inside `MemoryRouter` with the Hub context; kit labels provider as the other app page tests do):
  - three columns of tiles in newest-first order, stories in the strip and not in the grid, each tile a link to `…/postagens/<id>` named `Abrir <título>, <status>`;
  - a no-media post renders its title as text; an auto-cleaned one renders "Mídia removida";
  - "Filtros" opens the sheet; picking "Aprovado" filters the grid and the button reads "Filtros (1)"; "Limpar" restores;
  - a refetch that removes the selected month's last post resets the month (Review Focus 1);
  - loading renders nothing fatal, a failed first load renders the error cell with retry, empty renders `hubPosts:postagens.empty`, a filter with no match renders `postagens.noResults`;
  - "Carregar posts anteriores" is the last cell, shows `loadingOlder`, and on error `olderError` with `retryOlder`;
  - unmount with filters set, remount: same filters, `fetchOlderPosts` not called again, `scrollToY` (stubbed `scroller`) called with the saved `scrollY` once the grid rendered; with the history pages removed from the cache the page still renders the shell posts (Review Focus 2);
  - none of the web `PageHeader`, select button or feed preview is rendered.
- [ ] **Step 3:** Implement. `LargeTitleHeader` with `hubPosts:postagens.title`; the toolbar; `StoriesStrip` (horizontal, links); the grid; the older-posts `GroupedList` with one `Cell`. Save the view on every filter change and on unmount (scroll read in a `pagehide`-free way: a passive scroll listener writing to a ref, saved in the cleanup). Tests PASS.

### Task 5: native Mensagens

**Files:**
- Create: `apps/hub/src/app/pages/MensagensAppPage.tsx`, `apps/hub/src/app/pages/mensagens/MessageRow.tsx`, `MessageComposer.tsx`, `PostLinkChip.tsx`, `apps/hub/src/app/ui/useKeyboardInset.ts`
- Create tests: `apps/hub/src/app/pages/__tests__/MensagensAppPage.test.tsx`, `MensagensAppPage.readOnly.test.tsx`, `apps/hub/src/app/ui/__tests__/useKeyboardInset.test.ts`
- Modify: `apps/hub/src/app/ui/navModel.ts`, `apps/hub/src/app/ui/__tests__/navModel.test.ts`

**Interfaces:**
- Consumes: everything Task 2 produces; `useAppChrome({ hideTabBar: true })`; `useMensagensUnreadCount(token, enabled)`.
- Produces: `export function MensagensAppPage()`; `useKeyboardInset(): number` (px the keyboard covers at the bottom of the layout viewport, from `window.visualViewport` `resize` and `scroll`, 0 without it); `PostLinkChip({ postId, titulo, suffix, base })`.

- [ ] **Step 1:** `navModel.test.ts`: `routeInfo('mensagens')` is `{ tab: 'mensagens', isTabRoot: false, titleKey: 'hubApp:tabs.mensagens', parent: '' }`; the other tab roots unchanged. Implement (ruling 1).
- [ ] **Step 2:** `useKeyboardInset.test.ts` with a stubbed `visualViewport` (height + offsetTop below `documentElement.clientHeight` gives the difference; absent gives 0; listeners removed on unmount). Implement.
- [ ] **Step 3:** `MensagensAppPage.test.tsx` (mock `../../../api` with the four functions plus `fetchMensagensUnread`):
  - `feature_mensagens: false` navigates to the Hub home and calls no API (ruling 2);
  - agency rows show the author name (default `hubMessages:defaultAuthorName`), own rows none, another person's row shows their name; day separators "Hoje" / "Ontem" / date with an injected clock (`vi.setSystemTime`), also under `TZ=UTC`;
  - an event row renders the label and a link to `…/postagens/7`; a bubble with a post renders the chip with the suffix and "Responder";
  - "Responder" shows "Respondendo sobre: <título>", sending calls `submitApproval(token, 7, 'mensagem', text)`; without a reply target `sendHubMensagem`; success clears the field and the reply target;
  - a rejected send toasts `messages.sendFailed`, keeps the text and the reply target, re-enables the button (Review Focus 3);
  - the send button is disabled for blank text and while sending; Enter in the field does not send;
  - "Carregar mensagens anteriores" appears only with a next page and calls the next page;
  - loading, error (`hubMessages:loadError` with retry) and empty (`hubMessages:emptyState`) states;
  - mounting with unread 3 calls `markMensagensSeen` once; the count rising to 4 while mounted invalidates `['hub-mensagens', token]` and calls it again (ruling 12);
  - day-separator fixtures are built with local-time `new Date(y, m, d, h)` constructors, never `Z` strings;
  - `useUnsavedWork` is called with `true` while there is text or a send in flight (mock `@mesaas/app-lifecycle`).
- [ ] **Step 4:** `MensagensAppPage.readOnly.test.tsx` (staff): no composer, no "Responder", `markMensagensSeen` never called (Review Focus 4).
- [ ] **Step 5:** Implement. The page calls `useAppChrome({ hideTabBar: true })`; `MessageComposer` is fixed with `style={{ '--hub-app-kb': `${inset}px` }}`; scroll rules of ruling 11 in one `useLayoutEffect` keyed on the item count and the first item's key. Tests PASS.

### Task 6: wire the routes, guard, docs

**Files:**
- Modify: `apps/hub/src/router.tsx` (the `mensagens` route branches on `isHubAppMode()` inside `lazy`), `apps/hub/src/app/pages/PostagensRoute.tsx` (static `PostagensAppPage`, no lazy web page), `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx` (remove `'postagens/:postId? (list)'` and `'mensagens'` from `STILL_WEB`; add the two app page markers), `apps/hub/src/app/pages/__tests__/postRoutes.test.tsx` if it asserts the web list
- Create: `apps/hub/src/app/__tests__/postagensMensagensNative.test.tsx`
- Modify: `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` ("As built: PR 5", the Non-goals line of ruling 5, the PR 4 "until PR 5" sentences), `CLAUDE.md` (the PR 4 bullet: Postagens and Mensagens native, the rulings that bind later work: Mensagens is a pushed screen, `viewState`, `resumeCursor`, feed preview not in the app, `useMensagensFeed` import rule)

- [ ] **Step 1:** Guard test: replace `PostGrid`, `PostTile`, `StoriesRail`, `FloatingFilterBar`, `PageHeader`, `HubPostChip`, `PostDetailDialog` and `InstagramGridPreview` with `web:*` markers, render `PostagensAppPage` and `MensagensAppPage` with data, fail if a marker appears or the native content is missing. Update `appNativeRoutes.test.tsx`. Wire the router. Run both → PASS.
- [ ] **Step 2:** Docs.
- [ ] **Step 3:** Gates, all green: `npm run lint`, `npm run format:check`, the five `tsc` commands of `CLAUDE.md`, `npm run test`, and `TZ=UTC npx vitest run apps/hub`.

## Execution order

Wave A in parallel: Tasks 1, 2, 3 (disjoint files). Wave B in parallel: Tasks 4, 5 (disjoint files; both only read Task 3's files). Then Task 6.

## Browser check (controller)

Against staging through the `hub-stg-proxy` dev server at `/hub/app`, light and dark, 390 wide: the grid (cover, text and removed tiles; stories strip), filters sheet with counts, back from a Post keeping filters and scroll, older posts; the chat (both sides, day separators, event row, chip to a post, reply, load older keeping position, send, a forced send failure), the composer above the on-screen keyboard and above the home indicator, back to Início from the nav bar (the sticky nav bar must stay pinned on a long conversation; if it does not, it becomes fixed), the Mensagens tab badge clearing. Staff view of both. The Browser pane has no software keyboard: check the composer over the keyboard in simulator Safari, or record it as unverified in "As built".

## Two commits

1. `refactor(hub): extrai as regras de filtro das Postagens e o feed de Mensagens` (Tasks 1 and 2)
2. `feat(hub): Postagens e Mensagens nativas no app Mesaas Hub (PR 5)` (Tasks 3 to 6)
