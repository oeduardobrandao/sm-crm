// Theme palette and art layouts, ported from the approved prototype. A client rewind takes the
// agency's whitelabel colour (workspaces.brand_color) as its accent: the first glow of every
// theme and the tint of the ink theme, with its text lightened until it clears 4.5:1. A grey or
// missing colour keeps the prototype palette.
import type { RewindScope } from './types';
import type { ThemeName } from './slides';

export const INK = '#12151a';
export const PAPER = '#fdfdfd';
const Y = '#ffbf30';
const PINK = '#ff5c9a';
const TEAL = '#42c8f5';
const GREEN = '#3ecf8e';
const V = '#8a5cff';
const O = '#ff7a3d';

/** The iridescent foil of the top post and summary cards. */
export const HOLO_STOPS: [number, string][] = [
  [0, '#b8f3ff'],
  [0.26, '#e6c8ff'],
  [0.5, '#fff1bd'],
  [0.74, '#b9ffd9'],
  [1, '#c9d4ff'],
];
export const HOLO = `linear-gradient(118deg, ${HOLO_STOPS.map(([p, c]) => `${c} ${p * 100}%`).join(', ')})`;

export interface Theme {
  bg: string;
  fg: string;
  g1: string;
  g2: string;
  g3: string;
  cardFg: string;
  cardLine: string;
  barDim: string;
}

const base = (bg: string, fg: string, g: [string, string, string]): Theme => ({
  bg,
  fg,
  g1: g[0],
  g2: g[1],
  g3: g[2],
  cardFg: INK,
  cardLine: 'rgba(18,21,26,.22)',
  barDim: 'rgba(255,255,255,.16)',
});

export const PALETTE: Record<ThemeName, Theme> = {
  ink: base('#0a0c0f', '#f3f0ff', [Y, PINK, TEAL]),
  yellow: base('#130f05', '#ffd15c', [Y, O, PINK]),
  pink: base('#170a15', '#ffa6c6', [PINK, V, TEAL]),
  teal: base('#06121a', '#8fdcff', [TEAL, GREEN, V]),
  green: base('#07140e', '#8ff0c0', [GREEN, Y, TEAL]),
  paper: base('#100c1c', '#cfc4ff', [V, TEAL, PINK]),
};

/** Art positions per slide position (cycled), from the prototype: ring, ring, orb, band. */
export const ART_LAYOUTS: string[][] = [
  [
    'left:-58px;top:-425px',
    'left:-58px;bottom:-425px',
    'right:-300px;top:180px;opacity:.3',
    'left:-150px;bottom:-240px;opacity:0',
  ],
  [
    'left:-330px;top:-340px',
    'left:150px;bottom:-410px',
    'right:-230px;bottom:-190px;opacity:.75',
    'left:-150px;top:-260px;opacity:0',
  ],
  [
    'left:-58px;top:-480px',
    'left:-390px;bottom:-320px',
    'left:-260px;top:-240px;opacity:.5',
    'left:-150px;bottom:-90px;transform:rotate(-14deg);opacity:.7',
  ],
  [
    'left:210px;top:-390px',
    'left:-58px;bottom:-445px',
    'left:-290px;bottom:20px;opacity:.35',
    'left:-150px;top:-130px;transform:rotate(10deg);opacity:.55',
  ],
];

// ------------------------------------------------------------------------------ colour maths

type RGB = [number, number, number];

export function parseHex(hex: string | null | undefined): RGB | null {
  if (!hex) return null;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}

const toHex = (rgb: RGB) =>
  `#${rgb
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

function mix(a: RGB, b: RGB, t: number): RGB {
  return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
}

function luminance([r, g, b]: RGB): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function contrastRatio(a: string, b: string): number {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return 1;
  const la = luminance(ra);
  const lb = luminance(rb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function saturation([r, g, b]: RGB): number {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  if (max === min) return 0;
  return l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
}

/** Lightens `rgb` toward white until it reaches `target` contrast against `bg`. */
function lightenTo(rgb: RGB, bg: string, target: number, from = 0): string {
  for (let t = from; t <= 1.0001; t += 0.05) {
    const c = toHex(mix(rgb, [255, 255, 255], Math.min(1, t)));
    if (contrastRatio(c, bg) >= target) return c;
  }
  return PAPER;
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

/** The brand colour as an accent, or null when it is missing or too grey to carry a hue. */
export function brandAccent(brandColor: string | null | undefined): RGB | null {
  const rgb = parseHex(brandColor);
  if (!rgb || saturation(rgb) < 0.15) return null;
  return rgb;
}

export function resolveThemes(
  scope: RewindScope,
  brandColor?: string | null,
): Record<ThemeName, Theme> {
  const accent = scope === 'cliente' ? brandAccent(brandColor) : null;
  if (!accent) return PALETTE;
  const out = {} as Record<ThemeName, Theme>;
  for (const [name, t] of Object.entries(PALETTE) as [ThemeName, Theme][]) {
    // The glow must read on a dark ground: at least 3:1 against it.
    const glow = lightenTo(accent, t.bg, 3);
    out[name] = { ...t, g1: glow };
  }
  // The ink theme (intro, posts, summary...) is tinted by the brand: a near-black ground of the
  // brand's hue and a pale brand tint for text, kept at 4.5:1 or better.
  const inkBg = toHex(mix(accent, BLACK, 0.88));
  out.ink = {
    ...out.ink,
    bg: inkBg,
    fg: lightenTo(accent, inkBg, 7, 0.82),
  };
  // Text never drops under 4.5:1 on any ground.
  for (const t of Object.values(out)) {
    if (contrastRatio(t.fg, t.bg) < 4.5) t.fg = lightenTo(parseHex(t.fg) ?? WHITE, t.bg, 4.5);
  }
  return out;
}

/** Colours of the dark Rewind promo card (CRM dashboard banner, Hub Início). */
export interface PromoTheme {
  bg: string;
  fg: string;
  eyebrow: string;
  muted: string;
}

/**
 * The agency card is the ink theme with a yellow eyebrow; the client card is the client's
 * intro theme (green, its glow taken from the brand), as in the approved mockups.
 */
export function promoTheme(scope: RewindScope, brandColor?: string | null): PromoTheme {
  if (scope === 'workspace') {
    return { bg: PALETTE.ink.bg, fg: PALETTE.ink.fg, eyebrow: PALETTE.yellow.fg, muted: '#c9ccd3' };
  }
  const t = resolveThemes('cliente', brandColor).green;
  const fg = parseHex(t.fg) ?? [255, 255, 255];
  return { bg: t.bg, fg: t.fg, eyebrow: t.fg, muted: toHex(mix(fg, [255, 255, 255], 0.6)) };
}
