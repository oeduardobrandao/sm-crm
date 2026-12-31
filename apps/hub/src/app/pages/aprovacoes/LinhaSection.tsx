import { displayFormat } from '@mesaas/platforms';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useReadOnly } from '../../../shell/useReadOnly';
import { useLinhaActions } from '../../../hooks/useLinhaActions';
import { linhaSummary, linhaWeeks } from '../../../lib/linhaView';
import { dayParts, instantLabel, monthName } from '../../../pages/aprovacoes/linhaFormat';
import type { HubLinha, HubLinhaItem } from '../../../types';
import { LinhaAjustesSheet, LinhaDecisionBar } from './LinhaDecisionBar';
import { LinhaItemSheet, LinhaNotes } from './LinhaItemSheet';

interface Props {
  linha: HubLinha;
  token: string;
  agencia: string;
  /** The decision bar sits above the tab bar (only one section at a time). */
  pinnedBar: boolean;
  /** The linha left the server's list: shown as last seen, with no actions. */
  stale?: boolean;
  /** An item sheet is open or a draft exists: the segment keeps this section mounted. */
  onHoldChange?: (held: boolean) => void;
}

function DayBlock({ data, lang }: { data: string | null; lang: string }) {
  if (!data) return <span className="hub-app-linha-item__day">-</span>;
  const { weekday, day } = dayParts(data, lang);
  return (
    <span className="hub-app-linha-item__day">
      {weekday}
      <strong>{day}</strong>
    </span>
  );
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0]?.trim() ?? '';
}

/** One linha editorial: header, general notes, one grouped list per week, and the bar. */
export function LinhaSection({ linha, token, agencia, pinnedBar, stale, onHoldChange }: Props) {
  const { t, i18n } = useTranslation('hubLinha');
  const { t: tApp } = useTranslation('hubApp');
  const lang = i18n.language;
  const readOnly = useReadOnly();
  const editable = linha.status === 'enviada' && !readOnly && !stale;
  const actions = useLinhaActions(token, linha);
  const summary = linhaSummary(linha);

  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  // "Pedir ajustes" on the whole linha: owned here so a refetch never unmounts the sheet.
  const [asking, setAsking] = useState(false);
  const [ajustesText, setAjustesText] = useState('');
  const held = sheetOpen || dirty || asking;
  // A row went into ajuste: the finish is "Enviar ajustes", the general form closes.
  useEffect(() => {
    if (summary.hasAjuste) setAsking(false);
  }, [summary.hasAjuste]);
  const onHoldRef = useRef(onHoldChange);
  onHoldRef.current = onHoldChange;
  useEffect(() => {
    onHoldRef.current?.(held);
  }, [held]);
  useEffect(() => () => onHoldRef.current?.(false), []);

  const mes = monthName(linha.periodo, lang);
  const sentOn = instantLabel(linha.enviada_at, lang);
  const decidedOn = instantLabel(linha.decidida_at, lang);
  const summaryKey = `resumo.${sentOn ? '' : 'semEnvio.'}${summary.total === 1 ? 'um' : 'varios'}`;
  const openItem = openId ? (linha.itens.find((i) => i.id === openId) ?? null) : null;

  function open(item: HubLinhaItem) {
    actions.clearError();
    setOpenId(item.id);
    setSheetOpen(true);
  }

  function itemValue(item: HubLinhaItem) {
    if (item.aprovacao === 'aprovado') return t('item.aprovado');
    if (item.aprovacao === 'ajustes') return t('item.ajustePedido');
    return undefined;
  }

  return (
    <section className="hub-app-linha" aria-label={linha.titulo?.trim() || t('titulo', { mes })}>
      <header className="hub-app-linha">
        <div>
          <p className="hub-app-linha__eyebrow">{mes}</p>
          <h2 className="hub-app-linha__title">{linha.titulo?.trim() || t('titulo', { mes })}</h2>
          <p className="hub-app-linha__summary">
            {t(summaryKey, { n: summary.total, agencia, data: sentOn })}
          </p>
        </div>
        <div className="hub-app-linha__chips">
          {summary.formatos.map((c) => (
            <span key={c.f}>
              {c.n} {t(`formato.${c.f}`)}
            </span>
          ))}
          {linha.status === 'aprovada' && (
            <span className="hub-app-linha__status--ok">
              {t('aprovadaEm', { data: decidedOn })}
            </span>
          )}
          {linha.status === 'ajustes' && (
            <span className="hub-app-linha__status--fix">
              {t('ajustesEm', { data: decidedOn })}
            </span>
          )}
        </div>
        {linha.status === 'enviada' && <p className="hub-app-linha__summary">{t('intro')}</p>}
      </header>

      {summary.generalNotes.length > 0 && (
        <LinhaNotes respostas={summary.generalNotes} label={tApp('linha.generalNotes')} />
      )}

      {linhaWeeks(linha, lang, t).map((week) => (
        <GroupedList key={week.label} header={week.label} headerAs="h3">
          {week.itens.map((item) => {
            const title = item.titulo.trim() || t('semTitulo');
            const direcao = firstLine(item.direcao);
            const formato = t(`formato.${displayFormat(item.tipo, item.video_orientacao)}`);
            return (
              <Cell
                key={item.id}
                className="hub-app-linha-item"
                icon={<DayBlock data={item.data} lang={lang} />}
                label={title}
                subtitle={direcao ? `${formato} · ${direcao}` : formato}
                value={itemValue(item)}
                chevron
                aria-label={tApp('approvals.open', {
                  title: [title, formato, itemValue(item)].filter(Boolean).join(', '),
                })}
                onClick={() => open(item)}
              />
            );
          })}
        </GroupedList>
      ))}

      <LinhaItemSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        linha={linha}
        item={openItem}
        actions={actions}
        editable={editable}
        onDirtyChange={setDirty}
      />

      <LinhaAjustesSheet
        open={asking}
        onOpenChange={(next) => {
          if (next) return;
          setAsking(false);
          actions.clearError();
          // Nothing can be sent once the linha is read only: closing lets the text go.
          if (!editable) setAjustesText('');
        }}
        text={ajustesText}
        onTextChange={setAjustesText}
        actions={actions}
        editable={editable}
        onSent={() => {
          setAsking(false);
          setAjustesText('');
        }}
      />

      {editable && (
        <LinhaDecisionBar
          linha={linha}
          actions={actions}
          pinned={pinnedBar}
          asking={asking}
          onAsk={() => setAsking(true)}
        />
      )}
    </section>
  );
}
