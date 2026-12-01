import { useEffect, useLayoutEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { WorkspaceMark } from '../../components/WorkspaceMark';
import { AppProviders } from './AppProviders';
import { applyAppTint, useAppDark } from './appearance';
import { routeInfo } from './navModel';
import { HubNavBar } from './HubNavBar';
import { HubTabBar } from './HubTabBar';
import { AppStaffBanner } from './AppStaffBanner';
import { AppChromeProvider, useAppChromeState } from './AppChromeContext';
import { scrollToY } from './scroller';

/** The part of the path after /:workspace/hub/:token, without slashes at the ends. */
function subpathOf(pathname: string): string {
  const m = /^\/[^/]+\/hub\/[^/]+\/?(.*)$/.exec(pathname);
  return (m?.[1] ?? '').replace(/\/+$/, '');
}

/**
 * A screen opened from another one would start at the old screen's scroll offset (body is
 * the scroller for every route). Rendered before <main>, so its layout effect runs before
 * the page's: a page that restores its own scroll (Postagens, Mensagens) still wins.
 */
function ScrollReset({ pathname }: { pathname: string }) {
  useLayoutEffect(() => {
    scrollToY(0);
  }, [pathname]);
  return null;
}

/**
 * A pushed screen opened from somewhere other than its parent can name where Back goes, as
 * a segment under the Hub base in `location.state.back` (a chat chip opening a Post passes
 * 'mensagens'). Anything else (an absolute path, `..`, odd characters) is ignored.
 */
function backSegment(state: unknown): string | null {
  const back = (state as { back?: unknown } | null)?.back;
  if (typeof back !== 'string' || !/^[a-z0-9-]+(\/[a-z0-9-]+)*$/i.test(back)) return null;
  return back;
}

/** The Hub as the app shows it: header or nav bar, content, floating tab bar. */
export default function HubAppShell() {
  return (
    <AppChromeProvider>
      <HubAppShellInner />
    </AppChromeProvider>
  );
}

function HubAppShellInner() {
  const { bootstrap, token, workspace, viewer } = useHub();
  const { t } = useTranslation('hubApp');
  const { pathname, state } = useLocation();
  const dark = useAppDark();
  const chrome = useAppChromeState();
  const brandColor = bootstrap.workspace.brand_color;

  // Before paint, so the default accent never shows for a frame.
  useLayoutEffect(() => {
    applyAppTint(brandColor, dark);
  }, [brandColor, dark]);
  useEffect(() => () => applyAppTint(null, false), []);

  const info = routeInfo(subpathOf(pathname));
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const backSeg = backSegment(state) ?? info.parent;
  const backTo = chrome.backTo ?? (backSeg ? `${base}/${backSeg}` : base);

  return (
    <AppProviders>
      <div
        className={`hub-root phone-kit hub-app-shell${chrome.hideTabBar ? ' hub-app-shell--no-tabs' : ''}`}
      >
        {info.isTabRoot ? (
          <header className="hub-app-header">
            <div className="flex min-w-0 items-center gap-2.5">
              <WorkspaceMark size={28} />
              <span className="truncate text-[17px] font-semibold">{bootstrap.workspace.name}</span>
            </div>
          </header>
        ) : (
          <HubNavBar
            title={chrome.title ?? t(info.titleKey)}
            trailing={chrome.trailing}
            backTo={backTo}
          />
        )}
        {viewer.kind === 'staff' && <AppStaffBanner nome={viewer.nome} />}
        <ScrollReset pathname={pathname} />
        <main className="hub-app-content px-4 pt-2 pb-6">
          <Outlet />
        </main>
        {!chrome.hideTabBar && <HubTabBar active={info.tab} />}
        <Toaster
          position="bottom-center"
          theme={dark ? 'dark' : 'light'}
          mobileOffset={{ bottom: 96 }}
        />
      </div>
    </AppProviders>
  );
}
