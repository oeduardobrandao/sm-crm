import { useCallback, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../../HubContext';
import { useReadOnly } from '../../../shell/useReadOnly';
import { hubLinhasQuery } from '../../../queries';
import { splitLinhas } from '../../../lib/linhaView';
import type { HubLinha } from '../../../types';
import { LinhaSection } from './LinhaSection';

/**
 * The Linha editorial segment of the app's Aprovações. Linhas waiting for the client come
 * first; decided ones of past months sit under "Anteriores", collapsed. A section with an open
 * sheet or an unsent draft stays on screen (as last seen, read only) when a refetch drops its
 * linha or moves it under the collapsed "Anteriores".
 */
export function LinhaSegment() {
  const { t } = useTranslation('hubLinha');
  const { token, bootstrap } = useHub();
  const { data, isLoading, isError } = useQuery(hubLinhasQuery(token));
  const readOnly = useReadOnly();
  const [showPrevious, setShowPrevious] = useState(false);
  const [held, setHeld] = useState<ReadonlySet<string>>(() => new Set());
  const lastSeen = useRef(new Map<string, HubLinha>());

  const linhas = data?.linhas;
  const { main, previous } = useMemo(() => splitLinhas(linhas ?? []), [linhas]);
  // Idempotent last-seen cache, written during render on purpose.
  for (const l of linhas ?? []) lastSeen.current.set(l.id, l);
  const agencia = bootstrap?.workspace?.name ?? '';
  // The bar pins above the tab bar, so two editable sections would stack their bars.
  // Staff never gets a bar, so nothing pins (and no spacer is left at the end).
  const pinned = !readOnly && main.filter((l) => l.status === 'enviada').length === 1;

  const holdChange = useCallback((id: string, isHeld: boolean) => {
    setHeld((prev) => {
      if (prev.has(id) === isHeld) return prev;
      const next = new Set(prev);
      if (isHeld) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  if (isLoading) return <div aria-busy="true" />;
  if (isError && data === undefined) {
    return (
      <p role="alert" className="hub-app-approvals__empty">
        {t('erroCarregar')}
      </p>
    );
  }

  const present = new Set((linhas ?? []).map((l) => l.id));
  const gone = [...held]
    .filter((id) => !present.has(id))
    .map((id) => lastSeen.current.get(id))
    .filter((l): l is HubLinha => l !== undefined);
  const previousShown = previous.filter((l) => showPrevious || held.has(l.id));

  const section = (linha: HubLinha, opts: { pinnedBar?: boolean; stale?: boolean } = {}) => (
    <LinhaSection
      key={linha.id}
      linha={linha}
      token={token}
      agencia={agencia}
      pinnedBar={opts.pinnedBar === true}
      stale={opts.stale}
      onHoldChange={(isHeld) => holdChange(linha.id, isHeld)}
    />
  );

  // One flat keyed list: a linha that moves between groups keeps its section (and its draft).
  const children = [
    ...main.map((l) => section(l, { pinnedBar: pinned && l.status === 'enviada' })),
    ...gone.map((l) => section(l, { stale: true })),
    previous.length > 0 && (
      <GroupedList key="anteriores" aria-label={t('anteriores')}>
        <Cell
          label={t('anteriores')}
          value={String(previous.length)}
          chevron
          aria-expanded={showPrevious}
          onClick={() => setShowPrevious((v) => !v)}
        />
      </GroupedList>
    ),
    ...previousShown.map((l) => section(l)),
  ];

  return (
    <div className="hub-app-approvals__list">
      {main.length === 0 && gone.length === 0 && (
        <p className="hub-app-approvals__empty">{t('vazio')}</p>
      )}
      {children}
      {/* The pinned bar covers the end of the list: room for it, after everything else. */}
      {pinned && <div aria-hidden="true" className="hub-app-linha-bar-spacer" />}
    </div>
  );
}
