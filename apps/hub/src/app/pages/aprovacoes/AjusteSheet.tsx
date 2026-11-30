import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Chip, ChipRow, FormRow, GroupedList } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { CORRECTION_REASONS } from '../../../lib/postHistory';
import type { CorrectionReason } from '../../../types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolve true (or return void) when the request landed; false keeps the text. */
  onSubmit: (comentario: string, motivo: CorrectionReason | null) => Promise<boolean> | void;
  submitting: boolean;
  /** Why the last attempt failed; shown inside the sheet. */
  error?: string | null;
}

/** "Pedir ajuste": optional reason chips plus a free text, sent as a correction. */
export function AjusteSheet({ open, onOpenChange, onSubmit, submitting, error }: Props) {
  const { t } = useTranslation('hubApp');
  const { t: tPosts } = useTranslation('hubPosts');
  const [text, setText] = useState('');
  const [reason, setReason] = useState<CorrectionReason | null>(null);
  const trimmed = text.trim();
  const inFlight = useRef(false);
  // Not tied to `open`: the sheet stays mounted, so a swipe-down keeps the text and the guard.
  useUnsavedWork(trimmed !== '');

  // A fresh sheet starts blank when it is reopened for another post.
  useEffect(() => {
    if (!open && trimmed === '') setReason(null);
  }, [open, trimmed]);

  async function send() {
    if (trimmed === '' || submitting || inFlight.current) return;
    inFlight.current = true;
    try {
      const ok = await onSubmit(trimmed, reason);
      if (ok === false) return;
    } catch {
      return;
    } finally {
      inFlight.current = false;
    }
    setText('');
    setReason(null);
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('ajuste.title')}
      detents={['large']}
    >
      <ChipRow aria-label={t('ajuste.reasonLabel')}>
        {CORRECTION_REASONS.map((r) => (
          <Chip
            key={r}
            label={tPosts(`correctionReason.${r}`)}
            selected={reason === r}
            onClick={() => setReason(reason === r ? null : r)}
          />
        ))}
      </ChipRow>
      <GroupedList aria-label={t('ajuste.textLabel')}>
        <FormRow
          label={t('ajuste.textLabel')}
          textarea={{
            value: text,
            onChange: (e) => setText(e.target.value),
            placeholder: t('ajuste.placeholder'),
            rows: 5,
          }}
        />
      </GroupedList>
      {error && (
        <p role="alert" className="hub-app-approval__error">
          {error}
        </p>
      )}
      <button
        type="button"
        className="hub-app-button"
        disabled={trimmed === '' || submitting}
        onClick={() => void send()}
      >
        {t('ajuste.send')}
      </button>
    </BottomSheet>
  );
}
