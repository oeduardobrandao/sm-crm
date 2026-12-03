import { useCallback, useRef, useState } from 'react';
import { fetchReportPdfUrl } from '../api';

/**
 * Downloads a monthly report PDF through a temporary anchor, or through `save` when the caller
 * injects one (the app passes its `saveFiles`: hooks never import src/app). `download` rejects
 * when the signed URL cannot be fetched or `save` rejects; callers decide whether to swallow it.
 * `pendingMonth` is the month whose download is in flight (until `save` settles), null otherwise.
 */
export function useReportPdf(
  token: string,
  save?: (url: string, filename: string) => Promise<unknown>,
): {
  download: (month: string) => Promise<void>;
  pendingMonth: string | null;
} {
  const [pendingMonth, setPendingMonth] = useState<string | null>(null);
  // In a ref: an inline `save` must not change `download` (a nav bar memo depends on it).
  const saveRef = useRef(save);
  saveRef.current = save;

  const download = useCallback(
    async (month: string) => {
      setPendingMonth(month);
      try {
        const { url } = await fetchReportPdfUrl(token, month);
        const filename = `relatorio-${month}.pdf`;
        if (saveRef.current) {
          await saveRef.current(url, filename);
          return;
        }
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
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
