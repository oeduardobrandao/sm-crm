# Mesaas Hub iOS app

Capacitor 8 shell that loads the live Hub app mode (`https://www.mesaas.com.br/hub/app`), the
client-facing app. The Hub web app is the only UI; native code is limited to the
`MesaasHubNative` plugin (Keychain, share sheet, calendar, Settings, Safari) plus the push
notifications plugin. It is a trimmed copy of the staff app (`apps/mobile`): see
`apps/mobile/DECISIONS.md` for why the shell loads the live site instead of a bundled build.

| Value            | Hub app             | Staff app           |
| ---------------- | ------------------- | ------------------- |
| Bundle id        | `br.com.mesaas.hub` | `br.com.mesaas.app` |
| Start URL        | `/hub/app`          | `/dashboard`        |
| Plugin (JS name) | `MesaasHubNative`   | `MesaasNative`      |
| Keychain service | `br.com.mesaas.hub` | `br.com.mesaas.app` |

The contract test `apps/hub/src/app/__tests__/mobileHubProject.test.ts` pins these values, the
Info.plist usage strings, the opaque 1024 px icon and the parity between the Swift plugin methods
and `HubNativePlugin` in `apps/hub/src/app/hubNative.ts`. Design and rulings: "As built: PR 10" in
`docs/superpowers/specs/2026-11-27-hub-client-app-design.md`.

## What lives where

- **Native (this folder):** `ios/App/App/MesaasHubNativePlugin.swift` (Keychain items in the
  service `br.com.mesaas.hub`, accounts `mesaas.hub.session`, `mesaas.hub.pushToken`,
  `mesaas.hub.pendingLogout`; the `mesaas.hub.installed` flag wipes them after a reinstall),
  `MainViewController.swift` (registers the plugin), `Info.plist`, `App.entitlements`
  (`aps-environment`), icons and splash, and `www/offline.html` (shown when the site cannot load).
- **Web (`apps/hub/src/app/`):** the bridge `hubNative.ts`, the Keychain session
  (`keychainStore.ts`, `appSession.ts`), the exits `saveFile.ts`, `calendar.ts`,
  `externalLink.ts`, the logout `signOut.ts`, and the lazy `native/` folder (push registration,
  tap routing, the native boot). Every native branch is gated by `isHubAppNative()`, so the
  browser at `/hub/app` and the web Hub keep their own code paths.

## Setup

Requires Xcode and the repo's `npm ci` (this package is an npm workspace; its Capacitor
versions match `apps/mobile`).

```bash
cd apps/mobile-hub
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer   # if xcode-select points at the CLT
npm run sync     # cap sync ios
npm run open     # cap open ios, then Run in Xcode
```

From the repo root: `npm run sync -w @sm-crm/mobile-hub` and `npm run open -w @sm-crm/mobile-hub`.

### Simulator from the command line

```bash
cd apps/mobile-hub
npx cap sync ios
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
  -derivedDataPath ios/App/build/DerivedData build
xcrun simctl install booted ios/App/build/DerivedData/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch booted br.com.mesaas.hub
```

### Pointing a build at a local Hub

```bash
MESAAS_HUB_APP_URL=http://localhost:5175 npm run sync
```

The Hub dev server must run on :5175 (the port production CORS allows). An `http://` URL turns on
`cleartext`. Never archive or ship a build synced this way: sync again without the variable first.

## Before the first device build

1. **Register the App ID with Push Notifications.** In the Apple Developer account (team
   `44NSTUX8J9`), Certificates, Identifiers & Profiles > Identifiers: add the App ID
   `br.com.mesaas.hub` with the Push Notifications capability on. The APNs auth key the staff app
   uses (`APNS_KEY_ID`) covers every app of the team, so no new key is needed.
2. **Check `APNS_HUB_BUNDLE_ID`.** The `hub-push-cron` edge function sends with that secret as the
   APNs topic. It must be exactly `br.com.mesaas.hub`: a wrong value makes APNs answer
   `DeviceTokenNotForTopic`, which the cron treats as a dead token and disables every device until
   each app registers again. Confirm it before the first real send.
3. **`HUB_APP_LOGIN=on`** in the edge secrets, or `/hub/app` cannot sign anyone in.

## Release checklist

The release gate is **Part B** of `docs/superpowers/plans/2026-11-30-hub-app-pr10-shell.md`, run
by the owner on a real iPhone and a real iPad. A coding session never ticks it. In short:

- [ ] The three preconditions above hold.
- [ ] `npm run sync` without `MESAAS_HUB_APP_URL`; the release archive signs with the production
      `aps-environment`.
- [ ] Launch, splash and offline page, light and dark; safe areas in portrait, landscape and iPad.
- [ ] Keychain: session survives a relaunch; a reinstall and a logout both land on Entrar.
- [ ] Push: pre-prompt after a client login (never for staff), the 7-day snooze, a real push in
      sandbox and production, taps with the app killed, in the background and in the foreground,
      a push for a Hub the person lost, logout (also offline) stops pushes.
- [ ] Saving (photo, large video, carousel, report PDF, brand file) lands in Fotos or Arquivos;
      a dismissed sheet shows no error.
- [ ] Calendar on a timed and an all-day event; outside links open Safari; microphone, photo
      picker and camera prompts show the Info.plist strings.
- [ ] A push tap still lands on the right screen across a silent web deploy.

Then record the results in "As built: PR 10" ("Part B results") of the spec.

## When an App Store build is needed

Only when something under `apps/mobile-hub/` changes (plugins, Info.plist, icons, native code).
Web changes reach installed apps on the next Vercel deploy; merging a Hub PR never ships a binary.
