import { Fragment, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BottomSheet,
  Cell,
  FormRow,
  GroupedList,
  SegmentedControl,
  useSheetActions,
} from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { pinNumbers } from '@mesaas/ui/mediaPins/geometry';
import type { HubPost } from '../../../types';
import { usePostHistory } from '../../../hooks/usePostHistory';
import { buildHistoryEntries, selectComments, type HistoryEntry } from '../../../lib/postHistory';
import {
  getClientStatusLabel,
  isInProduction,
  isPostClientVisible,
  pickPostCardKind,
} from '../../../lib/postView';
import { anchorLabel } from '../../../lib/mediaNotes';
import { formatDate } from '../../../components/PostCard';
import { useReadOnly } from '../../../shell/useReadOnly';
import type { ReferenceItem } from '../../../types/postReferences';
import { ReferenceCell } from '../references/ReferenceCells';
import { isViewerReference, openReferenceExternally } from '../references/ReferenceActions';

type Tab = 'history' | 'comments';

/** "Comentários e histórico" of the Post screen: the content of PostHistoryPanel in kit cells. */
export function PostHistorySheet({
  open,
  onOpenChange,
  post,
  token,
  onDirtyChange,
  references,
  onOpenReference,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: HubPost;
  token: string;
  /** An unsent comment (typed or in flight) exists; the screen asks before discarding it. */
  onDirtyChange?: (dirty: boolean) => void;
  /** The post's references: the ones sent with a correction show under it. */
  references?: ReferenceItem[];
  /** Opens an image or video reference in the viewer, after this sheet has closed. */
  onOpenReference?: (item: ReferenceItem) => void;
}) {
  const { t } = useTranslation('hubApp');
  const { t: tp, i18n } = useTranslation('hubPosts');
  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const [tab, setTab] = useState<Tab>('history');
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState(false);
  const visible = isPostClientVisible(post);
  const history = usePostHistory(token, post.id, open && visible);
  const { sending } = history;
  const readOnly = useReadOnly();
  // Same rule as the web panel: hub-approve rejects comments on internal statuses.
  const canComment = !isInProduction(post) && !readOnly;
  const dirty = canComment && (text.trim() !== '' || sending);
  useUnsavedWork(dirty);
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => onDirtyRef.current?.(false), []);

  async function send() {
    const body = text.trim();
    if (!body || sending || !canComment) return;
    setSendError(false);
    if (await history.send(body)) setText('');
    else setSendError(true);
  }

  function actor(
    source: 'client' | 'team' | 'system' | boolean,
    personName?: string | null,
    isMine?: boolean,
  ): string {
    if (source === 'client' || source === false) {
      if (personName && isMine !== true) return personName;
      return tp('history.actor.you', 'Você');
    }
    if (source === 'system') return tp('history.actor.system', 'Sistema');
    return tp('history.actor.team', 'Equipe');
  }

  const data = history.data;
  const isTextPost = pickPostCardKind(post) === 'text';
  const entries = data ? buildHistoryEntries(data, { bodyPost: isTextPost }) : [];
  const pinNumberOf = pinNumbers(data?.media_notes ?? [], (n) => n.link_id);
  const comments = data ? selectComments(data) : [];

  function entryCell(entry: HistoryEntry) {
    const when = formatDate(entry.at, dateLang);
    if (entry.kind === 'send') {
      return (
        <Cell
          key={entry.key}
          label={tp('history.sentVersion', 'v{{version}}: enviado para aprovação', {
            version: entry.version,
          })}
          subtitle={actor('team')}
          value={when}
        />
      );
    }
    if (entry.kind === 'approval') {
      const lines = [
        actor(entry.byTeam, entry.personName, entry.isMine),
        entry.motivo
          ? `${tp('history.motivoLabel', 'Motivo')}: ${tp(`correctionReason.${entry.motivo}`, entry.motivo)}`
          : null,
        entry.comentario,
        entry.openNoteCount > 0
          ? tp('history.openNotes', '{{count}} comentários na mídia em aberto', {
              count: entry.openNoteCount,
            })
          : null,
      ].filter(Boolean);
      const attached =
        entry.action === 'correcao'
          ? (references ?? []).filter((r) => r.post_approval_id === entry.approvalId)
          : [];
      return (
        <Fragment key={entry.key}>
          <Cell
            label={
              entry.action === 'aprovado'
                ? tp('history.approved', 'Aprovado')
                : tp('history.correctionRequested', 'Correção solicitada')
            }
            subtitle={<span className="whitespace-pre-wrap">{lines.join('\n')}</span>}
            value={when}
          />
          {attached.map((item) => (
            <HistoryReference key={`ref-${item.id}`} item={item} onOpen={onOpenReference} />
          ))}
        </Fragment>
      );
    }
    if (entry.kind === 'note') {
      const status =
        entry.note.status === 'open'
          ? tp('mediaNotes.statusOpen')
          : tp('mediaNotes.statusResolved');
      return (
        <Cell
          key={entry.key}
          label={anchorLabel(entry.note, tp, pinNumberOf.get(entry.note.id))}
          subtitle={
            <span className="whitespace-pre-wrap">{`${tp('history.actor.you', 'Você')} · ${status}\n${entry.note.body}`}</span>
          }
          value={when}
        />
      );
    }
    return (
      <Cell
        key={entry.key}
        label={getClientStatusLabel(tp, entry.to_status)}
        subtitle={actor(entry.source)}
        value={when}
      />
    );
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('post.history')}
      detents={['large']}
    >
      <SegmentedControl<Tab>
        aria-label={t('post.history')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'history', label: tp('history.tabHistory', 'Histórico') },
          { value: 'comments', label: tp('history.tabComments', 'Comentários') },
        ]}
      />
      {history.loading && (
        <p className="hub-app-post__note">{tp('history.loading', 'Carregando histórico...')}</p>
      )}
      {history.error && (
        <p className="hub-app-post__note">
          {tp('history.loadError', 'Não foi possível carregar o histórico.')}
        </p>
      )}
      {data && tab === 'history' && (
        <GroupedList aria-label={tp('history.tabHistory', 'Histórico')}>
          {entries.length === 0 ? (
            <Cell label={tp('history.empty', 'Nenhum evento registrado ainda.')} />
          ) : (
            entries.map(entryCell)
          )}
        </GroupedList>
      )}
      {data && tab === 'comments' && (
        <>
          <GroupedList aria-label={tp('history.tabComments', 'Comentários')}>
            {comments.length === 0 ? (
              <Cell
                label={tp('history.emptyComments', 'Nenhum comentário ainda. Escreva o primeiro.')}
              />
            ) : (
              comments.map((c) => (
                <Cell
                  key={c.id}
                  label={actor(c.is_workspace_user, c.hub_person_nome, c.is_mine)}
                  subtitle={<span className="whitespace-pre-wrap">{c.comentario}</span>}
                  value={formatDate(c.created_at, dateLang)}
                />
              ))
            )}
          </GroupedList>
          {canComment && (
            <>
              <GroupedList aria-label={tp('history.composerPlaceholder')}>
                <FormRow
                  label={tp('history.composerPlaceholder', 'Escreva um comentário sobre este post')}
                  error={
                    sendError
                      ? tp('history.sendError', 'Não foi possível enviar o comentário.')
                      : undefined
                  }
                  textarea={{
                    value: text,
                    onChange: (e) => setText(e.target.value),
                    maxLength: 4000,
                    rows: 3,
                  }}
                />
              </GroupedList>
              <button
                type="button"
                className="hub-app-post__btn hub-app-post__btn--primary hub-app-post__btn--block"
                disabled={sending || text.trim() === ''}
                onClick={() => void send()}
              >
                {sending ? tp('history.sending', 'Enviando...') : tp('history.send', 'Enviar')}
              </button>
            </>
          )}
        </>
      )}
    </BottomSheet>
  );
}

/**
 * A reference sent with a correction. Images and videos open in the viewer once this sheet
 * has closed (the viewer never sits over an open sheet); documents and links open outside.
 */
function HistoryReference({
  item,
  onOpen,
}: {
  item: ReferenceItem;
  onOpen?: (item: ReferenceItem) => void;
}) {
  const { closeThen } = useSheetActions();
  return (
    <ReferenceCell
      item={item}
      onSelect={(it) => {
        if (!isViewerReference(it)) openReferenceExternally(it);
        else if (onOpen) closeThen(() => onOpen(it));
      }}
    />
  );
}
