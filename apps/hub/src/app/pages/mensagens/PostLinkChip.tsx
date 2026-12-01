import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/**
 * The app's post chip: opens the native Post screen. No hover preview (a phone has no hover).
 * Only the conversation renders it, so the Post's Back returns to Mensagens (`state.back`).
 */
export function PostLinkChip({
  postId,
  titulo,
  suffix,
  base,
}: {
  postId: number;
  titulo: string | null;
  /** e.g. ' · correção', rendered after the title. */
  suffix?: string;
  base: string;
}) {
  const { t } = useTranslation('hubPostCard');
  return (
    <Link to={`${base}/postagens/${postId}`} state={{ back: 'mensagens' }} className="hub-app-chip">
      <span className="hub-app-chip__pill">
        {titulo ?? t('postChip.viewPost', 'Ver post')}
        {suffix}
      </span>
    </Link>
  );
}
