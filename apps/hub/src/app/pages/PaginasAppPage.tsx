import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { fetchPages } from '../../api';
import { useAppChrome } from '../ui/AppChromeContext';

/** Páginas in app mode: the shared documents as one grouped list. */
export function PaginasAppPage() {
  const { t } = useTranslation('hubPages');
  const { t: ta } = useTranslation('hubApp');
  const { t: tm } = useTranslation('hubMessages');
  const { token, workspace } = useHub();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['hub-pages', token],
    queryFn: () => fetchPages(token),
  });
  useAppChrome({ title: t('paginasPage.title', 'Páginas') });

  if (isLoading) {
    return (
      <p role="status" className="hub-app-event__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  }
  if (isError && !data) {
    return (
      <GroupedList aria-label={t('paginasPage.title', 'Páginas')}>
        <Cell label={ta('pages.loadError')} />
        <Cell label={ta('pages.retry')} onClick={() => void refetch()} />
      </GroupedList>
    );
  }
  const pages = data?.pages ?? [];
  if (pages.length === 0) {
    return (
      <GroupedList aria-label={t('paginasPage.title', 'Páginas')}>
        <Cell label={t('paginasPage.empty', 'Nenhuma página foi criada ainda.')} />
      </GroupedList>
    );
  }
  return (
    <GroupedList aria-label={t('paginasPage.title', 'Páginas')}>
      {pages.map((p) => (
        <Cell
          key={p.id}
          label={p.title}
          icon={<FileText size={18} />}
          to={`${base}/paginas/${p.id}`}
        />
      ))}
    </GroupedList>
  );
}
