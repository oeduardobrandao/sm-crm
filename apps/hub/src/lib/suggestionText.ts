import type { TFunction } from 'i18next';
import type { SaveErrorKind } from '../hooks/useEditSuggestion';

/** Rejected-suggestion warning copy, for the panel's info line and the reading view's nudge. */
export function rejectedSuggestionWarningText(t: TFunction<'hubPosts'>): string {
  return t(
    'shared.rejectedSuggestionWarning',
    '⚠️ Sua sugestão anterior foi rejeitada pela equipe. Edite novamente para enviar uma nova.',
  );
}

/** The failure line of a save, by the reason the server gave (see SaveErrorKind). */
export function saveErrorText(
  t: TFunction<'hubPosts'>,
  error: SaveErrorKind | null,
  tiktokMax: number | null,
  lang: string,
): string {
  if (error === 'target_gone')
    return t('shared.saveErrorTargetGone', 'Esse destino foi removido do post.');
  if (error === 'retry')
    return t('shared.saveErrorRetry', 'Não deu para salvar agora. Tente de novo.');
  if (error === 'caption_too_long')
    return tiktokMax !== null
      ? t(
          'shared.saveErrorCaptionTooLong',
          'A legenda do TikTok passou do limite de {{max}} caracteres.',
          { max: tiktokMax.toLocaleString(lang) },
        )
      : t(
          'shared.saveErrorCaptionTooLongNoMax',
          'A legenda do TikTok passou do limite de caracteres.',
        );
  return t('shared.saveFailedRetry', 'Não foi possível salvar. Tente novamente.');
}
