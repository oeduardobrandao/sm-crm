import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2, Save, X } from 'lucide-react';
import type { PlatformId } from '@mesaas/platforms';
import type { CorrectionReason, HubPost, SuggestionField } from '../../types';
import type { useEditSuggestion } from '../../hooks/useEditSuggestion';
import type { PostReferencesState } from '../../hooks/usePostReferences';
import { useSuggestionDraft } from '../../hooks/useSuggestionDraft';
import type { ReferenceItem } from '../../types/postReferences';
import { ReferencePicker } from './references/ReferencePicker';
import { useReadOnly } from '../../shell/useReadOnly';
import { ReferenceOpen, ReferenceThumb } from './references/ReferenceTiles';
import { referenceErrorMessage } from './references/referenceErrors';
import { referenceTitle } from './references/referenceFormat';
import { changedSuggestionFields, type EditCaptionGroup } from '../../lib/postView';
import { rejectedSuggestionWarningText, saveErrorText } from '../../lib/suggestionText';
import { RichTextContent } from '../RichTextContent';
import { CorrectionReasonChips } from '../CorrectionReasonChips';
import { CaptionTabPanel, CaptionTabs, usePlatformNames } from './PlatformCaptions';

export type EditSuggestion = ReturnType<typeof useEditSuggestion>;

export type SuggestionView = 'diff' | 'suggestion' | 'original';

interface SuggestionPendingNoticeProps {
  /** The pending suggestion's `changed_fields`; only read when `onViewChange` is given. */
  changedFields?: string[];
  /** The post has a destination besides Instagram: name the Instagram caption explicitly. */
  multiDestination?: boolean;
  view?: SuggestionView;
  /** Reading view only: says which version is on screen and lets the client switch. */
  onViewChange?: (view: SuggestionView) => void;
}

/**
 * "Sugestão enviada para revisão", shown above the reading view while a suggestion is
 * pending (the panel itself stays editable through Editar sugestão). It explains the
 * disabled Aprovar, says which version the body below shows and offers an Alterações /
 * Sua sugestão / Original toggle, Alterações (the diff) being the default.
 */
export function SuggestionPendingNotice({
  changedFields = [],
  multiDestination = false,
  view = 'diff',
  onViewChange,
}: SuggestionPendingNoticeProps = {}) {
  const { t, i18n } = useTranslation('hubPosts');
  const phrase = (field: SuggestionField) => {
    if (field === 'texto') return t('shared.suggestionFieldPhrase.texto', 'no texto');
    if (field === 'legenda_tiktok')
      return t('shared.suggestionFieldPhrase.legendaTiktok', 'na legenda do TikTok');
    if (field === 'legenda_geral')
      return t('shared.suggestionFieldPhrase.legendaGeral', 'na legenda Geral');
    return multiDestination
      ? t('shared.suggestionFieldPhrase.legendaInstagram', 'na legenda do Instagram')
      : t('shared.suggestionFieldPhrase.legenda', 'na legenda');
  };
  const fields = changedSuggestionFields(changedFields);
  const fieldList = new Intl.ListFormat(i18n.language || 'pt-BR', {
    style: 'long',
    type: 'conjunction',
  }).format(fields.map(phrase));
  const detail =
    view === 'diff'
      ? t(
          'shared.suggestionShowingDiff',
          'Em vermelho o que você removeu, em verde o que acrescentou.',
        )
      : view === 'original'
        ? t(
            'shared.suggestionShowingOriginal',
            'Você está vendo a versão original, sem as suas alterações.',
          )
        : fields.length > 0
          ? t(
              'shared.suggestionShowingFields',
              'Abaixo está a versão que você sugeriu, com mudanças {{fields}}.',
              { fields: fieldList },
            )
          : t('shared.suggestionShowing', 'Abaixo está a versão que você sugeriu.');
  const option = (key: SuggestionView, label: string) => (
    <button
      type="button"
      aria-pressed={view === key}
      onClick={() => onViewChange?.(key)}
      className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
        view === key
          ? 'bg-amber-800 text-white dark:bg-amber-300 dark:text-amber-950'
          : 'text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="rounded-lg px-4 py-3 text-[13px] bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 ring-1 ring-amber-200/60 dark:ring-amber-800/40 text-center">
      <p className="font-medium">
        {t('shared.suggestionPendingReviewFull', 'Sugestão enviada para revisão da equipe')}
      </p>
      {onViewChange && (
        <>
          <p className="mt-1 text-[12px]" aria-live="polite">
            {detail}
          </p>
          <div
            role="group"
            aria-label={t('shared.suggestionCompareLabel', 'Comparar versões')}
            className="mt-2 inline-flex gap-0.5 rounded-full p-0.5 ring-1 ring-amber-200 dark:ring-amber-800/60 bg-white/60 dark:bg-black/20"
          >
            {option('diff', t('shared.suggestionViewDiff', 'Alterações'))}
            {option('suggestion', t('shared.suggestionViewMine', 'Sua sugestão'))}
            {option('original', t('shared.suggestionViewOriginal', 'Original'))}
          </div>
        </>
      )}
    </div>
  );
}

export { rejectedSuggestionWarningText };

/** Low-noise nudge shown in the reading view to open Corrigir and retry. */
export function RejectedSuggestionNotice() {
  const { t } = useTranslation('hubPosts');
  return (
    <p className="mb-3 rounded-lg px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 ring-1 ring-amber-200/60 dark:ring-amber-800/40">
      {rejectedSuggestionWarningText(t)}
    </p>
  );
}

interface CorrectionPanelProps {
  post: HubPost;
  edit: EditSuggestion;
  submitting: boolean;
  /** `referenceIds` is passed only when references are staged (so old call shapes still hold). */
  onSubmitCorrection: (
    comentario: string,
    motivo: CorrectionReason | null,
    referenceIds?: number[],
  ) => void;
  /** True whenever something unsent exists: staged content differs, comentário typed or motivo chosen. */
  onDirtyChange: (dirty: boolean) => void;
  /** True while the staged text/caption differs from the baseline (comentário and motivo excluded). */
  onContentDirtyChange?: (dirty: boolean) => void;
  /** Called after a successful save when nothing else (comentário/motivo) is unsent. */
  onSavedClean?: () => void;
  /**
   * Where Salvar edição renders. Omitted: inline at the end of the edit section. Given: the
   * button is portalled into this element (the dialog's action footer, in place of Aprovar),
   * and renders nothing while the host has not mounted the slot yet (`null`).
   */
  saveSlot?: HTMLElement | null;
  /** The post's references (usePostReferences, called once by the dialog). Absent: no attach. */
  references?: PostReferencesState;
  onOpenReference?: (item: ReferenceItem) => void;
  /** Sheet or link form open, so the dialog pauses its arrow keys and close path. */
  onOverlayChange?: (open: boolean) => void;
}

/**
 * The staged-edit + correction-request flow (spec 2026-09-17), once, for every
 * post kind. Section 1 edits the text/caption and saves it as a suggestion;
 * section 2 sends the correction request. Both are optional and independent.
 * Remounted by the dialog per post (key={post.id}), so all state starts clean.
 */
export function CorrectionPanel(props: CorrectionPanelProps) {
  // Team member viewing the Hub: no edit or correction composer at all (the dialog does not
  // open it either; this keeps the component itself honest).
  const readOnly = useReadOnly();
  if (readOnly) return null;
  return <CorrectionPanelBody {...props} />;
}

function CorrectionPanelBody({
  post,
  edit,
  submitting,
  onSubmitCorrection,
  onDirtyChange,
  onContentDirtyChange,
  onSavedClean,
  saveSlot,
  references,
  onOpenReference,
  onOverlayChange,
}: CorrectionPanelProps) {
  const { t, i18n } = useTranslation('hubPosts');
  const listFormat = new Intl.ListFormat(i18n.language || 'pt-BR', {
    style: 'long',
    type: 'conjunction',
  });
  const fieldLabel = (p: PlatformId) =>
    p === 'instagram'
      ? t('captions.fieldLabel.instagram', 'Legenda do Instagram')
      : p === 'tiktok'
        ? t('captions.fieldLabel.tiktok', 'Legenda do TikTok')
        : t('captions.fieldLabel.geral', 'Legenda Geral');
  const platformNames = usePlatformNames();
  const platformList = (platforms: PlatformId[]) =>
    t('captions.groupFieldLabel', 'Legenda de {{names}}', { names: platformNames(platforms) });
  const withArticle = (p: PlatformId) =>
    p === 'instagram'
      ? t('captions.withArticle.instagram', 'o Instagram')
      : p === 'tiktok'
        ? t('captions.withArticle.tiktok', 'o TikTok')
        : t('captions.withArticle.geral', 'o destino Geral');
  const platformListWithArticles = (platforms: PlatformId[]) =>
    listFormat.format(platforms.map(withArticle));
  const { hasPendingSuggestion, wasRejected, saveState, approvalBlocked, dirty, saveError } = edit;
  const tabsPanelId = useId();
  const [comentario, setComentario] = useState('');
  const [motivo, setMotivo] = useState<CorrectionReason | null>(null);
  // Ids of references added from this composer and still meant for this correction.
  const [stagedIds, setStagedIds] = useState<number[]>([]);
  const waitHintId = useId();

  // The staged text/caption edit (seed bases, touched fields, frozen groups, refetch resyncs,
  // the save and its failure): see useSuggestionDraft.
  const draft = useSuggestionDraft({
    post,
    edit,
    otherUnsent: comentario.trim() !== '' || motivo !== null,
    onSavedClean,
  });
  const {
    isText,
    groupMode,
    showCaptionField,
    captionGroups,
    groupDirty: groupsDirty,
    activeGroup: activeIdx,
    setActiveGroup,
    contentDirty,
    saving,
    showFailure,
    saveDisabled,
    tiktokMax,
    submit: submitStaged,
    discardFailed: discardFailedEdit,
  } = draft;

  // Staged references that still exist: one removed in the Referências tab drops out here too
  // (a failed upload never gets staged).
  const stagedItems: ReferenceItem[] = references
    ? stagedIds.flatMap((id) => references.items.filter((item) => item.id === id))
    : [];
  // Only uploads started here belong to this correction; tab uploads still block sending.
  const composerUploads = references
    ? references.uploads.filter((entry) => entry.source === 'composer')
    : [];
  const uploadsInFlight = references?.uploadsInFlight ?? false;
  const panelDirty =
    contentDirty || comentario.trim() !== '' || motivo !== null || stagedItems.length > 0;

  function sendCorrection() {
    const ids = stagedItems.map((item) => item.id);
    if (ids.length > 0) onSubmitCorrection(comentario.trim(), motivo, ids);
    else onSubmitCorrection(comentario.trim(), motivo);
  }

  useEffect(() => {
    onDirtyChange(panelDirty);
  }, [panelDirty, onDirtyChange]);
  useEffect(() => {
    onContentDirtyChange?.(contentDirty);
  }, [contentDirty, onContentDirtyChange]);
  // The panel can unmount without going through the host's own close path (the post stops
  // being pending on a refetch); without this the host would keep a stale "unsent" flag.
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const onContentDirtyChangeRef = useRef(onContentDirtyChange);
  onContentDirtyChangeRef.current = onContentDirtyChange;
  useEffect(
    () => () => {
      onDirtyChangeRef.current(false);
      onContentDirtyChangeRef.current?.(false);
    },
    [],
  );

  const saveLabel = saving
    ? t('shared.saving', 'Salvando...')
    : t('shared.salvarEdicao', 'Salvar edição');
  const saveButton =
    saveSlot === undefined ? (
      <button
        type="button"
        onClick={submitStaged}
        disabled={saveDisabled}
        className="hub-btn-primary rounded-[4px] py-2 px-3 text-[12px] font-semibold disabled:opacity-50 transition-colors"
      >
        {saveLabel}
      </button>
    ) : saveSlot ? (
      createPortal(
        <button
          type="button"
          onClick={submitStaged}
          disabled={saveDisabled}
          className="flex-1 flex items-center justify-center gap-1.5 hub-btn-primary rounded-[4px] py-2.5 min-h-[44px] text-[13px] font-semibold disabled:opacity-50"
        >
          <Save size={15} aria-hidden="true" /> {saveLabel}
        </button>,
        saveSlot,
      )
    ) : null;

  // One caption group's field: its textarea, the TikTok counter and, when the text goes to
  // several destinations, a note saying so. `labelled`: a lone field names its destination.
  function renderGroupField(group: EditCaptionGroup, labelled: boolean) {
    const value = draft.groupValue(group);
    const label =
      group.platforms.length === 1 ? fieldLabel(group.platforms[0]) : platformList(group.platforms);
    const max = group.platforms.includes('tiktok') ? tiktokMax : null;
    return (
      <div className="space-y-1.5">
        {labelled && group.platforms.length === 1 && (
          <p className="text-[12px] hub-tx3 font-medium">{label}</p>
        )}
        <textarea
          aria-label={label}
          value={value}
          onChange={(e) => draft.setGroupValue(group, e.target.value)}
          className="hub-focus-accent w-full text-[13px] hub-tx2 leading-relaxed border border-dashed hub-border-strong rounded-lg px-3 py-2 resize-none min-h-[120px] hub-bg-card focus:outline-none focus:border-solid"
        />
        {(max !== null || group.platforms.length > 1) && (
          <div className="flex items-start justify-between gap-3">
            <p className="text-[12px] hub-tx3">
              {group.platforms.length > 1 &&
                t('captions.appliesTo', 'Esta mudança vale para {{names}}.', {
                  names: platformListWithArticles(group.platforms),
                })}
            </p>
            {max !== null && (
              <p
                className={`shrink-0 text-[12px] tabular-nums ${
                  value.length > max ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'hub-tx3'
                }`}
              >
                {value.length.toLocaleString(i18n.language || 'pt-BR')} /{' '}
                {max.toLocaleString(i18n.language || 'pt-BR')}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  const reasons: CorrectionReason[] = isText
    ? ['texto', 'legenda', 'outro']
    : ['midia', 'texto', 'legenda', 'outro'];

  return (
    <div className="space-y-3">
      {saveSlot !== undefined && saveButton}
      <section className="rounded-xl border hub-border hub-bg-soft p-3 space-y-2">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] hub-tx3">
          {isText ? t('posts.editText', 'Editar texto') : t('posts.editCaption', 'Editar legenda')}
        </p>
        {hasPendingSuggestion && (
          <p className="text-[12px] text-amber-800 dark:text-amber-300">
            {t(
              'shared.editingSuggestionNote',
              'Você está editando a sugestão que já enviou. As alterações anteriores continuam valendo.',
            )}
          </p>
        )}
        {isText && draft.body.conteudo && (
          <RichTextContent
            key={draft.body.version}
            content={draft.body.conteudo}
            className="text-[13px] hub-tx2 leading-relaxed rounded-lg border border-dashed hub-border-strong px-3 py-2 hub-bg-card"
            editable
            onUpdate={(json, plain) => draft.setBody(json, plain)}
            fallbackText={post.conteudo_plain}
          />
        )}
        {isText && !draft.body.conteudo && (
          <textarea
            aria-label={t('shared.contentAriaLabel', 'Conteúdo do post')}
            value={draft.body.plain}
            onChange={(e) => draft.setBody(null, e.target.value)}
            className="hub-focus-accent w-full text-[13px] hub-tx2 leading-relaxed border border-dashed hub-border-strong rounded-lg px-3 py-2 resize-none min-h-[100px] hub-bg-card focus:outline-none focus:border-solid"
          />
        )}
        {groupMode && captionGroups.length > 0 && (
          <div className="space-y-2">
            {isText && (
              <p className="text-[12px] hub-tx3 font-medium">
                {t('textCard.captionLabel', 'Legenda')}
              </p>
            )}
            {captionGroups.length > 1 ? (
              <>
                <CaptionTabs
                  groups={captionGroups}
                  active={activeIdx}
                  onChange={setActiveGroup}
                  dirty={groupsDirty}
                  panelId={tabsPanelId}
                />
                <CaptionTabPanel panelId={tabsPanelId} active={activeIdx}>
                  {renderGroupField(captionGroups[activeIdx], false)}
                </CaptionTabPanel>
              </>
            ) : (
              renderGroupField(captionGroups[0], true)
            )}
          </div>
        )}
        {!groupMode && showCaptionField && (
          <>
            {isText && (
              <p className="text-[12px] hub-tx3 font-medium">
                {t('textCard.instagramCaptionLabel', 'Legenda do Instagram')}
              </p>
            )}
            <textarea
              aria-label={t('instagramCard.captionAriaLabel', 'Legenda do post')}
              value={draft.caption}
              onChange={(e) => draft.setCaption(e.target.value)}
              className="hub-focus-accent w-full text-[13px] hub-tx2 leading-relaxed border border-dashed hub-border-strong rounded-lg px-3 py-2 resize-none min-h-[72px] hub-bg-card focus:outline-none focus:border-solid"
            />
          </>
        )}
        <p
          className={`text-[12px] ${wasRejected ? 'text-amber-800 dark:text-amber-300' : 'hub-tx3'}`}
        >
          {wasRejected
            ? rejectedSuggestionWarningText(t)
            : t(
                'shared.suggestionInfoNote',
                'ℹ️ Suas edições serão enviadas como sugestão para a equipe revisar',
              )}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {saveState === 'saving' && (
            <span className="text-[12px] hub-tx3">
              {t('shared.savingSuggestion', 'Salvando sugestão...')}
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-[12px] text-emerald-600 dark:text-emerald-400 font-medium">
              {t('shared.suggestionSaved', 'Sugestão salva')}
            </span>
          )}
          {showFailure && (
            <>
              <span role="alert" className="text-[12px] text-rose-600 dark:text-rose-400">
                {saveErrorText(t, saveError, tiktokMax, i18n.language || 'pt-BR')}
              </span>
              {/* A failure remembered from an earlier mount leaves nothing staged here, and
                  resubmitting the baseline would create a no-op pending suggestion. */}
              {contentDirty && (
                <button
                  type="button"
                  onClick={submitStaged}
                  className="hub-btn-secondary rounded-[4px] py-2 px-3 text-[12px] font-semibold transition-colors"
                >
                  {t('shared.retrySave', 'Tentar novamente')}
                </button>
              )}
              <button
                type="button"
                onClick={discardFailedEdit}
                className="hub-btn-secondary rounded-[4px] py-2 px-3 text-[12px] font-semibold transition-colors"
              >
                {t('shared.discardFailedEdit', 'Descartar edição')}
              </button>
            </>
          )}
          {saveSlot === undefined && saveButton}
        </div>
      </section>

      <section className="rounded-xl border hub-border hub-bg-soft p-3 space-y-2">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] hub-tx3">
          {t('posts.requestCorrection', 'Solicitar correção')}
        </p>
        {hasPendingSuggestion && (
          <p className="text-[12px] hub-tx3">
            {t(
              'shared.correctionBlockedBySuggestion',
              'Para pedir correção, aguarde a equipe revisar sua sugestão.',
            )}
          </p>
        )}
        <CorrectionReasonChips
          value={motivo}
          onChange={setMotivo}
          disabled={submitting || approvalBlocked}
          reasons={reasons}
        />
        <textarea
          aria-label={t('shared.commentPlaceholder', 'Descreva o que precisa mudar')}
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          placeholder={t('shared.commentPlaceholder', 'Descreva o que precisa mudar')}
          className="hub-focus-accent w-full rounded-lg border hub-border px-3 py-2.5 text-[13px] resize-none min-h-[70px] hub-bg-card hub-txt placeholder:text-[var(--hub-tx3)] focus:outline-none focus:border-[var(--hub-bd2)] transition-all"
        />
        {references && (references.canAdd || stagedItems.length > 0) && (
          <div className="space-y-2">
            {(stagedItems.length > 0 || composerUploads.length > 0) && (
              <ul
                aria-label={t('references.composer.staged', 'Referências desta correção')}
                className="flex flex-wrap gap-1.5"
              >
                {stagedItems.map((item) => {
                  const name = referenceTitle(item);
                  return (
                    <li
                      key={item.id}
                      className="inline-flex items-center gap-1.5 max-w-full rounded-full border hub-border hub-bg-card py-1 pl-1 pr-1.5"
                    >
                      <ReferenceOpen
                        item={item}
                        onOpen={onOpenReference}
                        label={t('references.open', 'Abrir {{name}}', { name })}
                        className="inline-flex items-center gap-1.5 min-w-0 rounded-full"
                      >
                        <ReferenceThumb item={item} size={24} />
                        <span className="truncate max-w-[160px] text-[12px] hub-txt">{name}</span>
                      </ReferenceOpen>
                      <button
                        type="button"
                        onClick={() => setStagedIds((ids) => ids.filter((id) => id !== item.id))}
                        aria-label={t('references.composer.unstage', 'Tirar {{name}} da correção', {
                          name,
                        })}
                        className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center hub-tx3 hover:bg-[var(--hub-soft)]"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
                {composerUploads.map((entry) =>
                  entry.status === 'uploading' ? (
                    <li
                      key={entry.localId}
                      className="inline-flex items-center gap-1.5 rounded-full border hub-border px-2.5 py-1 text-[12px] hub-tx3"
                    >
                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                      <span className="truncate max-w-[160px]">{entry.name}</span>
                    </li>
                  ) : (
                    <li
                      key={entry.localId}
                      role="alert"
                      className="w-full text-[12px] text-rose-700 dark:text-rose-300"
                    >
                      {entry.name}:{' '}
                      {referenceErrorMessage(entry.error ?? 'internal', t, {
                        fileKind: entry.fileKind,
                        sizeBytes: entry.total,
                      })}
                    </li>
                  ),
                )}
              </ul>
            )}
            {references.canAdd && (
              <ReferencePicker
                refs={references}
                variant="composer"
                disabled={submitting || approvalBlocked}
                onAdded={(item) =>
                  setStagedIds((ids) => (ids.includes(item.id) ? ids : [...ids, item.id]))
                }
                onOverlayChange={onOverlayChange}
              />
            )}
            <p className="text-[12px] hub-tx3">
              {t(
                'references.composer.helper',
                'As referências anexadas também ficam na aba Referências deste post.',
              )}
            </p>
          </div>
        )}
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={sendCorrection}
            disabled={submitting || approvalBlocked || dirty || contentDirty || uploadsInFlight}
            aria-describedby={uploadsInFlight ? waitHintId : undefined}
            className="flex items-center gap-1.5 hub-btn-secondary rounded-[4px] py-2 px-3 text-[12px] font-semibold disabled:opacity-50 transition-colors"
          >
            <AlertCircle size={14} /> {t('shared.enviarCorrecao', 'Enviar correção')}
          </button>
          {uploadsInFlight && (
            <p id={waitHintId} className="text-[12px] hub-tx3">
              {t('references.waitUpload', 'Aguarde o envio terminar')}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
