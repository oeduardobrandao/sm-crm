# Mesaas Hub iOS app

Capacitor 8 shell that loads the live Hub app mode (`https://www.mesaas.com.br/hub/app`), the
client-facing app. The Hub web app is the only UI; native code is limited to the
`MesaasHubNative` plugin (Keychain, share sheet, calendar, Settings, Safari). It is a trimmed
copy of the staff app (`apps/mobile`): see `apps/mobile/DECISIONS.md` for why the shell loads
the live site instead of a bundled build.

| Value | Hub app | Staff app |
| --- | --- | --- |
| Bundle id | `br.com.mesaas.hub` | `br.com.mesaas.app` |
| Start URL | `/hub/app` | `/dashboard` |
| Plugin (JS name) | `MesaasHubNative` | `MesaasNative` |
| Keychain service | `br.com.mesaas.hub` | `br.com.mesaas.app` |

The contract test `apps/hub/src/app/__tests__/mobileHubProject.test.ts` pins these values.

## Run in the Simulator

```bash
cd apps/mobile-hub
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer   # if xcode-select points at the CLT
npx cap sync ios
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
  -derivedDataPath ios/App/build/DerivedData build
xcrun simctl install booted ios/App/build/DerivedData/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch booted br.com.mesaas.hub
```

Or `npm run open -w @sm-crm/mobile-hub` and press Run in Xcode.

To point a Simulator build at a local or staging Hub, sync with
`MESAAS_HUB_APP_URL=http://localhost:5175 npx cap sync ios` (the Hub dev server must run on
:5175, the port production CORS allows). Never ship a build synced that way.

## Before the first device build

1. **Register the App ID with Push Notifications.** In the Apple Developer account (team
   `44NSTUX8J9`), Certificates, Identifiers & Profiles > Identifiers: add the App ID
   `br.com.mesaas.hub` with the Push Notifications capability on. The APNs auth key the staff app
   uses (`APNS_KEY_ID`) covers every app of the team, so no new key is needed.
2. **Check `APNS_HUB_BUNDLE_ID`.** The `hub-push-cron` edge function sends with that secret as the
   APNs topic. It must be exactly `br.com.mesaas.hub`: a wrong value makes APNs answer
   `DeviceTokenNotForTopic`, which the cron treats as a dead token and disables every device.
3. **`HUB_APP_LOGIN=on`** in the edge secrets, or `/hub/app` cannot sign anyone in.

## When an App Store build is needed

Only when something under `apps/mobile-hub/` changes (plugins, Info.plist, icons, native code).
Web changes reach installed apps on the next Vercel deploy.
