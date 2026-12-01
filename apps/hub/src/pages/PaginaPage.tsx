import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../HubContext';
import { compactHubToken } from '../lib/hubLinks';
import { fetchPage } from '../api';
import { DocSkeleton } from '../components/Skeleton';
import { PageBlocks } from '../components/PageBlocks';

export function PaginaPage() {
  const { token, workspace } = useHub();
  const { pageId } = useParams<{ pageId: string }>();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const { t } = useTranslation('hubPages');
  const { t: tc } = useTranslation();

  const { data, isLoading } = useQuery({
    queryKey: ['hub-page', token, pageId],
    queryFn: () => fetchPage(token, pageId!),
    enabled: !!pageId,
  });

  if (isLoading) return <DocSkeleton className="max-w-3xl mx-auto" />;

  const page = data?.page;
  if (!page)
    return (
      <div className="max-w-3xl mx-auto py-8 hub-tx2">
        {t('paginaPage.notFound', 'Página não encontrada.')}
      </div>
    );

  return (
    <article className="max-w-3xl mx-auto hub-fade-up">
      <Link
        to={`${base}/paginas`}
        className="hub-back-link inline-flex items-center gap-1.5 text-[13px] hub-tx3 mb-8 group transition-colors"
      >
        <ArrowLeft size={15} className="group-hover:-translate-x-0.5 transition-transform" />{' '}
        {tc('actions.back')}
      </Link>
      <h1 className="font-display text-[2.25rem] sm:text-[2.75rem] leading-[1.05] font-medium tracking-tight hub-txt mb-8">
        {page.title}
      </h1>
      <div>
        <PageBlocks blocks={page.content} />
      </div>
    </article>
  );
}
