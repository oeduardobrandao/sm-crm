import type { CapacitorConfig } from '@capacitor/cli';

// The Mesaas Hub app loads the live Hub app mode (`/hub/app`) instead of a bundled build,
// the same choice as the staff app (apps/mobile/DECISIONS.md D3): every web deploy reaches
// installed apps without an App Store release. `www/` only holds the offline page shown when
// the site cannot load.
//
// MESAAS_HUB_APP_URL lets a developer point a Simulator build at a local or staging Hub
// (e.g. http://localhost:5175). Release builds must be synced without it.
const appUrl = process.env.MESAAS_HUB_APP_URL ?? 'https://www.mesaas.com.br';

const config: CapacitorConfig = {
  appId: 'br.com.mesaas.hub',
  appName: 'Mesaas Hub',
  webDir: 'www',
  server: {
    url: `${appUrl}/hub/app`,
    errorPath: 'offline.html',
    cleartext: appUrl.startsWith('http://'),
    // Only our own origin renders inside the app. Everything else opens outside the web view.
    // Capacitor matches allowNavigation against the URL's host WITHOUT the port
    // (CAPInstanceConfiguration.shouldAllowNavigation), so `localhost:5175` would never match.
    // The apex 308-redirects to www; listing it keeps absolute apex links in the app.
    allowNavigation: [new URL(appUrl).hostname, 'mesaas.com.br'],
  },
  ios: {
    // The Hub app pads itself with env(safe-area-inset-*); app mode adds viewport-fit=cover
    // to the viewport meta at boot (installAppAppearance).
    contentInset: 'never',
  },
  plugins: {
    SplashScreen: {
      // The remote Hub needs a moment on cold start. The Hub does not call
      // SplashScreen.hide(), so the splash always hides on this timer.
      launchAutoHide: true,
      launchShowDuration: 1500,
      launchFadeOutDuration: 200,
      showSpinner: false,
    },
    PushNotifications: {
      // How a push shows while the app is in the foreground. `alert` is deprecated
      // on iOS in favour of `banner` + `list`.
      presentationOptions: ['badge', 'sound', 'banner', 'list'],
    },
    Keyboard: {
      // Shrink the web view above the keyboard so composers and inputs stay visible.
      resize: 'native',
      resizeOnFullScreen: true,
    },
  },
};

export default config;
