import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { useHub } from '../../HubContext';
import { useReadOnly } from '../../shell/useReadOnly';
import { compactHubToken } from '../../lib/hubLinks';
import { useMensagensFeed } from '../../hooks/useMensagensFeed';
import { useMensagensUnreadCount } from '../../hooks/useMensagensUnreadCount';
import { dayLabelKind, groupByDay, itemKey } from '../../lib/mensagensView';
import { useAppChrome } from '../ui/AppChromeContext';
import { useKeyboardInset } from '../ui/useKeyboardInset';
import {
  getScrollY,
  scrollHeight,
  scrollToBottom,
  scrollToY,
  viewportHeight,
} from '../ui/scroller';
import { MessageRow, type ReplyTarget } from './mensagens/MessageRow';
import { MessageComposer } from './mensagens/MessageComposer';

/** Within this many px of the end, new items pull the view down with them. */
const NEAR_BOTTOM_PX = 120;

function dayLabel(key: string, now: Date, locale: string, t: (k: string) => string): string {
  const kind = dayLabelKind(key, now);
  if (kind === 'today') return t('messages.today');
  if (kind === 'yesterday') return t('messages.yesterday');
  // From the parts: `new Date('YYYY-MM-DD')` would parse as UTC and shift the day.
  const [y, m, d] = key.split('-').map((p) => parseInt(p, 10));
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    ...(y !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

/** Data and error updates of the feed so far: the first one after a send is its refetch. */
function feedSettles(qc: QueryClient, token: string): number {
  const st = qc.getQueryState(['hub-mensagens', token]);
  return (st?.dataUpdateCount ?? 0) + (st?.errorUpdateCount ?? 0);
}

/** The native Mensagens conversation (a pushed screen: the tab bar is hidden). */
export function MensagensAppPage() {
  const { bootstrap, token, workspace } = useHub();
  const { t, i18n } = useTranslation('hubApp');
  const { t: tm } = useTranslation('hubMessages');
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const enabled = bootstrap.feature_mensagens;

  useAppChrome({ hideTabBar: true });
  const keyboardInset = useKeyboardInset();

  const feed = useMensagensFeed(token, { enabled, markSeen: !readOnly });
  const { items, markSeenNow } = feed;

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [sendFailed, setSendFailed] = useState(false);
  const composerField = useRef<HTMLTextAreaElement | null>(null);
  useUnsavedWork(!readOnly && (draft.trim().length > 0 || feed.isSending));

  // New messages ride the unread count query the tab bar polls elsewhere (hidden here, the page
  // observes the same key): a rise after mount refreshes the feed and marks seen again. The first loaded value is the baseline (the hook already marked seen on mount).
  const unread = useMensagensUnreadCount(token, enabled);
  const countLoaded = qc.getQueryData(['hub-mensagens-count', token]) !== undefined;
  const prevUnread = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled || !countLoaded) return;
    const prev = prevUnread.current;
    prevUnread.current = unread;
    if (prev !== null && unread > prev) {
      void qc.invalidateQueries({ queryKey: ['hub-mensagens', token] });
      markSeenNow();
    }
  }, [enabled, countLoaded, unread, qc, token, markSeenNow]);

  // Scroll: land at the bottom, keep the reading position across "load older", follow new
  // items only when already near the end (or right after sending).
  const scroll = useRef({
    landed: false,
    prevHeight: 0,
    prevFirst: null as string | null,
    prevLast: null as string | null,
    older: null as { y: number; height: number } | null,
    /** Feed settles (data + error updates) when a send was armed; null = not armed. */
    afterSend: null as number | null,
  });
  const count = items.length;
  const firstKey = count ? itemKey(items[0]) : null;
  const lastKey = count ? itemKey(items[count - 1]) : null;
  useLayoutEffect(() => {
    const s = scroll.current;
    const height = scrollHeight();
    // Only the post-send refetch may pull the view down: once a later fetch has settled (the
    // send's refetch failed or brought nothing), the send no longer counts.
    if (s.afterSend !== null && feedSettles(qc, token) > s.afterSend + 1) s.afterSend = null;
    if (count > 0) {
      if (!s.landed) {
        s.landed = true;
        scrollToBottom();
      } else if (s.older && firstKey !== s.prevFirst) {
        scrollToY(s.older.y + (height - s.older.height));
        s.older = null;
      } else if (lastKey !== s.prevLast) {
        const nearBottom = s.prevHeight - (getScrollY() + viewportHeight()) <= NEAR_BOTTOM_PX;
        const follow = s.afterSend !== null || nearBottom;
        s.afterSend = null;
        if (follow) scrollToBottom();
      }
    }
    s.prevHeight = height;
    s.prevFirst = firstKey;
    s.prevLast = lastKey;
  }, [count, firstKey, lastKey, qc, token]);

  // A "load older" that settles without prepending (an error) must not hold the marker.
  const { isLoadingOlder } = feed;
  useEffect(() => {
    if (!isLoadingOlder) scroll.current.older = null;
  }, [isLoadingOlder]);

  // The composer grew or shrank (field lines, reply line, alert): its spacer moved the end of
  // the list by the same amount, so a reader at the end stays at the end. Also covers the
  // first measure, when the landing used the spacer's fallback height.
  const composerHeight = useRef(0);
  const onComposerHeight = (h: number) => {
    const delta = Math.max(0, h - composerHeight.current);
    composerHeight.current = h;
    if (!scroll.current.landed) return;
    const before = scrollHeight() - delta;
    if (before - (getScrollY() + viewportHeight()) <= NEAR_BOTTOM_PX) scrollToBottom();
  };

  const loadOlder = () => {
    scroll.current.older = { y: getScrollY(), height: scrollHeight() };
    feed.loadOlder();
  };

  // Set synchronously, so a second tap before the mutation re-renders as pending can't send twice.
  const sendingRef = useRef(false);
  const submit = async () => {
    const text = draft.trim();
    if (!text || feed.isSending || sendingRef.current) return;
    sendingRef.current = true;
    const target = replyTo;
    setSendFailed(false);
    // Armed before the send: the post-send refetch can settle before `send` resolves here.
    scroll.current.afterSend = feedSettles(qc, token);
    try {
      await feed.send(text, target?.post_id ?? null);
      // Text typed and a reply picked while the send was in flight stay.
      setDraft((d) => (d.trim() === text ? '' : d));
      setReplyTo((r) => (r === target ? null : r));
      scrollToBottom();
    } catch {
      scroll.current.afterSend = null;
      setSendFailed(true);
      toast.error(t('messages.sendFailed'));
    } finally {
      sendingRef.current = false;
    }
  };

  if (!enabled) return <Navigate to={base} replace />;

  const now = new Date();
  const groups = groupByDay(items);

  return (
    <div>
      <div className="hub-app-chat">
        {feed.hasOlder && (
          <button
            type="button"
            className="hub-app-chat__older"
            onClick={loadOlder}
            disabled={feed.isLoadingOlder}
          >
            {feed.isLoadingOlder
              ? tm('loading', 'Carregando…')
              : tm('loadPrevious', 'Carregar mensagens anteriores')}
          </button>
        )}
        {feed.isLoading && <p className="hub-app-chat__state">{tm('loading', 'Carregando…')}</p>}
        {/* A failed background refetch keeps the loaded conversation, without the error. */}
        {feed.isError && count === 0 && (
          <div className="hub-app-chat__state">
            <p>{tm('loadError', 'Não foi possível carregar as mensagens.')}</p>
            <button
              type="button"
              className="hub-app-link"
              onClick={() => void qc.refetchQueries({ queryKey: ['hub-mensagens', token] })}
            >
              {t('messages.retry')}
            </button>
          </div>
        )}
        {!feed.isLoading && !feed.isError && count === 0 && (
          <p className="hub-app-chat__state">
            {tm('emptyState', 'Nenhuma mensagem ainda. Envie a primeira!')}
          </p>
        )}
        {groups.map((g) => (
          <Fragment key={g.key}>
            <h2 className="hub-app-chat__day">{dayLabel(g.key, now, locale, t)}</h2>
            {g.items.map((m) => (
              <MessageRow
                key={itemKey(m)}
                item={m}
                base={base}
                locale={locale}
                canReply={!readOnly}
                onReply={(target) => {
                  // Inside the tap, so iOS opens the keyboard.
                  composerField.current?.focus();
                  setReplyTo(target);
                  setSendFailed(false);
                }}
              />
            ))}
          </Fragment>
        ))}
      </div>
      {!readOnly && (
        <MessageComposer
          draft={draft}
          onDraftChange={(text) => {
            setDraft(text);
            setSendFailed(false);
          }}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={() => void submit()}
          sending={feed.isSending}
          failed={sendFailed}
          keyboardInset={keyboardInset}
          fieldRef={composerField}
          onHeightChange={onComposerHeight}
        />
      )}
    </div>
  );
}
