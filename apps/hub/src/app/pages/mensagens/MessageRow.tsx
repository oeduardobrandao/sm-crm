import { CheckCircle2, FilePen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  eventKind,
  isEventRow,
  mediaNoteKind,
  otherPersonName,
  postSuffixKind,
} from '../../../lib/mensagensView';
import type { MensagemFeedItem } from '../../../types';
import { PostLinkChip } from './PostLinkChip';

export interface ReplyTarget {
  post_id: number;
  titulo: string;
}

function formatTime(iso: string, locale: string): string {
  return new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/** One item of the conversation: a centred event row, or a bubble (agency left, client right). */
export function MessageRow({
  item: m,
  base,
  locale,
  canReply,
  onReply,
}: {
  item: MensagemFeedItem;
  base: string;
  locale: string;
  canReply: boolean;
  onReply: (target: ReplyTarget) => void;
}) {
  const { t } = useTranslation('hubMessages');
  const time = formatTime(m.created_at, locale);

  if (isEventRow(m)) {
    const kind = eventKind(m);
    const label =
      kind === 'editSuggestion'
        ? t('events.editSuggestion', 'Você sugeriu edições')
        : kind === 'approved'
          ? t('events.approved', 'Você aprovou o post')
          : t('events.correctionRequested', 'Você pediu correção');
    const Icon = kind === 'editSuggestion' ? FilePen : CheckCircle2;
    return (
      <div className="hub-app-chat__event">
        <Icon size={13} aria-hidden="true" />
        <span>{label}</span>
        {m.post_id != null && (
          <PostLinkChip postId={m.post_id} titulo={m.post_titulo} base={base} />
        )}
        <span>{time}</span>
      </div>
    );
  }

  const mine = !m.is_workspace_user;
  // Agency rows always carry a name; on the client side only another person does.
  const author = mine ? otherPersonName(m) : (m.author_name ?? t('defaultAuthorName', 'Equipe'));
  const noteKind = mediaNoteKind(m);
  const noteLabel =
    noteKind === 'mediaNote'
      ? t('mediaNote', 'Comentário na mídia')
      : noteKind === 'mediaNoteReply'
        ? t('mediaNoteReply', 'Resposta a um comentário na mídia')
        : null;
  const suffixKind = postSuffixKind(m);
  const suffix =
    suffixKind === 'correction'
      ? t('postSuffix.correction', ' · correção')
      : suffixKind === 'approved'
        ? t('postSuffix.approved', ' · aprovação')
        : '';

  return (
    <div className={`hub-app-chat__row${mine ? ' hub-app-chat__row--mine' : ''}`}>
      {author && <span className="hub-app-chat__author">{author}</span>}
      {m.post_id != null && (
        <PostLinkChip postId={m.post_id} titulo={m.post_titulo} suffix={suffix} base={base} />
      )}
      <div className={`hub-app-chat__bubble${mine ? ' hub-app-chat__bubble--mine' : ''}`}>
        {noteLabel && <p className="hub-app-chat__note">{noteLabel}</p>}
        {m.content}
      </div>
      <span className="hub-app-chat__meta">
        {time}
        {canReply && m.post_id != null && (
          <button
            type="button"
            className="hub-app-chat__reply"
            onClick={() =>
              onReply({
                post_id: m.post_id!,
                titulo: m.post_titulo ?? t('defaultPostTitle', 'Post'),
              })
            }
          >
            {t('reply', 'Responder')}
          </button>
        )}
      </span>
    </div>
  );
}
