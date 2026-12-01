import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { fetchPage, HubApiError } from '../../api';
import { PageBlocks } from '../../components/PageBlocks';
import { useAppChrome } from '../ui/AppChromeContext';

/** One Hub page in app mode: the nav bar carries the title, the body is the shared PageBlocks. */
export function PaginaAppPage() {
  const { t } = useTranslation('hubPages');
  const { t: ta } = useTranslation('hubApp');
  const { token, workspace } = useHub();
  const { pageId } = useParams<{ pageId: string }>();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const { t: tm } = useTranslation('hubMessages');
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['hub-page', token, pageId],
    queryFn: () => fetchPage(token, pageId!),
    enabled: !!pageId,
  });
  const page = data?.page;
  useAppChrome({ title: page?.title });

  if (isLoading) {
    return (
      <p role="status" className="hub-app-event__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  }
  // A deleted page answers 404: that is "not found", not a failure worth retrying.
  const notFound = error instanceof HubApiError && error.status === 404;
  if (isError && !data && !notFound) {
    return (
      <GroupedList aria-label={ta('pages.loadError')}>
        <Cell label={ta('pages.loadError')} />
        <Cell label={ta('pages.retry')} onClick={() => void refetch()} />
        <Cell label={ta('pages.back')} to={`${base}/paginas`} />
      </GroupedList>
    );
  }
  if (!page) {
    return (
      <GroupedList aria-label={t('paginaPage.notFound', 'Página não encontrada.')}>
        <Cell label={t('paginaPage.notFound', 'Página não encontrada.')} />
        <Cell label={ta('pages.back')} to={`${base}/paginas`} />
      </GroupedList>
    );
  }
  return (
    <article className="hub-app-doc">
      <PageBlocks blocks={page.content} />
    </article>
  );
}
