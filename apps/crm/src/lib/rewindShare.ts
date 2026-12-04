// Saving the Rewind share image from the CRM. Called synchronously inside the click (the image is
// already drawn), so navigator.share keeps its user activation; without file sharing, a download.
export type RewindSaveOutcome = 'shared' | 'cancelled' | 'downloaded';

export async function shareOrDownloadImage(file: {
  blob: Blob;
  filename: string;
}): Promise<RewindSaveOutcome> {
  const asFile = new File([file.blob], file.filename, { type: file.blob.type || 'image/png' });
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav?.share && nav.canShare?.({ files: [asFile] })) {
    try {
      await nav.share({ files: [asFile] });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(file.blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return 'downloaded';
}
