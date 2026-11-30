import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KitLabelsProvider, type KitLabels } from '@mesaas/ios-kit';
import './hub-app.css';

export function AppProviders({ children }: { children: ReactNode }) {
  const { t } = useTranslation('hubApp');
  const labels = useMemo<KitLabels>(
    () => ({
      close: t('kit.close'),
      expand: t('kit.expand'),
      collapse: t('kit.collapse'),
      clear: t('kit.clear'),
      showResults: (n) => t('kit.showResults', { n }),
      selectedCount: (n) => t('kit.selectedCount', { n }),
    }),
    [t],
  );
  return <KitLabelsProvider labels={labels}>{children}</KitLabelsProvider>;
}
