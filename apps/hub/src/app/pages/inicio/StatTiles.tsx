import { useTranslation } from 'react-i18next';

interface Props {
  thisMonthCount: number;
  /** Whole percent, null when nothing was decided yet. */
  approvalRate: number | null;
}

export function StatTiles({ thisMonthCount, approvalRate }: Props) {
  const { t } = useTranslation('hubApp');
  return (
    <div className="hub-app-tiles">
      <div className="hub-app-tile">
        <span className="hub-app-tile__value">{thisMonthCount}</span>
        <span className="hub-app-tile__label">{t('home.postsThisMonth')}</span>
      </div>
      <div className="hub-app-tile">
        <span className="hub-app-tile__value">
          {approvalRate === null ? '—' : `${approvalRate}%`}
        </span>
        <span className="hub-app-tile__label">{t('home.approvalRate')}</span>
      </div>
    </div>
  );
}
