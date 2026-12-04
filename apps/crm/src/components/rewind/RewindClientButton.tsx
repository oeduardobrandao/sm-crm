// "Rewind 2026" on the client page, while the switch is on.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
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

export function RewindClientButton({ clienteId }: { clienteId: number }) {
  const action = useRewindClientAction(clienteId);
  if (!action) return null;
  return (
    <Button asChild variant="outline" size="sm" className="mb-0">
      <Link to={action.to}>
        <Sparkles aria-hidden="true" />
        {action.label}
      </Link>
    </Button>
  );
}
