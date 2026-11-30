import { lazy, Suspense } from 'react';
import { useParams } from 'react-router-dom';
import { PostAppPage } from './PostAppPage';

// The list stays the web page until PR 5.
const PostagensPage = lazy(() =>
  import('../../pages/PostagensPage').then((m) => ({ default: m.PostagensPage })),
);

/** App mode `postagens/:postId?`: the web list, or the Post screen for any second segment. */
export function PostagensRoute() {
  const { postId } = useParams<{ postId: string }>();
  if (postId !== undefined) return <PostAppPage parent="postagens" />;
  return (
    <Suspense fallback={null}>
      <PostagensPage />
    </Suspense>
  );
}
