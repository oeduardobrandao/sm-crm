// The dark Rewind promo card (CRM dashboard banner, Hub Início web and app), from the approved
// mockups. Inline styles only, so it needs neither the player's CSS nor the display font: any
// page can show it without loading the Rewind chunk. This entry is the light one: it never
// reaches the copy catalogs, the player, its CSS or the display font (rewindEntries.test.ts).
import type { CSSProperties, ReactNode } from 'react';
import type { PromoTheme } from './src/theme';

export { promoTheme, type PromoTheme } from './src/theme';
export { normalizeRewindLang, type RewindLang } from './src/lang';

const RINGS =
  'repeating-radial-gradient(circle, #ffbf30 0 22px, #ff5c9a 22px 44px, transparent 44px 70px, #42c8f5 70px 88px, transparent 88px 110px)';

export interface RewindPromoCardProps {
  theme: PromoTheme;
  eyebrow: string;
  title: string;
  body?: string;
  /** The host's buttons. */
  actions: ReactNode;
  /** Buttons to the right of the text (wide banner) or under it (card). */
  layout?: 'row' | 'stack';
  titleId?: string;
  className?: string;
}

export function RewindPromoCard({
  theme,
  eyebrow,
  title,
  body,
  actions,
  layout = 'stack',
  titleId,
  className,
}: RewindPromoCardProps) {
  const row = layout === 'row';
  const root: CSSProperties = {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 12,
    background: theme.bg,
    color: theme.fg,
    padding: row ? '22px 24px' : 20,
    display: 'flex',
    flexDirection: row ? 'row' : 'column',
    flexWrap: row ? 'wrap' : undefined,
    alignItems: row ? 'center' : 'stretch',
    gap: row ? 20 : 6,
    isolation: 'isolate',
  };
  return (
    <section aria-labelledby={titleId} className={className} style={root} data-rewind-promo="">
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: 440,
          height: 440,
          borderRadius: '50%',
          right: row ? -150 : -200,
          top: -250,
          background: RINGS,
          filter: 'blur(13px)',
          zIndex: -1,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          flex: row ? '1 1 280px' : undefined,
          minWidth: 0,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: theme.eyebrow }}>{eyebrow}</span>
        <span
          id={titleId}
          role="heading"
          aria-level={2}
          style={{
            fontSize: row ? 22 : 24,
            fontWeight: 800,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
            maxWidth: row ? undefined : 260,
          }}
        >
          {title}
        </span>
        {body ? (
          <span style={{ fontSize: 13, lineHeight: 1.4, color: theme.muted }}>{body}</span>
        ) : null}
      </div>
      <div
        style={{
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
          marginTop: row ? 0 : 8,
        }}
      >
        {actions}
      </div>
    </section>
  );
}
