import { useParams } from 'react-router-dom';
import { PostAppPage } from './PostAppPage';
import { PostagensAppPage } from './PostagensAppPage';

/** App mode `postagens/:postId?`: the native list, or the Post screen for any second segment. */
export function PostagensRoute() {
  const { postId } = useParams<{ postId: string }>();
  // Any id, numeric or not: PostAppPage shows "Post indisponível" for a bad one.
  return postId !== undefined ? <PostAppPage parent="postagens" /> : <PostagensAppPage />;
}
