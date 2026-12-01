import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { BottomActionBar, Cell, FormRow, GroupedList } from '@mesaas/ios-kit';
import type { PlatformId } from '@mesaas/platforms';
import type { HubPost } from '../../../types';
import type { useEditSuggestion } from '../../../hooks/useEditSuggestion';
import type { SuggestionDraft } from '../../../hooks/useSuggestionDraft';
import { useReadOnly } from '../../../shell/useReadOnly';
import { resolvePostTargets, type EditCaptionGroup } from '../../../lib/postView';
import { rejectedSuggestionWarningText, saveErrorText } from '../../../lib/suggestionText';
import { RichTextContent } from '../../../components/RichTextContent';
import { TextDiff } from '../../../components/TextDiff';
import { usePlatformNames } from '../../../components/posts/PlatformCaptions';
import {
  hasFormatOnlyChange,
  suggestionDiffBlocks,
  type SuggestionDiffBlock,
} from '../../../components/posts/SuggestionDiff';

type EditSuggestion = ReturnType<typeof useEditSuggestion>;

interface Props {
  post: HubPost;
  edit: EditSuggestion;
  /** Owned by PostBody (Task 10), so the draft survives leaving and re-entering the editor. */
  draft: SuggestionDraft;
}

/**
 * "Sugerir edição" in the app (ruling 6): the post's text body and captions as kit form rows,
 * Salvar edição in a bottom bar, and the saved suggestion as a diff against the original.
 * Renders no chrome: PostBody sets the title, back and tab bar. Staff, and posts no longer
 * pending, see the diff only.
 */
export function SuggestionEditor({ post, edit, draft }: Props) {
  const { t, i18n } = useTranslation('hubPosts');
  const readOnly = useReadOnly();
  const lang = i18n.language || 'pt-BR';
  const editable = !readOnly && edit.isEditable;

  const platformNames = usePlatformNames();
  const listFormat = new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' });
  const fieldLabel = (p: PlatformId) =>
    p === 'instagram'
      ? t('captions.fieldLabel.instagram', 'Legenda do Instagram')
      : p === 'tiktok'
        ? t('captions.fieldLabel.tiktok', 'Legenda do TikTok')
        : t('captions.fieldLabel.geral', 'Legenda Geral');
  const withArticle = (p: PlatformId) =>
    p === 'instagram'
      ? t('captions.withArticle.instagram', 'o Instagram')
      : p === 'tiktok'
        ? t('captions.withArticle.tiktok', 'o TikTok')
        : t('captions.withArticle.geral', 'o destino Geral');

  function groupRow(group: EditCaptionGroup) {
    const value = draft.groupValue(group);
    const label =
      group.platforms.length === 1
        ? fieldLabel(group.platforms[0])
        : t('captions.groupFieldLabel', 'Legenda de {{names}}', {
            names: platformNames(group.platforms),
          });
    const max = group.platforms.includes('tiktok') ? draft.tiktokMax : null;
    const counter =
      max !== null ? (
        <span
          className={`hub-app-suggestion__counter${
            value.length > max ? ' hub-app-suggestion__counter--over' : ''
          }`}
        >
          {value.length.toLocaleString(lang)} / {max.toLocaleString(lang)}
        </span>
      ) : undefined;
    const helper =
      group.platforms.length > 1
        ? t('captions.appliesTo', 'Esta mudança vale para {{names}}.', {
            names: listFormat.format(group.platforms.map(withArticle)),
          })
        : undefined;
    return (
      <FormRow
        key={group.platforms[0]}
        label={label}
        accessory={counter}
        helper={helper}
        className="hub-app-suggestion__field"
        textarea={{
          value,
          rows: 5,
          onChange: (e: ChangeEvent<HTMLTextAreaElement>) =>
            draft.setGroupValue(group, e.target.value),
        }}
      />
    );
  }

  const fields = editable ? (
    <>
      {draft.isText && (
        <GroupedList aria-label={t('shared.contentAriaLabel', 'Conteúdo do post')}>
          {draft.body.conteudo ? (
            <li className="hub-app-suggestion__field">
              <RichTextContent
                key={draft.body.version}
                content={draft.body.conteudo}
                editable
                onUpdate={(json, plain) => draft.setBody(json, plain)}
                fallbackText={post.conteudo_plain}
              />
            </li>
          ) : (
            <FormRow
              label={t('shared.contentAriaLabel', 'Conteúdo do post')}
              className="hub-app-suggestion__field"
              textarea={{
                value: draft.body.plain,
                rows: 6,
                onChange: (e: ChangeEvent<HTMLTextAreaElement>) =>
                  draft.setBody(null, e.target.value),
              }}
            />
          )}
        </GroupedList>
      )}
      {draft.groupMode && draft.captionGroups.length > 0 && (
        <GroupedList header={draft.isText ? t('textCard.captionLabel', 'Legenda') : undefined}>
          {draft.captionGroups.map(groupRow)}
        </GroupedList>
      )}
      {!draft.groupMode && draft.showCaptionField && (
        <GroupedList>
          <FormRow
            label={
              draft.isText
                ? t('textCard.instagramCaptionLabel', 'Legenda do Instagram')
                : t('instagramCard.captionAriaLabel', 'Legenda do post')
            }
            className="hub-app-suggestion__field"
            textarea={{
              value: draft.caption,
              rows: 5,
              onChange: (e: ChangeEvent<HTMLTextAreaElement>) => draft.setCaption(e.target.value),
            }}
          />
        </GroupedList>
      )}
      <p className="hub-app-suggestion__note">
        {edit.wasRejected
          ? rejectedSuggestionWarningText(t)
          : t(
              'shared.suggestionInfoNote',
              'ℹ️ Suas edições serão enviadas como sugestão para a equipe revisar',
            )}
      </p>
      {edit.saveState === 'saved' && (
        <p className="hub-app-suggestion__note" role="status">
          {t('shared.suggestionSaved', 'Sugestão salva')}
        </p>
      )}
      {draft.showFailure && (
        <>
          <p role="alert" className="hub-app-approval__error">
            {saveErrorText(t, edit.saveError, draft.tiktokMax, lang)}
          </p>
          <GroupedList
            aria-label={t('shared.saveFailedRetry', 'Não foi possível salvar. Tente novamente.')}
          >
            {/* A failure remembered from an earlier visit leaves nothing staged here, and
                resubmitting the baseline would create a no-op pending suggestion. */}
            {draft.contentDirty && (
              <Cell label={t('shared.retrySave', 'Tentar novamente')} onClick={draft.submit} />
            )}
            <Cell
              label={t('shared.discardFailedEdit', 'Descartar edição')}
              destructive
              onClick={draft.discardFailed}
            />
          </GroupedList>
        </>
      )}
    </>
  ) : null;

  return (
    <div className="hub-app-suggestion">
      {editable && edit.hasPendingSuggestion && (
        <p className="hub-app-suggestion__note">
          {t(
            'shared.editingSuggestionNote',
            'Você está editando a sugestão que já enviou. As alterações anteriores continuam valendo.',
          )}
        </p>
      )}
      {fields}
      {edit.suggestion && <SuggestionDiffGroups post={post} edit={edit} />}
      {editable && draft.contentDirty && (
        <p className="hub-app-suggestion__note">
          {t('hubApp:post.suggestionUnsavedDiff', 'As alterações aparecem aqui depois de salvar.')}
        </p>
      )}
      {editable && (
        <BottomActionBar>
          <button
            type="button"
            className="hub-app-post__btn hub-app-post__btn--primary"
            disabled={draft.saveDisabled}
            onClick={draft.submit}
          >
            {draft.saving
              ? t('shared.saving', 'Salvando...')
              : t('shared.salvarEdicao', 'Salvar edição')}
          </button>
        </BottomActionBar>
      )}
    </div>
  );
}

/** The saved suggestion against the live post: one group per changed field, as SuggestionDiff. */
function SuggestionDiffGroups({ post, edit }: { post: HubPost; edit: EditSuggestion }) {
  const { t } = useTranslation('hubPosts');
  const suggestion = edit.suggestion;
  if (!suggestion) return null;
  const blocks = suggestionDiffBlocks(post, suggestion);
  const targets = resolvePostTargets(post);
  const multiDestination = targets !== null && targets.some((p) => p !== 'instagram');
  const label = (field: SuggestionDiffBlock['field']) => {
    if (field === 'text') return t('shared.suggestionDiffTextLabel', 'Texto do post');
    if (field === 'tiktok') return t('captions.fieldLabel.tiktok', 'Legenda do TikTok');
    if (field === 'geral') return t('captions.fieldLabel.geral', 'Legenda Geral');
    return multiDestination
      ? t('captions.fieldLabel.instagram', 'Legenda do Instagram')
      : t('shared.suggestionDiffCaptionLabel', 'Legenda');
  };
  const formatOnly = hasFormatOnlyChange(post, suggestion, blocks);
  return (
    <div className="hub-app-suggestion__diff">
      {blocks.map((b) => (
        <GroupedList key={b.field} header={label(b.field)}>
          <li className="phone-cell">
            <TextDiff before={b.before} after={b.after} />
          </li>
        </GroupedList>
      ))}
      {formatOnly && (
        <p className="hub-app-suggestion__note">
          {t('shared.suggestionFormatOnlyDiff', 'Alterações somente de formatação ou imagens.')}
        </p>
      )}
      {blocks.length === 0 && !formatOnly && (
        <p className="hub-app-suggestion__note">
          {t('shared.suggestionNoTextDiff', 'Sem diferenças de texto em relação ao original.')}
        </p>
      )}
    </div>
  );
}
