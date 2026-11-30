# Hub app PR 4b: native Linha editorial and Material segments

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In app mode, the Linha editorial and Material segments of Aprovações are built with `@mesaas/ios-kit`; the web Hub does not change.

**Architecture:** The linha rules that today live inline in `LinhaCard` (mutation, scoped errors, the "ajuste needs text unless the client already commented" rules, counts) move to one hook and one lib file used by the web card and by the app. The `?pedido=` handling of `MaterialTab` moves to a hook used by both sides. `AprovacoesAppPage` then renders two native segments instead of the lazy web tabs.

**Tech Stack:** React 19, React Router v7, TanStack Query, `@mesaas/ios-kit`, i18n namespace `hubApp` (plus the existing `hubLinha`, `hubMaterial`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (section 3b row "Aprovações", Delivery order item 4b, "As built: PR 4"). Mockups: https://claude.ai/artifact/FkUSiQKGMiE3JSzGUxgMPf

## Global Constraints

- Frontend only. No migration, no edge function, no new `hub-*` endpoint, no new query key (`['hub-linhas', token]` via `HUB_LINHAS_KEY`, `['hub-material', token]` via `HUB_MATERIAL_KEY`).
- The web Hub's existing tests pass **unmodified**: no edit under `apps/hub/src/pages/aprovacoes/__tests__/`, `apps/hub/src/components/material/__tests__/`, `apps/hub/src/pages/__tests__/`.
- Extracted modules live in `apps/hub/src/hooks/` or `apps/hub/src/lib/` and import nothing from `src/app/` or `@mesaas/ios-kit`. `useLinhaActions` may use React Query (both `LinhaCard` tests have a `QueryClientProvider`) but imports from `api.ts` **only** `submitLinhaAcao` (the tests mock `api` with a closed factory).
- No file outside `src/app/` statically imports from `src/app/` or `@mesaas/ios-kit` (`appChunkBoundary.test.ts`).
- App screens: kit patterns only (`GroupedList`, `Cell`, `BottomSheet`, `PhoneConfirmSheet`, `BottomActionBar`, `FormRow`); no `hub-card`, no `hub-btn-*`, no `StatusPill`, no `window.confirm`. Icons `lucide-react`.
- Copy: pt and en in `packages/i18n/locales/{pt,en}/hubApp.json`, identical key shape; reuse `hubLinha` / `hubMaterial` keys wherever the text already exists. No em dashes.
- CSS only in `apps/hub/src/app/ui/hub-app.css`, every selector starting with `html[data-hub-app]`, classes prefixed `hub-app-` (`hubAppCss.test.ts`). No colour that works in one theme only.
- Unsent text and in-flight mutations call `useUnsavedWork`; never `useBlocker`.
- `url` column values go through `sanitizeExternalUrl` (`lib/security`).
- Staff (`useReadOnly()`): no approve, no ajuste, no comment, no "Enviar"; a test per segment.
- Implementers: no commits, no dev servers, no `--linked` commands (controller only). Formatters scoped to the files each task owns.

## Rulings

1. **Linha stays inline, no new route.** In app mode any second path segment under `aprovacoes/` opens `PostAppPage`, so a linha has no screen of its own. Each linha is a header plus one `GroupedList` per week; a tap on an item opens `LinhaItemSheet`.
2. **The material request dialog stays web until PR 9.** `MaterialRequestDialog` is built from `ReferencePicker`, `ReferenceRow` and `ReferenceViewer`, the references UI the spec already defers to PR 9. This PR makes the request **list** native and opens the existing dialog (lazy) from it. The spec's PR 9 list gains `MaterialRequestDialog` by name.
3. **Approving a whole linha asks first when items are still unanswered** (`pendentes > 0`): `PhoneConfirmSheet` with the existing `hubLinha:aprovarPendentesAviso` text. The web approves at once; on a phone the pinned bar is one thumb tap from approving a month. With nothing pending it sends directly.
4. **Pinned bar rule copied from the web:** the decision bar is a `BottomActionBar aboveTabBar` only when exactly one linha in the main list is `enviada`; otherwise each editable linha ends with the same buttons in flow.
5. **Errors:** every failed action toasts (`sonner`) and stays inline in the sheet or bar that sent it, as in PR 4.
6. **Loading, error, empty** of each segment use the existing `hubLinha:erroCarregar` / `vazio` and `hubMaterial:carregando` / `erro` / `vazio` texts.

## Review Focus

1. A row in `ajustes` exists and the user taps the bar: only "Enviar ajustes" may be offered (the server refuses `aprovado`); a 409 `itens_com_ajustes` from a stale tab shows `erroItensComAjustes`. Test in Task 1 (hook) and Task 4.
2. Ajuste on an item with empty text: refused with `item.ajusteObrigatorio` unless the client already commented on that item in this rodada; then it is sent without `comentario`. Test in Task 1.
3. A refetch drops the linha or changes its status while the item sheet is open with a draft: the sheet stays until closed, actions disappear, the draft keeps its `useUnsavedWork` hold. Test in Task 4.
4. `?aba=material&pedido=<id>` for a request that is no longer open: the param is dropped once the list loaded and no dialog opens; for an open one the dialog opens and survives the refetch that drops it (marked closed). Test in Task 2 (hook) and Task 5.
5. Staff sees both segments read-only: no action in the item sheet, no decision bar, material cell reads "Ver". Tests in Tasks 4 and 5.

---

### Task 1: extract the linha rules (web behaviour unchanged)

**Files:**
- Create: `apps/hub/src/lib/linhaView.ts`, `apps/hub/src/hooks/useLinhaActions.ts`
- Create tests: `apps/hub/src/lib/__tests__/linhaView.test.ts`, `apps/hub/src/hooks/__tests__/useLinhaActions.test.tsx`
- Modify: `apps/hub/src/pages/aprovacoes/LinhaCard.tsx`, `apps/hub/src/pages/aprovacoes/LinhaEditorialTab.tsx`

**Interfaces (Produces):**

```ts
// lib/linhaView.ts (pure)
export function splitLinhas(linhas: HubLinha[], now?: Date): { main: HubLinha[]; previous: HubLinha[] };
export function isClientComment(r: HubLinhaResposta): boolean;
export function isItensComAjustes(err: unknown): boolean;
export const LINHA_FORMATOS: HubLinhaFormato[]; // feed, carrossel, reels, stories
export interface LinhaSummary {
  total: number; aprovados: number; comAjuste: number; pendentes: number;
  hasAjuste: boolean; clientComments: number;
  formatos: { f: HubLinhaFormato; n: number }[]; // only n > 0
  generalNotes: HubLinhaResposta[];
}
export function linhaSummary(linha: HubLinha): LinhaSummary;
export function itemNotes(linha: HubLinha, itemId: string): HubLinhaResposta[];
export function itemHasClientComment(linha: HubLinha, itemId: string): boolean;
export function linhaWeeks(linha: HubLinha, lang: string, t: TFunction<'hubLinha'>): LinhaWeek[];

// hooks/useLinhaActions.ts
export interface LinhaActionError { scope: string; message: string } // scope: item id or 'linha'
export function useLinhaActions(token: string, linha: HubLinha): {
  busy: boolean;
  error: LinhaActionError | null;
  clearError(): void;
  decideItem(itemId: string, acao: 'aprovado' | 'pendente'): Promise<boolean>;
  commentItem(itemId: string, text: string): Promise<boolean>;
  /** Empty text is refused (item.ajusteObrigatorio, resolves false) unless the client already commented. */
  ajusteItem(itemId: string, text: string): Promise<boolean>;
  approveLinha(): Promise<boolean>;
  /** hasAjuste path: sends { acao: 'ajustes' } with no text. */
  sendAjustesLinha(): Promise<boolean>;
  /** 'sent' | 'failed' when the client already commented (sent without text); 'ask' when a text is needed. */
  askAdjustments(): Promise<'sent' | 'failed' | 'ask'>;
  /** Empty text sets ajustesObrigatorio on scope 'linha' and resolves false. */
  submitAdjustments(text: string): Promise<boolean>;
};
```

The hook owns the mutation (`onSettled` invalidates `[HUB_LINHAS_KEY, token]`), the error mapping (`erroItensComAjustes` vs `erroAcao`) and `useUnsavedWork(busy)`. Draft holds stay in the components.

- [ ] **Step 1:** Write `linhaView.test.ts`: `linhaSummary` counts (3 items, one `aprovado`, one `ajustes` → `aprovados 1, comAjuste 1, pendentes 1, hasAjuste true`); `clientComments` ignores `is_workspace_user` and blank text; `itemHasClientComment`; `splitLinhas` cases copied from the behaviour in `LinhaEditorialTab` (enviada first, decided of a past month under `previous`, newest first).
- [ ] **Step 2:** Write `useLinhaActions.test.tsx` (mock `../../api` with `{ submitLinhaAcao: vi.fn() }`, `QueryClientProvider`, i18n `hubLinha` pt): body sent by each method (`{ linha_id, acao, item_id?, comentario? }`); `ajusteItem(id, '')` without client comment → no call, error `{ scope: id, message: 'Conte o que precisa mudar neste post.' }`; with client comment → call without `comentario`; reject with `{ code: 'itens_com_ajustes' }` → `erroItensComAjustes`; `askAdjustments` → `'ask'` with no client comment and no call, `'sent'` with one; invalidation after success and after failure.
- [ ] **Step 3:** Run both, expect FAIL (modules missing).
- [ ] **Step 4:** Implement the two modules; move `splitLinhas` and the helpers out of `LinhaEditorialTab.tsx` / `LinhaCard.tsx`. `LinhaEditorialTab.tsx` re-exports `splitLinhas` from the lib.
- [ ] **Step 5:** Rewire `LinhaCard` onto `useLinhaActions` + `linhaSummary` + `linhaWeeks`. Markup, class names and the `Row` contract do not change; `Row`'s local `onInvalid` path may stay or call the hook, as long as the same message shows.
- [ ] **Step 6:** Run `npx vitest run apps/hub/src/pages/aprovacoes apps/hub/src/lib/__tests__/linhaView.test.ts apps/hub/src/hooks/__tests__/useLinhaActions.test.tsx`: all pass, `git diff --stat apps/hub/src/pages/aprovacoes/__tests__` empty.

### Task 2: extract the `?pedido=` handling

**Files:**
- Create: `apps/hub/src/hooks/useMaterialPedido.ts`, `apps/hub/src/hooks/__tests__/useMaterialPedido.test.tsx`
- Modify: `apps/hub/src/pages/aprovacoes/MaterialTab.tsx`

**Interfaces (Produces):**

```ts
export function useMaterialPedido(data: HubMaterialRequest[] | undefined): {
  entry: HubMaterialRequest | null; // live or sticky
  closed: boolean;
  open(postId: number): void; // sets ?pedido=, replace
  drop(): void;               // removes ?pedido=, replace
};
```

Contains the param parse (`parseInt(.., 10)` + `isNaN`), `useStickyMaterialRequest`, and the effect that drops a stale param once `data` is loaded. `MaterialTab` keeps its `onOpen` prop (the web page owns the tile click) and uses the hook for the rest.

- [ ] **Step 1:** Test with `MemoryRouter` + a location probe: open request with `?pedido=1` → `entry` set, `closed false`; data refetched without it → same `entry`, `closed true`; `?pedido=9` unknown after load → param removed, `entry null`; `?pedido=abc` → `entry null`; `open(3)` and `drop()` keep other params (`aba`).
- [ ] **Step 2:** Run, expect FAIL. Implement. Rewire `MaterialTab`.
- [ ] **Step 3:** `npx vitest run apps/hub/src/pages/aprovacoes/__tests__/materialTab.test.tsx apps/hub/src/hooks/__tests__/useMaterialPedido.test.tsx` passes; the existing test file is untouched.

### Task 3: copy and CSS for both segments (single owner of the shared files)

**Files:** Modify `packages/i18n/locales/pt/hubApp.json`, `packages/i18n/locales/en/hubApp.json`, `apps/hub/src/app/ui/hub-app.css`.

Keys (pt shown; en mirrors):

```json
"linha": {
  "itemOpen": "Abrir {{title}}",
  "noDate": "Sem data",
  "actions": "Ações do post",
  "comment": "Comentar",
  "commentSend": "Enviar comentário",
  "approveConfirmTitle": "Aprovar a linha editorial?",
  "previousShow": "Mostrar anteriores",
  "previousHide": "Ocultar anteriores",
  "approvedToast": "Linha editorial aprovada.",
  "sentBackToast": "Ajustes enviados.",
  "generalNotes": "Comentários gerais"
},
"material": {
  "send": "Enviar material",
  "view": "Ver pedido",
  "requestLabel": "Pedido de material de {{title}}"
}
```

Everything else comes from `hubLinha` / `hubMaterial` (item buttons, status words, progress, warnings, errors, format names).

CSS classes (all under `html[data-hub-app]`): `.hub-app-linha` (section gap), `.hub-app-linha__eyebrow`, `__title`, `__summary`, `__chips` (flex wrap, small neutral chips built with kit tokens), `__status--ok`, `__status--fix`, `.hub-app-linha-note` (thread bubble: author strong, text pre-line), `.hub-app-linha-item__day` (weekday + day leading block, 44px wide), `.hub-app-linha-bar` (progress text + buttons, used inside `BottomActionBar` and in flow), `.hub-app-linha-bar__hint`, `.hub-app-material__progress` (4px track, fill `--hub-app-tint`). Buttons reuse `.hub-app-button` and `.hub-app-approval__btn`.

- [ ] **Step 1:** Add keys to both locales; add the classes.
- [ ] **Step 2:** `npx vitest run apps/hub/src/app/__tests__/hubAppCss.test.ts packages/i18n` passes (locale parity).

### Task 4: native Linha editorial segment

**Files:**
- Create: `apps/hub/src/app/pages/aprovacoes/LinhaSegment.tsx`, `LinhaSection.tsx`, `LinhaItemSheet.tsx`, `LinhaDecisionBar.tsx`
- Create tests: `apps/hub/src/app/pages/aprovacoes/__tests__/LinhaSegment.test.tsx`, `LinhaItemSheet.test.tsx`

**Consumes:** Task 1 (`useLinhaActions`, `linhaView`), Task 3 (keys, classes), `hubLinhasQuery`, `useHub`, `useReadOnly`, `linhaFormat` (`dayParts`, `formatColumnValue`, `instantLabel`, `monthName`), `sanitizeExternalUrl`.

**Produces:** `export function LinhaSegment(): JSX.Element` (no props; reads token and workspace name from `useHub()`).

Behaviour:
- `LinhaSegment`: query states (ruling 6); `splitLinhas`; main list of `LinhaSection`; "Anteriores" as a `GroupedList` with one `Cell` that toggles (label `hubLinha:anteriores`, value = count, `aria-expanded`), collapsed by default; `pinned = main.filter(enviada).length === 1`.
- `LinhaSection({ linha, token, agencia, pinnedBar })`: month eyebrow, title (`linha.titulo` or `hubLinha:titulo`), summary line (same `resumo.*` key choice as the web), format chips, status chip (`aprovadaEm` / `ajustesEm`), `hubLinha:intro` when `enviada`; general notes; one `GroupedList` per week (`header` = week label, `headerAs="h3"`); each item a `Cell`: leading day block, `label` = title or `semTitulo`, `subtitle` = format name plus first line of `direcao`, `value` = "Aprovado" / "Ajuste pedido" when decided, `chevron`, `aria-label` = `linha.itemOpen`. One `useLinhaActions` per section, passed to the sheet and the bar.
- `LinhaItemSheet({ open, onOpenChange, linha, item, actions, editable })`: `BottomSheet` (`detents ['large']`, title = item title). Shows date, format, extra columns (`url` type as a link through `sanitizeExternalUrl`, `target="_blank" rel="noopener noreferrer"`), `direcao`, the item thread ("Equipe" / "Você"). When `editable`: undecided → "Aprovar" and "Pedir ajuste"; decided → "Desfazer"; always "Comentar". "Pedir ajuste" and "Comentar" switch the sheet to a compose state (`FormRow` textarea, max 2000, label `item.ajusteRotulo` or `seuComentario`, hint `item.ajusteComComentario` when it applies, "Cancelar"). A saved comment or ajuste clears the draft and returns to the detail; approve and undo keep the sheet open and show the new state. `useUnsavedWork(draft.trim() !== '')`. `editable = linha.status === 'enviada' && !readOnly`; the sheet reads the item from the current `linha` prop and, if the item is gone, keeps the last one it showed with no actions.
- `LinhaDecisionBar({ linha, actions, pinned })`: progress (`progresso` + `progressoAjustes`), hint `aprovarPendentesAviso` when `!hasAjuste && pendentes > 0`; `hasAjuste` → one button `enviarAjustesLinha`; else `pedirAjustes` and `aprovar`. "Pedir ajustes": `askAdjustments()`; on `'ask'` opens a `BottomSheet` with a textarea (`ajustesRotulo`, `useUnsavedWork` on the text) whose send calls `submitAdjustments`. "Aprovar": ruling 3. Success toasts `linha.approvedToast` / `linha.sentBackToast`. Rendered only when `editable`. `pinned` → `BottomActionBar aboveTabBar`, else in flow.

- [ ] **Step 1:** `LinhaSegment.test.tsx` (mock `../../../../api` `fetchLinhas` and `submitLinhaAcao` following the factory in `AprovacoesAppPage.test.tsx`; pt `hubLinha` + `hubApp`): weeks and items render as groups; decided linha of a past month only after tapping "Anteriores"; one `enviada` → bar present; two `enviada` → two in-flow bars, no `.phone-bottom-bar`; "Aprovar linha editorial" with pending items opens the confirm and sends `{ acao: 'aprovado' }` only after confirming; with an item in `ajustes` only "Enviar ajustes" shows; 409 `itens_com_ajustes` shows the message; staff → no bar; load error and empty texts.
- [ ] **Step 2:** `LinhaItemSheet.test.tsx`: approve sends `{ acao: 'aprovado', item_id }`; "Pedir ajuste" with empty text shows `item.ajusteObrigatorio` and sends nothing; with a prior client comment sends without `comentario`; comment saved clears the draft; failed save keeps the draft; `url` extra with `javascript:` renders as text, not a link; staff and a non-`enviada` linha show no buttons; linha prop changes to `aprovada` while composing → buttons gone, text still there.
- [ ] **Step 3:** Run, expect FAIL. Implement the four files.
- [ ] **Step 4:** `npx vitest run apps/hub/src/app/pages/aprovacoes` passes.

### Task 5: native Material segment

**Files:**
- Create: `apps/hub/src/app/pages/aprovacoes/MaterialSegment.tsx`, `apps/hub/src/app/pages/aprovacoes/__tests__/MaterialSegment.test.tsx`

**Consumes:** Task 2 (`useMaterialPedido`), Task 3, `hubMaterialRequestsQuery`, `materialTitle`, `shortDate` (`lib/materialDates`), `getTipoLabel`, `useReadOnly`.

**Produces:** `export function MaterialSegment(): JSX.Element`.

Behaviour: query states (ruling 6). One `GroupedList` per request, in the server's order: `header` = title (`materialTitle`), `aria-label` = `material.requestLabel`; first `Cell` = progress (`hubMaterial:progresso`, with the `.hub-app-material__progress` bar, `role="progressbar"` and the same aria values as `MaterialTile`), `subtitle` = "tipo · data" (`semData` without a date; no tipo → date only); one `Cell` per item with a check or empty-circle icon and an sr-only "Enviado" / "Pendente" prefix; last `Cell` = `material.send` (staff: `material.view`) with `chevron`, `onClick` = `open(post_id)`. `MaterialRequestDialog` is loaded with `lazy` and rendered in `Suspense` when `entry` is set (`entry`, `closed`, `open`, `onOpenChange` → `drop()`).

- [ ] **Step 1:** Test (mock `services/materialRequests` as `materialTab.test.tsx` does, mock `components/material/MaterialRequestDialog` to a marker that prints `closed`): groups and item states render; tapping "Enviar material" sets `?pedido=<id>` and mounts the dialog marker; request dropped by a refetch while open → marker stays with `closed true`; `?pedido=9` unknown → param removed, no marker; staff label "Ver pedido"; loading, error, empty texts.
- [ ] **Step 2:** Run, expect FAIL. Implement.
- [ ] **Step 3:** `npx vitest run apps/hub/src/app/pages/aprovacoes/__tests__/MaterialSegment.test.tsx` passes.

### Task 6: wire the page, guard, docs

**Files:**
- Modify: `apps/hub/src/app/pages/AprovacoesAppPage.tsx`, `apps/hub/src/app/pages/__tests__/AprovacoesAppPage.test.tsx`
- Create: `apps/hub/src/app/__tests__/aprovacoesNativeSegments.test.tsx`
- Modify: `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` ("As built: PR 4b"; PR 9 list names `MaterialRequestDialog`), `CLAUDE.md` (PR 4 bullet: the two segments are native, the request dialog is web until PR 9)

- [ ] **Step 1:** `AprovacoesAppPage` imports `LinhaSegment` and `MaterialSegment` statically (same chunk) and drops the two `lazy` web tabs and the `onOpen` plumbing. Visibility rules and `?aba=` handling do not change.
- [ ] **Step 2:** Update `AprovacoesAppPage.test.tsx`: mock the two native segments to markers and assert those; keep every other assertion.
- [ ] **Step 3:** Guard `aprovacoesNativeSegments.test.tsx`: mock `pages/aprovacoes/LinhaEditorialTab`, `LinhaCard`, `MaterialTab`, `MaterialTile` to `data-testid="web:*"` markers; render `AprovacoesAppPage` at `?aba=linha` (flag on, one linha) and `?aba=material` (one request); assert no `web:*` marker and that the real native segment content is there.
- [ ] **Step 4:** Docs.
- [ ] **Step 5:** Controller gates: `npm run lint`, `npm run format:check`, the five `tsc` commands, `npm run test`.

## Execution order

Wave A in parallel: Tasks 1, 2, 3 (disjoint files). Wave B in parallel: Tasks 4, 5. Then Task 6. Task review after each, whole-branch review at the end, then a browser check.

## Browser check (controller)

Staging has the schema but the test workspace (`81090af6…`) has no linha and no material request: seed one linha `enviada` with about 6 items (through `linha_editorial_criar` / `enviar` as the workspace owner, or direct inserts in the disposable checkout) and one open material request on post 10, turn `feature_linha_editorial` on by override, check at 400px light and dark and at 1024px, then remove the seed. If seeding proves impractical, say so in the PR: tests only.

## Two commits

1. `refactor(hub): extrai as regras da linha editorial e o pedido de material` (Tasks 1, 2).
2. `feat(hub): Linha editorial e Material nativos no app Mesaas Hub (PR 4b)` (Tasks 3 to 6).
