// The client's rewind in the Mesaas Hub app: the player over the shell, tab bar hidden.
// The share image leaves only through saveFiles (the share sheet in the shell; in a browser in
// app mode, the web share or a download).
import { lazy, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Cell, GroupedList } from '@mesaas/ios-kit';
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
  if (!rewind) {
    return (
      <GroupedList aria-label={rewindText(lang, 'hub.unavailable')}>
        <Cell label={rewindText(lang, 'hub.unavailable')} />
        <Cell label={rewindText(lang, 'hub.back')} onClick={() => navigate(base)} />
      </GroupedList>
    );
  }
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
