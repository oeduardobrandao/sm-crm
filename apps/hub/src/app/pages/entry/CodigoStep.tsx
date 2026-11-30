import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { LargeTitleHeader } from '@mesaas/ios-kit';
import { HubApiError, requestAccountCode, verifyAccountCode } from '../../../api';

const RESEND_SECONDS = 60;
const LENGTH = 6;

function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

type ErrorKey = 'entry.invalidCode' | 'entry.tooMany' | 'entry.genericError';

function errorKeyOf(error: unknown): ErrorKey {
  return error instanceof HubApiError && error.status === 429
    ? 'entry.tooMany'
    : 'entry.genericError';
}

interface Props {
  email: string;
  onVerified: (token: string) => void;
  onOtherEmail: () => void;
}

/** Six digit boxes that submit on the sixth digit: no button. Handles paste and SMS/mail autofill. */
export function CodigoStep({ email, onVerified, onOtherEmail }: Props) {
  const { t } = useTranslation('hubApp');
  const [digits, setDigits] = useState<string[]>(() => Array(LENGTH).fill(''));
  const [errorKey, setErrorKey] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(RESEND_SECONDS);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const mounted = useRef(true);
  // One verification in flight at a time: a seventh character or a repeated change cannot resubmit.
  const inFlight = useRef(false);
  // Set after a failed verification; the effect below focuses once the boxes are enabled again.
  const refocus = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!busy && refocus.current) {
      refocus.current = false;
      boxes.current[0]?.focus();
    }
  }, [busy]);

  useEffect(() => {
    if (remaining <= 0) return;
    const id = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(id);
  }, [remaining]);

  async function verify(code: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorKey(null);
    try {
      const token = await verifyAccountCode(email, code);
      if (!mounted.current) return;
      if (token === null) {
        setErrorKey('entry.invalidCode');
        setDigits(Array(LENGTH).fill(''));
        refocus.current = true;
        return;
      }
      onVerified(token);
    } catch (err) {
      if (!mounted.current) return;
      setErrorKey(errorKeyOf(err));
      setDigits(Array(LENGTH).fill(''));
      refocus.current = true;
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function fill(from: number, raw: string, pasted = false) {
    if (inFlight.current) return;
    let typed = raw.replace(/\D/g, '');
    // A single-box edit reports old digit + new one: keep only the one just typed.
    if (!pasted && typed.length > 1 && typed.length < LENGTH) typed = typed.slice(-1);
    if (typed === '') {
      if (raw === '') setDigits((d) => d.map((v, i) => (i === from ? '' : v)));
      return;
    }
    const next = [...digits];
    // A pasted or autofilled code starts at the first box; typing fills from the touched one.
    const start = typed.length >= LENGTH ? 0 : from;
    for (let k = 0; k < typed.length && start + k < LENGTH; k++) next[start + k] = typed[k];
    setDigits(next);
    const last = Math.min(start + typed.length, LENGTH) - 1;
    if (next.every((d) => d !== '')) {
      void verify(next.join(''));
    } else {
      boxes.current[Math.min(last + 1, LENGTH - 1)]?.focus();
    }
  }

  function onPaste(index: number, e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    fill(index, e.clipboardData.getData('text'), true);
  }

  async function resend() {
    if (busy) return;
    setBusy(true);
    setErrorKey(null);
    try {
      await requestAccountCode(email);
      if (mounted.current) setRemaining(RESEND_SECONDS);
    } catch (err) {
      if (mounted.current) setErrorKey(errorKeyOf(err));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <div>
      <LargeTitleHeader title={t('entry.codeTitle')} subtitle={t('entry.codeBody', { email })} />
      <div
        className="hub-app-code"
        role="group"
        aria-label={t('entry.codeGroup')}
        style={{ padding: '8px 0' }}
      >
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              boxes.current[i] = el;
            }}
            className="hub-app-code__box"
            aria-label={t('entry.digit', { n: i + 1 })}
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            autoFocus={i === 0}
            disabled={busy}
            value={d}
            onChange={(e) => fill(i, e.target.value)}
            onPaste={(e) => onPaste(i, e)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && d === '' && i > 0) boxes.current[i - 1]?.focus();
            }}
          />
        ))}
      </div>
      {errorKey && (
        <p
          role="alert"
          style={{
            margin: '4px 0',
            textAlign: 'center',
            fontSize: 14,
            color: 'var(--phone-destructive, #b91c1c)',
          }}
        >
          {t(errorKey)}
        </p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        {remaining > 0 ? (
          <span
            style={{
              minHeight: 44,
              display: 'flex',
              alignItems: 'center',
              fontSize: 15,
              color: 'var(--phone-label-secondary)',
            }}
          >
            {t('entry.resendIn', { time: formatClock(remaining) })}
          </span>
        ) : (
          <button
            type="button"
            className="hub-app-link"
            onClick={() => void resend()}
            disabled={busy}
          >
            {t('entry.resend')}
          </button>
        )}
        <button type="button" className="hub-app-link" onClick={onOtherEmail} disabled={busy}>
          {t('entry.otherEmail')}
        </button>
      </div>
      <p
        style={{
          margin: '12px 0',
          textAlign: 'center',
          fontSize: 13,
          color: 'var(--phone-label-secondary)',
        }}
      >
        {t('entry.validity')}
      </p>
    </div>
  );
}
