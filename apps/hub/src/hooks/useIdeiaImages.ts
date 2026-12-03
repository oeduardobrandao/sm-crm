import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteIdeiaImage } from '../api';
import { MAX_IDEIA_IMAGES } from '../lib/ideiaView';
import { uploadIdeiaImage } from '../services/ideiaMedia';
import type { IdeiaImage } from '../types';

/**
 * Image management on a saved idea. The hidden file input stays in the component, which clears
 * its value once `addFiles` settles.
 */
export function useIdeiaImages(a: {
  token: string;
  ideiaId: string;
  images: IdeiaImage[];
  onChanged: () => void;
}): {
  busy: boolean;
  error: string | null;
  atCap: boolean;
  addFiles: (files: FileList | File[] | null) => Promise<void>;
  remove: (fileId: number) => Promise<void>;
} {
  const { token, ideiaId, images, onChanged } = a;
  const { t } = useTranslation('hubIdeas');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const atCap = images.length >= MAX_IDEIA_IMAGES;

  async function addFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    // Copied before any await: the caller clears the input (and so its FileList) afterwards.
    const all = Array.from(files);
    setError(null);
    setBusy(true);
    const slots = MAX_IDEIA_IMAGES - images.length;
    const chosen = all.slice(0, slots);
    let uploaded = 0;
    try {
      for (let i = 0; i < chosen.length; i++) {
        await uploadIdeiaImage({ token, ideiaId, file: chosen[i], sortOrder: images.length + i });
        uploaded++;
      }
    } catch (e) {
      setError((e as Error).message ?? t('images.uploadError', 'Erro ao enviar imagem.'));
    } finally {
      setBusy(false);
      // Refresh even when a later upload failed: the ones that went through must show up, and the
      // next pick must count them (sort order and the 10-image cap come from `images`).
      if (uploaded > 0) onChanged();
    }
  }

  async function remove(fileId: number) {
    setError(null);
    setBusy(true);
    try {
      // Only referenced here: page tests mock api.ts without this export.
      await deleteIdeiaImage(token, ideiaId, fileId);
      onChanged();
    } catch (e) {
      setError((e as Error).message ?? t('images.removeError', 'Erro ao remover imagem.'));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, atCap, addFiles, remove };
}
