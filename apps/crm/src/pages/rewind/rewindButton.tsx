import type { RewindButtonProps } from '@mesaas/rewind';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

/** The player's summary buttons, drawn with the CRM's Button in the slide's own colours. */
export function renderRewindButton({
  variant,
  onClick,
  disabled,
  busy,
  children,
}: RewindButtonProps) {
  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      variant={variant === 'primary' ? 'default' : 'outline'}
      className={
        variant === 'primary'
          ? 'mb-0 h-[46px] flex-1 rounded-full border-0 bg-[var(--rw-fg)] text-[15px] font-bold text-[var(--rw-bg)] hover:bg-[var(--rw-fg)] hover:opacity-90'
          : 'mb-0 h-[46px] rounded-full border-[1.5px] border-[var(--rw-fg)] bg-transparent px-[18px] text-[15px] font-bold text-[var(--rw-fg)] hover:bg-white/10 hover:text-[var(--rw-fg)]'
      }
    >
      {busy ? <Spinner size="sm" className="border-current border-t-transparent" /> : null}
      {children}
    </Button>
  );
}
