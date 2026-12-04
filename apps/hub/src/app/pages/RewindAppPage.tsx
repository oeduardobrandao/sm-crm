// The client's rewind in the Mesaas Hub app: the player over the shell, tab bar hidden.
// The share image leaves only through saveFiles (the share sheet in the shell; in a browser in
// app mode, the web share or a download).
import { lazy, Suspense } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { rewindText } from '@mesaas/rewind/data';
import { useHubRewind } from '../../hooks/useHubRewind';
import { shareOrDownloadRewind } from '../../lib/rewindShare';
import { saveFiles } from '../saveFile';
import { useAppChrome } from '../ui/AppChromeContext';

const RewindPlayer = lazy(async () => ({ default: (await import('@mesaas/rewind')).RewindPlayer }));

export function RewindAppPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = pathname.replace(/\/rewind\/?$/, '');
  const { query, lang } = useHubRewind();
  useAppChrome({ hideTabBar: true, backTo: base });

  if (query.isPending) return <div aria-busy="true" />;
  const rewind = query.data;
  // Fail closed and silent, as on the web: no rewind for this workspace goes back to Início.
  if (!rewind) return <Navigate to={base} replace />;
  return (
    <Suspense fallback={null}>
      <RewindPlayer
        snapshot={rewind.snapshot}
        hiddenSlides={rewind.hidden_slides}
        viewer="client"
        lang={lang}
        onClose={() => navigate(base)}
        onShare={(file, mode) => {
          // In the shell both open the iOS share sheet, whose "Salvar imagem" saves to Photos.
          saveFiles([{ url: file.dataUrl, filename: file.filename }], {
            web: () => shareOrDownloadRewind(file, mode),
          }).catch(() => toast.error(rewindText(lang, 'hub.shareError')));
        }}
      />
    </Suspense>
  );
}
