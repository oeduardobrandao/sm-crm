import { useState } from 'react';
import { useHub } from '../../HubContext';
import { useReadOnly } from '../../shell/useReadOnly';
import { useAgendaActions } from '../../hooks/useAgendaActions';
import type { HubAgendaItem } from '../../types';
import { AgendaCardView } from './AgendaCardView';
import { RemarcarDialog } from './RemarcarDialog';

export { localeDe, selo, textoQuando, type T } from './AgendaCardView';

interface AgendaCardProps {
  item: HubAgendaItem;
  token: string;
  /** Snapshot of "now" from the page, so every card agrees on past/future. */
  agora: number;
  highlighted?: boolean;
}

/** The Hub's card: `AgendaCardView` wired to hub-agenda and the Hub's query cache. */
export function AgendaCard({ item, token, agora, highlighted = false }: AgendaCardProps) {
  const { bootstrap } = useHub();
  const readOnly = useReadOnly();
  const [remarcarAberto, setRemarcarAberto] = useState(false);
  const { responder, cancelarPedido, baixarIcs, icsUrl, recarregar } = useAgendaActions(
    item,
    token,
  );

  return (
    <>
      <AgendaCardView
        item={item}
        agora={agora}
        highlighted={highlighted}
        icsUrl={icsUrl}
        // With client login a plain link carries no session header: fetch it instead.
        onBaixarIcs={bootstrap.require_login ? baixarIcs : undefined}
        onResponder={(resposta) => responder(resposta)}
        somenteLeitura={readOnly}
        onRemarcar={readOnly ? undefined : () => setRemarcarAberto(true)}
        onCancelarRemarcacao={readOnly ? undefined : cancelarPedido}
      />
      {remarcarAberto && !readOnly && (
        <RemarcarDialog
          item={item}
          token={token}
          onClose={() => setRemarcarAberto(false)}
          onErro={recarregar}
        />
      )}
    </>
  );
}
