import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { ArrowUp, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReplyTarget } from './MessageRow';

/**
 * The fixed composer above the keyboard, plus the spacer that ends the list with its height.
 * Enter inserts a new line (a phone keyboard has no Shift); only the button sends.
 */
export function MessageComposer({
  draft,
  onDraftChange,
  replyTo,
  onCancelReply,
  onSend,
  sending,
  failed,
  keyboardInset,
  fieldRef: externalFieldRef,
  onHeightChange,
}: {
  draft: string;
  onDraftChange: (text: string) => void;
  replyTo: ReplyTarget | null;
  onCancelReply: () => void;
  onSend: () => void;
  sending: boolean;
  /** The last send failed: shown inline, since the toaster sits under the keyboard. */
  failed: boolean;
  keyboardInset: number;
  /** The textarea, so "Responder" can focus it inside its own tap (iOS opens the keyboard). */
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
  /** The measured bar height, reported after the spacer has taken it. */
  onHeightChange?: (height: number) => void;
}) {
  const { t } = useTranslation('hubApp');
  const { t: tm } = useTranslation('hubMessages');
  const barRef = useRef<HTMLFormElement | null>(null);
  const ownFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const fieldRef = externalFieldRef ?? ownFieldRef;
  const [height, setHeight] = useState(0);

  // The spacer follows the bar's real height (reply line, alert, a grown field).
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    setHeight(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // After the commit that applied the spacer, so the page measures the new scroll height.
  const onHeightRef = useRef(onHeightChange);
  useLayoutEffect(() => {
    onHeightRef.current = onHeightChange;
  });
  useLayoutEffect(() => {
    if (height > 0) onHeightRef.current?.(height);
  }, [height]);

  // Grow with the text; the CSS max-height caps it at five lines and then it scrolls.
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = 'auto';
    // border-box: scrollHeight leaves the borders out, so without them the field is always
    // 2px short and shows a scrollbar on one line.
    const borders = el.offsetHeight - el.clientHeight;
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight + borders}px`;
  }, [draft, fieldRef]);

  const canSend = draft.trim().length > 0 && !sending;
  const placeholder = replyTo
    ? tm('composer.placeholderReply', 'Responder sobre o post…')
    : tm('composer.placeholderDefault', 'Enviar mensagem…');

  return (
    <>
      <div
        className="hub-app-composer-spacer"
        aria-hidden="true"
        style={
          height > 0 ? ({ '--hub-app-composer-h': `${height}px` } as CSSProperties) : undefined
        }
      />
      <form
        ref={barRef}
        className="hub-app-composer"
        style={{ '--hub-app-kb': `${keyboardInset}px` } as CSSProperties}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) onSend();
        }}
      >
        {replyTo && (
          <div className="hub-app-composer__reply">
            <span className="min-w-0 truncate">
              {tm('replyingTo', 'Respondendo sobre:')} <strong>{replyTo.titulo}</strong>
            </span>
            <button
              type="button"
              className="hub-app-composer__cancel"
              aria-label={tm('cancelReply', 'Cancelar resposta')}
              onClick={onCancelReply}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {failed && (
          <p role="alert" className="hub-app-composer__error">
            {t('messages.sendFailed')}
          </p>
        )}
        <textarea
          ref={fieldRef}
          className="hub-app-composer__field"
          rows={1}
          aria-label={t('messages.composerLabel')}
          placeholder={placeholder}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
        />
        <button
          type="submit"
          className="hub-app-composer__send"
          aria-label={t('messages.send')}
          disabled={!canSend}
        >
          <ArrowUp size={20} aria-hidden="true" />
        </button>
      </form>
    </>
  );
}
