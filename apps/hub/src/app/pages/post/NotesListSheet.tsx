import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { BottomSheet, Cell, FormRow, GroupedList, PhoneConfirmSheet } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { pinNumbers } from '@mesaas/ui/mediaPins/geometry';
import { anchorLabel } from '../../../lib/mediaNotes';
import type { HubMediaNote } from '../../../types';

const MAX_REPLY_LENGTH = 2000;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Every note of the post: pin numbers match the viewer's. */
  notes: HubMediaNote[];
  /** Staff and posts the client cannot write on pass false: no reply field. */
  canReply: boolean;
  onJump: (note: HubMediaNote) => void;
  onReply: (noteId: number, body: string) => Promise<void>;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "há 3 horas", as the web list says it (Intl, no date library in the Hub bundle). */
function timeAgo(iso: string, lang: string, justNow: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (!Number.isFinite(seconds) || seconds > -60) return justNow;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(-1, 'minute');
}

function ReplyField({
  noteId,
  onReply,
  onDirtyChange,
  resetKey,
}: {
  noteId: number;
  onReply: Props['onReply'];
  onDirtyChange: (noteId: number, dirty: boolean) => void;
  resetKey: number;
}) {
  const { t } = useTranslation('hubPosts');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const dirty = text.trim() !== '';
  useUnsavedWork(dirty || sending);

  useEffect(() => {
    onDirtyChange(noteId, dirty || sending);
  }, [noteId, dirty, sending, onDirtyChange]);
  useEffect(() => () => onDirtyChange(noteId, false), [noteId, onDirtyChange]);
  // A discard confirmed on the sheet clears every field.
  useEffect(() => {
    if (resetKey > 0) setText('');
  }, [resetKey]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(false);
    try {
      await onReply(noteId, body);
      setText('');
    } catch {
      setError(true);
      toast.error(t('mediaNotes.sendError'));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <FormRow
        label={t('mediaNotes.reply')}
        error={error ? t('mediaNotes.sendError') : undefined}
        textarea={{
          value: text,
          onChange: (e) => setText(e.target.value),
          maxLength: MAX_REPLY_LENGTH,
          placeholder: t('mediaNotes.reply'),
          rows: 2,
        }}
      />
      <Cell
        label={t('mediaNotes.reply')}
        disabled={!dirty || sending}
        onClick={() => void send()}
      />
    </>
  );
}

/**
 * Every media note of the post, grouped under its anchor ("Slide 2 · ponto 1", "0:42").
 * A note's row jumps to it in the viewer (an image goes to its slide, a video seeks); a
 * previous-version note has nowhere to go. Replies sit under the note, with a reply field
 * when the client may write.
 */
export function NotesListSheet({ open, onOpenChange, notes, canReply, onJump, onReply }: Props) {
  const { t, i18n } = useTranslation('hubPosts');
  const lang = i18n.language === 'en' ? 'en' : 'pt-BR';
  const numbers = useMemo(() => pinNumbers(notes, (n) => n.link_id), [notes]);
  const [askDiscard, setAskDiscard] = useState(false);
  /** The jump the discard confirm is holding, when a jump (not a close) asked. */
  const pendingJump = useRef<HubMediaNote | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const dirtyIds = useRef(new Set<number>());

  const onDirtyChange = useCallback((noteId: number, dirty: boolean) => {
    if (dirty) dirtyIds.current.add(noteId);
    else dirtyIds.current.delete(noteId);
  }, []);

  const groups = useMemo(() => {
    const byLabel = new Map<string, HubMediaNote[]>();
    for (const n of notes) {
      const label = anchorLabel(n, t, numbers.get(n.id));
      const list = byLabel.get(label);
      if (list) list.push(n);
      else byLabel.set(label, [n]);
    }
    return [...byLabel.entries()];
  }, [notes, numbers, t]);

  // A jump closes the list too, so an unsent reply asks first, as a close does.
  function requestJump(note: HubMediaNote) {
    if (dirtyIds.current.size > 0) {
      pendingJump.current = note;
      setAskDiscard(true);
      return;
    }
    onJump(note);
  }

  function requestOpenChange(next: boolean) {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (dirtyIds.current.size > 0) {
      pendingJump.current = null;
      setAskDiscard(true);
      return;
    }
    onOpenChange(false);
  }

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={requestOpenChange}
        title={t('mediaNotes.title')}
        detents={['large']}
        repushIfStillOpen
      >
        {groups.map(([label, list]) => (
          <GroupedList key={label} header={label}>
            {list.map((n) => {
              const isOpen = n.status === 'open';
              return (
                <NoteRows
                  key={n.id}
                  note={n}
                  statusLabel={isOpen ? t('mediaNotes.statusOpen') : t('mediaNotes.statusResolved')}
                  time={timeAgo(n.created_at, lang, t('mediaNotes.justNow'))}
                  replyAuthor={(author, name) =>
                    author === 'team' ? (name ?? t('mediaNotes.team')) : t('history.actor.you')
                  }
                  replyTime={(iso) => timeAgo(iso, lang, t('mediaNotes.justNow'))}
                  onJump={() => requestJump(n)}
                >
                  {canReply && (
                    <ReplyField
                      noteId={n.id}
                      onReply={onReply}
                      onDirtyChange={onDirtyChange}
                      resetKey={resetKey}
                    />
                  )}
                </NoteRows>
              );
            })}
          </GroupedList>
        ))}
      </BottomSheet>
      <PhoneConfirmSheet
        open={askDiscard}
        title={t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?')}
        cancelLabel={t('mediaNotes.cancel')}
        onCancel={() => {
          pendingJump.current = null;
          setAskDiscard(false);
        }}
        actions={[
          {
            label: t('hubApp:viewer.discard', 'Descartar'),
            destructive: true,
            onSelect: () => {
              const jump = pendingJump.current;
              pendingJump.current = null;
              setAskDiscard(false);
              dirtyIds.current.clear();
              setResetKey((k) => k + 1);
              if (jump) onJump(jump);
              else onOpenChange(false);
            },
          },
        ]}
      />
    </>
  );
}

function NoteRows({
  note,
  statusLabel,
  time,
  replyAuthor,
  replyTime,
  onJump,
  children,
}: {
  note: HubMediaNote;
  statusLabel: string;
  time: string;
  replyAuthor: (author: 'client' | 'team', name: string | null) => string;
  replyTime: (iso: string) => string;
  onJump: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      <Cell
        className="hub-app-note"
        label={<span className="hub-app-note__body">{note.body}</span>}
        subtitle={<span className="hub-app-note__meta">{time}</span>}
        value={statusLabel}
        // A previous-version note has no slide to go to.
        onClick={note.is_previous_version ? undefined : onJump}
        chevron={!note.is_previous_version}
      />
      {note.replies.map((r) => (
        <Cell
          key={r.id}
          className="hub-app-note__reply"
          label={<span className="hub-app-note__body">{r.body}</span>}
          subtitle={
            <span className="hub-app-note__meta">
              {replyAuthor(r.author, r.author_name)} · {replyTime(r.created_at)}
            </span>
          }
        />
      ))}
      {children}
    </>
  );
}
