# Mesaas Rewind frontend (PR B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Rewind player (`packages/rewind`) and wire it into the CRM (agency rewind, client rewind review) and the Hub (published client rewind), against the fixtures until PR A is deployed.

**Architecture:** A pure builder turns a `RewindSnapshot` into fully resolved slides (strings already translated and formatted); `RewindPlayer` renders them on a 405x720 logical stage scaled to fit, with the art layer extending to the viewport edges. The share card is drawn on a canvas from the summary slide. Apps own data fetching and saving; the package owns look, copy and image.

**Tech Stack:** React 19, TypeScript, plain CSS (prefixed `rw-`), `@fontsource/unbounded` (latin 800 only), Vitest, TanStack Query in the apps.

**Spec:** `docs/superpowers/specs/2026-12-04-rewind-design.md` (section "PR B: frontend"); contract `docs/superpowers/specs/assets/2026-12-04-rewind/rewind-snapshot.ts`; look `.../prototype/template.html`; copy `.../prototype/ws.js`, `cl.js`.

## Global Constraints

- Touch only `apps/`, `packages/`, `vercel.json`, root `package.json`/lock, docs. Never `supabase/`.
- Types copied verbatim from the contract; shape unchanged.
- No module-scope `window`, `document`, `navigator`, storage access anywhere in `packages/rewind` (landing prerender runs every CRM module in Node).
- No router dependency in the package. Package CSS imported only by `RewindPlayer.tsx` (reached only from lazy pages).
- Copy: pt and en in `packages/i18n/locales/{pt,en}/rewind.json`; no em dashes, sentence case, no emoji; numbers per language (`pt-BR`, `en-US`); comparison lines computed.
- Never "Wrapped" or "Retrospectiva". Watermark exactly once per screen: pt "feito com mesaas", en "made with mesaas", ~55% opacity, no logo.
- 28px side margins; no element with a percentage width carries a side margin.
- Motion off under `prefers-reduced-motion`. Real buttons, visible focus, ArrowLeft/ArrowRight/Escape.
- Thresholds in one module `packages/rewind/src/constants.ts`.
- No peer comparison lines (the prototype's "9 em cada 10 perfis" is dropped), and no sentence the data cannot back ("Inclusive nos feriados", "21 clientes cresceram").

## Review Focus

1. Brand colour that is near-black, near-white or grey (`#1a1a2e` in fixtures): glows must stay visible and text contrast >= 4.5:1; grey falls back to the palette. Test in `theme.test.ts`.
2. Months before `since` are `null`: bars drop them, per-day/per-week rates count days from `since`, not 1 January. Test with `cliente-thin.json`.
3. Summary with fewer than 3 surviving stats: no summary slide, the player ends on the last surviving slide and has no share button. Test in `slides.test.ts`.
4. Very long numbers or names (`1.234.567.890`, a 60-char client name): big number font shrinks, names truncate with ellipsis, nothing crosses the margins. Test in `sizing.test.ts`.
5. `hidden_slides` containing `summary` or an unknown id: summary removed, unknown ignored, no crash. Test in `slides.test.ts`.

---

## Phase 1: `packages/rewind`

### Task 1: Package skeleton, types, constants, formatting, i18n

**Files:**
- Create: `packages/rewind/package.json` (`@mesaas/rewind`), `packages/rewind/index.ts`, `src/types.ts`, `src/constants.ts`, `src/format.ts`, `src/i18n.ts`
- Create: `packages/i18n/locales/pt/rewind.json`, `packages/i18n/locales/en/rewind.json`
- Modify: alias `@mesaas/rewind` in `apps/crm/tsconfig.json`, `apps/hub/tsconfig.json`, `apps/crm/vite.config.ts`, `apps/hub/vite.config.ts`, `vitest.config.ts`
- Test: `packages/rewind/__tests__/format.test.ts`, `packages/rewind/__tests__/i18n.test.ts`

**Interfaces (produces):**
- `type RewindLang = 'pt' | 'en'`; `type RewindViewer = 'owner' | 'admin' | 'member' | 'client'`
- `rt(lang, key: string, vars?: Record<string, string | number>): string`; `hasRewindKey(lang, key)`
- `formatInt`, `formatCompact` ("18,4 mi", "312 mil", "1.284"; en "18.4M", "312K", "1,284"), `formatSigned`, `formatDuration(lang, minutes)` ("6h 40", "5h", "9 min"), `formatDecimal(lang, n, digits)`, `monthName`, `monthInitial`, `formatHour(lang, h)` ("19h" / "7 PM"), `zonedParts(iso)` → `{weekday, hour, month}` in America/Sao_Paulo.

- [ ] Tests: compact boundaries (999, 1000, 9999, 12_000, 312_000, 1_200_000, 18_400_000) in both languages; duration (9, 60, 300, 400); `zonedParts('2026-08-11T22:00:00Z')` = `{weekday: 2, hour: 19, month: 7}`; pt/en key parity; no value contains an em dash or emoji.
- [ ] Implement; `npx vitest run packages/rewind`; commit.

### Task 2: Slide builder

**Files:** Create `src/slides.ts`, `src/compare.ts`. Test `__tests__/slides.test.ts`.

**Interfaces (produces):**
```ts
type Slide =
  | { kind: 'intro'; id; theme; eyebrow; big; title; body }
  | { kind: 'number'; id; theme; tag?; eyebrow; big; unit; body; bars?: Bar[]; note? }
  | { kind: 'rank'; id; theme; tag?; title; rows: RankRow[]; body; note? }
  | { kind: 'top'; id; theme; title; tipo; caption; stats: Stat[]; body; thumbnailUrl? }
  | { kind: 'persona'; id; theme; eyebrow; title; body; traits: string[] }
  | { kind: 'summary'; id; theme; eyebrow; title; stats: Stat[]; foot?; exportStats: Stat[] };
buildSlides(snapshot, { hiddenSlides?: readonly string[]; viewer: RewindViewer; lang }): Slide[]
buildHeader(snapshot, lang): { owner: string; byline: string; initials: string }
```
Rules: spec "Skip rules", plus workspace `team` only for owner/admin, `portfolio` only for owner; `watch` skipped under 60 minutes; `best_time` skipped when `lift <= 1`; `engagement` skipped when all zero; `formats` skipped when `by_tipo` empty; summary stats only from surviving slides, max 6, skipped under 3; `exportStats` never includes portfolio. Themes per slide id from the prototype.

- [ ] Tests: `workspace.json` as owner → all 13 ids in order; as admin → no `portfolio`; `cliente.json` → all 12; `cliente-thin.json` → no `followers`, `watch`, `gbp`, `best_time`; hidden `['summary','nope']` drops summary only; posts body pt for `workspace.json` = "São 3,5 por dia."; watch body = "São 81 dias seguidos de vídeo, sem pausa para o café."; top_post with `multiple_of_avg: 1.5` → absent; summary under 3 stats → absent.
- [ ] Implement; run; commit.

### Task 3: Theme, sizing, art layer, player, share card

**Files:** Create `src/theme.ts`, `src/sizing.ts`, `src/fonts.ts`, `src/RewindArt.tsx`, `src/SlideView.tsx`, `src/RewindPlayer.tsx`, `src/shareCard.ts`, `src/rewind.css`. Tests `__tests__/theme.test.ts`, `__tests__/sizing.test.ts`, `__tests__/player.test.tsx`.

**Interfaces (produces):**
- `bigFontSize(text: string): number` = `floor(min(112, 330 / (len * 0.72)))`, floor 28.
- `resolveThemes(scope, brandColor?): Record<ThemeName, Theme>`; `contrastRatio(a, b)`.
- `ensureDisplayFont(): Promise<void>` (no-op without `document.fonts`, 3s timeout).
- `renderShareCard(input): Promise<Blob>` (1080x1920 PNG, gradients only, no `ctx.filter`).
- `RewindPlayer(props: { snapshot; hiddenSlides?; viewer; lang; onClose; onShare?: (file: { blob: Blob; filename: string }) => Promise<void> | void })`.

- [ ] Tests: sizing never > 112, estimated width <= 330 for lengths 1-14; brand `#1a1a2e` and `#c2410c` give fg contrast >= 4.5 on every theme bg; `#808080` falls back to palette; player renders intro, ArrowRight advances, Escape calls `onClose`, share button absent without `onShare`, exactly one watermark per screen.
- [ ] Implement, porting `template.html` styles; commit.

## Phase 2: wiring

### Task 4: CRM data layer, routes, pages, entry points
- `apps/crm/src/store/rewind.ts`: `listRewinds()`, `getRewind(id)`, `generateRewind({scope, cliente_id?})`, `setRewindHiddenSlides(id, hidden)`, `publishRewind(id)`, `unpublishRewind(id)`; calls the `rewind` edge function with the user JWT. Dev-only fixtures behind `import.meta.env.DEV` and `localStorage['mesaas:rewind-fixtures'] === '1'` (read inside the function, never at module scope).
- Query keys `['rewind', 'list']`, `['rewind', id]`.
- Lazy routes `/rewind`, `/rewind/cliente/:id` behind `ProtectedRoute`; `vercel.json`; `APP_ROUTE_PREFIXES`.
- Agency page (owner/admin), client review page (generate, play, toggle screens, Enviar ao cliente, Recolher, copy Hub link), dismissible dashboard card (`mesaas:rewind-card-dismissed:<year>`), client page action "Rewind 2026".
- Tests: store maps responses and errors; review page toggles call the store; publish/unpublish per status; card dismissal persists.

### Task 5: Hub route and Início card
- `fetchHubRewind(token)` in `api.ts` via `hubHeaders()`; `hubRewindQuery`.
- Child route `rewind` (web and app), player full screen; save via `saveFiles` in app mode, `navigator.share` with files or download on the web; staff can view.
- Card on web Início and app Início while a published rewind exists.
- Guards updated: `appNativeRoutes`, `noWebLayoutInApp`, `appChunkBoundary`, `fetchAllowlist`.

### Task 6: Verification and PR
- Browser pass with fixtures (pt/en, thin, phone viewport, share export); CI checks; CLAUDE.md entry; open PR.
