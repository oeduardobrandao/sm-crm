# Hub app PR 4: native Início, Aprovações and Post

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, Início, Aprovações (Posts tab) and the Post screen are built with `@mesaas/ios-kit`; the web Hub does not change.

**Architecture:** The logic that today lives inline in `PostDetailDialog` and `HomePage` is first extracted into hooks and pure functions used by both the web components and the new app screens (no behaviour change, existing tests untouched). `router.tsx` then picks the app page or the web page inside each route's `lazy` function by `isHubAppMode()`. Pages talk to the shell (nav bar title and trailing, tab bar hidden) through a small chrome context owned by `HubAppShell`.

**Tech Stack:** React 19, React Router v7 data router, TanStack Query, `@mesaas/ios-kit`, i18n namespace `hubApp`, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (sections 3a, 3b, "As built: PR 3"). Mockups (approved): https://claude.ai/artifact/7CMvHdNXKj65n2dsQ1YudZ

## Global Constraints

- Frontend only. No migration, no edge function, **no new `hub-*` endpoint**, no new query key for an endpoint that already has one (`['hub-posts', token]`, `['hub-posts', token, 'post', id]`, `['hub-material', token]`, `['hub-agenda', token]`, `['hub-dashboard', token, 30, undefined]`, `['hub-linhas', token]`).
- The web Hub's existing tests pass **unmodified**: no edit to any file under `apps/hub/src/components/posts/__tests__/`, `apps/hub/src/pages/__tests__/`, `apps/hub/src/hooks/__tests__/`, `apps/hub/src/components/__tests__/`, `apps/hub/src/pages/aprovacoes/__tests__/`.
- Extracted hooks live in `apps/hub/src/hooks/` or `apps/hub/src/lib/`, import nothing from `src/app/` or `@mesaas/ios-kit`, call **no** `useQuery` / `useMutation` / `useQueryClient` (four of the five dialog test files have no `QueryClientProvider`), and import from `api.ts` only `submitApproval`, `submitEditSuggestion`, `fetchPostHistory` (the dialog and page tests mock `api` with closed factories).
- Nothing under `src/app/ui/`, `src/app/pages/` or `packages/ios-kit/` is statically reachable from `main.tsx`, and no file outside `src/app/` statically imports from them (`appChunkBoundary.test.ts`). `router.tsx` reaches app pages only through `import()`.
- App screens: kit patterns only (`GroupedList`, `Cell`, `SegmentedControl`, `BottomSheet`, `ActionSheet`, `PhoneConfirmSheet`, `BottomActionBar`, `LargeTitleHeader`); no Radix dropdown, no centred modal, no `hub-card`, no `window.confirm`, no `alert`. Icons `lucide-react`.
- Copy: pt and en in `packages/i18n/locales/{pt,en}/hubApp.json` with identical key shape; reuse existing `hubPosts` / `hubHome` / `hubPostCard` keys where the text is the same. No em dashes.
- CSS only in `apps/hub/src/app/ui/hub-app.css`, every selector starting with `html[data-hub-app]`, classes prefixed `hub-app-` (`hubAppCss.test.ts`). No literal colour that works in one theme only.
- Unsent text (ajuste, comment) calls `useUnsavedWork`; never `useBlocker`.
- Staff (`useReadOnly()`): no approve, no ajuste, no comment composer; a test per screen.
- No commits, no dev servers, no `--linked` commands by implementers (controller only).

## Rulings

1. **Scope of this PR (see "Owner decision" at the end).** Native: Início, Aprovações with the **Posts** segment, the Post screen. The **Linha editorial** and **Material** segments render the existing `LinhaEditorialTab` and `MaterialTab` (web components, content mapping) under the native segmented control; their native rebuild is its own PR ("4b"), because `LinhaCard` (575 lines) holds its mutations inline and needs its own extract-first step.
2. **Native Post owns both post routes in app mode**, `aprovacoes/:postId` and `postagens/:postId` (share links and push payloads use `postagens/<id>`). With no `postId`, `postagens` still renders the web `PostagensPage` until PR 5. The post comes from `hubPostsQuery`; when absent there, from `hubPostQuery(token, id)`.
3. **Chrome context.** `HubAppShell` provides `AppChromeContext`; a page calls `useAppChrome({ title?, trailing?, hideTabBar? })` and the shell renders `HubNavBar` with them. The tab bar is hidden only while a page asks for it (Post). Default behaviour without a caller is PR 3's.
4. **After approve or ajuste on Post:** a toast (`post.approved` / `post.sentBack`) and `navigate` back to the parent tab (`replace`). No hold, no slide: `usePostAdvance` is the dialog's and is not used by the app screen.
5. **Deferred pieces of Post (until PR 9).** Media notes, the edit-suggestion editor and references show one row each in a "Mais opções" group; a tap opens the existing web `PostDetailDialog` for that post (lazy import, `standalone`), which carries all three. No pin, editor or upload is rebuilt here.
6. **Connected accounts on Início** are shown (existing `ConnectedAccounts`, content mapping) with `onOpenPlatform` a no-op until PR 9 adds Desempenho; rows show no chevron affordance of their own beyond the component's.
7. **Looks.** `useHubLook()` returns `'classic'` in app mode (one line, guarded by `isHubAppMode()`), so shared components never render the `pauta` variant inside the app.
8. **"Precisa de você" uses the badge's sources.** Rows: posts awaiting approval, open material items, linhas `enviada` (only with `feature_linha_editorial`), and the next shared agenda event within 48 hours (only with `feature_agenda`). The first three are exactly what `usePendingApprovalsCount` counts, so the Aprovações badge can never show a number next to "Tudo em dia". The linha row is an addition to the spec's list.
9. **Greeting.** `person?.nome` first word; when empty or absent (staff), the first word of `cliente_nome`. The client name goes under the title.
10. **Gutters.** `HubAppShell` keeps `px-4` on the outlet, so native pages add no side padding of their own and never use `hub-app-page` (that class is for the routes outside the shell).
11. **Confirmation stays synchronous on the shared path.** The extracted approval hook takes a `confirm: (message: string) => boolean`; the dialog passes `window.confirm` (same call order as today). The app screen asks with `PhoneConfirmSheet` first and then calls the hook with `() => true`.
12. **Comments and history** on the app screen are a `BottomSheet` ("Comentários e histórico") built on the extracted `usePostHistory`; the composer sends `submitApproval(token, id, 'mensagem', body)` as today.
13. **Still-web allowlist.** A new guard test lists the child routes that still mount a web page in app mode; this PR removes `''`, `aprovacoes/:postId?` (list and post) and the post case of `postagens/:postId?`. The list may only shrink.

## Review Focus

1. A post that stops being pending while the screen is open (approved elsewhere): the action bar disappears after the refusal and a notice is shown, no crash. → Task 5 test.
2. A cold open of `/postagens/<id>` for a post outside the loaded list, and for an id that does not exist ("Post indisponível" with a back button). → Task 5 test.
3. Typing an ajuste, then leaving: `useUnsavedWork` is on while there is text and off after send. → Task 5 test.
4. Staff viewer: no action bar, no composer, and `submitApproval` is never called. → Tasks 3, 4, 5 tests.
5. A workspace without `feature_linha_editorial` and with no material request: no segmented control at all (one segment). → Task 4 test.

---

### Task 1: Extract the Post logic into hooks (no behaviour change)

**Files:**
- Create: `apps/hub/src/hooks/usePostApproval.ts`, `apps/hub/src/hooks/usePostHistory.ts`, `apps/hub/src/lib/postCaptions.ts`, `apps/hub/src/lib/postFacts.ts`
- Modify: `apps/hub/src/components/posts/PostDetailDialog.tsx` (L434-479 captions, L603-661 `submit`, L692-772 facts and published links), `apps/hub/src/components/PostHistoryPanel.tsx` (L88-125 fetch and send)
- Test: `apps/hub/src/hooks/__tests__/usePostApproval.test.ts`, `usePostHistory.test.ts`, `apps/hub/src/lib/__tests__/postCaptions.test.ts`, `postFacts.test.ts`

**Interfaces (Produces):**
- `usePostApproval({ token, post, refs, onConfirmed, onNoLongerPending, confirm }): { submitting: boolean; error: string | null; submit(action: 'aprovado' | 'correcao', comentario: string, motivo: CorrectionReason | null, referenceIds?: number[]): Promise<boolean> }`; body is today's `submit` moved as is (same order: `submitApproval` → `refs.refresh()` → `onConfirmed(post, flash, …)`; `isNoLongerPendingError` branch → `onNoLongerPending`). `confirm` per ruling 11.
- `usePostHistory(token, postId): { items; loading; error; reload(): void; send(body: string): Promise<boolean>; sending: boolean }` (plain `useEffect` + `useState`, as today).
- `postCaptions(post, suggestion): { targets; groups; destinationCaptions }` (pure) and `postFacts(post, t): Fact[]`, `publishedLinks(post): { platform; url }[]` (pure).

- [ ] Step 1: record `git write-tree`; write the four new test files against the signatures above (cases: approve success order, correction with reason and reference ids, no-longer-pending branch, confirm false sends nothing; history load, failed load, send success and failure; captions for single platform, multi platform, with suggestion; facts for each post type).
- [ ] Step 2: run them, expect failure (modules missing).
- [ ] Step 3: move the code; the dialog and the panel call the new modules. No JSX, test id, string or call order changes.
- [ ] Step 4: `npx vitest run apps/hub/src/components apps/hub/src/pages apps/hub/src/hooks apps/hub/src/lib` passes.
- [ ] Step 5: `git diff --stat <tree> -- 'apps/hub/src/**/__tests__/**'` lists only the four new files. `git add` by path; report the tree id (it becomes the PR's first commit).

### Task 2: Shared derivations for Início, chrome context, look override

**Files:**
- Create: `apps/hub/src/lib/homeStats.ts`, `apps/hub/src/app/ui/AppChromeContext.tsx`
- Modify: `apps/hub/src/pages/HomePage.tsx` (L53, L93-112 use `homeStats`), `apps/hub/src/hooks/useHubLook.ts`, `apps/hub/src/app/ui/HubAppShell.tsx`, `apps/hub/src/app/ui/hub-app.css`
- Test: `apps/hub/src/lib/__tests__/homeStats.test.ts`, `apps/hub/src/app/ui/__tests__/AppChrome.test.tsx`, `apps/hub/src/hooks/__tests__/useHubLook.appMode.test.ts`

**Interfaces (Produces):**
- `homeStats(posts: HubPost[], now: Date): { pendingCount: number; thisMonthCount: number; approvalRate: number | null; nextPost: HubPost | null; upcoming: HubPost[] }` (`upcoming` = next five by `scheduled_at`); `greetingName(person, clienteNome): string` (ruling 9); `agendaWithin48h(itens, now)` over `proximosEventos`.
- `useAppChrome(opts: { title?: string; trailing?: ReactNode; hideTabBar?: boolean }): void` and `<AppChromeProvider>` in `HubAppShell`; the shell renders `HubNavBar title={chrome.title ?? t(info.titleKey)} trailing={chrome.trailing}` and omits `HubTabBar` (and the content's bottom tab padding) while `hideTabBar`.

- [ ] Step 1: tests: `homeStats` reproduces HomePage's numbers for a fixture (pending, month boundary, rate `null` with no decisions, next post); `greetingName` for person, empty `nome`, staff; `agendaWithin48h` boundaries; chrome: a page setting title/trailing/hideTabBar changes the shell and unmounting restores it; `useHubLook` is `'classic'` in app mode with `feature_hub_pauta` on, unchanged outside.
- [ ] Step 2: run, expect failure.
- [ ] Step 3: implement; `HomePage` consumes `homeStats` with identical output.
- [ ] Step 4: `npx vitest run apps/hub` passes, including `homePauta`, `homeMaterial`, `homeCalendarRange`, `HubAppShell`, `appModeChrome` untouched.

### Task 3: Native Início

**Files:**
- Create: `apps/hub/src/app/pages/InicioPage.tsx`, `apps/hub/src/app/pages/inicio/NeedsYouGroup.tsx`, `UpcomingGroup.tsx`, `StatTiles.tsx`
- Modify: `apps/hub/src/router.tsx` (index route: `isHubAppMode() ? import('./app/pages/InicioPage') : import('./pages/HomePage')`), `hub-app.css` (`hub-app-tiles`, `hub-app-tile`, `hub-app-thumb`), `hubApp.json` (pt, en: `home.*`)
- Test: `apps/hub/src/app/pages/__tests__/InicioPage.test.tsx`

**Interfaces:** Consumes `homeStats`, `greetingName`, `agendaWithin48h`, `hubPostsQuery`, `hubMaterialRequestsQuery`, `hubAgendaQuery`, `hubLinhasQuery`, `ConnectedAccounts`. Produces `InicioPage` (named export).

- [ ] Step 1: tests (provider stack as in `MaisPage.test.tsx`): title "Olá, Ana" from `person.nome`, client name under it; staff falls back to the client's first name; group "Precisa de você" shows only rows with something and each links to `aprovacoes`, `aprovacoes?aba=material`, `aprovacoes?aba=linha`, `agenda?ocorrencia=<id>`; all empty shows "Tudo em dia"; two tiles (posts this month, approval rate, "—" when none); "Próximas publicações" lists at most five and each links to `postagens/<id>`; an event at 47 h shows, at 49 h does not; no agenda query without `feature_agenda`; loading shows no "Tudo em dia".
- [ ] Step 2: run, expect failure.
- [ ] Step 3: build with `LargeTitleHeader`, `GroupedList`, `Cell`; strings exact: "Precisa de você", "Tudo em dia", "Próximas publicações", "Posts este mês", "Taxa de aprovação".
- [ ] Step 4: tests pass; `appChunkBoundary` passes.

### Task 4: Native Aprovações

**Files:**
- Create: `apps/hub/src/app/pages/AprovacoesAppPage.tsx`, `apps/hub/src/app/pages/aprovacoes/ApprovalCard.tsx`, `AjusteSheet.tsx`
- Modify: `router.tsx` (`aprovacoes/:postId?`: app mode imports `./app/pages/AprovacoesRoute`, which renders `PostAppPage` with a `postId` and `AprovacoesAppPage` without), `hub-app.css` (`hub-app-approval`, `hub-app-approval__media`, `__caption`, `__actions`), `hubApp.json` (`approvals.*`, `ajuste.*`)
- Create: `apps/hub/src/app/pages/AprovacoesRoute.tsx`
- Test: `apps/hub/src/app/pages/__tests__/AprovacoesAppPage.test.tsx`, `aprovacoes/__tests__/AjusteSheet.test.tsx`

**Interfaces:** Consumes `usePostApproval` (with a stub `refs` of `{ refresh: async () => {} }` on cards), `CORRECTION_REASONS`, `hubPostsQuery`, `hubLinhasQuery`, `hubMaterialRequestsQuery`, `LinhaEditorialTab`, `MaterialTab` (lazy imports). Produces `AjusteSheet({ open, onOpenChange, onSubmit(comentario, motivo), submitting })` reused by Task 5.

- [ ] Step 1: tests: segments Posts / Linha editorial / Material follow the web rules (`?aba=`, flag, material count) and Review Focus 5; a card shows media, date and network, two caption lines, "Pedir ajuste" and "Aprovar"; "Aprovar" asks with `PhoneConfirmSheet` only when the post has open media notes, then calls `submitApproval(token, id, 'aprovado', …)` and the card leaves the list after `['hub-posts']` invalidation; "Pedir ajuste" opens the sheet with the four reason chips and the text field, send disabled while empty, sends `'correcao'` with the trimmed text and the reason; `useUnsavedWork` true while the sheet has text; a card tap goes to `aprovacoes/<id>`; empty state "Tudo em dia. Nenhum post aguardando aprovação."; staff sees cards without the two buttons.
- [ ] Step 2: run, expect failure.
- [ ] Step 3: build. Posts sorted as the web page's default (`sortPostsChronologically`); no select mode, no media filter, no grid preview in the app.
- [ ] Step 4: tests pass.

### Task 5: Native Post screen

**Files:**
- Create: `apps/hub/src/app/pages/PostAppPage.tsx`, `apps/hub/src/app/pages/post/PostMediaPager.tsx`, `PostHistorySheet.tsx`, `PostWebFallback.tsx`
- Modify: `router.tsx` (`postagens/:postId?`: app mode imports `./app/pages/PostagensRoute`), `apps/hub/src/app/ui/navModel.ts` only if a title key is missing, `hub-app.css` (`hub-app-pager`, `hub-app-pager__dots`, `hub-app-pager__dot`), `hubApp.json` (`post.*`)
- Create: `apps/hub/src/app/pages/PostagensRoute.tsx` (with `postId`: `PostAppPage`; without: lazy web `PostagensPage`)
- Test: `apps/hub/src/app/pages/__tests__/PostAppPage.test.tsx`, `post/__tests__/PostMediaPager.test.tsx`, `PostHistorySheet.test.tsx`

**Interfaces:** Consumes `usePostApproval`, `usePostHistory`, `postCaptions`, `postFacts`, `publishedLinks`, `usePostReferences` (for `refs`), `AjusteSheet`, `useAppChrome`, `SharePostButton`'s link builder `buildHubPostLink`, `downloadGeralContent` / `canDownloadGeral`.

- [ ] Step 1: tests: `useAppChrome` gets `hideTabBar: true` and a share button; share uses `navigator.share({ url })` when present, else copies the link and toasts; pager shows one dot per media item and the active dot follows scroll (set `scrollLeft`, fire `scroll`); caption shown, per-platform captions as a `SegmentedControl` when `groups.length > 1`; group rows: date, network, "Comentários e histórico" (opens the sheet), "Baixar" only when `canDownloadGeral`; `BottomActionBar` with "Pedir ajuste" and "Aprovar" only when `status === 'enviado_cliente'` and not staff; approve success: toast and navigate to the parent tab (`aprovacoes` or `postagens` by route) with `replace`; Review Focus 1, 2, 3, 4; "Mais opções" rows open `PostWebFallback` (mock the dialog module) per ruling 5; history sheet lists items, composer sends `'mensagem'`, keeps the text on failure, `useUnsavedWork` while typing.
- [ ] Step 2: run, expect failure.
- [ ] Step 3: build. Pager is CSS scroll-snap, images and video as `PostMediaPane` resolves them (reuse its URL helpers, not its component); a tap on media opens `PostMediaLightbox` (existing, lazy).
- [ ] Step 4: tests pass; extend `appModeChrome.test.tsx` with one case: app mode at `/aprovacoes/123` renders no tab bar and a nav bar with back.

### Task 6: Guards, docs, gates

**Files:**
- Create: `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx`
- Modify: `CLAUDE.md` (one pt-BR gotcha bullet after the PR 3 one), the spec ("As built: PR 4")

- [ ] Step 1: `appNativeRoutes.test.tsx`: for each Hub child route in app mode, resolve the route's `lazy` and assert the component's module is under `src/app/pages/`, except a `STILL_WEB` list that this PR sets to: `postagens/:postId?` (list case only), `agenda`, `marca`, `paginas`, `paginas/:pageId`, `briefing`, `ideias`, `relatorios`, `relatorios/doc/:docId`, `relatorios/:month`, `mensagens`. A second assertion: outside app mode every route resolves to a module under `src/pages/` (or `app/pages/MaisPage`).
- [ ] Step 2: docs: rulings 1 to 13 as built, what is still web, deploy (merge = deploy, rollback = frontend).
- [ ] Step 3: `npm run lint`, `npm run format:check`, the five `tsc` commands, `npm run test`; report each exit code and every failing test name.

## Controller verification (after the final review)

Browser against staging at 400px and 1024px, light and dark: Início (with and without pending items), Aprovações (approve one test post, ask an ajuste on another), Post from a card and from a cold `/postagens/<id>`, share, history sheet, back targets, staff read-only, and the web Hub on a normal link unchanged (dialog still opens from Aprovações and Postagens).

## Owner decision (settled 2026-11-30)

The spec puts the native **Linha editorial** and **Material** segments in PR 4. The owner chose to keep PR 4 to Início, the Posts segment and Post, and to move those two segments to a separate PR "4b" (ruling 1). Until 4b they work inside the app with the web layout. Task 6 records this in the spec's delivery order ("4b. Native Linha editorial and Material segments", before PR 9's "no web layout reachable" assertion).
