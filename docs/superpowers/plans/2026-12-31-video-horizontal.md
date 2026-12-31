# Vídeo vertical e vídeo horizontal: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the team plan a post as "Vídeo vertical" or "Vídeo horizontal", and suggest the switch when the uploaded file does not match.

**Architecture:** `tipo` stays `reels`; a new `video_orientacao` column holds the orientation. A pure helper turns the pair into a display format (five values) used only by labels, icons, colors, counts and filters. Publishing never reads the column.

**Tech Stack:** Postgres (Supabase), Deno edge functions, React 19, TanStack Query, Vitest, i18next.

**Spec:** `docs/superpowers/specs/2026-12-31-video-horizontal-design.md`

## Global Constraints

- Column: `video_orientacao text NOT NULL DEFAULT 'vertical'`, CHECK `('vertical', 'horizontal')`. Meaningful only with `tipo = 'reels'`.
- Behavior reads `tipo`; label, icon, color, count and filter read `displayFormat`. `video_horizontal` never reaches the database, the `tipo` column or an API.
- Missing `video_orientacao` in any payload means `vertical`.
- Labels: pt "Vídeo vertical" / "Vídeo horizontal"; en "Vertical video" / "Horizontal video". No em-dashes in copy. Every new string goes in both `packages/i18n/locales/pt` and `en`.
- Horizontal color `#f97316`. Order: Imagem, Carrossel, Vídeo vertical, Vídeo horizontal, Stories.
- Orientation of a file: width / height > 1.05 horizontal, < 0.95 vertical, otherwise null.
- `instagram-publish*`, `tiktok-publish*`, reports, Rewind, client e-mails and `apps/mcp-widgets` do not change.
- No database push, function deploy, push, PR or merge without Eduardo's explicit OK.
- Use a unique migration version above `origin/main`'s last one; recheck before opening a PR.

## Review Focus

1. A post goes from Imagem to Vídeo horizontal: both fields must travel in one request, or the trigger drops the orientation (Task 4).
2. A video without width/height, or with 0: no suggestion and no crash (Tasks 2 and 7).
3. `localStorage` blocked or holding invalid JSON: the suggestion still shows and "Manter assim" still hides it for the session (Task 7).
4. A Hub response from the old function, without the field: "Vídeo vertical", never `undefined` (Task 9).
5. A saved filter `tipos=reels`: opens as Vídeo vertical only and does not include horizontals (Task 5).

## Before Task 1

- [ ] **Gate (Eduardo):** publish one 16:9 video from a test account to Instagram and TikTok. If either network refuses it, stop and return to the spec. Do not publish without his OK.
- [ ] `git fetch origin && git switch -c feat/video-horizontal origin/main`, then bring the spec and this plan with `git checkout claude/nervous-wing-8b0e06 -- docs/superpowers/specs/2026-12-31-video-horizontal-design.md docs/superpowers/plans/2026-12-31-video-horizontal.md` and commit them.
- [ ] Compare `origin/main` with 280d7cca3 for the files below. Line numbers here are from that commit.

---

### Task 1: Migration

**Files:**

- Create: `supabase/migrations/20261231000001_video_orientacao.sql`
- Create: `supabase/tests/entitlements/112_video_orientacao.sql`
- Modify: `supabase/tests/entitlements/99_duplicate_post.sql:48-67` (add `'video_orientacao'` under "copiadas")

**Interfaces:**

- Produces: `workflow_posts.video_orientacao`, `linha_editorial_itens.video_orientacao`; trigger function `public.normalize_video_orientacao()`.

- [ ] **Step 1: Write the failing SQL suite.** Follow the layout of `99_duplicate_post.sql` (`\set ON_ERROR_STOP on`, `_helpers.sql`, one `begin ... rollback`). One `do $$` block per case, with these assertions:

```sql
-- vo.1 default
assert (select video_orientacao from workflow_posts where id = v_post) = 'vertical';
-- vo.2 reels + horizontal in one update sticks
update workflow_posts set tipo = 'reels', video_orientacao = 'horizontal' where id = v_post;
assert (select video_orientacao from workflow_posts where id = v_post) = 'horizontal';
-- vo.3 leaving reels resets it, and coming back starts vertical
update workflow_posts set tipo = 'feed' where id = v_post;
assert (select video_orientacao from workflow_posts where id = v_post) = 'vertical';
update workflow_posts set tipo = 'reels' where id = v_post;
assert (select video_orientacao from workflow_posts where id = v_post) = 'vertical';
-- vo.4 an invalid value raises check_violation
-- vo.5 duplicate_post and duplicate_workflow keep 'horizontal'
-- vo.6 linha_editorial_converter carries 'horizontal' from the item to the post
-- vo.7 a converted item refuses a change of only video_orientacao with 'linha_item_convertido'
-- vo.8 a dated item outside the linha's month is still accepted (guard copied from 20261031000004)
-- vo.9 grants
assert has_column_privilege('authenticated', 'public.linha_editorial_itens', 'video_orientacao', 'INSERT');
assert has_column_privilege('authenticated', 'public.linha_editorial_itens', 'video_orientacao', 'UPDATE');
assert not has_column_privilege('anon', 'public.linha_editorial_itens', 'video_orientacao', 'SELECT');
```

Reuse the environment builders of `99_duplicate_post.sql`, `99_duplicate_workflow.sql` and `99_linha_editorial_rpcs.sql` for vo.5 to vo.8.

- [ ] **Step 2: Run it.** Against the local stack: `psql "$SUPABASE_DB_URL" -f supabase/tests/entitlements/112_video_orientacao.sql`. Expected: `column "video_orientacao" does not exist`.
- [ ] **Step 3: Write the migration.** Two `ALTER TABLE ... ADD COLUMN` with named CHECKs, then:

```sql
CREATE OR REPLACE FUNCTION public.normalize_video_orientacao()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.tipo <> 'reels' THEN NEW.video_orientacao := 'vertical'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workflow_posts_video_orientacao
  BEFORE INSERT OR UPDATE ON public.workflow_posts
  FOR EACH ROW EXECUTE FUNCTION public.normalize_video_orientacao();
-- Must sort before linha_item_guard, which compares the final value.
CREATE TRIGGER linha_editorial_itens_a0_video_orientacao
  BEFORE INSERT OR UPDATE ON public.linha_editorial_itens
  FOR EACH ROW EXECUTE FUNCTION public.normalize_video_orientacao();
GRANT INSERT (video_orientacao), UPDATE (video_orientacao)
  ON public.linha_editorial_itens TO authenticated;
```

Then recreate three functions, each copied verbatim from its latest definition, with SECURITY, search_path, REVOKE and GRANT kept. Run `grep -l 'FUNCTION public.<name>' supabase/migrations/*` first; at 280d7cca3 the sources are:

| Function                    | Source                                     | Only change                                                   |
| --------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| `_clone_post_row`           | `20261111000001_ig_story_user_tags.sql`    | add `video_orientacao` / `s.video_orientacao` to the INSERT   |
| `linha_editorial_converter` | `20261117000004_...:1491`                  | add `i.video_orientacao` to the loop SELECT and to the INSERT |
| `linha_item_guard`          | `20261031000004_linha_item_data_livre.sql` | add the column to both sides of the frozen-row comparison     |

- [ ] **Step 4: Verify.** Reset the local database, then `npm run test:db`. Expected: every file PASS, including `99_duplicate_post`. Diff each recreated function against its source and confirm that only the listed change appears.
- [ ] **Step 5: Commit** `feat(db): add video_orientacao to posts and linha editorial items`.

---

### Task 2: Shared format helpers

**Files:**

- Modify: `supabase/functions/_shared/platform-registry.ts`
- Test: `apps/crm/src/pages/entregas/__tests__/displayFormat.test.ts` (create)

**Interfaces:**

- Produces, all exported from `@mesaas/platforms`:

```ts
export const VIDEO_ORIENTACOES = ['vertical', 'horizontal'] as const;
export type VideoOrientacao = (typeof VIDEO_ORIENTACOES)[number];
export const DISPLAY_FORMATS = [
  'feed',
  'carrossel',
  'reels',
  'video_horizontal',
  'stories',
] as const;
export type DisplayFormat = (typeof DISPLAY_FORMATS)[number];
export const DISPLAY_FORMAT_LABELS: Record<DisplayFormat, string>;
export function displayFormat(tipo: ContentFormat, orientacao?: string | null): DisplayFormat;
export function fromDisplayFormat(f: DisplayFormat): {
  tipo: ContentFormat;
  video_orientacao: VideoOrientacao;
};
export function mediaOrientacao(
  width?: number | null,
  height?: number | null,
): VideoOrientacao | null;
```

- [ ] **Step 1: Write the failing test.**

```ts
it('only reels + horizontal is video_horizontal', () => {
  expect(displayFormat('reels', 'horizontal')).toBe('video_horizontal');
  expect(displayFormat('reels', 'vertical')).toBe('reels');
  expect(displayFormat('reels')).toBe('reels');
  expect(displayFormat('reels', null)).toBe('reels');
  expect(displayFormat('feed', 'horizontal')).toBe('feed');
});
it('round-trips every display format', () => {
  for (const f of DISPLAY_FORMATS) {
    const { tipo, video_orientacao } = fromDisplayFormat(f);
    expect(CONTENT_FORMATS).toContain(tipo);
    expect(displayFormat(tipo, video_orientacao)).toBe(f);
  }
});
it.each([
  [1920, 1080, 'horizontal'],
  [1080, 1920, 'vertical'],
  [1080, 1350, 'vertical'],
  [1080, 1080, null],
  [1050, 1000, null],
  [1051, 1000, 'horizontal'],
  [950, 1000, null],
  [949, 1000, 'vertical'],
  [0, 1080, null],
  [1920, 0, null],
  [null, null, null],
  [undefined, 1080, null],
])('mediaOrientacao(%s, %s) is %s', (w, h, expected) => {
  expect(mediaOrientacao(w, h)).toBe(expected);
});
```

- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/entregas/__tests__/displayFormat.test.ts`. Expected: FAIL, `displayFormat is not a function`.
- [ ] **Step 3: Implement.** No imports in this file; deno fmt style. `CONTENT_FORMATS`, `PLATFORM_DEFS` and `supportsFormat` stay as they are.
- [ ] **Step 4: Run** the test (PASS) and `npm run check:functions` (no errors).
- [ ] **Step 5: Commit** `feat(formats): add display format and file orientation helpers`.

---

### Task 3: CRM data and label maps

**Files:**

- Modify: `apps/crm/src/store/posts.ts` (`WorkflowPost`, `ClientePost`, `CLIENTE_POST_COLUMNS`, `mapClientePostRow`, `POST_CONTEXT_COLUMNS`, `mapPostContextRow`, `createAvulsoPost`), `apps/crm/src/store/mensagens.ts:118`
- Modify: `apps/crm/src/pages/entregas/postLabels.ts`, `tipoIcons.ts`, `postDestinations.ts:96`, `components/DestinationCaptionTabs.tsx:121`
- Modify: `packages/i18n/locales/{pt,en}/entregas.json` (`shared.tipo.video_horizontal`)
- Test: `__tests__/postLabels.test.ts`, `__tests__/postDestinations.test.ts`, and the store tests that assert the two column lists

**Interfaces:**

- Consumes: Task 2.
- Produces:
  - `video_orientacao?: VideoOrientacao` on `WorkflowPost` and `ClientePost`; `createAvulsoPost` accepts it too
  - `TIPO_LABELS`, `TIPO_COLORS`, `TIPO_BADGE_COLORS`, `TIPO_ICONS` keyed by `DisplayFormat`
  - `FORMAT_ORDER: readonly DisplayFormat[]` in `postLabels.ts`; `TIPO_ORDER` stays until Task 6 removes it
  - `postFormat(p: { tipo: ContentFormat; video_orientacao?: string | null }): DisplayFormat` in `postLabels.ts`
  - `nativeFormatHint(platform: PlatformId, tipo: ContentFormat, orientacao?: string | null): string | null`

- [ ] **Step 1: Write the failing tests.**

```ts
expect(TIPO_LABELS.video_horizontal).toBe('Vídeo horizontal');
expect(TIPO_COLORS.video_horizontal).toBe('#f97316');
expect(TIPO_LEGEND.map((l) => l.label)).toEqual([
  'Imagem',
  'Carrossel',
  'Vídeo vertical',
  'Vídeo horizontal',
  'Stories',
]);
// one vertical and one horizontal post on the same day
expect(marker.label).toBe('1 Vídeo vertical · 1 Vídeo horizontal');
expect(nativeFormatHint('instagram', 'reels', 'horizontal')).toBe('Vídeo horizontal → Reels');
expect(nativeFormatHint('tiktok', 'reels', 'horizontal')).toBe('Vídeo horizontal → Vídeo TikTok');
expect(nativeFormatHint('geral', 'reels', 'horizontal')).toBe('Vídeo horizontal');
expect(nativeFormatHint('instagram', 'reels')).toBe('Vídeo vertical → Reels');
// row mappers; assert mapClientePostRow (not exported) through getClientePosts
expect(mapPostContextRow({ ...row, video_orientacao: 'horizontal' }).video_orientacao).toBe(
  'horizontal',
);
expect(mapPostContextRow(row).video_orientacao).toBe('vertical');
```

- [ ] **Step 2: Run** those files with `npx vitest run`. Expected: FAIL on the new assertions.
- [ ] **Step 3: Implement.** `buildTipoDayMarkers` takes `video_orientacao` in its `Pick` and groups by `postFormat`. Icons: a rectangle with a play triangle, upright for `reels` and lying for `video_horizontal`, exported from `tipoIcons.ts` with the lucide prop shape (`size`, `className`, `aria-hidden`).
- [ ] **Step 4: Run** the tests and `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: both clean.
- [ ] **Step 5: Commit** `feat(crm): load video orientation and label the two video formats`.

---

### Task 4: Choosing the format on a post

**Files:**

- Modify: `apps/crm/src/pages/entregas/components/TipoToggle.tsx`, `PostEditorBody.tsx` (:201, :1144-1156, :1535-1546), `WorkflowDrawer.tsx` (:678, :1495, :1664, :1921, :1993, :2246), `StandalonePostDrawer.tsx` (:437, :1074, :1334), `NewAvulsoDialog.tsx`
- Test: `components/__tests__/TipoToggle.test.tsx`, `PostEditorBody.phone.test.tsx`, `PostEditorBody.destinations.test.tsx`, the drawers' and `NewAvulsoDialog`'s existing tests

**Interfaces:**

- Consumes: `FORMAT_ORDER`, `postFormat`, `fromDisplayFormat`.
- Produces:
  - `TipoToggle` props: `value: DisplayFormat`, `onChange: (f: DisplayFormat) => void`, `lockedReason` unchanged
  - `PostEditorBody` required prop `onPatch: (patch: Partial<WorkflowPost>) => Promise<boolean>` (true when saved)
  - inside `PostEditorBody`: `changeFormat(f: DisplayFormat): Promise<boolean>`, reused by Task 7

- [ ] **Step 1: Write the failing tests.**
  - `TipoToggle`: the five radios in order; clicking "Vídeo horizontal" calls `onChange('video_horizontal')`; all five disabled when locked.
  - `PostEditorBody`, desktop and phone, on a `feed` post, clicking "Vídeo horizontal":

```ts
expect(onPatch).toHaveBeenCalledTimes(1);
expect(onPatch).toHaveBeenCalledWith({ tipo: 'reels', video_orientacao: 'horizontal' });
expect(onFieldChange).not.toHaveBeenCalledWith('tipo', expect.anything());
```

- From `reels` with `ig_trial_strategy: 'auto'` to "Vídeo horizontal": the patch has no `ig_trial_strategy` and collaborators stay. To "Imagem": the same single patch carries `ig_trial_strategy: null`.
- Each drawer: `onPatch` makes one `updateWorkflowPost(id, patch)` call; on rejection it shows the same error toast as a field change and resolves `false`.
- `NewAvulsoDialog`: picking "Vídeo horizontal" calls `createAvulsoPost` with `tipo: 'reels', video_orientacao: 'horizontal'`.

- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `onPatch` is not a path for `status` or `scheduled_at`, which keep their own handling in `handleFieldChange`. The form in `NewAvulsoDialog` validates `z.enum(DISPLAY_FORMATS)` and converts on submit. `clearCollaboratorsFor({ tipo })` keeps receiving the database `tipo`.
- [ ] **Step 4: Run** the tests and the CRM `tsc`. Expected: clean.
- [ ] **Step 5: Commit** `feat(crm): pick vertical or horizontal video on a post`.

---

### Task 5: CRM lists, calendars and filters

**Files:**

- Modify, label/color/icon lookups: `components/layout/searchModel.ts:241` and its query, `automacoes/AutomationFormDialog.tsx:916`, `mensagens/components/PostChip.tsx:87-118`, and under `pages/entregas/`: `components/{CalendarGrid,CalendarPostDetailPanel,HistoryDrawer,PostProcessCard,PublicacoesPanel,SemProcessoSection,UnscheduledPostsSidebar,WorkflowCalendarView,WorkflowDrawer}.tsx`, `phone/{CalendarViewPhone,FluxoPhone,PhoneBoardCards}.tsx`, `views/{MinhaFilaView,PostsKanbanView,PostsListView}.tsx`
- Modify, filter: `boardFilters.ts:116`, `viewQuery.ts:150`, `components/EntregasFilters.tsx:59,491`, `phone/PhoneFiltersSheet.tsx:125,321`
- Modify, client calendar: `cliente-detalhe/components/ClientePostCalendar.tsx`, `ClientePostCalendarPhone.tsx`, `cliente-detalhe/tabs/EntregasTab.tsx:390`
- Modify: `packages/i18n/locales/{pt,en}/clients.json` (`contentFormat.video_horizontal`)
- Test: create `__tests__/tipoMapsUseDisplayFormat.test.ts`; extend `__tests__/boardFilters.test.ts`, the `viewQuery` test, `EntregasFilters.test.tsx`, `ClientePostCalendar.test.tsx`

**Interfaces:**

- Consumes: `postFormat`, `FORMAT_ORDER`.
- Produces: `EntregasFilters.filterTipos: DisplayFormat[]`; `video_orientacao` on the client calendar event type.

- [ ] **Step 1: Write the failing tests.**

```ts
// structural: scan apps/crm/src/**/*.{ts,tsx} except tests
const BAD = /\bTIPO_(LABELS|COLORS|BADGE_COLORS|ICONS)\s*\[[^\]]*\.tipo\s*\]/;
expect(offenders).toEqual([]);
// filter
expect(ids({ filterTipos: ['video_horizontal'] })).toEqual([horizontal.id]);
expect(ids({ filterTipos: ['reels'] })).toEqual([vertical.id]);
// a saved view from before this change
expect(parse('tipos=reels').filterTipos).toEqual(['reels']);
expect(parse('tipos=video_horizontal').filterTipos).toEqual(['video_horizontal']);
```

Also: the filter lists five options; the client calendar shows "Vídeo horizontal" and counts it apart from "Vídeo vertical". The structural test's exclusion list may name only the phone calendar's local map, which must itself move to `postFormat`.

- [ ] **Step 2: Run** them. Expected: FAIL; the structural test lists the offending files.
- [ ] **Step 3: Implement.** Replace each `X[post.tipo]` with `X[postFormat(post)]`. `PublicacoesPanel.tsx:28` copies fields one by one and must copy `video_orientacao`. Follow every row to its query: search and any embed that lists `tipo` must select the column. The client calendars gain the `video_horizontal` entry with `#f97316`. `CalendarPostDetailPanel.tsx:163` compares `tipo === 'reels'` for the play placeholder and stays.
- [ ] **Step 4: Run** the tests, `npx vitest run apps/crm/src/pages` and the CRM `tsc`. Expected: clean.
- [ ] **Step 5: Commit** `feat(crm): tell the two video formats apart in lists, calendars and filters`.

---

### Task 6: Linha editorial (CRM)

**Files:**

- Modify: `apps/crm/src/store/linhaEditorial.ts` (`LinhaItem`, `LinhaItemPatch`, `addItem:209`), `linha/linhaLogic.ts:9,52,99`, `linha/FormatoPill.tsx`, `linha/LinhaCell.tsx`, `linha/LinhaTable.tsx:343-348`, `linha/LinhaPhoneView.tsx:197`, `linha/LinhaEditorialView.tsx:257`, `linha/CriarPostsDialog.tsx`, `wizard/steps/StepReview.tsx:132`, `postLabels.ts` (drop `TIPO_ORDER`)
- Modify: `packages/i18n/locales/{pt,en}/linha.json`
- Test: `linha/__tests__/{linhaLogic.test.ts,LinhaTable.test.tsx,LinhaPhoneView.test.tsx,LinhaEditorialView.test.tsx}`; create `linha/__tests__/CriarPostsDialog.test.tsx` if none exists

**Interfaces:**

- Produces: `FormatoPill({ formato }: { formato: DisplayFormat })`; `formatBreakdown(itens): { formato: DisplayFormat; n: number }[]`; `LinhaItem.video_orientacao?: VideoOrientacao`.

Copy, pt / en:

| Key                | `reels`                            | `video_horizontal`                     |
| ------------------ | ---------------------------------- | -------------------------------------- |
| `logic.tipoPlural` | Vídeos verticais / Vertical videos | Vídeos horizontais / Horizontal videos |
| `view.tipoResumo`  | Vídeo vertical / Vertical video    | Vídeo horizontal / Horizontal video    |

- [ ] **Step 1: Write the failing tests.**
  - `formatBreakdown` with one of each returns `[{ formato: 'reels', n: 1 }, { formato: 'video_horizontal', n: 1 }]`.
  - `nomeFluxoPadrao` returns "Vídeos verticais de novembro", "Vídeos horizontais de novembro", and "Linha de novembro" for a mix.
  - Picking "Vídeo horizontal" in a cell calls the patch once with `{ tipo: 'reels', video_orientacao: 'horizontal' }`.
  - `addItem` sends `video_orientacao: 'horizontal'` when given and `'vertical'` when not.
  - `CriarPostsDialog` in "por formato" shows one row per video format; choosing template A for vertical and B for horizontal applies A to the vertical post and B to the horizontal one.
  - Update existing "Reels" expectations to the copy above.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/entregas/linha`. Expected: FAIL.
- [ ] **Step 3: Implement.** `porTipo` in `CriarPostsDialog` is keyed by `DisplayFormat`. Remove `TIPO_ORDER` and its last uses.
- [ ] **Step 4: Run** the tests, the CRM `tsc`, and `grep -rn TIPO_ORDER apps/crm/src` (no result).
- [ ] **Step 5: Commit** `feat(linha): plan vertical and horizontal video separately`.

---

### Task 7: Suggestion and ratio adjustment

**Files:**

- Create: `apps/crm/src/pages/entregas/components/VideoFormatSuggestion.tsx`, `apps/crm/src/pages/entregas/videoFormatSuggestion.ts`
- Modify: `components/PostMediaGallery.tsx` (:95, :321, :377-388, :851, :1163), `components/PostEditorBody.tsx` (both galleries), `media-editor/geometry.ts:27`, `components/MediaAdjustmentDialog.tsx:69-75`
- Modify: `packages/i18n/locales/{pt,en}/posts.json` (`mediaGallery.*`)
- Test: create `__tests__/videoFormatSuggestion.test.ts`; extend `__tests__/mediaAdjustment.test.ts`, `components/__tests__/PostMediaGallery.test.tsx`, `PostMediaGallery.phone.test.tsx`

**Interfaces:**

- Consumes: `mediaOrientacao`, `postFormat`, `fromDisplayFormat`, `changeFormat` (Task 4).
- Produces:

```ts
// videoFormatSuggestion.ts
export type VideoFormat = 'reels' | 'video_horizontal';
export function suggestedVideoFormat(formato: DisplayFormat, media: PostMedia[]): VideoFormat | null;
export function ratioLabel(width: number, height: number): string | null; // "16:9", within 2%
export function isSuggestionDismissed(postId: number, fileId: number, formato: DisplayFormat): boolean;
export function dismissSuggestion(postId: number, fileId: number, formato: DisplayFormat): void;
// PostMediaGallery
videoFormat?: { formato: DisplayFormat; onChange?: (f: VideoFormat) => Promise<boolean> };
// geometry.ts
export const LANDSCAPE_PRESET = { label: '16:9', width: 1920, height: 1080 };
```

`MediaAdjustmentDialog` gains `initialRatio?: '9:16' | '16:9'`.

Copy, pt (translate for en):

| Element                             | Text                                                                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Title                               | "Este vídeo é horizontal (16:9)" / "Este vídeo é vertical (9:16)"; without the parenthesis when `ratioLabel` is null |
| Body                                | "O post está como {{formato}}. Quer mudar o formato?"                                                                |
| Primary                             | "Mudar para Vídeo horizontal" / "Mudar para Vídeo vertical"                                                          |
| Adjust                              | "Ajustar vídeo para 9:16" / "Ajustar vídeo para 16:9"                                                                |
| Dismiss                             | "Manter assim"                                                                                                       |
| Matching horizontal, Instagram only | "No Instagram, este vídeo sai como Reels."                                                                           |

- [ ] **Step 1: Write the failing pure tests.**

```ts
expect(suggestedVideoFormat('reels', [video(1920, 1080)])).toBe('video_horizontal');
expect(suggestedVideoFormat('video_horizontal', [video(1080, 1920)])).toBe('reels');
expect(suggestedVideoFormat('feed', [video(1920, 1080)])).toBe('video_horizontal');
expect(suggestedVideoFormat('feed', [video(1080, 1920)])).toBe('reels');
// null: matching format, 1:1, stories, carrossel, two files, an image, media_lost_at set,
// width or height null or 0
expect(ratioLabel(1920, 1080)).toBe('16:9');
expect(ratioLabel(1000, 700)).toBeNull();
// dismissal: per file and per format; survives a reload; caps at 200, dropping the oldest;
// corrupt JSON under the key reads as empty; setItem throwing still hides it this session
expect(getPresets('video', false).map((p) => p.label)).toEqual(['9:16', '16:9', '1:1', '4:5']);
expect(getPresets('video', true).map((p) => p.label)).toEqual(['9:16']);
expect(getPresets('video', false, true)).toEqual(FEED_PRESETS);
```

- [ ] **Step 2: Write the failing gallery tests**, for the grid and the phone variant:
  - A 16:9 file in `reels` shows title, body and three actions, and the old 9:16 notice does not appear.
  - Primary calls `onChange('video_horizontal')` once and is disabled until it settles; on `false` the suggestion stays.
  - "Ajustar vídeo para 9:16" opens the dialog with 9:16 pressed; the reverse case opens with 16:9 pressed.
  - "Manter assim" hides the suggestion and the old notice; another file id brings the suggestion back.
  - In `feed` the body says "Imagem" and there is no adjust action; the regular adjust opens at 16:9 for a horizontal file and 9:16 otherwise.
  - A 4:5 in `reels` with Instagram still shows the old notice; a 16:9 in `video_horizontal` shows neither.
  - The Reels line appears with `targetsInstagram` and not without it.
  - With `adjustmentDisabled` or `disabled`, or without `videoFormat.onChange`, there is no suggestion.
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Implement.** Storage key `mesaas:video-orientacao-dismissed`, an array of `"postId:fileId:formato"`, plus a module-level Set as the fallback. The suggestion ignores `targetsInstagram`. It renders where the old notice does (`:851`), after the validation errors. `PostEditorBody` passes `{ formato: postFormat(post), onChange: changeFormat }` to both galleries. The thumbnail dialog does not change.
- [ ] **Step 5: Run** the tests and the CRM `tsc`. Expected: clean.
- [ ] **Step 6: Commit** `feat(crm): suggest the matching video format and add 16:9 adjustment`.

---

### Task 8: Post Express

**Files:**

- Modify: `apps/crm/src/pages/post-express/ExpressPostPage.tsx` (:90, :322, :489, :577, :684, :784, :947, :1213), `ExpressPostPhone.tsx:278`, `expressPublish.ts`
- Modify: `packages/i18n/locales/{pt,en}/posts.json` (`postType.reels` becomes "Vídeo vertical" / "Vertical video"; add `postType.video_horizontal`)
- Test: `__tests__/{expressPublish.test.ts,ExpressPostPage.test.tsx,ExpressPostPage.phone.test.tsx}`

**Interfaces:**

- Consumes: `mediaOrientacao`, `displayFormat`, the gallery's `videoFormat` prop.
- Produces: `ExpressPublishArgs.videoOrientacao: VideoOrientacao`.

- [ ] **Step 1: Write the failing tests.** With one 1920x1080 video: the chip says "Vídeo horizontal"; publishing calls `updatePost` with `tipo: 'reels', video_orientacao: 'horizontal'`; "Enviar para aprovação" calls `updateWorkflowPost` with the same pair and `status: 'enviado_cliente'`; the old 9:16 notice does not appear. With a square video, one without dimensions, or an image, the value is `'vertical'`.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/post-express`. Expected: FAIL.
- [ ] **Step 3: Implement.** Compute `const videoOrientacao = effectiveType === 'reels' ? (mediaOrientacao(m.width, m.height) ?? 'vertical') : 'vertical'` once in the page. The three galleries receive `videoFormat={{ formato }}` without `onChange`, so no suggestion shows.
- [ ] **Step 4: Run** the tests and the CRM `tsc`. Expected: clean.
- [ ] **Step 5: Commit** `feat(express): record video orientation from the file`.

---

### Task 9: Hub

**Files:**

- Modify: `supabase/functions/hub-posts/handler.ts:166`, `hub-post-references/handler.ts:148,157,191`, `hub-linha-editorial/handler.ts:54,207,419,452`
- Modify: `apps/hub/src/types.ts` (`HubPost`, `HubLinhaItem`), `services/materialRequests.ts:30`, `lib/postView.ts:105`, `lib/postFacts.ts`, `lib/linhaView.ts`, `components/PostCalendar.tsx`, `components/posts/PostDetailDialog.tsx:828`
- Modify, callers: `PostCard`, `HubPostChip`, `PostTile`, `MaterialRequestDialog`, `WaitingSection`, `MaterialTile`, `LinhaCard`, and in `app/pages/`: `UpcomingGroup`, `MaterialRequestAppPage`, `MaterialSegment`, `LinhaItemSheet`, `LinhaSection`
- Modify: `packages/i18n/locales/{pt,en}/{hubPostCard,hubHome,hubLinha}.json`
- Test: `supabase/functions/__tests__/{hub-posts-modes_test.ts,hub-post-references_test.ts,hub-linha-editorial_test.ts}`; `apps/hub/src/lib/__tests__/{postView,linhaView}.test.ts`, `components/__tests__/PostCalendar.test.tsx`, `components/posts/__tests__/PostDetailDialog.test.tsx`

**Interfaces:**

- Produces: `video_orientacao?: VideoOrientacao` on the three Hub types; `getTipoLabel(t: TFunction, tipo: string, orientacao?: string | null): string`; `linhaView` counts keyed by `DisplayFormat`.

- [ ] **Step 1: Write the failing tests.**
  - Deno: each of the three responses carries `video_orientacao: "horizontal"` for a horizontal row.
  - `getTipoLabel(t, 'reels', 'horizontal')` is "Vídeo horizontal"; `getTipoLabel(t, 'reels', undefined)` is "Vídeo vertical"; `getTipoLabel(t, 'feed', 'horizontal')` is "Imagem".
  - Linha counts split the two formats, and an item without the field counts as vertical.
  - `PostCalendar` labels and counts a horizontal post as "Vídeo horizontal", colored `#f97316`.
  - `PostDetailDialog`: a `reels` post with one 1920x1080 video has no `9/16` width class, whatever its `video_orientacao`; with 1080x1920, a square, or no dimensions it keeps the class; Stories always keep it.
- [ ] **Step 2: Run** `npx vitest run apps/hub` and the three Deno files. Expected: FAIL.
- [ ] **Step 3: Implement.** In `hubLinha.formato`, `reels` becomes "Vídeo vertical" / "Vertical video". The dialog rule is `stories`, or `reels` unless `post.media` is a single video with `mediaOrientacao(...) === 'horizontal'`. `InProductionNotice`, `InstagramGridPreview` and `postView.ts:463` compare `tipo` for behavior and stay.
- [ ] **Step 4: Run** the tests, `npm run check:functions` and `npx tsc -p apps/hub/tsconfig.json --noEmit`. Expected: clean. `apps/hub/src/app/__tests__` passes unchanged except for the renamed linha label.
- [ ] **Step 5: Commit** `feat(hub): show horizontal video to clients`.

---

### Task 10: MCP

**Files:**

- Modify: `supabase/functions/mcp/tools.ts:135-180`, `queries.ts` (:553, :633, :743, :1400-1500, :1501-1565)
- Test: `supabase/functions/__tests__/mcp-writes_test.ts`, `mcp-content_test.ts`

**Interfaces:**

- Produces: input `video_orientacao?: "vertical" | "horizontal"` on `create_post` and `update_post`; output field `video_orientacao` on those two, `get_post` and `list_posts`.

- [ ] **Step 1: Write the failing tests.**
  - `createPost` with `tipo: "reels", video_orientacao: "horizontal"` inserts both, for a flow post and an avulso.
  - `createPost` with `"horizontal"` and `tipo` missing or `"feed"` throws `McpInputError("video_orientacao 'horizontal' só vale para posts do tipo reels.")` before any insert.
  - `updatePost` with only `"horizontal"`: succeeds on a stored `reels`, throws the same error on a stored `feed`, and succeeds on a stored `feed` when `tipo: "reels"` comes along.
  - `updatePost` with only `video_orientacao` counts as a field to update; `"vertical"` is accepted for any `tipo`.
  - `list_posts` and `get_post` return the stored value.
- [ ] **Step 2: Run** `deno test --no-check --node-modules-dir=auto --allow-env --allow-read --allow-net --allow-sys supabase/functions/__tests__/mcp-writes_test.ts supabase/functions/__tests__/mcp-content_test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add `tipo` to the prefetch select in `updatePost`. Validate after the editable-status check. Add `video_orientacao` to both `auditArgs`. State in the two tool descriptions that it applies only to `reels`. Cards, scopes and `CARDS_URI` stay.
- [ ] **Step 4: Run** `npm run check:functions` and `npm run test:functions`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(mcp): read and write video orientation`.

---

### Task 11: Full verification and delivery notes

- [ ] **Step 1: Run every gate.** `npm run lint`, `npm run format:check`, the five `tsc` commands in `README.md`, `npm run test`, `npm run check:functions`, `npm run test:functions`, `npm run test:db`, and `npm run build:mcp-widgets && git diff --exit-code supabase/functions/mcp/ui/generated/cards.ts`. Expected: all clean.
- [ ] **Step 2: Check in the browser** against the local stack with a seeded workspace, light and dark, at 1440 and 390 wide: five formats in the editor; suggestion both ways and in an Imagem post; the three actions; the adjust dialog at 16:9; a scheduled post with no suggestion; the linha editorial cell; the filter; the Hub dialog with a 16:9 and a 9:16. Compare with the mockup.
- [ ] **Step 3: Confirm publishing is untouched.** `git diff --stat origin/main -- 'supabase/functions/instagram-publish*' 'supabase/functions/tiktok-publish*' supabase/functions/_shared/instagram-publish-utils.ts supabase/functions/_shared/tiktok-publish-utils.ts` prints nothing.
- [ ] **Step 4: Draft the PR text** with the deploy order: migration in staging and production; `hub-posts`, `hub-post-references`, `hub-linha-editorial` and `mcp` (all with `--no-verify-jwt`; confirm `mcp` in `supabase/config.toml`); merge. Rollback: frontend, then functions; the migration stays.
- [ ] **Step 5: Stop and ask Eduardo** before pushing, opening the PR, deploying or merging.
