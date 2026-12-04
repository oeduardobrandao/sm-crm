// The client's rewind on the Hub web (`/:workspace/hub/:token/rewind`): the player over the page.
// Closing goes back to the Hub home. Staff ("Ver como cliente") watch it like the client.
import { lazy, Suspense } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { rewindText } from '@mesaas/rewind/data';
import { useHubRewind } from '../hooks/useHubRewind';
import { shareOrDownloadRewind } from '../lib/rewindShare';

const RewindPlayer = lazy(async () => ({ default: (await import('@mesaas/rewind')).RewindPlayer }));

export function RewindPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = pathname.replace(/\/rewind\/?$/, '');
  const { query, lang } = useHubRewind();

  if (query.isPending) {
    return <div className="py-16 text-center hub-tx3" aria-busy="true" />;
  }
  const rewind = query.data;
  if (!rewind) {
    return (
      <div className="hub-card p-6 text-center">
        <p className="hub-tx2 text-[15px]">{rewindText(lang, 'hub.unavailable')}</p>
        <Link to={base} className="mt-3 inline-block font-semibold hub-txt underline">
          {rewindText(lang, 'hub.back')}
        </Link>
      </div>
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
          shareOrDownloadRewind(file, mode).catch(() =>
            toast.error(rewindText(lang, 'hub.shareError')),
          );
        }}
      />
    </Suspense>
  );
}
