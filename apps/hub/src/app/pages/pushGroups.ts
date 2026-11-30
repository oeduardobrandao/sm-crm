/** The rows of Ajustes and the push types each one switches (plan ruling 10). */
export const PUSH_GROUPS: { key: string; types: string[] }[] = [
  { key: 'approvals', types: ['post_approval', 'linha_sent', 'material_request'] },
  { key: 'published', types: ['post_published'] },
  { key: 'messages', types: ['message'] },
  { key: 'briefing', types: ['briefing_question'] },
  { key: 'agenda', types: ['agenda_event', 'agenda_reminder'] },
  { key: 'reports', types: ['report_ready'] },
];

/** Only overrides are stored: a type is on unless it is explicitly false. */
export function groupEnabled(prefs: Record<string, boolean>, types: string[]): boolean {
  return types.every((type) => prefs[type] !== false);
}

export function allPaused(prefs: Record<string, boolean>): boolean {
  return prefs.__all__ === false;
}
