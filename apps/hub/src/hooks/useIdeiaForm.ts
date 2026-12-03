import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isRecordingSupported, type RecorderPhase } from '@mesaas/ui/AudioRecorder';
import { describeAudioError } from '@mesaas/ui/audio/validation';
import { createIdeia, fetchIdeias, updateIdeia } from '../api';
import { MAX_IDEIA_IMAGES } from '../lib/ideiaView';
import { uploadIdeiaAudio } from '../services/ideiaAudio';
import { uploadIdeiaImage } from '../services/ideiaMedia';
import type { HubIdeia } from '../types';

export type IdeiaSaveOutcome = 'created' | 'updated' | 'partial' | 'invalid' | 'failed';

export interface PendingIdeiaAudio {
  blob: Blob;
  mime: string;
  durationSeconds: number;
  url: string;
}

type Tipo = 'ideia' | 'solicitacao';

interface SavedSnapshot {
  titulo: string;
  descricao: string;
  links: string[];
  tipo: Tipo;
  files: File[];
  audio: PendingIdeiaAudio | null;
}

/**
 * The create/edit form of an idea: fields, validation, the audio and images held before the
 * idea exists, and the single-step save (create, then audio, then images).
 */
export function useIdeiaForm(a: {
  token: string;
  editing: HubIdeia | null;
  audioEnabled: boolean;
  /** Web: invalidate ['hub-ideias', token]. */
  onListChanged: () => void;
  /** Full success of a create (web: onSaved, which closes the modal). */
  onCreated: () => void;
  /** Web: window.alert; app: toast.error. */
  report: (message: string) => void;
  /** Fallbacks for describeAudioError when the audio upload fails right after create. */
  audioFailed: { withText: string; noContent: string };
}): {
  titulo: string;
  setTitulo: (v: string) => void;
  descricao: string;
  setDescricao: (v: string) => void;
  links: string[];
  setLink: (i: number, v: string) => void;
  addLink: () => void;
  removeLink: (i: number) => void;
  tipo: Tipo;
  setTipo: (v: Tipo) => void;
  errors: { titulo?: string; descricao?: string };
  current: HubIdeia | null;
  audioSupported: boolean;
  showAudio: boolean;
  pendingAudio: PendingIdeiaAudio | null;
  rerecord: boolean;
  setRerecord: (v: boolean) => void;
  keepRecording: (blob: Blob, mime: string, seconds: number) => void;
  discardPendingAudio: () => void;
  audioPhase: RecorderPhase;
  pendingFiles: File[];
  pendingPreviews: string[];
  addPendingFiles: (files: FileList | File[] | null) => void;
  removePendingFile: (i: number) => void;
  uploadErr: string | null;
  saving: boolean;
  dirty: boolean;
  save: () => Promise<IdeiaSaveOutcome>;
  refreshCurrent: () => void;
} {
  const { token, editing, audioEnabled, onListChanged, onCreated, report, audioFailed } = a;
  const { t } = useTranslation('hubIdeas');
  const [titulo, setTitulo] = useState(editing?.titulo ?? '');
  const [descricao, setDescricao] = useState(editing?.descricao ?? '');
  const [links, setLinks] = useState<string[]>(editing?.links.length ? editing.links : ['']);
  const [tipo, setTipo] = useState<Tipo>(editing?.tipo ?? 'ideia');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ titulo?: string; descricao?: string }>({});
  // The idea this form is editing: the existing one, or the one we just created.
  const [current, setCurrent] = useState<HubIdeia | null>(editing);

  // Audio recorded before the ideia exists: held locally (preview + discard),
  // uploaded right after create succeeds, same single-step pattern as images.
  const audioSupported = audioEnabled && isRecordingSupported();
  const [pendingAudio, setPendingAudio] = useState<PendingIdeiaAudio | null>(null);
  const [rerecord, setRerecord] = useState(false);
  const [audioPhase, setAudioPhase] = useState<RecorderPhase>('idle');
  const pendingAudioRef = useRef(pendingAudio);
  pendingAudioRef.current = pendingAudio;
  useEffect(
    () => () => {
      if (pendingAudioRef.current) URL.revokeObjectURL(pendingAudioRef.current.url);
    },
    [],
  );

  function keepRecording(blob: Blob, mime: string, durationSeconds: number) {
    if (pendingAudio) URL.revokeObjectURL(pendingAudio.url);
    setPendingAudio({ blob, mime, durationSeconds, url: URL.createObjectURL(blob) });
    setRerecord(false);
  }

  function discardPendingAudio() {
    if (pendingAudio) URL.revokeObjectURL(pendingAudio.url);
    setPendingAudio(null);
    setRerecord(false);
  }

  // Images picked before the ideia exists: held locally, uploaded right after
  // the create call so saving is a single step for the client.
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const pendingPreviews = useMemo(
    () => pendingFiles.map((f) => URL.createObjectURL(f)),
    [pendingFiles],
  );
  useEffect(
    () => () => {
      pendingPreviews.forEach((u) => URL.revokeObjectURL(u));
    },
    [pendingPreviews],
  );

  function addPendingFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    // Copied now: the caller clears the input (and so its FileList) right after.
    const added = Array.from(files);
    setUploadErr(null);
    setPendingFiles((prev) => [...prev, ...added].slice(0, MAX_IDEIA_IMAGES));
  }

  function removePendingFile(i: number) {
    setPendingFiles((prev) => prev.filter((_, j) => j !== i));
  }

  // Last successful save (or the opening values): what `dirty` is measured against.
  const [saved, setSaved] = useState<SavedSnapshot>(() => ({
    titulo,
    descricao,
    links,
    tipo,
    files: pendingFiles,
    audio: null,
  }));
  const dirty =
    titulo !== saved.titulo ||
    descricao !== saved.descricao ||
    tipo !== saved.tipo ||
    links.length !== saved.links.length ||
    links.some((l, i) => l !== saved.links[i]) ||
    (pendingFiles.length > 0 && pendingFiles !== saved.files) ||
    (!current && pendingAudio !== null && pendingAudio !== saved.audio);

  function imageUploadFailedMessage(count: number): string {
    return count === 1
      ? t(
          'modal.imageUploadFailedOne',
          '1 imagem não foi enviada. Salve novamente para tentar de novo.',
        )
      : t(
          'modal.imageUploadFailedMany',
          '{{count}} imagens não foram enviadas. Salve novamente para tentar de novo.',
          { count },
        );
  }

  /** Uploads the locally queued files against a real ideia id; returns the ones that failed. */
  async function flushPendingFiles(ideiaId: string, existingCount: number): Promise<File[]> {
    const failed: File[] = [];
    for (let i = 0; i < pendingFiles.length; i++) {
      try {
        await uploadIdeiaImage({
          token,
          ideiaId,
          file: pendingFiles[i],
          sortOrder: existingCount + i,
        });
      } catch {
        failed.push(pendingFiles[i]);
      }
    }
    return failed;
  }

  // descricao alone can be empty when an audio recording (new, pending upload; or
  // already saved on the ideia being edited) conveys the idea instead. Editing an
  // ideia with no audio at all keeps requiring text -- there's no audio UI here.
  // While `rerecord` is true the recorder shown is empty (the user asked to replace
  // the take) even though `pendingAudio` still holds the OLD blob until a new one is
  // confirmed -- that stale blob doesn't count as "has audio" here or below.
  const audioToUpload = !rerecord ? pendingAudio : null;
  const hasAudioAlternative = !!audioToUpload || !!current?.audio;

  function validate() {
    const e: typeof errors = {};
    if (!titulo.trim()) e.titulo = t('modal.tituloRequired', 'Título obrigatório');
    if (!descricao.trim() && !hasAudioAlternative) {
      e.descricao = audioSupported
        ? t('modal.descricaoOrAudioRequired', 'Adicione uma descrição ou grave um áudio.')
        : t('modal.descricaoRequired', 'Descrição obrigatória');
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function save(): Promise<IdeiaSaveOutcome> {
    if (!validate()) return 'invalid';
    setSaving(true);
    const cleanLinks = links.map((l) => l.trim()).filter(Boolean);
    const snapshot = { titulo, descricao, links, tipo };
    try {
      if (current) {
        const { ideia } = await updateIdeia(token, current.id, {
          titulo: titulo.trim(),
          descricao: descricao.trim() || null,
          links: cleanLinks,
          tipo,
        });
        setCurrent({ ...current, ...ideia });
        let failed: File[] = [];
        let files = pendingFiles;
        if (pendingFiles.length > 0) {
          failed = await flushPendingFiles(current.id, current.images.length);
          files = failed;
          setPendingFiles(failed);
          setUploadErr(failed.length === 0 ? null : imageUploadFailedMessage(failed.length));
          refreshCurrent();
        }
        onListChanged();
        if (failed.length > 0) return 'partial';
        setSaved({ ...snapshot, files, audio: pendingAudio });
        return 'updated';
      }
      const { ideia } = await createIdeia(token, {
        titulo: titulo.trim(),
        descricao: descricao.trim() || null,
        links: cleanLinks,
        tipo,
      });
      if (audioToUpload) {
        try {
          await uploadIdeiaAudio({
            token,
            ideiaId: ideia.id,
            blob: audioToUpload.blob,
            mime: audioToUpload.mime,
            durationSeconds: audioToUpload.durationSeconds,
            onPhase: setAudioPhase,
          });
        } catch (e) {
          // The blob is gone by the time the user reads this (discarded once the
          // modal closes below, same as the success path) -- when there's no
          // descricao either, the ideia was just created with no content at all,
          // so say so plainly and point at the card's own recorder (works for a
          // no-audio ideia) rather than implying "tente de novo" replays anything.
          report(
            describeAudioError(e, descricao.trim() ? audioFailed.withText : audioFailed.noContent),
          );
        } finally {
          setAudioPhase('idle');
        }
      }
      // Single-step save: upload any locally queued images right after create.
      const failed = await flushPendingFiles(ideia.id, 0);
      onListChanged();
      if (failed.length === 0) {
        setSaved({ ...snapshot, files: pendingFiles, audio: pendingAudio });
        onCreated();
        return 'created';
      }
      // Some uploads failed: switch to edit mode against the created ideia so
      // "Salvar alterações" retries only what's left.
      setCurrent({ ...ideia, images: [], ideia_reactions: [] } as HubIdeia);
      setPendingFiles(failed);
      setUploadErr(imageUploadFailedMessage(failed.length));
      // `current` is still null in this closure, so this only invalidates the list (as before).
      refreshCurrent();
      return 'partial';
    } catch (err: unknown) {
      report((err as Error).message ?? t('modal.saveError', 'Erro ao salvar.'));
      return 'failed';
    } finally {
      setSaving(false);
    }
  }

  function refreshCurrent() {
    onListChanged();
    if (current) {
      // Re-read this idea's images from the refreshed list after invalidation.
      fetchIdeias(token)
        .then((d) => {
          const fresh = d.ideias.find((x) => x.id === current.id);
          if (fresh) setCurrent(fresh);
        })
        .catch(() => {});
    }
  }

  return {
    titulo,
    setTitulo,
    descricao,
    setDescricao,
    links,
    setLink: (i, v) => setLinks((ls) => ls.map((l, j) => (j === i ? v : l))),
    addLink: () => setLinks((ls) => [...ls, '']),
    removeLink: (i) => setLinks((ls) => ls.filter((_, j) => j !== i)),
    tipo,
    setTipo,
    errors,
    current,
    audioSupported,
    showAudio: audioSupported && !current,
    pendingAudio,
    rerecord,
    setRerecord,
    keepRecording,
    discardPendingAudio,
    audioPhase,
    pendingFiles,
    pendingPreviews,
    addPendingFiles,
    removePendingFile,
    uploadErr,
    saving,
    dirty,
    save,
    refreshCurrent,
  };
}
