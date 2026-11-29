import { useTranslation } from 'react-i18next';
import type { StaffSessionEndedSource } from '../lib/staffSessionEnded';

/**
 * Shown in place of the portal when a team member's session was refused. Only a CRM session is
 * reopened from the CRM; an e-mail code session (account or per-link) is signed in again.
 */
export function StaffSessionEnded({
  workspaceName,
  source = 'crm',
  onContinue,
}: {
  workspaceName?: string | null;
  source?: StaffSessionEndedSource;
  onContinue: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto w-full max-w-[420px] min-h-screen box-border flex flex-col items-center justify-center gap-6 px-6 text-center">
      {workspaceName && <span className="text-[14px] hub-tx2">{workspaceName}</span>}
      <div className="flex flex-col gap-2">
        <h1 className="m-0 font-display text-[28px] font-medium tracking-tight hub-txt">
          {t('hub.staff.ended.title')}
        </h1>
        <p className="m-0 leading-normal hub-tx2">
          {t(source === 'crm' ? 'hub.staff.ended.body' : 'hub.staff.ended.bodyLogin')}
        </p>
      </div>
      <div className="flex flex-col gap-2 w-full">
        <button
          type="button"
          onClick={onContinue}
          className="w-full min-h-[48px] rounded-xl px-4 text-[15px] font-semibold hub-btn-primary"
        >
          {t('hub.staff.ended.continue')}
        </button>
        <p className="m-0 text-[14px] leading-normal hub-tx2">
          {t('hub.staff.ended.continueHint')}
        </p>
      </div>
    </div>
  );
}
