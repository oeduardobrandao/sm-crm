// The Rewind player: a full-screen takeover that taps through the slides. It knows nothing about
// the app around it (no router, no data fetching): the host passes the snapshot and decides what
// "close" and "share" do. Rendered into document.body through a portal, after mount, so a
// transformed ancestor (the Hub's fade-up, the CRM shell) never traps its position: fixed.
import './fonts';
import './rewind.css';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ensureDisplayFont } from './fonts';
import { rt, type RewindLang } from './i18n';
import { AgencyLogo } from './AgencyLogo';
import { MesaasLogo } from './MesaasLogo';
import { renderShareCard, shareFilename } from './shareCard';
import { SlideView } from './SlideView';
import { buildHeader, buildSlides, type RewindViewer, type SummarySlide } from './slides';
import { ART_LAYOUTS, HOLO, resolveThemes } from './theme';
import { HOLD_MS, STORY_MS } from './constants';
import type { RewindSnapshot } from './types';

/** What the person chose on the last screen's share sheet. */
export type RewindShareMode = 'share' | 'save';

export interface RewindShareFile {
  blob: Blob;
  /** The same PNG as a `data:` URL (the Mesaas Hub shell takes files by URL). */
  dataUrl: string;
  filename: string;
}

/** A button the host app renders with its own primitive. */
export interface RewindButtonProps {
  variant: 'primary' | 'secondary';
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  children: ReactNode;
}

export interface RewindPlayerProps {
  snapshot: RewindSnapshot;
  hiddenSlides?: readonly string[] | null;
  viewer: RewindViewer;
  lang: RewindLang;
  /** Full screen: required. Inline: optional (no close button without it). */
  onClose?: () => void;
  /**
   * Called synchronously inside the click on "Compartilhar imagem" or "Salvar na galeria" (the
   * share sheet of the last screen), with the image already drawn (it is prepared when the
   * summary opens), so the host keeps the user activation that `navigator.share({ files })`
   * needs on iOS. Omit it and the summary has no share button.
   */
  onShare?: (file: RewindShareFile, mode: RewindShareMode) => unknown;
  /**
   * Inline preview (the CRM review screen): rendered in place, filling its parent, with no
   * portal, no scroll lock and no focus grab; arrow keys work while focus is inside it.
   */
  inline?: boolean;
  /** The host app's button primitive. Without it the player draws its own. */
  renderButton?: (props: RewindButtonProps) => ReactNode;
  /** Slide to start on (the CRM review screen opens a chosen screen). */
  initialIndex?: number;
}

const STAGE_W = 405;
const STAGE_H = 720;

function styleObject(css: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const decl of css.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const key = decl
      .slice(0, i)
      .trim()
      .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    out[key] = decl.slice(i + 1).trim();
  }
  return out as CSSProperties;
}

function DefaultButton({ variant, onClick, disabled, busy, children }: RewindButtonProps) {
  return (
    <button
      type="button"
      className={`rw-btn${variant === 'primary' ? ' rw-btn--primary' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
    >
      {children}
    </button>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none">
      <path
        d="M6 6l12 12M18 6L6 18"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PauseIcon({ paused }: { paused: boolean }) {
  return paused ? (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <rect x="6" y="4" width="4.2" height="16" rx="1.2" />
      <rect x="13.8" y="4" width="4.2" height="16" rx="1.2" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <circle cx="5" cy="12" r="2.1" />
      <circle cx="12" cy="12" r="2.1" />
      <circle cx="19" cy="12" r="2.1" />
    </svg>
  );
}

/**
 * The story clock: calls `onDone` after `ms` of running time. Pausing banks what is left, and a
 * new `resetKey` (another screen) starts the count again. One clock in JS: the progress bar's
 * fill is only its picture (reduced motion turns every CSS animation off).
 */
function useStoryClock(run: boolean, resetKey: unknown, ms: number, onDone: () => void) {
  const remaining = useRef(ms);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    remaining.current = ms;
  }, [resetKey, ms]);
  useEffect(() => {
    if (!run) return;
    const start = Date.now();
    const t = setTimeout(
      () => {
        remaining.current = ms;
        done.current();
      },
      Math.max(0, remaining.current),
    );
    return () => {
      clearTimeout(t);
      remaining.current = Math.max(0, remaining.current - (Date.now() - start));
    };
  }, [run, resetKey, ms]);
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const on = () => setHidden(document.visibilityState === 'hidden');
    on();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return hidden;
}

type ShareState =
  | { status: 'idle'; key: string }
  | { status: 'preparing'; key: string }
  | { status: 'ready'; key: string; file: RewindShareFile }
  | { status: 'error'; key: string };

/** Share images kept in memory (a few MB each). */
const SHARE_CACHE_MAX = 3;

export function RewindPlayer(props: RewindPlayerProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  if (props.inline) return <PlayerBody {...props} />;
  return createPortal(<PlayerBody {...props} />, document.body);
}

/** The subject's logo in the header ring, or the initials when there is none or it fails. */
function HeaderAvatar({ logo, initials }: { logo: string | null; initials: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (logo && failed !== logo) {
    return (
      <span className="rw-avatar-logo">
        <img src={logo} alt="" crossOrigin="anonymous" onError={() => setFailed(logo)} />
      </span>
    );
  }
  return <span className="rw-d">{initials}</span>;
}

/**
 * The root and the frame never scroll: the art reaches far past the stage, so any scroll offset
 * (a focus pulling an element into view, a keyboard scroll) shows it blown up and pushes the slide
 * off screen. `overflow: clip` forbids it where supported; this snaps it back elsewhere.
 */
export function pinScroll(e: { currentTarget: HTMLElement }) {
  const el = e.currentTarget;
  if (el.scrollTop !== 0) el.scrollTop = 0;
  if (el.scrollLeft !== 0) el.scrollLeft = 0;
}

function PlayerBody({
  snapshot,
  hiddenSlides,
  viewer,
  lang,
  onClose,
  onShare,
  renderButton,
  initialIndex = 0,
  inline = false,
}: RewindPlayerProps) {
  const slides = useMemo(
    () => buildSlides(snapshot, { hiddenSlides, viewer, lang }),
    [snapshot, hiddenSlides, viewer, lang],
  );
  const header = useMemo(() => buildHeader(snapshot, lang), [snapshot, lang]);
  const themes = useMemo(
    () => resolveThemes(snapshot.scope, snapshot.subject.brand_color),
    [snapshot.scope, snapshot.subject.brand_color],
  );
  const n = slides.length;
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, n - 1)));
  const i = Math.min(index, Math.max(0, n - 1));
  const slide = slides[i];
  const theme = themes[slide?.theme ?? 'ink'];
  const grainId = `rw-grain-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: STAGE_H });

  // Fit the 405-wide stage into the frame: by width on tall phones (the stage grows taller), by
  // height on wide screens (a 9:16 column in the middle).
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || STAGE_W;
      const h = el.clientHeight || STAGE_H;
      const scale = Math.min(w / STAGE_W, h / STAGE_H);
      setFit({ scale, height: Math.max(STAGE_H, h / scale) });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Focus in, scroll locked, focus back to the opener on close (full screen only).
  useEffect(() => {
    if (inline) return;
    const opener = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, [inline]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => setSheetOpen(false), [i]);
  useEffect(() => {
    // preventScroll: the sheet is still sliding in from below the root's box, and a plain focus
    // scrolls the root (overflow hidden is still scrollable by script) to bring the button into
    // view, leaving every slide shifted and the art blown up behind it.
    if (sheetOpen)
      sheetRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [sheetOpen]);

  const next = useCallback(() => setIndex((k) => Math.min(Math.min(k, n - 1) + 1, n - 1)), [n]);
  const prev = useCallback(() => setIndex((k) => Math.max(Math.min(k, n - 1) - 1, 0)), [n]);

  // Auto-advance, as in Instagram stories: full screen only (the review screen picks screens by
  // hand), never past the last screen, and off under reduced motion (tap through as before).
  // Paused while held, while the share sheet is open, while the tab is hidden, or by the button.
  const reducedMotion = usePrefersReducedMotion();
  const hidden = useDocumentHidden();
  const [held, setHeld] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const autoplay = !inline && !reducedMotion && i < n - 1;
  const paused = held || sheetOpen || hidden || userPaused;
  useStoryClock(autoplay && !paused, i, STORY_MS, next);

  // Hold to pause: a press on the tap zones pauses until it ends anywhere; a long one is not a tap.
  const pressStart = useRef<number | null>(null);
  const longPress = useRef(false);
  const onPressStart = useCallback((e: { button?: number }) => {
    if (e.button !== undefined && e.button !== 0) return;
    pressStart.current = Date.now();
    longPress.current = false;
    setHeld(true);
  }, []);
  useEffect(() => {
    if (!held) return;
    const end = () => {
      longPress.current = pressStart.current !== null && Date.now() - pressStart.current > HOLD_MS;
      pressStart.current = null;
      setHeld(false);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
    };
  }, [held]);
  const tap = (go: () => void) => () => {
    // Keyboard clicks have no press, so they always go.
    if (longPress.current) {
      longPress.current = false;
      return;
    }
    go();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (inline && !rootRef.current?.contains(document.activeElement)) return;
      if (sheetOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setSheetOpen(false);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prev();
      } else if (e.key === 'Escape' && onClose && !inline) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [next, prev, onClose, inline, sheetOpen]);

  // The share image of the screen on display: drawn when its sheet opens (the menu on any screen),
  // and as soon as the summary is on screen, so its button can share at once. Kept for the last
  // few screens, so reopening the sheet is instant; each image is a few MB, so not for all.
  const summary = slide?.kind === 'summary' ? (slide as SummarySlide) : null;
  const [share, setShare] = useState<ShareState>({ status: 'idle', key: '' });
  const shareCache = useRef(new Map<string, RewindShareFile>());
  const shareKey =
    slide && onShare && (sheetOpen || summary)
      ? `${snapshot.generated_at}|${lang}|${slide.id}`
      : '';
  useEffect(() => {
    if (!shareKey || !slide) return;
    const hit = shareCache.current.get(shareKey);
    if (hit) {
      setShare({ status: 'ready', key: shareKey, file: hit });
      return;
    }
    let alive = true;
    const key = shareKey;
    setShare({ status: 'preparing', key });
    (async () => {
      try {
        await ensureDisplayFont();
        const { blob, dataUrl } = await renderShareCard({
          slide,
          theme: themes[slide.theme],
          lang,
          year: snapshot.year,
          ownerName: header.owner,
          logoUrl: header.logo,
          byline: header.byline,
          initials: header.initials,
          headerAgencyLogoUrl: header.agencyLogo,
        });
        const file = {
          blob,
          dataUrl,
          filename: shareFilename(snapshot, lang, slide.kind === 'summary' ? undefined : slide.id),
        };
        const cache = shareCache.current;
        cache.set(key, file);
        while (cache.size > SHARE_CACHE_MAX) cache.delete(cache.keys().next().value as string);
        if (alive) setShare({ status: 'ready', key, file });
      } catch {
        if (alive) setShare({ status: 'error', key });
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shareKey captures what matters
  }, [shareKey]);
  // Never hand out another screen's image: a state for an old key reads as still preparing.
  const shareNow: ShareState =
    share.key === shareKey ? share : { status: shareKey ? 'preparing' : 'idle', key: shareKey };

  if (!slide) return null;

  const Button = renderButton ?? DefaultButton;
  const actions = summary ? (
    <>
      <div className="rw-actions">
        {onShare ? (
          <Button
            variant="primary"
            busy={shareNow.status === 'preparing'}
            disabled={shareNow.status === 'error'}
            onClick={() => setSheetOpen(true)}
          >
            {rt(lang, 'player.share')}
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => setIndex(0)}>
          {rt(lang, 'player.restart')}
        </Button>
      </div>
      {shareNow.status === 'error' && !sheetOpen ? (
        <p className="rw-share-error" role="alert">
          {rt(lang, 'player.shareError')}
        </p>
      ) : null}
    </>
  ) : null;

  const layout = ART_LAYOUTS[i % ART_LAYOUTS.length];
  const vars = {
    '--rw-bg': theme.bg,
    '--rw-fg': theme.fg,
    '--rw-g1': theme.g1,
    '--rw-g2': theme.g2,
    '--rw-g3': theme.g3,
    '--rw-bar-dim': theme.barDim,
    '--rw-holo': HOLO,
  } as CSSProperties;
  const tag = 'tag' in slide ? slide.tag : undefined;

  return (
    <div
      ref={rootRef}
      className={inline ? 'rw-root rw-root--inline' : 'rw-root'}
      style={vars}
      role={inline ? 'region' : 'dialog'}
      aria-modal={inline ? undefined : true}
      aria-label={`Rewind ${snapshot.year}`}
      tabIndex={-1}
      lang={lang === 'en' ? 'en' : 'pt-BR'}
      data-rewind-slide={slide.id}
      onScroll={pinScroll}
    >
      <div ref={frameRef} className="rw-frame">
        <div
          className="rw-stage"
          style={{
            height: fit.height,
            transform: `translate(-50%, -50%) scale(${fit.scale})`,
          }}
        >
          <div className="rw-art" aria-hidden="true">
            <div className="rw-ground" />
            <div className="rw-ring" style={styleObject(layout[0])} />
            <div className="rw-ring" style={styleObject(layout[1])} />
            <div className="rw-orb" style={styleObject(layout[2])} />
            <div className="rw-band" style={styleObject(layout[3])} />
            <div className="rw-speckle" />
            <svg className="rw-grain" aria-hidden="true">
              <filter id={grainId}>
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.85"
                  numOctaves="2"
                  stitchTiles="stitch"
                />
                <feColorMatrix type="saturate" values="0" />
              </filter>
              <rect width="100%" height="100%" filter={`url(#${grainId})`} />
            </svg>
          </div>

          <div className="rw-progress" aria-hidden="true">
            {slides.map((s, k) => (
              <span
                key={s.id}
                data-on={k < i ? 'true' : k === i ? 'current' : 'false'}
                data-running={k === i && autoplay ? 'true' : undefined}
              >
                {k === i ? (
                  <i
                    className="rw-fill"
                    style={
                      {
                        '--rw-story': `${STORY_MS}ms`,
                        animationPlayState: paused ? 'paused' : 'running',
                      } as CSSProperties
                    }
                  />
                ) : null}
              </span>
            ))}
          </div>

          <div className="rw-header">
            <div className="rw-avatar" aria-hidden="true">
              <HeaderAvatar logo={header.logo} initials={header.initials} />
            </div>
            <div className="rw-who">
              <span>{header.owner}</span>
              <span>
                {header.agencyLogo ? <AgencyLogo src={header.agencyLogo} /> : null}
                {header.byline}
              </span>
            </div>
            <div className="rw-controls">
              {tag ? <span className="rw-tag">{tag}</span> : null}
              {autoplay ? (
                <button
                  type="button"
                  className="rw-icon-btn"
                  aria-label={rt(lang, userPaused ? 'player.play' : 'player.pause')}
                  aria-pressed={userPaused}
                  onClick={() => setUserPaused((p) => !p)}
                >
                  <PauseIcon paused={userPaused} />
                </button>
              ) : null}
              {onShare ? (
                <button
                  type="button"
                  className="rw-icon-btn"
                  aria-label={rt(lang, 'player.more')}
                  aria-haspopup="dialog"
                  aria-expanded={sheetOpen}
                  onClick={() => setSheetOpen(true)}
                >
                  <MoreIcon />
                </button>
              ) : null}
              {onClose ? (
                <button
                  type="button"
                  className="rw-icon-btn rw-close"
                  aria-label={rt(lang, 'player.close')}
                  onClick={onClose}
                >
                  <CloseIcon />
                </button>
              ) : null}
            </div>
          </div>

          <div key={slide.id} className="rw-content">
            <SlideView slide={slide} year={snapshot.year} actions={actions} />
          </div>

          <div className="rw-watermark" aria-hidden="true">
            <span>{rt(lang, 'player.watermarkLead')}</span>
            <MesaasLogo className="rw-watermark-logo" />
          </div>

          {/* aria-disabled, not disabled: a disabled button gets no pointer events, and holding the
              left half of the first screen still has to pause it. */}
          <button
            type="button"
            className="rw-tap rw-tap--prev"
            aria-label={rt(lang, 'player.previous')}
            onPointerDown={onPressStart}
            onClick={tap(prev)}
            aria-disabled={i === 0 || undefined}
          />
          <button
            type="button"
            className="rw-tap rw-tap--next"
            aria-label={rt(lang, 'player.next')}
            onPointerDown={onPressStart}
            onClick={tap(next)}
            aria-disabled={i === n - 1 || undefined}
          />
          <p className="rw-sr" aria-live="polite">
            {rt(lang, 'player.position', { current: i + 1, total: n })}
          </p>
        </div>
      </div>
      {/* Outside the safe-area frame and the scaled stage: the sheet reaches the screen's bottom
          edge (padded for the home indicator) and the scrim covers the whole screen. */}
      {sheetOpen && onShare ? (
        <>
          <div className="rw-scrim" aria-hidden="true" onClick={() => setSheetOpen(false)} />
          <div
            ref={sheetRef}
            className="rw-sheet"
            style={{ maxWidth: STAGE_W * fit.scale }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${grainId}-sheet`}
          >
            <span className="rw-sheet-handle" aria-hidden="true" />
            <h2 id={`${grainId}-sheet`} className="rw-sheet-title">
              {rt(lang, 'player.shareTitle')}
            </h2>
            <p className="rw-sheet-body">{rt(lang, 'player.shareBody')}</p>
            <Button
              variant="primary"
              busy={shareNow.status === 'preparing'}
              disabled={shareNow.status !== 'ready'}
              onClick={() => {
                if (shareNow.status === 'ready') onShare(shareNow.file, 'share');
              }}
            >
              {shareNow.status === 'preparing'
                ? rt(lang, 'player.preparing')
                : rt(lang, 'player.shareImage')}
            </Button>
            <Button
              variant="secondary"
              disabled={shareNow.status !== 'ready'}
              onClick={() => {
                if (shareNow.status === 'ready') onShare(shareNow.file, 'save');
              }}
            >
              {rt(lang, 'player.saveImage')}
            </Button>
            {shareNow.status === 'error' ? (
              <p className="rw-share-error" role="alert">
                {rt(lang, 'player.shareError')}
              </p>
            ) : null}
            <button
              type="button"
              className="rw-sheet-close"
              aria-label={rt(lang, 'player.closeSheet')}
              onClick={() => setSheetOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
