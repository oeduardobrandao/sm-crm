import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { BottomSheet, FormRow, GroupedList, PhoneConfirmSheet } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';

const MAX_NOTE_LENGTH = 2000;

interface Props {
  open: boolean;
  /** Where the note lands ("Comentário em 0:42"). */
  title: string;
  onOpenChange: (open: boolean) => void;
  /** Rejects when the send failed: the text stays. */
  onSubmit: (body: string) => Promise<void>;
}

/**
 * A media note's text, in a kit sheet above the viewer. A failed send keeps the text and
 * says so inline and as a toast. Closing with text asks first, and a send in flight cannot
 * be closed. Back re-pushes the sheet's entry when the close is refused, so the next Back
 * still targets it.
 */
export function NoteComposerSheet({ open, title, onOpenChange, onSubmit }: Props) {
  const { t } = useTranslation('hubPosts');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const dirty = body.trim() !== '';

  useUnsavedWork(open && (dirty || sending));

  // A closed composer starts blank next time.
  useEffect(() => {
    if (open) return;
    setBody('');
    setError(false);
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

  async function send() {
    const text = body.trim();
    if (!text || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(false);
    try {
      await onSubmit(text);
      setBody('');
    } catch {
      setError(true);
      toast.error(t('mediaNotes.sendError'));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={requestOpenChange}
        title={title}
        detents={['large']}
        repushIfStillOpen
      >
        <GroupedList aria-label={title}>
          <FormRow
            label={title}
            textarea={{
              value: body,
              onChange: (e) => setBody(e.target.value),
              maxLength: MAX_NOTE_LENGTH,
              placeholder: t('mediaNotes.placeholder'),
              rows: 5,
            }}
          />
        </GroupedList>
        {error && (
          <p role="alert" className="hub-app-approval__error">
            {t('mediaNotes.sendError')}
          </p>
        )}
        <button
          type="button"
          className="hub-app-button"
          disabled={!dirty || sending}
          onClick={() => void send()}
        >
          {t('mediaNotes.send')}
        </button>
      </BottomSheet>
      {/* A later sibling: on a refused Back, the sheet's re-push effect runs before this
          sheet pushes its own entry. */}
      <PhoneConfirmSheet
        open={askDiscard}
        title={t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?')}
        cancelLabel={t('mediaNotes.cancel')}
        onCancel={() => setAskDiscard(false)}
        actions={[
          {
            label: t('hubApp:viewer.discard', 'Descartar'),
            destructive: true,
            onSelect: () => {
              setAskDiscard(false);
              setBody('');
              onOpenChange(false);
            },
          },
        ]}
      />
    </>
  );
}
