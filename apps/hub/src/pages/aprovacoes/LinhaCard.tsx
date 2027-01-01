import { displayFormat } from '@mesaas/platforms';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { useReadOnly } from '../../shell/useReadOnly';
import { StatusPill } from '../../components/StatusPill';
import { useHubLook } from '../../hooks/useHubLook';
import { sanitizeExternalUrl } from '../../lib/security';
import { useLinhaActions } from '../../hooks/useLinhaActions';
import { itemHasClientComment, itemNotes, linhaSummary, linhaWeeks } from '../../lib/linhaView';
import type { HubLinha, HubLinhaColuna, HubLinhaItem, HubLinhaResposta } from '../../types';
import { dayParts, formatColumnValue, instantLabel, monthName } from './linhaFormat';

function Thread({ respostas }: { respostas: HubLinhaResposta[] }) {
  const { t } = useTranslation('hubLinha');
  if (respostas.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1.5">
      {respostas.map((r) => (
        <li key={r.id} className="hub-bg-soft rounded-lg px-3 py-2 text-[13px]">
          <span className="font-semibold hub-txt">
            {r.is_workspace_user ? t('equipe') : t('voce')}
          </span>
          <span className="hub-tx3">{' · '}</span>
          <span className="hub-tx2 whitespace-pre-line">{r.comentario}</span>
        </li>
      ))}
    </ul>
  );
}

function ExtraValue({ coluna, text }: { coluna: HubLinhaColuna; text: string }) {
  const href = coluna.tipo === 'url' ? sanitizeExternalUrl(text) : '#';
  return (
    <span className="text-[12px]">
      <span className="hub-tx3">{coluna.nome} </span>
      {href !== '#' ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="hub-tx2 underline underline-offset-2 break-all"
        >
          {text}
        </a>
      ) : (
        <span className="hub-tx2">{text}</span>
      )}
    </span>
  );
}

type ComposeMode = 'comentario' | 'ajuste';

interface RowProps {
  item: HubLinhaItem;
  colunas: HubLinhaColuna[];
  respostas: HubLinhaResposta[];
  editable: boolean;
  busy: boolean;
  /** Which form the row has open, if any. */
  composing: ComposeMode | null;
  /** The client already commented on this row in the current rodada (§13.2). */
  hasClientComment: boolean;
  error: string | null;
  onOpen: (mode: ComposeMode) => void;
  onCancel: () => void;
  /** Resolves true when the comment was saved; false keeps the draft for another try. */
  onSave: (text: string) => Promise<boolean>;
  /** Same contract as onSave; an empty text is only sent when hasClientComment. */
  onAjuste: (text: string) => Promise<boolean>;
  onDecide: (acao: 'aprovado' | 'pendente') => void;
  /** Shows a validation message on the row. */
  onInvalid: (message: string) => void;
}

const ROW_BTN =
  'px-3.5 py-2 min-h-[44px] rounded-[4px] text-[13px] font-semibold disabled:opacity-50';
const ROW_LINK =
  'inline-flex items-center min-h-[44px] sm:min-h-0 text-[13px] font-semibold hub-tx2 underline underline-offset-2 disabled:opacity-50';

function Row({
  item,
  colunas,
  respostas,
  editable,
  busy,
  composing,
  hasClientComment,
  error,
  onOpen,
  onCancel,
  onSave,
  onAjuste,
  onDecide,
  onInvalid,
}: RowProps) {
  const { t, i18n } = useTranslation('hubLinha');
  const [draft, setDraft] = useState('');
  useUnsavedWork(composing !== null && draft.trim() !== '');
  const date = item.data ? dayParts(item.data, i18n.language) : null;
  const extras = colunas
    .map((c) => ({ c, text: formatColumnValue(c, item.valores[c.id], i18n.language, t('sim')) }))
    .filter((e) => e.text !== '');
  const ajuste = composing === 'ajuste';
  const textareaId = `linha-item-${item.id}-texto`;

  function submit() {
    const text = draft.trim();
    if (ajuste) {
      if (!text && !hasClientComment) {
        onInvalid(t('item.ajusteObrigatorio'));
        return;
      }
      void onAjuste(text).then((saved) => {
        if (saved) setDraft('');
      });
      return;
    }
    if (!text) return;
    void onSave(text).then((saved) => {
      if (saved) setDraft('');
    });
  }

  const alert = error && (
    <p role="alert" className="text-[13px]" style={{ color: '#b0472e' }}>
      {error}
    </p>
  );

  return (
    <li data-linha-item className="flex gap-3.5 py-3.5 border-t hub-border first:border-t-0">
      <div className="w-11 shrink-0 text-center" aria-hidden={date ? undefined : true}>
        {date ? (
          <>
            <div className="text-[11px] uppercase tracking-wide hub-tx3">{date.weekday}</div>
            <div className="font-display text-[22px] leading-tight hub-txt">{date.day}</div>
          </>
        ) : (
          <div className="text-[18px] hub-tx3">-</div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusPill tone="neutral" semantic="neutral">
            {t(`formato.${displayFormat(item.tipo, item.video_orientacao)}`)}
          </StatusPill>
          {item.aprovacao === 'aprovado' && (
            <StatusPill tone="accent" semantic="ok">
              {t('item.aprovado')}
            </StatusPill>
          )}
          {item.aprovacao === 'ajustes' && (
            <StatusPill tone="danger" semantic="fix">
              {t('item.ajustePedido')}
            </StatusPill>
          )}
          {extras.map((e) => (
            <ExtraValue key={e.c.id} coluna={e.c} text={e.text} />
          ))}
        </div>
        <p className="mt-1.5 text-[15px] font-semibold hub-txt">
          {item.titulo.trim() || t('semTitulo')}
        </p>
        {item.direcao.trim() && (
          <p className="mt-0.5 text-[13.5px] hub-tx2 whitespace-pre-line">{item.direcao}</p>
        )}
        <Thread respostas={respostas} />
        {editable && composing === null && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            {item.aprovacao === null ? (
              <div className="flex w-full gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => onDecide('aprovado')}
                  disabled={busy}
                  className={`hub-btn-primary flex-1 sm:flex-none ${ROW_BTN}`}
                >
                  {t('item.aprovar')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpen('ajuste')}
                  disabled={busy}
                  className={`hub-btn-secondary flex-1 sm:flex-none ${ROW_BTN}`}
                >
                  {t('item.pedirAjuste')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onDecide('pendente')}
                disabled={busy}
                className={ROW_LINK}
              >
                {t('item.desfazer')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpen('comentario')}
              disabled={busy}
              className={ROW_LINK}
            >
              {t('comentar')}
            </button>
          </div>
        )}
        {editable && composing === null && alert && <div className="mt-2">{alert}</div>}
        {editable && composing !== null && (
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {ajuste && (
              <label htmlFor={textareaId} className="block text-[13px] font-semibold hub-txt">
                {t('item.ajusteRotulo')}
              </label>
            )}
            <textarea
              id={textareaId}
              aria-label={ajuste ? undefined : t('seuComentario')}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              maxLength={2000}
              className="w-full rounded-lg border hub-border hub-bg-card px-3 py-2 text-[14px] hub-txt hub-focus-accent focus:outline-none"
            />
            {ajuste && hasClientComment && (
              <p className="text-[12.5px] hub-tx3">{t('item.ajusteComComentario')}</p>
            )}
            {alert}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy || (!ajuste && draft.trim() === '')}
                className={`hub-btn-primary ${ROW_BTN}`}
              >
                {busy ? t('salvando') : ajuste ? t('item.pedirAjuste') : t('salvarComentario')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft('');
                  onCancel();
                }}
                disabled={busy}
                className={`hub-btn-secondary ${ROW_BTN}`}
              >
                {t('cancelar')}
              </button>
            </div>
          </form>
        )}
      </div>
    </li>
  );
}

export interface LinhaCardProps {
  linha: HubLinha;
  token: string;
  agencia: string;
  /** Pin the decision bar to the viewport bottom. Only one card may do it at a time. */
  floatingBar: boolean;
}

export function LinhaCard({ linha, token, agencia, floatingBar }: LinhaCardProps) {
  const { t, i18n } = useTranslation('hubLinha');
  const pauta = useHubLook() === 'pauta';
  // Team member viewing the Hub: rows and the decision bar stay out; notes and state are read.
  const readOnly = useReadOnly();
  const editable = linha.status === 'enviada' && !readOnly;
  const lang = i18n.language;

  const [composing, setComposing] = useState<{ id: string; mode: ComposeMode } | null>(null);
  const [asking, setAsking] = useState(false);
  const [ajustesText, setAjustesText] = useState('');

  const actions = useLinhaActions(token, linha);
  const { busy, error } = actions;
  const summary = linhaSummary(linha);
  // With a row in ajuste the finish can only be "Enviar ajustes": the server refuses aprovado.
  const { total, aprovados, comAjuste, pendentes, hasAjuste, generalNotes } = summary;
  // The general ajustes form hides once a row is in ajuste: its leftover draft must not count.
  useUnsavedWork(asking && !hasAjuste && ajustesText.trim() !== '');

  const weeks = linhaWeeks(linha, lang, t);

  const sentOn = instantLabel(linha.enviada_at, lang);
  const summaryKey = `resumo.${sentOn ? '' : 'semEnvio.'}${total === 1 ? 'um' : 'varios'}`;
  const counts = summary.formatos;

  const decidedOn = instantLabel(linha.decidida_at, lang);

  function askAdjustments() {
    // Open the form in the same tick as the click (no await): the hook would only answer 'ask'.
    if (summary.clientComments === 0) {
      actions.clearError();
      setAsking(true);
      return;
    }
    void actions.askAdjustments();
  }

  async function submitAdjustments() {
    if (await actions.submitAdjustments(ajustesText)) {
      setAsking(false);
      setAjustesText('');
    }
  }

  const barError = error?.scope === 'linha' ? error.message : null;
  const barClass = floatingBar
    ? 'fixed bottom-0 inset-x-0 md:left-[240px] z-20 hub-bg-card border-t hub-border'
    : 'mt-4 border-t hub-border';

  return (
    <section className="hub-card rounded-xl border hub-border p-5 sm:p-6">
      <header>
        <div className={pauta ? 'hub-eyebrow mb-2' : 'hub-eyebrow-plain mb-1.5'}>
          {monthName(linha.periodo, lang)}
        </div>
        <h3 className="font-display text-[22px] leading-tight font-medium hub-txt">
          {linha.titulo?.trim() || t('titulo', { mes: monthName(linha.periodo, lang) })}
        </h3>
        <p className="mt-1 text-[13.5px] hub-tx2">
          {t(summaryKey, { n: total, agencia, data: sentOn })}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {counts.map((c) => (
            <StatusPill key={c.f} tone="neutral" semantic="neutral">
              {c.n} {t(`formato.${c.f}`)}
            </StatusPill>
          ))}
          {linha.status === 'aprovada' && (
            <StatusPill tone="accent" semantic="ok">
              {t('aprovadaEm', { data: decidedOn })}
            </StatusPill>
          )}
          {linha.status === 'ajustes' && (
            <StatusPill tone="danger" semantic="fix">
              {t('ajustesEm', { data: decidedOn })}
            </StatusPill>
          )}
        </div>
        {linha.status === 'enviada' && <p className="mt-3 text-[13.5px] hub-tx2">{t('intro')}</p>}
      </header>

      {generalNotes.length > 0 && <Thread respostas={generalNotes} />}

      <div className="mt-5 space-y-5">
        {weeks.map((week) => (
          <div key={week.label}>
            <h4 className={pauta ? 'hub-eyebrow mb-1' : 'hub-eyebrow-plain mb-1'}>{week.label}</h4>
            <ul>
              {week.itens.map((item) => (
                <Row
                  key={item.id}
                  item={item}
                  colunas={linha.colunas}
                  respostas={itemNotes(linha, item.id)}
                  editable={editable}
                  busy={busy}
                  composing={composing?.id === item.id ? composing.mode : null}
                  hasClientComment={itemHasClientComment(linha, item.id)}
                  error={error?.scope === item.id ? error.message : null}
                  onOpen={(mode) => {
                    actions.clearError();
                    setComposing({ id: item.id, mode });
                  }}
                  onCancel={() => {
                    actions.clearError();
                    setComposing(null);
                  }}
                  // Row only reports an empty ajuste without a client comment: the hook refuses
                  // it locally with the same item.ajusteObrigatorio message, sending nothing.
                  onInvalid={() => void actions.ajusteItem(item.id, '')}
                  onDecide={(acao) => void actions.decideItem(item.id, acao)}
                  onSave={async (text) => {
                    const saved = await actions.commentItem(item.id, text);
                    if (saved) setComposing(null);
                    return saved;
                  }}
                  onAjuste={async (text) => {
                    const saved = await actions.ajusteItem(item.id, text);
                    if (saved) setComposing(null);
                    return saved;
                  }}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>

      {editable && (
        <>
          {floatingBar && <div aria-hidden className="h-40" />}
          <div className={barClass}>
            <div className="max-w-5xl mx-auto px-5 py-3 space-y-3">
              {asking && !hasAjuste && (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitAdjustments();
                  }}
                >
                  <textarea
                    aria-label={t('ajustesRotulo')}
                    placeholder={t('ajustesObrigatorio')}
                    value={ajustesText}
                    onChange={(e) => setAjustesText(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    className="w-full rounded-lg border hub-border hub-bg-card px-3 py-2 text-[14px] hub-txt hub-focus-accent focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="hub-btn-primary px-3.5 py-2 min-h-[44px] rounded-[4px] text-[13px] font-semibold disabled:opacity-50"
                    >
                      {t('enviarAjustes')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAsking(false);
                        actions.clearError();
                      }}
                      disabled={busy}
                      className="hub-btn-secondary px-3.5 py-2 min-h-[44px] rounded-[4px] text-[13px] font-semibold"
                    >
                      {t('cancelar')}
                    </button>
                  </div>
                </form>
              )}
              {barError && (
                <p role="alert" className="text-[13px]" style={{ color: '#b0472e' }}>
                  {barError}
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <p className="text-[13px] hub-tx2">
                    {t('progresso', { a: aprovados, total })}
                    {comAjuste > 0 && t('progressoAjustes', { n: comAjuste })}
                  </p>
                  {!hasAjuste && pendentes > 0 && (
                    <p className="text-[12px] hub-tx3">{t('aprovarPendentesAviso')}</p>
                  )}
                </div>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  {hasAjuste ? (
                    <button
                      type="button"
                      onClick={() => void actions.sendAjustesLinha()}
                      disabled={busy}
                      className="hub-btn-primary px-4 py-2.5 min-h-[44px] rounded-[4px] text-[13px] font-semibold disabled:opacity-50"
                    >
                      {t('enviarAjustesLinha')}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={askAdjustments}
                        disabled={busy}
                        className="hub-btn-secondary px-4 py-2.5 min-h-[44px] rounded-[4px] text-[13px] font-semibold disabled:opacity-50"
                      >
                        {t('pedirAjustes')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void actions.approveLinha()}
                        disabled={busy}
                        className="hub-btn-primary px-4 py-2.5 min-h-[44px] rounded-[4px] text-[13px] font-semibold disabled:opacity-50"
                      >
                        {t('aprovar')}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
