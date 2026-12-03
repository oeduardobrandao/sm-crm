# Mesaas Hub: the client app for iPhone and iPad (phase 2)

**Date:** 2026-11-27
**Status:** draft for the owner's review. Decisions marked "decided" came from the owner in
conversation; everything marked "my call" is a proposal he can overturn.
**Builds on:** `docs/superpowers/specs/2026-11-23-hub-client-login-design.md` (phase 1, shipped in
#868, hardened in #894).

## Intent and why

Agencies keep asking for an app their clients can install. Phase 1 gave Hub clients an identity
(people per client, email code, `x-hub-session`). Phase 2 uses it: one generic App Store app,
**Mesaas Hub**, where a client's person logs in, opens their Hub and gets push notifications.
Push is the point. Today the only automatic nudge is a batched digest email to one address per
client.

The app must also **feel like an iPhone app**. The owner rejected the web Hub's look for it and
asked for the native iOS idiom the staff app already has (system type, grouped lists, large
titles, a floating tab bar, sheets). That makes the app's own screens the largest part of this
work. Mockups: https://claude.ai/artifact/7CMvHdNXKj65n2dsQ1YudZ (the earlier events table and the
web banner mockup are no longer on that page; sections 6 and 9 here describe them).

## What the owner decided

- A **separate App Store app**, not a client mode inside the staff app.
- It is called **Mesaas Hub**.
- **Every client-facing event pushes** (the list is in "Push events").
- Available on **every plan that has the Hub**. No new plan flag.
- Login is **required in the app** (decided in phase 1).
- A client whose people list is empty: **the client's own email (`clientes.email`) is added
  automatically** (section 1, "The client's own email").
- A report pushes **when its email to the client is sent**, not when it is generated.
- The app has a **native iOS look and feel, like the staff app**, not the web Hub's look. He
  approved the mockups' direction (2026-11-27).
- **Every screen is native in the first release** (2026-11-28): the six sections under Mais are
  rebuilt before submission, not shipped as restyled web pages and rebuilt later.

## Goals

1. A person on any client's people list installs Mesaas Hub, logs in with email + 6-digit code,
   and reaches their Hub with no link. For a client with an empty list, the client's own email
   can log in and becomes the first person.
2. A person whose email is on several clients picks which Hub to open and can switch.
3. Each client-facing event sends a push to every person on that client's list who has the app,
   and a tap opens the item.
4. Each person can turn kinds of push off.
5. Removing a person in the CRM ends their app access and their push on the next request.
6. The staff app, the web Hub link and the digest email keep working exactly as today.
7. Inside the app, every screen a client uses weekly (Início, Aprovações, a post, Postagens,
   Mensagens, the menu, Ajustes) is built with the staff app's phone kit (`@mesaas/ios-kit`) and reads as iOS.

## Non-goals

- Android (nothing here blocks it: `platform` column, provider-neutral sender).
- Universal links. A tapped Hub link keeps opening in Safari. Reason: the digest email goes to
  `clientes.email`, which is not on the list when the agency curated one without it, and that
  person would land in an app they cannot log in to.
- Login with Google or Apple. Email code only, which also keeps Sign in with Apple optional.
- A numeric app badge (see "Badge").
- An in-app notification inbox. A push that was missed is found in the Hub itself.
- Per-person permissions, a plan flag, or changes to who receives client emails.
- Any change to the staff app's binary.
- Any change to how the web Hub looks in a browser. The native screens exist only in app mode.
- The agency's Hub customisation (fonts, surface, radius, card style, the classic and pauta
  looks) inside the app. In the app whitelabel is the agency's **logo and brand colour** (my
  call).
- A theme switch in the app. It follows the phone's light or dark setting (my call).
- The Instagram feed preview (`InstagramGridPreview`: select posts, reorder, reschedule) and the
  select mode of Postagens inside the app in v1. It is a drag-and-drop web modal and not in the
  Postagens row of 3b; the web Hub keeps it (PR 5, flagged to the owner).

## Anti-goals

- A push that reveals a client's data to someone no longer on the list.
- A Hub token inside a push payload or in device logs.
- Staff push slowing down or breaking because client push shares its code path.
- An app-only login path that is weaker than the web one (enumeration, unlimited guesses).

## Constraints found in the code

- `hub-auth` only has `request_code`, `verify_code`, `logout`, and the first two need a
  workspace and token. `hub_login_codes.cliente_id` is `NOT NULL` and the daily cap
  (`_hub_login_capped`) is per (client, email). A login with no link has no client, so it needs
  its own code storage and cap. (Phase 1's note that phase 2 needs no schema change was wrong on
  this point.)
- The Hub router has no route without `/:workspace/hub/:token`; `vercel.json` has no catch-all.
- The browser session is stored per link (`mesaas:hub-session:<token>`). `hub_sessions` itself is
  keyed by email, so one server session already works for every Hub that email is on.
- `apps/hub` has no native detection and loads `@vercel/analytics`.
- The staff app's phone kit is the package **`packages/ios-kit`** (`@mesaas/ios-kit`:
  `GroupedList`, `LargeTitleHeader`, `SegmentedControl`, `BottomSheet`, `ActionSheet`,
  `BottomActionBar`, `FormRow`, `SwipeRow`, `PickerSheet`, `PhoneConfirmSheet`,
  `PhoneFiltersSheet`, ..., with `ios-kit.css`). The CRM and the Admin already alias it;
  `apps/crm/src/components/mobile/*` are one-line re-exports. Two pieces are **not** in the
  package and are CRM-only: `PhoneNavBar` and `PhonePageHeader` (they import CRM layout context
  and default to `/dashboard`), and the tab bar (`MobileNav.tsx`, `.mobile-nav-glass`, whose
  rules and tokens sit under the phone media query on `.app-container`).
- Kit tokens are on the `.phone-kit` class, dark under `[data-theme='dark'] .phone-kit`. Kit
  sheets and menus portal to `<body>`. The Hub's `useTheme` sets `data-theme` on `.hub-root`,
  not on the document root, has no `matchMedia`, reads and writes `localStorage['hub-theme']`,
  and `HubShell` applies the agency's `default_appearance`. So today neither dark mode nor an
  inline colour on the shell would reach a kit sheet.
- In the kit, fills (primary buttons, the on state of a switch, the sender's chat bubble, the
  send button) use `--phone-ink` / `--phone-on-ink`. `--phone-accent` (CRM yellow) is only
  badges, focus rings and bar charts.
- The kit hard-codes a few Portuguese labels ("Fechar", "Cancelar", "Limpar", "Buscar").
- `handleLoginRequired` (`apps/hub/src/queries.ts`) clears the stored session on any Hub call's
  `login_required`.
- `PostDetailDialog.tsx` holds the approve, ajuste, edit-suggestion, media-note and reference
  logic as inline state (about 1,100 lines), not as reusable hooks.
- `HubShell` is the route element: it owns bootstrap, the paused, invalid and inactive screens,
  `HubLogin`, the font loader, `PoweredByMesaas` and the `--hub-*` style.
- `PostagensPage` has no calendar view (the calendar lives on Home). The Material tab in
  Aprovações has no flag: it shows when requests exist.
- The Hub has two looks today (`classic`, `pauta`) plus agency customisation, all resolved in
  `HubShell` by `resolveHubTheme`. `readablePrimary` in `packages/hub-theme` only darkens.
- `MensagensPage` already receives `author_name` per message; the shell already has the two
  badge counts (pending approvals, unread messages).
- Staff push (`push_devices`, `notification_push_prefs`, `claim_notification_pushes`,
  `notification-push-cron`) is tied to `auth.users` and the `notifications` table. Clients are in
  neither. `_shared/apns.ts` is reusable: `createApnsClient(config)` takes the bundle ID.
- The APNs key (`APNS_KEY_ID`, team scoped) can sign for any bundle ID of the team.
- Linha editorial, material requests, briefing questions and reports have **no event row** today;
  `post_status_events` is written best-effort (failures swallowed) and misses a post inserted
  directly in a status. There is no single place to read "something happened for this client".
- Capacitor allows one `capacitor.config.ts` per project and generates
  `ios/App/App/capacitor.config.json` from it.
- `MesaasNativePlugin.swift` hard-codes the Keychain service `br.com.mesaas.app`;
  `MainViewController` paints CRM background colours; `Info.plist` usage strings name CRM features.
- `Permissions-Policy` on Hub routes allows the microphone (briefing audio) and blocks `camera`
  for `getUserMedia`. File inputs (photo library, "Take Photo") do not go through that policy,
  but in a WKWebView they need the plist usage strings.

## Approaches

### Shell

- **A. Separate Capacitor project `apps/mobile-hub` (chosen, my call).** Own
  `capacitor.config.ts` (`appId: br.com.mesaas.hub`, `server.url` = the app entry), own Xcode
  project, icon, splash, plist and entitlements. Nothing in the staff app's project changes, so
  its releases carry no risk from this work. Cost: the native plugin exists twice.
- **B. Second target in `apps/mobile/ios/App.xcodeproj`.** One project, shared Swift files. But
  the Capacitor CLI writes one `capacitor.config.json`, so the second target needs a hand-kept
  config and a build phase that fights `cap sync`, and every edit touches the shipped app's
  project file. Rejected.
- **C. Fully native app.** Rewrites every Hub screen. Rejected: the Hub is whitelabelled web UI
  that ships daily.

The duplicated plugin is a trimmed copy (below). Moving both apps to one local Swift package is a
follow-up, not part of this spec, because it changes the staff app.

### The app's screens

- **A. A second, app-only layout of the Hub, built with the staff app's phone kit (chosen by
  the owner).** The same routes, queries and mutations; different page components and a
  different shell when in app mode. The web Hub is untouched.
- **B. The web Hub as it is, inside the shell.** What this spec assumed before. Rejected by the
  owner: it reads as a website.
- **C. Restyle the web Hub for everyone to look native.** One UI to maintain, but it removes the
  agency customisation agencies pay for and changes a shipped product. Rejected.

How the Hub gets the kit (my call): the Hub adds the same `@mesaas/ios-kit` alias the CRM and
Admin have and imports `ios-kit.css` in the app chunk. The package is not modified in the first
release except for one additive change: optional label props (or a labels provider) so the four
hard-coded Portuguese strings can be passed in English; defaults stay as they are, so the CRM
and Admin render the same. The nav bar and the tab bar are **Hub-local** components
(`HubNavBar`, `HubTabBar`) styled in `hub-app.css`; they copy the staff app's look and do not
reuse CRM class names (`phoneShellCss.test.ts` reviews Hub class names).

### Push pipeline

- **A. A client-side pipeline of its own (chosen, my call):** an outbox table of client events,
  its own device and preference tables, its own claim RPC and its own cron function, reusing
  only `_shared/apns.ts`. Staff push is untouched.
- **B. Extend `notifications` / `push_devices` with a nullable user and a hub identity.** Every
  staff RPC, RLS policy, badge count and the acesso-por-cliente rules would need a second
  branch. Rejected: high risk to a working feature for little reuse.
- **C. No outbox; the cron scans each source table with cursors, like the digest.** Seven
  sources, seven cursors, and no per-event dedupe. Rejected.

### Where login lives

- **A. New actions on `hub-auth` (chosen).** It is already the one `hub-*` function allowed to
  skip `resolveHubAccess` (`hub-access-structural_test.ts`), and it owns codes and sessions.
- **B. A new `hub-app-auth` function.** Would need a second exemption in the structural test and
  duplicates the rate-limit and email code. Rejected.

## Design

### 1. Login without a link (`hub-auth`)

Three new actions. None takes a workspace or token.

| Action | Input | Answer |
| --- | --- | --- |
| `app_request_code` | `email` | Always `{ ok: true }` |
| `app_verify_code` | `email`, `code` | `{ ok: true, session }` or `{ ok: false }` |
| `app_hubs` | `x-hub-session` header | `{ person_email, hubs: [...] }` or 401 `login_required` |

- **Eligibility:** an email may get a code only if it has at least one `hub_client_people` row
  whose client is `ativo` in a workspace with `feature_hub_portal`. An ineligible or unknown
  email gets the same `{ ok: true }` and no email, so the answer never reveals who is on a list.
  An address that qualifies under "The client's own email" below is eligible too, before any row
  exists for it.
- **Codes:** new table `hub_app_login_codes` (same columns as `hub_login_codes` minus
  `cliente_id`), service role only. Same rules as the web: 10 minutes, 5 attempts per code,
  hash + salt, a new code retires the old one.
- **Limits:** 5 requests per hour per email and per IP (`rate_limit_log`, as the web does), and a
  **daily cap of 20 attempts per email** counted in `hub_app_login_codes`, answered exactly like
  a wrong code. Same accepted trade-off as #894: someone who knows an email can lock that
  person's app login, silently, for 24 hours at a time.
- **Email:** the code email is not agency-branded (there is no single agency). Subject and body
  say "Mesaas Hub". Tag `type=hub_app_login_code`, added to `_shared/email-classify.ts`
  (`EMAIL_TYPES`). Language: `pt` unless every workspace the email belongs to is `en`.
- **Session:** `app_verify_code` inserts a normal `hub_sessions` row (90 days). Nothing marks it
  as an app session; it is the same kind of session the web creates.
- **`app_hubs`:** one entry per (workspace, client) the session's email is on:
  `{ cliente_id, client_name, workspace_name, workspace_slug, token, brand_color, logo_url,
  state }`. `state` is `open`, `paused` (`hub_workspace_paused`) or `unavailable` (no active,
  unexpired `client_hub_tokens` row, client not `ativo`, or `feature_hub_portal` off). `token` is
  only present for `open` and `paused`. When a client has several valid tokens, the newest. A bad
  or expired session answers 401 `login_required` and debits `hub-badsession:<ip>`.
- **Session renewal:** nothing new. `hub_session_touch` already pushes `expires_at` to 90 days
  from now, at most once a day, and `hub-bootstrap` calls it. `app_hubs` calls it too, so a
  person who only ever opens the app from a push still renews. An app left unopened for 90 days
  logs out and its devices go with the session.

#### The client's own email (owner's decision; the mechanics are my call)

A client with an empty people list would have nobody able to log in. So the client's own email
is added as the first person, **when that address proves itself by logging in to the app**, not
by a backfill. `clientes.email` is written by the form, the import, the MCP and lead conversion
and it changes; adding at login needs no trigger chasing those writers and creates no rows for
clients who never open the app.

- **Qualifies:** the client is `ativo` in a workspace with `feature_hub_portal`; its
  `hub_client_people` list is **empty**; `lower(btrim(clientes.email))` is one valid address by
  the same regex `hub_people_add` uses (empty, invalid or several addresses in the field do not
  qualify); and that address differs from the client's marker (below).
- **Empty list means "Exigir login" is off** (`no_people` and `last_person` already guarantee
  it), so the web link behaves exactly as before. A client with any person on its list is never
  touched: the agency curated that list.
- **Write path:** a service-role RPC `hub_app_claim_client_email(p_email)`, called by
  `app_verify_code` after the code checks out and by `app_hubs` (so a session that already
  exists picks up a client created later). Per qualifying client it takes the same
  `hub_people:<cliente>` advisory lock as the CRM RPCs, re-checks the rule under the lock,
  inserts the person (`nome` = `clientes.nome` cut to 80, `created_by` null,
  `auto_added = true`), sets the marker and writes `audit_log` (`hub_people.auto_add`, null
  actor, same metadata as `hub_people.add`). Two concurrent logins add one row.
- **Marker, so removal sticks:** new column `hub_client_settings.auto_added_email text`, set to
  the address when it is added. The upsert that sets it never touches `require_login`. If the
  agency removes that person, the list is empty again but the address equals the marker, so it
  is **not** added back (goal 5). If the agency later changes `clientes.email` to a different
  address, that new address qualifies once.
- **New column** `hub_client_people.auto_added boolean not null default false`, returned by
  `hub_people_list`. Once added, the row is an ordinary person: the agency can rename or remove
  it, and can turn "Exigir login" on with it.
- **CRM ("Quem pode entrar", client Hub section):** an auto-added person carries the label
  "Adicionado automaticamente (e-mail do cliente)". With an empty list the section says which
  case applies: "O e-mail do cliente (<email>) pode entrar no app Mesaas Hub. Adicione outras
  pessoas abaixo." when the address qualifies, otherwise "Ninguém pode entrar no app ainda." with
  the add button.
- **Cost the owner accepted:** that address is often a shared mailbox, and whoever reads it can
  now open the client's Hub in the app without the agency adding them.
- The lookup needs an index on the normalised `clientes.email`; the builder picks its form.

### 2. App mode and the app entry

**App mode** is one predicate, `isHubAppMode()` in `apps/hub/src/app/mode.ts`, true when either:

- the page runs in the Capacitor shell (`window.Capacitor?.isNativePlatform()`), or
- the browser tab entered through `/hub/app` (a flag in `sessionStorage`, set only by that route).

The second case exists so the app can be developed, tested and shown to App Review in a
browser. A normal Hub link never sets the flag. Everything below hangs on this one predicate:
the UI variant, the session storage, the `x-hub-app` header, analytics off, and the redirects.
The two cases differ only where a native API is needed (Keychain, push, share sheet, calendar),
which check `isNativePlatform()` themselves.

New route `/hub/app` in `apps/hub/src/router.tsx`, with a `vercel.json` rewrite to
`/hub/index.html` and the same `noindex` + `Permissions-Policy` headers as Hub routes. The
builder confirms the path does not collide with the Hub's static assets under `/hub/`; if it
does, use `/hub-app`. Nothing links to it from the web.

`mode.ts` and the session helpers are tiny and imported statically (`api.ts`, `hubSession.ts`
and `main.tsx` need them). Everything else in app mode (entry screens, shell, native pages, the
kit, `hub-app.css`) lives under `apps/hub/src/app/ui/` and is loaded as lazy chunks, so a normal
Hub link downloads none of it.

Entry screens, kit-built, neutral (ink tint, no agency colour yet):

- **Entrar:** app mark, title, one email field, "Continuar".
- **Código:** six digit boxes, numeric keypad, `autocomplete="one-time-code"`. The sixth digit
  submits; there is no button. "Reenviar código em m:ss", then "Reenviar código".
- **Seus Hubs:** large title, one grouped-list row per entry of `app_hubs` (avatar or logo,
  client name, agency name, chevron). `paused` and `unavailable` rows sit in a second group
  "Indisponível", disabled, with a footer line. **No pending count on the rows in v1**
  (`app_hubs` has no such field; the mockup's badge is struck). With exactly one `open` Hub
  this screen is skipped. A gear button opens Ajustes.
- **Acesso removido:** an email that is on no list any more sees "Seu acesso foi removido" and
  "Sair".

**Staff (from `2026-11-28-hub-staff-access-design.md`, section 6).** A team member signs in with
the same e-mail and code. "Seus Hubs" lists the staff entries under their agency with an "Equipe"
tag, and has a search field when the list has more than eight entries. The Hubs list is the
switcher in staff mode. A staff session never registers a device for a client's notifications
(section 8 of that spec and "As built: PR 2" here).

**Recorded from PR 1 as built (staff spec, section 7).** `hub_app_hubs` checks the pause before
the plan feature, so a person on a paused workspace can still log in and sees that Hub as
`paused`. The `HUB_APP_LOGIN` switch gates the three login actions. `hub_people_remove` sets the
auto-add marker when the removed e-mail is the client's own. A team member's address is never
auto-added as a client's person.

### 3. What app mode changes under the UI

- **One session for the whole app.** In app mode `getHubSession` / `setHubSession` /
  `clearHubSession` ignore the link and use a single value: the Keychain (through the native
  plugin, with an in-memory copy read once at boot) in the shell, one `localStorage` key
  (`mesaas:hub-app-session`) in a browser. The per-link rules of #894 stay as they are outside
  app mode.
- **Login is always required, checked by the server.** In app mode every request to a `hub-*`
  function carries `x-hub-app: 1` (added to the allowed headers in `_shared/cors.ts`).
  `resolveHubAccess` treats a request with that header as if the client had "Exigir login" on:
  no person for this client means `login_required`, whatever the switch says. This is what
  makes goal 5 true for a client whose switch is off. The header is not a security boundary
  (leaving it out gives the open link the agency chose to allow); it makes the app's own
  requests authoritative.
- **What `login_required` does:** in app mode `handleLoginRequired` must **not** clear the
  session (today it does, which with one app-wide session would log the person out of every
  Hub). Instead the shell refetches `app_hubs`. A 401 there means the session is gone: clear it
  and show Entrar. Otherwise only this Hub was lost: go to "Seus Hubs" and keep the session. It
  never shows the per-link web login.
- **Navigation:** only the app origin renders in the web view (Capacitor `allowNavigation`);
  everything else opens outside. In app mode any route that is not `/hub/app` or a Hub the
  session can open redirects to `/hub/app`.
- **Off in app mode:** `@vercel/analytics`, and any cookie or consent banner. The builder greps
  the Hub for other third-party loaders. This keeps the App Store privacy answers at "no
  tracking".
- **Boot order (shell):** the Keychain bridge is asynchronous and `getHubSession` is
  synchronous, so `main.tsx` awaits the Keychain read before mounting the router and before
  `prefetchHubShell` (which today fires first and would go out without a session). A push tap
  that arrives before that, or during a silent-update reload, is kept in `sessionStorage` and
  consumed once the router is up.
- **Downloads in the shell (a known failure of the staff app, designed in from the start).** In
  Capacitor an `<a download>`, a blob URL and a `target="_blank"` file link do nothing, with no
  error, and `navigator.share` with fetched blobs proved unreliable for video. The staff app's
  fix, verified on a real iPhone, is the only path the Hub app uses: the plugin's `shareFiles`
  receives **https URLs and file names**, downloads them natively to a temp folder and opens the
  share sheet (Salvar vídeo, Salvar em Arquivos, AirDrop). No file bytes cross the JS bridge, so
  there is no `shareData`/base64 method. One Hub helper, `app/saveFile.ts`
  (`saveFiles(items: {url, filename}[])`), is the single entry: shell → `shareFiles`; browser at
  `/hub/app` → today's web behaviour. Every download in the app goes through it:

  | Download | Today on the web | In the app |
  | --- | --- | --- |
  | Post media, one or several (`lib/geralDownload.ts`, `PostDownloadButton`, `GeralDownload`) | blob download, zip for several, or `navigator.share` on iOS Safari | `saveFiles` with every media URL, one item each, named by `downloadFileName`; no zip. The caption is not a file: "Copiar legenda" stays its own action. |
  | Report PDF (`Relatorios`, `RelatorioView`) | signed URL in a synthetic `<a download>` | `saveFiles` with the signed URL, named `relatorio-<mês>.pdf` |
  | Brand files (`MarcaPage`) | `<a download target="_blank">` | `saveFiles` with `file_url` and the file's name |
  | Agenda `.ics` (`downloadAgendaIcs`) | blob download | `addCalendarEvent` (no file) |
  | Links inside pages and messages | `target="_blank"` | the plugin's `openUrl` (Safari), never a download |

  Rules: the helper shows progress on the button while the native download runs, a toast on
  failure, and treats a dismissed share sheet as cancelled, not as an error. `Info.plist` carries
  `NSPhotoLibraryAddUsageDescription` (without it "Salvar vídeo" crashes). A structural test
  fails on `.download =`, `download` attributes, `createObjectURL` used for saving and
  `target="_blank"` on file URLs anywhere under `src/app/`. PR 10's device checklist, a release
  gate, saves each of: a photo, a video over 100 MB, a carousel, a report PDF and a brand file
  on a real iPhone and a real iPad, and confirms each lands in Fotos or Arquivos.
- **Needs a real-device check (not verifiable in code):** briefing and ideia audio
  (`getUserMedia` in `packages/ui/AudioRecorder`), attaching photos from a file input, and each
  `_blank` link.

### 3a. The app's look

- **Kit and tokens.** Screens are composed from `@mesaas/ios-kit` plus the Hub-local nav bar and
  tab bar. The app root carries both `hub-root` (so the shared content components listed in section 3b keep
  working) and `phone-kit`. System font, the kit's sizes, radii and colours. No Fraunces, no
  Instrument Sans (the Google Fonts link in `index.html` and the font loader are skipped in app
  mode), no `hub-card` in native screens, and nothing fixed inside a `hub-fade-up` wrapper.
- **Tint = the agency's brand colour, applied to fills.** With a brand colour, the app sets
  `--hub-app-tint` and `--hub-app-on-tint` on `document.documentElement` (so body portals
  inherit them) and `hub-app.css` maps, on `.phone-kit`, `--phone-ink`, `--phone-on-ink`,
  `--phone-accent` and `--phone-on-accent` to them. That tints primary buttons, switches, the
  client's chat bubble, the send button, counts and focus rings in one place. The active tab
  and text links use the tint through `hub-app.css` rules. Before the builder relies on this,
  they grep every `--phone-ink` use in `ios-kit.css` and confirm none is body text; any that is
  gets an explicit override back to the label colour. Light: `readablePrimary(brand)`. Dark: a
  new `readableOnDark(brand)` in `packages/hub-theme` that lightens toward white in 10% steps
  until 4.5:1 against the kit's dark cell colour. No brand colour, or the entry screens: the
  kit's own ink.
- **Agency mark:** the workspace logo (or its initial on the tint) with the agency name, at the
  left of the header bar on tab roots.
- **Light and dark follow the phone.** App mode does not use the Hub's stored preference or the
  agency's `default_appearance`, and shows no toggle. A small app-mode hook reads
  `matchMedia('(prefers-color-scheme: dark)')`, listens for changes, and sets `data-theme` on
  **`document.documentElement`** (so the kit's dark tokens reach portalled sheets) as well as on
  `.hub-root`. It never writes `localStorage['hub-theme']`. Outside app mode `useTheme` is
  unchanged.
- **Looks:** `classic`, `pauta` and the agency's `hub_theme` are ignored in app mode.
- **i18n:** every new string in `pt` and `en` in the Hub catalogs; the kit's four labels are
  passed through the new props.
- **iPad and wide windows:** content in a centred 680px column, tab bar capped at 420px, sheets
  at 680px. The staff app's caps are touch-only CSS on `.app-container`, so `hub-app.css`
  states these caps itself, for any width.
- **Stylesheet:** `apps/hub/src/app/ui/hub-app.css`, imported by the app shell chunk after the
  CRM sheets and `ios-kit.css`. Nothing in it may match outside the app shell root or
  `.phone-kit`. The content mapping of `--hub-*` (section 3b) is set where it beats
  `HubShell`'s own `--hub-*` style (same element, applied after, or `HubShell` skips its style
  in app mode).

### 3b. The app shell and screens

`HubShell` stays the route element and keeps owning bootstrap. In app mode it renders
`HubAppShell` in place of `HubSidebar` + `HubMobileNav` (never rendered there), skips the font
loader and `PoweredByMesaas`, and maps its states to app screens: **paused** is a kit screen
"Portal pausado" with the agency name and "Trocar de Hub"; **invalid or inactive** goes to
"Seus Hubs"; **login required** follows section 3 and never renders `HubLogin`. `HubAppShell`
owns the tab bar, the tint, the theme hook and safe-area padding.

**Tab bar** (floating glass pill, as the staff app's): Início, Aprovações, Postagens, Mensagens,
Mais. Mensagens only with `feature_mensagens`; without it there are four tabs. Badges: pending
approvals and unread messages, from the counts the shell already has. The bar hides on pushed
screens that have their own bottom bar or composer.

**Native in v1** (kit-built page components under `apps/hub/src/app/pages/`, using the existing
queries and mutations; **no new `hub-*` endpoints** for any of them):

| Screen | Route (unchanged) | What it shows |
| --- | --- | --- |
| Início | `/` | Large title "Olá, <primeiro nome>" using the **logged-in person's** first name (app mode always has one), with the client name under it. Group **"Precisa de você"**: posts awaiting approval (count), open material requests, the next shared agenda event if it starts within 48 hours (a client-side filter over what `HomeAgenda`'s query returns); each row only when it has something, from data Home already loads (`pendingCount`, `MaterialBanner`'s query, `HomeAgenda`'s query); the whole group is replaced by "Tudo em dia" when empty. Two tiles: posts this month, approval rate. Group **"Próximas publicações"**: the next five posts (cover, title, date, type, status). Connected accounts under it; a tap opens Desempenho as a pushed native screen (see "Sections under Mais"). |
| Aprovações | `/aprovacoes` | Large title, segmented control Posts / Linha editorial / Material (the existing three tabs, their `?aba=` values and their existing visibility rules: Linha editorial by its feature, Material when requests exist). Posts: one card per post (media, date and network, two lines of caption, "Pedir ajuste" and "Aprovar"). Linha editorial and Material: the existing tab content rebuilt as grouped lists. |
| Post | `/aprovacoes/:postId`, `/postagens/:postId` | A **pushed screen**, not a dialog: nav bar with back and share, swipeable media with page dots, caption (per-platform captions as a segmented control when present), a group with date, network, comments and history as rows that push or open sheets, and a `BottomActionBar` with the two actions when the post awaits the client. "Pedir ajuste" opens a sheet with the existing reason chips and text field. See "Post screen" below for the rest. |
| Postagens | `/postagens` | Large title, the existing filters as a `PhoneFiltersSheet`, the stories rail, a three-column grid; a tap pushes Post. No calendar view in v1 (the web page has none either; Início's "Próximas publicações" covers what is coming). |
| Mensagens | `/mensagens` | Chat bubbles (agency left with the author's name, the client right in the tint), day separators, a composer pinned above the home indicator; the tab bar is hidden here. |
| Mais | `/mais` (new, app mode only) | Grouped list of the remaining sections the workspace has (Agenda, Relatórios, Ideias, Briefing, Marca, Páginas), then "Trocar de Hub" (only with more than one Hub) and "Ajustes". Plain rows: **no values on the right in v1** (the mockup's "Amanhã" and "2 novas perguntas" are struck; nothing loads them today). |
| Ajustes | `/hub/app/ajustes` (its own `vercel.json` rewrite) | Group "Avisos" with one switch per push type group (section 8), footer "Valem só para você, em todos os seus Hubs."; privacy policy; "Excluir meus dados" (shows the privacy address); "Sair" with the email under it. |

**Post screen (my calls).** The logic in `PostDetailDialog` is **extracted into hooks**
(approve, request ajuste, comments, edit suggestion, references, media notes) that both the web
dialog and the app screen use. This edits a shipped web component, so it is a refactor with no
behaviour change, done as its own first commit of PR 4 with the dialog's existing tests passing
untouched. Duplicating about 1,100 lines was the alternative and is rejected. Everything on the
screen is native in the first release: media pager, captions, approve, ajuste, comments,
history, share and download in PR 4; and, in PR 9, the three heavier pieces: pinned media notes
(a full-screen media viewer with pins, a tap on the media opens a sheet to write the note), the
edit-suggestion editor (a pushed screen with the text field and the existing diff shown under
it), and attaching references (a sheet with the photo library, files and link rows). Between
PR 4 and PR 9 those three open the existing web component; nothing is released in between.

**Sections under Mais: all native in the first release (owner's decision).** Agenda,
Relatórios, Ideias, Briefing, Marca, Páginas and Desempenho are rebuilt with the kit before the
app is submitted. No web-styled screen ships. Same routes, same queries, mutations and
endpoints, same feature rules as the web pages; **no new `hub-*` endpoints**. Where a web page
holds its logic inline, the logic is first extracted into a hook that both the web page and the
app screen use, as a no-behaviour-change commit with the page's existing tests passing
untouched (the same rule as the Post screen).

| Section | App screens | Shared logic to extract first |
| --- | --- | --- |
| Agenda (`/agenda`, only with `feature_agenda`) | List: large title, `GroupedList` grouped by day, "Próximos" then a collapsible "Anteriores (n)", "Carregar mais" as the last row. Row: time, title, response badge. A tap pushes **Evento**: date and time, place, description, "Entrar na reunião" when there is a link, a `BottomActionBar` with "Não vou" and "Confirmar"; as on the web, both stay after an answer, the chosen one shown selected and disabled, so the other changes the answer. Nav bar "Mais" opens an `ActionSheet`: "Pedir para remarcar", "Adicionar ao calendário" (shell: `addCalendarEvent`; browser: the `.ics`), "Abrir no Google Agenda", and "Cancelar pedido" when a reschedule is pending. "Pedir para remarcar" is a sheet with the system date and time inputs (no time for all-day events) and the optional message (1,000 characters). `?ocorrencia=` pushes Evento directly. | `useAgendaList` (the merge, sort and past/future split in `AgendaPage`) and `useAgendaActions` (the three mutations wired in `AgendaCard`, the validation in `RemarcarDialog`). `agenda/formatar.ts` is used as is. |
| Briefing (`/briefing`) | Large title. More than one briefing: a `PickerSheet` opened from the nav bar title. Sections as a horizontally scrolling segmented row. Each question is a cell group: the question, a multi-line field with the saving / saved / error label under it, then the audio row (player, transcription status, "Tentar novamente", remove) and "Gravar áudio" when `feature_briefing_audio` is on and recording is supported. | `useBriefingAnswer` out of `QuestionItem` (about 200 lines: 800 ms debounce, abort of the superseded save, flush before audio, server reconciliation, `useUnsavedWork`) and `useBriefingGroups` (tab and section grouping). |
| Relatórios (`/relatorios`, `/relatorios/:month`, `/relatorios/doc/:docId`) | List: `GroupedList` by year; row with month, "Pronto" / "Em preparação", chevron when it can be opened. A tap pushes the **report viewer**: nav bar with the month and a share / "Baixar PDF" button (shell: share sheet; legacy reports only, as today). The report itself is content (see below). | `useReportPdf` (the PDF download duplicated in `Relatorios` and `RelatorioView`, now with an error toast instead of failing silently in the app) and one `formatMonth`. |
| Ideias (`/ideias`) | List: large title, "+" in the nav bar, one cell per idea (title, two lines of description, status badge, "Solicitação" or "Sugestão da agência" tag, thumbnail count). A tap pushes **Ideia**: description, links, image grid (a tap opens the full-screen viewer), audio row, the agency's comment, reactions read-only with names in a sheet. When the idea is the client's and still editable: nav bar "Editar" and, in an `ActionSheet`, "Excluir" with a `PhoneConfirmSheet` (the web page deletes with no confirmation; the app adds one) and errors as toasts (the web page uses `alert`). **Nova ideia / Editar** is a full-height sheet: Tipo as a segmented control, título, descrição, link rows, images (up to 10), audio. | `useIdeiaForm` out of the modal (about 220 lines: pending images and audio, validation, create then audio then images, retry after a partial failure), `useIdeiaImages` and `useIdeiaAudio` out of the card blocks. |
| Marca (`/marca`) | `GroupedList`: logo (a tap opens the full-screen viewer), "Cores" rows with swatch and hex (a tap copies), "Fontes" rows, "Arquivos" rows that download (shell: share sheet). Read-only, as today. | None. |
| Páginas (`/paginas`, `/paginas/:pageId`) | List: `GroupedList` of page titles. A tap pushes the page under the nav bar with its title. The page body is content (see below). | None. |
| Desempenho (pushed from Início's connected accounts) | Platform as a segmented control (Instagram / TikTok, as today), period as a `PickerSheet`, KPI tiles, the existing chart components (`DashboardCharts`) inside kit cells, top posts or videos as a horizontal row, "Reconexão necessária" as a footer note. Uses `hubDashboardQuery` with the same key as Início. | None expected; the builder extracts whatever `DashboardSection` holds inline. |

**Content the app shows but does not redraw (my call).** Four things are documents or media
controls, not app chrome, and are reused as components inside native screens, with system type
and kit colours through the content mapping below:

- the report block document (`packages/report-blocks`, `BlockRenderer`) and the legacy report
  HTML in its sandboxed iframe;
- page bodies (`RichTextTiptap` read-only, `react-markdown` blocks);
- `AudioRecorder` and `AudioPlayer` from `packages/ui`;
- the chart components in Desempenho (`DashboardCharts` and the three chart files it loads).

Redrawing an agency's report or page natively is not possible (they are free-form documents),
and the audio and chart components carry device behaviour worth keeping in one place. They are
the only web-built pieces in the app; everything around them is the kit.

**Hub-local app components (the kit has none of these).** `HubNavBar`, `HubTabBar`, and a
full-screen `HubMediaViewer` (pinch, swipe between items, close) used by Post, Ideias and
Marca. Toasts use the Hub's existing toaster. Everything else named in the tables
(`GroupedList`, `SegmentedControl`, `BottomSheet`, `ActionSheet`, `PickerSheet`,
`PhoneConfirmSheet`, `PhoneFiltersSheet`, `BottomActionBar`, `FormRow`, `ChipRow`) is exported
by `@mesaas/ios-kit` today.

**Content mapping.** Inside the app shell the `--hub-*` variables are mapped to the kit's tokens
(ground, cell, label colours, separators, 16px radius, no card shadow) and the display and body
fonts to the system font, so the four content components above match the screen they sit in.
No page-level `hub-card` layout is rendered in the app.

**Rules for every app screen:**

- A deep link or push tap that opens a pushed screen cold (no history) gets a back button that
  goes to the screen's parent tab (Post → Aprovações or Postagens by route; a Mais section →
  Mais).
- A push for a section the workspace no longer has (Mensagens or Agenda turned off) opens
  Início.
- Any composer or form with unsent text (ajuste, message, briefing answer) calls
  `useUnsavedWork`; uploads are wrapped in `trackUnsavedWork`. Never `useBlocker`.
- Fixed bars and sheets pad with `env(safe-area-inset-*)`.
- Kit patterns only: lists are `GroupedList`, choices are `ActionSheet` or `PickerSheet`,
  confirmations are `PhoneConfirmSheet`. No Radix dropdowns or centred modals in native screens.

**Staff in the app shell (staff spec, section 6).** With `viewer.kind === 'staff'` the shell shows
a read-only banner naming the member. Native screens take the same read-only flag: the existing
`assertCanWrite` refuses a write before it leaves the browser, and actions are hidden or disabled
as each screen is rebuilt. Staff sees no push switches in Ajustes.

### 4. The shell: `apps/mobile-hub`

- Capacitor 8, same plugin versions as `apps/mobile` (push-notifications, splash-screen,
  status-bar, keyboard). `appId` **`br.com.mesaas.hub`** (permanent once submitted), `appName`
  "Mesaas Hub", `server.url` = `${MESAAS_HUB_APP_URL ?? 'https://www.mesaas.com.br'}/hub/app`,
  `allowNavigation` = the host and the apex, `errorPath` = an `offline.html` in pt-BR.
- iOS 16.2 minimum, SPM, team `44NSTUX8J9`, iPhone + iPad, same orientations as the staff app.
- Native plugin `MesaasHubNative`: a trimmed copy of `MesaasNativePlugin.swift` with
  `keychainGet/Set/Remove` (service = the bundle identifier, wiped on first launch after
  install), `deviceInfo` (push environment, app version), `openSettings`, `openUrl`,
  `shareFiles`, `addCalendarEvent`.
- `MainViewController`: registers the plugin, back/forward swipe on, link preview off, neutral
  background: the kit's ground colours (`#f2f2f7` light, `#0a0c0f` dark), so launch does not
  flash.
- `Info.plist`: usage strings written for the Hub (photo library add, camera and photo library
  for attaching references, microphone for briefing audio, calendars), 
  `ITSAppUsesNonExemptEncryption = false`. Entitlement `aps-environment`.
- Own icon and splash. The icon must not look like the staff app's (the designer's call; the
  builder ships a placeholder that is clearly different).
- `README.md` with the sync, archive and upload recipe copied from the staff app's and adjusted.

### 5. Push: data model

All new tables are service-role only (`REVOKE ALL FROM PUBLIC, anon, authenticated`), written
only by the functions below.

**`hub_push_devices`**: `id`, `session_hash` (FK `hub_sessions.token_hash` **ON DELETE
CASCADE**), `email`, `token` (unique), `platform` (`ios` | `android`), `environment` (`sandbox` |
`production`), `app_version`, `created_at`, `last_seen_at`, `disabled_at`.
The cascade covers the end of a **session**: logout, expiry, the orphan cleanup, and removing a
person from their last client (`hub_people_remove` deletes the sessions of an email that is on
no list any more). It does **not** cover removal from one client of several: that person keeps
the session and the device, on purpose, for their other Hubs. Removal from one client is
enforced elsewhere: push recipients are resolved from `hub_client_people` at send time (section
7), `app_hubs` stops listing the Hub, and the server gate in section 3 refuses its requests.

**`hub_push_prefs`**: `email`, `type`, `enabled`, `updated_at`, PK `(email, type)`. Overrides
only: no row means on. Per person across all their Hubs (my call; per-Hub switches are more
screens for little gain). `type = '__all__'` pauses everything.

**`hub_client_events`** (the outbox): `id`, `conta_id`, `cliente_id` (FK `clientes` ON DELETE
CASCADE), `type`, `ref_id` (text), `dedupe_key` (unique), `payload` (jsonb: only what the push
text needs, such as a post title), `created_at`, `pushed_at`. Index on `created_at` where
`pushed_at is null`. Retention: the push migration recreates `hub_login_cleanup()` (the hourly
`hub-login-cleanup` job) with one more statement, `DELETE FROM hub_client_events WHERE
created_at < now() - interval '7 days'`. Nothing reads an event after its 15-minute claim window,
so the delete has no ordering concern; if the job is ever unscheduled the table only grows.

Because it is a new child of `clientes`, it goes into `CLIENTE_CASCADE_CHILDREN`
(`data-import`), gets its exemption comment in `99_acesso_por_cliente_drift.sql` (service-role
only, no policy), and `hub_push_devices` / `hub_push_prefs` go into the unscoped-tables list in
`20261208000001_admin_delete_workspace.sql`'s successor.

### 6. Push events

Writers are database triggers (or the named RPC), never application code, so the CRM, the MCP
and imports all produce events. Every writer is wrapped so that a failure to insert the event
never fails the business write (same stance as `record_post_status_event`).

| Type | Fires when | Written by | Opens |
| --- | --- | --- | --- |
| `post_approval` | a post's status changes to `enviado_cliente` | trigger on `workflow_posts`, `AFTER UPDATE OF status`, only when the status really changed | `aprovacoes/:postId` |
| `post_published` | a real publication (not a manual mark, see "As built: PR 2") changes a post's status to `postado` and `published_at` is null or within the last 24 hours | same trigger | `postagens/:postId` |
| `linha_sent` | a linha editorial is sent (`linha_editorial_enviar`) | trigger on `linhas_editoriais` when `rodada` increases | `aprovacoes?aba=linha` |
| `message` | the agency writes to the client: a `mensagens` row or a `post_approvals` comment with `is_workspace_user = true`, or a `post_media_note_replies` row with `author_kind = 'team'` on a note with `visibility = 'client'` (the three things the Hub's unread counter counts) | insert triggers on those three tables | `mensagens`, or the post |
| `material_request` | a material request is opened (insert) or reopened (update of `opened_at`), status `aberto` | insert-or-update trigger on `post_material_requests` | `aprovacoes?aba=material&pedido=:postId` |
| `briefing_question` | new briefing questions are added | insert trigger on `hub_briefing_questions` | `briefing` |
| `agenda_event` | a shared event is created, changed, cancelled, or a reschedule is answered | inside `agenda_cliente_enfileirar`, only on the client branch (`p_cliente` not null; the guest branch writes nothing) | `agenda?ocorrencia=:id` (the earliest occurrence of the call) |
| `agenda_reminder` | a shared occurrence starts in 24 hours | the cron (below), deduped by occurrence + start | `agenda?ocorrencia=:id` |
| `report_ready` | the report's email to the client is sent (the automatic one from `report-worker` or the manual "enviar" in `instagram-analytics`) | trigger on `analytics_reports`, `AFTER UPDATE OF last_emailed_at`, when the value changes to non-null **and `auth.uid()` is null** | `relatorios/:month` |

Notes:

- **Inserts never push (my call).** The post trigger fires on status updates only. A post
  inserted straight into `enviado_cliente` or `postado` (the data import does this for history)
  produces no event, which matches `post_status_events` and the digest today. The 24-hour guard
  on `published_at` covers a manual status change on an old post.
- **A re-send pushes again.** `enviado_cliente → correcao → enviado_cliente` is a new request to
  the client. So `dedupe_key` carries the moment, not just the status:
  `<type>:<ref_id>:<transition timestamp>` for posts, `linha:<id>:<rodada>`,
  `material:<post_id>:<opened_at>`, `msg:<table>:<row id>`, `briefing:<row id>`,
  `agenda:<evento_id>:<timestamp>`. The key only guards against the same write firing twice.
- **A message about a post the client cannot see does not push.** `hub-posts` hides approvals
  and notes of posts that were never sent to the client. The claim applies the same rule to
  `message` events that point at a post: the post's status is client-visible, or it has a past
  `enviado_cliente` row in `post_status_events`. (The rule is always true for `post_approval`
  and `post_published`, so those need no check.)
- **An agency comment on a linha editorial does not push in v1.** It is not in the Hub's unread
  counter either. My call.
- **Agenda reminder, a correction:** earlier in the conversation I said reminders would follow the
  event's existing reminder time. No such thing exists for clients (`agenda_lembretes` is staff
  only; clients only get the digest). So: one push 24 hours before a shared occurrence. My call.
  It has its own query and does **not** reuse `agenda_cliente_lembretes_pendentes` (that one is
  the digest's: a 1 to 48 hour window, unanswered only, with its own `lembrado_inicio` marker)
  and never reads or writes the email's marker. The rule:
  - Candidates: occurrences of events that are `compartilhado_cliente`, have a `cliente_id`, are
    not `privado` and not cancelled, whose start is between now + 23h and now + 24h.
  - Answered or not does not matter: it is a reminder that the meeting happens, not a request to
    answer.
  - The marker is the outbox itself: `dedupe_key = agenda_reminder:<ocorrencia_id>:<start>`. A
    rescheduled occurrence has a new start, so it gets a new reminder; a repeat run is a no-op.
  - An occurrence created or moved to less than 23 hours ahead gets no reminder (the
    `agenda_event` push already told them). A cancelled one drops out of the candidates.
- **Reports push at email send (owner's decision).** Both send sites stamp
  `analytics_reports.last_emailed_at` only after Resend accepts the email, so that column is the
  signal. `dedupe_key = report:<id>:<last_emailed_at>`, so sending the same report again pushes
  again. `authenticated` holds a column grant on `last_emailed_at`, hence the `auth.uid() is
  null` condition: only the two service-role senders can cause a push, never a direct PATCH from
  the CRM. Consequences: an agency or client with report emails off, or a client with no
  `clientes.email`, never gets a report push; and **block reports (`report_documents`) are never
  emailed today, so they never push in v1.** They stay visible in the Hub as today.
- The digest email is unchanged and still goes to `clientes.email`.

### 7. Push: sending

New edge function **`hub-push-cron`** (`x-cron-secret`, deployed with `--no-verify-jwt`), run by
pg_cron every minute. It is separate from `notification-push-cron` so a bug here cannot touch
staff push.

One run:

1. Insert due `agenda_reminder` events with the query defined in section 6 (the unique
   `dedupe_key` makes repeats no-ops).
2. `claim_hub_client_pushes(p_after, p_limit)` stamps `pushed_at` on events from the last 15
   minutes that are at least **30 seconds old**, 90 seconds for `agenda_event`
   (`FOR UPDATE SKIP LOCKED`). The settle delay lets a burst written row by row (briefing
   questions, a multi-select send) land in one run, and lets agenda edits settle the way the
   email queue's 60-second merge does. It returns the events **with recipients resolved now**:
   `hub_client_people` of the event's client → active `hub_push_devices` with the same email →
   minus `hub_push_prefs` opt-outs. An event with no recipient is still stamped.
3. Gates applied in the claim: client `ativo`; `feature_hub_portal`; the feature behind the type
   (`feature_mensagens`, `feature_agenda`, `feature_linha_editorial`,
   `feature_analytics_reports` for `report_ready`); not `hub_workspace_paused`. The email
   switches (`send_client_event_emails`, `send_event_email`, unsubscribe) do **not** gate push:
   they are the agency's and the mailbox owner's choices about email, and push has its own
   per-person switches. The one exception is `report_ready`, which by the owner's decision only
   exists when the report email was sent, so `send_report_email` gates it at the source.
4. **Bursts collapse.** Per device, events of the same client and type in one run become one
   push: one event gives the specific text ("Novo post para aprovar: <título>"), two or more give
   a count ("3 posts aguardando sua aprovação") and open the list. Sending 12 posts at once is
   one push, not 12. For `agenda_event`, several changes to the same event in one run send only
   the last one, and an event created and cancelled in the same run sends nothing.
5. Send through `createApnsClient` with the Hub bundle ID. Devices answering unregistered get
   `disabled_at`. Past the deadline, unreached events are released, as the staff cron does.

Payload: `aps.alert` = title (the client's name, so a person on several Hubs can tell them
apart), body (text by type, in the workspace's language via `_shared/i18n`), `thread-id` =
client; custom data `{ cliente_id, path, event_id }`. **No token, slug or session.**

**Secrets:** new `APNS_HUB_BUNDLE_ID` (`br.com.mesaas.hub`); it reuses `APNS_KEY_ID`,
`APNS_TEAM_ID`, `APNS_PRIVATE_KEY`. Without all four the function claims nothing and answers
`skipped`, so it can be deployed and scheduled before the app exists.

**Badge:** none in v1 (my call). The Hub's unread count is per client
(`mensagens_last_seen`), not per person, so any number would be wrong for someone. The app
clears delivered notifications when opened.

### 8. Push in the app

- **Registration:** two more `hub-auth` actions, both needing `x-hub-session`:
  `register_device` (`token`, `platform`, `environment`, `app_version`; upsert by token, moving
  it to the current session) and `unregister_device` (`token`). Plus `get_push_prefs` /
  `set_push_pref` for the Ajustes screen.
- **Permission:** a pre-prompt sheet after the first successful login ("Receba um aviso quando
  houver algo para aprovar"), "Agora não" snoozes 7 days, then the system dialog. Same pattern as
  the staff app.
- **Re-sync:** on every app start with a session, re-register the stored token.
- **Tap:** read `cliente_id` and `path`, find the Hub in the cached `app_hubs` list (refetch once
  if missing), navigate to `/:workspace/hub/:token/<path>`. If the Hub is not in the list (person
  removed since), go to "Seus Hubs". `path` is accepted only if it is a relative Hub path.
- **Logout:** `unregister_device`, then `logout`, then clear the Keychain.

### 9. A banner on the web Hub

For a logged-in person on an iPhone or iPad browser, a small dismissible "Baixe o app Mesaas
Hub" banner with the App Store link. Dismissal is remembered in localStorage. It is driven by one
constant (the App Store URL); empty means no banner, so it ships dark until the app is approved.

### 10. App Review

- A reviewer cannot receive an emailed code. Secrets `HUB_APP_REVIEW_EMAIL` and
  `HUB_APP_REVIEW_CODE` (both optional; unset disables the path): for that one email,
  `app_request_code` sends nothing and stores the fixed code. The email is a person only on a
  demo client in the "Apple Test" workspace. The daily cap still applies.
- `apps/mobile-hub/APP_STORE.md`: listing copy in pt-BR (no prices, no plans), privacy labels,
  review notes in English explaining that accounts are created by the agency (so there is no
  sign-up and why), what push is for, and that the app is a companion to a service the user's
  agency provides. Tracking: No.
- Guideline 4.2 risk (an app that is "just a website"): the answer is a native-idiom UI, login,
  push, share sheet and calendar. Lower than before, still not guaranteed.

## Delivery order

The app's screens are now most of the work. Eleven PRs, each testable alone. **Nothing is
submitted to Apple before PR 9 merges**: between PR 3 and PR 9 the sections not yet rebuilt
show the web page under the app's nav bar with the content mapping, which is scaffolding for
development and review at `/hub/app`, never a release.

1. **Login backend.** Migration (codes table, `auto_added`, `auto_added_email`,
   `hub_app_claim_client_email`, `hub_people_list` returning `auto_added`), `hub-auth` actions,
   the `x-hub-app` gate in `resolveHubAccess` and CORS, and the CRM label and empty-list notice
   in "Quem pode entrar". Because `_shared/cors.ts` and `_shared/hub-token.ts` change,
   `hub-auth` and all 18 `hub-*` functions are redeployed before the merge.
2. **Push backend.** Migration (devices, prefs, outbox, triggers, claim RPC), `hub-push-cron`,
   device and prefs actions, then the cron-schedule migration after the function is deployed.
3. **App foundation.** App mode, the `@mesaas/ios-kit` alias and label props, `hub-app.css`, tint
   and dark rules, `/hub/app` with Entrar, Código, Seus Hubs, Acesso removido, the app-wide
   session, `HubAppShell` with the tab bar, Mais and Ajustes, and the content mapping. After
   this PR the whole app works in a browser at `/hub/app`.
4. **Native Início, Aprovações (Posts segment) and Post** (Post without the three heavier pieces).
4b. **Native Linha editorial and Material segments of Aprovações.** Until then they render the
   web `LinhaEditorialTab` and `MaterialTab` inside the native page. Must land before PR 9's
   "no web layout reachable" assertion. Built (see "As built: PR 4b"); the material request
   dialog (`MaterialRequestDialog`) stays the web one until PR 9.
5. **Native Postagens and Mensagens.** Built (see "As built: PR 5"); the Instagram feed
   preview and select mode stay web only (see Non-goals).
6. **Native Agenda, Marca and Páginas.** Built (see "As built: PR 6").
7. **Native Briefing and Relatórios.** Built (see "As built: PR 7").
8. **Native Ideias.** Built (see "As built: PR 8").
9. **Native Desempenho, the rest of Post** (media notes, edit-suggestion editor,
   references) **and the material request dialog** (`MaterialRequestDialog`, opened from the
   Material segment). After this PR no web page layout is reachable in app mode; a test asserts
   it.
10. **The shell.** `apps/mobile-hub`, Keychain session, push registration and tap handling,
    share sheet and calendar, end to end on a device. It depends only on PR 3, so it can be
    built in parallel with PRs 4 to 9 and used for device checks along the way.
11. **Submission.** Review path, `APP_STORE.md`, screenshots, the web banner switched on after
    approval. Only after PRs 1 to 10.

Deploy rules that apply: migrations and functions before the merge; `hub-auth` and
`hub-push-cron` with `--no-verify-jwt`; the pg_cron migration only after `hub-push-cron` is
deployed; `resend-webhook` and `platform-admin` redeployed for the new email type; `data-import`
for the cascade list; a `CLAUDE.md` gotcha entry per PR. PRs 3 to 9 are frontend only.

## Test focus

- Unknown, ineligible and capped emails get byte-identical answers from `app_request_code`.
- The app cap and the web cap are independent and each holds under concurrent verifies.
- A person removed from client A but still on client B: keeps the session, stops getting A's
  push at once, A disappears from `app_hubs`.
- Client email auto-add: an empty list plus the client's address adds one person, also under two
  concurrent verifies; a non-empty list is never touched; an auto-added person the agency
  removed is not added back on the next login or `app_hubs`; a changed `clientes.email`
  qualifies once; an invalid or multi-address field never qualifies; `require_login` is
  untouched by the marker upsert; the qualifying address and an unknown one get byte-identical
  answers from `app_request_code`.
- A report push fires on both send paths, fires again on a re-send, and does not fire when an
  `authenticated` user writes `last_emailed_at` directly.
- Deleting a session (logout, removal, cleanup) deletes its devices.
- A burst of N status changes produces one push per device.
- A paused workspace, an inactive client and a feature turned off produce no push.
- The payload never contains a token.
- In app mode a `login_required` from any Hub call lands on `/hub/app`, never on the per-link
  web login.
- App mode: a normal Hub link (`/:workspace/hub/:token`) never reports app mode, never sends
  `x-hub-app`, renders the existing shell, and the built Hub entry does not statically import
  anything under `src/app/ui/` or `@mesaas/ios-kit` (a build-graph test, like
  `cssSplitBoundary`).
- In app mode a `login_required` on one Hub keeps the session when `app_hubs` still answers.
- Dark mode reaches a kit sheet portalled to `<body>`; the Hub's stored theme key is never
  written in app mode.
- The `PostDetailDialog` hook extraction leaves the dialog's existing tests passing unmodified;
  the same holds for the Agenda, Briefing, Relatórios and Ideias extractions and their pages'
  tests.
- After PR 9, every Hub route rendered in app mode mounts a component under `src/app/pages/`
  (no web page component), asserted per route.
- Briefing in the app: typing then leaving the screen within 800 ms still saves; recording an
  audio flushes the pending text first; a failed save shows the error label and keeps the text.
- Ideias in the app: a create whose image upload fails keeps the idea and offers the retry;
  delete asks for confirmation; an idea that is not the client's has no edit or delete.
- Agenda in the app: an all-day event's reschedule sheet has no time field; a past suggestion
  is refused as on the web; `?ocorrencia=` for an event outside the loaded pages still opens it.
- Relatórios in the app: a report "Em preparação" cannot be opened; a failed PDF download shows
  a toast.
- App mode never renders `HubSidebar`, `HubMobileNav` or the theme toggle; the per-link login
  screen is unreachable.
- Tint: a light brand colour, a dark one and none all give 4.5:1 text on the tint, in light and
  dark; the tint reaches a sheet portalled to `<body>`.
- Tab bar: four tabs without `feature_mensagens`; badges match the existing counts.
- A cold deep link to a post has a working back target; a push for a disabled section opens
  Início.
- The CRM and Admin kit parity tests pass with the additive label props.
- The web Hub's existing test suite passes unchanged (no shared component changed its output
  outside app mode).
- Structural: `hub-access-structural_test.ts` still passes (new actions live in `hub-auth`), the
  acesso-por-cliente drift suite passes with the new tables.

## Open questions for the owner

None. (Question 0, how much is native on day one, was answered: everything, before the first
release.)

## Left to the builder

- Exact SQL, RPC and trigger names beyond those given; i18n keys and the en strings.
- The visual details of every app screen within the approved mockups and the kit's patterns.
- The exact CSS of `HubNavBar` and `HubTabBar`, as long as they look like the staff app's.
- Label props or a labels provider for the kit's four strings; the exact content variable
  mapping; the hook boundaries inside the `PostDetailDialog` and section extractions.
- Whether `/hub/app` or `/hub-app` (static-asset collision check).
- Any Hub download path missing from the table in section 3 (re-grep before PR 10).

## As built: PR 2 (push backend)

Where the code differs from sections 5 to 8. Plan: `docs/superpowers/plans/2026-11-28-hub-app-pr2-push-backend.md`.

Plan rulings:

1. `hub-push-cron` is a cron, not a Hub endpoint: it joins `NO_ACCESS_CALL` in `hub-access-structural_test.ts` and is skipped by the line-159 exclusion, not added to `SHAPES`.
2. Workspace delete needs no list change: `hub_client_events` is picked up by the catalog scan; devices go with their session; `hub_login_cleanup` also deletes `hub_push_prefs` rows whose e-mail is on no people list.
3. `report_ready` needs no sender change: both senders update through a service-role client, so `auth.uid()` is null.
4. `material_request`: the reopen paths set `opened_at = now()`, so the trigger on `opened_at` is correct as specced.
5. The claim also requires `workspaces.hub_enabled` and an active `client_hub_tokens` row (the `hub_app_hubs` "open" conditions).
6. `register_device` and `set_push_pref` on a `staff_only` session answer 403 `staff_read_only` (no-op rate limiter); `get_push_prefs` and `unregister_device` are allowed.
7. A message that points at a post opens `postagens/<postId>`; otherwise `mensagens`.
8. Gate-failed and recipient-less events are stamped and never requeued.
9. Android devices can register but are never claimed (`platform = 'ios'`) until an FCM sender exists.
10. Stale events are dropped at claim: `post_approval` needs the post still `enviado_cliente`, `material_request` the request still `aberto`, `linha_sent` the linha still `enviada`; a deleted source row fails the gate.
11. All-day reminders use `inicio + 9 hours` as the reference (morning, not midnight); the dedupe key still uses `inicio`.
12. Agenda e-mail switches (`send_event_email`, empty e-mail, unsubscribe) apply where the e-mail queue is read, so the push event written inside `agenda_cliente_enfileirar` is independent of them.
13. `data-import` writes none of the trigger tables except `workflow_posts`, by INSERT only, so imports produce no events.

Ledger rulings (decided during the build):

- Local apply of the shared migration was per section (CREATE TABLE is not re-runnable); a from-scratch reset is the final gate.
- The reminder dedupe key uses the epoch of `inicio`, not its text form, so it is timezone independent (opaque key, no consumer).
- Added index `agenda_ocorrencias_inicio_ativas_idx` on `(inicio) WHERE NOT cancelada` plus a 14h to 24h prefilter for the every-minute reminder query; cost is a brief write lock at migration time (not CONCURRENTLY).
- `post_published` also has a still-current gate (same client, still `postado`), and a message event requires its post to belong to the event's client.
- Owner decision (2026-11-30): `post_published` fires only for a real publication. The trigger requires `app.event_source` to be set, which `record_post_status_change` does and every publish RPC goes through; marking a post as `postado` by hand in the CRM (a direct UPDATE) writes no event, so marking a backlog does not push "N posts publicados". The source must be `system` or `workspace_user` (`client`, the Hub approval, never publishes). Known gap: the defensive story fallback in `instagram-publish-cron` (no media id, marked impossible there) writes `postado` with a direct UPDATE and pushes nothing, as would any future publish path that skips `record_post_status_change`.
- The claim also requires `workspaces.slug IS NOT NULL`, like `hub_app_hubs`.
- Settle windows: 30 s, 90 s for `agenda_event`; events older than 15 minutes are never sent.
- Task 6 ran in parallel with the Task 4 review and Task 5 (disjoint files).
- Agenda push bodies carry the event title ("Novo compromisso: <título>", and the same for the other agenda tipos and the reminder); only a blank or missing title falls back to the generic body. Past the soft deadline the cron releases only events no device was reached for.

Fix wave (after the whole-branch review):

- `workflow_posts_zz9_hub_event` fires on `UPDATE OF status, custom_status_id`: a custom-status pick in the CRM sends only `custom_status_id` and the BEFORE trigger `reconcile_post_custom_status` rewrites `status`, which a column-specific trigger on `status` alone never sees. A custom status that behaves as `enviado_cliente` now pushes `post_approval`.
- `claim_hub_client_pushes` returns one row per event with `devices` (a JSON array of `{token, environment}`, distinct tokens) instead of one row per (event, device), so a large answer cannot hit the PostgREST row cap after the events are stamped. Events with no device still return no row; the cron flattens the array and skips a malformed entry.
- The claim joins a device's session on the e-mail as well as the hash (`s.email = d.email`), and the `post_approval` and `material_request` still-current gates also require the post to belong to the event's client.
- `agenda_cliente_enfileirar`'s push block names the earliest active occurrence (`estado = 'ativa'`) unless the effective type is `cancelamento`, falling back to any entry when none is active.

## As built: PR 3 (app foundation, frontend only)

Where the code differs from sections 2, 3, 3a and 3b. Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr3-foundation.md`. No migration, no function, no backend change: merge is the deploy, rollback is the frontend. Precondition for use in production: the secret `HUB_APP_LOGIN=on`. Pre-merge check: the `hub-*` functions in production must carry the PR 1 `_shared/cors.ts` (header `x-hub-app` allowed), or the preflight of every app-mode call fails as a network error.

Rulings (the spec predates staff access S2 and the recon):

1. **Frontend only.** `resolveHubAccess` already accepts a staff session under `x-hub-app`, and `hub-auth` never reads the header. `x-hub-app: 1` goes on a request exactly when the function is `hub-*` and not `hub-auth`; a non-hub function (`agenda-convite`) never gets it, because its CORS bundle may predate PR 1 and would fail the preflight. `hubHeaders()` adds it in app mode, so `services/postReferences.ts` carries it with no edit; the `hub-auth` path strips it. The other direct `fetch` sites (`services/ideiaMedia.ts` presigned uploads, `lib/geralDownload.ts` media URLs) send no Hub headers and are unchanged.
2. **App session.** Browser: `localStorage['mesaas:hub-app-session']`, a plain token string, separate from `mesaas:hub-account-session` and the per-link keys, which app mode ignores (a CRM "Ver como cliente" record never leaks into app mode). The store has an async `loadAppSession()` and sync `getAppSession()` / `setAppSession()` / `clearAppSession()` over an in-memory copy, so PR 10 swaps only the backing store for the Keychain.
3. **Every session reader has an app-mode rule.** `resolveSentSession()` returns `{ token, from: 'app' }` or `null`; `fetchBootstrap` skips the `account-crm` check; `fetchAccountHubs` sends the app session; `handleLoginRequired` delegates to the app handler first; `/hub/entrar` redirects to `/hub/app`.
4. **`login_required` in app mode** never clears the session by itself. `handleAppLoginRequired` refetches `app_hubs`: a 401 clears the session and goes to Entrar; any other answer (including a failed refetch) keeps the session and goes to "Seus Hubs". A stale answer is ignored. Navigation goes through a registered navigator (`setAppNavigator`), because `queries.ts` cannot import the router. Bootstrap is cached forever, so the handler removes every `['hub-bootstrap']` query before navigating; a successful login clears the whole query cache.
5. **App mode is not just "native".** `isHubAppNative()` requires `isNativePlatform()` and the Capacitor plugin `MesaasHubNative` (in `Plugins` or `PluginHeaders`), because the staff app shares the origin and can load a Hub link. PR 10 must register the plugin under that exact name. The browser case is the `sessionStorage` flag set by `appBoot.ts` for `/hub/app` and `/hub/app/*`. This refines section 2, which names only `isNativePlatform()`. The flag is per tab and sticky until the tab closes, so a normal Hub link loaded in a tab that already visited `/hub/app` also runs in app mode (login required). `window.open` clones `sessionStorage`, so the CRM's `openHubAsStaff` removes the flag from the tab it opens (`HUB_APP_MODE_FLAG_KEY` in `apps/crm/src/lib/hubStaffSession.ts`, pinned by a test on both sides); the flag is never cleared at boot. With storage blocked, an in-memory `entered` flag keeps app mode on until the page reloads.
6. **Kit labels.** Strings with no override before this PR ("Fechar", "Expandir" / "Recolher", "Limpar", "Ver N", "N selecionados") come from one additive `KitLabelsProvider` in `@mesaas/ios-kit` (React context, flows through portals; Portuguese defaults unchanged). "Cancelar", "Buscar", "Nenhum resultado" and "Filtros" already had props; the Hub passes them.
7. **Tint and dark are keyed on `<html>`.** The kit's dark tokens are `[data-theme='dark'] .phone-kit` and sheets portal to `<body>`, so `hub-app.css` writes `html[data-hub-app] .phone-kit` and `html[data-hub-app][data-theme='dark'] .phone-kit`, with the tint in `--hub-app-tint` / `--hub-app-on-tint`. `data-hub-app` and `data-theme` are set once at boot by `installAppAppearance()` (called from `main.tsx`, which also follows `matchMedia` for the tab's lifetime); only the tint is per Hub. Every rule in `hub-app.css` starts with `html[data-hub-app]` (a test enforces it), and class names are prefixed `hub-app-`.
8. **`HubShell` is split.** `HubShellWeb` is the previous body, unchanged; `HubShellApp` loads the lazy `HubAppShell` behind an `AppChunkBoundary` (a failed chunk gets a retry screen), retries once on a `login_required` that was a stale answer, and drops the bootstrap query when leaving to the entry so a reopened Hub never replays a cached paused, invalid or failed answer. It skips its own `--hub-*` `<style>`; `hub-app.css` maps the content variables on `html[data-hub-app] .hub-root`.
9. **Scaffolding until PR 9.** Sections not yet rebuilt render the existing web page inside `HubAppShell`. Tab roots show a header bar with the agency mark; non-tab routes show `HubNavBar` with a back button to the parent and the section title. The tab bar is always visible (the hide rules in 3b arrive with the native screens). Tabs are Início, Aprovações, Postagens, Mensagens (only with `feature_mensagens`) and Mais; the active tab comes from the route model, so Agenda belongs to Mais.
10. **"Seus Hubs" auto-skip** (exactly one `open` Hub) runs once per app start (an in-memory flag) and never when the entry was reached from inside a Hub (router state `{ fromHub: true }`), so a lost Hub cannot loop.
11. **Ajustes groups** (the spec names "type groups" without listing them). A group switch is on when none of its types is turned off; toggling sets each type of the group.

    | Row | Types |
    | --- | --- |
    | Aprovações | `post_approval`, `linha_sent`, `material_request` |
    | Publicações | `post_published` |
    | Mensagens | `message` |
    | Briefing | `briefing_question` |
    | Agenda | `agenda_event`, `agenda_reminder` |
    | Relatórios | `report_ready` |

    The first row, "Pausar todos os avisos" (`__all__`), pauses everything and disables the six rows. A team member with no `client` entry in `app_hubs` sees a footer saying the team receives no client notices, and no switches. This is a UI choice: the server would accept the call for an e-mail + code session (its 403 is only for `staff_only` sessions, which the app never holds), but the claim never sends a client push to someone who is not a listed person, so the switches would do nothing.
12. **Google Fonts.** The `<link>` in `index.html` is static, so `main.tsx` removes it and its preconnects at boot in app mode; the request may already be in flight on the first load. `@vercel/analytics` is not mounted in app mode.
13. **Staff in the app** (staff spec section 6, folded into sections 2 and 3b above). "Seus Hubs" groups by agency, tags staff entries "Equipe" and searches above eight entries. With `viewer.kind === 'staff'` the shell shows a read-only banner; `assertCanWrite` and `useReadOnly` cover writes.
14. **Routes.** `/hub/app` (entry), `/hub/app/ajustes` and the Hub child `mais`, all lazy, with `vercel.json` rewrites (and `noindex` plus `Permissions-Policy`) for the first two; the paths do not collide with `/:workspace/hub/:token`, which needs the literal `hub` as its second segment. Outside app mode `mais` redirects to the Hub home, and an unknown route in app mode redirects to `/hub/app`. Ajustes is opened with router state `{ back: <path> }` (the Mais row passes the Hub's `mais` path, the Seus Hubs gear passes `/hub/app`); its back button goes there, and to `/hub/app` on a cold load.

Guards: `apps/hub/src/__tests__/appChunkBoundary.test.ts` walks static imports from `main.tsx` and fails if the Hub entry reaches `src/app/ui/`, `src/app/pages/` or `packages/ios-kit/`. `apps/hub/src/app/__tests__/appModeChrome.test.tsx` renders each child route of the Hub in app mode and asserts a tab bar and none of the web chrome, and that a normal link keeps the web chrome and sends no `x-hub-app`.

Not built here (later PRs): the Capacitor project and its Keychain-backed session, device push registration, the native screens of each tab, `saveFiles` and the other native bridges, hiding the tab bar on pushed screens.

Where the code departs from this spec: section 3 describes `main.tsx` awaiting a Keychain read; in a browser the same `await loadAppSession()` reads `localStorage` before the router mounts, and only the native store is a bridge call. The entry shows Entrar, Código, Seus Hubs and the "Acesso removido" state, as specified.

## As built: PR 4 (native Início, Aprovações and Post)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr4-inicio-aprovacoes-post.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key. Merge is the deploy, rollback is the frontend. Owner decision (2026-11-30): the native Linha editorial and Material segments leave this PR and become PR 4b (see Delivery order); until then they work in the app with the web layout.

Rulings as built:

1. **Scope.** Native: Início, Aprovações with the Posts segment, the Post screen. The Linha editorial and Material segments render the existing `LinhaEditorialTab` and `MaterialTab` (lazy, content mapping) under the native segmented control. `LinhaCard` holds its mutations inline, so 4b starts with an extract-first step.
2. **Post owns both post routes in app mode.** `aprovacoes/:postId?` and `postagens/:postId?` resolve in `router.tsx`, inside `lazy`, to the wrappers `AprovacoesRoute` and `PostagensRoute`. They branch on whether a `postId` is present, not on whether it is numeric: any second segment opens `PostAppPage({ parent })`, which shows "Post indisponível" with a link to the parent tab for a bad or unknown id. Without a `postId`, Aprovações shows `AprovacoesAppPage`; Postagens showed the web `PostagensPage` (lazy, in `Suspense`) until PR 5, which replaced it with the native `PostagensAppPage`, imported statically (see "As built: PR 5"). The post comes from `hubPostsQuery(token)`, else `hubPostQuery(token, id)`, both guarded by `isPostClientVisible`.
   - **The post drops out.** When a background refetch drops the post from the list, the last post shown stays on screen while the single-post query runs. If that query also says it is gone, the screen shows "Post indisponível", unless a sheet is open or text is unsent; then the body stays until the user leaves.
   - **Load failures.** A failure other than a 404 shows "Não foi possível carregar o post." with "Tentar novamente". A 404 or a non-numeric id shows "Post indisponível".
3. **Chrome context.** `HubAppShell` provides `AppChromeProvider`; a page calls `useAppChrome({ title?, trailing?, hideTabBar? })`. Pages read a stable setter, so a chrome update re-renders the shell and never the page; a fresh `trailing` each render cannot loop. Without a provider the hook is a no-op, and unmount resets the chrome. Only Post hides the tab bar (the shell then drops the tab clearance padding); PR 5 adds Mensagens.
4. **After approve or ajuste on Post:**
   - **Order.** First the post's status is patched in the cache, under `['hub-posts', token]` and the single-post key, to `aprovado_cliente`, `agendado` (when the server scheduled it) or `correcao_cliente`. Then `invalidateHubPosts` runs, a toast fires and the screen leaves with `navigate(parent, { replace: true })`. The cache patch keeps the tab from showing the decided card for one round trip.
   - **Toasts.** The messages are `post.approved`, `post.approvedScheduled` (when the `flash` says the post was scheduled) and `post.sentBack`.
   - **The ajuste sheet's history entry.** If the sheet pushed one, the navigation waits for that entry's pop, with a 600 ms timeout fallback.
   - **Known:** the first Back after a decision can land on the same tab once, because the `replace` sits on top of the entry the tab already had.
   - **Failures.** Every new `approval.error` is toasted, whether a sheet is open or not. It is also kept as an inline notice and passed to `AjusteSheet` as `error`.
   - **Unsent comment.** When a comment is unsent in the history sheet, Aprovar and the ajuste send first ask with `PhoneConfirmSheet`, using the web dialog's `shared.discardCorrectionConfirm` question. With open media notes too, a single sheet shows both messages and asks for one decision.
   - **Post no longer actionable.** When the post stops being actionable, the ajuste sheet closes and unmounts, so its draft and its unsaved-work hold go with it.
   - **No hold and no slide:** `usePostAdvance` stays the dialog's.
5. **Deferred pieces of Post (until PR 9).** Media notes, the edit-suggestion editor and references show one row each in "Mais opções" (staff sees them too); a tap mounts the web `PostDetailDialog` for that post (`PostWebFallback`, lazy, `standalone`, with `workspaceName`). That dialog keeps its own approve footer. The dialog's `onApprovalSubmitted` also fires for a comment, a saved suggestion, a refused approval and a stale media URL, so it only refetches. Only a real decision arms the leave: the dialog reports it in the same tick as it closes, which is the confirmation hold ending or being cut short, and the post was pending when the fallback opened.
   - **When armed.** Once the status the screen sees reaches `aprovado_cliente`, `agendado` or `correcao_cliente`, the screen leaves through the same path as the native actions, with the toast picked by that status.
   - **Disarming.** A native decision disarms it, and so does opening the fallback again. Closing the dialog by hand never arms it.
6. **Connected accounts on Início** use the existing `ConnectedAccounts` with `onOpenPlatform` a no-op until PR 9.
7. **Looks.** `useHubLook()` returns `classic` in app mode (guarded by `isHubAppMode()`).
8. **"Precisa de você" uses the badge's sources.** Posts in `enviado_cliente`, open material requests (a request counts while it is open, as in `usePendingApprovalsCount`), linhas `enviada` (only with `feature_linha_editorial`), and the first shared agenda event within 48 hours (only with `feature_agenda`, `agendaWithin48h`). The linha row is an addition to section 3b's list. "Tudo em dia" waits until posts succeeded and the other enabled queries are no longer pending; a failed posts query shows a retry cell, never "Tudo em dia". A failed material or linhas fetch still reads as all clear, as it does in the badge. `homeStats(posts, now)` returns `{ pendingCount, thisMonthCount, approvalRate (whole percent or null), nextPost, upcoming (max 5) }` and is shared with the web `HomePage`.
9. **Greeting.** `greetingName(person, clienteNome)`: first word of `person?.nome`, else first word of `cliente_nome`; with both empty the title is just "Olá" / "Hi" and no subtitle. The client name goes under the title.
10. **Gutters.** Native pages add no side padding; `HubAppShell` keeps `px-4` on the outlet.
11. **Synchronous confirmation on the shared path.** `usePostApproval({ token, post, refs, onConfirmed, onNoLongerPending, confirm })` returns `{ submitting, error, submit(action, comentario?, motivo?, referenceIds?) }`; `submit` resolves `false` when skipped (in flight), declined or failed. The dialog passes `window.confirm`; the app asks with `PhoneConfirmSheet` (only when the post has open media notes) and passes `() => true`. The other extracted modules: `usePostHistory(token, postId, enabled?)` returns `{ data, loading, error, reload, send, sending }` (`error` means a failed load only; `send` does not trim and resolves `false` for an empty body); `postCaptions(post, suggestion)` takes the suggestion being shown and also returns `multi`, `caption`, `igRaw`, `captionPost`, with `textCaptionGroups` for text posts; `postFacts(post, t, language)` returns structured facts (platforms and date are raw, labelled by the caller) plus `formatCollaboratorNames` and `publishedLinks`. None uses React Query or imports `src/app/`, and from `api.ts` they import only `submitApproval`, `submitEditSuggestion` and `fetchPostHistory`.
12. **Comments and history** are a `BottomSheet` ("Comentários e histórico") over `usePostHistory`, fetched only while open: a Histórico / Comentários segmented control, kit `Cell`s for versions sent, approvals and corrections (actor, reason, comment, open notes), media notes and status events, and a composer that sends `submitApproval(token, id, 'mensagem', body)`. The text stays when sending fails, and the sheet reports an unsent comment to the screen (`onDirtyChange`). Staff and posts in production get no composer. Left out against the web panel: the expandable full version and diff views, the KPI line and the reference tiles on corrections. The native lightbox opens without media notes (no pins).
13. **Still-web allowlist.** `STILL_WEB` in `appNativeRoutes.test.tsx`: `postagens/:postId?` without a post id, `agenda`, `marca`, `paginas`, `paginas/:pageId`, `briefing`, `ideias`, `relatorios`, `relatorios/doc/:docId`, `relatorios/:month`, `mensagens`. This PR took `''`, `aprovacoes/:postId?` and the post case of `postagens/:postId?` off it; PR 5 took off the list case of `postagens/:postId?` and `mensagens`.

Aprovações list: posts in `enviado_cliente`, chronologically; each card has cover, title, network and date, a two-line caption, "Pedir ajuste" and "Aprovar" (hidden for staff). Approve on a card stays on the list and the card leaves through invalidation. `AjusteSheet` (`open`, `onOpenChange`, `onSubmit`, `submitting`, `error?`) is shared by the card and the Post screen; its text is guarded by `useUnsavedWork`. The `?aba=` and `?pedido=` rules are copied from the web page, and the segmented control shows only with two or more segments.

Guards: `apps/hub/src/app/__tests__/appNativeRoutes.test.tsx` replaces every page module with a marker and renders each Hub child route's resolved `lazy` component, in app mode and outside it, so it proves which module a route mounts. It fails if a route in `STILL_WEB` mounts an app page and if a route not listed mounts a web page, so the list can only shrink. The existing `appChunkBoundary.test.ts` still keeps `src/app/` out of the entry.

Not built here: native Linha editorial and Material (PR 4b, since built: see "As built: PR 4b"), native Postagens and Mensagens (PR 5, since built: see "As built: PR 5"), Desempenho and the three deferred Post pieces (PR 9), and any shell, push or Keychain work (PR 10). Not checked in a browser by the implementers: the scroll-snap media pager, the layout of the caption cells, the bottom bar over the content, and the Back behaviour after an ajuste.

## As built: PR 4b (native Linha editorial and Material)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr4b-linha-material.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key (`['hub-linhas', token]` and `['hub-material', token]` as before). Merge is the deploy, rollback is the frontend.

Rulings as built:

1. **Extract first.** The rules the web cards and the app share moved out of the web components: `lib/linhaView.ts` (split into current and "Anteriores", weeks, summary, notes, whether the client already commented on an item this round, the `itens_com_ajustes` error), `hooks/useLinhaActions.ts` (the linha and item mutations, on React Query, importing from `api.ts` only `submitLinhaAcao`) and `hooks/useMaterialPedido.ts` (the `?pedido=` param and the sticky request). None imports anything from `src/app/` or `@mesaas/ios-kit`. The web `LinhaCard`, `LinhaEditorialTab` and `MaterialTab` now use them, and the web tests pass unmodified.
2. **Native segments.** `AprovacoesAppPage` imports `LinhaSegment` and `MaterialSegment` statically (same chunk as the page); the lazy web tabs and the `onOpen` plumbing are gone. The visibility rules and the `?aba=` handling did not change.
3. **Linha stays inline.** Each linha is a section of the segment (header, one `GroupedList` per week, one row per item). A row opens the item in a `BottomSheet` (`LinhaItemSheet`); there is no new route. Decided linhas of past months sit under a collapsed "Anteriores" cell. A section with an open sheet (item or whole-linha ajustes) or an unsent draft stays on screen, read only, when a refetch drops its linha or moves it; the ajustes sheet lives in `LinhaSection`, outside the editable gate, so its text survives with the send button hidden. Item drafts are kept per item while the sheet is closed, but a draft whose item left the linha, or any draft once the linha is no longer editable, is dropped as soon as no open sheet shows it, so no `useUnsavedWork` hold outlives what it guards.
4. **Decision bar.** It is pinned (`BottomActionBar aboveTabBar`) only when exactly one linha in the main list is `enviada`; otherwise it sits in the flow of its section, so two bars never stack. Approving a whole linha with pending items asks first with `PhoneConfirmSheet` (`hubLinha:aprovarPendentesAviso`); with nothing pending it sends directly. Once an item has an ajuste, the bar shows only "Enviar ajustes". Every failed action toasts once, from the handler that awaited it (`useLinhaActions().lastError()`), and stays inline. Pinned, the bar is an opaque card (`.hub-app-linha-bar--pinned`); the kit spacer inside the section is hidden and one spacer at the end of the segment clears it. Staff never pins and gets no spacer.
5. **Material.** Only the request list is native: one `GroupedList` per open request, in the server's order, with progress, item states and "Enviar material" (staff: "Ver pedido"), which sets `?pedido=<postId>`. The request dialog is still the web `MaterialRequestDialog`, lazy, until PR 9. The group's accessible name is the visible request title, because the kit's `GroupedList` uses its header as the list name.
6. **Staff read only.** With `useReadOnly()` neither segment shows approve, ajuste, comment or "Enviar"; each segment has a test for it.

Guards: `apps/hub/src/app/__tests__/aprovacoesNativeSegments.test.tsx` replaces `LinhaEditorialTab`, `LinhaCard`, `MaterialTab` and `MaterialTile` with `web:*` markers, renders `AprovacoesAppPage` at `?aba=linha` and `?aba=material`, and fails if a marker appears or the native content is missing. `STILL_WEB` in `appNativeRoutes.test.tsx` did not change, because the segments are not routes.

Not built here: the native material request dialog and the three deferred Post pieces (PR 9). Not checked in a browser by the implementers: the pinned Linha decision bar above the tab bar (its card surface and the end-of-list spacer that clears it) and the fit of the day block in the row's leading slot.

## As built: PR 5 (native Postagens and Mensagens)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr5-postagens-mensagens.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key (`hubPostsQuery`, `hubPostsHistoryKey`, `['hub-mensagens', token]` and `['hub-mensagens-count', token]` as before). Merge is the deploy, rollback is the frontend.

Rulings as built:

1. **Extract first.** The web rules the app shares moved out of the pages: `lib/postFilters.ts` (filters, client-visible newest first, the cross-faceted status, media and month counts, `monthVanished`, `activeFilterCount`, the publishing refetch interval), `postGlyph` in `lib/postView.ts`, `lib/mensagensView.ts` (`groupByDay`, `dayLabelKind`, `itemKey`) and `hooks/useMensagensFeed.ts`. The two lib modules are pure (no React, no `api.ts`); `useMensagensFeed` imports from `api.ts` only `fetchMensagens`, `sendHubMensagem`, `markMensagensSeen` and `submitApproval`, because the web tests mock `api` with a closed factory. None imports `src/app/` or `@mesaas/ios-kit`. The web `PostagensPage`, `PostTile` and `MensagensPage` use them, and the web tests pass unmodified.
2. **Routes.** `PostagensRoute` imports `PostagensAppPage` statically for the list (no lazy web page in app mode). The `mensagens` route branches on `isHubAppMode()` inside `lazy`, like the others. Outside app mode both routes mount the web pages, unchanged.
3. **Mensagens is a pushed screen, not a tab root.** With the tab bar hidden a tab root has no way out, so `routeInfo('mensagens')` is `{ tab: 'mensagens', isTabRoot: false, titleKey: 'hubApp:tabs.mensagens', parent: '' }`: the shell draws `HubNavBar` with back to Início. The Mensagens tab still shows, with its badge, on every other screen. The page calls `useAppChrome({ hideTabBar: true })`.
4. **`feature_mensagens` off in app mode redirects to Início** (`<Navigate to={base} replace />`) with every query disabled, as section 3b says for a push to a section the workspace no longer has. The web "not in your plan" text is not shown in the app.
5. **Postagens layout.** Large title, then a toolbar row in the page ("Filtros", or "Filtros (N)" with the active count, and the result count beside it); the tab-root header gains no trailing slot. The toolbar and sheet render only when the client has any post (before filtering). Then the stories strip, a three-column grid of 4:5 tiles and, last, the "Carregar posts anteriores" cell. Stories and tiles are split after filtering by `pickPostCardKind`, the web `PostGrid` rule. Empty follows the web rule (`emptyRecent` with older posts, else `empty`); "no results" keeps the toolbar so a filter can always be cleared. The result count has a `count_zero` form in pt and en (pt's plural rules put 0 in `one`, which read "0 post").
6. **Tiles** (`PostGridTile`, CSS family `hub-app-gridtile*`, because `hub-app-tile` is already the Início stat tile). A tile with a cover shows the image, a status dot (bottom left) and the type glyph (top right), no title. A tile without media shows the title (4 lines) on the cell colour with the same dot and glyph. "Mídia removida" shows `ImageOff` over the title (2 lines), without the "Ver no Instagram" link (the Post screen has it). The accessible name is "Abrir {{title}}, {{status}}", on tiles and on stories alike (the web story says "Ver story"). The dot uses the web status colours, except `postado`, which uses `--phone-label-secondary` (the web grey disappears on the dark cell).
7. **Filters sheet.** `PhoneFiltersSheet` with chips "Status" (three statuses, single pick, tapping the picked one clears it), chips "Mídia" ("Com mídia", "Sem mídia", single pick) and a drill-in list "Mês" (single pick; hidden with one month or fewer, as the web dropdown). Labels carry the cross-faceted counts; `resultCount` is the filtered post count and `activeCount` the non-default filters. A refetch that empties the selected month resets it to all months, judged only on loaded data (not before the shell arrives, not while resumed history refetches). The web page's other reset (all filters back to default when a refetch moves the open post out of the active status filter) is not ported: the list has no open post.
8. **Postagens keeps its view across the Post screen.** Post is a route, so the list unmounts. Filters, page scroll and "older posts were loaded" live in an in-memory store per token (`app/pages/postagens/viewState.ts`): restored on mount, lost on reload. It is saved on each filter change and in a layout-effect cleanup on unmount (before the next screen can clamp the scroll); the scroll is restored once in a layout effect after the data and any resumed history have rendered, unconditionally when a view was saved (0 included), after the shell's scroll reset (ruling 19). `useHubPosts` gains one additive option, `resumeCursor`, the initial value of its `startedCursor` state (history pages have `staleTime: Infinity`, so resuming is a cache read), and returns `startedCursor`; web callers do not pass it. The hook returns the cursor raw, so the page stores it only when it equals the shell's `olderCursor`. When `gcTime` has dropped the history pages during a long stay on Post, resume refetches page 1, the saved scroll clamps to the shorter page, and nothing else breaks (tested).
9. **Chat layout.** Agency on the left with the author name above the bubble (no initials avatar), the client on the right in the tint (`--hub-app-tint` / `--hub-app-on-tint`), another person of the same client on the right with their name above. Day separators ("Hoje", "Ontem", else the date, with the year when it is not the current one) from the device's local day; `groupByDay` takes an optional `dayKey` function and `dayLabelKind` takes `now`, so tests pin both. Event rows (approval, correction, edit suggestion without text) are centred small text with the post chip. Time under each bubble; "Responder" under bubbles that carry a post. A bubble's post chip sits above the bubble, not inside it.
10. **The app's post chip** (`PostLinkChip`, `hub-app-chip`) is a `Link` to `postagens/<id>` with the title and the existing suffix, no hover preview. It passes `state={{ back: 'mensagens' }}`, so the Post's Back returns to the conversation (ruling 20). The link is a 44px tall box around the small visual pill (`hub-app-chip__pill`, which clips the text), with a negative block margin so the row spacing is unchanged.
11. **Composer.** `position: fixed` at the bottom, lifted by the keyboard inset from `visualViewport` (`app/ui/useKeyboardInset.ts`, 0 where the layout viewport already shrinks, as in the Capacitor shell). A `textarea` that grows to 5 lines; Enter inserts a new line and only the button sends. A spacer ends the list: its height is `var(--hub-app-composer-h, calc(56px + safe-area-bottom))`, and `MessageComposer` measures its fixed bar's `offsetHeight` (layout effect plus a guarded ResizeObserver) and sets the variable inline on the spacer. A failed send shows `messages.sendFailed` inline (`role="alert"`, because the toaster sits under the keyboard) and as a toast, and keeps the draft, the reply target and a re-enabled button. A send is guarded synchronously, so a double tap sends once; on success only the draft and reply target that were sent are cleared. Unsent text and an in-flight send call `useUnsavedWork` in the app page only (the shared hook and the web page have none). "Responder" focuses the textarea inside its own tap (a ref passed to the composer), so iOS opens the keyboard. When the measured bar height changes (the field grows, the reply line or the alert appears) and the reader was within 120px of the end before the change, the page scrolls to the bottom, so the last message is never covered; the same callback covers the first measure after landing, when the spacer still had its fallback height. "Responder" and the reply cancel button have 44pt tap targets (a centred `::after` and a 44px box with a negative margin).
12. **Scroll.** First load lands at the bottom. "Carregar mensagens anteriores" keeps the reading position (the `scrollHeight` delta is restored after the prepend; a load that fails drops the marker). New items are detected by the last item's key changing, not by the count (a full 50-item page keeps the count); they pull the view down only when it was within 120px of the bottom, or when the update is the send's own refetch. That second case counts updates of the existing `['hub-mensagens', token]` cache from just before the send, so a failed or empty refetch followed by a later message never pulls the view down.
13. **New messages without new polling.** Mensagens hides the tab bar, so the page observes the same count query the tab bar polls on the other screens (`['hub-mensagens-count', token]`, every 60 s, through `useMensagensUnreadCount`); when the count rises after mount (the first loaded value is the baseline), the page invalidates the feed and marks seen again. Opening with a badge marks seen once (the shared hook's mount). No new interval.
14. **Load error** shows only when there are no messages; a failed background refetch under a loaded conversation shows nothing.
15. **Staff** (`useReadOnly()`): no composer, no "Responder", `markMensagensSeen` never called, so the client's unread badge is untouched; a count rise still refreshes the feed. Postagens is the same screen for staff (it has no write).
16. **One scroll helper, and body is the scroller.** The Hub inherits the CRM globals (`apps/crm/style.css`: `html, body { height: 100dvh }` and `overflow-x: hidden !important` on `html`, `body` and `#root`), so in app mode the window never scrolls: `document.body` does. Body stays the scroller on purpose, because the body overflow locks of the sheets and the lightbox rely on it (making the window scroll with `html, body { height: auto }` would unlock them). `#root`'s `overflow-x: hidden` also made `#root` the container the sticky bars stick to, and since `#root` never scrolls the nav bar scrolled away; `html[data-hub-app] #root { overflow-x: clip !important; }` in `hub-app.css` clips without creating a scroll container, so `.hub-app-navbar` pins to body (iOS 16+; older WebKit ignores `clip` and sticky stays unpinned there). Every scroll read and write goes through `app/ui/scroller.ts`, which targets `document.body` (`getScrollY` and `scrollToY` on `scrollTop`, `scrollHeight`, `scrollToBottom`, `onScroll(cb)` on body returning an unsubscribe, `viewportHeight` from `clientHeight`); no page touches `window.scrollTo`, scroll listeners or `innerHeight` directly, so a different scroller is a change in one file. Verified only in a Chromium harness (the Browser pane, with an inline copy of the real rules); it must be confirmed on iOS WebKit, and it touches the PR 3 and PR 4 screens too (the Post nav bar, the sheets, the lightbox scroll lock).
17. **Gutters.** The content gutter is `HubAppShell` `main`'s flat `px-4` (16px); the page CSS adds no inline gutter, and the bleeds (grid, stories strip) use a flat `-16px`. In landscape on a notched phone the safe-area inset is not added, because the shell does not pad for it either.
18. **Not in the app in v1:** select mode and the Instagram feed preview (see Non-goals).
19. **Scroll reset on route change.** `HubAppShell` renders `ScrollReset` as a sibling before `<main>`: a layout effect keyed on `location.pathname` calls `scrollToY(0)`. Earlier siblings' layout effects run before the page's, so Postagens' restore and Mensagens' landing at the bottom still win (tested in `HubAppShell.scroll.test.tsx`). Without it a Post opened from a grid scrolled down opened mid-page.
20. **Back target from `location.state.back`.** On a pushed screen the shell's Back goes to `${base}/${state.back}` when `state.back` is a relative segment under the Hub base (letters, digits, `-`, `/` between segments; an absolute path or anything else is ignored), else to `routeInfo().parent`. The chat chip passes `'mensagens'`.

Guards: `apps/hub/src/app/__tests__/postagensMensagensNative.test.tsx` replaces `PostGrid`, `PostTile`, `StoriesRail`, `FloatingFilterBar`, `PageHeader`, `HubPostChip`, `PostDetailDialog` and `InstagramGridPreview` with `web:*` markers, renders `PostagensAppPage` (with the filters sheet open) and `MensagensAppPage` with data, and fails if a marker appears or the native content is missing. `STILL_WEB` in `appNativeRoutes.test.tsx` lost `postagens/:postId? (list)` and `mensagens`, and the test now pins those two routes to `PostagensAppPage` and `MensagensAppPage`. `appChunkBoundary.test.ts` still keeps `src/app/` out of the entry.

Not checked in a browser by the implementers: the composer above the on-screen keyboard (in iOS Safari, whether `scrollToBottom` after a send pans the visual viewport), and the composer at full width while the content column caps at 680px on wide phones and tablets; a possible gap between the last message and the composer (the page's bottom padding plus the shell's safe-area padding); the sticky nav bar staying pinned on a long conversation; the "Publicado" status dot in `--phone-label-secondary`; the grid tiles, the stories strip and the filters sheet counts in both themes; the scroll restore after Back from a Post; the body scroller and the `#root` clip on iOS WebKit (ruling 16); the 44pt hit areas of the chip and "Responder" where they overlap the bubble edges and the next row. Back from a Post opened by a chat chip lands the conversation at the bottom, not at the chip's message.

Follow-ups (not in PR 5): a decision on a Post opened from a chat chip exits to Postagens, because `PostAppPage`'s post-decision exit navigates to its parent tab and ignores `state.back`; an unsent draft in Mensagens is lost across a Post visit (Mensagens unmounts; nothing persists the draft or the reply target); a failed "Carregar mensagens anteriores" is silent (the button comes back, with no error text).

## As built: PR 6 (native Agenda, Marca and Páginas)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr6-agenda-marca-paginas.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key (`hubAgendaQuery`, `hubAgendaItemQuery`, `hubAgendaPeriodoPrefix`, `['hub-brand', token]`, `['hub-pages', token]`, `['hub-page', token, pageId]` as before). Merge is the deploy, rollback is the frontend.

Rulings as built:

1. **No large title on pushed sections (owner approved, 2026-11-30; also the rule for Briefing and Ideias in PRs 7 and 8).** Deviation from the spec's "large title" for Agenda: it cannot coexist with the nav bar PR 3 built for Mais sections (the title would show twice, and the kit has no collapsing title). Agenda, Marca and Páginas show their title in `HubNavBar` only.
2. **Evento is `agenda?ocorrencia=<id>`, the same route.** With a valid `?ocorrencia=` (`parseOcorrencia`), `AgendaRoute` renders `EventoAppPage` instead of the list (`hub-push-cron` and Início's agenda row already link there). A list row links to it with a normal push, so Back returns to the list.
3. **`useAppChrome` gains `backTo?: string`** (a full path). The shell's Back target is `chrome.backTo ?? backSegment(location.state.back) ?? routeInfo parent`: an explicit page intent beats navigation state. `AppChromeProvider`'s equality check includes `backTo`. Evento sets it to the Agenda list, so a cold deep link goes Evento, Agenda, Mais.
4. **Evento hides the tab bar.** `BottomActionBar` with "Não vou" and "Confirmar" while the event has not ended and the viewer is not staff; as on the web both stay after an answer, the chosen one `aria-pressed` and disabled.
5. **Nav bar "Mais opções" on Evento opens an `ActionSheet`:** "Pedir para remarcar" (not started, no pending request, not staff), "Adicionar ao calendário" (always `downloadAgendaIcs`; app mode always sends a session, so the plain `.ics` link never authenticates; the shell's `addCalendarEvent` is PR 10), "Abrir no Google Agenda" (`window.open(..., '_blank', 'noopener')`, `immediate: true`) and "Cancelar pedido" (destructive, only with a pending request, not staff, no confirm sheet, as on the web). "Entrar na reunião" is a cell shown only while the event has not ended, as on the web card.
6. **The description is shown in full** on Evento.
7. **Reschedule is a `BottomSheet`** (`RemarcarSheet`) with system `date` and `time` inputs in `FormRow`s (no time row for all-day events), the time zone or all-day helper, the optional message (`maxLength` 1000) and the three web validations (`validarRemarcacao`, judged in the event's time zone, not the device's). A server refusal shows inline and as a toast and reloads the agenda. The sheet is not keyed on the event: a refusal's reload that moves the event must not remount it.
8. **Errors toast and stay inline.** A failed answer or cancel toasts the server message (else `hubAgenda:erros.generico`), shows it in a `role="alert"` line above the bar and invalidates the agenda. The event moving, ending or being resolved elsewhere therefore refreshes the bar (gone once ended).
9. **Evento shows "indisponível" on any single-event fetch failure**, with a link back to the list and no separate retry (as the web card; `useAgendaList` exposes no error status for the single-event query). The unavailable state wins over a stale item. The link back refetches. A transient failure costs one extra tap.
10. **Agenda off in app mode redirects to Início** (`<Navigate to={base} replace />`, nothing fetched).
11. **List rows:** `Cell` with the time ("15:00 às 16:00" or "Dia inteiro") as subtitle, the title as label and the answer badge as `value` (classes `hub-app-agenda__badge--ok|--no|--wait`). One `GroupedList` per day. "Carregar mais" is a `Cell` in its own group; "Anteriores (n)" is one collapsed `Cell` (`aria-expanded`) followed, when open, by its day groups.
12. **The list keeps its place across Evento.** List and Evento are one route, so `AgendaRoute` stays mounted and owns the "Anteriores" open state and the saved scroll offset (`getScrollY()` on a row tap, restored through `scrollToY` when `?ocorrencia=` goes away; an Evento reached without a row tap returns to the top). Evento scrolls to the top on mount.
13. **Marca:** one `GroupedList` per section (headers from `hubBrand:sections.*`, only sections with data). Logo: a cell that opens `HubImageViewer`. Colours: swatch as icon, the label, the hex as `value`; a tap copies the hex (`navigator.clipboard.writeText` inside the tap, toast "Copiado", error toast on rejection). Fonts are plain cells. Files download through a temporary anchor (`target="_blank" rel="noopener" download`, `lib/security` sanitising the url); the shell's share sheet is PR 10. The web page has no error state; the app adds an error cell with retry.
14. **`HubImageViewer` is deliberately minimal** (`app/ui/HubImageViewer.tsx`): one image, full screen, close button (focused on open, previous focus restored on close), Escape, pinch through the browser's own zoom. It pushes one history entry so Back closes it: the push is deferred (`queueMicrotask`, cancelled on cleanup) so StrictMode's double mount leaves exactly one entry and never closes itself, and on unmount it calls `history.back()` only while the current entry still carries its own marker (a route navigation is not undone; a popstate close never calls `back()`). The spec's `HubMediaViewer` (swipe between items, video) is needed by Ideias and the Post notes (PRs 8 and 9), which will extend or replace it. Post keeps `PostMediaLightbox` until then. The body scroll is locked while it is open (previous `overflow` restored on close).
15. **Páginas:** the list is one `GroupedList` of titles linking to `paginas/<id>`; `routeInfo('paginas/<id>')` gets `parent: 'paginas'` (it used to go to Mais). The page screen sets the nav bar title to the page title and renders the shared `PageBlocks`. A 404 from `hub-pages` (deleted page) is not found, with a link back; any other error shows retry plus the link back. Both are kit cells.
16. **`PageBlocks` is content, not layout.** `renderBlock` and `markdownComponents` moved out of `PaginaPage` to `components/PageBlocks.tsx` unchanged (same classes); the app shows it through the content mapping of PR 3. It is the one web-built piece on these screens and the guard test allows it by name. Hostile `href` / `src` go through `sanitizeExternalUrl` exactly as on the web.
17. **Extract first.** `hooks/useAgendaList.ts` (imports nothing from `api.ts`; goes through `queries.ts`), `hooks/useAgendaActions.ts` (from `api.ts` only `responderAgenda`, `cancelarRemarcacao`, `downloadAgendaIcs`, `agendaIcsUrl`), `hooks/useRemarcarAgenda.ts` (only `remarcarAgenda`), `pages/agenda/remarcar.ts` and `pages/agenda/agendaTexto.ts`; none imports from `src/app/` or `@mesaas/ios-kit`. The web `AgendaPage`, `PaginaPage` and the guest invite page tests pass unmodified.
18. **Staff** (`useReadOnly()`): no bar, no "Pedir para remarcar", no "Cancelar pedido"; "Entrar na reunião" and the calendar actions stay.
19. **Unsaved work:** an answer or cancel in flight, and a dirty or pending reschedule sheet, call `useUnsavedWork`; never `useBlocker`.
20. **Copy.** pt and en `hubApp.json` with identical key shape; `hubAgenda`, `hubBrand` and `hubPages` keys are reused wherever the text exists. Evento borrows `hubMessages:loading` and `hubApp:approvals.cancel` as stand-ins (existing text, no new keys).

Guards: `apps/hub/src/app/__tests__/agendaMarcaPaginasNative.test.tsx` replaces `AgendaCard`, `AgendaCardView`, `RemarcarDialog`, `PageHeader` and `StatusPill` with `web:*` markers, renders the Agenda list, Evento (with the action sheet and the reschedule sheet), Marca, Páginas and a page with data, and fails if a marker appears or the native content is missing. `STILL_WEB` in `appNativeRoutes.test.tsx` lost `agenda`, `marca`, `paginas` and `paginas/:pageId`.

Not checked in a browser by the implementers (no dev server was allowed in this session): the whole PR 6 browser pass (list sections, Evento with the bar over the home indicator, answering, the action sheet, reschedule with the system pickers, cancel request, Back from Evento to the list with the same scroll offset and "Anteriores" still open, a cold `?ocorrencia=` link, the logo viewer and its Back, copying a colour, a file download, a long page under the nav bar, the staff view of Evento), light and dark at 390 wide.

## As built: PR 7 (native Briefing and Relatórios)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr7-briefing-relatorios.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key (`['hub-briefing', token]`, `['hub-report-list', token]`, `['hub-report-html', token, month]`, `['hub-report-doc', token, docId]` as before). Merge is the deploy, rollback is the frontend.

Rulings as built:

1. **Choosing among briefings is a cell, not the nav bar title (owner not yet confirmed).** Deviation from the spec's title picker: `HubNavBar`'s title stays plain text. With more than one briefing the screen starts with one cell ("Briefing", the active title as value) that opens a `PickerSheet`; with one briefing it is not shown. The cell lives alone in `app/pages/briefing/BriefingPicker.tsx`, so moving it to the title later touches one file.
2. **No large title** on Briefing or Relatórios (PR 6 rule): the title is in `HubNavBar`.
3. **Sections are a `ChipRow`**, hidden with one section; changing briefing resets to the first section, as on the web.
4. **One question, one block** (`app/pages/briefing/QuestionBlock.tsx`): the question as label, a group with the multi-line field (three lines minimum, grows with the text) and the saving, saved or error line (`aria-live="polite"`, linked to the field by `aria-describedby`). With audio: `AudioPlayer`, the transcription status, "Tentar novamente" (only while not `done`, with `feature_briefing_audio`) and "Remover áudio" (destructive). Then the `AudioRecorder` when the feature is on and recording is supported.
5. **"Remover áudio" asks first** with `PhoneConfirmSheet` (the web removes at once).
6. **Audio errors show inline and as a toast**; a failed text flush before an audio action is an audio-action error and toasts too. The save error stays inline only.
7. **The audio components keep their own look** through `HUB_AUDIO_VARS`; the content mapping gained `--hub-r-ctl: 12px`.
8. **Relatórios list:** one `GroupedList` per year in server order. Block report: title, month as subtitle, opens `relatorios/doc/<id>`. Legacy report: month, "Gerado em" subtitle, "Pronto" or "Em preparação"; ready with HTML opens `relatorios/<month>` and passes `{ has_pdf }` as router state; ready with PDF only downloads on tap and toasts `reports.pdfFailed` on failure; not ready is a plain row.
9. **Both viewers hide the tab bar** and set the nav bar title (month, or document title). `routeInfo('relatorios/<x>')` has `parent: 'relatorios'`.
10. **"Baixar PDF" is the legacy viewer's trailing button**, hidden only when the router state says `has_pdf === false` (a deep link keeps it). Block reports have no PDF in the Hub.
11. **The report is a document on paper:** white sheet with its own ink in both themes, edge to edge under the nav bar, sideways scroll inside the sheet. `report-blocks` has one dark-host rule (`[data-theme='dark'] .rb-health`), so the sheet re-declares the light `.rb-health` variables; `hubAppCss.test.ts` accepts `rb-health` as restyled content, like `hub-card`. A short block document still fills the screen.
12. **The legacy iframe keeps `sandbox=""`**, fills the screen under the nav bar and scrolls inside itself.
13. **Extract first.** `hooks/useBriefingAnswer.ts` (from `api.ts` only `retryBriefingTranscription` and `deleteBriefingAudio`, the text save is injected as `onSave`; from `services/briefingAudio` only `uploadBriefingAudio` and `describeAudioError`), `hooks/useBriefingGroups.ts`, `hooks/useReportPdf.ts` (only `fetchReportPdfUrl`) and `lib/reportMonth.ts` (the one `formatMonth`). None imports from `src/app/` or `@mesaas/ios-kit`. The hook keeps the web's behaviour exactly, including no flush on unmount (a pending debounced save still fires after the question unmounts). The web Briefing and Relatórios tests pass unmodified.
14. **Staff** (`useReadOnly()`): answers read-only, no recorder, no "Tentar novamente", no "Remover áudio".
15. **Copy:** new `hubApp` blocks `briefing` and `reports` in pt and en; `hubBriefing` and `hubReports` keys are reused wherever the text exists.

Guards: `apps/hub/src/app/__tests__/briefingRelatoriosNative.test.tsx` replaces `PageHeader`, `ScrollableTabs` and the skeletons with `web:*` markers and fails if one mounts on the four screens. `STILL_WEB` in `appNativeRoutes.test.tsx` is now only `ideias`.

Not checked in a browser by the implementers (no dev server was allowed): the textarea growing and the `lh` unit in iOS WebKit; the sections `ChipRow` bleed against `main`'s padding; the audio components inside a kit cell; recording (needs a microphone); the legacy iframe height in WebKit; the block sheet's sideways scroll; the health block in dark mode on the white sheet. Known: tablets cap the sheet at the 680px column; the staff banner pushes the full-height iframe down so the page scrolls a little; a repeated identical audio error does not toast twice; the Briefing retry cell and the PDF rows show no busy cue.

## As built: PR 8 (native Ideias)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr8-ideias.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key (`['hub-ideias', token]` as before; there is no single-idea endpoint, so the Ideia screen reads the list cache). Merge is the deploy, rollback is the frontend.

Rulings as built:

1. **The Ideia screen is `ideias?ideia=<id>`, the same route** (as Evento in PR 6). `IdeiasRoute` renders `IdeiaAppPage` (keyed by the id) for a valid param (`parseIdeiaParam`) and `IdeiasAppPage` otherwise, stays mounted across both, saves the list's scroll on a row tap and restores it when the param goes away. No child route, so no `vercel.json` change. The screen sets `useAppChrome({ backTo: <list> })`, so a cold link goes Ideia, Ideias, Mais (`routeInfo('ideias')` already had `parent: 'mais'`), and scrolls to the top on mount (list and Ideia share a pathname, so the shell's `ScrollReset` never fires).
2. **The Ideia screen reads the list cache.** A cold link waits for the list; a failed list shows the error cell with retry; an id not in the list (deleted in the CRM, or elsewhere while open) shows "Esta ideia não está mais disponível." with a link back. While the edit sheet is open the last seen idea stays on screen, so a refetch never pulls the form away.
3. **The Ideia screen keeps the tab bar** (no `hideTabBar`): it has no bottom action bar, like Página. Evento, Post and Mensagens hide it only because of their bar or composer.
4. **No large title** (PR 6 rule): the nav bar carries `hubIdeas:tipoLabel.<tipo>`; the idea's title is an in-page heading.
5. **Media follows `origem`, not the lock.** Image add and remove, and audio record, retry and remove, are offered on every idea whose `origem` is `cliente` (not staff), even when it is locked (`isIdeiaMutable` false: reaction, agency comment or status). Only "Editar" and "Excluir" need `isIdeiaMutable`. An agency idea has no write control at all.
6. **One image per tap, no swipe (flagged for the owner).** A thumbnail opens the PR 6 `HubImageViewer` with that image. PR 6 ruling 14 expected PR 8 to extend the viewer with swipe; this PR reuses it as is, from a single place in `IdeiaAppPage` so swipe can be added later in one spot. Pending images in the form are `blob:` URLs, which `sanitizeExternalUrl` turns into `#`, so they do not open it.
7. **Editar is the nav bar trailing button** (pencil, "Editar"); **Excluir is a destructive cell** at the end of the screen.
8. **The confirms** (`PhoneConfirmSheet`, all new compared with the web): delete the idea ("Excluir esta ideia?"; Cancel calls nothing; a failure toasts and stays), remove an uploaded image, remove the audio, and close a dirty form ("Descartar o que você escreveu?"). Removing an image still pending in the form does not ask. A save in flight keeps the sheet open.
9. **Nova ideia / Editar is a `BottomSheet`** (`IdeiaFormSheet`): Tipo as `SegmentedControl`, título and descrição `FormRow`s, the links group, the images group (thumbnails plus "Adicionar imagem" while below 10) and the audio group on create only. One form per open: the sheet's content is keyed by an open counter, so every open starts from `editing` (or empty), never in edit mode against an idea created in an earlier open (the hook keeps `current = null` after `created`). `save()` resolves an outcome: `created` and `updated` toast and close, `partial` stays, `invalid` and `failed` stay. The web ignores the outcome.
10. **Partial failure after create keeps the web semantics:** the sheet stays open in edit mode against the created idea, shows `hubIdeas:modal.imageUploadFailed*` inline, the trailing button becomes "Salvar" and retries only the failed files, and the list is invalidated. "Concluir" closes without the discard confirm. An audio failure after create toasts the app wording (`hubApp:ideias.audioCreateFailed*`) and the save continues.
11. **The 10-image cap counts what an earlier save in the same open already uploaded.** After a partial create `current.images` is still empty, so the sheet adds the files that did upload to its own count; with 7 images, picking 5 queues 3; the pending queue never passes 10.
12. **Known pre-existing, not fixed:** a retry after a partial create restarts the image `sortOrder` at 0 (the web did the same before the extraction; pinned by a hook test, marked as such).
13. **List row:** `Cell` with the title, a subtitle of two clamped lines of description (or "Áudio" when only audio) and a meta line (tag and `hubApp:ideias.imagesCount`), the status as `value`, server order. The nav bar "+" for clients only. Empty: one group with "Nenhuma ideia ainda" and, for clients, a tinted "Adicionar ideia" cell.
14. **Ideia screen layout:** heading, tags, then Descrição, Links (a link that sanitizes to `#` is a disabled cell; the rest open through `openInNewTab`), Imagens (three-column grid, a 44px remove hit area), Áudio (player, status, transcript, "Tentar novamente", "Gravar novamente", "Remover áudio", recorder), Resposta da agência, and a "Reações" cell with the emoji summary (one element per emoji, spaced by CSS) that opens a `BottomSheet` with the names per emoji.
15. **No recording support** (`isRecordingSupported()` false or `feature_briefing_audio` off): no recorder anywhere, descrição is required with `modal.descricaoRequired`; an existing audio still plays and "Remover áudio" stays.
16. **Errors toast.** Save, delete, image and audio failures toast; image and audio errors also stay inline in their group (`role="alert"`); validation errors stay inline only.
17. **Extract first.** `lib/ideiaView.ts` (pure; also exports `IDEIA_AUDIO_STATUS_LABEL`, the old `AUDIO_STATUS_LABEL` of the web page, besides `MAX_IDEIA_IMAGES`, `IDEIA_STATUS_LABEL`, `isIdeiaMutable`, `canManageIdeiaMedia`, `groupIdeiaReactions`, `ideiaRecorderLabels` and `parseIdeiaParam`), `hooks/useHubIdeias.ts`, `hooks/useIdeiaImages.ts`, `hooks/useIdeiaAudio.ts` and `hooks/useIdeiaForm.ts`. From `api.ts` they import only `fetchIdeias`, `createIdeia`, `updateIdeia`, `deleteIdeiaImage`, `deleteIdeiaAudio` and `retryIdeiaTranscription` (`useHubIdeias` also takes `isLoginRequiredError` from `queries.ts`; `deleteIdeia` is called by the pages; `deleteIdeiaImage` is read only inside a handler, because the web test's closed mock omits it); from the services only `uploadIdeiaImage` and `uploadIdeiaAudio`. None imports from `src/app/` or `@mesaas/ios-kit`. The web `IdeiasPage` uses them and its tests pass unmodified.
18. **No `useUnsavedWork` in the hooks** (the web modal has none; adding it would change the web). The app sheet calls `useUnsavedWork(open && (form.dirty || form.saving))` and the Ideia screen calls it while a delete is in flight; uploads are already wrapped in `trackUnsavedWork` inside the services. Never `useBlocker`.
19. **Staff** (`useReadOnly()`): no "+", no Editar, no Excluir, no image add or remove, no recorder, no "Tentar novamente", no "Remover áudio".
20. **Copy:** a new `hubApp` block `ideias` in pt and en (only the keys the code calls); `hubIdeas` keys are reused wherever the text exists.

Guards: `apps/hub/src/app/__tests__/ideiasNative.test.tsx` replaces `PageHeader`, the skeletons and the web `IdeiasPage` with `web:*` markers, renders the list, the Ideia screen (client and staff) and the Editar sheet with data, and fails if a marker appears or the native content is missing. `STILL_WEB` in `appNativeRoutes.test.tsx` is now empty; PR 9 covers Desempenho and the remaining web pieces inside Post and Material (the last two are not routes).

Not checked in a browser by the implementers (no dev server was allowed): the whole PR 8 browser pass (list rows and the clamp, "+", create with images and a recording, a forced image failure and the retry, edit, delete with the confirm, the image viewer and its Back, removing image and audio, the reactions sheet, Back from Ideia to the list at the same scroll, a cold `?ideia=` link, the staff view), light and dark at 390 wide. Recording needs a microphone (the Browser pane has none). Known: thumbnails ignore the `blur_data_url` placeholder the web uses; edit mode shows no count of saved images against the cap; new picks after a partial save do not make "Concluir" ask; `.phone-text-button` (the sheet's header buttons) is a first use in the Hub app.

## As built: PR 9 (native Desempenho, the rest of Post and the material request)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr9-desempenho-post-material.md`. Frontend only: no migration, no function, no new `hub-*` endpoint and no new query key (`['hub-dashboard', token, period, platform]`, `['hub-posts', token]`, `postReferencesKey(postId)` and `[HUB_MATERIAL_KEY, token]` as before). Merge is the deploy, rollback is the frontend. With this PR no Hub route mounts a web page in app mode, and no web dialog or layout is reachable from an app screen.

Rulings as built:

1. **Extract first, with import budgets set by the web tests' closed mocks** (the budgets name what each module takes from `api.ts`, the services and `queries.ts`; other `lib/` and `hooks/` imports are free). `hooks/useMediaNotes.ts` (from `services/mediaNotes` only `createMediaNote` and `replyMediaNote`, nothing from `api.ts`, no React Query, because the `PostDetailDialog` harness has no `QueryClientProvider`) with `lib/mediaNotes.ts` (the ability functions); `hooks/useSuggestionDraft.ts` (nothing from `api.ts` or any service; it receives `edit`) with `lib/suggestionText.ts` (`saveErrorText` and `rejectedSuggestionWarningText`, which `CorrectionPanel` re-exports); `hooks/useReferenceAdd.ts` (from the services only `PostReferenceError`); `hooks/useMaterialRequestState.ts` (from the services only `closeMaterialRequest` and `MAX_REFERENCES_PER_POST`, from `queries.ts` only `HUB_MATERIAL_KEY`, nothing from `api.ts`; it takes `{ token, entry }` only, the dead `closed` parameter is gone, and it also takes the `referenceErrorCode` helper from `components/posts/references/referenceErrors`); `hooks/useDashboardView.ts` (only `hubDashboardQuery` from `queries.ts`) with `lib/accountSummary.ts` and `lib/accountText.ts`. None imports from `src/app/` or `@mesaas/ios-kit`. The web tests pass unmodified. Signature deviations accepted: the suggestion body and `setBody` are typed `EditSuggestion['draftConteudo']` (not `unknown`, which `RichTextContent` rejects), and `activeGroup` returns the clamped index.
2. **`HubViewerFrame` (`app/ui/HubViewerFrame.tsx`) is the shared frame** of `HubImageViewer` (PR 6, props unchanged, Marca and Ideias untouched) and the new `HubMediaViewer`: focus, body scroll lock, a history entry pushed in a deferred microtask, Escape and the popping of its own entry only while it is still current. **Pop rule:** a `popstate` that lands back on the frame's own marked entry (`history.state.hubViewerFrame`), or on another entry above it (a confirm closing onto the sheet under it), is a kit sheet above the viewer closing, so the frame ignores it. `onRequestClose` may return `false` to refuse a close; after a Back the frame then pushes its entry again so the next Back still targets it. This PR owns the `HubImageViewer.tsx` edit.
3. **`HubMediaViewer` replaces `PostMediaLightbox` on Post:** the frame plus a swipeable `MediaStage` (images, videos, `MediaPinLayer` pins, the `MediaUnavailable` placeholder). Kit sheets sit above it (`z-index: 9011` against the viewer's `100`). Viewer copy reuses `hubPosts:mediaNotes.commentWholeSlide`, `commentAtMoment` and `markSpot` instead of new keys.
4. **Notes.** Image: a tap on the media places a pin and opens the note sheet; "Comentar o slide inteiro" opens it with no spot. Video: "Comentar em m:ss" pauses and opens the sheet at that moment; "Marcar um ponto" turns on placing, and the next tap pins the current moment. "Comentários (n)" opens the notes list sheet (grouped by `anchorLabel`, replies, a reply field except for staff, a jump that changes slide or seeks). The note sheets are `NoteComposerSheet` and `NotesListSheet` (`app/pages/post/`); closing with text asks first (`hubPosts:shared.discardCorrectionConfirm`, confirm button `hubApp:viewer.discard`), a send in flight cannot be closed, and `useUnsavedWork` holds while text exists.
5. **The suggestion editor is `?editar=1` on the Post route**, rendered by `PostBody` itself (`SuggestionEditor`), so reference uploads, the approval state and the draft survive going in and out. `PostBody` stays the only `useAppChrome` caller: title "Sugerir edição", `backTo` the post path without the param, `hideTabBar`. A pending suggestion shows its group with "Ver alterações" (opens the editor) and blocks Aprovar and Pedir ajuste; a rejected one leaves a note. Text posts edit the body with the lazy `RichTextContent` editable (flagged for the owner). `ApprovalCard` on the Aprovações list mirrors that: with `post.pending_suggestion` both Aprovar and Pedir ajuste are disabled and a note (`hubApp:approvals.suggestionPending`) says why. The diff is the saved suggestion only; an unsaved draft shows `hubApp:post.suggestionUnsavedDiff`. Back on the post with an unsaved draft, a cell "Edição não salva" with the value "Continuar" (`hubApp:post.unsavedEdit`, `post.unsavedEditContinue`) reopens the editor (it no longer reads as a save button). **Leaving Post with an unsaved draft asks:** `useAppChrome` takes an optional `onBack?: (backTo: string) => void` (in the provider's change comparison, like `backTo`); with it the `HubNavBar` back is a button that calls it with the target the link would have had, without it nothing changes (a `Link`). `PostBody` sets `onBack` only outside the editor and only while the draft is unsaved, and asks with `PhoneConfirmSheet` (`hubApp:post.discardDraftTitle`, `discardDraftMessage`, `discardDraft`): Descartar navigates to that target, Cancelar stays. The "Pedido de material" cell asks the same way. The editor's own Back only returns to the post and never asks. An unsaved draft also disables both Aprovar and Pedir ajuste (a successful ajuste leaves Post and would drop the draft).
6. **References open as a `BottomSheet` ("Referências") from Post** (`ReferencesSheet`). **Inputs rule:** the two hidden file inputs (`app/pages/references/ReferenceInputs.tsx`, "Fotos e vídeos" with only the image and video types of `REFERENCE_MIME`, "Arquivos" with `REFERENCE_ACCEPT`) are mounted by the screen outside any sheet and clicked synchronously inside the tap, or iOS drops the picker; staff get no inputs. The footer's "n de 10" counts `items.length` plus the uploads in flight, the same count as the cap. Closing with an upload in flight asks first (`hubPosts:references.leaveWhileUploading`, confirm button `hubApp:references.leaveAndCancel`) and cancels the uploads. Opening media from the sheet closes the sheet first, then opens the viewer (no stacked modal layers); when that viewer closes during an upload, `PostBody` reopens the sheet, so its guarded close stays the only way off Post while an upload runs. Documents and links open with `openInNewTab`.
7. **The material request is a pushed screen on `aprovacoes?aba=material&pedido=<id>`** (the push payload's path). `AprovacoesAppPage` calls `useMaterialPedido` once and renders `MaterialRequestAppPage` instead of the list (no large title, no segments); while the list loads it shows `MaterialRequestLoading`, and when the list failed before ever loading it shows `MaterialRequestLoadError` (the pushed chrome with title "Pedido de material" and `hideTabBar`, `hubApp:material.loadError` and a "Tentar novamente" cell that refetches), never the list's large title, segments and tab bar; a stale id is dropped. One pure `parsePedido(search): number | null` (`lib/pedidoParam.ts`, no React, no api; `parseInt` semantics) reads the param for `navModel.ts`, `useMaterialPedido` and `AprovacoesAppPage`. "Ver post" hides when `location.state.back` is the post itself, `aprovacoes/<id>` or `postagens/<id>` (the Post cell sends `${parent}/<id>`). Removing a file goes through the hook's `removeFile` (a `remove` override on `ReferenceActions`), so a failed remove still rereads the requests. `routeInfo(subpath, search)` makes `aprovacoes` with a numeric `pedido` a pushed screen titled `hubApp:nav.material` whose parent is `aprovacoes?aba=material`; `backSegment` moved to `navModel.ts`. "Enviar material" pushes. The two file actions of an item's `ActionSheet` are `immediate: true`. `request_closed` joins the app's not-retryable upload errors. The web `MaterialRequestDialog` is no longer reachable from the app. **Leaving during an upload** (owner ruling): the nav bar Back aborts the uploads with no question (the web asks `dialogo.saindoComEnvio`), and the screen shows that wording as a note under the uploads instead, which reads as a question. The `onBack` chrome option could ask here, but the owner chose not to.
8. **Desempenho is the child route `desempenho?plataforma=<instagram|tiktok>`**, app mode only (it joins `APP_ONLY` with `mais`), `routeInfo` `{ tab: 'inicio', isTabRoot: false, titleKey: 'hubApp:nav.desempenho', parent: '' }`. Layout: `SegmentedControl` with two accounts, the account group with the reconnect footer, `PickerCell` "Período" (30, 60, 90), four tiles from `accounts[]` with the `hubHome:accounts.stats.*` labels (they do not follow the period; the account group and the tiles stay mounted while a new period loads, since the placeholder answer keeps them valid, and only the charts and the top row wait; a platform switch hides them until its answer lands, since the placeholder is the other platform's account), `DashboardCharts` in a cell group and a native top row opening permalinks with `openInNewTab`. A zero delta gets `data-tone="negative"`, styled in the secondary label colour (never red); `positive` uses the success tone.
9. **Início's accounts are native** (`AccountsGroup`, one `Cell` per account linking to `desempenho?plataforma=<p>`), sharing the 30-day `'default'` cache entry with Desempenho, so a visit makes one request. `ConnectedAccounts` (and `AccountCard`, `DashboardSection`, `TopPostsRow`, `TopVideosRow`, `PeriodSelector`) stay web only.
10. **Native history** (`PostHistorySheet`) gains reference tiles on corrections, opening the viewer; version diffs and the KPI line stay out (flagged for the owner). `AjusteSheet` stays without attachments (flagged).
11. **"Texto do post"** group on media posts when `hasDistinctPostText(post)` holds.
12. **Copy and CSS:** new `hubApp` keys (`nav.desempenho`, `nav.material`, `viewer.*`, `post.*`, `references.*`, `dashboard.*`, `material.screenTitle`, `material.loading`, `material.loadError`, `material.retry`, `approvals.suggestionPending`) in pt and en; CSS in a PR 9 section of `hub-app.css`, every selector under `html[data-hub-app]`.

Guards:

- `appNativeRoutes.test.tsx` has no `STILL_WEB` any more: every case mounts an `app:` marker in app mode, a test makes the explicit route table name exactly the `CASES` labels, and a test reads `router.tsx` as text and fails when an `import('./pages/...')` has no `web:` mock in the file (so a new web page cannot hide).
- `noWebLayoutInApp.test.ts` walks every non-test file under `src/app/` with the TypeScript parser (static imports, re-exports, `import()` and `import('x')` types; type-only imports are checked too, stricter than the plan's wording) and fails on any target under `src/components/` or `src/pages/` that is not in an allowlist with a reason, on an allowlist entry nothing imports, and on an entry matching the never-allowed list (`PostDetailDialog`, `CorrectionPanel`, `MaterialRequestDialog`, `PostMediaLightbox`, `ConnectedAccounts`, `ReferencePicker`, `ReferenceViewer`, any `components/ui/Hub*Dialog`, any top-level `pages/*`).
- `desempenhoPostMaterialNative.test.tsx` replaces `PostDetailDialog`, `PostMediaLightbox`, `MaterialRequestDialog`, `ConnectedAccounts`, `AccountCard`, `DashboardSection`, `TopPostsRow`, `TopVideosRow`, `PeriodSelector`, `ReferencePicker`, `ReferenceViewer`, `CorrectionPanel`, `MediaNoteComposer` and `MediaNotesList` with `web:*` markers and renders Post with the viewer, the note sheets, the references sheet and the editor, the material screen (client and staff), Desempenho and Início with data.

Not checked in a browser by the implementers (no dev server was allowed): none of the PR 9 CSS. The riskiest spots are the viewer's video box (`object-fit: contain`, capped height) against the pin layer's letterbox maths, the toolbar wrapping onto the video controls with three buttons, and the video marker strip (a fixed 24px row above the reserved bottom, not tied to the player's real progress bar). Also unchecked: the iOS pickers from "Fotos e vídeos" and "Arquivos" (WKWebView until PR 10), the charts' dark ink in app mode, the top row's sideways scroll.

Known:

- "Enviei o que tenho" replaces the current entry with the Back target, so opened from "Enviar material" the history holds the list twice.
- Inherited from the web (moved verbatim, not fixed): in group mode a refetch re-seeds the `ig_caption` base even while the client typed.
- `HubNavBar`'s Back is a `Link` push (or, with `onBack`, a button that navigates by push), not a history pop. The suggestion editor is the exception: its Back pops the `?editar=1` entry it pushed, or on a cold `?editar=1` replaces it with the post keeping `location.state`, so the Post keeps its `state.back` and a system Back never re-enters the editor.
- The viewer keeps its slide on the last item when a refetch drops media while it is open, and a media load error asks for fresh URLs once per item: a second failure of the same item shows it as unavailable instead of refetching in a loop.
- The viewer stays open if the post is decided elsewhere; a route push with the viewer mounted makes the next Back be ignored once.

## As built: PR 10 (the shell)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr10-shell.md`. Two PRs: 10a (Tasks 1 to 5: `apps/mobile-hub`, the bridge, the Keychain session, push, the pre-prompt, one logout, the three exit helpers) and 10b (Task 6, after PRs 6 to 9 merged: rewiring their app screens and the structural test). Frontend and native only: no migration, no function, no new `hub-*` endpoint (`hub-auth` already had `register_device`, `unregister_device`, `get_push_prefs` and `set_push_pref`) and no new query key. Merge is the deploy of the web side, rollback is the frontend; the native binary in `apps/mobile-hub/` ships separately through Xcode and the App Store.

Rulings as built:

1. **Bridge name (ruling 1, as planned).** Swift `MesaasHubNativePlugin`, `jsName = "MesaasHubNative"`, Keychain service `br.com.mesaas.hub`, install flag `mesaas.hub.installed` in `UserDefaults` (the wipe on a reinstall runs in `load()`), items `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, accounts `mesaas.hub.session`, `mesaas.hub.pushToken`, `mesaas.hub.pendingLogout`. The eight staff methods are kept in order; `mobileHubProject.test.ts` pins the project values and the parity between the Swift `CAPPluginMethod` names and the `HubNativePlugin` interface in `app/hubNative.ts`. `MARKETING_VERSION` is `1.0.0` (the staff project is `1.0.1`; a new app starts at its first version). Info.plist gains `NSPhotoLibraryUsageDescription` and `NSMicrophoneUsageDescription`, which the staff app lacks. The offline page's retry button is ink, not the staff yellow (the Hub has no fixed accent).
2. **Keychain session store.** `app/keychainStore.ts` is a trimmed copy of the CRM `createNativeAuthStorage` (never rejects, tombstone `mesaas.hub.keychainTombstone:<key>` on a failed delete, one-time move of the browser value into the Keychain; the browser key `mesaas:hub-app-session` maps to the account `mesaas.hub.session` through a `legacy` adapter). The store is built lazily on first native use. `appSession.ts` keeps its sync API: in the shell `setAppSession` and `clearAppSession` update memory at once and queue the Keychain write on **one promise chain** (`appSessionSettled()` returns its tail), so a logout then a quick login never lands the remove after the set. `loadAppSession()` is off that chain and races the read against **3 s**; a timeout means no session for this launch and deletes nothing. A generation counter keeps a pending load from overwriting a set or clear made meanwhile, and `getItem(key, { isStale })` skips the one-time migration when the read is stale (ended after the timeout, or after a set or clear), so a late read never writes the browser value over a newer session. A native clear with nothing in memory enqueues no remove, so a session hidden by a timed-out load survives for the next launch. `subscribeAppSession` notifies on a set that changes the token and on a clear that dropped one, never on load (the native boot syncs once itself).
3. **Viewport.** `installAppAppearance()` appends `viewport-fit=cover` to the viewport meta in app mode, once (an install count and the captured original; the last cleanup restores it). This also applies to the browser at `/hub/app` (kept: the ruling says "app mode"; cost: iOS Safari at `/hub/app` gains the insets). The web Hub's meta is untouched.
4. **Boot (ruling 4).** `main.tsx` already followed the order up to render; after render, `if (isHubAppNative())` loads `app/native/nativeBoot` through `import()` and calls `startNativeShell({ queryClient, navigate })`, whose navigator is a PUSH (`router.navigate`) and returns its promise. `startNativeShell`, each step in its own try/catch: fire the pending-logout retry (not awaited); start routing a parked tap (`void`, not awaited, so an offline Hubs lookup never stalls the boot); attach the push listeners; **subscribe to the session before the first sync is awaited** (a login during that sync is not missed); then `syncPush`.
5. **Push registration, deduped by session and token.** At most one `register_device` per distinct token **per session** per app start, not per token alone: after a 401 and a new login the stored token must register again, because its device row cascaded with the old session. The set resets when the session changes, the in-flight call is shared, a failure is forgotten so the next sync retries, and `syncPush` is serialized. A `registration` event with a new token registers it, and only when that succeeded unregisters the old one (best effort); the new token is stored either way. `syncPush`, `onRegistration` and `enablePush` snapshot the session before `canReceive()` and bail if it changed.
6. **`canReceive` is one definition** (`app/native/pushDeps.ts`, `pushDepsFor(queryClient)`, memoized per client): an `app_hubs` entry with `role === 'client'`. Because `['hub-account-hubs']` is not keyed by session, it fetches with `staleTime: 0` whenever the session differs from the one last checked (the stored session at start counts as checked), so a previous person's cached client answer never approves a staff account. Staff never register and never see the pre-prompt.
7. **Pre-prompt and Ajustes cell (ruling 6).** `PushPrePrompt` (mounted by `HubAppShell`, null outside the shell, loads `../native/push` by `import()`) opens only with the plugin, a session, a non-staff viewer, the snooze expired, `canReceive()` and permission `prompt`. "Agora não" and any dismissal snooze 7 days once (`localStorage['mesaas:hub-app-push-snooze']`); "Ativar avisos" calls `enablePush` and does not snooze. `PushPermissionCell` is the first row of the client Avisos group in Ajustes: "Ativar" when undecided, "Abrir Ajustes" when denied, hidden when granted, staff-only or outside the shell, rechecked on `visibilitychange`.
8. **Push tap: park, route, clear by identity.** The tap parks in `sessionStorage['mesaas:hub-app-push-tap']` (10 min TTL; one dated more than a TTL in the future is dropped too), routes, and the parked entry is cleared synchronously right after the navigate is issued, in a `finally`, but **only while the parked entry is still this tap** (same `at`, `clienteId`, `path`), so a second tap parked during the first's Hubs lookup survives. Hub lookup: the cached answer, else one `fetchQuery` with `staleTime: 0`; a failed fetch counts as missing and lands on `/hub/app` with `{ fromHub: true }`. Paths are accepted by the ruling-7 regex (the cron's `SAFE_ID` fits inside it).
9. **The push-tap hold stops the Seus Hubs auto-skip** (fix for the final review's one Important finding: a cold-start tap was replaced by the single-Hub auto-skip). `app/mode.ts` (already reached by the entry, React-free) gains `holdPushTap()`, `isPushTapInProgress()`, `pushTapBlocksAutoSkip()`, `subscribePushTap()` and `PUSH_TAP_HOLD_MS = 8000`. `createTapRouter` in `app/native/pushTap.ts` takes the hold synchronously when a tap is received or a parked tap is consumed, starts the 8 s bound when the hold is taken and restarts it when the navigate is issued (review fix: an offline lookup that never resolves releases the hold after 8 s instead of blocking the auto-skip for good; a navigate that comes after the bound still navigates and still turns the sticky flag on, it only no longer holds), releases when the navigate promise settles, and lets a newer tap supersede an older one still looking up its Hub. **Sticky for the page load:** once a tap issued a navigate, the auto-skip stays off until the next load, because `RouterProvider` commits in a transition and the release can come before React shows the route. Consequence: a single-Hub person who backs out of the pushed screen sees the Seus Hubs list instead of re-entering the Hub. While a hold or a navigation is pending, Seus Hubs shows the list, never null. **`SeusHubs` reads `UNSAFE_DataRouterStateContext`** (`navigation.state ?? 'idle'`) instead of `useNavigation()`, which throws under the plain `MemoryRouter` of the unmodified `AppEntryPage.test.tsx`; an unstable React Router export, so an upgrade that renames it fails at compile time.
10. **Logout: `signOutApp(session, after)`** (`app/signOut.ts`) at the three app sites (`AjustesPage`, `AppEntryPage`, `HubShell` app `signOut`; the web Hub's sign-out is untouched). Browser: today's code, synchronous. Shell: **one 4 s deadline from the tap to clear plus `after()`** (the review found the first version's separate budgets could reach 10 s). Inside it: `unregister_device` of the stored token, `logout`, then the local steps (forget the token only when its unregister was confirmed; write `mesaas.hub.pendingLogout` when the logout was not confirmed; the local APNs unregister), then clear and `after()`. When the deadline hits first, the local steps are issued without awaiting before the clear, so the pending-logout write always goes out first; late server answers are ignored. The pending logout is retried at the next start (`hub-auth` answers 200 even for a dead session, so only a network failure keeps it; a pending value equal to the current session is removed without a call). A **second caller while one is in flight sends nothing and its `after` is queued**, run in call order after the first one's (deadline included), so no screen is left on "Saindo…". Ajustes and Seus Hubs show `settings.signingOut` disabled with `aria-busy` and ignore repeat taps.
11. **Saving: `saveFiles(items, opts?)`** (`app/saveFile.ts`). The native path runs only with `isHubAppNative() && hasHubNativeMethod('shareFiles')`: one `shareFiles({ files })` call, `completed: false` is `'cancelled'` (never an error), a rejection rejects and the caller toasts. Otherwise `opts.web`, else `lib/webDownload.ts` `downloadViaAnchor` per item. `fileNameFor(name, url)` strips `/ \ :` and adds the URL's extension when the name has none. App buttons show `save.preparing` ("Preparando…") with no percent in the shell; the browser keeps the percent. **`lib/geralDownload.ts`** has one shell branch at the top, gated like `saveFiles` on `isHubAppNative() && hasHubNativeMethod('shareFiles')` (review fix: a shell binary without `shareFiles` keeps the web path, zip with `legenda.txt`, instead of one anchor click per file): `saveFiles` with every downloadable media, named by `downloadFileName`, no fetch, no zip, no caption. **`useReportPdf`** takes an injected `save?: (url, filename) => Promise<unknown>` held in a ref (hooks never import `src/app/`); `RelatoriosAppPage` and `RelatorioLegacyAppPage` pass `saveFiles`, and the failure toast stays `reports.pdfFailed` (same meaning as `save.failed`). `MarcaAppPage` saves through `saveFiles` with `save.failed`; its double-tap guard is a ref (review fix: two taps in the same tick, before a render, used to start two shares), and `savingId` state only drives "Preparando…".
12. **Calendar: `addToCalendar(item, fallback, linkLabel)`** (`app/calendar.ts`) with the `baixarIcs.ts` mapping (all-day `startDay`/`endDay` with the exclusive end, else `start`/`end`; a non-http(s) meeting link is left out of `url` but stays in the notes). Outside the shell, or in a binary without `addCalendarEvent`, it runs the .ics fallback and resolves `'fallback'`. Deviation: `calendar.ts` stays React-free and never toasts; a `DENIED` rejection becomes `CalendarDeniedError`, and `calendarErrorKey(err)` gives `calendar.denied` or `calendar.failed` for the page to toast. `EventoAppPage` rethrows a native failure as that text (a failing .ics fallback keeps its own error); a cancel shows nothing.
13. **Links: `openExternal(url)` and `externalLinkProps(url)`** (`app/externalLink.ts`, the only file under `src/app/` allowed `'_blank'` and `window.open`). Shell: `openUrl` (Safari), https only, after `sanitizeExternalUrl`, never throws. Browser: `window.open(href, '_blank', 'noopener,noreferrer')`. `externalLinkProps` keeps `href`, `target`, `rel` and in the shell prevents the default and calls `openExternal`. `app/ui/openExternal.ts` lost `downloadFile` and now only re-exports `openExternal` as `openInNewTab` (its users go to Safari unchanged). Outside `src/app/`, the two content components app screens mount follow the same rule in the shell: `PageBlocks` (markdown `a` and `link` block) spreads `externalLinkProps`, and `RichTextTiptap` sets `openOnClick: false` and, read-only and in the shell only, delegates a left click on an `a[href]` to `openExternal` only when `sanitizeExternalUrl(href)` is not `#` (review fix: `mailto:` and `tel:` links, allowed by the link policy, keep their default action, which iOS hands to Mail or the dialer, instead of becoming dead taps; outside the shell the native anchor behaviour is unchanged). **Open owner decision: an `http://` link is a dead tap in the shell** (the default is prevented and `openExternal` refuses non-https), for example a Linha URL column with an http value; upgrading it to https is the alternative.
14. **Structural test `app/__tests__/noWebFileTricks.test.ts`** (TypeScript AST over every non-test file under `src/app/`, skipping `__tests__/` and `*.test.*`): fails on a JSX `download` attribute, an assignment to `.download` or `["download"]`, **`setAttribute('download', ...)`** (case-insensitive), `'_blank'` in any string or a JSX `target="_blank"`, `window.open` in any spelling, `navigator.share` with a `files` property, and any `URL.createObjectURL` not in the allowlist (empty). `navigator.share({ url })` (Post's link share) passes.
15. **Re-grep outside `src/app/` (ruling 15).** Still reachable in app mode and handled: `PageBlocks` and `RichTextTiptap` (rule 13); `geralDownload.ts` and `useReportPdf.ts` (shell branches above); `api.ts` `downloadAgendaIcs` only as the calendar fallback; `createObjectURL` in `useIdeiaForm`, `services/ideiaMedia.ts` and `services/referenceMedia.ts` are local previews, not saves. Not reachable in app mode: `PostCard`, `PostTile`, `ReferenceViewer`, `ReferenceTiles`, `PostDetailDialog`, `TopPostsRow`, `TopVideosRow`, `MarcaPage`, `IdeiasPage`, `LinhaCard`, `AgendaCardView` (web only since PR 9; `noWebLayoutInApp.test.ts` keeps them out).
16. **Placeholder icon and splash (ruling 16, as planned)**, produced once by a throwaway Node script outside the repo; only the PNGs are committed (1024 px opaque icon, 2732 px splashes).

Guards: `mobileHubProject.test.ts` (project values, Swift and TS parity, the wipe in `load()`, opaque icon); `appChunkBoundary.test.ts` (forbids `app/native/` along with `app/ui/`, `app/pages/` and the kit, fails on any non-type `@capacitor/*` import in a reached file, and checks `main.tsx` reaches `app/hubNative.ts`); `noWebFileTricks.test.ts`; `push.test.ts` pins the plugin proxy trap (`loadPushPlugin` returns `{ plugin }`, awaiting it never calls `then`).

Known gaps (not fixed in PR 10):

- **Swift `keychainSet` deletes, then adds.** A crash or a failed add between the two leaves no item. The fix is `SecItemUpdate` first and `SecItemAdd` only on `errSecItemNotFound`.
- **No closed allowlist on the native side.** `allowNavigation` covers the whole origin, and `openUrl`, `shareFiles` and the Keychain methods accept any https host and any account key the page passes. The web layer is the only filter today (`sanitizeExternalUrl`, the three `KEYCHAIN_*` constants).
- **A Keychain read slower than 3 s shows Entrar for that launch** (owner decision). Nothing is deleted, so the next launch finds the session again.

Ruling: `clearAppSession` on a 401 (`handleAppLoginRequired`, `AppEntryPage`) deliberately does **not** unregister APNs nor forget the stored push token. The device row cascades with the dead session, and the push claim only counts a device with a live session of the same e-mail, so no push reaches the device meanwhile. Keeping the token is what lets the next login register it again without a permission prompt (plan ruling 9, Review Focus 5).

Not verified (no Xcode, no device, no dev server in the coding sessions): that WKWebView honours a viewport meta changed after load (fallback `ios.contentInset: 'always'`); that `Capacitor.Plugins.MesaasHubNative` is populated for a plugin registered by `registerPluginInstance`; APNs registration timing; whether a cold-start `pushNotificationActionPerformed` is held until the listener attaches after render, and whether Capacitor redelivers the same action after a silent-update reload; what a `_blank` click does in Capacitor 8 (made irrelevant by `openUrl`); that the distribution archive re-signs `aps-environment` as production; that `@capacitor/push-notifications` (a root dependency, not declared by `apps/hub`) resolves for the Hub's lazy chunk in the Vite build; the "Preparando…" cell look; the Seus Hubs skip effect not re-reading the hold at run time (benign by ordering, unchecked in WebKit).

Part B results: none has been run yet. The owner fills this in after running the plan's Part B checklist on a real iPhone and iPad; it is the release gate of the native binary.

## As built: PR 11 (submission)

Plan: `docs/superpowers/plans/2026-11-30-hub-app-pr11-submission.md`. No migration and no new `hub-*` endpoint. Pieces: the Apple review login in `hub-auth`, the web banner that points to the App Store listing, and `apps/mobile-hub/APP_STORE.md`.

Rulings as built:

1. **Review login lives in the edge function.** `hub-auth` reads `HUB_APP_REVIEW_EMAIL` and `HUB_APP_REVIEW_CODE` per request through the dep `appReviewSecrets`, parsed by `parseAppReviewLogin` (email through `normalizeEmail`, code trimmed and tested with `/^\d{6}$/`). Either unset, empty or malformed turns it off. Inside the deferred block of `app_request_code`, for the review address the fixed code replaces the generated one, `hub_app_login_issue` still runs (eligibility, the 20 attempts per 24 h cap, retiring the old code and the 10 minute life stay in SQL), and the function returns before `hub_app_email_lang` and the send, so no email goes out. The answer bytes do not change and `app_verify_code` is untouched.
2. **Security trade-off.** A fixed code is a standing credential for one demo person. Guesses accumulate against the same value (20 per 24 h per email), and anyone who knows the address can lock the reviewer out for 24 h (recovery: `delete from hub_app_login_codes where email = '<review>'`). Nothing logs the email or the code. The secrets are set in prod only, with `--env-file`, for a review window, and unset after the decision (with `delete from hub_sessions where email = '<review>'`).
3. **The review address must be nobody else.** Eligibility is by email across every workspace (`_hub_app_email_listed`, `_hub_app_claimable`, `_hub_staff_user`), so an address that is also a person, a client email or a staff login elsewhere would open all of it with the fixed code. Code cannot test data: the address must also be on a domain we control or a reserved undeliverable one such as `.test`, because when the secrets are unset or malformed the path falls back to a random code emailed to that address and the demo person stays listed between reviews; the owner pre-check (one `hub_client_people` row for the demo client, zero `clientes.email` matches, zero `workspace_members` logins) is the gate.
4. **Banner.** `lib/appStoreBanner.ts` holds `HUB_APP_STORE_URL` (empty, so the banner ships dark), a strict App Store URL regex (a non-empty invalid value fails a test), the pure `shouldShowAppBanner` and the dismissal key `mesaas:hub-app-banner-dismissed` (per browser). `shell/AppStoreBanner.tsx` is mounted only in `HubShellWeb`, above `<Outlet />`, in flow (the web phone nav is a fixed header with its own spacer, so nothing is covered). Hidden for staff (`readOnly`), anonymous visitors (`person` null), app mode, any Capacitor shell, standalone, non-iOS browsers, a dismissed banner and an empty or invalid URL. iOS means an iPhone, iPad or iPod user agent, or iPadOS desktop mode (`MacIntel` with touch points). Copy is `hub.appBanner` in the `pt` and `en` `common.json`. Not Safari's Smart App Banner on purpose: it cannot be limited to signed-in people. Switching it on is a one-line PR that sets the constant; merge is the deploy.
5. **`APP_STORE.md`** was checked against the PR 10 shell: Info.plist usage strings, the `MesaasHubNative` plugin, the push types (including `linha_sent` and `briefing_question`) and the Ajustes groups. The push token is not declared in the privacy labels (owner decision, as for the staff app). Screenshots are pending.

Deploy order: `hub-auth` (with `--no-verify-jwt`) to staging and prod before merge (staging only to keep the bundles equal; it never gets the secrets), then merge (frontend, banner dark). Rollback: unsetting the two secrets is the instant off; rolling the function back is safe (the old one ignores them).

Not verified: the entitlement SQL case in `99_hub_app_login.sql` has never run locally (CI is its first run); the banner was exercised in jsdom only, never in real iOS Safari or the Simulator (user agent, `matchMedia` and `navigator.standalone` included, nor from in-app browsers such as Instagram); the review login has not been tried on a device.
