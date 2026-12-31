import { useId, useState } from 'react';
import { Crop, RectangleHorizontal, RectangleVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DisplayFormat } from '@mesaas/platforms';
import { cn } from '@/lib/utils';
import type { PostMedia } from '../../../store';
import { suggestionText, type VideoFormat } from '../videoFormatSuggestion';

interface VideoFormatSuggestionProps {
  media: PostMedia;
  /** The post's format now. */
  formato: DisplayFormat;
  /** The video format that matches the file. */
  suggested: VideoFormat;
  phone?: boolean;
  /** Resolves false when the change was not saved; the suggestion then stays. */
  onAccept: () => Promise<boolean>;
  /** Omitted in Imagem, where no ratio makes the file match the format. */
  onAdjust?: () => void;
  onDismiss: () => void;
}

/** The post's format and its only video disagree: offer the matching format, or to adjust
 *  the file. Nothing changes by itself and nothing is blocked. The gallery announces the text
 *  and takes the focus when an answer removes this card. */
export function VideoFormatSuggestion({
  media,
  formato,
  suggested,
  phone = false,
  onAccept,
  onAdjust,
  onDismiss,
}: VideoFormatSuggestionProps) {
  const { t } = useTranslation('posts');
  const titleId = useId();
  const [saving, setSaving] = useState(false);

  const horizontal = suggested === 'video_horizontal';
  const { title, body } = suggestionText(t, media, formato, suggested);
  const Icon = horizontal ? RectangleHorizontal : RectangleVertical;

  async function accept() {
    setSaving(true);
    try {
      await onAccept();
    } finally {
      setSaving(false);
    }
  }

  const base = cn(
    'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-60',
    phone && 'min-h-11 w-full',
  );
  const outline = cn(base, 'border text-foreground hover:bg-muted');

  return (
    <div role="group" aria-labelledby={titleId} className="space-y-3 rounded-xl border p-3">
      <div className="space-y-1 text-xs text-muted-foreground">
        <p id={titleId} className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Icon size={16} className="shrink-0" aria-hidden="true" />
          {title}
        </p>
        <p>{body}</p>
      </div>
      <div className={cn('flex gap-2', phone ? 'flex-col' : 'flex-wrap')}>
        <button
          type="button"
          disabled={saving}
          onClick={() => void accept()}
          className={cn(base, 'bg-foreground text-background hover:bg-foreground/85')}
        >
          {t(
            horizontal
              ? 'mediaGallery.videoFormat.changeToHorizontal'
              : 'mediaGallery.videoFormat.changeToVertical',
          )}
        </button>
        {onAdjust && (
          <button type="button" disabled={saving} onClick={onAdjust} className={outline}>
            <Crop size={14} className="shrink-0" aria-hidden="true" />
            {t(
              horizontal
                ? 'mediaGallery.videoFormat.adjustToVertical'
                : 'mediaGallery.videoFormat.adjustToHorizontal',
            )}
          </button>
        )}
        <button type="button" disabled={saving} onClick={onDismiss} className={outline}>
          {t('mediaGallery.videoFormat.dismiss')}
        </button>
      </div>
    </div>
  );
}
