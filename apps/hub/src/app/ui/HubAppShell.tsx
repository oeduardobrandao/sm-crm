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

/** The part of the path after /:workspace/hub/:token, without slashes at the ends. */
function subpathOf(pathname: string): string {
  const m = /^\/[^/]+\/hub\/[^/]+\/?(.*)$/.exec(pathname);
  return (m?.[1] ?? '').replace(/\/+$/, '');
}

/** The Hub as the app shows it: header or nav bar, content, floating tab bar. */
export default function HubAppShell() {
  const { bootstrap, token, workspace, viewer } = useHub();
  const { t } = useTranslation('hubApp');
  const { pathname } = useLocation();
  const dark = useAppDark();
  const brandColor = bootstrap.workspace.brand_color;

  // Before paint, so the default accent never shows for a frame.
  useLayoutEffect(() => {
    applyAppTint(brandColor, dark);
  }, [brandColor, dark]);
  useEffect(() => () => applyAppTint(null, false), []);

  const info = routeInfo(subpathOf(pathname));
  const base = `/${workspace}/hub/${compactHubToken(token)}`;

  return (
    <AppProviders>
      <div className="hub-root phone-kit hub-app-shell">
        {info.isTabRoot ? (
          <header className="hub-app-header">
            <div className="flex min-w-0 items-center gap-2.5">
              <WorkspaceMark size={28} />
              <span className="truncate text-[17px] font-semibold">{bootstrap.workspace.name}</span>
            </div>
          </header>
        ) : (
          <HubNavBar
            title={t(info.titleKey)}
            backTo={info.parent ? `${base}/${info.parent}` : base}
          />
        )}
        {viewer.kind === 'staff' && <AppStaffBanner nome={viewer.nome} />}
        <main className="hub-app-content px-4 pt-2 pb-6">
          <Outlet />
        </main>
        <HubTabBar active={info.tab} />
        <Toaster
          position="bottom-center"
          theme={dark ? 'dark' : 'light'}
          mobileOffset={{ bottom: 96 }}
        />
      </div>
    </AppProviders>
  );
}
