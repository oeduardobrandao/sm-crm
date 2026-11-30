import { useParams } from 'react-router-dom';
import { AprovacoesAppPage } from './AprovacoesAppPage';
import { PostAppPage } from './PostAppPage';

/** App mode `aprovacoes/:postId?`: the list, or the Post screen for any second segment. */
export function AprovacoesRoute() {
  const { postId } = useParams<{ postId: string }>();
  // Any id, numeric or not: PostAppPage shows "Post indisponível" for a bad one.
  return postId !== undefined ? <PostAppPage parent="aprovacoes" /> : <AprovacoesAppPage />;
}
