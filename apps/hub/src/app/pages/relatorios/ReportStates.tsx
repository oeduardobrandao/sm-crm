import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';

/** Router state the list passes to the legacy viewer. Absent on a deep link. */
export interface LegacyReportLinkState {
  has_pdf?: boolean;
}

/**
 * A viewer that has nothing to show: the reason as a cell (with retry when `onRetry` is given)
 * and a way back to the list. Never a blank screen.
 */
export function ReportFallback({
  message,
  onRetry,
  listPath,
}: {
  message: string;
  onRetry?: () => void;
  listPath: string;
}) {
  const { t } = useTranslation('hubApp');
  return (
    <GroupedList aria-label={message}>
      {onRetry ? (
        <Cell label={message} subtitle={t('reports.retry', 'Tentar novamente')} onClick={onRetry} />
      ) : (
        <Cell label={message} />
      )}
      <Cell label={t('reports.back', 'Ver os relatórios')} to={listPath} />
    </GroupedList>
  );
}

export function ReportLoading() {
  const { t } = useTranslation('hubApp');
  return (
    <p className="hub-app-report-note" role="status">
      {t('reports.loading', 'Carregando relatório...')}
    </p>
  );
}
