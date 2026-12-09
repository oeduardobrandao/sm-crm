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
import { expressConfirmCopy } from './expressCopy';

export type ExpressProgressRow = { destination: ExpressDestination; progress: DestinationProgress };

interface ExpressConfirmDialogProps {
  open: boolean;
  mode: 'now' | 'approval';
  /** A publish call is in flight (or the success pause before closing): nothing closes. */
  publishing: boolean;
  loading: boolean;
  /** The page's blocker is clear: the send actions stay disabled otherwise. */
  canSubmit: boolean;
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
  canSubmit,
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
  const showRows = publishing || publishResult !== null;

  const { title, description } = expressConfirmCopy(t, {
    mode,
    publishing,
    publishResult,
    destinations,
  });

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
                <Button onClick={onSendForApproval} disabled={loading || !canSubmit}>
                  {t('approval.sendAction')}
                </Button>
              ) : (
                <Button
                  onClick={onPublishNow}
                  disabled={loading || !canSubmit}
                  style={{ background: '#E1306C', color: 'white' }}
                >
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
