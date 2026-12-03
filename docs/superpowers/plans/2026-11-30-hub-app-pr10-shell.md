# Hub app PR 10: the shell (`apps/mobile-hub`, Keychain, push, saving files, calendar)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Hub app runs inside its own Capacitor shell (`br.com.mesaas.hub`): the app session lives in the iOS Keychain, the device registers for the client's push and a tap opens the right Hub screen, every file the app saves goes through the native share sheet, "Adicionar ao calendário" opens the system event screen and outside links open in Safari. The browser at `/hub/app` and the web Hub keep working as today.

**Architecture:** A trimmed copy of the staff app (`apps/mobile`) with its own plugin `MesaasHubNative`. On the web side, one import-free bridge (`app/hubNative.ts`, a trimmed `apps/crm/src/native/mesaasNative.ts`) is the only native code the Hub entry reaches statically: `appSession.ts` reads the Keychain through it before the router mounts. Push (a trimmed `apps/crm/src/native/push.ts`), tap routing and the native boot load with `import()` only in the shell. Saving, the calendar and the link opener are three small React-free helpers that every app screen calls; a structural test keeps web download tricks out of `src/app/`.

**Tech Stack:** Capacitor 8.5.3 (SPM, iOS 16.2), Swift (`Security`, `EventKitUI`, `UIActivityViewController`), `@capacitor/push-notifications` 8.1.3 (already a root dependency), React 19, TanStack Query, `@mesaas/ios-kit`, i18n namespace `hubApp`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` sections 3 (one session, boot order, downloads table and rules, device checks), 4 (the shell), 8 (push in the app), Delivery order item 10, "As built: PR 2" ruling 6 and "As built: PR 3" rulings 2 and 5. Mockups: `hub-app-pr10-mockups.html` (scratchpad, to publish with the plan).

**Depends on:** PR 3 only for Tasks 1 to 5 (build now, in parallel with PRs 6 to 9). Task 6 rewires the call sites PRs 6, 7, 8 and 9 add, and runs against whichever of them are merged; the device gate (Part B) runs only after all four are merged and rewired.

**Two PRs.** PR 10a = Tasks 1 to 5 (mergeable on its own: it adds no rule that PR 6's staged `app/ui/openExternal.ts` would break). PR 10b = Tasks 6 and 7, opened after PR 9 merges (or rebased once per merged PR); it adds the structural test, so it can only land once every app call site is rewired.

## Global Constraints

- Frontend and native only. No migration, no edge function, no new `hub-*` endpoint: `hub-auth` already has `register_device`, `unregister_device`, `get_push_prefs`, `set_push_pref` (`supabase/functions/hub-auth/push-actions.ts`).
- The web Hub's existing tests pass **unmodified**, including `app/__tests__/appSession.test.ts`, `AjustesPage.test.tsx` (its "Sair" test asserts `logoutHub`, the cleared session and the cleared cache synchronously after the click), `AppEntryPage.test.tsx`, `HubShell.login.test.tsx`, `HubShell.staffMode.test.tsx`. Every native branch is gated by `isHubAppNative()` (`app/mode.ts`) and the browser branch keeps today's code path, synchronous where it is today.
- Chunk boundary (`__tests__/appChunkBoundary.test.ts`): the entry may statically reach only these new files: `app/hubNative.ts`, `app/keychainStore.ts`, `app/saveFile.ts`, `app/calendar.ts`, `app/externalLink.ts`, `app/signOut.ts`, `lib/webDownload.ts`. All are React-free, import no kit and no value from `@capacitor/*`. Everything under `app/native/` and `app/ui/` is lazy: `app/signOut.ts` (reached from `shell/HubShell.tsx`) loads `app/native/push.ts` only through `import()` inside its native branch.
- **Plugin proxy trap:** a Capacitor plugin object answers every property, `then` included. Never return or `await` a plugin object from an async function; wrap it (`{ plugin }`), as `apps/crm/src/native/push.ts` `loadPushPlugin` does. A test pins it (Task 3).
- No exported native helper ever rejects into a page except `saveFiles` (whose caller toasts) and `addToCalendar`; a broken bridge must never break login, logout or a page.
- Closed `api` mocks: `app/signOut.ts` touches `unregisterPushDevice` only inside the native branch, so page tests whose `vi.mock('../../api')` factory lacks it keep passing.
- Staff never registers: registration and the pre-prompt require an `app_hubs` entry with `role === 'client'` (the server accepts a staff member's e-mail + code session, so the gate is client side).
- Copy pt and en in `packages/i18n/locales/{pt,en}/hubApp.json`, identical shape. No em dashes. CSS only in `app/ui/hub-app.css` under `html[data-hub-app]`, classes `hub-app-`.
- Native files are copies of `apps/mobile` with every staff value replaced; `apps/mobile` itself is not edited.
- Implementers: no dev server, no Xcode build, no `cap sync`, no `supabase` command, no deploy, no commit beyond what the controller allows. Formatters scoped to the files each task owns.
- **A coding session never reports a Part B item as done.** It ends with the checklist unticked and says so.

## Rulings

1. **Bridge name.** Swift class `MesaasHubNativePlugin`, `jsName = "MesaasHubNative"` (the name `isHubAppNative()` looks for), `identifier = "MesaasHubNativePlugin"`. Keychain service `br.com.mesaas.hub`, install flag `mesaas.hub.installed` in `UserDefaults`; items stored `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. Keychain accounts: `mesaas.hub.session`, `mesaas.hub.pushToken`, `mesaas.hub.pendingLogout`.
2. **Keychain session store.** `app/keychainStore.ts` is a trimmed copy of `apps/crm/src/native/authStorage.ts` (`createNativeAuthStorage`: never rejects, tombstone on a failed delete, one-time move of a `localStorage` value into the Keychain). `appSession.ts` keeps its sync API; in the shell `setAppSession` / `clearAppSession` update memory at once and queue the Keychain write on **one promise chain** (a logout then a quick login can never land the remove after the set). `loadAppSession()` races the Keychain read against 3 s and never rejects: a timeout means "no session for this launch" (nothing is deleted; the next launch reads it again).
3. **Viewport.** `apps/hub/index.html` has no `viewport-fit=cover`, and with `contentInset: 'never'` every `env(safe-area-inset-*)` in `hub-app.css` (16 uses) would be 0 in the shell. `installAppAppearance()` appends `viewport-fit=cover` to the viewport meta in app mode only; the web Hub's meta is untouched. Unverified: that WKWebView honours a viewport meta changed after load (Part B checks it; the fallback is `ios.contentInset: 'always'` in `capacitor.config.ts`).
4. **Boot.** `main.tsx` order: app appearance → `await loadAppSession()` (Keychain in the shell) → query client → `setAppNavigator` → `prefetchHubShell` → render → `if (isHubAppNative()) void import('./app/native/nativeBoot').then((m) => m.startNativeShell(...))`. The splash hides by `launchAutoHide` (the Hub does not depend on `@capacitor/splash-screen`).
5. **Push registration.** On boot and on every session change to non-null (`subscribeAppSession`), if a client entry exists: register the Keychain token (`register_device` with `deviceInfo()`), then, with permission, `register()` to refresh it. At most one `register_device` per distinct token per app start (the device actions share 30 per 10 min per IP). A `registration` event with a token different from the stored one registers the new token, then best-effort `unregister_device` of the old, then stores the new.
6. **Pre-prompt.** A kit `BottomSheet` (`app/ui/PushPrePrompt.tsx`) mounted by `HubAppShell`, shown when: shell, session, a client entry, `viewer.kind !== 'staff'`, permission `prompt`, snooze expired. "Agora não" and any dismissal snooze 7 days (`localStorage['mesaas:hub-app-push-snooze']`). Ajustes gets a trimmed `PushPermissionRow` (`app/ui/PushPermissionCell.tsx`): undecided "Ativar", denied "Abrir Ajustes" (`openSettings`), hidden when granted, staff-only or outside the shell.
7. **Tap.** The listener **parks first** (`sessionStorage['mesaas:hub-app-push-tap']`, `{ clienteId, path, at }`, 10 min TTL), routes, and clears **synchronously right after issuing** the navigate (never after awaiting it: with a deploy pending, `installSilentUpdate` turns a PUSH to another pathname into `location.assign`, and a tap still parked would route again after that load); `startNativeShell` consumes a parked tap before attaching the listener (a tap caught by a page that a silent update then reloaded). No session: the tap is dropped. Hub lookup: the cached `['hub-account-hubs']` answer, else one fresh `fetchQuery` (`staleTime: 0`); the first entry with that `cliente_id` and a `hubPathOf()`; none → `/hub/app` with `{ fromHub: true }` (Seus Hubs, no auto-skip). The path is accepted only if it matches `^[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9_=&-]*)?$` (or is empty), and resolving it under the Hub base keeps the base prefix. Navigation is a PUSH (`router.navigate(to)`), so the shell's back target works.
8. **Logout** is one helper, `signOutApp(session, after)`, used by the three app sign-out sites (`AjustesPage` `signOut`, `AppEntryPage` `signOut`, `HubShell` app `signOut`). Browser: today's code, synchronous (`logoutHub` fire-and-forget, clear, `after()`). Shell: `unregister_device` (stored token) → `logout`, awaited with a 4 s budget (the Ajustes cell reads "Saindo…"), then the local `PushNotifications.unregister()` (through `import()`), then clear the session, then `after()`. If the server steps fail, the old session goes to `mesaas.hub.pendingLogout` and `startNativeShell` retries `logout` on the next start (the cascade removes that session's devices). The push token stays in the Keychain only if `unregister_device` failed.
9. **Session expired while registered:** nothing to unregister (the device row cascades with the session). `handleAppLoginRequired` clears as today; the next login re-registers the stored token through rule 5.
10. **`saveFiles(items, opts?)`** in the shell calls `shareFiles` (https URLs and names, no bytes over the bridge) and resolves `'shared'` or `'cancelled'` (a dismissed sheet is never an error); it **rejects** on failure and the caller toasts. Outside the shell it runs `opts.web` if given, else `lib/webDownload.ts` `downloadViaAnchor` per item (today's `<a download target=_blank>` of `MarcaPage` and the PDF links). The native download has no byte progress (the Swift side resolves when the sheet closes), so app buttons show an indeterminate "Preparando…" state from the tap until the promise settles; the browser keeps the percent where it has one.
11. **Post media:** `lib/geralDownload.ts` `downloadGeralContent` gets one branch at the top: in the shell, `saveFiles` with every downloadable media URL, one item each, named by `downloadFileName`, no zip, no caption file. This also covers `GeralDownload` and `PostDownloadButton` inside the web `PostDetailDialog` that the Post screen still opens until PR 9.
12. **Calendar:** `addToCalendar(item, fallback, linkLabel)` (`app/calendar.ts`) maps an `AgendaItemBase` to `addCalendarEvent` (title, notes = `descricao` + the meeting-link line, location, url, all-day `startDay`/`endDay` from `data_inicio_local`/`data_fim_local` with the exclusive end, else `start`/`end`), the same mapping as `apps/crm/src/pages/calendario/agenda/baixarIcs.ts`; outside the shell it calls `fallback` (`downloadAgendaIcs`). `DENIED` toasts `calendar.denied`.
13. **Links:** no `target="_blank"` and no `window.open` under `src/app/` except `app/externalLink.ts`: `openExternal(url)` (shell: `openUrl`, https only, after `sanitizeExternalUrl`; browser: `window.open(href, '_blank', 'noopener,noreferrer')`, the feature string `PostAppPage` uses today) and `externalLinkProps(url)` (`href`, `target: '_blank'`, `rel: 'noopener noreferrer'`, which `LinhaItemSheet.test.tsx` asserts, and an `onClick` that in the shell prevents the default and calls `openExternal`). Unverified: what Capacitor 8 does with a `_blank` click (Safari, the web view, or nothing); the Ajustes privacy link is on `www.mesaas.com.br`, inside `allowNavigation`, so it might even replace the app. `openUrl` makes the answer irrelevant.
14. **Structural test** (`app/__tests__/noWebFileTricks.test.ts`, TypeScript AST over every non-test file under `src/app/`): fails on a JSX `download` attribute, an assignment to `.download`, the string `'_blank'` or a JSX `target="_blank"`, a call to `window.open`, `navigator.share` with a `files` property, and any `URL.createObjectURL` not in an allowlist with a reason (starts empty). `app/externalLink.ts` is the only file allowed `'_blank'` and `window.open`.
15. **Web pages still mounted in app mode** (`STILL_WEB` in `appNativeRoutes.test.tsx`, and the web `PostDetailDialog` / `MaterialRequestDialog` until PR 9) live outside `src/app/` and are not seen by rule 14; their downloads and `_blank` links stay broken in the shell until their native PR lands. This is why Part B waits for PRs 6 to 9.
16. **Placeholder icon:** 1024 px, opaque, ink ground `#12151a` with a white geometric "H" and a `#4fc3a6` dot; splash light `#f2f2f7` / dark `#0a0c0f` with the same mark centred at 220 px. Produced once by a throwaway Node script (zlib PNG encoder) kept outside the repo; only the PNGs are committed.

## Review Focus

1. **A tap during a silent-update reload or before the router exists:** the parked tap survives the reload, is routed once, and a second boot does not navigate again. Test in Task 3 (`pushTap.test.ts`).
2. **The Keychain outlives a reinstall and a failed delete:** the native wipe runs in `load()` (contract test, Task 1); a failed `keychainRemove` at logout leaves a tombstone so the old session never comes back on the next launch; a set followed at once by a clear ends empty. Test in Task 2.
3. **Logout offline:** the phone must not keep receiving the previous person's pushes. Order is unregister → logout → local unregister → clear; a timeout writes the pending logout, retried once at the next start. Test in Task 4.
4. **Token rotation and the re-register budget:** a new APNs token registers, then unregisters the old; two starts with the same token send one `register_device` each, never two per start. Test in Task 3.
5. **A push for a Hub the person lost** (removed, paused, or a session expired while the device was registered): one fresh `app_hubs` refetch, then Seus Hubs with `fromHub`; with no session, the tap is dropped and the entry shows; after logging in again the stored token is registered without a new prompt. Test in Task 3.

## File map

`apps/mobile-hub/` (new; source → copy of): `package.json` (`@sm-crm/mobile-hub`, same versions as `apps/mobile/package.json`), `capacitor.config.ts`, `README.md`, `www/offline.html`, `ios/.gitignore`, `ios/debug.xcconfig`, `ios/App/App.xcodeproj/**`, `ios/App/CapApp-SPM/**` (verbatim: the `../../../../../node_modules` paths have the same depth), `ios/App/App/{AppDelegate,SceneDelegate,MainViewController}.swift`, `ios/App/App/MesaasHubNativePlugin.swift` (from `MesaasNativePlugin.swift`), `Info.plist`, `App.entitlements`, `Assets.xcassets/**`, `Base.lproj/*.storyboard`.

Web, new: `apps/hub/src/app/{hubNative,keychainStore,saveFile,calendar,externalLink,signOut}.ts`, `app/native/{push,pushTap,nativeBoot}.ts`, `app/ui/{PushPrePrompt,PushPermissionCell}.tsx`, `apps/hub/src/lib/webDownload.ts`, tests beside each. Modified: `app/appSession.ts`, `app/appAppearance.ts`, `main.tsx`, `api.ts` (two functions), `lib/geralDownload.ts`, `app/pages/{AjustesPage,PostAppPage}.tsx`, `app/pages/entry/AppEntryPage.tsx`, `app/pages/aprovacoes/LinhaItemSheet.tsx`, `shell/HubShell.tsx` (app `signOut` only), `app/ui/HubAppShell.tsx` (mount the pre-prompt), `__tests__/appChunkBoundary.test.ts`, `hubApp.json` ×2, `eslint.config.js`, `package-lock.json`.

Monorepo config (evidence read): root `workspaces: ["apps/*", ...]` picks the package up, so `package-lock.json` must gain the `apps/mobile-hub` entry and the `node_modules/@sm-crm/mobile-hub` link (`npm install --package-lock-only`), or `npm ci` fails in CI and on Vercel. `eslint.config.js` ignores add `'apps/mobile-hub/ios/'` (`cap sync` copies the web assets into `ios/App/App/public`). `capacitor.config.ts` is under `format:check`'s `apps/**/*.{ts,tsx}` and must be prettier-clean. No change to the five `tsc` projects (`apps/hub/tsconfig.json` includes `src` only; root `tsconfig.json` includes `src`), `vitest.config.ts` (its `apps/**/__tests__/**` glob already covers the new tests), `.github/workflows/ci.yml` or `vercel.json`.

---

## Part A: what a coding session builds and unit-tests

### Task 1: `apps/mobile-hub` as text, and its contract test

**Files:** everything under `apps/mobile-hub/` above; `eslint.config.js`; `package-lock.json`; create `apps/hub/src/app/__tests__/mobileHubProject.test.ts`.

Values: `appId: 'br.com.mesaas.hub'`, `appName: 'Mesaas Hub'`, `webDir: 'www'`, `const appUrl = process.env.MESAAS_HUB_APP_URL ?? 'https://www.mesaas.com.br'`, `server.url: \`${appUrl}/hub/app\``, `errorPath: 'offline.html'`, `cleartext: appUrl.startsWith('http://')`, `allowNavigation: [new URL(appUrl).hostname, 'mesaas.com.br']`, `ios.contentInset: 'never'`, plugins block identical to the staff app. pbxproj: `PRODUCT_BUNDLE_IDENTIFIER = br.com.mesaas.hub` (Debug and Release), `DEVELOPMENT_TEAM = 44NSTUX8J9`, `IPHONEOS_DEPLOYMENT_TARGET = 16.2`, `TARGETED_DEVICE_FAMILY = "1,2"`, `MARKETING_VERSION = 1.0.0`, `CURRENT_PROJECT_VERSION = 1`, and the four `MesaasNativePlugin.swift` references renamed. Plugin: the staff Swift file with `keychainService = "br.com.mesaas.hub"`, `installedFlag = "mesaas.hub.installed"`, log prefix `MesaasHubNative:`, temp folder `mesaas-hub-share`, all eight methods kept. `MainViewController`: `registerPluginInstance(MesaasHubNativePlugin())`, link preview off, back/forward swipe on, background `#f2f2f7` light / `#0a0c0f` dark. `Info.plist`: `CFBundleDisplayName` "Mesaas Hub", `ITSAppUsesNonExemptEncryption` false, orientations as the staff app, and (pt-BR) `NSPhotoLibraryAddUsageDescription` "O Mesaas Hub salva na sua galeria as imagens e os vídeos que você baixa dos posts.", `NSPhotoLibraryUsageDescription` "O Mesaas Hub abre suas fotos para você anexar referências e imagens às ideias.", `NSCameraUsageDescription` "O Mesaas Hub usa a câmera para você fotografar e enviar referências e ideias à sua agência.", `NSMicrophoneUsageDescription` "O Mesaas Hub usa o microfone para você responder ao briefing e às ideias por áudio.", `NSCalendarsUsageDescription` "O Mesaas Hub adiciona ao seu calendário os compromissos da agenda que você escolher.". Entitlement `aps-environment` `development` (as the staff app; that the distribution archive re-signs it as production is unverified, Part B checks it). `offline.html`: "Sem conexão", "Não foi possível carregar o Mesaas Hub. Confira sua internet e tente de novo.", "Tentar novamente" → `https://www.mesaas.com.br/hub/app`, kit ground colours. README: the staff recipe with `apps/mobile-hub`, `br.com.mesaas.hub`, `MESAAS_HUB_APP_URL=http://localhost:5175`, plus "Register the App ID with Push Notifications" and the `APNS_HUB_BUNDLE_ID` check.

- [ ] **Step 1:** `mobileHubProject.test.ts` reads the files as text: config has the values above and no `br.com.mesaas.app` or `/dashboard`; Swift `jsName = "MesaasHubNative"`, its `CAPPluginMethod` list is exactly the eight staff method names (the parity with the TS interface is added in Task 2), `load()` calls the wipe, the service is the bundle id, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` present; `Info.plist` has the five usage keys, the display name and the encryption key; entitlements have `aps-environment`; pbxproj has the bundle id twice, team, 16.2, and no `MesaasNativePlugin.swift`; the icon PNG is 1024×1024 with colour type 2 (no alpha), read from the IHDR; `offline.html` is `lang="pt-BR"` and retries `/hub/app`. FAIL.
- [ ] **Step 2:** Create the files (copy, then replace), generate the PNGs (ruling 16), add the eslint ignore, `npm install --package-lock-only`. PASS. `npm run lint` and `npx prettier --check apps/mobile-hub/capacitor.config.ts` green.

### Task 2: the bridge, the Keychain session and the boot

**Files:** create `app/hubNative.ts`, `app/keychainStore.ts`, tests `app/__tests__/hubNative.test.ts`, `keychainStore.test.ts`, `appSession.native.test.ts`; modify `app/appSession.ts`, `app/appAppearance.ts` (+ its test), `main.tsx`, `__tests__/appChunkBoundary.test.ts`.

```ts
// app/hubNative.ts (import-free except isHubAppNative from ./mode)
export interface HubNativePlugin { keychainGet(o: { key: string }): Promise<{ value: string | null }>; keychainSet(o: { key: string; value: string }): Promise<void>; keychainRemove(o: { key: string }): Promise<void>; deviceInfo(): Promise<{ pushEnvironment: 'sandbox' | 'production'; appVersion: string }>; openSettings(): Promise<void>; openUrl(o: { url: string }): Promise<void>; shareFiles(o: { files: { url: string; filename: string }[] }): Promise<{ completed: boolean }>; addCalendarEvent(o: { title: string; notes?: string; location?: string; url?: string; allDay: boolean; startDay?: string; endDay?: string; start?: string; end?: string }): Promise<{ saved: boolean }>; }
export const KEYCHAIN_SESSION = 'mesaas.hub.session'; export const KEYCHAIN_PUSH_TOKEN = 'mesaas.hub.pushToken'; export const KEYCHAIN_PENDING_LOGOUT = 'mesaas.hub.pendingLogout';
export function getHubNative(): HubNativePlugin | null;          // null unless isHubAppNative()
export function hasHubNativeMethod(m: keyof HubNativePlugin): boolean; // from PluginHeaders, like hasMesaasNativeMethod
// app/keychainStore.ts
export interface KeychainStore { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void> }
export function createKeychainStore(getKeychain: () => Pick<HubNativePlugin, 'keychainGet' | 'keychainSet' | 'keychainRemove'> | null, legacy: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): KeychainStore;
// app/appSession.ts (additions; existing exports unchanged)
export function subscribeAppSession(cb: (token: string | null) => void): () => void;
export function appSessionSettled(): Promise<void>; // the queued Keychain writes
```

- [ ] **Step 1:** Tests: `getHubNative` null on the web, with only `MesaasNative` (staff app) and without `isNativePlatform`; `hasHubNativeMethod` reads `PluginHeaders`. `keychainStore`: the CRM `authStorage.test.ts` cases with the keys renamed (never rejects, tombstone, migration). `appSession.native.test.ts` (Capacitor stub with a fake Keychain): load reads the Keychain, not `localStorage`; a hanging `keychainGet` resolves `loadAppSession` to null after 3 s (fake timers) without deleting; `setAppSession('A'); clearAppSession(); setAppSession('B')` ends with `B` in the Keychain and in memory, in call order; a failed remove leaves a tombstone and the next load returns null (Review Focus 2); subscribers hear set and clear. `appAppearance.test.ts`: app mode adds `viewport-fit=cover` once, keeps the other parts of the meta. `mobileHubProject.test.ts` gains: the Swift `CAPPluginMethod` names equal the method names of `HubNativePlugin` (parsed from `app/hubNative.ts`). Chunk boundary: add `src/app/native/` to `FORBIDDEN_PREFIXES`, a case failing on a non-`import type` `@capacitor/*` declaration in any reached file, and a positive check that `app/hubNative.ts` is reached. FAIL.
- [ ] **Step 2:** Implement; `main.tsx` per ruling 4 (the `import('./app/native/nativeBoot')` line lands in Task 3). Run `appSession.test.ts` unmodified, the new tests and the boundary test. PASS.

### Task 3: push logic, tap routing and the native boot

**Files:** create `app/native/push.ts`, `app/native/pushTap.ts`, `app/native/nativeBoot.ts`, tests `app/native/__tests__/push.test.ts`, `pushTap.test.ts`, `nativeBoot.test.ts`; modify `api.ts`, `main.tsx`.

```ts
// api.ts (postWith('hub-auth', …, { ...LOGIN_REQUEST, session }))
export function registerPushDevice(session: string, d: { token: string; platform: 'ios'; environment: 'sandbox' | 'production'; appVersion: string }): Promise<void>; // body app_version
export function unregisterPushDevice(session: string, token: string): Promise<void>;
// app/native/push.ts (trimmed apps/crm/src/native/push.ts)
export type PushPermission = 'granted' | 'denied' | 'prompt';
export const PRE_PROMPT_SNOOZE_KEY = 'mesaas:hub-app-push-snooze'; export const PRE_PROMPT_SNOOZE_MS = 604_800_000;
export interface PushDeps { getSession(): string | null; canReceive(): Promise<boolean> } // canReceive: an app_hubs entry with role 'client'
export function isHubPushAvailable(): boolean;
export function getPushPermission(): Promise<PushPermission>;
export function enablePush(deps: PushDeps): Promise<'granted' | 'denied'>;
export function syncPush(deps: PushDeps): Promise<void>;
export function onRegistration(token: string, deps: PushDeps): Promise<void>;
export function attachPushListeners(onTap: (data: unknown) => void, deps: PushDeps): Promise<() => Promise<void>>;
export function unregisterLocalPush(): Promise<void>;
export function shouldShowPrePrompt(p: PushPermission, snoozedUntil: number | null, now: number): boolean;
export function readPrePromptSnooze(): number | null; export function snoozePrePrompt(now: number): void;
// app/native/pushTap.ts
export const PUSH_TAP_KEY = 'mesaas:hub-app-push-tap'; export const PUSH_TAP_TTL_MS = 600_000;
export interface PushTap { clienteId: number; path: string; at: number }
export function parsePushTap(data: unknown, now: number): PushTap | null; // cliente_id number or digit string
export function hubTapTarget(hubBase: string, path: string): string | null;
export function parkPushTap(t: PushTap): void; export function readParkedTap(now: number): PushTap | null; export function clearParkedTap(): void;
export function routePushTap(t: PushTap, deps: { getSession(): string | null; hubs(fresh: boolean): Promise<HubAccountHubs>; navigate(to: string, state?: unknown): void }): Promise<void>;
// app/native/nativeBoot.ts
export function startNativeShell(deps: { queryClient: QueryClient; navigate: (to: string, state?: unknown) => void }): Promise<void>;
```

- [ ] **Step 1:** `pushTap.test.ts`: every path `hub-push-cron/handler.ts` emits is accepted (`aprovacoes/12`, `postagens/12`, `aprovacoes?aba=linha`, `mensagens`, `aprovacoes?aba=material&pedido=5`, `briefing`, `agenda?ocorrencia=9`, `relatorios/2026-11`, `aprovacoes`, `postagens`, `agenda`, `relatorios`, empty) and `/x`, `//evil.com`, `../x`, `a/../../b`, `https://evil.com`, `javascript:alert(1)`, `a\b`, `%2e%2e/x`, ` x`, `x#y` are refused; a cached hub routes to `/<slug>/hub/<token>/<path>` without a fetch; a missing hub triggers exactly one fresh fetch, then routes or lands on `/hub/app` with `{ fromHub: true }` (paused and unavailable entries count as missing); no session drops and clears; parked tap read after a simulated reload routes once and is cleared, a second read returns null, an expired one is ignored; a `navigate` that never returns control (simulating the silent-update `location.assign`) still leaves no parked tap, because the clear runs synchronously after the call is issued (Review Focus 1, 5). FAIL.
- [ ] **Step 2:** `push.test.ts` (fake Capacitor with `MesaasHubNative` and `PushNotifications`, `vi.mock('@capacitor/push-notifications')`): `loadPushPlugin` result is `{ plugin }` and awaiting it never calls `plugin.then` (proxy trap); `syncPush` with no session or no client entry sends nothing and never calls `register()`; with both, one `registerPushDevice` with the Keychain token and `deviceInfo()` values, then `register()` only when granted; the `registration` event for the same token does not send a second call in that start; a different token registers the new, unregisters the old, stores the new (Review Focus 4); a staff-only account never registers; `shouldShowPrePrompt` and the snooze match the CRM rules; every function resolves when the bridge throws. FAIL.
- [ ] **Step 3:** `nativeBoot.test.ts`: retries a pending logout once and clears it on success; consumes a parked tap before attaching; a session change to non-null calls `syncPush`; after a 401 cleared the session and a new login stored another, the stored push token is registered again without a pre-prompt (Review Focus 5). FAIL, implement all three files and the two api functions, wire `main.tsx`. PASS.

### Task 4: pre-prompt, Ajustes permission cell, one logout

**Files:** create `app/ui/PushPrePrompt.tsx`, `app/ui/PushPermissionCell.tsx`, `app/signOut.ts`, tests `app/ui/__tests__/PushPrePrompt.test.tsx`, `PushPermissionCell.test.tsx`, `app/__tests__/signOut.test.ts`; modify `HubAppShell.tsx` (mount, one line), `AjustesPage.tsx`, `AppEntryPage.tsx`, `HubShell.tsx` (app `signOut`), `hubApp.json` ×2.

```ts
export function signOutApp(session: string | null, after: () => void): void; // browser: synchronous; shell: async steps then after()
```
Keys (pt; en mirrors): `"push": { "promptTitle": "Receber avisos no celular?", "promptBody": "Avisamos quando houver algo para aprovar, uma mensagem nova ou um compromisso chegando.", "promptAllow": "Ativar avisos", "promptLater": "Agora não", "offTitle": "Avisos desligados neste aparelho", "offEnable": "Ativar", "offSettings": "Abrir Ajustes" }`, `"settings": { "signingOut": "Saindo…" }` (merged into the existing object).

- [ ] **Step 1:** Tests: the sheet opens only under ruling 6 (each condition flipped closes it, staff viewer included); "Ativar avisos" calls `enablePush`, "Agora não" and a swipe snooze. The cell: hidden when granted, outside the shell and staff-only; "Abrir Ajustes" calls `openSettings`; returning to the tab rechecks (`visibilitychange`). `signOut.test.ts`: browser path calls `logoutHub` and `after` synchronously and nothing native; shell path calls `unregisterPushDevice(session, token)` before `logoutHub(session)`, then `unregisterLocalPush`, then clears, then `after`; a hung network clears after 4 s and stores `mesaas.hub.pendingLogout`; a failed unregister keeps the push token, a successful one removes it (Review Focus 3). FAIL.
- [ ] **Step 2:** Implement; the three sign-out sites call `signOutApp(session, () => { /* their existing clear + navigate */ })`. Run the new tests plus `AjustesPage.test.tsx`, `AjustesPage.toast.test.tsx`, `AppEntryPage.test.tsx`, `HubShell.login.test.tsx`, `HubShell.staffMode.test.tsx` unmodified. PASS.

### Task 5: saving, calendar, links, and today's app call sites

**Files:** create `app/saveFile.ts`, `app/calendar.ts`, `app/externalLink.ts`, `lib/webDownload.ts` and tests for each helper (the structural test waits for Task 6); modify `lib/geralDownload.ts` (+ test), `app/pages/PostAppPage.tsx`, `app/pages/AjustesPage.tsx` (privacy link), `app/pages/aprovacoes/LinhaItemSheet.tsx`, `hubApp.json` ×2.

```ts
export type SaveOutcome = 'shared' | 'cancelled' | 'saved';
export function saveFiles(items: { url: string; filename: string }[], opts?: { web?: () => Promise<unknown> }): Promise<SaveOutcome>; // rejects on failure
export function fileNameFor(name: string, url: string): string;  // adds the URL's extension when the name has none; strips / \ :
export function downloadViaAnchor(url: string, filename: string): void; // lib/webDownload.ts
export function addToCalendar(item: AgendaItemBase, fallback: () => Promise<void>, linkLabel: string): Promise<'added' | 'cancelled' | 'fallback'>;
export function openExternal(url: string): void;
export function externalLinkProps(url: string): { href: string; target: '_blank'; rel: 'noopener noreferrer'; onClick: (e: { preventDefault(): void }) => void };
```
Keys: `"save": { "preparing": "Preparando…", "failed": "Não foi possível baixar agora. Tente de novo." }`, `"calendar": { "denied": "Permita o acesso ao Calendário nos Ajustes do aparelho.", "failed": "Não foi possível adicionar ao calendário." }`.

- [ ] **Step 1:** Tests: `saveFiles` in the shell passes the exact items to `shareFiles`, `{ completed: false }` is `'cancelled'` with no toast, a rejection rejects; outside the shell it calls `opts.web` or one anchor per item; an empty list resolves `'saved'` and calls nothing. `downloadGeralContent` in the shell: one `shareFiles` call with one item per media, names from `downloadFileName`, no `fetch`, no `jszip` import. `addToCalendar`: timed and all-day payloads (exclusive end kept), `saved: false` is `'cancelled'`, outside the shell calls `fallback`. `openExternal` refuses `javascript:`; `externalLinkProps().onClick` prevents the default only in the shell. FAIL.
- [ ] **Step 2:** Rewire: `PostAppPage` "Ver no Instagram/TikTok" → `openExternal`; its download cell shows `save.preparing` with no percent in the shell; the Ajustes privacy link and `LinhaItemSheet` `ExtraValue` → `externalLinkProps`. PASS, with `PostAppPage.test.tsx`, `AjustesPage.test.tsx` and `LinhaItemSheet.test.tsx` unmodified (the last asserts `target="_blank"` and `rel="noopener noreferrer"`, which `externalLinkProps` keeps).

### Task 6: rewire PRs 6 to 9, then the structural test (PR 10b)

**Files (only those that exist on `main` when this runs):** create `app/__tests__/noWebFileTricks.test.ts` (ruling 14). PR 6: `app/pages/MarcaAppPage.tsx` (`downloadFile(...)` → `saveFiles([{ url, filename: fileNameFor(f.name, url) }])` with `toast.error(t('save.failed'))`), `app/pages/EventoAppPage.tsx` (`executar('ics', baixarIcs)` → `executar('ics', () => addToCalendar(item, baixarIcs, tA('google.linkReuniao', 'Link da reunião')))`; `openInNewTab` → `openExternal`), `app/ui/openExternal.ts` (delete `downloadFile`; `openInNewTab` re-exports `openExternal`, and its test drops the anchor case). PR 7: `useReportPdf` (signature unverified: PR 7 is unbuilt; its plan names `useReportPdf(token): { download(month), pendingMonth }` in `hooks/useReportPdf.ts`) gains an injected `save?: (url: string, filename: string) => Promise<unknown>` (hooks never import `src/app/`); `RelatoriosAppPage` and `RelatorioLegacyAppPage` pass `(url, f) => saveFiles([{ url, filename: f }])`. PR 8 and PR 9: grep their app pages for the forms of ruling 14 and route each through the three helpers.

- [ ] **Step 1:** For each merged PR, the owning page test gains: the save or calendar path calls the bridge in the shell and the web path outside it; a dismissed sheet shows no toast; a failure toasts. Then write the structural test: it fails on fixture sources for each banned form and passes over the whole `src/app/`. Re-grep the Hub (`\.download\b`, `createObjectURL`, `navigator\.share`, `_blank`, `window\.open`) and record in "As built" every hit outside `src/app/` with whether it is still reachable in app mode.

### Task 7: docs and gates

- [ ] **Step 1:** Spec "As built: PR 10" (rulings 2 to 16, and Part B results as reported by the owner), `CLAUDE.md` one bullet (the plugin name and Keychain accounts, the static-file list of the chunk boundary, `saveFiles` / `addToCalendar` / `openExternal` as the only exits, the structural test, the logout order and pending logout, the pre-prompt gate, "Part B is a release gate"), `apps/mobile-hub/README.md` final.
- [ ] **Step 2:** Gates, all green: `npm run lint`, `npm run format:check`, the five `tsc` commands of `CLAUDE.md`, `npm run test`, `TZ=UTC npx vitest run apps/hub`.

## Execution order

Task 1, then Task 2 (its parity assertion reads Task 1's Swift file), then Task 3, then Tasks 4 and 5 in parallel (disjoint files except `hubApp.json` and `AjustesPage.tsx`: Task 4 owns both and Task 5 runs its two edits after it). Task 6 per merged PR. Task 7 last. Shared with PRs 6 to 9: only `hubApp.json`, `HubAppShell.tsx` (one line), `CLAUDE.md` and the spec; rebase keeps both sides.

---

## Part B: the owner's real-device checklist (release gate, never ticked by a coding session)

Preconditions: PRs 6 to 9 merged and Task 6 run; `HUB_APP_LOGIN=on`; App ID `br.com.mesaas.hub` registered with Push Notifications under team `44NSTUX8J9`; `APNS_HUB_BUNDLE_ID=br.com.mesaas.hub` confirmed before the first real send (a wrong value disables every device).

- [ ] `npx cap sync ios` in `apps/mobile-hub`, Xcode build and run on a real iPhone and a real iPad (automatic signing); the release archive signs with the production `aps-environment`.
- [ ] Launch: splash with the placeholder icon, no white flash in light and dark; the home-screen icon is not the staff app's; airplane mode shows the offline page and "Tentar novamente" recovers.
- [ ] Safe areas: nav bar and tab bar clear the notch and the home indicator (ruling 3), portrait and landscape, iPad.
- [ ] Keychain: log in, kill, reopen: still in. Delete the app, reinstall: Entrar, not the old session. Log out, reopen: Entrar.
- [ ] Push: pre-prompt after login, "Agora não" then reopen within 7 days shows nothing; "Ativar avisos" shows the system dialog; a real push (sandbox from Xcode, production from TestFlight) shows the client's name as title; single and collapsed bodies; a tap from the lock screen with the app killed, in the background and in the foreground opens the right screen; a push for a Hub the person was removed from opens Seus Hubs; denied permission then "Abrir Ajustes" reaches the app's settings; logging out (also in airplane mode) stops pushes; a staff login never shows the pre-prompt.
- [ ] Saving, each landing in Fotos or Arquivos, on iPhone and iPad (iPad: the sheet anchors without a crash): a photo, a video over 100 MB ("Salvar vídeo"), a carousel (all slides in one sheet), a report PDF, a brand file. Dismissing the sheet shows no error. Airplane mode mid-download toasts.
- [ ] Calendar: "Adicionar ao calendário" on a timed and an all-day event opens the system screen with the right dates (iOS 16 asks for calendar access once).
- [ ] Each outside link opens Safari and the app stays where it was: "Ver no Instagram", "Ver no TikTok", Google Agenda, meeting link, privacy policy, a Linha URL column, links inside Páginas and messages; "Compartilhar" on a post opens the share sheet or copies the link.
- [ ] Microphone (Briefing and Ideias audio), photo picker and camera for references and ideias: the permission prompts carry the Info.plist strings and recording works.
- [ ] Silent update: with the app open across a web deploy, a push tap still lands on the right screen.
