import { CircleDashed, createLucideIcon, GalleryHorizontalEnd, Image } from 'lucide-react';
import type { DisplayFormat } from '@mesaas/platforms';

/** Vídeo em pé: retângulo vertical com o triângulo de play. */
const VideoVertical = createLucideIcon('video-vertical', [
  ['rect', { x: '6', y: '2', width: '12', height: '20', rx: '2', key: 'frame' }],
  ['path', { d: 'm10 9 5 3-5 3z', key: 'play' }],
]);

/** Vídeo deitado: o mesmo desenho, na horizontal. */
const VideoHorizontal = createLucideIcon('video-horizontal', [
  ['rect', { x: '2', y: '6', width: '20', height: '12', rx: '2', key: 'frame' }],
  ['path', { d: 'm10 9 5 3-5 3z', key: 'play' }],
]);

/** Ícone por formato de post: fallback de capa no quadro de Publicações e no card
 *  de processo individual, e marcador das linhas da Minha fila. */
export const TIPO_ICONS: Record<DisplayFormat, typeof Image> = {
  feed: Image,
  reels: VideoVertical,
  video_horizontal: VideoHorizontal,
  carrossel: GalleryHorizontalEnd,
  stories: CircleDashed,
};
