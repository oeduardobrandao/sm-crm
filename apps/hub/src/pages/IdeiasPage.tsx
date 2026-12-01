import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Trash2,
  Pencil,
  ExternalLink,
  X,
  Loader2,
  ImagePlus,
  Mic,
  RotateCcw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../HubContext';
import { useReadOnly } from '../shell/useReadOnly';
import { PageHeader } from '../components/PageHeader';
import { deleteIdeia } from '../api';
import { AudioPlayer } from '@mesaas/ui/AudioPlayer';
import { AudioRecorder, formatDuration } from '@mesaas/ui/AudioRecorder';
import { MAX_AUDIO_SECONDS } from '@mesaas/ui/audio/validation';
import { HUB_AUDIO_VARS } from '../lib/audioVars';
import type { HubIdeia, IdeiaImage } from '../types';
import { sanitizeExternalUrl } from '../lib/security';
import { ListSkeleton } from '../components/Skeleton';
import {
  IDEIA_AUDIO_STATUS_LABEL,
  IDEIA_STATUS_LABEL,
  MAX_IDEIA_IMAGES,
  canManageIdeiaMedia,
  groupIdeiaReactions,
  ideiaRecorderLabels,
  isIdeiaMutable,
} from '../lib/ideiaView';
import { useHubIdeias } from '../hooks/useHubIdeias';
import { useIdeiaImages } from '../hooks/useIdeiaImages';
import { useIdeiaAudio } from '../hooks/useIdeiaAudio';
import { useIdeiaForm } from '../hooks/useIdeiaForm';

const STATUS_COLOR: Record<HubIdeia['status'], string> = {
  nova: 'hub-bg-soft hub-tx2',
  em_analise: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-500/10 dark:text-yellow-400',
  aprovada: 'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-400',
  descartada: 'bg-red-100 text-red-600 dark:bg-red-500/10 dark:text-red-400',
  convertida: 'bg-blue-100 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
  concluida: 'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-400',
};

const TIPO_COPY: Record<
  'ideia' | 'solicitacao',
  { novo: string; editar: string; tituloPh: string; descricaoPh: string }
> = {
  ideia: {
    novo: 'Nova ideia',
    editar: 'Editar ideia',
    tituloPh: 'Ex: Reel mostrando os bastidores...',
    descricaoPh: 'Descreva sua ideia com detalhes...',
  },
  solicitacao: {
    novo: 'Nova solicitação',
    editar: 'Editar solicitação',
    tituloPh: 'Ex: Atualizar a foto de capa do perfil...',
    descricaoPh:
      'Descreva o que você precisa e, se houver, o prazo. Ex: trocar a bio do Instagram até sexta...',
  },
};

function IdeiaImages({
  token,
  ideiaId,
  images,
  onChanged,
}: {
  token: string;
  ideiaId: string;
  images: IdeiaImage[];
  onChanged: () => void;
}) {
  const { t } = useTranslation('hubIdeas');
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    busy,
    error: err,
    atCap,
    addFiles,
    remove,
  } = useIdeiaImages({
    token,
    ideiaId,
    images,
    onChanged,
  });

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      await addFiles(files);
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="space-y-2">
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((img) => (
            <div key={img.file_id} className="relative group">
              <a href={sanitizeExternalUrl(img.url)} target="_blank" rel="noopener noreferrer">
                <img
                  src={img.thumbnail_url ?? img.url}
                  alt=""
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                  className="h-16 w-16 rounded-lg object-cover border hub-border hub-bg-soft"
                  style={
                    img.blur_data_url
                      ? { backgroundImage: `url(${img.blur_data_url})`, backgroundSize: 'cover' }
                      : undefined
                  }
                />
              </a>
              <button
                onClick={() => remove(img.file_id)}
                disabled={busy}
                aria-label={t('images.removeImage', 'Remover imagem')}
                className="absolute -top-1.5 -right-1.5 p-0.5 rounded-full hub-btn-primary opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity disabled:opacity-50"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      {!atCap && (
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 text-[12px] hub-tx3 transition-colors disabled:opacity-50"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
          {t('images.addImage', 'Adicionar imagem')}
        </button>
      )}
      {err && <p className="text-xs text-red-500">{err}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
    </div>
  );
}

export function IdeiasPage() {
  const { t } = useTranslation('hubIdeas');
  const { token, bootstrap } = useHub();
  const readOnly = useReadOnly();
  const audioEnabled = bootstrap.feature_briefing_audio === true;
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<HubIdeia | null>(null);

  const { data, isLoading, error } = useHubIdeias(token);

  const ideias = data?.ideias ?? [];

  function openCreate() {
    setEditing(null);
    setModalOpen(true);
  }
  function openEdit(ideia: HubIdeia) {
    setEditing(ideia);
    setModalOpen(true);
  }

  return (
    <div className="max-w-5xl mx-auto hub-fade-up">
      <PageHeader
        title={t('page.title', 'Compartilhe suas ideias')}
        description={t(
          'page.description',
          'Envie ideias e solicitações e a agência responderá em breve.',
        )}
        action={
          readOnly ? undefined : (
            <button
              onClick={openCreate}
              className="flex items-center gap-2 shrink-0 px-4 py-2.5 rounded-[var(--hub-r-ctl)] hub-btn-primary text-sm font-semibold transition-colors"
            >
              <Plus size={16} strokeWidth={2.5} />
              {t('page.newIdea', 'Nova ideia')}
            </button>
          )
        }
      />

      {/* List */}
      {isLoading ? (
        <ListSkeleton rows={3} />
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <span className="text-5xl mb-4">⚠️</span>
          <p className="font-display text-lg font-semibold hub-txt mb-1">
            {t('loadError.title', 'Erro ao carregar ideias')}
          </p>
          <p className="text-sm hub-tx2 mb-6">{error.message}</p>
          <button
            onClick={() => qc.invalidateQueries({ queryKey: ['hub-ideias', token] })}
            className="px-4 py-2 rounded-[var(--hub-r-ctl)] hub-btn-primary text-sm font-semibold transition-colors"
          >
            {t('loadError.retry', 'Tentar novamente')}
          </button>
        </div>
      ) : ideias.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <span className="text-5xl mb-4">💡</span>
          <p className="font-display text-lg font-semibold hub-txt mb-1">
            {t('empty.title', 'Nenhuma ideia ainda')}
          </p>
          {!readOnly && (
            <>
              <p className="text-sm hub-tx2 mb-6">
                {t(
                  'empty.description',
                  'Clique em "Nova ideia" para enviar sua primeira sugestão ou solicitação.',
                )}
              </p>
              <button
                onClick={openCreate}
                className="px-4 py-2 rounded-[var(--hub-r-ctl)] hub-btn-primary text-sm font-semibold transition-colors"
              >
                {t('empty.addIdea', 'Adicionar ideia')}
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {ideias.map((ideia) => (
            <IdeiaCard
              key={ideia.id}
              ideia={ideia}
              token={token}
              audioEnabled={audioEnabled}
              onChanged={() => qc.invalidateQueries({ queryKey: ['hub-ideias', token] })}
              onEdit={() => openEdit(ideia)}
              onDelete={() => {
                deleteIdeia(token, ideia.id)
                  .then(() => qc.invalidateQueries({ queryKey: ['hub-ideias', token] }))
                  .catch((err) => alert(err.message));
              }}
            />
          ))}
        </div>
      )}

      {modalOpen && !readOnly && (
        <IdeiaModal
          token={token}
          editing={editing}
          audioEnabled={audioEnabled}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ['hub-ideias', token] });
            setModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

function IdeiaAudioBlock({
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
  const {
    audio,
    phase,
    busy,
    error: err,
    recording,
    setRecording,
    showRecorder,
    canRetry,
    canRemove: canRemoveAudio,
    recorded: handleRecorded,
    retry,
    remove,
  } = useIdeiaAudio({ token, ideia, canWrite, audioEnabled, onChanged });
  if (!audio && !showRecorder) return null;

  return (
    <div className="space-y-2" style={HUB_AUDIO_VARS}>
      {audio && (
        <>
          <p className="text-[12px] hub-tx3 font-medium">
            {t('audio.label', 'Áudio')}
            {audio.transcription_status
              ? ` · ${t(`audio.status.${audio.transcription_status}`, IDEIA_AUDIO_STATUS_LABEL[audio.transcription_status])}`
              : ''}
          </p>
          <AudioPlayer
            src={audio.url}
            durationSeconds={audio.duration_seconds}
            label={t('audio.playerLabel', 'Áudio da ideia')}
            className="hub-txt w-full max-w-[360px]"
          />
          {audio.transcript && (
            <div className="rounded-lg hub-bg-soft px-3 py-2">
              <p className="text-[12px] hub-tx3 font-semibold uppercase tracking-wide mb-1">
                {t('audio.transcript', 'Transcrição')}
              </p>
              <p className="text-sm hub-tx2 whitespace-pre-wrap">{audio.transcript}</p>
            </div>
          )}
        </>
      )}
      {(showRecorder || canRemoveAudio || canRetry) && (
        <div className="flex flex-wrap items-center gap-2">
          {canRetry && (
            <button
              type="button"
              onClick={retry}
              disabled={busy}
              className="inline-flex items-center gap-1.5 text-[12px] hub-tx3 underline underline-offset-2 disabled:opacity-50"
            >
              <RotateCcw size={12} /> {t('audio.retry', 'Tentar novamente')}
            </button>
          )}
          {showRecorder && audio && !recording && (
            <button
              type="button"
              onClick={() => setRecording(true)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 text-[12px] hub-tx3 underline underline-offset-2 disabled:opacity-50"
            >
              <Mic size={12} /> {t('audio.recordAgain', 'Gravar novamente')}
            </button>
          )}
          {canRemoveAudio && (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="text-[12px] hub-tx3 underline underline-offset-2 hover:text-red-600 disabled:opacity-50"
            >
              {t('audio.remove', 'Remover áudio')}
            </button>
          )}
        </div>
      )}
      {showRecorder && (!audio || recording) && (
        <AudioRecorder
          phase={phase}
          disabled={busy}
          onRecorded={handleRecorded}
          hint={t('audio.recorderHint', 'Até {{duration}}.', {
            duration: formatDuration(MAX_AUDIO_SECONDS),
          })}
          {...ideiaRecorderLabels(t)}
        />
      )}
      {err && <p className="text-xs text-red-500">{err}</p>}
    </div>
  );
}

function IdeiaCard({
  ideia,
  token,
  audioEnabled,
  onChanged,
  onEdit,
  onDelete,
}: {
  ideia: HubIdeia;
  token: string;
  audioEnabled: boolean;
  onChanged: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('hubIdeas');
  const readOnly = useReadOnly();
  const mutable = isIdeiaMutable(ideia) && !readOnly;

  // Group reactions by emoji
  const reactions = groupIdeiaReactions(ideia.ideia_reactions);

  return (
    <div className="hub-card p-5 sm:p-6 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <span
            className={`inline-block text-[12px] font-semibold px-2 py-0.5 rounded-full mb-2 ${STATUS_COLOR[ideia.status]}`}
          >
            {t(`status.${ideia.status}`, IDEIA_STATUS_LABEL[ideia.status])}
          </span>
          {ideia.tipo === 'solicitacao' && (
            <span className="inline-block text-[12px] font-semibold px-2 py-0.5 rounded-full mb-2 ml-1.5 border hub-border hub-tx2">
              {t('tipoLabel.solicitacao', 'Solicitação')}
            </span>
          )}
          {ideia.origem === 'agencia' && (
            <span className="inline-block text-[12px] font-semibold px-2 py-0.5 rounded-full mb-2 ml-1.5 hub-btn-primary">
              {t('card.agencySuggestion', 'Sugestão da agência')}
            </span>
          )}
          <h3 className="font-display text-[17px] font-semibold hub-txt leading-snug">
            {ideia.titulo}
          </h3>
          {ideia.descricao && (
            <p className="text-sm hub-tx2 mt-1 whitespace-pre-wrap">{ideia.descricao}</p>
          )}
        </div>
        {mutable && (
          <div className="flex gap-1 shrink-0">
            <button
              onClick={onEdit}
              aria-label={t('card.edit', 'Editar')}
              className="hub-icon-btn p-1.5 rounded-md hub-tx3 transition-colors"
            >
              <Pencil size={15} />
            </button>
            <button
              onClick={onDelete}
              aria-label={t('card.delete', 'Excluir')}
              className="p-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-500/10 hub-tx3 hover:text-red-600 transition-colors"
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Links */}
      {ideia.links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {ideia.links.map((link, i) => (
            <a
              key={i}
              href={sanitizeExternalUrl(link)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[12px] hub-tx3 underline underline-offset-2 transition-colors"
            >
              <ExternalLink size={11} />
              {link.length > 50 ? link.slice(0, 50) + '…' : link}
            </a>
          ))}
        </div>
      )}

      {/* Images: full manage UI for the client's own ideias (not lock-gated);
          agency-suggested ideias show the images read-only, with no upload/remove controls. */}
      {canManageIdeiaMedia(ideia, readOnly) ? (
        <IdeiaImages token={token} ideiaId={ideia.id} images={ideia.images} onChanged={onChanged} />
      ) : (
        ideia.images.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {ideia.images.map((img) => (
              <a
                key={img.file_id}
                href={sanitizeExternalUrl(img.url)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  src={img.thumbnail_url ?? img.url}
                  alt=""
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                  className="h-16 w-16 rounded-lg object-cover border hub-border hub-bg-soft"
                  style={
                    img.blur_data_url
                      ? { backgroundImage: `url(${img.blur_data_url})`, backgroundSize: 'cover' }
                      : undefined
                  }
                />
              </a>
            ))}
          </div>
        )
      )}

      {/* Audio: same rule as images -- full manage UI for the client's own
          ideias, not lock-gated (the backend never checks lock for audio
          routes either; a reaction/comment/status change must not strand a
          client's recording). */}
      <IdeiaAudioBlock
        token={token}
        ideia={ideia}
        canWrite={canManageIdeiaMedia(ideia, readOnly)}
        audioEnabled={audioEnabled}
        onChanged={onChanged}
      />

      {/* Reactions */}
      {reactions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {reactions.map(({ emoji, names }) => (
            <span
              key={emoji}
              title={names.join(', ')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hub-bg-soft text-sm"
            >
              {emoji} <span className="text-[12px] hub-tx2 font-medium">{names.length}</span>
            </span>
          ))}
        </div>
      )}

      {/* Agency comment */}
      {ideia.comentario_agencia && (
        <div className="border-t hub-border pt-3 mt-1">
          <p className="text-[12px] hub-tx3 font-medium mb-1">
            {t('card.agencyResponse', 'Resposta da agência')}
            {ideia.comentario_autor && (
              <span className="normal-case tracking-normal ml-1">
                — {ideia.comentario_autor.nome}
              </span>
            )}
          </p>
          <p className="text-sm hub-tx2 whitespace-pre-wrap">{ideia.comentario_agencia}</p>
        </div>
      )}
    </div>
  );
}

interface ModalProps {
  token: string;
  editing: HubIdeia | null;
  audioEnabled: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function IdeiaModal({ token, editing, audioEnabled, onClose, onSaved }: ModalProps) {
  const { t } = useTranslation('hubIdeas');
  const qc = useQueryClient();
  const pendingInputRef = useRef<HTMLInputElement>(null);
  const {
    titulo,
    setTitulo,
    descricao,
    setDescricao,
    links,
    setLink,
    addLink,
    removeLink,
    tipo,
    setTipo,
    errors,
    current,
    audioSupported,
    pendingAudio,
    rerecord,
    setRerecord,
    keepRecording,
    discardPendingAudio,
    audioPhase,
    pendingFiles,
    pendingPreviews,
    addPendingFiles: queuePendingFiles,
    removePendingFile,
    uploadErr,
    saving,
    save,
    refreshCurrent,
  } = useIdeiaForm({
    token,
    editing,
    audioEnabled,
    onListChanged: () => qc.invalidateQueries({ queryKey: ['hub-ideias', token] }),
    onCreated: onSaved,
    report: (m) => alert(m),
    audioFailed: {
      withText: t(
        'audio.createUploadError',
        'Ideia enviada, mas o áudio falhou. Tente de novo no card.',
      ),
      noContent: t(
        'audio.createUploadErrorNoContent',
        'Ideia enviada sem conteúdo: o áudio falhou e não há descrição. Grave de novo ou escreva uma descrição no card.',
      ),
    },
  });

  function addPendingFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    queuePendingFiles(files);
    if (pendingInputRef.current) pendingInputRef.current.value = '';
  }

  async function handleSaveText() {
    await save();
  }

  // Rendered via a portal because the page content lives inside `.hub-fade-up`,
  // whose persistent CSS transform would otherwise make this `fixed` overlay
  // position relative to that wrapper (clipping the modal's top off-screen).
  // The target is the `.hub-root` element, NOT document.body: index.html scopes
  // every hub-* rule as `.hub-root .hub-*` and dark mode sets data-theme on that
  // element, so a body portal loses the card background, text colors, and button
  // styles (the modal renders transparent over the scrim). `.hub-root` itself has
  // no transform, so `fixed` still positions against the viewport.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
    >
      <div className="hub-bg-card rounded-xl shadow-2xl w-full max-w-lg p-6 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold hub-txt">
            {editing || current
              ? t(`tipo.${tipo}.editar`, TIPO_COPY[tipo].editar)
              : t(`tipo.${tipo}.novo`, TIPO_COPY[tipo].novo)}
          </h2>
          <button
            type="button"
            aria-label={t('modal.close', 'Fechar')}
            onClick={onClose}
            className="hub-icon-btn p-1.5 rounded-md transition-colors hub-tx3"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-[12.5px] font-semibold hub-tx2 mb-1 block">
              {t('modal.tipoLabel', 'Tipo')}
            </label>
            <div className="flex gap-1 p-1 rounded-lg hub-bg-soft w-fit">
              {(['ideia', 'solicitacao'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setTipo(opt)}
                  // rounded-md (not the --hub-r-ctl token): the radius preset
                  // deliberately skips this site to keep the neutral default
                  // byte-identical.
                  className={`px-3 py-1.5 rounded-md text-[12.5px] font-semibold transition-colors ${
                    tipo === opt ? 'hub-btn-primary' : 'hub-tx3'
                  }`}
                >
                  {t(`tipoLabel.${opt}`, opt === 'ideia' ? 'Ideia' : 'Solicitação')}
                </button>
              ))}
            </div>
            <p className="text-[12px] hub-tx3 mt-1">
              {t(
                'modal.tipoHint',
                'Ideia: sugestão de conteúdo. Solicitação: pedido para a agência executar.',
              )}
            </p>
          </div>

          <div>
            <label
              htmlFor="ideia-titulo"
              className="text-[12.5px] font-semibold hub-tx2 mb-1 block"
            >
              {t('modal.tituloLabel', 'Título')}
            </label>
            <input
              id="ideia-titulo"
              className={`w-full border rounded-lg px-3 py-2 text-sm outline-none hub-bg-card hub-txt placeholder:text-[var(--hub-tx3)] hub-focus-accent focus:ring-2 ${errors.titulo ? 'border-red-400' : 'hub-border'}`}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder={t(`tipo.${tipo}.tituloPh`, TIPO_COPY[tipo].tituloPh)}
            />
            {errors.titulo && <p className="text-xs text-red-500 mt-0.5">{errors.titulo}</p>}
          </div>

          <div>
            <label
              htmlFor="ideia-descricao"
              className="text-[12.5px] font-semibold hub-tx2 mb-1 block"
            >
              {t('modal.descricaoLabel', 'Descrição')}
              {audioSupported && !current && (
                <span className="hub-tx3 font-normal">
                  {' '}
                  {t('modal.descricaoOrAudioHint', '(ou grave um áudio abaixo)')}
                </span>
              )}
            </label>
            <textarea
              id="ideia-descricao"
              className={`w-full border rounded-lg px-3 py-2 text-sm outline-none hub-bg-card hub-txt placeholder:text-[var(--hub-tx3)] hub-focus-accent focus:ring-2 resize-none min-h-[100px] ${errors.descricao ? 'border-red-400' : 'hub-border'}`}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder={t(`tipo.${tipo}.descricaoPh`, TIPO_COPY[tipo].descricaoPh)}
            />
            {errors.descricao && <p className="text-xs text-red-500 mt-0.5">{errors.descricao}</p>}
          </div>

          {audioSupported && !current && (
            <div
              className="rounded-xl border hub-border hub-bg-soft p-3 space-y-2"
              style={HUB_AUDIO_VARS}
            >
              <label className="text-[12.5px] font-semibold hub-tx2 block">
                {t('audio.label', 'Áudio')}{' '}
                <span className="hub-tx3 font-normal">
                  · {t('audio.orWriteDescriptionAbove', '(ou escreva a descrição acima)')}
                </span>
              </label>
              {pendingAudio && !rerecord ? (
                <div className="space-y-2">
                  <AudioPlayer
                    src={pendingAudio.url}
                    durationSeconds={pendingAudio.durationSeconds}
                    label={t('audio.previewLabel', 'Prévia')}
                    className="hub-txt w-full max-w-[360px]"
                  />
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setRerecord(true)}
                      className="text-[12px] hub-tx3 underline underline-offset-2"
                    >
                      {t('audio.recordAgain', 'Gravar novamente')}
                    </button>
                    <button
                      type="button"
                      onClick={discardPendingAudio}
                      className="text-[12px] hub-tx3 underline underline-offset-2"
                    >
                      {t('recorder.discard', 'Descartar')}
                    </button>
                  </div>
                </div>
              ) : (
                <AudioRecorder
                  phase={audioPhase}
                  onRecorded={async (blob, mime, durationSeconds) => {
                    keepRecording(blob, mime, durationSeconds);
                  }}
                  hint={t('audio.recorderHint', 'Até {{duration}}.', {
                    duration: formatDuration(MAX_AUDIO_SECONDS),
                  })}
                  {...ideiaRecorderLabels(t)}
                  sendLabel={t('audio.useThisRecording', 'Usar este áudio')}
                />
              )}
              <p className="text-[12px] hub-tx3">
                {t(
                  'audio.transcriptAppearsHint',
                  'A transcrição aparece na ideia logo depois de enviar.',
                )}
              </p>
            </div>
          )}

          <div>
            <label className="text-[12.5px] font-semibold hub-tx2 mb-1 block">
              {t('modal.linksLabel', 'Links de referência')}{' '}
              <span className="hub-tx3 normal-case tracking-normal font-normal">
                {t('modal.optional', '(opcional)')}
              </span>
            </label>
            {links.map((link, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input
                  aria-label={t('modal.linkPlaceholder', 'https://...')}
                  className="flex-1 border hub-border rounded-lg px-3 py-2 text-sm outline-none hub-bg-card hub-txt placeholder:text-[var(--hub-tx3)] hub-focus-accent focus:ring-2"
                  value={link}
                  onChange={(e) => setLink(i, e.target.value)}
                  placeholder={t('modal.linkPlaceholder', 'https://...')}
                />
                {links.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('modal.removeLink', 'Remover link')}
                    onClick={() => removeLink(i)}
                    className="hub-icon-btn p-2 rounded-md hub-tx3 transition-colors"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={addLink}
              className="text-xs hub-tx3 underline underline-offset-2 transition-colors"
            >
              {t('modal.addLink', '+ Adicionar outro link')}
            </button>
          </div>

          <div>
            <label className="text-[12.5px] font-semibold hub-tx2 mb-1 block">
              {t('modal.imagesLabel', 'Imagens')}{' '}
              <span className="hub-tx3 normal-case tracking-normal font-normal">
                {t('modal.upToTen', '(até 10)')}
              </span>
            </label>
            {current ? (
              <IdeiaImages
                token={token}
                ideiaId={current.id}
                images={current.images}
                onChanged={refreshCurrent}
              />
            ) : (
              <div className="space-y-2">
                {pendingFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {pendingFiles.map((file, i) => (
                      <div key={`${file.name}-${i}`} className="relative group">
                        <img
                          src={pendingPreviews[i]}
                          alt=""
                          width={64}
                          height={64}
                          className="h-16 w-16 rounded-lg object-cover border hub-border hub-bg-soft"
                        />
                        <button
                          type="button"
                          onClick={() => removePendingFile(i)}
                          aria-label={t('images.removeImage', 'Remover imagem')}
                          className="absolute -top-1.5 -right-1.5 p-0.5 rounded-full hub-btn-primary opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {pendingFiles.length < MAX_IDEIA_IMAGES && (
                  <button
                    type="button"
                    onClick={() => pendingInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 text-[12px] hub-tx3 transition-colors"
                  >
                    <ImagePlus size={13} />
                    {t('images.addImage', 'Adicionar imagem')}
                  </button>
                )}
                <input
                  ref={pendingInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={(e) => addPendingFiles(e.target.files)}
                />
              </div>
            )}
            {uploadErr && <p className="text-xs text-red-500 mt-1">{uploadErr}</p>}
          </div>
        </div>

        <div className="flex gap-2 pt-2">
          <button
            onClick={handleSaveText}
            disabled={saving}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-[var(--hub-r-ctl)] hub-btn-primary text-sm font-semibold disabled:opacity-50 transition-colors"
          >
            {saving && <Loader2 size={15} className="animate-spin" />}
            {saving && audioPhase === 'uploading'
              ? t('recorder.uploading', 'Enviando áudio…')
              : saving && audioPhase === 'transcribing'
                ? t('recorder.transcribing', 'Transcrevendo…')
                : current
                  ? t('modal.saveChanges', 'Salvar alterações')
                  : t('common:actions.save', 'Salvar')}
          </button>
          <button
            onClick={() => {
              onSaved();
            }}
            className="px-4 py-2.5 rounded-lg border hub-border text-sm hub-tx2 hover:bg-[var(--hub-soft)] transition-colors"
          >
            {current ? t('modal.concluir', 'Concluir') : t('common:actions.cancel', 'Cancelar')}
          </button>
        </div>
      </div>
    </div>,
    document.querySelector('.hub-root') ?? document.body,
  );
}
