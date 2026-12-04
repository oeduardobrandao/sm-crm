// The display face, self-hosted. Importing this module (only the player does) adds the @font-face
// rule to the lazy chunk's CSS; nothing loads until text in Unbounded is drawn.
import '@fontsource/unbounded/latin-800.css';

export const DISPLAY_FAMILY = 'Unbounded';
export const DISPLAY_STACK = `${DISPLAY_FAMILY}, 'SF Pro Display', -apple-system, system-ui, sans-serif`;

/** Resolves once the display font is ready for a canvas (or after 3s, or with no font API). */
export async function ensureDisplayFont(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const load = document.fonts.load(`800 64px ${DISPLAY_FAMILY}`).then(
    () => undefined,
    () => undefined,
  );
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
  await Promise.race([load, timeout]);
}
