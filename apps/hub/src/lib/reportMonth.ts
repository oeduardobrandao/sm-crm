/** 'YYYY-MM' → "Novembro de 2026" (month name capitalised, in the given locale). */
export function formatMonth(month: string, locale: string = 'pt-BR'): string {
  const [year, mm] = month.split('-');
  const date = new Date(parseInt(year, 10), parseInt(mm, 10) - 1, 1);
  const label = date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** 'YYYY-MM' → 'YYYY'. */
export function reportYear(month: string): string {
  return month.split('-')[0];
}
