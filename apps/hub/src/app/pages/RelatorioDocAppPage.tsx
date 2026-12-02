import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BlockRenderer } from '@mesaas/report-blocks/BlockRenderer';
import type { ReportDocSnapshot, ReportLayout } from '@mesaas/report-blocks/types';
import { normalizeReportLang } from '@mesaas/report-blocks/i18n';
import '@mesaas/report-blocks/styles.css';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { fetchReportDoc } from '../../api';
import { useAppChrome } from '../ui/AppChromeContext';
import { ReportFallback, ReportLoading } from './relatorios/ReportStates';

/** A block report, read-only, on a white sheet that scrolls sideways inside itself. */
export function RelatorioDocAppPage() {
  const { token, workspace, bootstrap } = useHub();
  // Workspace language, as the web viewer and the PDF: the document stays in one language.
  const reportLang = normalizeReportLang(bootstrap.language);
  const { docId } = useParams<{ docId: string }>();
  const { t } = useTranslation('hubApp');
  const { t: tr } = useTranslation('hubReports');
  const listPath = `/${workspace}/hub/${compactHubToken(token)}/relatorios`;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['hub-report-doc', token, docId],
    queryFn: () => fetchReportDoc(token, docId ?? ''),
    enabled: !!docId,
  });
  const doc = data?.doc;

  useAppChrome({ title: doc?.title, hideTabBar: true });

  if (!docId) {
    return (
      <ReportFallback
        message={t('reports.unavailable', 'Relatório indisponível.')}
        listPath={listPath}
      />
    );
  }
  if (isError && data === undefined) {
    return (
      <ReportFallback
        message={tr('errors.loadDoc', 'Erro ao carregar o relatório.')}
        onRetry={() => void refetch()}
        listPath={listPath}
      />
    );
  }
  if (isLoading) return <ReportLoading />;
  if (!doc || doc.data_snapshot == null) {
    return (
      <ReportFallback
        message={t('reports.unavailable', 'Relatório indisponível.')}
        listPath={listPath}
      />
    );
  }

  return (
    <div className="hub-app-report-sheet">
      <div className="hub-app-report-sheet__doc">
        <BlockRenderer
          layout={doc.layout as ReportLayout}
          snapshot={doc.data_snapshot as ReportDocSnapshot}
          mode="view"
          lang={reportLang}
        />
      </div>
    </div>
  );
}
