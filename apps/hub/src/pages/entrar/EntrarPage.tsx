import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { effectiveLanguage, i18n } from '@mesaas/i18n';
import { HubApiError, logoutHub, requestAccountCode, verifyAccountCode } from '../../api';
import {
  clearHubAccountSession,
  getHubAccountSession,
  setHubAccountSession,
} from '../../lib/hubSession';
import { HUB_APP_ENTRY_PATH, isHubAppMode } from '../../app/mode';
import { hubAccountHubsQuery, isLoginRequiredError } from '../../queries';
import { HubsList } from './HubsList';

const RESEND_SECONDS = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Every cached query belongs to the session that loaded it: the Hubs list, and each link's
 * bootstrap (staleTime Infinity, and `viewer` decides staff mode) and data. When the account
 * session is set or cleared here, all of it goes, so opening a link afterwards never reuses a
 * bootstrap (a staff view, say) loaded under another session.
 */
function dropSessionCache(queryClient: QueryClient) {
  queryClient.removeQueries();
}

type ErrorKey =
  | 'hub.account.login.invalidCode'
  | 'hub.account.login.tooMany'
  | 'hub.account.login.genericError';

// request_code never reveals whether an address is listed, so a 429 and "anything else" are the
// only two outcomes; a wrong code is a 200 { ok: false } handled by the caller.
function errorKeyOf(error: unknown): ErrorKey {
  if (error instanceof HubApiError && error.status === 429) return 'hub.account.login.tooMany';
  return 'hub.account.login.genericError';
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const FIELD_CLASS =
  'w-full box-border hub-bg-card hub-txt border hub-border rounded-xl px-3.5 outline-none focus:border-[var(--hub-acc)]';
const PRIMARY_CLASS =
  'w-full min-h-[48px] rounded-xl px-4 text-[15px] font-semibold hub-btn-primary disabled:opacity-50 disabled:cursor-not-allowed';
const LINK_CLASS =
  'min-h-[44px] px-3 font-medium underline hub-txt disabled:opacity-50 disabled:cursor-not-allowed';
const SHELL_CLASS =
  'mx-auto w-full max-w-[420px] min-h-screen box-border flex flex-col gap-8 px-6 pt-24 pb-8';

function Mark() {
  return (
    <div
      aria-hidden="true"
      className="mx-auto w-14 h-14 rounded-[14px] flex items-center justify-center font-display text-[26px] font-semibold hub-btn-primary"
    >
      M
    </div>
  );
}

/** Link-less login (`/hub/entrar`): e-mail, 6-digit code, then every Hub this person can open. */
export function EntrarPage() {
  // App mode has its own login (the app session, not the web account session).
  if (isHubAppMode()) return <Navigate to={HUB_APP_ENTRY_PATH} replace />;
  return <WebEntrarPage />;
}

function WebEntrarPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Only a login session counts here. A CRM (team handoff) session is read only and tied to the
  // link it was made for: it is never reused as a login, and a successful login replaces it.
  const [session, setSession] = useState<string | null>(() => {
    const stored = getHubAccountSession();
    return stored?.source === 'login' ? stored.token : null;
  });
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [errorKey, setErrorKey] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(RESEND_SECONDS);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const justLoggedIn = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // No workspace here: explicit choice, then the /en hint, then Portuguese.
  useEffect(() => {
    const target = effectiveLanguage();
    if (i18n.language !== target) void i18n.changeLanguage(target);
  }, []);

  const title = t('hub.account.login.pageTitle');
  useEffect(() => {
    document.title = title;
  }, [title]);

  useEffect(() => {
    if (session) return;
    (step === 'code' ? codeRef : emailRef).current?.focus();
  }, [step, session]);

  useEffect(() => {
    if (session || step !== 'code' || remaining <= 0) return;
    const id = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(id);
  }, [session, step, remaining]);

  // After a login the list replaces the form the focus was in: move it to the list heading.
  useEffect(() => {
    if (!session || !justLoggedIn.current) return;
    justLoggedIn.current = false;
    headingRef.current?.focus();
  }, [session]);

  const hubs = useQuery({ ...hubAccountHubsQuery(), enabled: session !== null });

  // A refused session (expired, signed out elsewhere): forget it and ask for the e-mail again.
  useEffect(() => {
    if (!session || !hubs.error || !isLoginRequiredError(hubs.error)) return;
    dropSessionCache(queryClient);
    // Only the session this page sent is forgotten: another tab may have stored a newer one,
    // which is then adopted instead of asking for the e-mail again.
    const stored = getHubAccountSession();
    if (stored && stored.token !== session) {
      if (stored.source === 'login') {
        setSession(stored.token);
        return;
      }
    } else if (stored) {
      clearHubAccountSession();
    }
    setSession(null);
    setStep('email');
    setCode('');
  }, [session, hubs.error, queryClient]);

  const trimmedEmail = email.trim();
  const emailValid = EMAIL_RE.test(trimmedEmail);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    if (!emailValid || busy) return;
    setBusy(true);
    setErrorKey(null);
    try {
      await requestAccountCode(trimmedEmail);
      if (!mounted.current) return;
      setCode('');
      setRemaining(RESEND_SECONDS);
      setStep('code');
    } catch (err) {
      if (mounted.current) setErrorKey(errorKeyOf(err));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function resend() {
    if (busy) return;
    setBusy(true);
    setErrorKey(null);
    try {
      await requestAccountCode(trimmedEmail);
      if (mounted.current) setRemaining(RESEND_SECONDS);
    } catch (err) {
      if (mounted.current) setErrorKey(errorKeyOf(err));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setErrorKey(null);
    try {
      const token = await verifyAccountCode(trimmedEmail, code);
      if (!mounted.current) return;
      if (token === null) {
        setErrorKey('hub.account.login.invalidCode');
        codeRef.current?.focus();
        return;
      }
      dropSessionCache(queryClient);
      setHubAccountSession({ token, source: 'login' });
      justLoggedIn.current = true;
      setSession(token);
      setCode('');
    } catch (err) {
      if (!mounted.current) return;
      setErrorKey(errorKeyOf(err));
      codeRef.current?.focus();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function restartWithOtherEmail() {
    setEmail('');
    setCode('');
    setErrorKey(null);
    setStep('email');
  }

  function signOut() {
    if (!session || busy) return;
    // Local sign-out never waits on the network: the server logout goes out with the token
    // captured here and is not awaited, so a slow or hung server cannot keep the person signed in.
    const ending = session;
    try {
      void Promise.resolve(logoutHub(ending)).catch(() => undefined);
    } catch {
      // The local copy goes either way.
    }
    clearHubAccountSession();
    dropSessionCache(queryClient);
    if (!mounted.current) return;
    setSession(null);
    setEmail('');
    setCode('');
    setErrorKey(null);
    setStep('email');
  }

  const error = errorKey && (
    <p
      role="alert"
      className="m-0 text-[14px] text-center"
      style={{ color: 'var(--danger-text, #b91c1c)' }}
    >
      {t(errorKey)}
    </p>
  );

  if (session) {
    return (
      <main className={SHELL_CLASS}>
        <header className="flex flex-col gap-2 text-center">
          <Mark />
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="m-0 mt-3 font-display text-[28px] font-medium tracking-tight outline-none hub-txt"
          >
            {t('hub.account.hubs.title')}
          </h1>
          {hubs.data && (
            <p className="m-0 text-[14px] hub-tx2 break-words">
              {t('hub.account.hubs.signedInAs', { email: hubs.data.person_email })}
            </p>
          )}
        </header>
        {hubs.isError ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <p role="alert" className="m-0 hub-tx2">
              {t('hub.account.hubs.loadFailed')}
            </p>
            <button type="button" onClick={() => void hubs.refetch()} className={LINK_CLASS}>
              {t('hub.account.hubs.retry')}
            </button>
          </div>
        ) : hubs.data ? (
          <HubsList data={hubs.data} />
        ) : (
          <p className="m-0 text-center hub-tx2">{t('hub.account.hubs.loading')}</p>
        )}
        <div className="mt-auto flex justify-center">
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={busy}
            className={LINK_CLASS}
          >
            {t('hub.account.signOut')}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className={SHELL_CLASS}>
      <Mark />
      {step === 'email' ? (
        <>
          <div className="flex flex-col gap-2 text-center">
            <h1 className="m-0 font-display text-[28px] font-medium tracking-tight hub-txt">
              {t('hub.account.login.emailTitle')}
            </h1>
            <p className="m-0 leading-normal hub-tx2">{t('hub.account.login.emailBody')}</p>
          </div>
          <form onSubmit={sendCode} className="flex flex-col gap-4" noValidate>
            <label htmlFor="hub-entrar-email" className="text-[14px] font-medium">
              {t('hub.account.login.emailLabel')}
            </label>
            <input
              id="hub-entrar-email"
              ref={emailRef}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`${FIELD_CLASS} h-12 text-[16px]`}
            />
            {error}
            <button type="submit" disabled={!emailValid || busy} className={PRIMARY_CLASS}>
              {t('hub.account.login.sendCode')}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2 text-center">
            <h1 className="m-0 font-display text-[28px] font-medium tracking-tight hub-txt">
              {t('hub.account.login.codeTitle')}
            </h1>
            <p className="m-0 leading-normal hub-tx2 break-words">
              {t('hub.account.login.codeBody', { email: trimmedEmail })}
            </p>
          </div>
          <form onSubmit={verify} className="flex flex-col gap-4" noValidate>
            <label htmlFor="hub-entrar-code" className="text-[14px] font-medium">
              {t('hub.account.login.codeLabel')}
            </label>
            <input
              id="hub-entrar-code"
              ref={codeRef}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className={`${FIELD_CLASS} h-14 text-[24px] font-semibold tracking-[0.3em] text-center`}
            />
            {error}
            <button type="submit" disabled={code.length !== 6 || busy} className={PRIMARY_CLASS}>
              {t('hub.account.login.enter')}
            </button>
          </form>
          <div className="flex flex-col items-center gap-1 text-[14px]">
            {remaining > 0 ? (
              <span className="min-h-[44px] flex items-center hub-tx2">
                {t('hub.account.login.resendIn', { time: formatClock(remaining) })}
              </span>
            ) : (
              <button type="button" onClick={resend} disabled={busy} className={LINK_CLASS}>
                {t('hub.account.login.resend')}
              </button>
            )}
            <button
              type="button"
              onClick={restartWithOtherEmail}
              disabled={busy}
              className={LINK_CLASS}
            >
              {t('hub.account.login.otherEmail')}
            </button>
          </div>
          <p className="m-0 mt-auto text-center text-[14px] leading-normal hub-tx2">
            {t('hub.account.login.validity')}
          </p>
        </>
      )}
    </main>
  );
}
