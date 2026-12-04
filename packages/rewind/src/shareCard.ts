// The share image: a 1080x1920 PNG drawn on a canvas from the summary slide. Not a DOM capture
// (blur, blend and grain do not survive one in iOS WebKit) and no ctx.filter (Safari's canvas
// ignores it): the glows are soft radial gradients and the grain a noise pattern. Call it only
// after ensureDisplayFont() resolved, or the display text falls back to the system face.
import { DISPLAY_STACK } from './fonts';
import { rt, type RewindLang } from './i18n';
import type { Stat, SummarySlide } from './slides';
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
  slide: SummarySlide;
  theme: Theme;
  lang: RewindLang;
  year: number;
  ownerName: string;
  /** The subject's logo (https, from safeLogoUrl). Drawn only when it loads CORS-safe. */
  logoUrl?: string | null;
}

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
  const [logo, agencyLogo] = await Promise.all([
    input.logoUrl ? loadLogoImage(input.logoUrl) : null,
    input.slide.agencyLogo ? loadLogoImage(input.slide.agencyLogo) : null,
  ]);
  try {
    return await drawShareCard(input, logo, agencyLogo);
  } catch (err) {
    // A logo that loaded but still tainted the canvas (export refused): the card without logos.
    if (logo || agencyLogo) return drawShareCard(input, null, null);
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
  logo: HTMLImageElement | null,
  agencyLogo: HTMLImageElement | null,
): Promise<{ blob: Blob; dataUrl: string }> {
  const { slide, theme: t, lang, year, ownerName } = input;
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
  const statsH = Math.ceil(slide.exportStats.length / 2) * 54 * K;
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
  y += drawStats(ctx, slide.exportStats, cardX + pad, y, innerW);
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
