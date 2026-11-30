import { Suspense, lazy, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList, LargeTitleHeader, SegmentedControl } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { hubLinhasQuery, hubMaterialRequestsQuery, hubPostsQuery } from '../../queries';
import { notesForPost, openNoteCount } from '../../lib/mediaNotes';
import { sortPostsChronologically } from '../../lib/postView';
import { ApprovalCard } from './aprovacoes/ApprovalCard';

// The Linha editorial and Material segments are the web components for now (content mapping).
const LinhaEditorialTab = lazy(() =>
  import('../../pages/aprovacoes/LinhaEditorialTab').then((m) => ({
    default: m.LinhaEditorialTab,
  })),
);
const MaterialTab = lazy(() =>
  import('../../pages/aprovacoes/MaterialTab').then((m) => ({ default: m.MaterialTab })),
);

type Segment = 'posts' | 'linha' | 'material';

/** The Aprovações list (no post open): pending posts, plus Linha and Material when present. */
export function AprovacoesAppPage() {
  const { t } = useTranslation('hubApp');
  const { t: tLinha } = useTranslation('hubLinha');
  const { token, workspace, bootstrap } = useHub();
  const [searchParams, setSearchParams] = useSearchParams();
  const featureLinha = bootstrap.feature_linha_editorial === true;
  const base = `/${workspace}/hub/${compactHubToken(token)}/aprovacoes`;

  const posts = useQuery(hubPostsQuery(token));
  const linhas = useQuery({ ...hubLinhasQuery(token), enabled: featureLinha });
  const material = useQuery(hubMaterialRequestsQuery(token));
  const linhasWaiting = (linhas.data?.linhas ?? []).filter((l) => l.status === 'enviada').length;
  const materialCount = material.data?.length ?? 0;
  const materialFailed = material.isError && material.data === undefined;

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

  const fatal = posts.isError && posts.data === undefined;

  let body;
  if (showLinha) body = <LinhaEditorialTab />;
  else if (showMaterial)
    body = (
      <MaterialTab
        onOpen={(id) =>
          setSearchParams(
            (prev) => {
              const p = new URLSearchParams(prev);
              p.set('pedido', String(id));
              return p;
            },
            { replace: true },
          )
        }
      />
    );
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
      <Suspense fallback={null}>{body}</Suspense>
    </div>
  );
}
