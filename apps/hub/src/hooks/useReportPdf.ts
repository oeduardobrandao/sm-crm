import { useCallback, useState } from 'react';
import { fetchReportPdfUrl } from '../api';

/**
 * Downloads a monthly report PDF through a temporary anchor. `download` rejects when the signed
 * URL cannot be fetched; callers decide whether to swallow it. `pendingMonth` is the month whose
 * download is in flight, null otherwise.
 */
export function useReportPdf(token: string): {
  download: (month: string) => Promise<void>;
  pendingMonth: string | null;
} {
  const [pendingMonth, setPendingMonth] = useState<string | null>(null);

  const download = useCallback(
    async (month: string) => {
      setPendingMonth(month);
      try {
        const { url } = await fetchReportPdfUrl(token, month);
        const a = document.createElement('a');
        a.href = url;
        a.download = `relatorio-${month}.pdf`;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } finally {
        setPendingMonth((cur) => (cur === month ? null : cur));
      }
    },
    [token],
  );

  return { download, pendingMonth };
}
