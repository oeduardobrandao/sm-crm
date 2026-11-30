import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  BottomActionBar,
  BottomSheet,
  FormRow,
  GroupedList,
  PhoneConfirmSheet,
} from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import type { LinhaActions } from '../../../hooks/useLinhaActions';
import { linhaSummary } from '../../../lib/linhaView';
import type { HubLinha } from '../../../types';

/** Toasts the error the last action left (or the generic one). */
export function toastActionError(actions: LinhaActions, fallback: string) {
  toast.error(actions.lastError()?.message ?? fallback);
}

interface BarProps {
  linha: HubLinha;
  actions: LinhaActions;
  /** Fixed above the tab bar; only when this is the one linha waiting for the client. */
  pinned: boolean;
  /** "Pedir ajustes" needs a text: the section opens its ajustes sheet. */
  onAsk: () => void;
  /** The ajustes sheet is open: its own alert shows the linha error. */
  asking: boolean;
}

/** Progress and the whole-linha decisions. Rendered only while the client can decide. */
export function LinhaDecisionBar({ linha, actions, pinned, onAsk, asking }: BarProps) {
  const { t } = useTranslation('hubLinha');
  const { t: tApp } = useTranslation('hubApp');
  const { aprovados, comAjuste, pendentes, total, hasAjuste } = linhaSummary(linha);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { busy, error } = actions;
  const barError = error?.scope === 'linha' && !asking ? error : null;

  async function approve() {
    if (await actions.approveLinha()) toast.success(tApp('linha.approvedToast'));
    else toastActionError(actions, t('erroAcao'));
  }

  async function sendAjustes() {
    if (await actions.sendAjustesLinha()) toast.success(tApp('linha.sentBackToast'));
    else toastActionError(actions, t('erroAcao'));
  }

  async function askAdjustments() {
    const result = await actions.askAdjustments();
    if (result === 'sent') toast.success(tApp('linha.sentBackToast'));
    else if (result === 'failed') toastActionError(actions, t('erroAcao'));
    else onAsk();
  }

  const content = (
    <div className={`hub-app-linha-bar${pinned ? ' hub-app-linha-bar--pinned' : ''}`}>
      {barError && (
        <p role="alert" className="hub-app-approval__error">
          {barError.message}
        </p>
      )}
      <p className="hub-app-linha-bar__hint">
        {t('progresso', { a: aprovados, total })}
        {comAjuste > 0 && t('progressoAjustes', { n: comAjuste })}
      </p>
      {!hasAjuste && pendentes > 0 && (
        <p className="hub-app-linha-bar__hint">{t('aprovarPendentesAviso')}</p>
      )}
      <div className="hub-app-approval__actions">
        {hasAjuste ? (
          <button
            type="button"
            className="hub-app-approval__btn hub-app-approval__btn--primary"
            disabled={busy}
            onClick={() => void sendAjustes()}
          >
            {t('enviarAjustesLinha')}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="hub-app-approval__btn"
              disabled={busy}
              onClick={() => void askAdjustments()}
            >
              {t('pedirAjustes')}
            </button>
            <button
              type="button"
              className="hub-app-approval__btn hub-app-approval__btn--primary"
              disabled={busy}
              onClick={() => (pendentes > 0 ? setConfirmOpen(true) : void approve())}
            >
              {t('aprovar')}
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {pinned ? <BottomActionBar aboveTabBar>{content}</BottomActionBar> : content}
      <PhoneConfirmSheet
        open={confirmOpen}
        title={tApp('linha.approveConfirmTitle')}
        message={t('aprovarPendentesAviso')}
        actions={[
          {
            label: t('aprovar'),
            onSelect: () => {
              setConfirmOpen(false);
              void approve();
            },
          },
        ]}
        onCancel={() => setConfirmOpen(false)}
        cancelLabel={t('cancelar')}
      />
    </>
  );
}

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  text: string;
  onTextChange: (text: string) => void;
  actions: LinhaActions;
  /** Off once the linha is decided or dropped: the text stays, the send goes. */
  editable: boolean;
  /** Sent: the section closes the sheet and clears the text. */
  onSent: () => void;
}

/**
 * "Pedir ajustes" on the whole linha. Lives in the section, outside the bar, so a refetch that
 * decides or drops the linha while the client types keeps the sheet and the text.
 */
export function LinhaAjustesSheet({
  open,
  onOpenChange,
  text,
  onTextChange,
  actions,
  editable,
  onSent,
}: SheetProps) {
  const { t } = useTranslation('hubLinha');
  const { t: tApp } = useTranslation('hubApp');
  // Holds only while the sheet is open (as the web card); the text is kept for reopening.
  useUnsavedWork(open && text.trim() !== '');
  const { busy, error } = actions;

  async function submit() {
    if (await actions.submitAdjustments(text)) {
      onSent();
      toast.success(tApp('linha.sentBackToast'));
    } else toastActionError(actions, t('erroAcao'));
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('pedirAjustes')}
      detents={['large']}
    >
      <GroupedList aria-label={t('ajustesRotulo')}>
        <FormRow
          label={t('ajustesRotulo')}
          textarea={{
            value: text,
            onChange: (e) => onTextChange(e.target.value),
            placeholder: t('ajustesObrigatorio'),
            rows: 5,
            maxLength: 2000,
          }}
        />
      </GroupedList>
      {error?.scope === 'linha' && (
        <p role="alert" className="hub-app-approval__error">
          {error.message}
        </p>
      )}
      {editable && (
        <button
          type="button"
          className="hub-app-button"
          disabled={busy}
          onClick={() => void submit()}
        >
          {busy ? t('salvando') : t('enviarAjustes')}
        </button>
      )}
    </BottomSheet>
  );
}
