# Hub app PR 11: submission (App Review login, APP_STORE.md, web banner)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apple's reviewer can log in to Mesaas Hub without receiving an email; the listing, privacy answers and review notes are ready to paste; the web Hub can show a dismissible "Baixe o app Mesaas Hub" banner to logged-in people on iPhone and iPad, shipped dark.

**Architecture:** One branch inside the deferred block of `requestCode` in `supabase/functions/hub-auth/app-actions.ts`: for the one review address, the fixed code from two optional secrets replaces `deps.generateCode()`, `hub_app_login_issue` is still called (eligibility, cap, retire-old, 10 minutes all stay in SQL), and the lang lookup and the send are skipped. No migration: the RPC already takes the plaintext code and stores only salt + hash. The banner is a pure predicate plus a small web-shell component rendered in flow above `<Outlet />` in `HubShellWeb` (a function in `apps/hub/src/shell/HubShell.tsx`), driven by one constant that ships empty. `apps/mobile-hub/APP_STORE.md` mirrors `apps/mobile/APP_STORE.md`.

**Tech Stack:** Deno (`deno test`), psql entitlement suite, React 19 + Vitest + Testing Library, i18n `common` namespace (`hub.*`, where `hub.staff.*` lives).

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md`, section 1 (login without a link), 9 (web banner), 10 (App Review), "Delivery order" item 11, "Test focus" (byte-identical answers).

**Depends on:** Tasks 1 to 3 depend on nothing unmerged (built on `origin/main` with PRs 1 to 5). Task 4's final wording and every screenshot depend on PRs 6 to 10 (native sections, `apps/mobile-hub`, its `README.md` release recipe). Task 5 touches the shared files (`CLAUDE.md`, the spec) and runs last. Submission itself waits for PRs 1 to 10 (spec: nothing goes to Apple before PR 9).

## Global Constraints

- No migration, no new table, no new RPC, no new email type. Only `hub-auth` is redeployed.
- `app_request_code` keeps answering `{"ok":true}` 200 with identical bytes for every outcome past the limits; all review-path work runs inside `deps.defer`.
- Logs never carry the review email, the review code, any code or session. Fixed message plus `errorCode()` only (`hub-auth/logic.ts`).
- Secrets: never on the command line (`--env-file` with a temporary file, deleted after). Prod only; staging never gets them.
- Banner: web shell only; imports nothing from `src/app/ui`, `src/app/pages` or `@mesaas/ios-kit` (`appChunkBoundary.test.ts`); no network call (`fetchAllowlist.test.ts` unchanged). Every `localStorage` access in try/catch. No window access at module scope.
- Copy pt and en, identical key shape, no em dashes anywhere user-facing (listing, notes, banner).
- Implementers: no commits beyond what the controller allows, no dev servers, no `supabase` commands, no deploys. Formatters scoped to owned files.

## Rulings

1. **The branch lives in the edge function, not the RPC.** The function is what reads secrets; `hub_app_login_issue(p_email text, p_code text)` hashes whatever code it gets (`sha256(salt || ':' || code)`), so passing the fixed code needs no SQL change. `verifyCode` is untouched: the reviewer's code is checked by `hub_app_login_verify` exactly like any other.
2. **Config is read per request** through a new dep `appReviewSecrets` (like `appLoginSwitch`) and parsed by `parseAppReviewLogin`: the email through `normalizeEmail` (same `trim().toLowerCase()` as the request), the code trimmed and tested with `CODE_RE` (`/^\d{6}$/`). Either unset, empty or malformed turns the path off; the address then behaves like any other (generated code, email sent).
3. **No timing-safe comparison of the email.** The comparison runs inside the deferred work, after the response bytes are fixed; nothing the caller can observe depends on it. The secret part, the code, is compared only in SQL against a salted hash.
4. **Security trade-off, stated plainly.** A fixed code is a standing credential for one demo person on one demo client in the "Apple Test" workspace. Unlike a fresh code per request, guesses accumulate against the same value: 20 per 24 h per email (the SQL cap), about 137 years on average for 10^6 codes, but a target that does not move. Anyone who knows the address can also lock the reviewer out for 24 h (the accepted #894 trade-off). Mitigation: the address appears only in App Store Connect, the code is random, and the runbook sets both secrets only for a review window and unsets them after the decision.
5. **The review address must be nobody else.** Eligibility is by email across every workspace: `_hub_app_email_listed`, `_hub_app_claimable` (`clientes.email`) and `_hub_staff_user` (any `workspace_members` login, migration `20261215000001`). If the address is also a person or a client email elsewhere, or a staff login (for example the staff app's demo account), the fixed code opens all of it. Code cannot test data; the runbook pre-check (R3) is the gate and the owner picks the address.
6. **Banner condition** (pure `shouldShowAppBanner`): valid URL, `bootstrap.person` non-null, not `readOnly` (staff), not `isHubAppMode()`, not inside any Capacitor native shell (the staff app shares the origin and loads Hub links in the web shell, `app/mode.ts`), not standalone (`navigator.standalone === true` or `matchMedia('(display-mode: standalone)')`), an iOS browser, not dismissed. In-app browsers (Instagram, WhatsApp) are not excluded: an `apps.apple.com` link opens the App Store from them (unverified on device; R5).
7. **iOS detection:** `/iPhone|iPad|iPod/` in the user agent, or iPadOS desktop mode: `navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1` (Macs report 0).
8. **The URL is validated strictly**, never just sanitised: `^https://apps\.apple\.com/([a-z]{2}/)?app/([a-z0-9-]+/)?id\d{6,12}$`. Anything else is "no banner". A test fails CI if the constant is non-empty and invalid.
9. **Dismissal is per browser, not per link:** key `mesaas:hub-app-banner-dismissed`, value `'1'` (same `mesaas:hub-*` family as `mesaas:hub-session` and `mesaas:hub-account-session` in `lib/hubSession.ts`). Read throws: treat as not dismissed. Write throws: hide for this page load only.
10. **Placement:** first child of the content container in `HubShellWeb`, above `<Outlet />`, `hub-card` style, scrolls with the page. The web phone nav is a fixed top header with its own spacer (`HubMobileNav.tsx`), and there is no bottom bar, so an in-flow card covers nothing; the Toaster keeps its bottom offset.
11. **Not Safari's Smart App Banner** (`apple-itunes-app` meta): it cannot be limited to logged-in people and would show to staff and anonymous link visitors.
12. **APP_STORE.md copy is fixed here** (Task 4); the task pastes it and adjusts only what PRs 6 to 10 change.

## Review Focus

1. **Review address that is also someone real** (person or `clientes.email` on a real client, or a workspace member): the fixed code opens real data. Owner-run pre-check R3 must return exactly the demo row; repeated in Task 5's `CLAUDE.md` bullet.
2. **Reviewer mistypes until the cap:** 20 attempts lock the address for 24 h. Task 1's entitlement case pins that the cap accumulates across re-issues of the same code; runbook R9 has the recovery SQL.
3. **Secrets set in staging, or left set in prod:** runbook R4 lists staging secrets and expects neither name; R10 unsets prod. Task 1 pins that unset or malformed means off.
4. **Banner inside a web view or to staff:** Task 2 tests app mode, Capacitor native (staff app), standalone and `readOnly`; Task 3 renders `HubShell` with a staff viewer and asserts no banner.
5. **Malformed constant:** Task 2's test fails when `HUB_APP_STORE_URL` is non-empty and not a valid App Store URL; the predicate is false for `http:`, look-alike hosts, `javascript:` and query strings.

## File map

| File | Task | Shared |
| --- | --- | --- |
| `supabase/functions/hub-auth/{logic,app-actions,handler,index}.ts` | 1 | |
| `supabase/functions/__tests__/hub-auth_test.ts`, `supabase/tests/entitlements/99_hub_app_login.sql` | 1 | |
| `apps/hub/src/lib/appStoreBanner.ts`, `apps/hub/src/shell/AppStoreBanner.tsx` + tests | 2 | |
| `packages/i18n/locales/{pt,en}/common.json` | 2 | yes (PRs 6 to 10 touch `hubApp.json`, not this) |
| `apps/hub/src/shell/HubShell.tsx`, `shell/__tests__/HubShell*.test.tsx` | 3 | yes (PR 10 may touch `HubShellApp`; this touches only `HubShellWeb`) |
| `apps/mobile-hub/APP_STORE.md` | 4 | folder owned by PR 10 |
| `CLAUDE.md`, the spec | 5 | yes, last |

---

### Task 1: review login path in `hub-auth`

**Files:**
- Modify: `supabase/functions/hub-auth/logic.ts`, `app-actions.ts`, `handler.ts` (dep), `index.ts` (wire)
- `createHubAuthHandler(` is constructed in exactly two places, `hub-auth/index.ts` and `__tests__/hub-auth_test.ts` (`setup()`); both get the new required dep (`test:functions` runs `--no-check`, so `check:functions` is the gate)
- Test: `supabase/functions/__tests__/hub-auth_test.ts`, `supabase/tests/entitlements/99_hub_app_login.sql`

**Interfaces:**

```ts
// logic.ts
export interface AppReviewLogin { email: string; code: string }
export function parseAppReviewLogin(email: string | undefined, code: string | undefined): AppReviewLogin | null;
// handler.ts, HubAuthDeps
appReviewSecrets: () => { email: string | undefined; code: string | undefined };
// index.ts
appReviewSecrets: () => ({ email: Deno.env.get("HUB_APP_REVIEW_EMAIL"), code: Deno.env.get("HUB_APP_REVIEW_CODE") }),
```

In `requestCode`'s deferred block: `const s = deps.appReviewSecrets(); const review = parseAppReviewLogin(s.email, s.code)`; `const isReview = review !== null && review.email === email`; code = `isReview ? review.code : deps.generateCode()`; after the `data !== true` return, `if (isReview) return;` before `hub_app_email_lang`.

- [ ] **Step 1:** Extend `setup()` with `review?: { email?: string; code?: string }` (default both undefined) and a call counter on `generateCode`; capture `console.log/info/warn/error`. Tests:
  - `parseAppReviewLogin: normalises like normalizeEmail (' Review@X.com ' → 'review@x.com'); null when either is unset or empty, the email is malformed, or the code is '12345', '1234567', 'abcdef', '12 3456'`
  - `app_request_code, review email: bytes identical to an eligible and to an ineligible email; issue gets the fixed code; generateCode not called; no hub_app_email_lang; no sendAppCodeEmail`
  - `app_request_code, review email typed ' REVIEW@x.com ': still the review path`
  - `app_request_code, review path on, another email: generated code and the email as today`
  - `app_request_code, review email, issue answers false or errors: nothing else runs, same bytes`
  - `review path off (either secret unset, or malformed code): the review address gets a generated code and the email`
  - `HUB_APP_LOGIN off: the review email gets the off bytes, no limit, no RPC, no defer`
  - `review email still debits hub-app-req:ip and hub-app-req:email; a tripped limit answers 429 and issues nothing`
  - `app_verify_code for the review email: the RPC gets the typed code like any email; RPC ok:false → { ok: false }` (the function never compares codes itself)
  - `nothing logs the review email or code, also when issue fails` (search every captured argument)
- [ ] **Step 2:** Entitlement case in `99_hub_app_login.sql`, with the file's `pg_temp.svc` helper: issuing the same code value three times leaves one live row each time (older retired); the right code verifies after a re-issue; 20 wrong attempts spread over re-issues of the same value cap the email, after which issue returns false and the right code answers `{"ok": false}`. (The cap and eligibility are SQL; the Deno tests cannot prove them.)
- [ ] **Step 3:** Implement. Run `deno test supabase/functions/__tests__/hub-auth_test.ts supabase/functions/__tests__/hub-access-structural_test.ts`, `npm run check:functions`. The entitlement suite runs in CI (`bash scripts/test-entitlements.sh` locally needs Docker).

### Task 2: banner predicate, component, copy

**Files:**
- Create: `apps/hub/src/lib/appStoreBanner.ts`, `apps/hub/src/shell/AppStoreBanner.tsx`
- Create tests: `apps/hub/src/lib/__tests__/appStoreBanner.test.ts`, `apps/hub/src/shell/__tests__/AppStoreBanner.test.tsx`
- Modify: `packages/i18n/locales/{pt,en}/common.json` (`hub.appBanner`)

**Interfaces:**

```ts
export const HUB_APP_STORE_URL = '';                       // empty = no banner (ships dark)
export const APP_BANNER_DISMISSED_KEY = 'mesaas:hub-app-banner-dismissed';
export function appStoreUrl(raw: string): string | null;   // ruling 8
export function isIosBrowser(nav: { userAgent: string; platform: string; maxTouchPoints: number }): boolean;
export function isStandaloneOrNative(win: Window): boolean; // navigator.standalone, display-mode, Capacitor.isNativePlatform
export function readBannerDismissed(): boolean;
export function writeBannerDismissed(): void;
export function shouldShowAppBanner(i: { url: string | null; hasPerson: boolean; readOnly: boolean; appMode: boolean;
  standaloneOrNative: boolean; ios: boolean; dismissed: boolean }): boolean;
// shell/AppStoreBanner.tsx: url defaults to HUB_APP_STORE_URL; person and readOnly from useHub();
// returns null when hidden; no return annotation, like StaffBanner
export function AppStoreBanner({ url }: { url?: string });
```

Copy (pt / en): `"appBanner": { "title": "Baixe o app Mesaas Hub" / "Get the Mesaas Hub app", "body": "Aprove posts e receba um aviso quando houver algo para você." / "Approve posts and get a notification when something needs you.", "cta": "Abrir na App Store" / "Open in the App Store", "dismiss": "Dispensar aviso" / "Dismiss" }`.

- [ ] **Step 1:** `appStoreBanner.test.ts`: `appStoreUrl` accepts `https://apps.apple.com/br/app/mesaas-hub/id6700000000` and `https://apps.apple.com/app/id6700000000`; refuses `''`, `http://...`, `https://apps.apple.com.evil.com/app/id1234567`, `javascript:alert(1)`, a `?mt=8` suffix. Guard: `HUB_APP_STORE_URL === '' || appStoreUrl(HUB_APP_STORE_URL) !== null`. `isIosBrowser`: iPhone UA, iPad UA, MacIntel with 5 touch points true; MacIntel with 0, Android, Windows false. `isStandaloneOrNative`: each of the three signals alone true, none false, a throwing `matchMedia` false. `shouldShowAppBanner`: true only with every condition, false when each one flips. Dismiss helpers: throwing `getItem` reads as not dismissed; throwing `setItem` does not throw.
- [ ] **Step 2:** `AppStoreBanner.test.tsx` (inside `HubContext.Provider`, iPhone UA stubbed): title, body and a link with the URL, `target="_blank"`, `rel="noopener noreferrer"`; "Dispensar aviso" hides it and writes the key; a stored dismissal renders nothing; nothing for `person: null`, `readOnly: true`, app mode (`sessionStorage['mesaas:hub-app-mode'] = '1'`), `window.Capacitor = { isNativePlatform: () => true }`, `url=''`, a malformed url, an Android UA.
- [ ] **Step 3:** Implement (lucide `Smartphone` and `X`, close button 44 px target, `hub-card`, `hub-txt` / `hub-tx2`, link styled `hub-btn-primary`). Run both tests, `apps/hub/src/__tests__/appChunkBoundary.test.ts`, `apps/hub/src/__tests__/fetchAllowlist.test.ts`, `npx vitest run packages/i18n`.

### Task 3: wire the banner into the web shell

**Files:** Modify `apps/hub/src/shell/HubShell.tsx` (`HubShellWeb` only: `<AppStoreBanner />` as the first child of the `max-w-5xl` container, before `<Outlet />`). Tests in `apps/hub/src/shell/__tests__/HubShell.test.tsx` and `HubShell.staffMode.test.tsx`.

- [ ] **Step 1:** With `vi.mock('../../lib/appStoreBanner', async (orig) => ({ ...(await orig()), HUB_APP_STORE_URL: 'https://apps.apple.com/app/id6700000000' }))` and an iPhone UA: a bootstrap with `person` renders the banner before the page content; without `person` none; the staff-mode bootstrap (`viewer: { kind: 'staff', nome }`) none; with the real empty constant none. Existing HubShell tests pass unmodified.
- [ ] **Step 2:** Implement. Run `TZ=UTC npx vitest run apps/hub`.

### Task 4: `apps/mobile-hub/APP_STORE.md`

**Files:** Create `apps/mobile-hub/APP_STORE.md` (create the folder if PR 10 is not merged). Same sections as `apps/mobile/APP_STORE.md`; reviewer credentials as placeholders only.

- **App information:** Name `Mesaas Hub`; Subtitle (30) `Aprove os posts da sua agência` (30 chars); Bundle ID `br.com.mesaas.hub`; Primary language Portuguese (Brazil); Category Business, secondary Productivity; Content rights none; Price Free (no in-app purchases); Devices iPhone and iPad; Copyright `2026 EBS IT SOLUTIONS LTDA`. URLs: the staff app's three (support `/ajuda`, marketing, privacy policy).
- **Promotional text (144/170):** "Aprove posts, responda à sua agência e acompanhe o calendário de onde estiver. Receba um aviso no celular quando houver algo esperando por você."
- **Description:**
  > O Mesaas Hub é o portal da sua agência de social media, agora como app. Aprove posts, converse com a equipe e acompanhe tudo o que está sendo feito para a sua marca.
  >
  > APROVAÇÕES: veja cada post como ele vai sair, com legenda e mídia, e aprove ou peça ajuste em um toque. Aprove também a linha editorial e envie os materiais que a agência pedir.
  >
  > POSTAGENS E AGENDA: acompanhe os posts agendados e publicados e os eventos que a agência compartilha com você.
  >
  > MENSAGENS: fale com a equipe da agência sem sair do app.
  >
  > SUA MARCA: briefing, identidade visual, ideias, relatórios do mês e o desempenho das suas redes em um só lugar.
  >
  > NOTIFICAÇÕES: receba um aviso quando chegar um post para aprovar, uma resposta da agência, um pedido de material, um lembrete de evento ou o relatório do mês. Escolha em Ajustes o que quer receber.
  >
  > VÁRIAS MARCAS: se você trabalha com mais de uma agência ou marca, troque entre elas no mesmo app.
  >
  > O app é para clientes de agências que usam o Mesaas. Sua agência libera o acesso: entre com o e-mail que ela cadastrou e o código que enviamos para ele.
- **Keywords (97/100):** `aprovação,posts,agência,social media,instagram,calendário,cliente,marca,briefing,relatório,portal`
- **Privacy:** Tracking No. No ad tags, no PostHog, Sentry or Crisp in the Hub, and `@vercel/analytics` is not mounted in app mode (`apps/hub/src/main.tsx`). Collected, all App Functionality, linked, never tracking: Contact Info Name, Email Address; User Content Photos or Videos (references, ideas), Audio Data (briefing and idea audio), Other User Content (approvals, comments, messages, briefing answers). Push token: not declared, as the staff app (owner decision). Not collected: location, contacts, browsing, health, financial, purchases, diagnostics, usage data.
- **Age rating** 4+ (messaging limited to the person's agency). **Export compliance** `ITSAppUsesNonExemptEncryption = false` (spec section 4).
- **App Review information:** User name = the review email, Password = the review code (both only in App Store Connect). Contact as the staff app. Notes (English):
  > Mesaas Hub is the client portal of social media agencies that use Mesaas, a business service sold to agencies on our website. The agency adds each person who may use the portal by email, so there is no sign-up in the app: access exists only after an agency adds you. The app has no purchases or subscriptions, shows no prices and links to none.
  >
  > To sign in: on the Entrar screen type the e-mail from the User name field and tap Continuar, then type the 6-digit code from the Password field. This demo address receives no email; it accepts that code for review. A code is valid for 10 minutes, so tap Continuar again before each new sign-in. The demo person belongs to one sample client of a sample agency, with posts waiting for approval, messages, events and a monthly report.
  >
  > Native features: push notifications when the agency sends a post for approval, publishes a post, replies to a message, asks for material, sends a briefing question, shares or reminds about an event, or sends the monthly report (each kind can be turned off in Ajustes); a native iOS interface with a tab bar, sheets and grouped lists; the share sheet for post media; adding events to Calendar; the session stored in the iOS Keychain; several agencies or clients in one app (Seus Hubs). These go beyond a website (guideline 4.2).
  >
  > Account deletion: accounts are not created in the app. The agency adds and removes people; a removed person loses app access and notifications on the next request. A person can also ask for deletion at privacidade@mesaas.com.br, as our privacy policy describes.
- **Screenshots:** sizes from `apps/mobile/APP_STORE.md`: iPhone 6.3" (iPhone 18 Pro, 1206 x 2622) and iPad 13" (iPad Pro 13-inch (M5), 2064 x 2752), JPEG without alpha, status bar overridden. Screens: Início, Aprovações, Post, Postagens, Mensagens (iPhone); Início, Aprovações, Post, Postagens (iPad). Captured after PRs 6 to 10 merge (R6).

- [ ] **Step 1:** Write the file. A grep for U+2014 (em dash) in `apps/mobile-hub/APP_STORE.md` returns nothing. Re-count subtitle, keywords and promotional text with a script.

### Task 5: docs and gates

**Files:** `CLAUDE.md`, the spec.

- [ ] **Step 1:** `CLAUDE.md`, Environment variables: `HUB_APP_REVIEW_EMAIL`, `HUB_APP_REVIEW_CODE` (optional as a pair, no default, prod only and only during an App Review window; unset or malformed = off; read per request, no deploy; never on the command line). Gotcha bullet "App Mesaas Hub, envio (PR 11)": the review branch (ruling 1), the nobody-else rule and its pre-check (ruling 5), the cap recovery SQL, the banner constant and its gates, deploy order (`hub-auth` with `--no-verify-jwt` before merge).
- [ ] **Step 2:** Spec "As built: PR 11".
- [ ] **Step 3:** Gates: `npm run lint`, `npm run format:check`, the five `tsc` of `CLAUDE.md`, `npm run test`, `npm run check:functions`, `npm run test:functions`.

## Execution order

Wave A in parallel: Tasks 1 and 2. Then Task 3. Task 4 drafted any time, finalised after PRs 6 to 10. Task 5 last.

## Browser check (controller)

jsdom cannot evaluate the user agent, `matchMedia` or `navigator.standalone` for real. With a local Hub build whose constant is set temporarily (never committed), in iOS Simulator Safari: iPhone and iPad (desktop-mode UA), light and dark, a person session shows the banner above the page content without touching the fixed header; dismiss survives a reload and a second Hub link; an anonymous link, "Ver como cliente" (staff) and `/hub/app` show none; Add to Home Screen shows none. The Browser pane has no iOS UA: record anything not checked as unverified in "As built".

## Two commits

1. `feat(hub-auth): login de revisão da Apple no app Mesaas Hub` (Task 1)
2. `feat(hub): aviso do app no Hub web e APP_STORE.md do Mesaas Hub (PR 11)` (Tasks 2 to 5)

## Owner runbook (not for the coding session)

- **R1 Deploy before merge:** confirm the project ref, then `hub-auth` with `--no-verify-jwt` to staging and prod (staging only to keep the bundles equal; it never gets the secrets, so behaviour is unchanged on both). Merge = frontend deploy (banner dark).
- **R2 Demo data** in the "Apple Test" workspace (prod; existence unverified): Hub on, plan with `feature_hub_portal`, not paused; one `ativo` demo client with an active Hub link, posts in `enviado_cliente`, messages, a shared event, a report; the review address added in "Quem pode entrar".
- **R3 Pre-check (exactly the demo row, zeros elsewhere):** `select cliente_id from hub_client_people where email = '<review>'` (one row, the demo client); `select id from clientes where lower(btrim(email)) = '<review>'` (zero); `select 1 from workspace_members wm join auth.users u on u.id = wm.user_id where lower(u.email) = '<review>'` (zero).
- **R4 Secrets:** code from `python3 -c "import secrets;print(f'{secrets.randbelow(10**6):06d}')"`; both names in a `chmod 600` temp file, `npx supabase secrets set --env-file <file> --project-ref <prod>`, delete the file. `npx supabase secrets list --project-ref <staging>` shows neither name.
- **R5 Smoke on TestFlight:** log in with the address and code; "Seus Hubs" shows the demo Hub as open; Resend shows no email to the address. Banner: on an iPhone in Safari with a local build that sets the constant, it appears for a person and not for staff or in the staff app.
- **R6 Screenshots** per Task 4, from the demo person.
- **R7 TestFlight** with the recipe in `apps/mobile-hub/README.md` (PR 10, unverified); push received on a device.
- **R8 App Store Connect:** new app `br.com.mesaas.hub`, paste `APP_STORE.md`, review fields, submit.
- **R9 Locked reviewer:** `delete from hub_app_login_codes where email = '<review>'` clears the cap.
- **R10 After the decision:** `npx supabase secrets unset HUB_APP_REVIEW_EMAIL HUB_APP_REVIEW_CODE --project-ref <prod>`; `delete from hub_sessions where email = '<review>'` (devices cascade). On approval, a one-line PR sets `HUB_APP_STORE_URL` (Task 2's guard test validates it); merge = deploy. For every later version sent to review: R3 again (data drifts), then R4, then R10 after the decision.
