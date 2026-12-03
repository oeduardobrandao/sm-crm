import { useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { PhoneIconButton } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { fetchReportHtml } from '../../api';
import { formatMonth } from '../../lib/reportMonth';
import { useReportPdf } from '../../hooks/useReportPdf';
import { saveFiles } from '../saveFile';
import { useAppChrome } from '../ui/AppChromeContext';
import {
  ReportFallback,
  ReportLoading,
  type LegacyReportLinkState,
} from './relatorios/ReportStates';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The app's PDF save: the share sheet in the Mesaas Hub shell, the anchor download outside. */
const savePdf = (url: string, filename: string) => saveFiles([{ url, filename }]);

/** The legacy monthly report: its HTML in a sandboxed iframe on a white sheet. */
export function RelatorioLegacyAppPage() {
  const { token, workspace } = useHub();
  const { month: rawMonth } = useParams<{ month: string }>();
  // From the list: hide "Baixar PDF" only when it says there is no PDF (a deep link keeps it).
  const linkState = useLocation().state as LegacyReportLinkState | null;
  const noPdf = linkState?.has_pdf === false;
  const month = rawMonth && MONTH_RE.test(rawMonth) ? rawMonth : null;
  const { t, i18n } = useTranslation('hubApp');
  const { t: tr } = useTranslation('hubReports');
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const listPath = `/${workspace}/hub/${compactHubToken(token)}/relatorios`;
  const monthLabel = month ? formatMonth(month, locale) : undefined;

  const {
    data: html,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['hub-report-html', token, month],
    queryFn: () => fetchReportHtml(token, month ?? ''),
    enabled: !!month,
  });

  const { download, pendingMonth } = useReportPdf(token, savePdf);

  const trailing = useMemo(
    () =>
      month && !noPdf ? (
        <PhoneIconButton
          label={t('reports.downloadPdf', 'Baixar PDF')}
          disabled={pendingMonth !== null}
          onClick={() => {
            download(month).catch(() => {
              toast.error(t('reports.pdfFailed', 'Não foi possível baixar o PDF. Tente de novo.'));
            });
          }}
        >
          <Download aria-hidden="true" />
        </PhoneIconButton>
      ) : undefined,
    [month, noPdf, pendingMonth, download, t],
  );

  useAppChrome({ title: monthLabel, trailing, hideTabBar: true });

  if (!month) {
    return (
      <ReportFallback
        message={t('reports.unavailable', 'Relatório indisponível.')}
        listPath={listPath}
      />
    );
  }
  if (isError && html === undefined) {
    return (
      <ReportFallback
        message={tr('errors.loadDoc', 'Erro ao carregar o relatório.')}
        onRetry={() => void refetch()}
        listPath={listPath}
      />
    );
  }
  if (isLoading) return <ReportLoading />;
  if (!html) {
    return (
      <ReportFallback
        message={t('reports.unavailable', 'Relatório indisponível.')}
        listPath={listPath}
      />
    );
  }

  return (
    <div className="hub-app-report-sheet hub-app-report-sheet--frame">
      <iframe
        className="hub-app-report-frame"
        srcDoc={html}
        sandbox=""
        title={tr('iframeTitleWithMonth', 'Relatório {{month}}', { month: monthLabel })}
      />
    </div>
  );
}
