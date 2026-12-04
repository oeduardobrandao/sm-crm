import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The page around the player: a title, a back link and the controls. */
export function RewindPanel({
  title,
  subtitle,
  onBack,
  children,
  wide,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  children: ReactNode;
  /** The review screen's two columns. */
  wide?: boolean;
}) {
  const { t } = useTranslation('rewind');
  return (
    <div className={`mx-auto flex w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} flex-col gap-5 py-2`}>
      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-1" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {t('crm.back')}
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function RewindPanelMessage({ children, tone }: { children: ReactNode; tone?: 'warn' }) {
  return (
    <p
      role={tone === 'warn' ? 'alert' : undefined}
      className={
        tone === 'warn' ? 'text-sm text-[var(--danger-text)]' : 'text-sm text-muted-foreground'
      }
    >
      {children}
    </p>
  );
}
