import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandMark, FormRow, GroupedList, LargeTitleHeader } from '@mesaas/ios-kit';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
  email: string;
  onEmailChange: (value: string) => void;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
}

export function EntrarStep({ email, onEmailChange, busy, error, onSubmit }: Props) {
  const { t } = useTranslation('hubApp');
  const valid = EMAIL_RE.test(email.trim());
  function submit(e: FormEvent) {
    e.preventDefault();
    if (valid && !busy) onSubmit();
  }
  return (
    <form onSubmit={submit} noValidate>
      <div style={{ padding: '24px 0 0' }}>
        <BrandMark />
      </div>
      <LargeTitleHeader title={t('entry.title')} subtitle={t('entry.body')} />
      <GroupedList>
        <FormRow
          label={t('entry.emailLabel')}
          layout="stacked"
          error={error}
          input={{
            type: 'email',
            inputMode: 'email',
            autoComplete: 'email',
            autoFocus: true,
            value: email,
            onChange: (e) => onEmailChange(e.target.value),
          }}
        />
      </GroupedList>
      <div style={{ padding: '8px 0' }}>
        <button type="submit" className="hub-app-button" disabled={!valid || busy}>
          {t('entry.continue')}
        </button>
      </div>
    </form>
  );
}
