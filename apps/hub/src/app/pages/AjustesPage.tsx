import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { BottomSheet, Cell, GroupedList, LargeTitleHeader } from '@mesaas/ios-kit';
import { setPushPref } from '../../api';
import {
  handleAppLoginRequired,
  hubAccountHubsQuery,
  hubPushPrefsQuery,
  isLoginRequiredError,
} from '../../queries';
import { getAppSession } from '../appSession';
import { HUB_APP_ENTRY_PATH } from '../mode';
import { signOutApp } from '../signOut';
import { AppProviders } from '../ui/AppProviders';
import { applyAppTint, useAppDark } from '../ui/appearance';
import { HubNavBar } from '../ui/HubNavBar';
import { PushPermissionCell } from '../ui/PushPermissionCell';
import { PUSH_GROUPS, allPaused, groupEnabled } from './pushGroups';

// Same address and page the CRM's own privacy pages use.
const PRIVACY_EMAIL = 'privacidade@mesaas.com.br';
const PRIVACY_POLICY_URL = 'https://www.mesaas.com.br/politica-de-privacidade';

/** `/hub/app/ajustes`: push switches and sign-out. Outside any Hub, so it is neutral ink. */
export function AjustesPage() {
  const { t } = useTranslation('hubApp');
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const dark = useAppDark();
  // Read once: a sign-out clears it, and the screen must not flip to the hint meanwhile.
  const [session] = useState(() => getAppSession());
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const signingOut = useRef(false);
  const inFlight = useRef(0);
  const needsRefetch = useRef(false);
  const back = (location.state as { back?: string } | null)?.back ?? HUB_APP_ENTRY_PATH;

  useEffect(() => {
    applyAppTint(null, dark);
  }, [dark]);

  const hubs = useQuery({ ...hubAccountHubsQuery(), enabled: session !== null });
  const staffOnly =
    hubs.data !== undefined &&
    hubs.data.staff === true &&
    hubs.data.hubs.every((h) => h.role === 'staff');
  const prefsQuery = useQuery({
    ...hubPushPrefsQuery(),
    enabled: session !== null && hubs.data !== undefined && !staffOnly,
  });
  const prefs = prefsQuery.data;

  // Both queries skip the global login-required handling, so a dead session is handled here.
  const refusal = [hubs.error, prefsQuery.error].find((e) => isLoginRequiredError(e));
  useEffect(() => {
    if (refusal) void handleAppLoginRequired(queryClient, refusal);
  }, [refusal, queryClient]);

  async function change(entries: { type: string; enabled: boolean }[]) {
    const key = hubPushPrefsQuery().queryKey;
    // An in-flight refetch would overwrite the optimistic value with older server state.
    void queryClient.cancelQueries({ queryKey: key });
    inFlight.current += 1;
    queryClient.setQueryData<Record<string, boolean>>(key, (old) => {
      const next = { ...(old ?? {}) };
      for (const e of entries) next[e.type] = e.enabled;
      return next;
    });
    const results = await Promise.allSettled(entries.map((e) => setPushPref(e.type, e.enabled)));
    inFlight.current -= 1;
    if (results.some((r) => r.status === 'rejected')) {
      toast.error(t('settings.saveFailed'));
      needsRefetch.current = true;
    }
    // Refetch server truth only once no other toggle is still in flight.
    if (inFlight.current === 0 && needsRefetch.current) {
      needsRefetch.current = false;
      void queryClient.invalidateQueries({ queryKey: key });
    }
  }

  function signOut() {
    if (signingOut.current) return;
    signingOut.current = true;
    setLeaving(true);
    // In the shell signOutApp clears and calls back at most 4 s after the tap (server steps
    // first); meanwhile the cell reads "Saindo…" and ignores taps. In the browser it is immediate.
    signOutApp(session, () => {
      queryClient.clear();
      navigate(HUB_APP_ENTRY_PATH, { replace: true });
    });
  }

  let alerts = null;
  if (session && hubs.data) {
    if (staffOnly) {
      alerts = (
        <GroupedList header={t('settings.alerts')} footer={t('settings.footerStaff')}>
          {null}
        </GroupedList>
      );
    } else if (prefs) {
      const paused = allPaused(prefs);
      alerts = (
        <GroupedList header={t('settings.alerts')} footer={t('settings.footerClient')}>
          <PushPermissionCell />
          <Cell
            label={t('settings.pauseAll')}
            switch={{
              checked: paused,
              onCheckedChange: (checked) => void change([{ type: '__all__', enabled: !checked }]),
            }}
          />
          {PUSH_GROUPS.map((g) => (
            <Cell
              key={g.key}
              label={t(`settings.${g.key}`)}
              disabled={paused}
              switch={{
                checked: groupEnabled(prefs, g.types),
                onCheckedChange: (checked) =>
                  void change(g.types.map((type) => ({ type, enabled: checked }))),
              }}
            />
          ))}
        </GroupedList>
      );
    } else if (prefsQuery.isError) {
      alerts = (
        <p role="alert" style={{ padding: '8px 0' }}>
          {t('settings.loadFailed')}{' '}
          <button type="button" className="hub-app-link" onClick={() => void prefsQuery.refetch()}>
            {t('settings.retry')}
          </button>
        </p>
      );
    }
  }

  return (
    <AppProviders>
      <div className="hub-root phone-kit hub-app-shell">
        <HubNavBar title={t('settings.title')} backTo={back} />
        <main className="hub-app-content">
          <div className="hub-app-page">
            {session ? (
              <>
                <LargeTitleHeader title={t('settings.title')} />
                {alerts}
                <GroupedList aria-label={t('settings.privacyPolicy')}>
                  <li className="phone-cell">
                    <a
                      className="phone-cell__main"
                      href={PRIVACY_POLICY_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className="phone-cell__body">
                        <span className="phone-cell__text">
                          <span className="phone-cell__label">{t('settings.privacyPolicy')}</span>
                        </span>
                        <ChevronRight className="phone-cell__chevron" aria-hidden="true" />
                      </span>
                    </a>
                  </li>
                  <Cell label={t('settings.deleteData')} onClick={() => setDeleteOpen(true)} />
                </GroupedList>
                <GroupedList
                  aria-label={t('settings.signOut')}
                  footer={
                    hubs.data
                      ? t('settings.signedInAs', { email: hubs.data.person_email })
                      : undefined
                  }
                >
                  <Cell
                    label={leaving ? t('settings.signingOut') : t('settings.signOut')}
                    destructive
                    disabled={leaving}
                    onClick={signOut}
                  />
                </GroupedList>
                <BottomSheet
                  open={deleteOpen}
                  onOpenChange={setDeleteOpen}
                  title={t('settings.deleteTitle')}
                  detents={['fit']}
                >
                  <div style={{ padding: '0 0 24px' }}>
                    <p>{t('settings.deleteBody')}</p>
                    <p style={{ userSelect: 'text', fontWeight: 600 }}>{PRIVACY_EMAIL}</p>
                  </div>
                </BottomSheet>
              </>
            ) : (
              <>
                <LargeTitleHeader title={t('settings.title')} subtitle={t('settings.signInHint')} />
                <GroupedList aria-label={t('settings.signIn')}>
                  <Cell label={t('settings.signIn')} to={HUB_APP_ENTRY_PATH} />
                </GroupedList>
              </>
            )}
          </div>
        </main>
        <Toaster position="bottom-center" theme={dark ? 'dark' : 'light'} />
      </div>
    </AppProviders>
  );
}
