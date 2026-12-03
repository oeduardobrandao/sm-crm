/**
 * The app's outside link, kept under its old name for the screens that import it. It is
 * `openExternal` (`app/externalLink.ts`): Safari through the plugin in the Mesaas Hub shell, a
 * new tab in a browser. Files are saved with `saveFiles` (`app/saveFile.ts`), never an anchor.
 */
export { openExternal as openInNewTab } from '../externalLink';
