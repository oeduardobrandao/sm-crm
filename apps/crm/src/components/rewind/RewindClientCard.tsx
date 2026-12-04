// "Rewind 2026" card on the client's Visão geral (approved mockup): status badge, one line and
// "Gerar Rewind" (or "Revisar Rewind" once it exists). Only while the switch is on: any failure
// of the list hides it. A client with fewer than 12 posts in the year gets the "not enough data"
// line instead of the review screen (422 `not_enough_data`).
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { generateRewind, rewindErrorCode } from '@/store/rewind';
import {
  REWIND_LIST_KEY,
  generateErrorKey,
  rewindKey,
  rewindYearNow,
  useRewindList,
} from '@/pages/rewind/useRewind';

export function RewindClientCard({ clienteId }: { clienteId: number }) {
  const { t } = useTranslation('rewind');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useRewindList();
  const item = list.data
    ?.filter((r) => r.scope === 'cliente' && r.cliente_id === clienteId)
    .sort((a, b) => b.year - a.year)[0];
  const generate = useMutation({
    mutationFn: () => generateRewind({ scope: 'cliente', cliente_id: clienteId }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(rewindKey(fresh.id), fresh);
      void queryClient.invalidateQueries({ queryKey: REWIND_LIST_KEY });
      navigate(`/rewind/cliente/${clienteId}`);
    },
  });

  if (!list.isSuccess) return null;
  const year = item?.year ?? list.data[0]?.year ?? rewindYearNow();
  const code = generate.isError ? rewindErrorCode(generate.error) : null;
  const notEnough = code === 'not_enough_data';
  const status = !item
    ? { label: t('crm.statusNone'), variant: 'neutral' as const }
    : item.status === 'published'
      ? { label: t('crm.statusPublished'), variant: 'success' as const }
      : { label: t('crm.statusDraft'), variant: 'warning' as const };

  return (
    <section
      aria-labelledby="rewind-client-card-title"
      className="card flex flex-col gap-2.5"
      style={{ marginBottom: '1.5rem' }}
      data-testid="rewind-client-card"
    >
      <div className="flex items-center gap-2">
        <h3 id="rewind-client-card-title" className="flex-1 text-base font-bold">
          {t('crm.clientAction', { year })}
        </h3>
        <Badge variant={status.variant}>{status.label}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {generate.isError ? t(generateErrorKey(code)) : t('crm.clientCardBody')}
      </p>
      {item ? (
        <Button asChild className="mb-0 self-start">
          <Link to={`/rewind/cliente/${clienteId}`}>{t('crm.reviewCta')}</Link>
        </Button>
      ) : notEnough ? null : (
        <Button
          className="mb-0 self-start"
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          aria-busy={generate.isPending || undefined}
        >
          {generate.isPending ? t('crm.generating') : t('crm.generateCta')}
        </Button>
      )}
    </section>
  );
}
