import { useTranslation } from 'react-i18next';
import { useDroppable, useDraggable, useDndContext } from '@dnd-kit/core';
import type { ClientePost } from '@/store/posts';
import {
  TIPO_LABELS,
  TIPO_BADGE_COLORS,
  TIPO_COLORS,
  FORMAT_ORDER,
  postFormat,
} from '../postLabels';
import { LOCKED_STATUSES } from './CalendarGrid';

interface UnscheduledPostsSidebarProps {
  posts: ClientePost[];
  /** `null` = contexto de post avulso: o conjunto "nosso" são os avulsos do
   *  cliente (`workflow_id === null`), e todo post de fluxo é que é estrangeiro. */
  currentWorkflowId: number | null;
}

function DraggablePostCard({ post }: { post: ClientePost }) {
  const { t } = useTranslation('entregas');
  const isLocked = LOCKED_STATUSES.has(post.status);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `unscheduled-${post.id}`,
    data: { post },
    disabled: isLocked,
  });
  const colors = TIPO_BADGE_COLORS[postFormat(post)];

  return (
    <div
      ref={setNodeRef}
      className="sidebar-post-card"
      style={{
        opacity: isDragging ? 0.4 : 1,
        cursor: isLocked ? 'not-allowed' : 'grab',
      }}
      {...(isLocked ? {} : { ...attributes, ...listeners })}
      title={
        isLocked
          ? t('unscheduledSidebar.locked')
          : t('unscheduledSidebar.dragToSchedule', { title: post.titulo })
      }
    >
      <div className="sidebar-post-title">{post.titulo || t('calendarGrid.untitled')}</div>
      <div className="sidebar-post-meta">
        <span className="sidebar-tipo-badge" style={{ background: colors.bg, color: colors.text }}>
          {TIPO_LABELS[postFormat(post)]}
        </span>
        <span className="sidebar-workflow-label">
          {post.workflow_titulo ?? t('calendarGrid.avulso')}
        </span>
      </div>
    </div>
  );
}

export function UnscheduledPostsSidebar({
  posts,
  currentWorkflowId,
}: UnscheduledPostsSidebarProps) {
  const { t } = useTranslation('entregas');
  const isAvulsoContext = currentWorkflowId === null;
  const { setNodeRef, isOver } = useDroppable({ id: 'unscheduled-zone' });
  const { active } = useDndContext();
  const draggingPost = active?.data.current?.post as ClientePost | undefined;
  // Don't invite a drop we're going to reject.
  const willAccept = !draggingPost || draggingPost.workflow_id === currentWorkflowId;
  const highlight = isOver && willAccept;

  const currentWorkflowPosts = posts.filter((p) => p.workflow_id === currentWorkflowId);

  return (
    <div
      ref={setNodeRef}
      className="calendar-sidebar"
      style={{
        borderColor: highlight ? 'var(--primary-color)' : undefined,
        boxShadow: highlight ? '0 0 12px rgba(234, 179, 8, 0.2)' : undefined,
      }}
    >
      <div className="sidebar-header">
        <div className="sidebar-title">{t('publicacaoPill.noDate')}</div>
        <div className="sidebar-subtitle">{t('unscheduledSidebar.subtitle')}</div>
      </div>

      <div className="sidebar-posts-list">
        {currentWorkflowPosts.length === 0 ? (
          <div className="sidebar-empty">{t('unscheduledSidebar.allScheduled')}</div>
        ) : (
          currentWorkflowPosts.map((post) => <DraggablePostCard key={post.id} post={post} />)
        )}
      </div>

      <div className="sidebar-legend">
        <div className="sidebar-legend-title">{t('unscheduledSidebar.legend')}</div>
        <div className="sidebar-legend-tipos">
          {FORMAT_ORDER.map((format) => (
            <span key={format} className="sidebar-legend-item">
              <span className="sidebar-legend-dash" style={{ background: TIPO_COLORS[format] }} />
              {TIPO_LABELS[format]}
            </span>
          ))}
        </div>
        <div className="sidebar-legend-item sidebar-legend-item--ownership">
          <span className="sidebar-legend-swatch" />
          {isAvulsoContext
            ? t('unscheduledSidebar.fromFluxo')
            : t('unscheduledSidebar.fromOtherWorkflow')}
        </div>
      </div>
    </div>
  );
}
