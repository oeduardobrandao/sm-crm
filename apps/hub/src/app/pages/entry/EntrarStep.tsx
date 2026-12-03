import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, GroupedList } from '@mesaas/ios-kit';
import { EntryHero } from './EntryHero';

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
    <form className="hub-app-entry" onSubmit={submit} noValidate>
      <EntryHero title={t('entry.title')} subtitle={t('entry.body')} />
      <GroupedList>
        <FormRow
          label={t('entry.emailLabel')}
          layout="stacked"
          error={error}
          input={{
            type: 'email',
            inputMode: 'email',
            autoComplete: 'email',
            autoCapitalize: 'none',
            autoCorrect: 'off',
            spellCheck: false,
            placeholder: t('entry.emailPlaceholder'),
            autoFocus: true,
            value: email,
            onChange: (e) => onEmailChange(e.target.value),
          }}
        />
      </GroupedList>
      <button type="submit" className="hub-app-button" disabled={!valid || busy}>
        {t('entry.continue')}
      </button>
    </form>
  );
}
