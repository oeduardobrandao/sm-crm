import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BottomSheet, FormRow, GroupedList, PhoneConfirmSheet } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import type { AddReferenceLinkInput } from '../../../hooks/usePostReferences';
import {
  MAX_REFERENCE_LINK_TITLE,
  MAX_REFERENCE_NOTE,
  MAX_REFERENCE_URL,
  normalizeReferenceUrl,
} from '../../../services/postReferences';
import {
  referenceErrorCode,
  referenceErrorMessage,
} from '../../../components/posts/references/referenceErrors';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolves when the link exists (the sheet then closes); rejects with the server error. */
  onSubmit: (input: AddReferenceLinkInput) => Promise<unknown>;
}

/**
 * "Adicionar link" as a kit sheet. An invalid address never reaches the server; a server
 * error keeps every field and shows the message inline. Closing with text asks first, and
 * an add in flight cannot be closed.
 */
export function ReferenceLinkSheet({ open, onOpenChange, onSubmit }: Props) {
  const { t } = useTranslation('hubPosts');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const dirty = url.trim() !== '' || title.trim() !== '' || note.trim() !== '';

  useUnsavedWork(open && (dirty || busy));

  // A closed sheet starts blank next time.
  useEffect(() => {
    if (open) return;
    setUrl('');
    setTitle('');
    setNote('');
    setError(null);
    setAskDiscard(false);
  }, [open]);

  function requestOpenChange(next: boolean) {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (inFlight.current) return;
    if (dirty) {
      setAskDiscard(true);
      return;
    }
    onOpenChange(false);
  }

  async function submit() {
    if (inFlight.current) return;
    if (!normalizeReferenceUrl(url)) {
      setError(referenceErrorMessage('invalid_url', t));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      await onSubmit({ url, title: title.trim() || undefined, note: note.trim() || undefined });
      ok = true;
    } catch (err) {
      setError(referenceErrorMessage(referenceErrorCode(err), t));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    if (ok) onOpenChange(false);
  }

  const heading = t('references.link.title', 'Adicionar link');
  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={requestOpenChange}
        title={heading}
        detents={['large']}
        repushIfStillOpen
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <GroupedList aria-label={heading}>
            <FormRow
              label={t('references.link.url', 'Endereço')}
              layout="stacked"
              helper={t('references.link.urlHint', 'Vamos completar com https:// se faltar.')}
              input={{
                type: 'url',
                inputMode: 'url',
                autoComplete: 'url',
                autoCapitalize: 'none',
                spellCheck: false,
                maxLength: MAX_REFERENCE_URL,
                value: url,
                onChange: (e) => setUrl(e.target.value),
              }}
            />
            <FormRow
              label={t('references.link.linkTitle', 'Título (opcional)')}
              layout="stacked"
              input={{
                type: 'text',
                maxLength: MAX_REFERENCE_LINK_TITLE,
                value: title,
                onChange: (e) => setTitle(e.target.value),
              }}
            />
            <FormRow
              label={t('references.link.note', 'O que a equipe deve ver aqui? (opcional)')}
              textarea={{
                maxLength: MAX_REFERENCE_NOTE,
                rows: 3,
                value: note,
                onChange: (e) => setNote(e.target.value),
              }}
            />
          </GroupedList>
          {error && (
            <p role="alert" className="hub-app-approval__error">
              {error}
            </p>
          )}
          <button type="submit" className="hub-app-button" disabled={busy}>
            {busy
              ? t('references.link.submitting', 'Adicionando...')
              : t('references.link.submit', 'Adicionar link')}
          </button>
        </form>
      </BottomSheet>
      {/* A later sibling: on a refused Back, the sheet's re-push effect runs first. */}
      <PhoneConfirmSheet
        open={askDiscard}
        title={t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?')}
        cancelLabel={t('references.cancel', 'Cancelar')}
        onCancel={() => setAskDiscard(false)}
        actions={[
          {
            label: t('references.discardUpload', 'Descartar'),
            destructive: true,
            onSelect: () => {
              setAskDiscard(false);
              onOpenChange(false);
            },
          },
        ]}
      />
    </>
  );
}
