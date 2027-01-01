import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, AlertCircle, ChevronDown, MessageSquare, Send } from 'lucide-react';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { submitApproval } from '../api';
import type { HubPost, PostApproval, HubPostProperty, HubSelectOption } from '../types';
import { PostMediaLightbox } from './PostMediaLightbox';
import { OptimizedImage } from './OptimizedImage';
import { RichTextContent } from './RichTextContent';
import { MediaUnavailable } from './MediaUnavailable';
import { useEditSuggestion } from '../hooks/useEditSuggestion';
import { useReadOnly } from '../shell/useReadOnly';
import { sanitizeExternalUrl } from '../lib/security';
import { StatusPill } from './StatusPill';
import { useHubLook } from '../hooks/useHubLook';
import { getPostCover, getTipoLabel } from '../lib/postView';
import type { TFunction } from 'i18next';

/** Translated post-status label covering PostCard's full status set (including the
 * internal-only ones `postView.ts`'s client-facing `getClientStatusLabel` doesn't need). */
export function getPostStatusLabel(t: TFunction, status: string): string {
  const labels: Record<string, string> = {
    enviado_cliente: t('hubPostCard:status.enviado_cliente', 'Aguardando aprovação'),
    aprovado_cliente: t('hubPostCard:status.aprovado_cliente', 'Aprovado'),
    correcao_cliente: t('hubPostCard:status.correcao_cliente', 'Correção solicitada'),
    agendado: t('hubPostCard:status.agendado', 'Agendado'),
    publicado: t('hubPostCard:status.publicado', 'Publicado'),
    rascunho: t('hubPostCard:status.rascunho', 'Rascunho'),
    revisao_interna: t('hubPostCard:status.revisao_interna', 'Revisão interna'),
    aprovado_interno: t('hubPostCard:status.aprovado_interno', 'Aprovado interno'),
  };
  return labels[status] ?? status;
}

export function getPlatformLabel(
  t: TFunction,
  platform: 'instagram' | 'tiktok' | 'both' | 'other',
): string {
  const labels: Record<'instagram' | 'tiktok' | 'both' | 'other', string> = {
    instagram: t('hubPostCard:platform.instagram', 'Instagram'),
    tiktok: t('hubPostCard:platform.tiktok', 'TikTok'),
    both: t('hubPostCard:platform.both', 'Instagram + TikTok'),
    other: t('hubPostCard:platform.other', 'Geral'),
  };
  return labels[platform];
}

/**
 * Small, purely presentational chip showing which platform(s) a post targets.
 * `platform` is optional on `HubPost` — pre-migration rows and stale cached
 * payloads omit it, which we treat the same as 'instagram' (mirrors the DB
 * default), so the badge always renders exactly one of the three labels.
 */
export function PlatformBadge({
  platform,
  tone = 'neutral',
}: {
  platform?: HubPost['platform'];
  tone?: 'neutral' | 'overlay';
}) {
  const { t } = useTranslation('hubPostCard');
  const label = getPlatformLabel(t, platform ?? 'instagram');
  const toneClass =
    tone === 'overlay'
      ? 'bg-white/15 text-white/90 ring-1 ring-white/25 backdrop-blur-sm'
      : 'bg-stone-100 text-stone-500 ring-1 ring-stone-200/70 dark:bg-stone-800 dark:text-stone-400 dark:ring-stone-700/60';
  return (
    <span
      className={`inline-flex items-center shrink-0 whitespace-nowrap text-[12px] font-medium px-1.5 py-0.5 rounded-full ${toneClass}`}
    >
      {label}
    </span>
  );
}

export function formatDate(d: string | null, lang: string = 'pt-BR') {
  if (!d) return '—';
  return new Date(d).toLocaleDateString(lang, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

type PropDef = HubPostProperty['template_property_definitions'];
type SelectOpt = { id: string; label: string; color: string };

function resolveOptions(
  def: PropDef,
  workflowSelectOptions: HubSelectOption[],
  workflowId?: number | null,
): SelectOpt[] {
  const templateOpts: SelectOpt[] = (def.config?.options ?? []).map((o) => ({
    id: o.id,
    label: o.label,
    color: o.color,
  }));
  const workflowOpts: SelectOpt[] = workflowSelectOptions
    .filter((o) => workflowId == null || o.workflow_id === workflowId)
    .map((o) => ({ id: o.option_id, label: o.label, color: o.color }));
  return [...templateOpts, ...workflowOpts];
}

function PropertyRow({
  prop,
  workflowSelectOptions,
  workflowId,
}: {
  prop: HubPostProperty;
  workflowSelectOptions: HubSelectOption[];
  workflowId: number | null;
}) {
  const { t } = useTranslation('hubPostCard');
  const def = prop.template_property_definitions;
  const value = prop.value;

  const renderValue = () => {
    if (value === null || value === undefined || value === '') {
      return <span className="text-muted-foreground italic text-sm">—</span>;
    }
    if (def.type === 'url') {
      const safe = sanitizeExternalUrl(String(value));
      return (
        <a
          href={safe}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-primary hover:underline break-all"
        >
          {String(value).replace(/^https?:\/\//, '')}
        </a>
      );
    }
    if (def.type === 'date') {
      const raw = String(value);
      const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
      const formatted = m ? `${m[3]}/${m[2]}/${m[1]}` : raw;
      return <span className="text-sm">{formatted}</span>;
    }
    if (def.type === 'checkbox') {
      return (
        <span className="text-sm">
          {value ? t('common:actions.yes', 'Sim') : t('common:actions.no', 'Não')}
        </span>
      );
    }
    if (def.type === 'select' || def.type === 'status') {
      const options = resolveOptions(def, workflowSelectOptions, workflowId);
      const opt = options.find((o) => o.id === value);
      if (!opt) return <span className="text-sm text-muted-foreground italic">—</span>;
      return (
        <span
          className="text-xs px-2 py-0.5 rounded-full border"
          style={{ background: opt.color + '22', color: opt.color, borderColor: opt.color + '55' }}
        >
          {opt.label}
        </span>
      );
    }
    if (def.type === 'multiselect') {
      const options = resolveOptions(def, workflowSelectOptions, workflowId);
      const selected = (value as string[])
        .map((id) => options.find((o) => o.id === id))
        .filter(Boolean) as SelectOpt[];
      if (selected.length === 0)
        return <span className="text-sm text-muted-foreground italic">—</span>;
      return (
        <div className="flex flex-wrap gap-1">
          {selected.map((opt) => (
            <span
              key={opt.id}
              className="text-xs px-2 py-0.5 rounded-full border"
              style={{
                background: opt.color + '22',
                color: opt.color,
                borderColor: opt.color + '55',
              }}
            >
              {opt.label}
            </span>
          ))}
        </div>
      );
    }
    return <span className="text-sm">{String(value)}</span>;
  };

  return (
    <div className="flex items-start gap-3 py-2.5 border-b hub-border last:border-b-0">
      <span className="text-[12.5px] hub-tx2 w-36 shrink-0 pt-0.5">{def.name}</span>
      <div className="flex-1 min-w-0 hub-txt">{renderValue()}</div>
    </div>
  );
}

export interface PostCardProps {
  post: HubPost;
  token: string;
  approvals: PostApproval[];
  propertyValues: HubPostProperty[];
  workflowSelectOptions: HubSelectOption[];
  onApprovalSubmitted: () => void;
  defaultExpanded?: boolean;
}

export function PostCard({
  post,
  token,
  approvals,
  propertyValues,
  workflowSelectOptions,
  onApprovalSubmitted,
  defaultExpanded,
}: PostCardProps) {
  const { t, i18n } = useTranslation('hubPostCard');
  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const [expanded, setExpanded] = useState(defaultExpanded ?? false);
  const cardRef = useRef<HTMLDivElement>(null);
  // Team member viewing the Hub: no reply, approve or correction controls.
  const readOnly = useReadOnly();

  useEffect(() => {
    if (defaultExpanded && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [defaultExpanded]);
  const [comentario, setComentario] = useState('');
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [result, setResult] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  useUnsavedWork(comentario.trim() !== '' || submitting);
  const pauta = useHubLook() === 'pauta';
  const isPending = post.status === 'enviado_cliente';

  const {
    isEditable,
    hasPendingSuggestion,
    wasRejected,
    saveSuggestion,
    saveState,
    approvalBlocked,
    draftConteudo,
    draftIgCaption,
  } = useEditSuggestion({
    token,
    post,
    onSaved: onApprovalSubmitted,
  });
  const igCaptionRef = useRef(draftIgCaption ?? '');
  const postApprovals = approvals.filter((a) => a.post_id === post.id);
  const postProperties = propertyValues.filter((p) => p.post_id === post.id);
  const displayCover = getPostCover(post);

  async function handleAction(action: 'aprovado' | 'correcao') {
    setSubmitting(true);
    setResult(null);
    try {
      await submitApproval(token, post.id, action, comentario || undefined);
      setResult({
        type: 'success',
        message:
          action === 'aprovado'
            ? t('feedback.approved', 'Post aprovado!')
            : t('feedback.correctionSent', 'Correção enviada!'),
      });
      onApprovalSubmitted();
    } catch (e) {
      setResult({ type: 'error', message: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReply() {
    if (!replyText.trim()) return;
    setSendingReply(true);
    try {
      await submitApproval(token, post.id, 'mensagem', replyText.trim());
      setReplyText('');
      onApprovalSubmitted();
    } catch (e) {
      setResult({
        type: 'error',
        message: (e as Error).message || t('feedback.replyError', 'Erro ao enviar mensagem.'),
      });
    } finally {
      setSendingReply(false);
    }
  }

  return (
    <div ref={cardRef} className="hub-card overflow-hidden transition-shadow hover:shadow-md">
      {displayCover ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const coverIdx = post.media?.findIndex((m) => m.id === displayCover.id) ?? 0;
            setLightboxIdx(Math.max(0, coverIdx));
          }}
          className="relative block w-full aspect-[4/3] overflow-hidden hub-bg-soft"
        >
          {displayCover.media_lost_at ? (
            <MediaUnavailable size="full" />
          ) : displayCover.kind === 'image' ? (
            <OptimizedImage
              src={displayCover.url ?? ''}
              alt=""
              width={displayCover.width ?? undefined}
              height={displayCover.height ?? undefined}
              blurDataURL={displayCover.blur_data_url ?? undefined}
              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              className="w-full h-full object-cover"
            />
          ) : (
            <>
              <img
                src={displayCover.thumbnail_url ?? ''}
                alt=""
                width={4}
                height={3}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
              </span>
            </>
          )}
        </button>
      ) : (
        <div className="w-full aspect-[4/3] hub-bg-soft flex flex-col items-center justify-center gap-2 hub-tx3">
          <svg
            className="h-8 w-8 opacity-40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="M21 15l-5-5L5 21" />
          </svg>
          <span className="text-[12px] font-medium">
            {t('emptyState.noImage', 'Nenhuma imagem adicionada')}
          </span>
        </div>
      )}
      <button
        className="w-full flex items-start justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--hub-soft)] transition-colors"
        onClick={() => setExpanded((e) => !e)}
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-2">
            <span className="text-[12px] font-semibold hub-btn-primary px-2 py-0.5 rounded-full">
              {getTipoLabel(t, post.tipo, post.video_orientacao)}
            </span>
            {post.status === 'agendado' ? (
              pauta ? (
                <span
                  className="hub-pill"
                  style={{ color: 'var(--hub-st-sched-fg)', background: 'var(--hub-st-sched-bg)' }}
                >
                  {getPostStatusLabel(t, post.status)}
                </span>
              ) : (
                <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/60">
                  {getPostStatusLabel(t, post.status)}
                </span>
              )
            ) : (
              <StatusPill
                tone={
                  post.status === 'correcao_cliente' ? 'danger' : isPending ? 'accent' : 'neutral'
                }
                semantic={
                  post.status === 'correcao_cliente'
                    ? 'fix'
                    : isPending
                      ? 'wait'
                      : post.status === 'aprovado_cliente'
                        ? 'ok'
                        : 'neutral'
                }
              >
                {getPostStatusLabel(t, post.status)}
              </StatusPill>
            )}
            <PlatformBadge platform={post.platform} />
          </div>
          <p className="font-display font-semibold text-[16px] tracking-tight hub-txt leading-snug">
            {post.titulo}
          </p>
          {post.scheduled_at && (
            <p className="text-[12px] hub-tx2 mt-1">{formatDate(post.scheduled_at, dateLang)}</p>
          )}
        </div>
        <span
          className={`mt-1 shrink-0 flex items-center justify-center w-7 h-7 rounded-full hub-tx2 transition-all ${expanded ? 'hub-bg-soft rotate-180' : 'hover:bg-[var(--hub-soft)]'}`}
        >
          <ChevronDown size={15} />
        </span>
      </button>

      {expanded && (
        <div className="border-t hub-border px-5 pb-5 pt-4 space-y-5 hub-bg-soft">
          {draftConteudo ? (
            <RichTextContent
              content={draftConteudo}
              className="text-[13.5px] hub-tx2 leading-relaxed"
              editable={isEditable}
              onUpdate={
                isEditable
                  ? (json, plain) => {
                      saveSuggestion(json, plain, igCaptionRef.current, {
                        fields: ['texto'],
                        bases: { conteudo: post.conteudo, conteudo_plain: post.conteudo_plain },
                      });
                    }
                  : undefined
              }
              fallbackText={post.conteudo_plain}
            />
          ) : post.conteudo_plain ? (
            <p className="text-[13.5px] hub-tx2 leading-relaxed whitespace-pre-wrap">
              {post.conteudo_plain}
            </p>
          ) : null}

          {isEditable && saveState !== 'idle' && (
            <div className="flex items-center gap-1.5">
              {saveState === 'saving' && (
                <span className="text-[12px] hub-tx3">
                  {t('suggestion.saving', 'Salvando sugestão...')}
                </span>
              )}
              {saveState === 'saved' && (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span className="text-[12px] text-emerald-600 font-medium">
                    {t('suggestion.saved', 'Sugestão salva')}
                  </span>
                </>
              )}
            </div>
          )}

          {isEditable && (
            <div
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg ring-1 ${wasRejected ? 'bg-amber-50 ring-amber-200/40' : 'bg-emerald-50 ring-emerald-200/40'}`}
            >
              <span
                className={`text-[12px] ${wasRejected ? 'text-amber-800' : 'text-emerald-800'}`}
              >
                {wasRejected
                  ? t(
                      'suggestion.rejectedNotice',
                      '⚠️ Sua sugestão anterior foi rejeitada pela equipe. Edite novamente para enviar uma nova.',
                    )
                  : t(
                      'suggestion.activeNotice',
                      'ℹ️ Suas edições serão enviadas como sugestão para a equipe revisar',
                    )}
              </span>
            </div>
          )}

          {post.media && post.media.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {post.media.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLightboxIdx(i)}
                  className="shrink-0 w-20 h-20 rounded-lg overflow-hidden hub-bg-soft ring-1 ring-[var(--hub-bd)] hover:ring-[var(--hub-bd2)] transition-all"
                >
                  {m.media_lost_at ? (
                    <MediaUnavailable size="compact" />
                  ) : m.kind === 'image' ? (
                    <OptimizedImage
                      src={m.thumbnail_url ?? m.url ?? ''}
                      alt=""
                      width={80}
                      height={80}
                      blurDataURL={m.blur_data_url ?? undefined}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={m.thumbnail_url ?? ''}
                      alt=""
                      width={80}
                      height={80}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  )}
                </button>
              ))}
            </div>
          )}

          {postProperties.length > 0 && (
            <div className="rounded-xl border hub-border hub-bg-card px-4 pt-3 pb-1">
              <p className="text-[12px] font-semibold hub-tx3 pb-2">
                {t('properties.title', 'Propriedades')}
              </p>
              {postProperties.map((p) => (
                <PropertyRow
                  key={`${p.post_id}-${p.template_property_definitions.name}`}
                  prop={p}
                  workflowSelectOptions={workflowSelectOptions}
                  workflowId={post.workflow_id}
                />
              ))}
            </div>
          )}

          {postApprovals.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold hub-tx3">
                <MessageSquare size={12} /> {t('comments.title', 'Comentários')}
              </div>
              {postApprovals.map((a) => {
                const isTeam = a.is_workspace_user;
                const label = isTeam
                  ? t('comments.author.team', 'Equipe')
                  : a.action === 'correcao'
                    ? t('comments.author.correction', 'Correção solicitada')
                    : a.action === 'aprovado'
                      ? t('comments.author.approved', 'Aprovado')
                      : t('comments.author.you', 'Você');
                const date = new Date(a.created_at).toLocaleDateString(dateLang, {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <div
                    key={a.id}
                    className={`rounded-xl px-4 py-3 text-[13.5px] ${
                      isTeam ? 'ml-6' : 'hub-bg-card ring-1 ring-[var(--hub-bd)] mr-6'
                    }`}
                    style={
                      isTeam
                        ? {
                            background: 'color-mix(in srgb, var(--hub-txt) 6%, transparent)',
                            boxShadow:
                              'inset 0 0 0 1px color-mix(in srgb, var(--hub-txt) 14%, transparent)',
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`font-semibold text-[12px] ${isTeam ? 'hub-acc-text' : 'hub-txt'}`}
                      >
                        {label}
                      </span>
                      <span className="text-[12px] hub-tx3">{date}</span>
                    </div>
                    {a.comentario && (
                      <p className="text-[13.5px] leading-relaxed hub-txt">{a.comentario}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!isPending && !readOnly && (
            <div className="flex items-center gap-2">
              <input
                aria-label={t('placeholders.replyMessage', 'Enviar mensagem…')}
                className="hub-focus-accent flex-1 rounded-full border hub-border hub-bg-card px-4 py-2.5 text-[13.5px] hub-txt placeholder:text-[var(--hub-tx3)] focus:outline-none focus:border-[var(--hub-bd2)] focus:ring-4 transition-all"
                placeholder={t('placeholders.replyMessage', 'Enviar mensagem…')}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleReply();
                  }
                }}
              />
              <button
                className="shrink-0 flex items-center justify-center w-10 h-10 rounded-full hub-btn-primary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                disabled={sendingReply || !replyText.trim()}
                onClick={handleReply}
                aria-label={t('actions.send', 'Enviar')}
              >
                <Send size={14} />
              </button>
            </div>
          )}

          {isPending && !result && (!readOnly || hasPendingSuggestion) && (
            <div className="space-y-3">
              {hasPendingSuggestion ? (
                <div className="rounded-xl px-4 py-3 text-[13px] font-medium bg-amber-50 text-amber-800 ring-1 ring-amber-200/60 text-center">
                  {t('suggestion.pendingReview', 'Sugestão enviada para revisão da equipe')}
                </div>
              ) : readOnly ? null : (
                <>
                  <textarea
                    aria-label={t('placeholders.comment', 'Comentário (opcional)…')}
                    value={comentario}
                    onChange={(e) => setComentario(e.target.value)}
                    placeholder={t('placeholders.comment', 'Comentário (opcional)…')}
                    className="hub-focus-accent w-full rounded-xl border hub-border px-4 py-3 text-[13.5px] resize-none min-h-[80px] hub-bg-card hub-txt placeholder:text-[var(--hub-tx3)] focus:outline-none focus:border-[var(--hub-bd2)] focus:ring-4 transition-all"
                  />
                  <div className="flex gap-2.5">
                    <button
                      onClick={() => handleAction('aprovado')}
                      disabled={submitting || approvalBlocked}
                      className="flex-1 flex items-center justify-center gap-2 hub-btn-primary rounded-full py-3 min-h-[44px] text-[13.5px] font-semibold disabled:opacity-50 transition-colors shadow-sm"
                    >
                      <CheckCircle size={15} />{' '}
                      {saveState === 'saving'
                        ? t('suggestion.saving', 'Salvando sugestão...')
                        : t('actions.approve', 'Aprovar')}
                    </button>
                    <button
                      onClick={() => handleAction('correcao')}
                      disabled={submitting || approvalBlocked}
                      className="flex-1 flex items-center justify-center gap-2 rounded-full py-3 min-h-[44px] text-[13.5px] font-semibold hub-btn-secondary disabled:opacity-50 transition-colors"
                    >
                      <AlertCircle size={15} />{' '}
                      {t('actions.requestCorrection', 'Solicitar correção')}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {result && (
            <div
              className={`rounded-xl px-4 py-3 text-[13.5px] font-medium ${result.type === 'success' ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/60' : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200/60'}`}
            >
              {result.message}
            </div>
          )}
        </div>
      )}
      {lightboxIdx !== null && post.media && post.media.length > 0 && (
        <PostMediaLightbox
          media={post.media}
          initialIndex={lightboxIdx}
          onClose={() => setLightboxIdx(null)}
          onStaleUrl={onApprovalSubmitted}
        />
      )}
    </div>
  );
}
