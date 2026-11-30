import { createContext, useContext, useMemo, type ReactNode } from 'react';

export interface KitLabels {
  close: string;
  expand: string;
  collapse: string;
  clear: string;
  showResults: (count: number) => string;
  selectedCount: (count: number) => string;
}

export const DEFAULT_KIT_LABELS: KitLabels = {
  close: 'Fechar',
  expand: 'Expandir',
  collapse: 'Recolher',
  clear: 'Limpar',
  showResults: (n) => `Ver ${n}`,
  selectedCount: (n) => `${n} selecionados`,
};

const KitLabelsContext = createContext<KitLabels>(DEFAULT_KIT_LABELS);

/** Overrides the kit's built-in strings for a subtree (context flows through portals).
 * Nested providers merge over their parent. */
export function KitLabelsProvider({
  labels,
  children,
}: {
  labels: Partial<KitLabels>;
  children: ReactNode;
}) {
  const parent = useContext(KitLabelsContext);
  const value = useMemo(() => ({ ...parent, ...labels }), [parent, labels]);
  return <KitLabelsContext.Provider value={value}>{children}</KitLabelsContext.Provider>;
}

export function useKitLabels(): KitLabels {
  return useContext(KitLabelsContext);
}
