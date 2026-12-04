// The data side of Rewind, free of CSS and React: safe to import from any module (cards, stores,
// tests). The player itself is in index.ts.
export type * from './src/types';
export { CLIENTE_SLIDES, WORKSPACE_SLIDES } from './src/types';
export { buildHeader, buildSlides, slideOrder } from './src/slides';
export type { RewindViewer, Slide, SlideId } from './src/slides';
export { normalizeRewindLang, rt as rewindText } from './src/i18n';
export type { RewindLang } from './src/i18n';
export { shareFilename } from './src/shareCard';
export { promoTheme } from './src/theme';
export type { PromoTheme } from './src/theme';
