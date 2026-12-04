// The share image: a 1080x1920 PNG drawn on a canvas from any slide (the menu on every screen and
// the summary's button). 1080x1920 is the 405x720 stage times K, so each kind mirrors the player's
// CSS metrics. Not a DOM capture
// (blur, blend and grain do not survive one in iOS WebKit) and no ctx.filter (Safari's canvas
// ignores it): the glows are soft radial gradients and the grain a noise pattern. Call it only
// after ensureDisplayFont() resolved, or the display text falls back to the system face.
import { DISPLAY_STACK } from './fonts';
import { rt, type RewindLang } from './i18n';
import { bigFontSize } from './sizing';
import type {
  Bar,
  IntroSlide,
  NumberSlide,
  PersonaSlide,
  RankSlide,
  Slide,
  Stat,
  SummarySlide,
  TopSlide,
} from './slides';
import { loadLogoImage } from './logo';
import { MESAAS_LOGO } from './mesaasLogoGeometry';
import { HOLO_STOPS, INK, type Theme } from './theme';

export const SHARE_W = 1080;
export const SHARE_H = 1920;
/** Logical prototype px -> share px. */
const K = SHARE_W / 405;
const MARGIN = 28 * K;
const BODY_STACK = `'SF Pro Display', 'SF Pro Text', -apple-system, system-ui, sans-serif`;

export interface ShareCardInput {
  slide: Slide;
  theme: Theme;
  lang: RewindLang;
  year: number;
  ownerName: string;
  /** The subject's logo (https, from safeLogoUrl). Drawn only when it loads CORS-safe. */
  logoUrl?: string | null;
  /** The header's second line and the initials (screens other than the summary). */
  byline?: string;
  initials?: string;
  /** The agency's logo before the byline on a client rewind. */
  headerAgencyLogoUrl?: string | null;
}

/** Images the card draws, each null when it did not load CORS-safe. */
interface Images {
  logo: HTMLImageElement | null;
  agencyLogo: HTMLImageElement | null;
  headerAgencyLogo: HTMLImageElement | null;
  thumb: HTMLImageElement | null;
}
const NO_IMAGES: Images = { logo: null, agencyLogo: null, headerAgencyLogo: null, thumb: null };

export { shareFilename } from './filename';

function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** The prototype's blurred ring: two 130px periods of g1, g2, gap, g3, gap, feathered. */
function ring(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: Theme) {
  const R = 260 * K;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  const f = 16 / 260; // feather, as a fraction of the radius (stands in for the blur)
  const bands: [number, number, string][] = [];
  for (const offset of [0, 130]) {
    bands.push(
      [offset, offset + 26, t.g1],
      [offset + 26, offset + 52, t.g2],
      [offset + 84, offset + 104, t.g3],
    );
  }
  let last = 0;
  g.addColorStop(0, withAlpha(t.g1, 0.9));
  for (const [a, b, c] of bands) {
    const s = a / 260;
    const e = b / 260;
    if (s - f > last) g.addColorStop(Math.max(last, s - f), withAlpha(c, 0));
    g.addColorStop(Math.min(1, s + f / 2), withAlpha(c, 0.9));
    g.addColorStop(Math.max(s + f / 2, e - f / 2), withAlpha(c, 0.9));
    g.addColorStop(Math.min(1, e + f), withAlpha(c, 0));
    last = Math.min(1, e + f);
  }
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
}

function glow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  t: Theme,
  alpha: number,
) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, withAlpha(t.g2, alpha));
  g.addColorStop(0.42, withAlpha(t.g1, alpha * 0.8));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

function grain(ctx: CanvasRenderingContext2D) {
  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const tctx = tile.getContext('2d');
  if (!tctx) return;
  const img = tctx.createImageData(256, 256);
  for (let p = 0; p < img.data.length; p += 4) {
    const v = Math.random() * 255;
    img.data[p] = v;
    img.data[p + 1] = v;
    img.data[p + 2] = v;
    img.data[p + 3] = 28;
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  ctx.restore();
}

/** Largest font size (px) at which `text` fits `maxWidth`, starting at `size`. */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  size: number,
  family: string,
  maxWidth: number,
  min = 18,
): number {
  let s = size;
  for (; s > min; s -= 2) {
    ctx.font = `800 ${s}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
  }
  return s;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth || !line) line = candidate;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawStats(
  ctx: CanvasRenderingContext2D,
  stats: Stat[],
  x: number,
  y: number,
  width: number,
): number {
  const gap = 12 * K;
  const colW = (width - gap) / 2;
  const rowH = 54 * K;
  stats.forEach((st, k) => {
    const cx = x + (k % 2) * (colW + gap);
    const cy = y + Math.floor(k / 2) * rowH;
    ctx.fillStyle = INK;
    ctx.font = `600 ${11 * K}px ${BODY_STACK}`;
    ctx.fillText(st.label, cx, cy + 11 * K, colW);
    const size = fitFont(ctx, st.value, 17 * K, DISPLAY_STACK, colW);
    ctx.font = `800 ${size}px ${DISPLAY_STACK}`;
    ctx.fillText(st.value, cx, cy + 11 * K + 8 * K + size);
  });
  return Math.ceil(stats.length / 2) * rowH;
}

export async function renderShareCard(
  input: ShareCardInput,
): Promise<{ blob: Blob; dataUrl: string }> {
  const { slide } = input;
  const slideAgency = slide.kind === 'intro' || slide.kind === 'summary' ? slide.agencyLogo : null;
  const thumbUrl = slide.kind === 'top' ? slide.thumbnailUrl : null;
  const headerAgency = slide.kind === 'summary' ? null : input.headerAgencyLogoUrl;
  const [logo, agencyLogo, headerAgencyLogo, thumb] = await Promise.all([
    input.logoUrl ? loadLogoImage(input.logoUrl) : null,
    slideAgency ? loadLogoImage(slideAgency) : null,
    headerAgency ? loadLogoImage(headerAgency) : null,
    // The post's media is bigger and slower than a logo: a longer wait before the placeholder.
    thumbUrl ? loadLogoImage(thumbUrl, 8000) : null,
  ]);
  const images = { logo, agencyLogo, headerAgencyLogo, thumb };
  try {
    return await drawShareCard(input, images);
  } catch (err) {
    // An image that loaded but still tainted the canvas (export refused): the card without them.
    if (logo || agencyLogo || headerAgencyLogo || thumb) return drawShareCard(input, NO_IMAGES);
    throw err;
  }
}

/** The Mesaas logo in the current fill style, `h` px tall, its top left at (x, y). */
function drawMesaasLogo(ctx: CanvasRenderingContext2D, x: number, y: number, h: number) {
  const s = h / MESAAS_LOGO.height;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  for (const d of MESAAS_LOGO.paths) ctx.fill(new Path2D(d));
  for (const r of MESAAS_LOGO.rects) ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

/** A plain round logo of `d` px at (x, y), top left, on white (the agency credit's mark). */
function drawRoundLogo(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  d: number,
) {
  const r = d / 2;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.clip();
  const s = Math.max(d / img.naturalWidth, d / img.naturalHeight);
  const w = img.naturalWidth * s;
  const h = img.naturalHeight * s;
  ctx.drawImage(img, x + r - w / 2, y + r - h / 2, w, h);
  ctx.restore();
}

/** The logo in a ring, as in the player's header: a circle of `d` px at (x, y), top left. */
function drawLogo(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  d: number,
  t: Theme,
) {
  const r = d / 2;
  const cx = x + r;
  const cy = y + r;
  ctx.save();
  const ringGrad = ctx.createLinearGradient(x, y, x + d, y + d);
  ringGrad.addColorStop(0, t.g1);
  ringGrad.addColorStop(0.5, t.g2);
  ringGrad.addColorStop(1, t.g3);
  ctx.shadowColor = t.g2;
  ctx.shadowBlur = 18 * K;
  ctx.fillStyle = ringGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  const inner = r - 3 * K;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.fill();
  ctx.clip();
  // object-fit: cover
  const s = Math.max((inner * 2) / img.naturalWidth, (inner * 2) / img.naturalHeight);
  const w = img.naturalWidth * s;
  const h = img.naturalHeight * s;
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
}

async function drawShareCard(
  input: ShareCardInput,
  images: Images,
): Promise<{ blob: Blob; dataUrl: string }> {
  const { slide, theme: t } = input;
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_W;
  canvas.height = SHARE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');

  // Ground and art.
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  ring(ctx, 202 * K, -205 * K, t);
  ring(ctx, 202 * K, 925 * K, t);
  glow(ctx, 470 * K, 330 * K, 230 * K, t, 0.35);
  glow(ctx, -40 * K, 560 * K, 200 * K, t, 0.25);
  grain(ctx);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  if (slide.kind === 'summary') drawSummary(ctx, input, slide, images);
  else {
    drawHeader(ctx, input, images);
    drawBlocks(ctx, blocksFor(ctx, slide, t, images));
  }

  drawWatermark(ctx, input.lang);
  return exportCanvas(canvas);
}

function drawSummary(
  ctx: CanvasRenderingContext2D,
  input: ShareCardInput,
  slide: SummarySlide,
  { logo, agencyLogo }: Images,
) {
  const { theme: t, year, ownerName } = input;
  // Header: who, and the year in display type with a soft glow.
  // With a logo, a 36px ring (the player's header avatar) before the name.
  let nameX = MARGIN;
  if (logo) {
    const d = 36 * K;
    drawLogo(ctx, logo, MARGIN, 120 * K - 5 * K - d / 2, d, t);
    nameX = MARGIN + d + 10 * K;
  }
  ctx.fillStyle = t.fg;
  ctx.font = `700 ${15 * K}px ${BODY_STACK}`;
  ctx.fillText(ownerName, nameX, 120 * K, SHARE_W - MARGIN - nameX);
  ctx.save();
  ctx.shadowColor = t.g2;
  ctx.shadowBlur = 40 * K;
  const yearSize = fitFont(ctx, String(year), 112 * K, DISPLAY_STACK, SHARE_W - MARGIN * 2);
  ctx.font = `800 ${yearSize}px ${DISPLAY_STACK}`;
  ctx.fillText(String(year), MARGIN - 4 * K, 120 * K + 20 * K + yearSize * 0.9);
  ctx.restore();

  // The foil card.
  const cardX = MARGIN;
  const cardW = SHARE_W - MARGIN * 2;
  const pad = 22 * K;
  const innerW = cardW - pad * 2 - 14 * K;
  ctx.font = `800 ${23 * K}px ${DISPLAY_STACK}`;
  const titleLines = wrap(ctx, slide.title, innerW);
  const statsH = Math.ceil(slide.stats.length / 2) * 54 * K;
  const footH = slide.foot ? 40 * K : 0;
  const cardH = pad + 14 * K + titleLines.length * 26 * K + 18 * K + statsH + footH + pad;
  const cardY = Math.max(330 * K, (SHARE_H - cardH) / 2 + 40 * K);

  ctx.save();
  ctx.shadowColor = t.g2;
  ctx.shadowBlur = 70 * K;
  const foil = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
  for (const [p, c] of HOLO_STOPS) foil.addColorStop(p, c);
  ctx.fillStyle = foil;
  roundRect(ctx, cardX, cardY, cardW, cardH, 16 * K);
  ctx.fill();
  ctx.restore();

  let y = cardY + pad;
  ctx.fillStyle = INK;
  ctx.font = `600 ${12 * K}px ${BODY_STACK}`;
  ctx.fillText(slide.eyebrow, cardX + pad, y + 12 * K, innerW);
  y += 14 * K;
  ctx.font = `800 ${23 * K}px ${DISPLAY_STACK}`;
  for (const line of titleLines) {
    y += 26 * K;
    ctx.fillText(line, cardX + pad, y);
  }
  y += 18 * K;
  y += drawStats(ctx, slide.stats, cardX + pad, y, innerW);
  if (slide.foot) {
    ctx.strokeStyle = 'rgba(18,21,26,.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cardX + pad, y + 6 * K);
    ctx.lineTo(cardX + cardW - pad, y + 6 * K);
    ctx.stroke();
    ctx.font = `600 ${11 * K}px ${BODY_STACK}`;
    let footX = cardX + pad;
    if (agencyLogo) {
      const d = 14 * K;
      drawRoundLogo(ctx, agencyLogo, footX, y + 28 * K - 11 * K, d);
      footX += d + 5 * K;
    }
    ctx.fillText(slide.foot, footX, y + 28 * K, innerW - (footX - cardX - pad));
  }

  // The vertical year mark on the card's edge.
  ctx.save();
  ctx.translate(cardX + cardW - 12 * K, cardY + 22 * K);
  ctx.rotate(Math.PI / 2);
  ctx.font = `800 ${11 * K}px ${DISPLAY_STACK}`;
  ctx.fillText(`REWIND ${year}`, 0, 0);
  ctx.restore();
}

function drawWatermark(ctx: CanvasRenderingContext2D, lang: RewindLang) {
  // One watermark, bottom centre: the lead in text and the Mesaas logo, all white, quiet.
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = `600 ${11 * K}px ${BODY_STACK}`;
  if ('letterSpacing' in ctx)
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${0.08 * 11 * K}px`;
  const lead = rt(lang, 'player.watermarkLead');
  const leadW = ctx.measureText(lead).width;
  const logoH = 10 * K;
  const logoW = (logoH * MESAAS_LOGO.width) / MESAAS_LOGO.height;
  const gap = 5 * K;
  const base = SHARE_H - 64 * K;
  const x0 = (SHARE_W - (leadW + gap + logoW)) / 2;
  ctx.fillText(lead, x0, base);
  drawMesaasLogo(ctx, x0 + leadW + gap, base - logoH * 0.95, logoH);
  ctx.restore();
}

async function exportCanvas(canvas: HTMLCanvasElement): Promise<{ blob: Blob; dataUrl: string }> {
  // The data URL is taken now, synchronously, so a host can hand it to the Mesaas Hub shell inside
  // the click; the Blob is for navigator.share and downloads.
  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
      return;
    }
    try {
      const bin = atob(dataUrl.split(',')[1] ?? '');
      const bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      resolve(new Blob([bytes], { type: 'image/png' }));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('encode failed'));
    }
  });
  return { blob, dataUrl };
}

// ---------------------------------------------------------------- screens other than the summary

/** The content box, as `.rw-content`: 28px side margins, from 96px to 76px off the bottom. */
const BOX_X = 28 * K;
const BOX_W = SHARE_W - BOX_X * 2;
const BOX_TOP = 96 * K;
const BOX_H = SHARE_H - BOX_TOP - 76 * K;

/** One vertical piece of a screen: its height, the gap above it, and how to draw it at `top`. */
interface Block {
  h: number;
  gap?: number;
  draw: (top: number) => void;
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx)
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Cuts `text` with an ellipsis to fit `maxWidth` in the current font. */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

interface TextOpts {
  size: number; // logical px
  weight?: number;
  display?: boolean;
  lineHeight?: number;
  maxWidth?: number; // logical px
  color: string;
  glow?: string;
  /** Logical px of letter spacing, as an em fraction of the size. */
  trackingEm?: number;
  maxLines?: number;
  gap?: number; // logical px
  /** Space taken at the start of the first line (an inline logo), share px. */
  indent?: number;
  onFirstLine?: (top: number, lineH: number) => void;
  /** No wrapping: one line, shrunk... never; the caller sized it (big numbers). */
  nowrap?: boolean;
}

function textBlock(ctx: CanvasRenderingContext2D, text: string, o: TextOpts): Block | null {
  if (!text) return null;
  const size = o.size * K;
  const font = `${o.weight ?? (o.display ? 800 : 400)} ${size}px ${o.display ? DISPLAY_STACK : BODY_STACK}`;
  const lineH = size * (o.lineHeight ?? 1.4);
  const maxW = Math.min(BOX_W, (o.maxWidth ?? 405) * K);
  ctx.save();
  ctx.font = font;
  setSpacing(ctx, (o.trackingEm ?? 0) * size);
  let lines = o.nowrap ? [text] : wrapIndented(ctx, text, maxW, o.indent ?? 0);
  if (o.maxLines && lines.length > o.maxLines) {
    lines = lines.slice(0, o.maxLines);
    lines[o.maxLines - 1] = ellipsize(ctx, `${lines[o.maxLines - 1]}…`, maxW).replace(/……$/, '…');
  }
  ctx.restore();
  return {
    h: lines.length * lineH,
    gap: (o.gap ?? 0) * K,
    draw: (top) => {
      ctx.save();
      ctx.font = font;
      setSpacing(ctx, (o.trackingEm ?? 0) * size);
      ctx.fillStyle = o.color;
      ctx.textBaseline = 'middle';
      if (o.glow) {
        ctx.shadowColor = o.glow;
        ctx.shadowBlur = 36 * K;
      }
      lines.forEach((line, k) => {
        const x = BOX_X + (k === 0 ? (o.indent ?? 0) : 0);
        ctx.fillText(line, x, top + lineH * (k + 0.5));
      });
      ctx.restore();
      o.onFirstLine?.(top, lineH);
    },
  };
}

function wrapIndented(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  indent: number,
): string[] {
  if (!indent) return wrap(ctx, text, maxWidth);
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const limit = lines.length === 0 ? maxWidth - indent : maxWidth;
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= limit || !line) line = candidate;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function bigBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  t: Theme,
  lineHeight: number,
  gap: number,
): Block | null {
  return textBlock(ctx, text, {
    size: bigFontSize(text),
    display: true,
    lineHeight,
    color: t.fg,
    glow: t.g2,
    trackingEm: -0.05,
    nowrap: true,
    gap,
  });
}

function barsBlock(ctx: CanvasRenderingContext2D, bars: Bar[], t: Theme, gap: number): Block {
  const h = 130 * K;
  return {
    h: h + 14 * K,
    gap: gap * K,
    draw: (top) => {
      const y0 = top + 14 * K;
      const g = 5 * K;
      const n = bars.length;
      const colW = (BOX_W - g * (n - 1)) / n;
      const labelH = 12 * K;
      const area = h - labelH - 6 * K;
      const max = Math.max(...bars.map((b) => b.value), 1);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${10 * K}px ${BODY_STACK}`;
      bars.forEach((b, k) => {
        const x = BOX_X + k * (colW + g);
        const bh = Math.max(0.04, b.value / max) * area;
        ctx.save();
        if (b.highlight) {
          ctx.shadowColor = t.g2;
          ctx.shadowBlur = 14 * K;
        }
        ctx.fillStyle = b.highlight ? t.fg : t.barDim;
        roundRect(ctx, x, y0 + area - bh, colW, bh, Math.min(colW / 2, bh / 2));
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = t.fg;
        ctx.fillText(b.label, x + colW / 2, y0 + h - labelH / 2, colW + g);
      });
      ctx.restore();
    },
  };
}

function rowsBlock(ctx: CanvasRenderingContext2D, slide: RankSlide, t: Theme, gap: number): Block {
  const lineH = 17 * 1.2 * K;
  const rowH = lineH + 5 * K + 8 * K;
  const rowGap = 12 * K;
  const n = slide.rows.length;
  return {
    h: n * rowH + Math.max(0, n - 1) * rowGap,
    gap: gap * K,
    draw: (top) => {
      const posW = 22 * K;
      const colGap = 10 * K;
      const labelX = BOX_X + posW + colGap;
      const trackW = BOX_W - posW - colGap;
      slide.rows.forEach((r, k) => {
        const y = top + k * (rowH + rowGap);
        const mid = y + lineH / 2;
        ctx.save();
        ctx.fillStyle = t.fg;
        ctx.textBaseline = 'middle';
        ctx.font = `800 ${15 * K}px ${DISPLAY_STACK}`;
        ctx.fillText(String(k + 1), BOX_X, mid);
        ctx.font = `700 ${15 * K}px ${BODY_STACK}`;
        const valueW = ctx.measureText(r.value).width;
        ctx.textAlign = 'right';
        ctx.fillText(r.value, BOX_X + BOX_W, mid);
        ctx.textAlign = 'left';
        ctx.font = `700 ${17 * K}px ${BODY_STACK}`;
        ctx.fillText(ellipsize(ctx, r.label, trackW - valueW - colGap), labelX, mid);
        const color = r.color ?? t.fg;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12 * K;
        ctx.fillStyle = color;
        const w = Math.max(8 * K, (trackW * r.pct) / 100);
        roundRect(ctx, labelX, y + lineH + 5 * K, w, 8 * K, 4 * K);
        ctx.fill();
        ctx.restore();
      });
    },
  };
}

/** Pills that wrap, as `.rw-traits`. */
function traitsBlock(ctx: CanvasRenderingContext2D, traits: string[], t: Theme, gap: number) {
  const size = 13 * K;
  const padX = 12 * K;
  const chipH = size * 1.2 + 12 * K;
  const g = 8 * K;
  ctx.save();
  ctx.font = `600 ${size}px ${BODY_STACK}`;
  const placed: { text: string; x: number; row: number; w: number }[] = [];
  let x = 0;
  let row = 0;
  for (const text of traits) {
    const w = Math.min(BOX_W, ctx.measureText(text).width + padX * 2);
    if (x > 0 && x + w > BOX_W) {
      row += 1;
      x = 0;
    }
    placed.push({ text, x, row, w });
    x += w + g;
  }
  ctx.restore();
  const rows = placed.length ? row + 1 : 0;
  return {
    h: rows * chipH + Math.max(0, rows - 1) * g,
    gap: gap * K,
    draw: (top: number) => {
      ctx.save();
      ctx.font = `600 ${size}px ${BODY_STACK}`;
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = t.fg;
      ctx.fillStyle = t.fg;
      ctx.lineWidth = 1.5 * K;
      for (const c of placed) {
        const y = top + c.row * (chipH + g);
        roundRect(ctx, BOX_X + c.x, y, c.w, chipH, chipH / 2);
        ctx.stroke();
        ctx.fillText(ellipsize(ctx, c.text, c.w - padX * 2), BOX_X + c.x + padX, y + chipH / 2);
      }
      ctx.restore();
    },
  } satisfies Block;
}

/** The top post's foil card, tilted -2deg as in the player, the media whole (never cropped). */
function topCardBlock(
  ctx: CanvasRenderingContext2D,
  slide: TopSlide,
  t: Theme,
  thumb: HTMLImageElement | null,
  gap: number,
): Block {
  const cardX = BOX_X + 8 * K;
  const cardW = BOX_W - 16 * K;
  const pad = 12 * K;
  const inner = cardW - pad * 2;
  const innerGap = 12 * K;
  // The media: its own aspect ratio inside the card's width and 248px (what the 720px stage
  // leaves it in the player); the gradient box of the player without one.
  let thumbW = inner;
  let thumbH = 200 * K;
  if (thumb) {
    const s = Math.min(inner / thumb.naturalWidth, (248 * K) / thumb.naturalHeight);
    thumbW = thumb.naturalWidth * s;
    thumbH = thumb.naturalHeight * s;
  }
  ctx.save();
  ctx.font = `600 ${14 * K}px ${BODY_STACK}`;
  let caption = slide.caption ? wrap(ctx, slide.caption, inner) : [];
  if (caption.length > 3) {
    caption = caption.slice(0, 3);
    caption[2] = ellipsize(ctx, `${caption[2]}…`, inner).replace(/……$/, '…');
  }
  ctx.restore();
  const capLineH = 14 * 1.35 * K;
  const statsH = slide.stats.length ? (15 + 11) * 1.2 * K : 0;
  const parts = [thumbH, caption.length * capLineH, statsH].filter((h) => h > 0);
  const cardH = pad * 2 + parts.reduce((a, b) => a + b, 0) + innerGap * (parts.length - 1);
  return {
    // The tilt reaches past the box a little above and below.
    h: cardH + cardW * Math.sin((2 * Math.PI) / 180),
    gap: gap * K,
    draw: (top) => {
      const cardY = top + (cardW * Math.sin((2 * Math.PI) / 180)) / 2;
      ctx.save();
      ctx.translate(cardX + cardW / 2, cardY + cardH / 2);
      ctx.rotate((-2 * Math.PI) / 180);
      ctx.translate(-(cardX + cardW / 2), -(cardY + cardH / 2));
      ctx.save();
      ctx.shadowColor = t.g2;
      ctx.shadowBlur = 60 * K;
      const foil = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
      for (const [p, c] of HOLO_STOPS) foil.addColorStop(p, c);
      ctx.fillStyle = foil;
      roundRect(ctx, cardX, cardY, cardW, cardH, 14 * K);
      ctx.fill();
      ctx.restore();

      let y = cardY + pad;
      const tx = cardX + pad + (inner - thumbW) / 2;
      ctx.save();
      roundRect(ctx, tx, y, thumbW, thumbH, 8 * K);
      ctx.clip();
      if (thumb) {
        ctx.fillStyle = INK;
        ctx.fillRect(tx, y, thumbW, thumbH);
        ctx.drawImage(thumb, tx, y, thumbW, thumbH);
      } else {
        const g = ctx.createRadialGradient(
          tx + thumbW * 0.28,
          y + thumbH * 0.3,
          0,
          tx + thumbW * 0.28,
          y + thumbH * 0.3,
          Math.hypot(thumbW, thumbH),
        );
        g.addColorStop(0, t.g1);
        g.addColorStop(0.46, t.g2);
        g.addColorStop(1, INK);
        ctx.fillStyle = g;
        ctx.fillRect(tx, y, thumbW, thumbH);
      }
      ctx.restore();
      // The format chip, bottom left of the media.
      ctx.save();
      ctx.font = `600 ${12 * K}px ${BODY_STACK}`;
      const chipW = ctx.measureText(slide.tipo).width + 20 * K;
      const chipH = 12 * 1.2 * K + 8 * K;
      const cx = tx + 12 * K;
      const cy = y + thumbH - 12 * K - chipH;
      ctx.fillStyle = INK;
      roundRect(ctx, cx, cy, chipW, chipH, chipH / 2);
      ctx.fill();
      ctx.fillStyle = '#fdfdfd';
      ctx.textBaseline = 'middle';
      ctx.fillText(slide.tipo, cx + 10 * K, cy + chipH / 2);
      ctx.restore();
      y += thumbH;

      ctx.fillStyle = INK;
      ctx.textBaseline = 'middle';
      if (caption.length) {
        y += innerGap;
        ctx.font = `600 ${14 * K}px ${BODY_STACK}`;
        caption.forEach((line, k) => ctx.fillText(line, cardX + pad, y + capLineH * (k + 0.5)));
        y += caption.length * capLineH;
      }
      if (slide.stats.length) {
        y += innerGap;
        let sx = cardX + pad;
        for (const st of slide.stats) {
          ctx.font = `800 ${15 * K}px ${DISPLAY_STACK}`;
          const vw = ctx.measureText(st.value).width;
          ctx.fillText(st.value, sx, y + 9 * K);
          ctx.font = `400 ${11 * K}px ${BODY_STACK}`;
          const lw = ctx.measureText(st.label).width;
          ctx.fillText(st.label, sx, y + 18 * K + 7 * K);
          sx += Math.max(vw, lw) + 16 * K;
        }
      }
      ctx.restore();
    },
  };
}

function blocksFor(
  ctx: CanvasRenderingContext2D,
  slide: Exclude<Slide, SummarySlide>,
  t: Theme,
  images: Images,
): Block[] {
  const fg = t.fg;
  const out: (Block | null)[] = [];
  switch (slide.kind) {
    case 'intro': {
      const s: IntroSlide = slide;
      const logoD = 14 * K;
      const logo = images.agencyLogo;
      out.push(
        textBlock(ctx, s.eyebrow, {
          size: 15,
          weight: 600,
          lineHeight: 1.3,
          maxWidth: 290,
          color: fg,
        }),
        bigBlock(ctx, s.big, t, 0.9, 14),
        textBlock(ctx, s.title, {
          size: 21,
          display: true,
          lineHeight: 1.2,
          trackingEm: -0.02,
          color: fg,
          gap: 14,
        }),
        textBlock(ctx, s.body, {
          size: 15,
          maxWidth: 280,
          color: fg,
          gap: 14 + 8,
          indent: logo ? logoD + 5 * K : 0,
          onFirstLine: logo
            ? (top, lineH) => drawRoundLogo(ctx, logo, BOX_X, top + (lineH - logoD) / 2, logoD)
            : undefined,
        }),
      );
      break;
    }
    case 'number': {
      const s: NumberSlide = slide;
      out.push(
        textBlock(ctx, s.eyebrow, {
          size: 17,
          weight: 600,
          lineHeight: 1.3,
          maxWidth: 290,
          color: fg,
        }),
        bigBlock(ctx, s.big, t, 1, 12),
        textBlock(ctx, s.unit, {
          size: 19,
          display: true,
          lineHeight: 1.2,
          trackingEm: -0.02,
          color: fg,
          gap: 12,
        }),
        s.bars ? barsBlock(ctx, s.bars, t, 12) : null,
        textBlock(ctx, s.body, { size: 16, maxWidth: 300, color: fg, gap: 12 + 6 }),
        s.note ? textBlock(ctx, s.note, { size: 12, color: fg, gap: 12 }) : null,
      );
      break;
    }
    case 'rank': {
      const s: RankSlide = slide;
      out.push(
        textBlock(ctx, s.title, {
          size: 25,
          display: true,
          lineHeight: 1.12,
          trackingEm: -0.03,
          color: fg,
        }),
        rowsBlock(ctx, s, t, 18),
        textBlock(ctx, s.body, { size: 15, maxWidth: 300, color: fg, gap: 18 }),
        s.note ? textBlock(ctx, s.note, { size: 12, color: fg, gap: 18 }) : null,
      );
      break;
    }
    case 'top': {
      const s: TopSlide = slide;
      out.push(
        textBlock(ctx, s.title, {
          size: 25,
          display: true,
          lineHeight: 1.12,
          trackingEm: -0.03,
          color: fg,
        }),
        topCardBlock(ctx, s, t, images.thumb, 16),
        textBlock(ctx, s.body, { size: 15, maxWidth: 300, color: fg, gap: 16 }),
      );
      break;
    }
    case 'persona': {
      const s: PersonaSlide = slide;
      out.push(
        textBlock(ctx, s.eyebrow, {
          size: 17,
          weight: 600,
          lineHeight: 1.3,
          maxWidth: 290,
          color: fg,
        }),
        textBlock(ctx, s.title, {
          size: 42,
          display: true,
          lineHeight: 1,
          trackingEm: -0.045,
          color: fg,
          glow: t.g2,
          gap: 16,
        }),
        textBlock(ctx, s.body, { size: 16, maxWidth: 300, color: fg, gap: 16 }),
        s.traits.length ? traitsBlock(ctx, s.traits, t, 16) : null,
      );
      break;
    }
  }
  return out.filter((b): b is Block => b !== null);
}

/** Stacks the blocks centred in the content box, as `.rw-content` (flex column, centred). */
function drawBlocks(_ctx: CanvasRenderingContext2D, blocks: Block[]) {
  const total = blocks.reduce((sum, b, k) => sum + b.h + (k ? (b.gap ?? 0) : 0), 0);
  let y = BOX_TOP + Math.max(0, (BOX_H - total) / 2);
  blocks.forEach((b, k) => {
    if (k) y += b.gap ?? 0;
    b.draw(y);
    y += b.h;
  });
}

/** The player's header: the avatar ring, the name, the byline, and the screen's tag. */
function drawHeader(ctx: CanvasRenderingContext2D, input: ShareCardInput, images: Images) {
  const t = input.theme;
  const d = 36 * K;
  const x = 20 * K;
  const top = 30 * K;
  if (images.logo) drawLogo(ctx, images.logo, x, top, d, t);
  else {
    ctx.save();
    const ringGrad = ctx.createLinearGradient(x, top, x + d, top + d);
    ringGrad.addColorStop(0, t.g1);
    ringGrad.addColorStop(0.5, t.g2);
    ringGrad.addColorStop(1, t.g3);
    ctx.shadowColor = t.g2;
    ctx.shadowBlur = 18 * K;
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(x + d / 2, top + d / 2, d / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = t.bg;
    ctx.beginPath();
    ctx.arc(x + d / 2, top + d / 2, 15 * K, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${10 * K}px ${DISPLAY_STACK}`;
    ctx.fillText(input.initials ?? '', x + d / 2, top + d / 2);
    ctx.restore();
  }

  // The tag pill at the right, then the name and byline in what is left.
  const tag = 'tag' in input.slide ? input.slide.tag : undefined;
  let right = SHARE_W - 20 * K;
  if (tag) {
    ctx.save();
    ctx.font = `600 ${11 * K}px ${BODY_STACK}`;
    const w = ctx.measureText(tag).width + 20 * K;
    const h = 11 * 1.2 * K + 8 * K;
    const tx = right - w;
    const ty = top + (d - h) / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, tx, ty, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = t.fg;
    ctx.lineWidth = 1 * K;
    ctx.stroke();
    ctx.fillStyle = t.fg;
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, tx + 10 * K, ty + h / 2);
    ctx.restore();
    right = tx - 10 * K;
  }
  const nameX = x + d + 10 * K;
  const maxW = right - nameX;
  ctx.save();
  ctx.fillStyle = t.fg;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 10 * K;
  ctx.font = `700 ${13 * K}px ${BODY_STACK}`;
  const byline = input.byline ?? '';
  const nameY = byline ? top + d / 2 - 7.5 * K : top + d / 2;
  ctx.fillText(ellipsize(ctx, input.ownerName, maxW), nameX, nameY);
  if (byline) {
    let bx = nameX;
    const by = top + d / 2 + 8 * K;
    if (images.headerAgencyLogo) {
      const ld = 14 * K;
      ctx.shadowBlur = 0;
      drawRoundLogo(ctx, images.headerAgencyLogo, bx, by - ld / 2, ld);
      ctx.shadowBlur = 10 * K;
      bx += ld + 5 * K;
    }
    ctx.font = `400 ${11 * K}px ${BODY_STACK}`;
    ctx.fillText(ellipsize(ctx, byline, right - bx), bx, by);
  }
  ctx.restore();
}
