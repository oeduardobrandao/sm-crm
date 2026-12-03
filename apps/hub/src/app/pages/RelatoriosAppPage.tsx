import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { fetchReportList, type HubReportListItem } from '../../api';
import { formatMonth, reportYear } from '../../lib/reportMonth';
import { useReportPdf } from '../../hooks/useReportPdf';
import { saveFiles } from '../saveFile';
import type { LegacyReportLinkState } from './relatorios/ReportStates';

type LegacyReport = Extract<HubReportListItem, { kind: 'legacy' }>;

interface YearGroup {
  year: string;
  items: HubReportListItem[];
}

/** Consecutive items of the same year, in the order the server sent them (newest first). */
function groupByYear(items: HubReportListItem[]): YearGroup[] {
  const groups: YearGroup[] = [];
  for (const item of items) {
    const year = reportYear(item.month);
    const last = groups[groups.length - 1];
    if (last && last.year === year) last.items.push(item);
    else groups.push({ year, items: [item] });
  }
  return groups;
}

/** The app's PDF save: the share sheet in the Mesaas Hub shell, the anchor download outside. */
const savePdf = (url: string, filename: string) => saveFiles([{ url, filename }]);

/** The native Relatórios list: one group per year, block and legacy reports as cells. */
export function RelatoriosAppPage() {
  const { token, workspace } = useHub();
  const { t, i18n } = useTranslation('hubApp');
  const { t: tr } = useTranslation('hubReports');
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const { download, pendingMonth } = useReportPdf(token, savePdf);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['hub-report-list', token],
    queryFn: () => fetchReportList(token),
  });

  if (isError && data === undefined) {
    return (
      <GroupedList aria-label={tr('errors.loadList', 'Erro ao carregar relatórios.')}>
        <Cell
          label={tr('errors.loadList', 'Erro ao carregar relatórios.')}
          subtitle={t('reports.retry', 'Tentar novamente')}
          onClick={() => void refetch()}
        />
      </GroupedList>
    );
  }
  if (isLoading || !data) return null;

  const items = data.items ?? [];
  if (items.length === 0) {
    return (
      <p className="hub-app-report-empty">
        {tr('empty.noReports', 'Nenhum relatório disponível ainda.')}
      </p>
    );
  }

  const downloadPdf = (month: string) => {
    if (pendingMonth) return;
    download(month).catch(() => {
      toast.error(t('reports.pdfFailed', 'Não foi possível baixar o PDF. Tente de novo.'));
    });
  };

  const legacyCell = (report: LegacyReport) => {
    const ready = report.status === 'ready';
    const subtitle = report.generated_at
      ? `${tr('generatedAt', 'Gerado em')} ${new Date(report.generated_at).toLocaleDateString(
          locale,
          { day: '2-digit', month: '2-digit', year: 'numeric' },
        )}`
      : undefined;
    const common = {
      label: formatMonth(report.month, locale),
      subtitle,
      value: ready ? tr('status.ready', 'Pronto') : t('reports.preparing', 'Em preparação'),
    };
    if (ready && report.has_html) {
      // Router state for the viewer's Link (Cell spreads extra props onto it): the viewer hides
      // "Baixar PDF" when the list knows there is no PDF.
      const linkState: LegacyReportLinkState = { has_pdf: report.has_pdf };
      return (
        <Cell
          key={`legacy-${report.month}`}
          {...common}
          {...{ state: linkState }}
          to={`${base}/relatorios/${report.month}`}
        />
      );
    }
    if (ready && report.has_pdf) {
      return (
        <Cell
          key={`legacy-${report.month}`}
          {...common}
          chevron={false}
          accessory={<Download size={18} className="hub-app-report-download" aria-hidden="true" />}
          aria-busy={pendingMonth === report.month || undefined}
          onClick={() => downloadPdf(report.month)}
        />
      );
    }
    return <Cell key={`legacy-${report.month}`} {...common} />;
  };

  return (
    <>
      {groupByYear(items).map((group) => (
        <GroupedList key={group.year} header={group.year}>
          {group.items.map((item) =>
            item.kind === 'doc' ? (
              <Cell
                key={`doc-${item.id}`}
                label={item.title}
                subtitle={formatMonth(item.month, locale)}
                to={`${base}/relatorios/doc/${item.id}`}
              />
            ) : (
              legacyCell(item)
            ),
          )}
        </GroupedList>
      ))}
    </>
  );
}
