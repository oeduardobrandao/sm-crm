import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { HubApiError, logoutHub, requestAccountCode } from '../../../api';
import { isLoginRequiredError, hubAccountHubsQuery } from '../../../queries';
import { clearAppSession, getAppSession, setAppSession } from '../../appSession';
import { AppProviders } from '../../ui/AppProviders';
import { applyAppTint, useAppDark } from '../../ui/appearance';
import { CodigoStep } from './CodigoStep';
import { EntrarStep } from './EntrarStep';
import { SeusHubs } from './SeusHubs';

export { resetEntryAutoSkipForTests } from './SeusHubs';

/** `/hub/app`: e-mail, six-digit code, then the Hubs this person can open. */
export function AppEntryPage() {
  const { t } = useTranslation('hubApp');
  const queryClient = useQueryClient();
  const dark = useAppDark();
  const [session, setSession] = useState<string | null>(() => getAppSession());
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The entry screens are neutral: no agency tint until a Hub is opened.
  useEffect(() => {
    applyAppTint(null, dark);
  }, [dark]);

  useUnsavedWork(session === null && email.trim() !== '');

  const hubs = useQuery({ ...hubAccountHubsQuery(), enabled: session !== null });

  // A refused session (expired, signed out elsewhere): forget it and ask for the e-mail again.
  useEffect(() => {
    if (!session || !hubs.error || !isLoginRequiredError(hubs.error)) return;
    queryClient.removeQueries();
    // Another tab may have stored a newer session meanwhile: adopt that one instead.
    const stored = getAppSession();
    if (stored && stored !== session) {
      setSession(stored);
      return;
    }
    clearAppSession();
    setSession(null);
    setStep('email');
  }, [session, hubs.error, queryClient]);

  async function sendCode() {
    setBusy(true);
    setError(null);
    try {
      await requestAccountCode(email.trim());
      setStep('code');
    } catch (err) {
      setError(
        t(
          err instanceof HubApiError && err.status === 429 ? 'entry.tooMany' : 'entry.genericError',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function onVerified(token: string) {
    // Every cached query belongs to the session that loaded it.
    queryClient.removeQueries();
    setAppSession(token);
    setSession(token);
  }

  function signOut() {
    const ending = session;
    if (ending) {
      // Local sign-out never waits on the network.
      try {
        void Promise.resolve(logoutHub(ending)).catch(() => undefined);
      } catch {
        // The local copy goes either way.
      }
    }
    clearAppSession();
    queryClient.removeQueries();
    setSession(null);
    setEmail('');
    setStep('email');
  }

  let body;
  if (session) {
    if (hubs.isError && !isLoginRequiredError(hubs.error)) {
      body = (
        <div style={{ textAlign: 'center', padding: '24px 0' }}>
          <p role="alert">{t('hubs.loadFailed')}</p>
          <button type="button" className="hub-app-link" onClick={() => void hubs.refetch()}>
            {t('hubs.retry')}
          </button>
        </div>
      );
    } else if (hubs.data) {
      body = <SeusHubs data={hubs.data} onSignOut={signOut} />;
    } else {
      body = (
        <p
          style={{ textAlign: 'center', color: 'var(--phone-label-secondary)', padding: '24px 0' }}
        >
          {t('hubs.loading')}
        </p>
      );
    }
  } else if (step === 'code') {
    body = (
      <CodigoStep
        email={email.trim()}
        onVerified={onVerified}
        onOtherEmail={() => {
          setEmail('');
          setStep('email');
        }}
      />
    );
  } else {
    body = (
      <EntrarStep
        email={email}
        onEmailChange={setEmail}
        busy={busy}
        error={error}
        onSubmit={() => void sendCode()}
      />
    );
  }

  return (
    <AppProviders>
      <div className="hub-root phone-kit hub-app-shell">
        <main className="hub-app-content">
          <div className="hub-app-page">{body}</div>
        </main>
      </div>
    </AppProviders>
  );
}
