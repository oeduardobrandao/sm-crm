// Saving the Rewind share image from the Hub on the web: the share sheet with the file where the
// browser offers it (iOS Safari, Android Chrome), else a download. Called synchronously inside
// the click, with the image already drawn, so navigator.share keeps its user activation.
// The Mesaas Hub shell never comes here: its pages save through app/saveFile.ts.
import { downloadViaAnchor } from './webDownload';

export type RewindSaveOutcome = 'shared' | 'cancelled' | 'downloaded';

export async function shareOrDownloadRewind(file: {
  blob: Blob;
  filename: string;
}): Promise<RewindSaveOutcome> {
  const asFile = new File([file.blob], file.filename, { type: file.blob.type || 'image/png' });
  if (
    typeof navigator !== 'undefined' &&
    navigator.share &&
    navigator.canShare?.({ files: [asFile] })
  ) {
    try {
      await navigator.share({ files: [asFile] });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(file.blob);
  downloadViaAnchor(url, file.filename);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}
