# Staff access to the Hub, S2: web Hub and CRM button. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A team member opens a client's Hub on the web under their own identity, read only: from a "Ver como cliente" button in the CRM, or from a link-less login page at `/hub/entrar`, with a banner and a client switcher inside the Hub.

**Architecture:** Frontend only. The Hub app gains an "account session" (a session not tied to a link), a login page, and a staff mode driven by `viewer` in the `hub-bootstrap` answer of the current link. Writes are refused in the browser before they leave (one guard in the API layer) and each page hides or disables its write controls. The CRM creates a `staff_only` session through the RPC `hub_staff_session_start` and hands the token to the Hub.

**Tech Stack:** React 19, React Router (`createBrowserRouter`), TanStack Query, Tailwind + the Hub's `hub-*` CSS, i18next (`packages/i18n`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-28-hub-staff-access-design.md` (sections 4 and 5). S1 as built: `CLAUDE.md`, bullet "Acesso da equipe ao Hub do cliente".

**Mockups:** https://claude.ai/artifact/Y7PtjPkrKALzguB37MzaAP (banner, switcher, login page, CRM button). The "sessão de equipe encerrada" screen of Task 2 is not in them.

**Depends on:** S1 (migration `20261215000001`, `hub-auth` and the 18 `hub-*`) deployed in the environment the frontend talks to. Merging this PR deploys the frontend to production at once, so S1 must be in production first.

## Global Constraints

- Staff mode is **per link**: it comes from `viewer.kind === "staff"` in the `hub-bootstrap` answer of the link on screen. An email + code session can be staff on client A and a writing person on client B. Never derive it from the session alone, and never keep it across a link change.
- A session opened by the CRM that the server refuses must **never** turn into the anonymous client view by itself. It shows the "sessão de equipe encerrada" screen (Task 2); going on by the link is an explicit click. This deviates from spec section 4 ("cleared when `app_hubs` answers 401"), on purpose: S1 keeps an expired `staff_only` row 7 days so it is refused, and an automatic retry without it would undo that.
- A session token never goes in a query string, a log, an analytics event or an error report. The URL-fragment handoff is read **only in dev builds** (`import.meta.env.DEV`); in production a fragment is ignored (a link carrying someone's session would be session fixation).
- Storage keys: per link `mesaas:hub-session:<canonical token>` (existing, only through `getHubSession`/`setHubSession`/`clearHubSession`); account `mesaas:hub-account-session` (new, only through the functions of Task 1). Every storage access in try/catch; the Hub renders without storage.
- `hub-auth` is the only function a staff view may send a non-GET request to.
- The client's experience does not change: a link opened with no account session behaves exactly as today, and every existing Hub and CRM test passes unchanged except where a fixture needs `viewer`.
- Copy: pt-BR and en, through i18n keys (Hub: `packages/i18n/locales/{pt,en}/common.json` under `hub.*`; CRM: `clientHub.json`). No em dashes in user-facing copy. CRM strings never hardcoded in JSX (`noHardcodedPortuguese.test.ts`).
- Hub styling: `hub-*` classes are hand-written CSS, Tailwind variants on them compile to nothing; `.hub-fade-up` and other transformed ancestors trap `position: fixed` (portal anything fixed to `document.body`); `html, body, #root` have `overflow-x: hidden`, which disables `position: sticky`.
- Never `useBlocker` in the apps. Icons: `lucide-react`. Toasts: `sonner`.
- No edge function, migration or `_shared` change in this PR. If a task seems to need one, stop and report.

## Review Focus

1. A team member whose email is also a listed person on one client: writes work on that client's link and are refused on the others, in both switch directions, with no reload in between.
2. A CRM session that expired or was revoked while the tab was open: the next request shows the "encerrada" screen, never the client view with working buttons.
3. A client (no account session, or a `login` session with no staff entries) sees no banner, no switcher, no disabled control, and no request the Hub did not make before.
4. A write path the page-level pass missed (a new `fetch`, a presigned upload, an autosave on keystroke): the API guard stops it and the user sees one calm message, not a 403 per keystroke.
5. CRM user B on a browser that still holds user A's staff session: B's click replaces it; logout and user change remove it.

---

### Task 1: Account session, `viewer`, and the write guard

**Files:**
- Modify: `apps/hub/src/lib/hubSession.ts`, `apps/hub/src/api.ts`, `apps/hub/src/types.ts`, `apps/hub/src/services/postReferences.ts`, and every other file in `apps/hub/src` that calls `fetch(` or uploads to a presigned URL (find them: `grep -rn "fetch(\|XMLHttpRequest\|\.upload" apps/hub/src --include='*.ts' --include='*.tsx'`)
- Create: `apps/hub/src/lib/staffMode.ts`
- Test: `apps/hub/src/lib/__tests__/hubSession.test.ts`, `apps/hub/src/lib/__tests__/staffMode.test.ts`, `apps/hub/src/__tests__/api.staffGuard.test.ts`, `apps/hub/src/__tests__/fetchAllowlist.test.ts`

**Interfaces:**
- Produces, in `hubSession.ts`:
  - `export const HUB_ACCOUNT_SESSION_KEY = 'mesaas:hub-account-session'`
  - `export type HubAccountSession = { token: string; source: 'crm' | 'login'; crmUserId?: string }`
  - `getHubAccountSession(): HubAccountSession | null` (null on missing, malformed JSON, or a record without a non-empty `token` and a valid `source`)
  - `setHubAccountSession(s: HubAccountSession): void`, `clearHubAccountSession(): void`
  - `resolveSentSession(): { token: string; from: 'link' | 'account-crm' | 'account-login' } | null` with the precedence: an account session with `source: 'crm'` first; else the per-link entry; else an account session with `source: 'login'`; else null. A per-session "do not send the account session on this link" set (`skipAccountSessionForLink(canonicalToken)`, in memory plus `sessionStorage`) removes the account session from the answer for that link.
- Produces, in `staffMode.ts`: `setStaffMode(on: boolean): void`, `isStaffMode(): boolean`, `assertCanWrite(): void` (throws `new HubApiError(<i18n hub.staff.readOnly>, 403, 'staff_read_only')` when on), `export const STAFF_READ_ONLY = 'staff_read_only'`.
- Produces, in `types.ts`: `HubViewer = { kind: 'staff'; nome: string } | { kind: 'client' }`; `HubBootstrap.viewer?: HubViewer`.
- `api.ts`: `hubHeaders()` uses `resolveSentSession()`; `request()` calls `assertCanWrite()` before any non-GET request to a function other than `hub-auth`; `sessionOf`/`notifyLoginRequired` carry which session was sent (`from`).

- [ ] **Step 1: Write failing tests**

```ts
// hubSession.test.ts
it('account session: round trip, malformed JSON reads as null, storage that throws reads as null')
it('resolveSentSession: crm account session beats a per-link entry')
it('resolveSentSession: per-link entry beats a login account session')
it('resolveSentSession: login account session is used when the link has no entry')
it('resolveSentSession: skipAccountSessionForLink removes the account session for that link only')
// staffMode.test.ts
it('assertCanWrite throws HubApiError 403 staff_read_only only when staff mode is on')
// api.staffGuard.test.ts (fetch mocked)
it('staff mode on: post, patch and del to hub-mensagens reject with staff_read_only and fetch is never called')
it('staff mode on: get still calls fetch; post to hub-auth still calls fetch')
it('staff mode off: post calls fetch as before')
// fetchAllowlist.test.ts
it('no file under apps/hub/src calls fetch( or XMLHttpRequest outside the allowlist')
```

The allowlist test reads the source tree and fails on a `fetch(` / `XMLHttpRequest` in a file not listed; each listed file has a comment saying how it honours the guard (`api.ts` is the guard; every other entry calls `assertCanWrite()` before a non-GET request or a presigned upload, or only reads).

- [ ] **Step 2: Run** `npx vitest run apps/hub/src/lib apps/hub/src/__tests__`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** In every file the grep finds outside `api.ts`, call `assertCanWrite()` before a non-GET request and before a presigned upload starts.
- [ ] **Step 4: Run** the same command plus `npx tsc -p apps/hub/tsconfig.json --noEmit`. Expected: pass.
- [ ] **Step 5: Commit**: `feat(hub): sessão de conta e trava de escrita do modo equipe`.

### Task 2: A refused session, and the dev handoff

**Files:**
- Modify: `apps/hub/src/queries.ts` (`handleLoginRequired`), `apps/hub/src/api.ts` (`notifyLoginRequired`), `apps/hub/src/shell/HubShell.tsx`, `apps/hub/src/main.tsx`
- Create: `apps/hub/src/shell/StaffSessionEnded.tsx`, `apps/hub/src/lib/staffHandoff.ts`
- Test: `apps/hub/src/shell/__tests__/HubShell.staffSession.test.tsx`, `apps/hub/src/lib/__tests__/staffHandoff.test.ts`, the existing `HubShell.login.test.tsx` (unchanged, must pass)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - When a request that sent `from: 'link'` gets `login_required`: today's behaviour (clear that link's entry, show the link login when the answer carries `login`).
  - When it sent `from: 'account-login'`: call `skipAccountSessionForLink(<this link>)`, invalidate the bootstrap query, retry once without it. The account session stays.
  - When it sent `from: 'account-crm'`: render `<StaffSessionEnded onContinue />` instead of the portal. Nothing is cleared and nothing is retried until the click. `onContinue` clears the account session and invalidates the bootstrap query.
  - `staffHandoff.ts`: `consumeStaffHandoff(): void`, called once in `main.tsx` before the router renders. Only when `import.meta.env.DEV`: if `location.hash` matches `^#staff=([A-Za-z0-9_-]{20,200})$`, store `{ token, source: 'crm' }` as the account session and remove the fragment with `history.replaceState`. In a production build it does nothing and leaves the hash alone.
  - Copy (`common.json`): `hub.staff.ended.title` "Sua sessão de equipe terminou", `hub.staff.ended.body` "Abra este Hub de novo pelo CRM para continuar vendo como equipe.", `hub.staff.ended.continue` "Continuar pelo link do cliente", `hub.staff.ended.continueHint` "Você passa a ver o portal como quem tem o link, sem o modo equipe." (en equivalents).

- [ ] **Step 1: Write failing tests**

```tsx
it('crm account session refused by bootstrap: shows the ended screen, the portal is not rendered, the account session is still stored')
it('ended screen: clicking continue clears the account session and loads the link again without a session')
it('login account session refused on a link: retried once without it, the account session is kept, the client view renders')
it('per-link session refused: link entry cleared and the link login shown, as today')
it('a crm session refused on a later request (not bootstrap): the ended screen replaces the portal')
// staffHandoff.test.ts
it('dev: #staff=<token> is stored as a crm account session and removed from the URL')
it('production build: the fragment is ignored and nothing is stored')
it('a fragment that does not match is ignored')
```

- [ ] **Step 2: Run** the three test files. Expected: new tests fail, `HubShell.login.test.tsx` passes.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run apps/hub/src/shell apps/hub/src/lib`. Expected: pass.
- [ ] **Step 5: Commit**: `feat(hub): sessão de equipe recusada nunca vira a visão do cliente`.

### Task 3: Login page `/hub/entrar`

**Files:**
- Create: `apps/hub/src/pages/entrar/EntrarPage.tsx`, `apps/hub/src/pages/entrar/HubsList.tsx`
- Modify: `apps/hub/src/router.tsx` (route `/hub/entrar`, lazy, before `*`), `apps/hub/src/api.ts`, `apps/hub/src/queries.ts`, `apps/hub/src/types.ts`, `vercel.json`
- Test: `apps/hub/src/pages/entrar/__tests__/EntrarPage.test.tsx`, plus the existing test that guards `vercel.json` rewrites if one exists (`grep -rn "vercel.json" apps scripts --include='*.test.*'`)

**Interfaces:**
- Produces, in `api.ts` (all through `request()` with `LOGIN_REQUEST`, POST to `hub-auth`, no `x-hub-app` header):
  - `requestAccountCode(email: string): Promise<void>` → `{ action: 'app_request_code', email }`
  - `verifyAccountCode(email: string, code: string): Promise<string | null>` → `{ action: 'app_verify_code', email, code }`; the answer is `{ ok: true, session }` or `{ ok: false }` (both 200); returns the session or null
  - `fetchAccountHubs(): Promise<HubAccountHubs>` → `{ action: 'app_hubs' }`, sending the **account** session in `x-hub-session` whatever `resolveSentSession()` says; a 401 `login_required` rejects with `HubApiError`
- Produces, in `types.ts`: `HubAccountHub = { cliente_id: number; client_name: string; workspace_name: string; workspace_slug: string | null; brand_color: string | null; logo_url: string | null; state: 'open' | 'paused' | 'unavailable'; role: 'client' | 'staff'; token?: string }`; `HubAccountHubs = { person_email: string; staff: boolean; hubs: HubAccountHub[] }`.
- Produces, in `queries.ts`: `hubAccountHubsQuery()` with key `['hub-account-hubs']`, `staleTime` 60 s, no retry on 401.
- Page behaviour:
  - No account session: step email, then step code (same rules as `HubLogin`: 6 digits, resend after 60 s, errors by status 429 and generic). A `{ ok: false }` answer shows the invalid-code message. On success: `setHubAccountSession({ token, source: 'login' })` and show the list.
  - With an account session: the list at once. A 401 from `app_hubs` clears the account session and shows the email step.
  - List: grouped by `workspace_name` when there is more than one agency; staff entries carry the tag "Equipe"; `open` entries link to `/${workspace_slug}/hub/${token}` (token compacted the way `hubSessionKey` canonicalises it); `paused` and `unavailable` entries are listed, not links, with a one-line reason; an empty list shows "Nenhum portal disponível para este e-mail."; a "Sair" action calls `logoutHub` with the account session, then clears it.
  - Language: `effectiveLanguage()` with no workspace (explicit choice, then hint, then pt). Look: the Hub's own fonts and `hub-*` fallbacks, no client brand colour.
  - A `source: 'crm'` account session is replaced by a successful login here, never reused as a login.
- `vercel.json`: add `{ "source": "/hub/entrar", "destination": "/hub/index.html" }` next to the other Hub rewrites, and the same `noindex` header rule the Hub link has. `/hub/entrar` has two segments and a Hub link has three, so a workspace whose slug is `hub` does not collide.
- Copy keys under `hub.account.login.*` and `hub.account.hubs.*` (pt and en). The page says nothing that distinguishes a known email from an unknown one.

- [ ] **Step 1: Write failing tests**

```tsx
it('email then code: verify ok stores a login account session and shows the list')
it('verify { ok: false }: shows the invalid code message and stores nothing')
it('429 on request: shows the too many attempts message')
it('with an account session: list rendered without asking for the email')
it('app_hubs 401: account session cleared, email step shown')
it('list: two agencies render two groups; staff entries show the Equipe tag; open entries link to /slug/hub/token')
it('list: paused and unavailable entries are not links')
it('router: /hub/entrar renders the page, not the invalid link screen')
```

- [ ] **Step 2: Run** the test file. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run apps/hub/src/pages/entrar` and `npx tsc -p apps/hub/tsconfig.json --noEmit`. Expected: pass.
- [ ] **Step 5: Commit**: `feat(hub): página de login sem link em /hub/entrar`.

### Task 4: Staff mode in the shell: banner, switcher, account menu

**Files:**
- Modify: `apps/hub/src/shell/HubShell.tsx`, `apps/hub/src/shell/HubContext.tsx`, `apps/hub/src/shell/HubSidebar.tsx`, `apps/hub/src/shell/HubMobileNav.tsx`, `apps/hub/src/shell/HubAccountMenu.tsx`, `apps/hub/src/queries.ts` (MutationCache `onError`), `apps/hub/index.html` (CSS for the banner if `hub-*` rules are needed)
- Create: `apps/hub/src/shell/StaffBanner.tsx`, `apps/hub/src/shell/HubClientSwitcher.tsx`, `apps/hub/src/shell/useReadOnly.ts`
- Test: `apps/hub/src/shell/__tests__/HubShell.staffMode.test.tsx`, `apps/hub/src/shell/__tests__/HubClientSwitcher.test.tsx`

**Interfaces:**
- Consumes: Tasks 1 to 3 (`setStaffMode`, `hubAccountHubsQuery`, `HubViewer`).
- Produces:
  - `HubContext` value gains `viewer: HubViewer` (default `{ kind: 'client' }` when the bootstrap has none) and `readOnly: boolean` (`viewer.kind === 'staff'`).
  - `useReadOnly(): boolean` reads it from the context. Pages use only this hook.
  - `HubShell` calls `setStaffMode(readOnly)` **during render of the portal branch, keyed by the link** (not in an effect that runs after children), and `setStaffMode(false)` on unmount and whenever the bootstrap is not loaded, so the first request after a switch already sees the right value.
  - `<StaffBanner nome />`: fixed strip above the content, text "Você está vendo este Hub como equipe. Somente leitura." plus the name; `role="status"`; the layout reserves its height so nothing sits under it on desktop and phone.
  - `<HubClientSwitcher />`: rendered only when `readOnly`. Sidebar on desktop (above the nav), account menu on mobile. Lists the `role: 'staff'`, `state: 'open'` entries of `hubAccountHubsQuery`, with a search field when there are more than 8, grouped by agency when more than one. Choosing one navigates to `/${slug}/hub/${token}/${section}` where `section` is the current child path when that route exists for every Hub (`aprovacoes`, `postagens`, `agenda`, `marca`, `paginas`, `briefing`, `ideias`, `relatorios`, `mensagens`; a detail id is dropped) and the Hub home otherwise. A 401 from the query hides the switcher (a `crm` session only knows its own identity through `app_hubs`; if it fails the banner stays).
  - Account menu in staff mode: shows the staff name, and "Sair do modo equipe" instead of "Sair": `logoutHub()` with the session that was sent, then clear the account session when it was the one sent (else the per-link entry), then invalidate the bootstrap. After it, a `login` user lands on the link as the link gives it (login screen or client view).
  - `MutationCache.onError`: an error with `code === 'staff_read_only'` shows one `toast` with `hub.staff.readOnly` ("Modo equipe: somente leitura."), deduplicated with a fixed toast id.
  - Copy keys `hub.staff.banner`, `hub.staff.bannerName`, `hub.staff.readOnly`, `hub.staff.switcher.*`, `hub.staff.exit` (pt and en).

- [ ] **Step 1: Write failing tests**

```tsx
it('viewer staff: banner with the name, switcher rendered, isStaffMode() true while the portal is mounted')
it('viewer client or missing: no banner, no switcher, isStaffMode() false, no app_hubs request')
it('switching from a staff link to a link where the bootstrap says client: isStaffMode() is false before the first child request')
it('switching the other way: true before the first child request')
it('account menu in staff mode: Sair do modo equipe clears the account session and calls logout')
it('a mutation rejected with staff_read_only shows the read-only toast once')
// HubClientSwitcher.test.tsx
it('lists only staff open entries; choosing one on /aprovacoes/123 navigates to that client /aprovacoes')
it('more than 8 entries: the search field filters by client name')
it('app_hubs 401: renders nothing')
```

- [ ] **Step 2: Run** the two files. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run apps/hub/src/shell`. Expected: pass.
- [ ] **Step 5: Commit**: `feat(hub): faixa, troca de cliente e menu do modo equipe`.

### Task 5: Read-only pages, part 1: posts, approvals, linha editorial

**Files (write controls, from the 2026-11-28 survey; re-grep before trusting the list):**
- `apps/hub/src/components/PostCard.tsx` (approve, correction, reply)
- `apps/hub/src/components/posts/PostDetailDialog.tsx`, `components/posts/CorrectionPanel.tsx`
- `apps/hub/src/hooks/useEditSuggestion.ts` and its two callers (autosave)
- `apps/hub/src/components/PostHistoryPanel.tsx` (reply)
- `apps/hub/src/components/InstagramGridPreview.tsx` (reorder)
- `apps/hub/src/components/mediaNotes/MediaNoteComposer.tsx`, `MediaNotesList.tsx`
- `apps/hub/src/hooks/usePostReferences.ts` and the references panel; `components/material/MaterialRequestDialog.tsx`
- `apps/hub/src/pages/aprovacoes/LinhaCard.tsx`
- Test: one `*.readOnly.test.tsx` next to each component's existing tests

**Interfaces:**
- Consumes: `useReadOnly()`.
- Rule for every control: with `useReadOnly()` true, a button that writes is not rendered (or rendered `disabled` with `aria-disabled` and the title `hub.staff.readOnly` when removing it would break the layout); a field that autosaves (`useEditSuggestion`) is `readOnly` and its hook never calls the API; drag to reorder is off; upload inputs and dropzones are not rendered. Reading (lists, history, notes, references, previews, downloads) is unchanged.

- [ ] **Step 1: Write failing tests**, one per component: render with `readOnly` true and assert the write control is absent or disabled and the mocked API function is never called when the user tries (click, type, drop); render with `readOnly` false and assert today's behaviour (reuse the existing test's setup).
- [ ] **Step 2: Run** them. Expected: the read-only cases fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run apps/hub/src/components apps/hub/src/hooks apps/hub/src/pages/aprovacoes`. Expected: pass, existing tests untouched.
- [ ] **Step 5: Commit**: `feat(hub): modo equipe somente leitura em posts, aprovações e linha editorial`.

### Task 6: Read-only pages, part 2: mensagens, briefing, ideias, agenda

**Files:**
- `apps/hub/src/pages/MensagensPage.tsx` (composer; the `useEffect` that calls `markMensagensSeen`)
- `apps/hub/src/pages/BriefingPage.tsx` (answers autosave on change, audio record, retry, delete)
- `apps/hub/src/pages/IdeiasPage.tsx` (new, edit, delete, image and audio upload and removal)
- `apps/hub/src/pages/agenda/AgendaCard.tsx`, `AgendaCardView.tsx`, `RemarcarDialog.tsx`
- Test: `*.readOnly.test.tsx` next to each page's tests

**Interfaces:**
- Consumes: `useReadOnly()`.
- Same rule as Task 5. In addition: `MensagensPage` does not call `markMensagensSeen` when read only (the unread state of the client must not change because the agency looked); briefing inputs are `readOnly` so no keystroke reaches `submitBriefingAnswer`; the microphone is never requested in staff mode.

- [ ] **Step 1: Write failing tests**

```tsx
it('mensagens, read only: no composer, markMensagensSeen never called')
it('mensagens, client: composer present and markMensagensSeen called as today')
it('briefing, read only: inputs are readOnly, typing calls nothing, no record, retry or delete button')
it('ideias, read only: no new, edit, delete or upload control; the list and the detail still render')
it('agenda, read only: no sim, não, remarcar or cancelar button; the event still renders')
```

- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run apps/hub/src/pages`. Expected: pass.
- [ ] **Step 5: Commit**: `feat(hub): modo equipe somente leitura em mensagens, briefing, ideias e agenda`.

### Task 7: CRM: "Ver como cliente"

**Files:**
- Create: `apps/crm/src/lib/hubStaffSession.ts`
- Modify: `apps/crm/src/pages/cliente-detalhe/hub/AcessoPage.tsx` (next to "Visualizar", desktop and phone), `apps/crm/src/context/AuthContext.tsx`, `packages/i18n/locales/{pt,en}/clientHub.json`
- Test: `apps/crm/src/lib/__tests__/hubStaffSession.test.ts`, `apps/crm/src/pages/cliente-detalhe/hub/__tests__/AcessoPage.test.tsx`, the AuthContext test file

**Interfaces:**
- Consumes: RPC `hub_staff_session_start(p_session_hash text)` (granted to `authenticated`; raises `forbidden` when the caller is not a member or already has 20 live sessions); the Hub's storage key `mesaas:hub-account-session` and record shape `{ token, source: 'crm', crmUserId }` (Task 1; the key and shape are duplicated in the CRM with a comment pointing at `apps/hub/src/lib/hubSession.ts`, and a test in each app pins the literal).
- Produces, in `hubStaffSession.ts`:
  - `newStaffToken(): string`: 32 bytes from `crypto.getRandomValues`, base64url
  - `sha256Hex(s: string): Promise<string>`: `crypto.subtle.digest('SHA-256', …)`, lowercase hex, 64 chars
  - `openHubAsStaff(hubUrl: string, crmUserId: string): Promise<void>`:
    1. open a blank tab synchronously inside the click (`window.open('', '_blank')`), so a popup blocker does not eat it after the await; if it returns null, throw an error the caller turns into a toast
    2. `supabase.rpc('hub_staff_session_start', { p_session_hash: await sha256Hex(token) })`; on error close the tab and rethrow
    3. same origin as `hubUrl`: write the record to `localStorage`. Different origin (dev): append `#staff=<token>` to the URL instead
    4. set `tab.opener = null`, then `tab.location.replace(url)`
  - `clearStaffSessionRecord(exceptUserId?: string): void`: removes the record when its `source` is `'crm'` and its `crmUserId` differs from `exceptUserId` (always when no id is given). Never touches a `source: 'login'` record.
- `AcessoPage`: a "Ver como cliente" button (icon `Eye` stays on "Visualizar"; use `UserRoundSearch` or the closest lucide icon), enabled when the client has an active link, disabled with a hint otherwise. "Visualizar" keeps doing what it does today (see Owner decisions). While the call runs the button is busy; `forbidden` shows `clientHub.acesso.viewAsClient.error`.
- `AuthContext`: on sign-out, and whenever the signed-in user id changes, call `clearStaffSessionRecord(newUserIdOrUndefined)`.
- Copy keys `clientHub.acesso.viewAsClient.{label,hint,noLink,error,popupBlocked}`: label "Ver como cliente", hint "Abre o portal deste cliente com o seu nome, somente leitura.".

- [ ] **Step 1: Write failing tests**

```ts
it('sha256Hex: known vector for "abc" is ba7816bf…f20015ad, 64 lowercase hex chars')
it('openHubAsStaff, same origin: rpc called with the hash of the token, the record written with source crm and the user id, the tab navigated to the plain url')
it('openHubAsStaff, other origin: nothing written to storage, the url carries #staff=<token>, never a query string')
it('openHubAsStaff: rpc error closes the tab, writes nothing and rejects')
it('openHubAsStaff: a second click replaces the stored record with a new token')
it('clearStaffSessionRecord: removes a crm record of another user, keeps the same user, never removes a login record')
// AcessoPage.test.tsx
it('with an active link: the button calls openHubAsStaff with the hub url and the user id')
it('without a link: the button is disabled')
// AuthContext
it('sign-out removes a crm staff record; a different user signing in removes the previous user record')
```

- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run apps/crm/src/lib apps/crm/src/pages/cliente-detalhe/hub apps/crm/src/context` and `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: pass, `noHardcodedPortuguese.test.ts` included.
- [ ] **Step 5: Commit**: `feat(crm): botão Ver como cliente abre o Hub em modo equipe`.

### Task 8: Docs, gates, and proof in a real browser

**Files:**
- Modify: `CLAUDE.md` (extend the staff bullet), `docs/superpowers/specs/2026-11-28-hub-staff-access-design.md` (record where S1 and S2 differ from it)

- [ ] **Step 1: CLAUDE.md**, in Portuguese, no em dashes: the account session key and its two sources; the precedence in `resolveSentSession`; staff mode is per link and comes from `viewer`; a refused CRM session shows the "encerrada" screen and never retries without it; the fragment handoff exists only in dev builds; every `fetch` in the Hub goes through the allowlist test; pages use `useReadOnly()`; `/hub/entrar` needs the `vercel.json` rewrite and does nothing in an environment where `HUB_APP_LOGIN` is not `on`. Rollback: frontend first (already stated for S1).
- [ ] **Step 2: Spec**: add a short "As built" section listing the differences (S1: the five in PR #904's body; S2: the "encerrada" screen instead of clearing on a 401; "Visualizar" kept next to the new button).
- [ ] **Step 3: Run every gate**: `npm run lint`, `npm run format:check`, the five `tsc` commands, `npm run test`. No Deno or database gate is needed if no file under `supabase/` changed; say so in the report.
- [ ] **Step 4: Browser, Hub against staging** (`preview_start` with the `hub-staging` entry, port 5173; this worktree has no `.env.staging`, check which backend the page talks to in the network panel before trusting anything). With a staff session issued on staging (`select hub_app_login_issue('<email>', '<code>')`, then the login page): `/hub/entrar` email, code and list; open a client; banner, switcher, section kept on switch; every page of Tasks 5 and 6 shows no write control; "Sair do modo equipe". Then a client link with no session: nothing changed. Desktop and phone width, light and dark. Screenshots in the report.
- [ ] **Step 5: Browser, CRM to Hub.** The same-origin handoff only exists where one origin serves both apps: a Vercel preview of this branch. Check which Supabase project the preview talks to (network panel) before using it; if it is production, S1 must already be there and the check waits for the owner. In dev the two apps are on different origins and exercise the fragment path instead: note in the report which path was really exercised and which was not.
- [ ] **Step 6: Commit**: `docs: acesso da equipe ao Hub (S2)`.
- [ ] **Step 7: PR** only when the owner asks.

---

## Owner decisions this plan does not make

- **"Visualizar" in the CRM** still opens the link as an anonymous visitor, which on a Hub without "Exigir login" is the client view with working buttons. The plan adds "Ver como cliente" beside it. Making "Visualizar" open the staff view too (one safe affordance) is a product change.
- **`/hub/entrar` in production** does nothing until `HUB_APP_LOGIN=on`, and that switch also opens the client app login. Until then the CRM button is the only way in.
- **Email + code for staff** reaches every client's read-only view without the CRM password (already in PR #904's body).

## Not in this plan

- The iOS app (its own PRs).
- Any server change. If the browser work shows the server needs one, it is a separate PR and deploy.
