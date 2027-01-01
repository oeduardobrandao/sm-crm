import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronUp, ChevronDown, CircleDashed, Plus, Route, Users } from 'lucide-react';
import type { ActivePost } from '@/store';
import type { BoardCard } from '../hooks/useEntregasData';
import { Button } from '@/components/ui/button';
import { CardListSkeleton, TableSkeleton } from '@/components/ui/skeletons';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import { BoardClienteAvatar } from '../components/BoardClienteAvatar';
import { formatPostDate } from '@/utils/postDate';
import { formatEtapaDeadlineDay, formatEtapaPrazo } from '../etapaPrazo';
import { postStageOf, postResponsavelIdOf, type PostStage } from '../postStage';
import type { ListGroupBy } from '../viewQuery';
import { allGroupsCollapsed, groupListRows, toggleKey } from '../listGrouping';
import { ListGroupHeaderRow } from '../components/ListGroupHeaderRow';
import { ListGroupsToggle } from '../components/ListGroupsToggle';
import type { PostEntity } from '../boardEntity';
import { POST_STATUS_ORDER, TIPO_LABELS, postFormat } from '../postLabels';
import { useStatusRegistry } from '@/hooks/useStatusRegistry';
import { PostMaterialBadge } from '../materialContext';
import { PostStatusChip } from '../components/PostStatusChip';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import {
  PhoneActivePostListRow,
  PhoneListSections,
  PhoneRowAside,
  type PhoneRowDisplay,
} from '../phone/PhoneListRows';

interface PostsListViewProps {
  posts: ActivePost[];
  isLoading: boolean;
  openableWorkflowIds: Set<number>;
  onPostClick: (post: ActivePost) => void;
  /** Fluxo tag click — opens the whole workflow card (not a single post). */
  onFluxoClick: (workflowId: number) => void;
  /** Unfiltered board cards keyed by workflow id — source of the workflow's
   *  cliente (avatar/cor), current etapa, its responsible and its deadline. */
  cardsByWorkflowId: Map<number, BoardCard>;
  /** True while any Publicações filter (busca, cliente, etc.) narrows `posts` --
   *  the empty state only offers "Criar post avulso" once it's genuinely empty. */
  filtersActive: boolean;
  /** Opens NewAvulsoDialog from the unfiltered empty state's CTA. */
  onCreateAvulso: () => void;
  /** post id → processo individual ativo (spec §4.4). Só posts avulsos
   *  aparecem aqui; é daqui que saem a etapa, o responsável e o prazo de um
   *  avulso em produção, que não tem card de fluxo para consultar. */
  postEntityByPostId?: Map<number, PostEntity>;
  /** "Agrupar por" da Lista. 'nenhum' (padrão) = tabela corrida. */
  groupBy?: ListGroupBy;
  /** Nome de cada membro: o responsável de um avulso sem etapa vem do
   *  responsavel_id do próprio post, que não tem card nem processo para dar o nome. */
  membroNomeById?: ReadonlyMap<number, string>;
  /** Quantos postados a página tirou de `posts` (ficam ocultos por padrão). Com
   *  a lista vazia só por eles, o estado vazio diz isso em vez de oferecer criar
   *  um avulso. */
  hiddenPostados?: number;
}

/** Column keys; each label lives at `postsListView.columns.<key>`. */
const COLUMNS = [
  'titulo',
  'cliente',
  'fluxo',
  'etapa',
  'tipo',
  'status',
  'responsavel',
  'prazo_etapa',
  'agendado',
] as const;

const oneLineCell: React.CSSProperties = {
  padding: '0.6rem 1rem',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: 220,
};

const EMPTY_NOMES: ReadonlyMap<number, string> = new Map();

/** Responsável pela regra do filtro "Responsável" (postResponsavelIdOf): o da
 *  etapa, ou o responsavel_id do próprio post quando ele não está em etapa
 *  nenhuma. Célula, ordenação e agrupamento leem daqui. */
function resolveResponsavel(
  p: ActivePost,
  stage: PostStage | undefined,
  nomes: ReadonlyMap<number, string>,
): { id: number | null; nome: string } {
  const id = postResponsavelIdOf(p, stage);
  const nome = stage ? stage.responsavelNome : id != null ? (nomes.get(id) ?? '') : '';
  return { id, nome };
}

/** Read-only sortable table of every post across active workflows. Clicking a row
 *  opens the post in its workflow drawer. */
export function PostsListView({
  posts,
  isLoading,
  openableWorkflowIds,
  onPostClick,
  onFluxoClick,
  cardsByWorkflowId,
  filtersActive,
  onCreateAvulso,
  postEntityByPostId,
  groupBy = 'nenhum',
  membroNomeById = EMPTY_NOMES,
  hiddenPostados = 0,
}: PostsListViewProps) {
  const { t } = useTranslation('entregasViews');
  const [sort, setSort] = useState<{ column: string; direction: 'asc' | 'desc' }>({
    column: 'agendado',
    direction: 'asc',
  });
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const statusRegistry = useStatusRegistry();
  const isPhone = !useIsDesktop(768);

  // A post avulso has no workflow_id to look up -- undefined here means the same
  // "no card" state every caller below already treats as "no fluxo".
  const cardOf = (p: ActivePost) =>
    p.workflow_id != null ? cardsByWorkflowId.get(p.workflow_id) : undefined;
  // Etapa, responsável e prazo saem da MESMA projeção que a barra de filtros usa
  // (postStageOf): o fluxo para um post amarrado, o processo individual para um
  // avulso. Ler card e processo por caminhos diferentes aqui e lá era o que
  // deixava a linha visível com o filtro de responsável achando que ela não existe.
  const stageOf = (p: ActivePost) =>
    postStageOf(cardOf(p), p.workflow_id == null ? postEntityByPostId?.get(p.id) : undefined);
  const membroNome = (p: ActivePost) => resolveResponsavel(p, stageOf(p), membroNomeById).nome;

  const sorted = useMemo(() => {
    const dir = sort.direction === 'asc' ? 1 : -1;
    const column = sort.column;
    // Um post sem fluxo carregado E sem processo individual não está em etapa
    // nenhuma: afunda no fim das ordenações de etapa/prazo nos DOIS sentidos; o
    // responsável dele é o responsavel_id do próprio post (resolveResponsavel).
    const stageForSort = (p: ActivePost) =>
      postStageOf(
        p.workflow_id != null ? cardsByWorkflowId.get(p.workflow_id) : undefined,
        p.workflow_id == null ? postEntityByPostId?.get(p.id) : undefined,
      );
    const nome = (p: ActivePost) => resolveResponsavel(p, stageForSort(p), membroNomeById).nome;
    const etapaNome = (p: ActivePost) => stageForSort(p)?.etapaNome || '';
    const prazoDias = (p: ActivePost) => {
      const stage = stageForSort(p);
      return stage?.hasPrazo ? stage.deadline.diasRestantes : undefined;
    };
    return [...posts].sort((a, b) => {
      switch (column) {
        case 'titulo':
          return dir * a.titulo.localeCompare(b.titulo);
        case 'cliente':
          return dir * a.cliente_nome.localeCompare(b.cliente_nome);
        case 'fluxo':
          return dir * (a.workflow_titulo ?? '').localeCompare(b.workflow_titulo ?? '');
        case 'tipo':
          return dir * TIPO_LABELS[postFormat(a)].localeCompare(TIPO_LABELS[postFormat(b)]);
        case 'status':
          return dir * (POST_STATUS_ORDER.indexOf(a.status) - POST_STATUS_ORDER.indexOf(b.status));
        case 'etapa':
          return dir * etapaNome(a).localeCompare(etapaNome(b));
        case 'responsavel':
          return dir * nome(a).localeCompare(nome(b));
        case 'prazo_etapa': {
          const da = prazoDias(a);
          const db = prazoDias(b);
          if (da == null && db == null) return 0;
          if (da == null) return 1;
          if (db == null) return -1;
          return dir * (da - db);
        }
        case 'agendado': {
          // Unscheduled posts sink to the bottom in BOTH directions.
          if (a.scheduled_at == null && b.scheduled_at == null) return 0;
          if (a.scheduled_at == null) return 1;
          if (b.scheduled_at == null) return -1;
          return dir * a.scheduled_at.localeCompare(b.scheduled_at);
        }
        default:
          return 0;
      }
    });
  }, [posts, sort, cardsByWorkflowId, postEntityByPostId, membroNomeById]);

  if (isLoading) {
    return isPhone ? (
      <CardListSkeleton rows={6} />
    ) : (
      <TableSkeleton rows={8} columns={COLUMNS.length} />
    );
  }

  if (posts.length === 0) {
    return (
      <div
        className="card animate-up"
        style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}
      >
        {hiddenPostados > 0 ? (
          <p>{t('shared.hiddenPostados', { count: hiddenPostados })}</p>
        ) : filtersActive ? (
          <p>{t('shared.noPostsFiltered')}</p>
        ) : (
          <>
            <p>{t('shared.noPostsYet')}</p>
            <Button type="button" onClick={onCreateAvulso} style={{ marginTop: '1rem' }}>
              <Plus className="h-4 w-4" />
              {t('shared.createAvulso')}
            </Button>
          </>
        )}
      </div>
    );
  }

  const handleSort = (key: string) => {
    if (sort.column === key) {
      setSort({ column: key, direction: sort.direction === 'asc' ? 'desc' : 'asc' });
    } else {
      setSort({ column: key, direction: 'asc' });
    }
  };

  const renderRow = (p: ActivePost) => {
    const workflowId = p.workflow_id;
    // A post avulso (no workflow) is always openable -- only a wired post
    // depends on its workflow still being an active, loaded card.
    const openable = workflowId == null || openableWorkflowIds.has(workflowId);
    const card = cardOf(p);
    const stage = stageOf(p);
    const processEtapa = workflowId == null ? postEntityByPostId?.get(p.id)?.etapaNome : undefined;
    const prazo = stage?.hasPrazo ? formatEtapaPrazo(stage.deadline) : null;
    const collaborators = p.ig_collaborators ?? [];
    const prazoDate = stage?.prazoDate ?? null;
    return (
      <tr
        key={p.id}
        onClick={openable ? () => onPostClick(p) : undefined}
        style={{
          cursor: openable ? 'pointer' : 'default',
          borderBottom: '1px solid var(--border-color)',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface-2)')}
        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
      >
        <td style={oneLineCell}>{p.titulo || t('shared.untitledPost')}</td>
        <td style={{ padding: '0.6rem 1rem' }}>
          {p.cliente_id != null ? (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <BoardClienteAvatar
                    srcs={[card?.clienteAvatarUrl, card?.cliente?.foto_url]}
                    nome={p.cliente_nome || '?'}
                    cor={card?.cliente?.cor}
                    alt={p.cliente_nome}
                    imgStyle={{ display: 'block' }}
                  />
                </TooltipTrigger>
                <TooltipContent>{p.cliente_nome || '—'}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            '—'
          )}
        </td>
        <td style={{ ...oneLineCell, overflow: 'visible' }}>
          {workflowId == null ? (
            processEtapa ? (
              <span className="post-fluxo-tag post-fluxo-tag--avulso post-fluxo-tag--individual">
                <Route size={11} aria-hidden="true" style={{ flexShrink: 0 }} />
                {t('shared.individual')} · {processEtapa}
              </span>
            ) : (
              <span className="post-fluxo-tag post-fluxo-tag--avulso">
                <CircleDashed size={11} aria-hidden="true" style={{ flexShrink: 0 }} />
                {t('shared.avulso')}
              </span>
            )
          ) : card ? (
            <button
              type="button"
              className="post-fluxo-tag"
              onClick={(e) => {
                e.stopPropagation();
                onFluxoClick(workflowId);
              }}
              title={t('shared.openWorkflowTitle', { title: p.workflow_titulo ?? '' })}
            >
              {p.workflow_titulo}
            </button>
          ) : (
            <span className="post-fluxo-tag post-fluxo-tag--static">{p.workflow_titulo}</span>
          )}
        </td>
        <td style={{ padding: '0.6rem 1rem', whiteSpace: 'nowrap' }}>{stage?.etapaNome || '—'}</td>
        <td style={{ padding: '0.6rem 1rem' }}>
          <span className="post-tipo-badge">{TIPO_LABELS[postFormat(p)]}</span>
          {p.ig_trial_strategy && (
            <span className="post-tipo-badge post-tipo-badge--trial">{t('shared.trial')}</span>
          )}
          {collaborators.length > 0 && (
            <span
              className="post-tipo-badge post-tipo-badge--collab"
              title={t('shared.collaboratorsTitle', {
                list: collaborators.map((u) => `@${u}`).join(', '),
              })}
            >
              <Users className="h-3 w-3" aria-hidden="true" />
              {t('shared.collab', { n: collaborators.length })}
            </span>
          )}
        </td>
        <td style={{ padding: '0.6rem 1rem', whiteSpace: 'nowrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <PostStatusChip post={p} registry={statusRegistry} />
            <PostMaterialBadge postId={p.id} status={p.status} />
          </span>
        </td>
        <td
          style={{ padding: '0.6rem 1rem', whiteSpace: 'nowrap' }}
          title={stage ? t('postsListView.etapaTitle', { name: stage.etapaNome }) : undefined}
        >
          {membroNome(p) || '—'}
        </td>
        <td style={{ padding: '0.6rem 1rem', whiteSpace: 'nowrap' }}>
          {prazo ? (
            <>
              <span style={{ color: prazo.color, fontWeight: 600 }}>{prazo.label}</span>
              {prazoDate && (
                <span style={{ color: 'var(--text-muted)' }}>
                  {' '}
                  · {formatEtapaDeadlineDay(prazoDate)}
                </span>
              )}
            </>
          ) : (
            '—'
          )}
        </td>
        <td style={{ padding: '0.6rem 1rem', whiteSpace: 'nowrap' }}>
          {p.scheduled_at ? formatPostDate(p.scheduled_at) : '—'}
        </td>
      </tr>
    );
  };

  const groups =
    groupBy === 'nenhum'
      ? null
      : groupListRows(
          sorted,
          groupBy,
          {
            prazo: (p) => {
              const s = stageOf(p);
              return s ? { date: s.prazoDate, deadline: s.deadline } : undefined;
            },
            postagem: (p) => (p.scheduled_at ? new Date(p.scheduled_at) : null),
            cliente: (p) => ({ id: p.cliente_id, nome: p.cliente_nome }),
            responsavel: (p) => resolveResponsavel(p, stageOf(p), membroNomeById),
            etapa: (p) => stageOf(p)?.etapaNome ?? '',
          },
          new Date(),
        );
  const groupKeys = groups?.map((g) => g.key) ?? [];
  const allCollapsed = allGroupsCollapsed(groupKeys, collapsed);
  const toggleAll = () => setCollapsed(allCollapsed ? new Set() : new Set(groupKeys));

  if (isPhone) {
    // Celular (D20): linhas agrupadas com ações de deslizar no lugar da tabela. As
    // colunas que não cabem na linha (fluxo, tipo, agendado) vão para a terceira linha.
    const renderPhoneRow = (p: ActivePost) => {
      const workflowId = p.workflow_id;
      const openable = workflowId == null || openableWorkflowIds.has(workflowId);
      const card = cardOf(p);
      const stage = stageOf(p);
      const processEtapa =
        workflowId == null ? postEntityByPostId?.get(p.id)?.etapaNome : undefined;
      const prazo = stage?.hasPrazo ? formatEtapaPrazo(stage.deadline) : null;
      const fluxo =
        workflowId == null
          ? processEtapa
            ? t('shared.individual')
            : t('shared.avulso')
          : p.workflow_titulo || t('postsListView.fluxoFallback');
      const display: PhoneRowDisplay = {
        title: p.titulo || t('shared.untitledPost'),
        subtitle: [
          p.cliente_nome || t('chartData.semCliente'),
          stage?.etapaNome,
          membroNome(p) || t('chartData.semResponsavel'),
        ]
          .filter(Boolean)
          .join(' · '),
        meta: [
          fluxo,
          TIPO_LABELS[postFormat(p)],
          p.ig_trial_strategy ? t('shared.trial') : null,
          (p.ig_collaborators?.length ?? 0) > 0
            ? t('shared.collab', { n: p.ig_collaborators?.length })
            : null,
          p.scheduled_at
            ? t('postsListView.scheduledMeta', { date: formatPostDate(p.scheduled_at) })
            : null,
        ]
          .filter(Boolean)
          .join(' · '),
        aside: (
          <PhoneRowAside
            status={
              <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.25rem' }}>
                <PostStatusChip post={p} registry={statusRegistry} />
                <PostMaterialBadge postId={p.id} status={p.status} />
              </span>
            }
            deadline={prazo?.label}
            overdue={!!stage?.deadline.estourado}
          />
        ),
      };
      return (
        <PhoneActivePostListRow
          key={p.id}
          post={p}
          display={display}
          onOpen={openable ? () => onPostClick(p) : undefined}
          onOpenFluxo={workflowId != null && card ? () => onFluxoClick(workflowId) : undefined}
        />
      );
    };
    return (
      <PhoneListSections
        label={t('postsListView.phoneLabel')}
        groups={groups}
        rows={sorted}
        renderRow={renderPhoneRow}
        collapsed={collapsed}
        onToggleGroup={(key) => setCollapsed((prev) => toggleKey(prev, key))}
        allCollapsed={allCollapsed}
        onToggleAll={toggleAll}
      />
    );
  }

  return (
    <div className="animate-up card" style={{ overflow: 'auto' }}>
      {groups && groups.length > 1 && (
        <ListGroupsToggle allCollapsed={allCollapsed} onToggle={toggleAll} />
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
        <thead>
          <tr>
            {COLUMNS.map((col) => (
              <th
                key={col}
                onClick={() => handleSort(col)}
                style={{
                  padding: '0.75rem 1rem',
                  textAlign: 'left',
                  cursor: 'pointer',
                  userSelect: 'none',
                  whiteSpace: 'nowrap',
                  borderBottom: '1px solid var(--border-color)',
                  color: sort.column === col ? 'var(--accent)' : 'var(--text-secondary)',
                  fontWeight: 600,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                  {t(`postsListView.columns.${col}`)}
                  {sort.column === col ? (
                    sort.direction === 'asc' ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )
                  ) : null}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {groups ? (
          groups.map((g) => {
            const isCollapsed = collapsed.has(g.key);
            return (
              <tbody key={g.key}>
                <ListGroupHeaderRow
                  label={g.label}
                  sub={g.sub}
                  count={g.rows.length}
                  danger={g.danger}
                  colSpan={COLUMNS.length}
                  collapsed={isCollapsed}
                  onToggle={() => setCollapsed((prev) => toggleKey(prev, g.key))}
                />
                {!isCollapsed && g.rows.map(renderRow)}
              </tbody>
            );
          })
        ) : (
          <tbody>{sorted.map(renderRow)}</tbody>
        )}
      </table>
    </div>
  );
}
