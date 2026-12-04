// Big numbers scale with their length so they never wrap or cross the 349px column
// (405 - 2 x 28). Unbounded 800 is wide: measured in the browser, its digits run up to 0.88em
// a glyph (0.83em after the -0.05em letter-spacing), so the text is sized as if every glyph were
// 0.84em and kept under 340px. The prototype's 0.72em let "2026" at 112px cross the margin.
const MAX_PX = 112;
const MIN_PX = 28;
const COLUMN_PX = 340;
const GLYPH_EM = 0.84;

export function bigFontSize(text: string): number {
  const len = Math.max(1, [...text].length);
  return Math.max(MIN_PX, Math.floor(Math.min(MAX_PX, COLUMN_PX / (len * GLYPH_EM))));
}

/** Estimated rendered width at the chosen size (tests use it to prove the bound). */
export function estimatedWidth(text: string): number {
  return [...text].length * GLYPH_EM * bigFontSize(text);
}
