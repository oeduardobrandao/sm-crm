import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHubRewind } from '../../hooks/useHubRewind';

/** Home card while the agency has published the client's rewind. Nothing otherwise. */
export function RewindHomeCard({ base }: { base: string }) {
  const { t } = useTranslation('hubHome');
  const { query } = useHubRewind();
  const rewind = query.data;
  if (!rewind) return null;
  return (
    <Link
      to={`${base}/rewind`}
      className="hub-fade-up hub-card w-full flex items-center gap-4 p-5 text-left group transition-shadow hover:shadow-sm"
    >
      <span
        className="flex items-center justify-center w-10 h-10 rounded-full flex-shrink-0"
        style={{ background: 'var(--hub-acc)', color: 'var(--hub-acc-fg)' }}
      >
        <Sparkles size={18} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-[16px] tracking-tight hub-txt">
          {t('home.rewind.title', { year: rewind.year })}
        </span>
        <span className="block text-[13px] hub-tx2 mt-0.5">{t('home.rewind.body')}</span>
      </span>
      <span className="hidden sm:inline text-sm font-semibold hub-txt">{t('home.rewind.cta')}</span>
      <ArrowRight
        size={16}
        className="hub-tx3 group-hover:translate-x-0.5 transition-transform flex-shrink-0"
        aria-hidden="true"
      />
    </Link>
  );
}
