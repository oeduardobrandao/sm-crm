import { useCallback, useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseIdeiaParam } from '../../lib/ideiaView';
import { getScrollY, scrollToY } from '../ui/scroller';
import { IdeiaAppPage } from './IdeiaAppPage';
import { IdeiasAppPage } from './IdeiasAppPage';

/**
 * App mode `ideias`: the list, or the Ideia screen for a valid `?ideia=` (ruling 1). One
 * route for both, so this stays mounted across them and keeps the list's scroll offset,
 * saved when a row is tapped and restored when the param goes away.
 */
export function IdeiasRoute() {
  const [searchParams] = useSearchParams();
  const alvo = parseIdeiaParam(searchParams.get('ideia'));
  const savedY = useRef<number | null>(null);

  const saveScroll = useCallback(() => {
    savedY.current = getScrollY();
  }, []);

  // Back from Ideia: list and Ideia share a pathname, so the shell's ScrollReset never fires;
  // restore the list's offset here (0 for a cold deep link). A parent layout effect runs after
  // the list's own, so the restored position is painted in the first frame.
  const prevAlvo = useRef(alvo);
  useLayoutEffect(() => {
    const was = prevAlvo.current;
    prevAlvo.current = alvo;
    if (was !== null && alvo === null) {
      scrollToY(savedY.current ?? 0);
      // One restore per row tap: an Ideia reached another way returns to the top.
      savedY.current = null;
    }
  }, [alvo]);

  if (alvo !== null) return <IdeiaAppPage key={alvo} ideiaId={alvo} />;
  return <IdeiasAppPage onOpenIdeia={saveScroll} />;
}
