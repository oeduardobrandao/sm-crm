// Must stay the first import: it strips the dev #staff= handoff before './router' is created.
import './lib/staffHandoffBoot';
// Second: sets the app mode flag (on /hub/app) before any module reads it at boot.
import './app/appBoot';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Analytics } from '@vercel/analytics/react';
import {
  installDeployRecovery,
  installSilentUpdate,
  installTranslateGuard,
} from '@mesaas/app-lifecycle';
import { initI18n, migrateLegacyLanguageKey } from '@mesaas/i18n';
import ptCommon from '../../../packages/i18n/locales/pt/common.json';
import enCommon from '../../../packages/i18n/locales/en/common.json';
import ptHubHome from '../../../packages/i18n/locales/pt/hubHome.json';
import enHubHome from '../../../packages/i18n/locales/en/hubHome.json';
import ptHubPostCard from '../../../packages/i18n/locales/pt/hubPostCard.json';
import enHubPostCard from '../../../packages/i18n/locales/en/hubPostCard.json';
import ptHubPosts from '../../../packages/i18n/locales/pt/hubPosts.json';
import enHubPosts from '../../../packages/i18n/locales/en/hubPosts.json';
import ptHubPages from '../../../packages/i18n/locales/pt/hubPages.json';
import enHubPages from '../../../packages/i18n/locales/en/hubPages.json';
import ptHubBriefing from '../../../packages/i18n/locales/pt/hubBriefing.json';
import enHubBriefing from '../../../packages/i18n/locales/en/hubBriefing.json';
import ptHubBrand from '../../../packages/i18n/locales/pt/hubBrand.json';
import enHubBrand from '../../../packages/i18n/locales/en/hubBrand.json';
import ptHubIdeas from '../../../packages/i18n/locales/pt/hubIdeas.json';
import enHubIdeas from '../../../packages/i18n/locales/en/hubIdeas.json';
import ptHubReports from '../../../packages/i18n/locales/pt/hubReports.json';
import enHubReports from '../../../packages/i18n/locales/en/hubReports.json';
import ptHubMessages from '../../../packages/i18n/locales/pt/hubMessages.json';
import enHubMessages from '../../../packages/i18n/locales/en/hubMessages.json';
import ptHubAgenda from '../../../packages/i18n/locales/pt/hubAgenda.json';
import enHubAgenda from '../../../packages/i18n/locales/en/hubAgenda.json';
import ptHubConvite from '../../../packages/i18n/locales/pt/hubConvite.json';
import enHubConvite from '../../../packages/i18n/locales/en/hubConvite.json';
import ptHubLinha from '../../../packages/i18n/locales/pt/hubLinha.json';
import ptHubMaterial from '../../../packages/i18n/locales/pt/hubMaterial.json';
import enHubLinha from '../../../packages/i18n/locales/en/hubLinha.json';
import enHubMaterial from '../../../packages/i18n/locales/en/hubMaterial.json';
import ptHubApp from '../../../packages/i18n/locales/pt/hubApp.json';
import enHubApp from '../../../packages/i18n/locales/en/hubApp.json';
import { router } from './router';
import { createHubQueryClient, prefetchHubShell } from './queries';
import { isHubAppMode, isHubAppNative, setAppNavigator } from './app/mode';
import { loadAppSession } from './app/appSession';
import { installAppAppearance } from './app/appAppearance';
import '../../crm/style.css';
import '../../crm/app.css';

// Before anything else: a tab open across a deploy loads chunks that no longer exist.
installDeployRecovery();
// Browser page translation rewrites text nodes React still owns; keep it from crashing the app.
installTranslateGuard();

// The old explicit key becomes a hint, so only a toggle made from now on counts as a choice.
migrateLegacyLanguageKey();

initI18n({
  pt: {
    common: ptCommon,
    hubHome: ptHubHome,
    hubPostCard: ptHubPostCard,
    hubPosts: ptHubPosts,
    hubPages: ptHubPages,
    hubBriefing: ptHubBriefing,
    hubBrand: ptHubBrand,
    hubIdeas: ptHubIdeas,
    hubReports: ptHubReports,
    hubMessages: ptHubMessages,
    hubAgenda: ptHubAgenda,
    hubConvite: ptHubConvite,
    hubLinha: ptHubLinha,
    hubMaterial: ptHubMaterial,
    hubApp: ptHubApp,
  },
  en: {
    common: enCommon,
    hubHome: enHubHome,
    hubPostCard: enHubPostCard,
    hubPosts: enHubPosts,
    hubPages: enHubPages,
    hubBriefing: enHubBriefing,
    hubBrand: enHubBrand,
    hubIdeas: enHubIdeas,
    hubReports: enHubReports,
    hubMessages: enHubMessages,
    hubAgenda: enHubAgenda,
    hubConvite: enHubConvite,
    hubLinha: enHubLinha,
    hubMaterial: enHubMaterial,
    hubApp: enHubApp,
  },
});

// The app uses the system font, never the web Hub's Google Fonts (static in index.html).
function removeWebFonts() {
  document.head
    .querySelectorAll(
      'link[href^="https://fonts.googleapis.com"], link[href^="https://fonts.gstatic.com"]',
    )
    .forEach((link) => link.remove());
}

async function boot() {
  const appMode = isHubAppMode();
  if (appMode) {
    installAppAppearance();
    removeWebFonts();
  }
  // Before the first request: the app session lives in memory once loaded.
  await loadAppSession();

  const queryClient = createHubQueryClient();
  // Registered before the prefetch, so a bootstrap refusal can already navigate.
  setAppNavigator((to, state) => void router.navigate(to, { state, replace: true }));
  prefetchHubShell(queryClient, window.location.pathname);

  // A deploy while this tab is open: move to the new build at the next route change, or once
  // the tab has been hidden or idle for a while, never starting over unsaved work or an in-flight mutation.
  installSilentUpdate({ router, holdWhile: () => queryClient.isMutating() > 0 });

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        {!appMode && <Analytics />}
      </QueryClientProvider>
    </React.StrictMode>,
  );

  // The Hub shell only: push and the parked tap live in a lazy chunk the web never loads. A tap
  // is a PUSH (the shell's back target must work), unlike the replace of the navigator above.
  if (isHubAppNative()) {
    void import('./app/native/nativeBoot')
      .then((m) =>
        m.startNativeShell({
          queryClient,
          navigate: (to, state) => void router.navigate(to, { state }),
        }),
      )
      .catch((error: unknown) => {
        console.warn('[hub] native shell start failed', error);
      });
  }
}

boot().catch((error: unknown) => {
  console.error('[hub] boot failed', error);
});
