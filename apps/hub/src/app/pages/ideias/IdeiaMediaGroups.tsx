import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ImagePlus, Mic, RotateCcw, X } from 'lucide-react';
import { Cell, GroupedList, PhoneConfirmSheet } from '@mesaas/ios-kit';
import { AudioPlayer } from '@mesaas/ui/AudioPlayer';
import { AudioRecorder, formatDuration } from '@mesaas/ui/AudioRecorder';
import { MAX_AUDIO_SECONDS } from '@mesaas/ui/audio/validation';
import { useIdeiaAudio } from '../../../hooks/useIdeiaAudio';
import { useIdeiaImages } from '../../../hooks/useIdeiaImages';
import { HUB_AUDIO_VARS } from '../../../lib/audioVars';
import { IDEIA_AUDIO_STATUS_LABEL, ideiaRecorderLabels } from '../../../lib/ideiaView';
import { sanitizeExternalUrl } from '../../../lib/security';
import type { HubIdeia, IdeiaImage } from '../../../types';

/** Ruling 11: a media failure toasts once per occurrence, besides the inline alert. */
function useToastError(error: string | null) {
  useEffect(() => {
    if (error) toast.error(error);
  }, [error]);
}

/**
 * The Imagens group of the Ideia screen. Thumbnails always open the image (through
 * `onOpenImage`, the screen's single viewer); add and remove only with `canManage`
 * (ruling 3), and a remove asks first (ruling 5).
 */
export function IdeiaImagesGroup({
  token,
  ideia,
  canManage,
  onChanged,
  onOpenImage,
}: {
  token: string;
  ideia: HubIdeia;
  canManage: boolean;
  onChanged: () => void;
  onOpenImage: (image: IdeiaImage) => void;
}) {
  const { t } = useTranslation('hubIdeas');
  const { t: ta } = useTranslation('hubApp');
  const inputRef = useRef<HTMLInputElement>(null);
  const images = ideia.images;
  const { busy, error, atCap, addFiles, remove } = useIdeiaImages({
    token,
    ideiaId: ideia.id,
    images,
    onChanged,
  });
  const [removing, setRemoving] = useState<number | null>(null);
  useToastError(error);

  if (images.length === 0 && !canManage) return null;

  async function handleFiles(files: FileList | null) {
    try {
      await addFiles(files);
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <>
      <GroupedList
        header={t('modal.imagesLabel', 'Imagens')}
        footer={
          error ? (
            <span role="alert" className="hub-app-ideia__error">
              {error}
            </span>
          ) : undefined
        }
      >
        {images.length > 0 && (
          <li className="phone-cell">
            <div className="hub-app-ideia__grid">
              {images.map((image, i) => (
                <div key={image.file_id} className="hub-app-ideia__thumb">
                  <button
                    type="button"
                    className="hub-app-ideia__thumb-open"
                    aria-label={ta('ideias.openImage', 'Abrir imagem {{n}}', { n: i + 1 })}
                    onClick={() => onOpenImage(image)}
                  >
                    <img
                      src={sanitizeExternalUrl(image.thumbnail_url ?? image.url)}
                      alt=""
                      width={96}
                      height={96}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      className="hub-app-ideia__thumb-remove"
                      aria-label={t('images.removeImage', 'Remover imagem')}
                      disabled={busy}
                      onClick={() => setRemoving(image.file_id)}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </li>
        )}
        {canManage && !atCap && (
          <Cell
            label={t('images.addImage', 'Adicionar imagem')}
            icon={<ImagePlus size={18} />}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          />
        )}
      </GroupedList>
      {canManage && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <PhoneConfirmSheet
            open={removing !== null}
            title={ta('ideias.removeImageTitle', 'Remover esta imagem?')}
            message={ta('ideias.cannotUndo', 'Não é possível desfazer.')}
            actions={[
              {
                label: t('images.removeImage', 'Remover imagem'),
                destructive: true,
                onSelect: () => {
                  const fileId = removing;
                  setRemoving(null);
                  if (fileId !== null) void remove(fileId);
                },
              },
            ]}
            onCancel={() => setRemoving(null)}
          />
        </>
      )}
    </>
  );
}

/**
 * The Áudio group of the Ideia screen, the web `IdeiaAudioBlock` rules as cells: player,
 * status and transcript for anyone; retry, record again, remove (asks first, ruling 5) and the
 * recorder only with `canWrite` (ruling 3). Renders nothing with no audio and no recorder.
 */
export function IdeiaAudioGroup({
  token,
  ideia,
  canWrite,
  audioEnabled,
  onChanged,
}: {
  token: string;
  ideia: HubIdeia;
  canWrite: boolean;
  audioEnabled: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation('hubIdeas');
  const { t: ta } = useTranslation('hubApp');
  const a = useIdeiaAudio({ token, ideia, canWrite, audioEnabled, onChanged });
  const [confirmRemove, setConfirmRemove] = useState(false);
  useToastError(a.error);

  const { audio } = a;
  if (!audio && !a.showRecorder) return null;
  const status = audio?.transcription_status;

  return (
    <>
      <GroupedList
        header={t('audio.label', 'Áudio')}
        footer={
          a.error ? (
            <span role="alert" className="hub-app-ideia__error">
              {a.error}
            </span>
          ) : undefined
        }
      >
        {audio && (
          <li className="phone-cell hub-app-ideia__audio" style={HUB_AUDIO_VARS}>
            <AudioPlayer
              src={audio.url}
              durationSeconds={audio.duration_seconds}
              label={t('audio.playerLabel', 'Áudio da ideia')}
            />
            {status && (
              <p className="hub-app-ideia__audio-status">
                {t(`audio.status.${status}`, IDEIA_AUDIO_STATUS_LABEL[status])}
              </p>
            )}
          </li>
        )}
        {audio?.transcript && (
          <li className="phone-cell">
            <div className="hub-app-ideia__transcript">
              <p className="hub-app-ideia__transcript-label">
                {t('audio.transcript', 'Transcrição')}
              </p>
              <p className="hub-app-post__caption">{audio.transcript}</p>
            </div>
          </li>
        )}
        {a.canRetry && (
          <Cell
            label={t('audio.retry', 'Tentar novamente')}
            icon={<RotateCcw size={18} />}
            disabled={a.busy}
            onClick={() => void a.retry()}
          />
        )}
        {a.showRecorder && audio && !a.recording && (
          <Cell
            label={t('audio.recordAgain', 'Gravar novamente')}
            icon={<Mic size={18} />}
            disabled={a.busy}
            onClick={() => a.setRecording(true)}
          />
        )}
        {a.canRemove && (
          <Cell
            label={t('audio.remove', 'Remover áudio')}
            destructive
            disabled={a.busy}
            onClick={() => setConfirmRemove(true)}
          />
        )}
        {a.showRecorder && (!audio || a.recording) && (
          <li className="phone-cell hub-app-ideia__audio" style={HUB_AUDIO_VARS}>
            <AudioRecorder
              phase={a.phase}
              disabled={a.busy}
              onRecorded={a.recorded}
              hint={t('audio.recorderHint', 'Até {{duration}}.', {
                duration: formatDuration(MAX_AUDIO_SECONDS),
              })}
              {...ideiaRecorderLabels(t)}
            />
          </li>
        )}
      </GroupedList>
      {a.canRemove && (
        <PhoneConfirmSheet
          open={confirmRemove}
          title={ta('ideias.removeAudioTitle', 'Remover o áudio?')}
          message={ta('ideias.cannotUndo', 'Não é possível desfazer.')}
          actions={[
            {
              label: t('audio.remove', 'Remover áudio'),
              destructive: true,
              onSelect: () => {
                setConfirmRemove(false);
                void a.remove();
              },
            },
          ]}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </>
  );
}
