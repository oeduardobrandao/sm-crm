import { sanitizeExternalUrl } from '../../lib/security';
import { HubViewerFrame } from './HubViewerFrame';

interface Props {
  src: string;
  alt: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * One image, full screen, in the shared viewer frame (the history entry, Escape, focus and
 * the scroll lock live there). Pinch uses the browser's own zoom.
 */
export function HubImageViewer({ src, alt, open, onOpenChange }: Props) {
  const href = sanitizeExternalUrl(src);
  return (
    <HubViewerFrame
      open={open && href !== '#'}
      label={alt}
      onRequestClose={() => onOpenChange(false)}
    >
      <img className="hub-app-viewer__img" src={href} alt={alt} />
    </HubViewerFrame>
  );
}
