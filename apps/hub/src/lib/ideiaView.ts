import type { AudioRecorderLabels } from '@mesaas/ui/AudioRecorder';
import type { HubIdeia, IdeiaReaction } from '../types';

/** Pure Ideias rules shared by the web page and the app screens (no React, no api.ts). */

export const MAX_IDEIA_IMAGES = 10;

export const IDEIA_STATUS_LABEL: Record<HubIdeia['status'], string> = {
  nova: 'Nova',
  em_analise: 'Em análise',
  aprovada: 'Aprovada',
  descartada: 'Descartada',
  convertida: 'Em andamento',
  concluida: 'Concluída',
};

export const IDEIA_AUDIO_STATUS_LABEL: Record<'pending' | 'done' | 'failed', string> = {
  pending: 'Transcrição pendente',
  done: 'Transcrito',
  failed: 'Falha na transcrição',
};

/** The client can still edit or delete its own idea: new, untouched by the agency. */
export function isIdeiaMutable(ideia: HubIdeia): boolean {
  return (
    ideia.origem === 'cliente' &&
    ideia.status === 'nova' &&
    ideia.comentario_agencia === null &&
    ideia.ideia_reactions.length === 0
  );
}

/** Images and audio are managed on any of the client's own ideas (not lock-gated), never by staff. */
export function canManageIdeiaMedia(ideia: HubIdeia, readOnly: boolean): boolean {
  return ideia.origem === 'cliente' && !readOnly;
}

/** Reactions grouped by emoji, in first-seen order, with the reacting names. */
export function groupIdeiaReactions(
  reactions: IdeiaReaction[],
): { emoji: string; names: string[] }[] {
  const map = new Map<string, string[]>();
  for (const r of reactions) {
    const names = map.get(r.emoji) ?? [];
    names.push(r.membros.nome);
    map.set(r.emoji, names);
  }
  return [...map.entries()].map(([emoji, names]) => ({ emoji, names }));
}

/** Builds the shared AudioRecorder's label overrides from a `hubIdeas` `t`. */
export function ideiaRecorderLabels(
  t: (key: string, fallback: string, opts?: Record<string, unknown>) => string,
): { sendLabel: string; labels: AudioRecorderLabels } {
  return {
    sendLabel: t('recorder.send', 'Enviar'),
    labels: {
      record: t('recorder.record', 'Gravar áudio'),
      uploading: t('recorder.uploading', 'Enviando áudio…'),
      transcribing: t('recorder.transcribing', 'Transcrevendo…'),
      micPermissionDenied: t(
        'recorder.micPermissionDenied',
        'Permita o acesso ao microfone no navegador para gravar.',
      ),
      micUnavailable: t('recorder.micUnavailable', 'Não foi possível acessar o microfone.'),
      stop: t('recorder.stop', 'Parar'),
      stopAria: t('recorder.stopAria', 'Parar gravação'),
      progressAria: t('recorder.progressAria', 'Tempo de gravação'),
      remainingWarning: (remaining: string) =>
        t('recorder.remainingWarning', 'Restam {{remaining}}. A gravação para sozinha no limite.', {
          remaining,
        }),
      previewLabel: t('recorder.previewLabel', 'Prévia'),
      sending: t('recorder.sending', 'Enviando…'),
      discard: t('recorder.discard', 'Descartar'),
    },
  };
}

/** A trimmed, non-empty idea id from a URL param, else null. */
export function parseIdeiaParam(raw: string | null): string | null {
  const id = raw?.trim() ?? '';
  return id ? id : null;
}
