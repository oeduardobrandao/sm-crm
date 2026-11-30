# Hub App PR 3: App Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After this PR the Mesaas Hub client app works end to end in a browser at `/hub/app`: login by e-mail and code, the Hubs list, an iOS-looking shell with tab bar, Mais and Ajustes, and every Hub section reachable (the sections not yet rebuilt show the web page inside the app shell).

**Architecture:** One predicate, `isHubAppMode()`, switches the Hub into app mode. In app mode the Hub uses one app-wide session, sends `x-hub-app: 1`, and `HubShell` renders a lazy `HubAppShell` (kit-built, Hub-local nav bar and tab bar) in place of the web chrome. Everything visual lives in lazy chunks under `apps/hub/src/app/ui/` and `apps/hub/src/app/pages/`, so a normal Hub link downloads none of it.

**Tech Stack:** React 19, React Router v7 data router, TanStack Query, `@mesaas/ios-kit`, `packages/hub-theme`, `@mesaas/i18n`, Vitest + Testing Library. Frontend only: no migration, no edge function.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (sections 2, 3, 3a, 3b, 8 and "Delivery order" item 3), plus `docs/superpowers/specs/2026-11-28-hub-staff-access-design.md` sections 6 and 7. Mockups (approved direction): https://claude.ai/artifact/7CMvHdNXKj65n2dsQ1YudZ. The mockups have no frame for Acesso removido, the staff banner or Portal pausado: build those from the kit's patterns.

## Global Constraints

- App mode is exactly `isHubAppMode()`: Capacitor native platform, or a tab that entered through `/hub/app` (a `sessionStorage` flag set only there). A normal Hub link (`/:workspace/hub/:token`) never reports app mode, never sends `x-hub-app`, and renders the existing shell unchanged.
- The web Hub's existing test suite passes unmodified. No shared component changes its output outside app mode.
- The Hub entry (`main.tsx`, `router.tsx`, `HubShell.tsx`, `api.ts`, `queries.ts`, `lib/*`) never statically imports anything under `src/app/ui/`, `src/app/pages/` or `@mesaas/ios-kit`. Only `src/app/mode.ts`, `src/app/appSession.ts`, `src/app/appBoot.ts` and `src/app/appAppearance.ts` are imported statically.
- No new `hub-*` endpoint and no backend change. `hub-auth` already has `app_request_code`, `app_verify_code`, `app_hubs`, `logout`, `get_push_prefs`, `set_push_pref`.
- Kit patterns only in app screens: `GroupedList`, `ActionSheet`, `PickerSheet`, `PhoneConfirmSheet`. No Radix dropdowns or centred modals. Fixed bars pad with `env(safe-area-inset-*)`.
- Never `useBlocker`. Forms with unsent text call `useUnsavedWork`.
- Every new string in `pt` and `en` (new namespace `hubApp`). No em dashes in user-facing copy.
- Do not edit `packages/ios-kit/ios-kit.css` (`css-parity.test.ts` would force a CRM mirror) and do not import it in the Hub: the Hub already loads every kit rule through `apps/crm/style.css` + `apps/crm/app.css`.
- New CSS class names are prefixed `hub-app-`. Nothing in `hub-app.css` matches outside `html[data-hub-app]`.
- App mode never reads or writes `localStorage['hub-theme']` / `hub-theme-explicit`, never renders `HubSidebar`, `HubMobileNav`, `HubLogin`, `StaffSessionEnded`, `HubClientSwitcher`, `PoweredByMesaas` or a theme toggle.
- Icons: `lucide-react`. Toasts: the Hub's existing sonner `Toaster`.
- No subagent runs a dev server, a deploy or any `supabase --linked` command. Nothing is committed unless the owner asks; implementers `git add` their own files by path.
- Tasks run in sequence, one implementer at a time: `main.tsx`, `router.tsx`, `api.ts`, `queries.ts` and the `hubApp` catalogs are shared. Each task adds its own `hubApp` keys in both languages and runs `npx vitest run packages/i18n`.
- No module reads `isHubAppMode()` at import time (module scope). It is read inside functions, hooks and render only.
- Precondition for use in production: `HUB_APP_LOGIN=on` (the three login actions answer as "off" otherwise). Not part of this PR.

## Rulings (the spec predates staff access S2 and the recon)

1. **Frontend only is confirmed.** `resolveHubAccess` accepts a staff session under `x-hub-app` (`(require_login || appMode) && !person && !staff`), and `hub-auth` never reads the header. The header goes on a request exactly when `fn.startsWith('hub-') && fn !== 'hub-auth'` (a non-hub function such as `agenda-convite` never gets it: its CORS bundle may predate PR 1 and would fail the preflight). `hubHeaders()` adds it in app mode, so `services/postReferences.ts`, which builds its headers with `hubHeaders()` for `hub-post-references`, gets it with no edit; the `hub-auth` call path strips it. The other direct `fetch` sites (`services/ideiaMedia.ts` presigned uploads, `lib/geralDownload.ts` media URLs) send no Hub headers and stay as they are.
2. **App session key.** Browser: `localStorage['mesaas:hub-app-session']` (a plain token string). It is separate from `mesaas:hub-account-session` and the per-link keys, which app mode ignores completely (a CRM "Ver como cliente" record never leaks into app mode). The store has an async `loadAppSession()` and sync `getAppSession()` / `setAppSession()` / `clearAppSession()` over an in-memory copy, so PR 10 only swaps the backing store for the Keychain.
3. **Every session reader gets an app-mode rule:** `resolveSentSession()` returns `{ token, from: 'app' }` or `null`; `fetchBootstrap` skips the `account-crm` check; `fetchAccountHubs` sends the app session; `handleLoginRequired` delegates to the app handler (ruling 4) before any other branch; `/hub/entrar` redirects to `/hub/app`.
4. **`login_required` in app mode** never clears the session by itself. It refetches `app_hubs`: a 401 clears the session and goes to Entrar; any other answer keeps the session and goes to "Seus Hubs". A stale answer (`staleSession === true`) is ignored. Navigation goes through a registered navigator (`setAppNavigator`), because `queries.ts` cannot import the router. Bootstrap is cached forever (`staleTime: Infinity`, no refetch on mount), so before navigating the handler removes every `['hub-bootstrap']` query (`queryClient.removeQueries`): a re-opened Hub fetches again and never replays a cached 401. A successful login clears the whole query cache, as `EntrarPage` does.
5. **Kit labels.** The strings with no override today are "Fechar", "Expandir" / "Recolher" (`BottomSheet`), "Limpar", "Ver N" (`PhoneFiltersSheet`) and "N selecionados" (`PickerCell`). They get one additive `KitLabelsProvider` (React context, flows through portals), Portuguese defaults untouched, TSX only. "Cancelar", "Buscar", "Nenhum resultado", "Filtros" already have props; the Hub passes them.
6. **Tint and dark are keyed on `<html>`.** Dark tokens are `[data-theme='dark'] .phone-kit` and sheets portal to `<body>`, so overrides are written as `html[data-hub-app] .phone-kit` and `html[data-hub-app][data-theme='dark'] .phone-kit`, with the tint in `--hub-app-tint` / `--hub-app-on-tint` on `document.documentElement`. **`data-hub-app` and `data-theme` are set once at boot** (`installAppAppearance()`, called from `main.tsx` in app mode, which also follows `matchMedia` changes for the tab's lifetime), never per screen: entry, skeleton, lazy shell and Ajustes all render under the same attributes, with no flash between them. Only the tint is per Hub.
7. **`HubShell` skips its own `--hub-*` `<style>` in app mode;** `hub-app.css` sets the content mapping on `html[data-hub-app] .hub-root`.
8. **Scaffolding between PR 3 and PR 9.** Sections not yet rebuilt render the existing web page inside `HubAppShell`. Tab roots show a header bar with the agency mark; non-tab routes show `HubNavBar` with a back button to the parent and the section title. The web page keeps its own heading. The tab bar is always visible in PR 3 (hide rules arrive with the native screens).
9. **Auto-skip of "Seus Hubs"** (exactly one `open` Hub) happens once per app start (an in-memory flag) and never when the entry was reached from inside a Hub (router state `{ fromHub: true }`), so an invalid or lost Hub cannot loop.
10. **Ajustes groups** (the spec names "type groups" without listing them). A group switch is on when none of its types is turned off; toggling sets each of its types.

    | Row | Types |
    | --- | --- |
    | Aprovações | `post_approval`, `linha_sent`, `material_request` |
    | Publicações | `post_published` |
    | Mensagens | `message` |
    | Briefing | `briefing_question` |
    | Agenda | `agenda_event`, `agenda_reminder` |
    | Relatórios | `report_ready` |

    First row of the group: "Pausar todos os avisos" (`__all__`; on means paused, and the six rows are disabled). A team member with no `client` entry in `app_hubs` (`staff === true` and every hub `role: 'staff'`) sees the footer "A equipe não recebe avisos de clientes." and no switches. This is a UI choice: the server would accept the call for an e-mail + code session (its 403 is only for `staff_only` sessions, which the app never holds), but the claim never sends a client push to someone who is not a listed person, so the switches would do nothing.
11. **Google Fonts in app mode.** The `<link>` in `index.html` is static, so `main.tsx` removes it (and its two preconnects) at boot in app mode. Cost: the request may already be in flight on the first load.
12. **Staff in the app (staff spec section 6).** The Hubs list groups by agency, tags staff entries "Equipe", and has a search field when it has more than eight entries. With `viewer.kind === 'staff'` the shell shows a read-only banner; the existing `assertCanWrite` and `useReadOnly` already cover writes.
13. **Routes.** `/hub/app` and `/hub/app/ajustes` (no collision: `/:workspace/hub/:token` needs the literal `hub` as the second segment). `mais` is a child of the Hub route; outside app mode it redirects to the Hub home. Ajustes is opened with router state `{ back: <path> }` by its two openers (the Mais row passes the Hub's `mais` path, the Seus Hubs gear passes `/hub/app`); its back button goes there, and to `/hub/app` when the state is missing (cold load).

## Out of this PR (owned by later PRs)

- `app/saveFile.ts` and every download path (spec section 3): with the native screens that download (PR 4 on) and the shell (PR 10).
- Keychain, push registration, the pre-prompt, push taps and the boot stash of a tap: PR 10.
- The web banner and the App Review login path: PR 11.

## Review Focus

1. A normal Hub link opened in a tab that previously visited `/hub/app` in **another** tab stays web (the flag is per tab): test in Task 1.
2. `login_required` on one Hub while `app_hubs` still answers keeps the session and lands on Seus Hubs: test in Task 5.
3. A dark phone with a light brand colour: text on the tint keeps 4.5:1, also inside a sheet portalled to `<body>`: tests in Tasks 2 and 3.
4. A code typed wrong, pasted with spaces, or a sixth digit typed twice quickly submits once and shows one error: test in Task 4.
5. `localStorage` unavailable (private mode): the app still logs in for the tab's lifetime (in-memory copy) and never throws at boot: test in Task 1.

## File Structure

| File | Responsibility |
| --- | --- |
| `apps/hub/src/app/mode.ts` | `isHubAppMode`, the entry flag, the app navigator registry |
| `apps/hub/src/app/appSession.ts` | the app-wide session store |
| `apps/hub/src/app/appBoot.ts` | side-effect import for `main.tsx`: sets the mode flag before any other module runs |
| `apps/hub/src/app/appAppearance.ts` | `installAppAppearance` (static, tiny: attributes on `<html>` from the phone's setting) |
| `apps/hub/src/app/ui/hub-app.css` | tint, dark, content mapping, nav bar, tab bar, caps |
| `apps/hub/src/app/ui/appearance.ts` | `useAppDark` (reads the current value for the tint) and `applyAppTint` |
| `apps/hub/src/app/ui/AppProviders.tsx` | `KitLabelsProvider` with translated labels + CSS import |
| `apps/hub/src/app/ui/HubAppShell.tsx`, `HubNavBar.tsx`, `HubTabBar.tsx`, `AppStaffBanner.tsx`, `AppStateScreen.tsx`, `navModel.ts` | the shell |
| `apps/hub/src/app/pages/entry/AppEntryPage.tsx`, `EntrarStep.tsx`, `CodigoStep.tsx`, `SeusHubs.tsx` | `/hub/app` |
| `apps/hub/src/app/pages/MaisPage.tsx`, `AjustesPage.tsx`, `pushGroups.ts` | Mais and Ajustes |
| `packages/ios-kit/src/labels.tsx` | `KitLabelsProvider`, `useKitLabels` |
| `packages/hub-theme/theme.ts` | `readableOnDark` |
| `packages/i18n/locales/{pt,en}/hubApp.json` | strings |

---

### Task 1: App mode, app session, header, boot

**Files:**
- Create: `apps/hub/src/app/mode.ts`, `apps/hub/src/app/appSession.ts`, `apps/hub/src/app/appBoot.ts`, `apps/hub/src/app/appAppearance.ts`, `apps/hub/src/app/__tests__/mode.test.ts`, `appSession.test.ts`, `appAppearance.test.ts`
- Modify: `apps/hub/src/lib/hubSession.ts`, `apps/hub/src/api.ts`, `apps/hub/src/queries.ts`, `apps/hub/src/main.tsx`
- Test: also `apps/hub/src/__tests__/` additions next to the existing `api`/`hubSession` tests (find them with `ls apps/hub/src/__tests__ apps/hub/src/lib/__tests__`)

**Interfaces (Produces):**
```ts
// mode.ts
export const HUB_APP_ENTRY_PATH = '/hub/app';
export const HUB_APP_FLAG_KEY = 'mesaas:hub-app-mode';          // sessionStorage, value '1'
export function isHubAppMode(): boolean;                         // native || flag
export function isHubAppNative(): boolean;                       // window.Capacitor?.isNativePlatform?.() === true
export function enterAppModeFromPath(pathname: string): void;    // sets the flag iff pathname === '/hub/app' or starts with '/hub/app/'
export function setAppNavigator(fn: ((to: string, state?: unknown) => void) | null): void;
export function appNavigate(to: string, state?: unknown): void;  // no-op when none registered
// appSession.ts
export const HUB_APP_SESSION_KEY = 'mesaas:hub-app-session';
export function loadAppSession(): Promise<void>;                 // reads the backing store into memory; never rejects
export function getAppSession(): string | null;
export function setAppSession(token: string): void;
export function clearAppSession(): void;
export function resetAppSessionForTests(): void;
// appBoot.ts: side effect only: enterAppModeFromPath(window.location.pathname)
// appAppearance.ts
export function installAppAppearance(): () => void; // sets html[data-hub-app] and data-theme='dark' on <html> (removed when light), follows matchMedia changes; returns the uninstall
export function isAppDark(): boolean;
// hubSession.ts
export type SentSessionFrom = 'link' | 'account-crm' | 'account-login' | 'app';
```

- [ ] **Step 1: Write failing tests.** `mode.test.ts`: false on a fresh tab; `enterAppModeFromPath('/hub/app')` and `'/hub/app/ajustes'` set it; `'/x/hub/abc'`, `'/hub/application'` and `'/hub/entrar'` do not; true when `window.Capacitor.isNativePlatform()` returns true without the flag; `sessionStorage` throwing leaves it false without throwing. `appSession.test.ts`: `get` is null before `load`; `set` then `get` returns it and writes the key; `clear` removes it; with `localStorage.setItem` throwing, `set` then `get` still returns the token; `loadAppSession` resolves when `getItem` throws.
- [ ] **Step 2: Run** `npx vitest run apps/hub/src/app/__tests__` and see them fail (modules missing).
- [ ] **Step 3: Implement `mode.ts`, `appSession.ts`, `appBoot.ts` and `appAppearance.ts`.** They import nothing from the Hub except each other. `appAppearance.test.ts`: with `matchMedia` dark, `installAppAppearance()` sets `data-hub-app` and `data-theme="dark"` on `document.documentElement`; a `change` event to light removes `data-theme` and keeps `data-hub-app`; the uninstall removes both; `localStorage` is never touched (spy on `getItem` and `setItem`).
- [ ] **Step 4: Session and header tests (failing first).** In app mode: `resolveSentSession()` returns `{ token, from: 'app' }` when an app session exists and `null` otherwise, even with a per-link entry and a `crm` account record stored; `hubHeaders()` carries `x-hub-app: '1'`; a request to `hub-auth` does not carry it; `fetchAccountHubs()` sends the app session and rejects locally with 401 `login_required` when there is none; `fetchBootstrap` with an app session never throws the synthetic `account-crm` 401. A `hub-post-references` call built by `services/postReferences.ts` carries the header in app mode; a call to `agenda-convite` never does. Outside app mode: no `x-hub-app` on any request (assert on the existing fetch mock), and the three existing precedence cases still pass untouched.
- [ ] **Step 5: Implement** the app-mode branches in `hubSession.ts` (`resolveSentSession`, and `getHubSession` / `setHubSession` / `clearHubSession` delegating to the app store in app mode), `api.ts` (`hubHeaders` adds the header in app mode; the `hub-auth` helpers drop it; non-hub functions keep `{ apikey }` only), and `fetchAccountHubs`.
- [ ] **Step 6: `handleLoginRequired` app branch (failing test first).** New export in `queries.ts`: `handleAppLoginRequired(queryClient: QueryClient, error: unknown): Promise<void>`. Cases: stale answer does nothing; `app_hubs` answers 401 → `clearAppSession()`, query cache cleared, `appNavigate('/hub/app')`; `app_hubs` answers a list → session kept, every `['hub-bootstrap']` query removed, `appNavigate('/hub/app', { fromHub: true })`, and re-opening the same Hub afterwards issues a new bootstrap request (assert the fetch count); two calls in flight share one `app_hubs` refetch. `handleLoginRequired` calls it first when `isHubAppMode()` and returns.
- [ ] **Step 7: `main.tsx` boot.** `import './lib/staffHandoffBoot';` stays the first import and `import './app/appBoot';` is the second (imports hoist, so the flag has to be set by a side-effect module, not by a statement in `main.tsx`). Then, in an async boot function: in app mode `installAppAppearance()` and remove the Google Fonts `<link>` and preconnects from `document.head`; `await loadAppSession()`; `createHubQueryClient`; `setAppNavigator((to, state) => router.navigate(to, { state, replace: true }))`; `prefetchHubShell`; `installSilentUpdate`; render. `<Analytics />` renders only when `!isHubAppMode()`.
- [ ] **Step 8: Run** `npx vitest run apps/hub` and `npx tsc -p apps/hub/tsconfig.json --noEmit`. Expected: all pass, including every pre-existing Hub test unmodified.

### Task 2: Kit alias, label provider, `readableOnDark`

**Files:**
- Create: `packages/ios-kit/src/labels.tsx`, `packages/ios-kit/__tests__/labels.test.tsx`
- Modify: `packages/ios-kit/index.ts`, `packages/ios-kit/src/BottomSheet.tsx`, `PhoneFiltersSheet.tsx`, `PickerSheet.tsx`; `apps/hub/vite.config.ts`, `apps/hub/tsconfig.json`; `packages/hub-theme/theme.ts`, `packages/hub-theme/theme.test.ts`

**Interfaces (Produces):**
```ts
// @mesaas/ios-kit
export interface KitLabels {
  close: string; expand: string; collapse: string; clear: string;
  showResults: (count: number) => string; selectedCount: (count: number) => string;
}
export const DEFAULT_KIT_LABELS: KitLabels; // 'Fechar','Expandir','Recolher','Limpar', n => `Ver ${n}`, n => `${n} selecionados`
export function KitLabelsProvider(props: { labels: Partial<KitLabels>; children: React.ReactNode }): JSX.Element;
export function useKitLabels(): KitLabels;
// packages/hub-theme
export function readableOnDark(acc: string, ground?: string): { primary: string; fg: string };
```

- [ ] **Step 1: Failing tests.** `labels.test.tsx`: without a provider each of the three components renders the Portuguese default (assert the exact strings above); with `KitLabelsProvider labels={{ close: 'Close', clear: 'Clear', showResults: n => `Show ${n}` }}` a `BottomSheet` close button is named "Close", `PhoneFiltersSheet` shows "Clear" and "Show 3", and unspecified labels stay Portuguese. `theme.test.ts`: `readableOnDark('#0b1f3a')` (dark navy) returns a `primary` with contrast ≥ 4.5 against `#1a1e26`; `readableOnDark('#ffbf30')` returns the colour unchanged; `fg` has ≥ 4.5 against the returned `primary` for `#0b1f3a`, `#ffbf30`, `#ffffff` and `#e11d48`.
- [ ] **Step 2: Run** `npx vitest run packages/ios-kit packages/hub-theme` and see the new cases fail.
- [ ] **Step 3: Implement.** The three components read `useKitLabels()`; no prop is added or removed and no default changes. `readableOnDark` lightens toward `#ffffff` in 10% steps (`mixHex`) until 4.5:1 against `ground` (default `#1a1e26`, the kit's dark `--phone-cell`, `ios-kit.css:57`), and picks `fg` as `readablePrimary` does.
- [ ] **Step 4: Alias.** `apps/hub/vite.config.ts`: `'@mesaas/ios-kit': path.resolve(__dirname, '../../packages/ios-kit')`. `apps/hub/tsconfig.json` paths: `"@mesaas/ios-kit": ["../../packages/ios-kit/index.ts"]`, `"@mesaas/ios-kit/*": ["../../packages/ios-kit/*"]`.
- [ ] **Step 5: Run** `npx vitest run packages apps/crm/src/components/mobile apps/admin` and the five `tsc` commands. Expected: all pass; no CRM or Admin test changed.

### Task 3: App look (`hub-app.css`, theme from the phone, tint)

**Files:**
- Create: `apps/hub/src/app/ui/hub-app.css`, `apps/hub/src/app/ui/appearance.ts`, `apps/hub/src/app/ui/AppProviders.tsx`, `apps/hub/src/app/ui/__tests__/appearance.test.tsx`, `apps/hub/src/app/ui/__tests__/hubAppCss.test.ts`
- Create: `packages/i18n/locales/pt/hubApp.json`, `packages/i18n/locales/en/hubApp.json`; Modify: `apps/hub/src/main.tsx` (register the namespace)

**Interfaces:**
- Consumes: `readablePrimary`, `readableOnDark` (Task 2), `KitLabelsProvider` (Task 2), `isAppDark` and the attributes set by `installAppAppearance` (Task 1).
- Produces:
```ts
// appearance.ts
export function useAppDark(): boolean;                 // subscribes to matchMedia; sets nothing on the document (Task 1 owns the attributes)
export function applyAppTint(brandColor: string | null, dark: boolean): void; // sets or removes --hub-app-tint / --hub-app-on-tint on <html>
// AppProviders.tsx (imports './hub-app.css')
export function AppProviders(props: { children: React.ReactNode }): JSX.Element;
```

- [ ] **Step 1: Audit `--phone-ink` (no code).** `grep -n "var(--phone-ink)" apps/crm/style.css apps/crm/app.css` and classify each of the selectors as fill, border or text. List every one that is **body text** in the task report; each gets an explicit override in `hub-app.css` back to `var(--phone-label)` under `html[data-hub-app]`.
- [ ] **Step 2: Failing tests.** `appearance.test.tsx`: `useAppDark()` follows a `matchMedia` change and writes no attribute. `applyAppTint('#0b1f3a', false)` sets `--hub-app-tint` to `readablePrimary('#0b1f3a').primary`; with `dark: true` to `readableOnDark(...)`.primary; `applyAppTint(null, false)` removes both properties. `hubAppCss.test.ts` (postcss over the file): every rule's selectors start with `html[data-hub-app]`; every class it defines starts with `hub-app-`; the tint mapping exists for both `html[data-hub-app] .phone-kit` and `html[data-hub-app][data-theme='dark'] .phone-kit`.
- [ ] **Step 3: Implement** `appearance.ts`, `AppProviders.tsx` (labels from `t('hubApp:kit.*')`) and `hub-app.css` with these blocks, in order: tint mapping (`--phone-ink`, `--phone-on-ink`, `--phone-accent`, `--phone-on-accent` to the tint variables with the kit's own values as fallbacks); the text overrides from Step 1; content mapping on `html[data-hub-app] .hub-root` (`--hub-bg`→`--phone-bg`, `--hub-card`/`--hub-soft`→`--phone-cell`, `--hub-txt`→`--phone-label`, `--hub-tx2`/`--hub-tx3`→`--phone-label-secondary`, `--hub-bd`/`--hub-bd2`→`--phone-separator`, `--hub-acc`→the tint, `--hub-acc-fg`→the on-tint, card radius 16px, no card shadow, `--hub-font-display` and `--hub-font-sans` to the system stack); `hub-app-shell`, `hub-app-navbar`, `hub-app-tabbar` (copy the look and the token values of `.mobile-nav-glass` and `.phone-nav-bar`, with safe-area insets); caps for any width (content 680px, tab bar 420px, `.phone-kit.phone-sheet` and `.phone-action-sheet` 680px).
- [ ] **Step 4: i18n.** Create `hubApp.json` in both languages with the keys this plan uses (`kit.*`, `entry.*`, `hubs.*`, `tabs.*`, `more.*`, `settings.*`, `staff.*`, `paused.*`) and register it in `main.tsx`'s `initI18n`. Run `npx vitest run packages/i18n` (locale parity).
- [ ] **Step 5: Run** `npx vitest run apps/hub/src/app apps/crm/src/__tests__/phoneShellCss.test.ts apps/crm/src/__tests__/cssSplitBoundary.test.ts`. Expected: pass.

### Task 4: `/hub/app` entry (Entrar, Código, Seus Hubs, Acesso removido)

**Files:**
- Create: `apps/hub/src/app/pages/entry/AppEntryPage.tsx`, `EntrarStep.tsx`, `CodigoStep.tsx`, `SeusHubs.tsx`, `apps/hub/src/app/pages/entry/__tests__/AppEntryPage.test.tsx`
- Modify: `apps/hub/src/router.tsx`, `vercel.json`, `apps/hub/src/pages/entrar/EntrarPage.tsx` (app-mode redirect only)

**Interfaces:**
- Consumes: `getAppSession`/`setAppSession`/`clearAppSession`, `requestAccountCode`, `verifyAccountCode`, `hubAccountHubsQuery`, `logoutHub`, `groupHubsByWorkspace`, `hubPathOf`, `AppProviders`, `useAppDark`.
- Produces: `export function AppEntryPage(): JSX.Element` (route component for `/hub/app`); router state contract `{ fromHub?: true }`.

- [ ] **Step 1: Failing tests** (mock `api`): no session shows Entrar (one e-mail field, "Continuar"); a valid e-mail calls `requestAccountCode` once and shows Código; six digits call `verifyAccountCode` once, with no button; pasting `"12 34 56"` submits `123456`; typing a seventh character does not submit twice; a `null` answer shows one error and clears the boxes; the resend control is disabled with a countdown and enabled after it; success stores the app session and shows Seus Hubs; exactly one `open` Hub navigates to its path once, and coming back with `{ fromHub: true }` shows the list; `paused` and `unavailable` rows sit in a second group "Indisponível" and are disabled; staff rows carry the "Equipe" tag; more than eight entries show a search field that filters by client and agency name; an empty `hubs` array shows "Seu acesso foi removido" and "Sair"; a 401 from `app_hubs` clears the session and shows Entrar; "Sair" calls `logoutHub` then clears; the gear opens `/hub/app/ajustes`.
- [ ] **Step 2: Run** `npx vitest run apps/hub/src/app/pages/entry` and see them fail.
- [ ] **Step 3: Implement** with kit components (`LargeTitleHeader`, `GroupedList`, `Cell`, `FormRow`), neutral ink (no tint: call `applyAppTint(null, dark)`), code input with `inputMode="numeric"` and `autoComplete="one-time-code"`, resend timer 60 s. The page wraps itself in `AppProviders` and a `phone-kit hub-app-shell` root.
- [ ] **Step 4: Routes.** `router.tsx`: lazy route `/hub/app` → `AppEntryPage` (Task 6 adds `/hub/app/ajustes`; the gear only navigates there). The `*` route and `/hub/entrar` navigate to `/hub/app` in app mode. `vercel.json`: rewrites `/hub/app` and `/hub/app/ajustes` → `/hub/index.html`, placed with the other Hub rewrites; header rules for both with `X-Robots-Tag: noindex, nofollow` and `Permissions-Policy: camera=(), microphone=(self), geolocation=()`, placed next to the existing Hub header rules, after the global `/(.*)` rule (the last matching rule wins for `Permissions-Policy`).
- [ ] **Step 5: Run** `npx vitest run apps/hub test/route-lazy-contract.test.ts`. Expected: pass.

### Task 5: `HubAppShell`, nav bar, tab bar, shell states

**Files:**
- Create: `apps/hub/src/app/ui/HubAppShell.tsx`, `HubNavBar.tsx`, `HubTabBar.tsx`, `AppStaffBanner.tsx`, `AppStateScreen.tsx`, `navModel.ts`, `apps/hub/src/app/ui/__tests__/HubAppShell.test.tsx`, `navModel.test.ts`
- Modify: `apps/hub/src/shell/HubShell.tsx`

**Interfaces:**
- Consumes: Tasks 1 to 4; `usePendingApprovalsCount`, `useMensagensUnreadCount`, `useHub`.
- Produces:
```ts
// navModel.ts
export type AppTab = 'inicio' | 'aprovacoes' | 'postagens' | 'mensagens' | 'mais';
export function appTabs(b: { feature_mensagens: boolean }): AppTab[];             // four without mensagens
export function routeInfo(subpath: string): { tab: AppTab; isTabRoot: boolean; titleKey: string; parent: string };
// subpath is the part after /:workspace/hub/:token ('' for home). agenda, relatorios*, ideias, briefing, marca, paginas* → tab 'mais', parent 'mais'; aprovacoes/:id → parent 'aprovacoes'; postagens/:id → parent 'postagens'
// HubAppShell.tsx (default export so HubShell can React.lazy it)
export default function HubAppShell(): JSX.Element;       // reads useHub(); renders header or HubNavBar, AppStaffBanner, <Outlet/>, HubTabBar, Toaster
// AppStateScreen.tsx (default export)
export default function AppStateScreen(props: { kind: 'paused' | 'unavailable' | 'failed'; agencyName?: string | null; onRetry?: () => void }): JSX.Element;
```

- [ ] **Step 1: Failing tests.** `navModel.test.ts`: the table above, one assertion per route in `router.tsx`. `HubAppShell.test.tsx` (render `HubShell` in app mode with a mocked bootstrap): no element from `HubSidebar`, `HubMobileNav`, `PoweredByMesaas`, the theme toggle or `HubLogin` is in the document; five tabs with `feature_mensagens`, four without; the Aprovações badge equals `usePendingApprovalsCount` and the Mensagens badge equals `useMensagensUnreadCount`; the active tab follows the route; on `agenda` the nav bar shows a back button whose target is `mais`; `viewer.kind === 'staff'` shows the read-only banner with the member's name; a paused bootstrap shows "Portal pausado" with the agency name and "Trocar de Hub" (goes to `/hub/app` with `{ fromHub: true }`); an invalid link and an inactive client navigate to `/hub/app` with `{ fromHub: true }`; a `login_required` bootstrap never renders `HubLogin` and calls `handleAppLoginRequired`; `HubShell` renders no `--hub-*` `<style>` in app mode; rendering `HubShell` in app mode through every state never calls `localStorage.getItem` or `setItem` with `hub-theme` or `hub-theme-explicit` (spy), and adds no `#hub-custom-fonts` link. And outside app mode: the existing `HubShell` tests pass unmodified.
- [ ] **Step 2: Run** `npx vitest run apps/hub/src/app/ui apps/hub/src/shell` and see the new ones fail.
- [ ] **Step 3: Implement the split.** `HubShell` today runs `useTheme`, the font loader, the `default_appearance` effect and the session callbacks as hooks before any return, so an early return is not possible. Split it in the same file: `HubShell` becomes a thin component that returns `<HubShellApp />` in app mode and `<HubShellWeb />` otherwise, where `HubShellWeb` is today's body moved verbatim (its hooks, states and JSX unchanged, so the existing tests pass untouched). Shared by both, extracted without behaviour change: the token-rewrite effect, the bootstrap query, the language effect and the title/favicon effect (a `useHubShellBase(workspace, token)` hook returning `{ bootstrap, error, isLoading, refetch }`). `HubShellApp` never calls `useTheme`, the font loader or `default_appearance`, renders no `<style>` block, and maps the states: loading → the existing skeleton; paused → lazy `AppStateScreen kind="paused"`; login required → an effect calling `handleAppLoginRequired`, rendering the skeleton; invalid or inactive → an effect `appNavigate('/hub/app', { fromHub: true })`; load failed → `AppStateScreen kind="failed"` with retry; otherwise `HubContext.Provider` (with `theme` from `isAppDark()`, `toggleTheme` a no-op, `signOut` = logout + clear app session + `/hub/app`) around `React.lazy(() => import('../app/ui/HubAppShell'))` under `Suspense`. `HubAppShell` calls `applyAppTint(bootstrap.workspace.brand_color, useAppDark())` in an effect and resets it to `null` on unmount, wraps in `AppProviders`, and gives the root `className="hub-root phone-kit hub-app-shell"`. `HubTabBar` uses `NavLink`s inside a `nav` with `aria-label`; icons from lucide.
- [ ] **Step 4: Run** `npx vitest run apps/hub` and `npx tsc -p apps/hub/tsconfig.json --noEmit`. Expected: pass.

### Task 6: Mais and Ajustes

**Files:**
- Create: `apps/hub/src/app/pages/MaisPage.tsx`, `AjustesPage.tsx`, `pushGroups.ts`, `apps/hub/src/app/pages/__tests__/MaisPage.test.tsx`, `AjustesPage.test.tsx`, `pushGroups.test.ts`
- Modify: `apps/hub/src/api.ts`, `apps/hub/src/queries.ts`, `apps/hub/src/router.tsx`

**Interfaces (Produces):**
```ts
// api.ts (through the existing request(); no new fetch call site)
export function fetchPushPrefs(): Promise<Record<string, boolean>>;                 // {action:'get_push_prefs'} → res.prefs
export function setPushPref(type: string, enabled: boolean): Promise<void>;         // {action:'set_push_pref', type, enabled}
// queries.ts
export const hubPushPrefsQuery: () => ReturnType<typeof queryOptions>;              // key ['hub-push-prefs'], meta.skipLoginRequired
// pushGroups.ts
export const PUSH_GROUPS: { key: string; types: string[] }[];                       // ruling 10, in that order
export function groupEnabled(prefs: Record<string, boolean>, types: string[]): boolean;   // true unless some type is false
export function allPaused(prefs: Record<string, boolean>): boolean;                 // prefs.__all__ === false
```

- [ ] **Step 1: Failing tests.** `pushGroups.test.ts`: the six groups cover exactly the nine types of `hub_push_prefs` (hard-code the nine names in the test) with no repeat; `groupEnabled({}, …)` is true; one false type makes its group false. `MaisPage.test.tsx`: rows only for sections the workspace has (Agenda only with `feature_agenda`); "Trocar de Hub" only when `app_hubs` has more than one entry; rows have no right-hand value; outside app mode the route redirects to the Hub home. `AjustesPage.test.tsx`: switches reflect `fetchPushPrefs`; toggling "Agenda" off calls `setPushPref` for `agenda_event` and `agenda_reminder` with `false` and updates optimistically; a failed call reverts the switch and shows one toast; "Pausar todos os avisos" calls `setPushPref('__all__', false)` and disables the six rows; a staff-only session shows the footer from ruling 10 and no switches; the footer "Valem só para você, em todos os seus Hubs." is present for a client; the back button goes to the `back` path from router state and to `/hub/app` without it; "Sair" shows the e-mail, calls `logoutHub`, clears the app session and the query cache and goes to `/hub/app`; "Excluir meus dados" shows the privacy address; the privacy policy row has an `https` link.
- [ ] **Step 2: Run** `npx vitest run apps/hub/src/app/pages` and see them fail.
- [ ] **Step 3: Implement.** Both pages are `GroupedList` screens inside the app shell look (`AjustesPage` wraps itself in `AppProviders` with neutral ink, since it lives outside a Hub). Take the privacy policy URL and the privacy address from where the Hub or CRM already defines them (`grep -rn "privacidade" apps/hub/src apps/crm/src/pages | head`); do not invent one. Add the lazy child route `mais` → `MaisPage` and the lazy top-level route `/hub/app/ajustes` → `AjustesPage` (its `vercel.json` rewrite is already in from Task 4).
- [ ] **Step 4: Run** `npx vitest run apps/hub apps/hub/src/__tests__/fetchAllowlist.test.ts`. Expected: pass with the allowlist counts unchanged.

### Task 7: Structural guards, docs, browser check

**Files:**
- Create: `apps/hub/src/__tests__/appChunkBoundary.test.ts`, `apps/hub/src/app/__tests__/appModeChrome.test.tsx`
- Modify: `CLAUDE.md`, `docs/superpowers/specs/2026-11-27-hub-client-app-design.md`

- [ ] **Step 1: `appChunkBoundary.test.ts`.** A BFS over **static** imports only (TypeScript compiler API, `ImportDeclaration` and `ExportDeclaration`, not `import()`), from `apps/hub/src/main.tsx`, resolving the Hub's own aliases read from `apps/hub/vite.config.ts` and `@` → `src` (model the walker on `apps/crm/src/test/publicCssClasses.ts`). It fails if any reached file is under `apps/hub/src/app/ui/`, `apps/hub/src/app/pages/` or `packages/ios-kit/`. Self-test: a fixture graph with a static import into `app/ui` is reported. Expected to pass on the tree built by Tasks 1 to 6; if it fails, the offending import becomes a `lazy`/dynamic one.
- [ ] **Step 2: `appModeChrome.test.tsx`.** For each child route of the Hub in `router.tsx`, render in app mode with mocked queries and assert: the tab bar is present, and no `HubSidebar`, `HubMobileNav`, `HubLogin` or theme toggle is. One more case renders a normal link without the flag and asserts the opposite and that no request carried `x-hub-app`.
- [ ] **Step 3: Docs.** `CLAUDE.md`: one gotcha bullet in pt-BR after the push bullet ("App Mesaas Hub, base (PR 3 de 11)": `isHubAppMode`, the session key and rule, the header rule, the lazy boundary and its test, `html[data-hub-app]` for tint and dark, the two rewrites, frontend only so merge = deploy, rollback = frontend). Spec: append "## As built: PR 3" with the rulings above, and fold staff spec sections 6 and 7 into sections 2 and 3b.
- [ ] **Step 4: Full gates.** `npm run lint`, `npm run format:check`, the five `tsc` commands, `npm run test`. Expected: all pass.
- [ ] **Step 5: Browser check (controller only, against staging, both themes).** Dev server through the throwaway proxy config. At `/hub/app`: log in with a staging person (code issued by SQL), Seus Hubs, open a Hub, each tab, each Mais row, attach one reference to a post (the `postReferences` direct-fetch path, to see `x-hub-app` on it), Ajustes switches persisting across a reload, Sair. Repeat with the system in dark: the scaffolded web pages stay legible (the CRM tokens also flip under `data-theme` on `<html>`), and a kit sheet opened from Ajustes is dark and tinted. Then a normal link in a fresh tab: unchanged web Hub, no `x-hub-app` in the network log. At 400px and at 1024px. Record what was and was not proven in the ledger.
