import { Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Read-only strip for a team member viewing a client's Hub. Writes are blocked elsewhere. */
export function AppStaffBanner({ nome }: { nome: string }) {
  const { t } = useTranslation('hubApp');
  return (
    <div className="hub-app-banner" role="status" aria-label={t('staff.label')}>
      <Eye aria-hidden="true" size={16} style={{ flexShrink: 0 }} />
      <span>
        {t('staff.banner')} <strong>{nome}</strong>
      </span>
    </div>
  );
}
