import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BottomSheet, FormRow, GroupedList, PhoneConfirmSheet } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { MAX_REFERENCE_NOTE } from '../../../services/postReferences';
import type { ReferenceItem } from '../../../types/postReferences';
import {
  referenceErrorCode,
  referenceErrorMessage,
} from '../../../components/posts/references/referenceErrors';

interface Props {
  open: boolean;
  /** The reference whose note is edited; its current note seeds the field. */
  item: ReferenceItem | null;
  onOpenChange: (open: boolean) => void;
  /** Rejects when the save failed: the text stays and the error shows inline. */
  onSave: (note: string) => Promise<void>;
}

/** A reference's note (up to 500 characters) in a kit sheet. */
export function ReferenceNoteSheet({ open, item, onOpenChange, onSave }: Props) {
  const { t } = useTranslation('hubPosts');
  const saved = item?.note ?? '';
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const dirty = draft.trim() !== saved.trim();

  useUnsavedWork(open && (dirty || busy));

  // Every opening starts from the saved note.
  useEffect(() => {
    if (!open) return;
    setDraft(saved);
    setError(null);
    setAskDiscard(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once per opening
  }, [open, item?.id]);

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

  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      await onSave(draft.slice(0, MAX_REFERENCE_NOTE));
      ok = true;
    } catch (err) {
      setError(referenceErrorMessage(referenceErrorCode(err), t));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    if (ok) onOpenChange(false);
  }

  const heading = saved
    ? t('references.editNote', 'Editar nota')
    : t('references.addNote', 'Adicionar nota');
  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={requestOpenChange}
        title={heading}
        detents={['large']}
        repushIfStillOpen
      >
        <GroupedList aria-label={heading}>
          <FormRow
            label={t('references.noteLabel', 'O que mudar com isso? (opcional)')}
            textarea={{
              value: draft,
              onChange: (e) => setDraft(e.target.value),
              maxLength: MAX_REFERENCE_NOTE,
              rows: 4,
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
          disabled={!dirty || busy}
          onClick={() => void save()}
        >
          {busy
            ? t('references.savingNote', 'Salvando...')
            : t('references.saveNote', 'Salvar nota')}
        </button>
      </BottomSheet>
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
