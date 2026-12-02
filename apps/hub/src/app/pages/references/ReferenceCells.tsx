import { useTranslation } from 'react-i18next';
import { FileText, Film, ImageIcon, Link2, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { Cell } from '@mesaas/ios-kit';
import type { UploadEntry } from '../../../hooks/usePostReferences';
import type { ReferenceErrorCode, ReferenceItem } from '../../../types/postReferences';
import { referenceErrorMessage } from '../../../components/posts/references/referenceErrors';
import {
  formatDuration,
  formatMegabytes,
  referenceTitle,
} from '../../../components/posts/references/referenceFormat';

/**
 * Retrying cannot fix these: the file, the post or the quota has to change first, and a closed
 * material request never reopens for the same upload.
 */
const NOT_RETRYABLE: ReadonlySet<ReferenceErrorCode> = new Set<ReferenceErrorCode>([
  'unsupported_type',
  'too_large',
  'reference_limit',
  'post_not_pending',
  'request_closed',
  'quota_exceeded',
]);

function useLocale() {
  const { i18n } = useTranslation();
  return i18n.language === 'en' ? 'en-US' : 'pt-BR';
}

/** Square preview: image thumb, video poster with play, document or link icon. */
function ReferenceThumbnail({ item }: { item: ReferenceItem }) {
  if (item.kind === 'link' || item.file_kind === 'document') {
    const Icon = item.kind === 'link' ? Link2 : FileText;
    return (
      <span className="hub-app-refcell__thumb" aria-hidden="true">
        <Icon size={20} />
      </span>
    );
  }
  const src = item.thumbnail_url ?? (item.file_kind === 'image' ? item.url : null);
  return (
    <span className="hub-app-refcell__thumb" aria-hidden="true">
      {src ? (
        <img src={src} alt="" loading="lazy" />
      ) : item.file_kind === 'video' ? (
        <Film size={20} />
      ) : (
        <ImageIcon size={20} />
      )}
      {item.file_kind === 'video' && src && <Play size={14} className="hub-app-refcell__play" />}
    </span>
  );
}

/**
 * One reference: thumbnail, title, the material item it answers, size or domain, and the
 * note. A tap hands the item to the parent (an action sheet, or straight to open).
 */
export function ReferenceCell({
  item,
  itemLabel,
  onSelect,
}: {
  item: ReferenceItem;
  itemLabel?: string;
  onSelect: (item: ReferenceItem) => void;
}) {
  const { t } = useTranslation('hubPosts');
  const locale = useLocale();
  const detail =
    item.kind === 'link'
      ? item.link_title
        ? item.link_domain
        : null
      : [
          item.size_bytes != null ? formatMegabytes(item.size_bytes, locale) : null,
          item.file_kind === 'video' && item.duration_seconds != null
            ? formatDuration(item.duration_seconds)
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
  const lines = [
    itemLabel ? t('references.forItem', 'Item: {{label}}', { label: itemLabel }) : null,
    detail || null,
    item.note || null,
  ].filter((l): l is string => Boolean(l));
  return (
    <Cell
      className="hub-app-refcell"
      icon={<ReferenceThumbnail item={item} />}
      label={referenceTitle(item)}
      subtitle={
        lines.length > 0 ? (
          <span className="hub-app-refcell__meta">
            {lines.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </span>
        ) : undefined
      }
      chevron
      onClick={() => onSelect(item)}
    />
  );
}

/**
 * An upload in flight (name, bar, percentage, cancel) or a failed one (the error with retry,
 * when retrying can help, and discard). Not a button itself, so its controls do not nest.
 */
export function UploadCell({
  entry,
  onCancel,
  onRetry,
}: {
  entry: UploadEntry;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  const { t } = useTranslation('hubPosts');
  const uploading = entry.status === 'uploading';
  const pct = entry.total > 0 ? Math.min(100, Math.round((entry.loaded / entry.total) * 100)) : 0;
  const code = entry.error ?? 'internal';
  const Icon =
    entry.fileKind === 'video' ? Film : entry.fileKind === 'image' ? ImageIcon : FileText;
  return (
    <li className="phone-cell hub-app-upload" data-status={entry.status}>
      <div className="phone-cell__main">
        <span className="phone-cell__icon" aria-hidden="true">
          <Icon size={20} />
        </span>
        <span className="phone-cell__body">
          <span className="phone-cell__text">
            <span className="phone-cell__label">{entry.name}</span>
            {uploading ? (
              <>
                <span
                  role="progressbar"
                  aria-label={t('references.progressLabel', 'Envio de {{name}}', {
                    name: entry.name,
                  })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                  className="hub-app-upload__bar"
                >
                  <span style={{ width: `${pct}%` }} />
                </span>
                <span className="phone-cell__subtitle">{`${pct}%`}</span>
              </>
            ) : (
              <span role="alert" className="phone-cell__subtitle hub-app-upload__error">
                {referenceErrorMessage(code, t, {
                  fileKind: entry.fileKind,
                  sizeBytes: entry.total,
                })}
              </span>
            )}
          </span>
          {uploading ? (
            <button
              type="button"
              className="hub-app-upload__action"
              aria-label={t('references.cancelUpload', 'Cancelar envio de {{name}}', {
                name: entry.name,
              })}
              onClick={() => onCancel(entry.localId)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          ) : (
            <>
              {!NOT_RETRYABLE.has(code) && (
                <button
                  type="button"
                  className="hub-app-upload__action"
                  aria-label={t('references.retryUpload', 'Tentar novamente')}
                  onClick={() => onRetry(entry.localId)}
                >
                  <RotateCcw size={18} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="hub-app-upload__action"
                aria-label={t('references.discardUpload', 'Descartar')}
                onClick={() => onCancel(entry.localId)}
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </>
          )}
        </span>
      </div>
    </li>
  );
}
