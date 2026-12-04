// The "Rewind 2026" row of the client menu in the phone shell, while the switch is on.
import { useTranslation } from 'react-i18next';
import { rewindYearNow, useRewindList } from '@/pages/rewind/useRewind';

export function useRewindClientAction(clienteId: number): { label: string; to: string } | null {
  const { t } = useTranslation('rewind');
  const list = useRewindList();
  if (!list.isSuccess) return null;
  const year =
    list.data.find((r) => r.scope === 'cliente' && r.cliente_id === clienteId)?.year ??
    list.data[0]?.year ??
    rewindYearNow();
  return { label: t('crm.clientAction', { year }), to: `/rewind/cliente/${clienteId}` };
}
