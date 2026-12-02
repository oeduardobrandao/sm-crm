import { useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, Pencil } from 'lucide-react';
import { Cell, GroupedList, PhoneConfirmSheet, PhoneIconButton } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { deleteIdeia } from '../../api';
import { useHub } from '../../HubContext';
import { useHubIdeias } from '../../hooks/useHubIdeias';
import { compactHubToken } from '../../lib/hubLinks';
import {
  IDEIA_STATUS_LABEL,
  canManageIdeiaMedia,
  groupIdeiaReactions,
  isIdeiaMutable,
} from '../../lib/ideiaView';
import { sanitizeExternalUrl } from '../../lib/security';
import { useReadOnly } from '../../shell/useReadOnly';
import type { HubIdeia, IdeiaImage } from '../../types';
import { useAppChrome } from '../ui/AppChromeContext';
import { HubImageViewer } from '../ui/HubImageViewer';
import { openInNewTab } from '../ui/openExternal';
import { scrollToY } from '../ui/scroller';
import { IdeiaAudioGroup, IdeiaImagesGroup } from './ideias/IdeiaMediaGroups';
import { IdeiaFormSheet } from './ideias/IdeiaFormSheet';
import { ReactionsSheet } from './ideias/ReactionsSheet';

/**
 * The Ideia screen: `ideias?ideia=<id>` (ruling 1), rendered from the list cache (ruling 2).
 * While the edit sheet is open the last seen idea stays on screen, so a refetch that drops it
 * never yanks the form away; once the sheet closes the screen shows "indisponível".
 */
export function IdeiaAppPage({ ideiaId }: { ideiaId: string }) {
  const { t } = useTranslation('hubIdeas');
  const { t: ta } = useTranslation('hubApp');
  const { t: tm } = useTranslation('hubMessages');
  const { token, workspace } = useHub();
  const readOnly = useReadOnly();
  const listPath = `/${workspace}/hub/${compactHubToken(token)}/ideias`;
  const lista = useHubIdeias(token);
  const live = lista.data?.ideias.find((i) => i.id === ideiaId) ?? null;

  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<HubIdeia | null>(null);
  // The last idea seen in the list (render-time state update, no effect).
  const [lastSeen, setLastSeen] = useState<HubIdeia | null>(live);
  if (live && live !== lastSeen) setLastSeen(live);
  const ideia = live ?? (editOpen ? lastSeen : null);

  // List and Ideia share a pathname, so the shell never resets scroll: start at the top.
  useLayoutEffect(() => {
    scrollToY(0);
  }, []);

  const canEdit = !!ideia && !readOnly && isIdeiaMutable(ideia);
  const trailing = useMemo(
    () =>
      canEdit ? (
        <PhoneIconButton
          label={t('card.edit', 'Editar')}
          onClick={() => {
            setEditing(ideia);
            setEditOpen(true);
          }}
        >
          <Pencil aria-hidden="true" />
        </PhoneIconButton>
      ) : undefined,
    [canEdit, ideia, t],
  );
  useAppChrome({
    title: t(`tipoLabel.${ideia?.tipo ?? 'ideia'}`),
    trailing,
    backTo: listPath,
  });

  let body;
  if (ideia) {
    body = <IdeiaBody ideia={ideia} listPath={listPath} />;
  } else if (lista.isLoading) {
    body = (
      <p role="status" className="hub-app-ideia__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  } else if (lista.isError) {
    body = (
      <GroupedList aria-label={t('loadError.title', 'Erro ao carregar ideias')}>
        <Cell
          label={t('loadError.title', 'Erro ao carregar ideias')}
          subtitle={lista.error?.message || undefined}
        />
        <Cell
          label={t('loadError.retry', 'Tentar novamente')}
          onClick={() => void lista.refetch()}
        />
      </GroupedList>
    );
  } else {
    body = (
      <GroupedList aria-label={ta('ideias.unavailable', 'Esta ideia não está mais disponível.')}>
        <Cell label={ta('ideias.unavailable', 'Esta ideia não está mais disponível.')} />
        <Cell label={ta('ideias.backToList', 'Ver as ideias')} to={listPath} />
      </GroupedList>
    );
  }

  return (
    <>
      {body}
      {!readOnly && <IdeiaFormSheet open={editOpen} onOpenChange={setEditOpen} editing={editing} />}
    </>
  );
}

function IdeiaBody({ ideia, listPath }: { ideia: HubIdeia; listPath: string }) {
  const { t } = useTranslation('hubIdeas');
  const { t: ta } = useTranslation('hubApp');
  const { token, bootstrap } = useHub();
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const audioEnabled = bootstrap.feature_briefing_audio === true;
  const canDelete = !readOnly && isIdeiaMutable(ideia);
  const canMedia = canManageIdeiaMedia(ideia, readOnly);
  const reactions = groupIdeiaReactions(ideia.ideia_reactions);

  // The one place that opens the image viewer (a later swipe viewer changes only this).
  const [viewing, setViewing] = useState<IdeiaImage | null>(null);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useUnsavedWork(deleting);

  const invalidateList = () => qc.invalidateQueries({ queryKey: ['hub-ideias', token] });

  async function excluir() {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteIdeia(token, ideia.id);
      toast.success(ta('ideias.deleted', 'Ideia excluída.'));
      // Drop the row before the list shows, so it never offers a stale Ideia until the
      // refetch lands.
      qc.setQueryData<{ ideias: HubIdeia[] }>(
        ['hub-ideias', token],
        (d) => d && { ...d, ideias: d.ideias.filter((x) => x.id !== ideia.id) },
      );
      navigate(listPath, { replace: true });
      void invalidateList();
    } catch (e) {
      toast.error(
        (e as Error | undefined)?.message ||
          ta('ideias.deleteError', 'Não foi possível excluir a ideia.'),
      );
      setDeleting(false);
    }
  }

  return (
    <div>
      <h2 className="hub-app-ideia__title">{ideia.titulo}</h2>
      <p className="hub-app-ideia__tags">
        <span className="hub-app-ideia__tag">
          {t(`status.${ideia.status}`, IDEIA_STATUS_LABEL[ideia.status])}
        </span>
        {ideia.tipo === 'solicitacao' && (
          <span className="hub-app-ideia__tag">{t('tipoLabel.solicitacao', 'Solicitação')}</span>
        )}
        {ideia.origem === 'agencia' && (
          <span className="hub-app-ideia__tag hub-app-ideia__tag--agency">
            {t('card.agencySuggestion', 'Sugestão da agência')}
          </span>
        )}
      </p>

      {ideia.descricao && (
        <GroupedList header={t('modal.descricaoLabel', 'Descrição')}>
          <li className="phone-cell">
            <p className="hub-app-post__caption">{ideia.descricao}</p>
          </li>
        </GroupedList>
      )}

      {ideia.links.length > 0 && (
        <GroupedList header={t('modal.linksLabel', 'Links de referência')}>
          {ideia.links.map((link, i) => {
            const href = sanitizeExternalUrl(link);
            return (
              <Cell
                key={i}
                icon={<ExternalLink />}
                label={link}
                disabled={href === '#'}
                onClick={() => openInNewTab(href)}
              />
            );
          })}
        </GroupedList>
      )}

      <IdeiaImagesGroup
        token={token}
        ideia={ideia}
        canManage={canMedia}
        onChanged={() => void invalidateList()}
        onOpenImage={setViewing}
      />

      <IdeiaAudioGroup
        token={token}
        ideia={ideia}
        canWrite={canMedia}
        audioEnabled={audioEnabled}
        onChanged={() => void invalidateList()}
      />

      {ideia.comentario_agencia && (
        <GroupedList
          header={t('card.agencyResponse', 'Resposta da agência')}
          footer={ideia.comentario_autor?.nome}
        >
          <li className="phone-cell">
            <p className="hub-app-post__caption">{ideia.comentario_agencia}</p>
          </li>
        </GroupedList>
      )}

      {reactions.length > 0 && (
        <GroupedList aria-label={ta('ideias.reactions', 'Reações')}>
          <Cell
            label={ta('ideias.reactions', 'Reações')}
            value={
              <span className="hub-app-ideia__reactions">
                {reactions.map((r) => (
                  <span key={r.emoji}>{`${r.emoji} ${r.names.length}`}</span>
                ))}
              </span>
            }
            chevron
            onClick={() => setReactionsOpen(true)}
          />
        </GroupedList>
      )}

      {canDelete && (
        <GroupedList aria-label={t('card.delete', 'Excluir')}>
          <Cell
            label={t('card.delete', 'Excluir')}
            destructive
            disabled={deleting}
            onClick={() => setConfirmDelete(true)}
          />
        </GroupedList>
      )}

      <HubImageViewer
        src={viewing ? sanitizeExternalUrl(viewing.url) : ''}
        alt=""
        open={viewing !== null}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
      />

      {reactions.length > 0 && (
        <ReactionsSheet open={reactionsOpen} onOpenChange={setReactionsOpen} groups={reactions} />
      )}

      {canDelete && (
        <PhoneConfirmSheet
          open={confirmDelete}
          title={ta('ideias.deleteTitle', 'Excluir esta ideia?')}
          message={ta('ideias.cannotUndo', 'Não é possível desfazer.')}
          actions={[
            {
              label: t('card.delete', 'Excluir'),
              destructive: true,
              onSelect: () => {
                setConfirmDelete(false);
                void excluir();
              },
            },
          ]}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}
