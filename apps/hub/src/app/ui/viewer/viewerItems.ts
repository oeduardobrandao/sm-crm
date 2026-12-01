import type { HubPostMedia } from '../../../types';
import type { ReferenceItem } from '../../../types/postReferences';

/** One thing the media viewer can show: a post slide or a reference file. */
export interface ViewerItem {
  /** The post media link id (`HubPostMedia.id`) or the reference id. Notes key on it. */
  id: number;
  kind: 'image' | 'video';
  url: string | null;
  hls: string | null;
  poster: string | null;
  width: number | null;
  height: number | null;
  /** The file is gone for good: the viewer shows the unavailable state, no notes. */
  lost: boolean;
  alt: string;
}

export function viewerItemsFromMedia(
  media: HubPostMedia[],
  alt: (i: number) => string,
): ViewerItem[] {
  return media.map((m, i) => ({
    id: m.id,
    kind: m.kind,
    url: m.url,
    hls: m.playback?.hls ?? null,
    poster: m.thumbnail_url,
    width: m.width,
    height: m.height,
    lost: !!m.media_lost_at,
    alt: alt(i),
  }));
}

/** An image or video reference file; null for documents and links (they open outside). */
export function viewerItemFromReference(item: ReferenceItem): ViewerItem | null {
  if (item.kind !== 'file' || !item.url) return null;
  if (item.file_kind !== 'image' && item.file_kind !== 'video') return null;
  return {
    id: item.id,
    kind: item.file_kind,
    url: item.url,
    hls: null,
    poster: item.thumbnail_url,
    width: item.width,
    height: item.height,
    lost: false,
    alt: item.name ?? '',
  };
}
