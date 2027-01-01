import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Circle } from 'lucide-react';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../../HubContext';
import { hubMaterialRequestsQuery } from '../../../queries';
import { shortDate } from '../../../lib/materialDates';
import { getTipoLabel } from '../../../lib/postView';
import { useReadOnly } from '../../../shell/useReadOnly';
import { materialTitle, type HubMaterialRequest } from '../../../services/materialRequests';

function RequestGroup({
  request,
  onOpen,
}: {
  request: HubMaterialRequest;
  onOpen: (postId: number) => void;
}) {
  const { t, i18n } = useTranslation('hubMaterial');
  const { t: tApp } = useTranslation('hubApp');
  const tCommon = useTranslation().t;
  const readOnly = useReadOnly();
  const items = request.request.items;
  const total = items.length;
  const done = items.filter((i) => i.done).length;
  const date = shortDate(request.scheduled_at, i18n.language) ?? t('semData');
  const title = materialTitle(request, t('semTitulo'));

  return (
    <GroupedList header={title}>
      <Cell
        label={
          <>
            {t('progresso', { done, count: total })}
            <span
              role="progressbar"
              aria-label={t('progressoRotulo', { done, count: total })}
              aria-valuenow={done}
              aria-valuemin={0}
              aria-valuemax={total}
              className="hub-app-material__progress"
            >
              <span style={{ width: total > 0 ? `${Math.round((done / total) * 100)}%` : '0%' }} />
            </span>
          </>
        }
        subtitle={
          request.tipo
            ? `${getTipoLabel(tCommon, request.tipo, request.video_orientacao)} · ${date}`
            : date
        }
      />
      {items.map((item) => (
        <Cell
          key={item.id}
          icon={item.done ? <Check size={18} /> : <Circle size={18} />}
          label={
            <>
              <span className="sr-only">{item.done ? t('itemEnviado') : t('itemPendente')}: </span>
              {item.label}
            </>
          }
        />
      ))}
      <Cell
        label={readOnly ? tApp('material.view') : tApp('material.send')}
        chevron
        onClick={() => onOpen(request.post_id)}
      />
    </GroupedList>
  );
}

/**
 * The Material segment of the app's Aprovações: one grouped list per open request, in the
 * server's order. "Enviar material" pushes `?aba=material&pedido=<postId>`, and
 * `AprovacoesAppPage` shows the request screen for it (Back returns here).
 */
export function MaterialSegment({ onOpenRequest }: { onOpenRequest?: () => void }) {
  const { t } = useTranslation('hubMaterial');
  const { token } = useHub();
  const navigate = useNavigate();
  const { data, isLoading, isError } = useQuery(hubMaterialRequestsQuery(token));

  function open(postId: number) {
    onOpenRequest?.();
    navigate({ search: `?aba=material&pedido=${postId}` });
  }

  if (isLoading) {
    return (
      <p role="status" className="hub-app-approvals__empty">
        {t('carregando')}
      </p>
    );
  }
  if (data === undefined && isError) {
    return <p className="hub-app-approvals__empty">{t('erro')}</p>;
  }
  const requests = data ?? [];
  if (requests.length === 0) return <p className="hub-app-approvals__empty">{t('vazio')}</p>;
  return (
    <>
      {requests.map((r) => (
        <RequestGroup key={r.post_id} request={r} onOpen={open} />
      ))}
    </>
  );
}
