import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList, LargeTitleHeader, SegmentedControl } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { hubLinhasQuery, hubMaterialRequestsQuery, hubPostsQuery } from '../../queries';
import { notesForPost, openNoteCount } from '../../lib/mediaNotes';
import { parsePedido } from '../../lib/pedidoParam';
import { sortPostsChronologically } from '../../lib/postView';
import { useMaterialPedido } from '../../hooks/useMaterialPedido';
import { backSegment } from '../ui/navModel';
import { getScrollY, scrollToY } from '../ui/scroller';
import { ApprovalCard } from './aprovacoes/ApprovalCard';
import { LinhaSegment } from './aprovacoes/LinhaSegment';
import { MaterialSegment } from './aprovacoes/MaterialSegment';
import {
  MaterialRequestAppPage,
  MaterialRequestLoadError,
  MaterialRequestLoading,
} from './aprovacoes/MaterialRequestAppPage';

type Segment = 'posts' | 'linha' | 'material';

/**
 * The Aprovações list (no post open): pending posts, plus Linha and Material when present.
 * With `?pedido=<postId>` it is the pushed material request screen instead (ruling 10).
 */
export function AprovacoesAppPage() {
  const { t } = useTranslation('hubApp');
  const { t: tLinha } = useTranslation('hubLinha');
  const { token, workspace, bootstrap } = useHub();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const featureLinha = bootstrap.feature_linha_editorial === true;
  const base = `/${workspace}/hub/${compactHubToken(token)}/aprovacoes`;

  const posts = useQuery(hubPostsQuery(token));
  const linhas = useQuery({ ...hubLinhasQuery(token), enabled: featureLinha });
  const material = useQuery(hubMaterialRequestsQuery(token));
  const linhasWaiting = (linhas.data?.linhas ?? []).filter((l) => l.status === 'enviada').length;
  const materialCount = material.data?.length ?? 0;
  const materialFailed = material.isError && material.data === undefined;
  const pedido = useMaterialPedido(material.data);
  const pedidoId = parsePedido(location.search);
  const pedidoWaiting = pedido.entry === null && pedidoId !== null && material.data === undefined;
  const pedidoLoading = pedidoWaiting && !materialFailed;
  // The request list failed before it ever loaded: the pushed screen shows the error (the route
  // model already draws its nav bar), never the list under it.
  const pedidoFailed = pedidoWaiting && materialFailed;
  const onPedido = pedido.entry !== null || pedidoLoading || pedidoFailed;

  // List and request share a pathname, so the shell's ScrollReset never fires: the request
  // opens at the top, and Back returns to the list's offset saved on "Enviar material".
  const savedY = useRef<number | null>(null);
  const saveScroll = useCallback(() => {
    savedY.current = getScrollY();
  }, []);
  const wasOnPedido = useRef(onPedido);
  useLayoutEffect(() => {
    const was = wasOnPedido.current;
    wasOnPedido.current = onPedido;
    if (!was && onPedido) scrollToY(0);
    else if (was && !onPedido) {
      scrollToY(savedY.current ?? 0);
      savedY.current = null;
    }
  }, [onPedido]);

  const aba = searchParams.get('aba');
  const showLinha = featureLinha && aba === 'linha';
  // Same rule as the web page: stays while loading or with `?pedido=`, drops when empty.
  const showMaterial =
    aba === 'material' &&
    (material.isLoading || materialCount > 0 || materialFailed || searchParams.has('pedido'));
  const active: Segment = showLinha ? 'linha' : showMaterial ? 'material' : 'posts';

  const pending = useMemo(
    () =>
      sortPostsChronologically(
        (posts.data?.posts ?? []).filter((p) => p.status === 'enviado_cliente'),
      ),
    [posts.data?.posts],
  );
  const notes = posts.data?.mediaNotes ?? [];

  const options = [
    { value: 'posts' as const, label: tLinha('abas.posts', { n: pending.length }) },
    ...(featureLinha
      ? [{ value: 'linha' as const, label: tLinha('abas.linha', { n: linhasWaiting }) }]
      : []),
    ...(materialCount > 0 || (showMaterial && materialFailed)
      ? [{ value: 'material' as const, label: tLinha('abas.material', { n: materialCount }) }]
      : []),
  ];

  function select(next: Segment) {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'posts') p.delete('aba');
        else p.set('aba', next);
        return p;
      },
      { replace: true },
    );
  }

  if (pedido.entry) {
    const hubBase = base.replace(/\/aprovacoes$/, '');
    // "Enviei o que tenho": leave where Back would go (the post it came from, or the segment).
    const leave = () =>
      navigate(`${hubBase}/${backSegment(location.state) ?? 'aprovacoes?aba=material'}`, {
        replace: true,
      });
    return <MaterialRequestAppPage entry={pedido.entry} closed={pedido.closed} onDone={leave} />;
  }
  if (pedidoLoading) return <MaterialRequestLoading />;
  if (pedidoFailed) return <MaterialRequestLoadError onRetry={() => void material.refetch()} />;

  const fatal = posts.isError && posts.data === undefined;

  let body;
  if (showLinha) body = <LinhaSegment />;
  else if (showMaterial) body = <MaterialSegment onOpenRequest={saveScroll} />;
  else if (fatal)
    body = (
      <GroupedList aria-label={t('approvals.loadError')}>
        <Cell
          label={t('approvals.loadError')}
          subtitle={t('approvals.retry')}
          onClick={() => void posts.refetch()}
        />
      </GroupedList>
    );
  else if (posts.isLoading) body = null;
  else if (pending.length === 0)
    body = <p className="hub-app-approvals__empty">{t('approvals.empty')}</p>;
  else
    body = (
      <div className="hub-app-approvals__list">
        {pending.map((p) => (
          <ApprovalCard
            key={p.id}
            post={p}
            href={`${base}/${p.id}`}
            openNotes={openNoteCount(notesForPost(notes, p.id))}
          />
        ))}
      </div>
    );

  return (
    <div>
      <LargeTitleHeader title={t('approvals.title')} />
      {options.length >= 2 && (
        <SegmentedControl
          options={options}
          value={active}
          onChange={select}
          aria-label={t('approvals.segments')}
          semantics="tablist"
        />
      )}
      {body}
    </div>
  );
}
