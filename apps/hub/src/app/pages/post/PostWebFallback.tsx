import { lazy, Suspense } from 'react';
import type { HubPost, HubPostsResponse } from '../../../types';
import { isAutoPublishActive } from '../../../lib/autoPublish';

const PostDetailDialog = lazy(() =>
  import('../../../components/posts/PostDetailDialog').then((m) => ({
    default: m.PostDetailDialog,
  })),
);

/**
 * The web dialog for this one post, for the pieces the app screen does not rebuild yet
 * (media notes, edit suggestion, references; ruling 5). Mounted only while open, so the
 * dialog's chunk loads on the first tap.
 */
export function PostWebFallback({
  open,
  onClose,
  post,
  token,
  data,
  workspaceName,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  post: HubPost;
  token: string;
  /** The hub-posts response the post came from (approvals, notes, profile). */
  data: HubPostsResponse | undefined;
  workspaceName?: string;
  onChanged: () => void;
}) {
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <PostDetailDialog
        posts={[post]}
        currentId={post.id}
        token={token}
        approvals={data?.postApprovals ?? []}
        mediaNotes={data?.mediaNotes ?? []}
        standalone
        instagramProfile={data?.instagramProfile ?? null}
        workspaceName={workspaceName}
        isAutoPublish={(p) => isAutoPublishActive(data, p.workflow_id, p.id)}
        onNavigate={(id) => {
          if (id === null) onClose();
        }}
        onApprovalSubmitted={onChanged}
      />
    </Suspense>
  );
}
