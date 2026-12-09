import { useTranslation } from 'react-i18next';
import { PLATFORM_DEFS } from '@mesaas/platforms';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { TikTokPostingDeclaration } from '../entregas/components/TikTokPostingDeclaration';
import type { ExpressDestination } from './expressDestinations';
import type { DestinationProgress, ExpressPublishResult } from './expressPublish';
import { ExpressPublishProgress } from './ExpressPublishProgress';
import { expressNetworksLabel } from './expressCopy';

export type ExpressProgressRow = { destination: ExpressDestination; progress: DestinationProgress };

interface ExpressConfirmDialogProps {
  open: boolean;
  mode: 'now' | 'approval';
  /** A publish call is in flight (or the success pause before closing): nothing closes. */
  publishing: boolean;
  loading: boolean;
  destinations: ExpressDestination[];
  progressRows: ExpressProgressRow[];
  /** Set only for the partial outcomes that keep the dialog open. */
  publishResult: ExpressPublishResult | null;
  tiktokBranded: boolean | undefined;
  onOpenChange: (open: boolean) => void;
  onPublishNow: () => void;
  onSendForApproval: () => void;
  onCloseResult: () => void;
}

/** Desktop confirmation for Post Express, with one progress row per destination. */
export function ExpressConfirmDialog({
  open,
  mode,
  publishing,
  loading,
  destinations,
  progressRows,
  publishResult,
  tiktokBranded,
  onOpenChange,
  onPublishNow,
  onSendForApproval,
  onCloseResult,
}: ExpressConfirmDialogProps) {
  const { t } = useTranslation('posts');
  const { t: tc } = useTranslation();
  const hasTt = destinations.includes('tiktok');
  const networks = expressNetworksLabel(destinations);
  const showRows = publishing || publishResult !== null;

  // The partial outcomes reuse the toast copy as the dialog's own summary.
  let title: string;
  let description: string | null;
  if (publishResult?.kind === 'instagramFailed') {
    title = t('toast.instagramFailed', { error: publishResult.error });
    description = hasTt ? t('toast.tiktokNotSent') : null;
  } else if (publishResult?.kind === 'tiktokQueued') {
    title = t('toast.tiktokQueued');
    description = null;
  } else if (publishing) {
    title = t('publish.publishingTitle');
    description = t('publish.publishingDescription');
  } else if (mode === 'approval') {
    title = t('approval.confirmTitle');
    description = t('approval.confirmDescription');
  } else {
    title = t('publish.confirmTitle');
    description = t('publish.confirmDescription', { networks });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        if (publishing) return;
        if (!o && publishResult) onCloseResult();
        else onOpenChange(o);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {showRows ? (
          <ExpressPublishProgress rows={progressRows} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {destinations.map((d) => (
                <span
                  key={d}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold"
                  style={{ border: '1px solid var(--border-color)', color: 'var(--text-main)' }}
                >
                  {PLATFORM_DEFS[d].label}
                </span>
              ))}
            </div>
            {hasTt && <TikTokPostingDeclaration brandedContent={tiktokBranded} />}
          </>
        )}
        {publishResult ? (
          <AlertDialogFooter>
            <Button onClick={onCloseResult}>{tc('actions.close')}</Button>
          </AlertDialogFooter>
        ) : (
          !publishing && (
            <AlertDialogFooter>
              <AlertDialogCancel disabled={loading}>{tc('actions.cancel')}</AlertDialogCancel>
              {mode === 'approval' ? (
                <Button onClick={onSendForApproval} disabled={loading}>
                  {t('approval.sendAction')}
                </Button>
              ) : (
                <Button onClick={onPublishNow} style={{ background: '#E1306C', color: 'white' }}>
                  {t('publish_action')}
                </Button>
              )}
            </AlertDialogFooter>
          )
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
