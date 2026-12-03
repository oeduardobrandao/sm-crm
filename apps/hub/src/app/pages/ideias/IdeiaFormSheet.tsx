import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ImagePlus, Link2, X } from 'lucide-react';
import {
  BottomSheet,
  Cell,
  FormRow,
  GroupedList,
  PhoneConfirmSheet,
  SegmentedControl,
} from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { AudioPlayer } from '@mesaas/ui/AudioPlayer';
import { AudioRecorder, formatDuration } from '@mesaas/ui/AudioRecorder';
import { MAX_AUDIO_SECONDS } from '@mesaas/ui/audio/validation';
import { useHub } from '../../../HubContext';
import { useIdeiaForm } from '../../../hooks/useIdeiaForm';
import { HUB_AUDIO_VARS } from '../../../lib/audioVars';
import { MAX_IDEIA_IMAGES, ideiaRecorderLabels } from '../../../lib/ideiaView';
import type { HubIdeia } from '../../../types';

type Tipo = 'ideia' | 'solicitacao';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: HubIdeia | null;
}

/**
 * "Nova ideia" / "Editar" (rulings 7 to 10). The form body is keyed by an open counter
 * bumped in the same render that opens the sheet, so every open starts from `editing`
 * (or empty) and never in edit mode against an idea created in an earlier open.
 */
export function IdeiaFormSheet({ open, onOpenChange, editing }: Props) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [session, setSession] = useState(0);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setSession((s) => s + 1);
  }
  return <IdeiaFormBody key={session} open={open} onOpenChange={onOpenChange} editing={editing} />;
}

interface Fields {
  titulo: string;
  descricao: string;
  links: string[];
  tipo: Tipo;
}

function sameFields(a: Fields, b: Fields): boolean {
  return (
    a.titulo === b.titulo &&
    a.descricao === b.descricao &&
    a.tipo === b.tipo &&
    a.links.length === b.links.length &&
    a.links.every((l, i) => l === b.links[i])
  );
}

function IdeiaFormBody({ open, onOpenChange, editing }: Props) {
  const { t } = useTranslation('hubIdeas');
  const { t: ta } = useTranslation('hubApp');
  const { t: tc } = useTranslation('common');
  const { token, bootstrap } = useHub();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const invalidateList = () => qc.invalidateQueries({ queryKey: ['hub-ideias', token] });

  const form = useIdeiaForm({
    token,
    editing,
    audioEnabled: bootstrap.feature_briefing_audio === true,
    onListChanged: invalidateList,
    // The outcome of `save()` toasts and closes (one place, not two).
    onCreated: () => {},
    report: (message) => toast.error(message),
    audioFailed: {
      withText: ta(
        'ideias.audioCreateFailed',
        'Ideia enviada, mas o áudio falhou. Tente de novo na ideia.',
      ),
      noContent: ta(
        'ideias.audioCreateFailedNoContent',
        'Ideia enviada sem conteúdo: o áudio falhou e não há descrição. Grave de novo ou escreva uma descrição na ideia.',
      ),
    },
  });

  useUnsavedWork(open && (form.dirty || form.saving));

  // After a partial save the failed files are already reported inline; only new typing
  // or a change to the pending images counts as unsaved for the close confirm (ruling 8).
  // Before that, the hook's `dirty`.
  const [afterPartial, setAfterPartial] = useState<Fields | null>(null);
  // The pending queue the partial save left behind (the failures), by reference: the hook
  // replaces the array on every pick or removal.
  const [afterPartialFiles, setAfterPartialFiles] = useState<File[] | null>(null);
  const fields: Fields = {
    titulo: form.titulo,
    descricao: form.descricao,
    links: form.links,
    tipo: form.tipo,
  };
  const unsaved = afterPartial
    ? !sameFields(fields, afterPartial) ||
      (afterPartialFiles !== null && form.pendingFiles !== afterPartialFiles)
    : form.dirty;
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // The upload message is set by the hook during the save; toast it once per partial save.
  const [partialSaves, setPartialSaves] = useState(0);
  const toastUploadErr = useRef(false);
  useEffect(() => {
    if (toastUploadErr.current && form.uploadErr) {
      toastUploadErr.current = false;
      toast.error(form.uploadErr);
    }
  }, [form.uploadErr, partialSaves]);

  // After a partial save, `form.current.images` lags (the hook sets it to [] after a create
  // and only refreshes it in edit mode), so count what did upload this open ourselves: the
  // files picked for that save minus the ones still pending (the failures).
  const pickedForSave = useRef(0);
  const [uploadedThisOpen, setUploadedThisOpen] = useState(0);
  useEffect(() => {
    if (partialSaves === 0) return;
    setUploadedThisOpen((n) => n + pickedForSave.current - form.pendingFiles.length);
    setAfterPartialFiles(form.pendingFiles);
    // Only once per partial save, reading the pending queue the save left behind.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partialSaves]);

  function close() {
    if (afterPartial) void invalidateList();
    onOpenChange(false);
  }

  function requestClose() {
    if (form.saving) return;
    if (unsaved) setConfirmDiscard(true);
    else close();
  }

  async function submit() {
    if (form.saving) return;
    const snapshot = fields;
    pickedForSave.current = form.pendingFiles.length;
    const outcome = await form.save();
    if (outcome === 'created') {
      toast.success(ta('ideias.created', 'Ideia enviada.'));
      onOpenChange(false);
    } else if (outcome === 'updated') {
      toast.success(ta('ideias.saved', 'Alterações salvas.'));
      onOpenChange(false);
    } else if (outcome === 'partial') {
      setAfterPartial(snapshot);
      toastUploadErr.current = true;
      setPartialSaves((n) => n + 1);
    }
  }

  const tipo = form.tipo;
  const isEdit = !!(editing || form.current);
  const title = isEdit ? t(`tipo.${tipo}.editar`) : t(`tipo.${tipo}.novo`);
  const savedImages = Math.max(
    form.current?.images.length ?? 0,
    (editing?.images.length ?? 0) + uploadedThisOpen,
  );
  const room = MAX_IDEIA_IMAGES - savedImages - form.pendingFiles.length;

  function pickFiles(files: FileList | null) {
    if (files && files.length > 0 && room > 0) {
      form.addPendingFiles(Array.from(files).slice(0, room));
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (next) onOpenChange(true);
          else requestClose();
        }}
        title={title}
        detents={['large']}
        repushIfStillOpen
        headerLeading={
          <button
            type="button"
            className="phone-text-button"
            disabled={form.saving}
            onClick={requestClose}
          >
            {form.current ? t('modal.concluir', 'Concluir') : tc('actions.cancel', 'Cancelar')}
          </button>
        }
        headerTrailing={
          <button
            type="button"
            className="phone-text-button phone-text-button--strong"
            disabled={form.saving}
            aria-busy={form.saving || undefined}
            onClick={() => void submit()}
          >
            {form.current ? ta('ideias.save', 'Salvar') : ta('ideias.send', 'Enviar')}
          </button>
        }
      >
        <GroupedList
          header={t('modal.tipoLabel', 'Tipo')}
          footer={t(
            'modal.tipoHint',
            'Ideia: sugestão de conteúdo. Solicitação: pedido para a agência executar.',
          )}
        >
          <li className="phone-cell hub-app-ideia-form__tipo">
            <SegmentedControl<Tipo>
              aria-label={t('modal.tipoLabel', 'Tipo')}
              value={tipo}
              onChange={form.setTipo}
              options={[
                { value: 'ideia', label: t('tipoLabel.ideia', 'Ideia') },
                { value: 'solicitacao', label: t('tipoLabel.solicitacao', 'Solicitação') },
              ]}
            />
          </li>
        </GroupedList>

        <GroupedList aria-label={title}>
          <FormRow
            label={t('modal.tituloLabel', 'Título')}
            layout="stacked"
            error={form.errors.titulo}
            input={{
              value: form.titulo,
              onChange: (e) => form.setTitulo(e.target.value),
              placeholder: t(`tipo.${tipo}.tituloPh`),
            }}
          />
          <FormRow
            label={
              form.showAudio
                ? `${t('modal.descricaoLabel', 'Descrição')} ${t('modal.descricaoOrAudioHint', '(ou grave um áudio abaixo)')}`
                : t('modal.descricaoLabel', 'Descrição')
            }
            error={form.errors.descricao}
            textarea={{
              value: form.descricao,
              onChange: (e) => form.setDescricao(e.target.value),
              placeholder: t(`tipo.${tipo}.descricaoPh`),
              rows: 4,
            }}
          />
        </GroupedList>

        {form.showAudio && (
          <GroupedList
            header={`${t('audio.label', 'Áudio')} ${t('audio.orWriteDescriptionAbove', '(ou escreva a descrição acima)')}`}
            footer={t(
              'audio.transcriptAppearsHint',
              'A transcrição aparece na ideia logo depois de enviar.',
            )}
          >
            <li className="phone-cell hub-app-ideia__audio" style={HUB_AUDIO_VARS}>
              {form.pendingAudio && !form.rerecord ? (
                <AudioPlayer
                  src={form.pendingAudio.url}
                  durationSeconds={form.pendingAudio.durationSeconds}
                  label={t('audio.previewLabel', 'Prévia')}
                />
              ) : (
                <AudioRecorder
                  phase={form.audioPhase}
                  onRecorded={async (blob, mime, seconds) => {
                    form.keepRecording(blob, mime, seconds);
                  }}
                  hint={t('audio.recorderHint', 'Até {{duration}}.', {
                    duration: formatDuration(MAX_AUDIO_SECONDS),
                  })}
                  {...ideiaRecorderLabels(t)}
                  sendLabel={t('audio.useThisRecording', 'Usar este áudio')}
                />
              )}
            </li>
            {form.pendingAudio && !form.rerecord && (
              <>
                <Cell
                  label={t('audio.recordAgain', 'Gravar novamente')}
                  onClick={() => form.setRerecord(true)}
                />
                <Cell
                  label={t('recorder.discard', 'Descartar')}
                  destructive
                  onClick={form.discardPendingAudio}
                />
              </>
            )}
          </GroupedList>
        )}

        <GroupedList
          header={`${t('modal.linksLabel', 'Links de referência')} ${t('modal.optional', '(opcional)')}`}
        >
          {form.links.map((link, i) => (
            <FormRow
              key={i}
              label={<Link2 size={16} aria-hidden="true" />}
              input={{
                type: 'url',
                inputMode: 'url',
                autoComplete: 'off',
                value: link,
                onChange: (e) => form.setLink(i, e.target.value),
                placeholder: t('modal.linkPlaceholder', 'https://...'),
                'aria-label': `${t('modal.linksLabel', 'Links de referência')} ${i + 1}`,
              }}
              accessory={
                form.links.length > 1 ? (
                  <button
                    type="button"
                    className="phone-text-button"
                    aria-label={t('modal.removeLink', 'Remover link')}
                    onClick={() => form.removeLink(i)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                ) : undefined
              }
            />
          ))}
          <Cell label={ta('ideias.addLink', 'Adicionar link')} onClick={form.addLink} />
        </GroupedList>

        <GroupedList
          header={`${t('modal.imagesLabel', 'Imagens')} ${t('modal.upToTen', '(até 10)')}`}
          footer={
            form.uploadErr ? (
              <span role="alert" className="hub-app-ideia__error">
                {form.uploadErr}
              </span>
            ) : undefined
          }
        >
          {form.pendingFiles.length > 0 && (
            <li className="phone-cell">
              <div className="hub-app-ideia__grid">
                {form.pendingFiles.map((file, i) => (
                  <div key={`${file.name}-${i}`} className="hub-app-ideia__thumb">
                    <img src={form.pendingPreviews[i]} alt="" width={96} height={96} />
                    <button
                      type="button"
                      className="hub-app-ideia__thumb-remove"
                      aria-label={t('images.removeImage', 'Remover imagem')}
                      onClick={() => form.removePendingFile(i)}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </li>
          )}
          {room > 0 && (
            <Cell
              label={t('images.addImage', 'Adicionar imagem')}
              icon={<ImagePlus size={18} />}
              onClick={() => fileInputRef.current?.click()}
            />
          )}
        </GroupedList>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => pickFiles(e.target.files)}
        />
      </BottomSheet>
      <PhoneConfirmSheet
        open={confirmDiscard}
        title={ta('ideias.discardTitle', 'Descartar o que você escreveu?')}
        actions={[
          {
            label: ta('ideias.discardConfirm', 'Descartar'),
            destructive: true,
            onSelect: () => {
              setConfirmDiscard(false);
              close();
            },
          },
        ]}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
