import { AgencyLogo } from './AgencyLogo';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { bigFontSize } from './sizing';
import type { Slide } from './slides';

/** The year mark on the summary card's edge (decorative, the same in both languages). */
function YearMark({ year }: { year: number }) {
  return (
    <span className="rw-d rw-summary-mark" aria-hidden="true">
      REWIND {year}
    </span>
  );
}

/**
 * The post's media, whole: the image keeps its own aspect ratio (Instagram's 1.91:1 to 9:16, or
 * anything else) inside the card's width and the height the slide can spare, never cropped. Until
 * it loads (and with no image or a broken one) a placeholder box holds the space.
 */
function Thumb({ url, tipo }: { url?: string; tipo: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'broken'>('loading');
  const showImg = Boolean(url) && state !== 'broken';
  const ready = showImg && state === 'ready';
  return (
    <div className={ready ? 'rw-thumb rw-thumb--media' : 'rw-thumb rw-thumb--empty'}>
      {showImg ? (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onLoad={() => setState('ready')}
          onError={() => setState('broken')}
        />
      ) : null}
      <span className="rw-chip">{tipo}</span>
    </div>
  );
}

export function SlideView({
  slide,
  year,
  actions,
}: {
  slide: Slide;
  year: number;
  /** The summary's buttons, rendered by the player. */
  actions?: ReactNode;
}) {
  switch (slide.kind) {
    case 'intro':
      return (
        <div className="rw-col rw-intro" style={{ gap: 14 }}>
          <span className="rw-eyebrow">{slide.eyebrow}</span>
          <h1 className="rw-d rw-big" style={{ fontSize: bigFontSize(slide.big) }}>
            {slide.big}
          </h1>
          <p className="rw-d rw-intro-title">{slide.title}</p>
          <p className="rw-body">
            {slide.agencyLogo ? <AgencyLogo src={slide.agencyLogo} /> : null}
            {slide.body}
          </p>
        </div>
      );
    case 'number':
      return (
        <div className="rw-col" style={{ gap: 12 }}>
          <span className="rw-eyebrow">{slide.eyebrow}</span>
          <h2 className="rw-d rw-big" style={{ fontSize: bigFontSize(slide.big) }}>
            {slide.big}
          </h2>
          <div className="rw-d rw-unit">{slide.unit}</div>
          {slide.bars ? <BarsView bars={slide.bars} /> : null}
          {slide.body ? <p className="rw-body">{slide.body}</p> : null}
          {slide.note ? <p className="rw-note">{slide.note}</p> : null}
        </div>
      );
    case 'rank':
      return (
        <div className="rw-col" style={{ gap: 18 }}>
          <h2 className="rw-d rw-h2">{slide.title}</h2>
          <ol className="rw-rows" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {slide.rows.map((r, k) => (
              <li key={`${k}-${r.label}`} className="rw-row">
                <span className="rw-d rw-pos" aria-hidden="true">
                  {k + 1}
                </span>
                <span className="rw-label">{r.label}</span>
                <span className="rw-value">{r.value}</span>
                <span className="rw-track" aria-hidden="true">
                  <i
                    style={
                      {
                        width: `${r.pct}%`,
                        ...(r.color ? { '--rw-bar-color': r.color } : {}),
                      } as CSSProperties
                    }
                  />
                </span>
              </li>
            ))}
          </ol>
          {slide.body ? (
            <p className="rw-body" style={{ marginTop: 0, fontSize: 15 }}>
              {slide.body}
            </p>
          ) : null}
          {slide.note ? <p className="rw-note">{slide.note}</p> : null}
        </div>
      );
    case 'top':
      return (
        <div className="rw-col" style={{ gap: 16 }}>
          <h2 className="rw-d rw-h2">{slide.title}</h2>
          <div className="rw-foil rw-top-card">
            <Thumb url={slide.thumbnailUrl} tipo={slide.tipo} />
            <p className="rw-caption">{slide.caption}</p>
            <div className="rw-top-stats">
              {slide.stats.map((st) => (
                <div key={st.label}>
                  <span className="rw-d">{st.value}</span>
                  <span>{st.label}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="rw-body" style={{ marginTop: 0, fontSize: 15 }}>
            {slide.body}
          </p>
        </div>
      );
    case 'persona':
      return (
        <div className="rw-col" style={{ gap: 16 }}>
          <span className="rw-eyebrow">{slide.eyebrow}</span>
          <h2 className="rw-d rw-persona-title">{slide.title}</h2>
          <p className="rw-body" style={{ marginTop: 0 }}>
            {slide.body}
          </p>
          {slide.traits.length ? (
            <div className="rw-traits">
              {slide.traits.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          ) : null}
        </div>
      );
    case 'summary':
      return (
        <div className="rw-col" style={{ gap: 16 }}>
          <div className="rw-foil rw-summary-card">
            <YearMark year={year} />
            <div className="rw-summary-head">
              <span>{slide.eyebrow}</span>
              <span className="rw-d">{slide.title}</span>
            </div>
            <div className="rw-summary-grid">
              {slide.stats.map((st) => (
                <div key={st.label}>
                  <span>{st.label}</span>
                  <span className="rw-d">{st.value}</span>
                </div>
              ))}
            </div>
            {slide.foot ? (
              <div className="rw-summary-foot">
                {slide.agencyLogo ? <AgencyLogo src={slide.agencyLogo} /> : null}
                {slide.foot}
              </div>
            ) : null}
          </div>
          {actions}
        </div>
      );
  }
}

function BarsView({ bars }: { bars: { label: string; value: number; highlight: boolean }[] }) {
  const max = Math.max(...bars.map((b) => b.value), 1);
  return (
    <div className="rw-bars" aria-hidden="true">
      {bars.map((b, k) => (
        <div key={k}>
          <i
            data-on={b.highlight ? 'true' : 'false'}
            style={{ height: `${Math.max(4, Math.round((b.value / max) * 100))}%` }}
          />
          <span>{b.label}</span>
        </div>
      ))}
    </div>
  );
}
