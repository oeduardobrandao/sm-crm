import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useHub } from '../../HubContext';
import { parseOcorrencia } from '../../hooks/useAgendaList';
import { compactHubToken } from '../../lib/hubLinks';
import { getScrollY, scrollToY } from '../ui/scroller';
import { AgendaAppPage } from './AgendaAppPage';
import { EventoAppPage } from './EventoAppPage';

/**
 * App mode `agenda`: the list, or the Evento screen for a valid `?ocorrencia=` (ruling 2).
 * One route for both, so this stays mounted across them and keeps the list's place: the
 * "Anteriores" open state and the scroll offset saved when a row is tapped (ruling 14).
 */
export function AgendaRoute() {
  const { bootstrap, token, workspace } = useHub();
  const [searchParams] = useSearchParams();
  const alvo = parseOcorrencia(searchParams.get('ocorrencia'));
  const [anterioresAbertos, setAnterioresAbertos] = useState(false);
  const savedY = useRef<number | null>(null);

  const saveScroll = useCallback(() => {
    savedY.current = getScrollY();
  }, []);
  const toggleAnteriores = useCallback(() => setAnterioresAbertos((v) => !v), []);

  // Back from Evento: the shell's ScrollReset is keyed on the pathname, which does not change
  // here, so restore the list's offset ourselves (0 for a cold deep link). A parent layout
  // effect runs after the list's own, so the restored position is painted in the first frame.
  const prevAlvo = useRef(alvo);
  useLayoutEffect(() => {
    const was = prevAlvo.current;
    prevAlvo.current = alvo;
    if (was !== null && alvo === null) {
      scrollToY(savedY.current ?? 0);
      // One restore per row tap: an Evento reached another way returns to the top.
      savedY.current = null;
    }
  }, [alvo]);

  // Ruling 9: a push or link to a section the plan does not include lands on Início.
  if (bootstrap.feature_agenda !== true) {
    return <Navigate to={`/${workspace}/hub/${compactHubToken(token)}`} replace />;
  }
  if (alvo !== null) return <EventoAppPage key={alvo} alvo={alvo} />;
  return (
    <AgendaAppPage
      anterioresAbertos={anterioresAbertos}
      onToggleAnteriores={toggleAnteriores}
      onOpenEvento={saveScroll}
    />
  );
}
