import { displayFormat } from '@mesaas/platforms';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Cell, FormRow, GroupedList } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import type { LinhaActions } from '../../../hooks/useLinhaActions';
import { itemHasClientComment, itemNotes } from '../../../lib/linhaView';
import { sanitizeExternalUrl } from '../../../lib/security';
import { formatColumnValue } from '../../../pages/aprovacoes/linhaFormat';
import { toastActionError } from './LinhaDecisionBar';
import { externalLinkProps } from '../../externalLink';
import type { HubLinha, HubLinhaColuna, HubLinhaItem, HubLinhaResposta } from '../../../types';

type ComposeMode = 'comentario' | 'ajuste';
interface Draft {
  mode: ComposeMode;
  text: string;
}

/** Team replies and the client's own notes, as bubbles: "Equipe" / "Você" over the text. */
export function LinhaNotes({ respostas, label }: { respostas: HubLinhaResposta[]; label: string }) {
  const { t } = useTranslation('hubLinha');
  if (respostas.length === 0) return null;
  return (
    <ul className="hub-app-linha" aria-label={label}>
      {respostas.map((r) => (
        <li key={r.id} className="hub-app-linha-note">
          <strong>{r.is_workspace_user ? t('equipe') : t('voce')}</strong>
          {r.comentario}
        </li>
      ))}
    </ul>
  );
}

function ExtraValue({ coluna, text }: { coluna: HubLinhaColuna; text: string }) {
  const href = coluna.tipo === 'url' ? sanitizeExternalUrl(text) : '#';
  if (href === '#') return <>{text}</>;
  return (
    <a {...externalLinkProps(href)} className="break-all underline">
      {text}
    </a>
  );
}

function longDate(data: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${data.slice(0, 10)}T00:00:00Z`));
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  linha: HubLinha;
  /** The item as the current linha has it; null once a refetch dropped it. */
  item: HubLinhaItem | null;
  actions: LinhaActions;
  editable: boolean;
  /** A draft with text exists (in any item): the section keeps itself mounted meanwhile. */
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * One row of the linha in a sheet: date, format, extra columns, direction and its thread,
 * plus the client's decisions. Drafts are kept per item and survive closing the sheet.
 */
export function LinhaItemSheet({
  open,
  onOpenChange,
  linha,
  item,
  actions,
  editable,
  onDirtyChange,
}: Props) {
  const { t, i18n } = useTranslation('hubLinha');
  const { t: tApp } = useTranslation('hubApp');
  const lang = i18n.language;
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  // A refetch that drops the item keeps the last one on screen, without actions.
  const lastItem = useRef<HubLinhaItem | null>(null);
  // Idempotent last-seen cache, written during render on purpose.
  if (item) lastItem.current = item;
  const shown = item ?? lastItem.current;
  const canAct = editable && item !== null;

  const dirty = Object.values(drafts).some((d) => d.text.trim() !== '');
  useUnsavedWork(dirty);
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  // A draft for an item the linha no longer has goes once no open sheet shows it, and every
  // draft goes once the linha is read only with the sheet closed (nothing could send it).
  const shownId = shown?.id ?? null;
  useEffect(() => {
    setDrafts((prev) => {
      const keep = Object.keys(prev).filter((k) =>
        open
          ? k === shownId || linha.itens.some((i) => i.id === k)
          : editable && linha.itens.some((i) => i.id === k),
      );
      if (keep.length === Object.keys(prev).length) return prev;
      return Object.fromEntries(keep.map((k) => [k, prev[k]]));
    });
  }, [linha, open, shownId, editable]);

  function changeOpen(next: boolean) {
    // Nothing can be sent once the linha is read only: closing lets the drafts go.
    if (!next && !editable) setDrafts({});
    onOpenChange(next);
  }

  const { error, busy } = actions;
  const itemError = shown && error?.scope === shown.id ? error : null;

  if (!shown) return null;
  const id = shown.id;
  const draft = drafts[id] ?? null;
  const ajuste = draft?.mode === 'ajuste';
  const hasClientComment = itemHasClientComment(linha, id);
  const extras = linha.colunas
    .map((c) => ({ c, text: formatColumnValue(c, shown.valores[c.id], lang, t('sim')) }))
    .filter((e) => e.text !== '');
  const notes = itemNotes(linha, id);

  function setDraft(next: Draft | null) {
    setDrafts((prev) => {
      const copy = { ...prev };
      if (next) copy[id] = next;
      else delete copy[id];
      return copy;
    });
  }

  function compose(mode: ComposeMode) {
    actions.clearError();
    setDraft({ mode, text: draft?.mode === mode ? draft.text : '' });
  }

  async function submit() {
    if (!draft || busy) return;
    const saved =
      draft.mode === 'ajuste'
        ? await actions.ajusteItem(id, draft.text)
        : await actions.commentItem(id, draft.text.trim());
    if (saved) setDraft(null);
    else toastActionError(actions, t('erroAcao'));
  }

  async function decide(acao: 'aprovado' | 'pendente') {
    if (!(await actions.decideItem(id, acao))) toastActionError(actions, t('erroAcao'));
  }

  const alert = itemError && (
    <p role="alert" className="hub-app-approval__error">
      {itemError.message}
    </p>
  );

  return (
    <BottomSheet
      open={open}
      onOpenChange={changeOpen}
      title={shown.titulo.trim() || t('semTitulo')}
      detents={['large']}
    >
      <div className="hub-app-linha">
        <GroupedList aria-label={shown.titulo.trim() || t('semTitulo')}>
          <Cell label={shown.data ? longDate(shown.data, lang) : t('semData')} />
          <Cell
            label={t(`formato.${displayFormat(shown.tipo, shown.video_orientacao)}`)}
            value={
              shown.aprovacao === 'aprovado'
                ? t('item.aprovado')
                : shown.aprovacao === 'ajustes'
                  ? t('item.ajustePedido')
                  : undefined
            }
          />
          {extras.map((e) => (
            <Cell key={e.c.id} label={e.c.nome} value={<ExtraValue coluna={e.c} text={e.text} />} />
          ))}
        </GroupedList>
        {shown.direcao.trim() && (
          <p className="hub-app-linha__summary whitespace-pre-line">{shown.direcao}</p>
        )}
        <LinhaNotes respostas={notes} label={tApp('linha.thread')} />

        {draft ? (
          <>
            <GroupedList aria-label={ajuste ? t('item.ajusteRotulo') : t('seuComentario')}>
              <FormRow
                label={ajuste ? t('item.ajusteRotulo') : t('seuComentario')}
                helper={ajuste && hasClientComment ? t('item.ajusteComComentario') : undefined}
                textarea={{
                  value: draft.text,
                  onChange: (e) => setDraft({ mode: draft.mode, text: e.target.value }),
                  rows: 4,
                  maxLength: 2000,
                }}
              />
            </GroupedList>
            {alert}
            {canAct && (
              <button
                type="button"
                className="hub-app-button"
                disabled={busy || (!ajuste && draft.text.trim() === '')}
                onClick={() => void submit()}
              >
                {busy ? t('salvando') : ajuste ? t('item.pedirAjuste') : t('salvarComentario')}
              </button>
            )}
            <button
              type="button"
              className="hub-app-approval__btn"
              disabled={busy}
              onClick={() => {
                actions.clearError();
                setDraft(null);
              }}
            >
              {t('cancelar')}
            </button>
          </>
        ) : (
          canAct && (
            <>
              {alert}
              <div
                role="group"
                aria-label={tApp('linha.actions')}
                className="hub-app-approval__actions"
              >
                {shown.aprovacao === null ? (
                  <>
                    <button
                      type="button"
                      className="hub-app-approval__btn"
                      disabled={busy}
                      onClick={() => compose('ajuste')}
                    >
                      {t('item.pedirAjuste')}
                    </button>
                    <button
                      type="button"
                      className="hub-app-approval__btn hub-app-approval__btn--primary"
                      disabled={busy}
                      onClick={() => void decide('aprovado')}
                    >
                      {t('item.aprovar')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="hub-app-approval__btn"
                    disabled={busy}
                    onClick={() => void decide('pendente')}
                  >
                    {t('item.desfazer')}
                  </button>
                )}
              </div>
              <button
                type="button"
                className="hub-app-approval__btn"
                disabled={busy}
                onClick={() => compose('comentario')}
              >
                {t('comentar')}
              </button>
            </>
          )
        )}
      </div>
    </BottomSheet>
  );
}
