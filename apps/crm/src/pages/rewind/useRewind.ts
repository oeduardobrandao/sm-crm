import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { normalizeRewindLang, type RewindLang } from '@mesaas/rewind/card';
import { useAuth } from '@/context/AuthContext';
import { isClientScoped } from '@/lib/permissions';
import { listRewinds, reportRewindOpened, rewindSwitchYear } from '@/store/rewind';
import { getCurrentWorkspace } from '@/store/workspace';

export const REWIND_LIST_KEY = ['rewind', 'list'] as const;
export const rewindKey = (id: string) => ['rewind', id] as const;

/**
 * The workspace's rewinds. Fails closed: while the switch is off (404 rewind_disabled), or before
 * the backend exists, the query errors and every entry point stays hidden.
 */
export function useRewindList(enabled = true) {
  return useQuery({
    queryKey: REWIND_LIST_KEY,
    queryFn: listRewinds,
    enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

/**
 * The rewind's language: the workspace's (decision 11), so the agency reviews exactly what the
 * client will see in the Hub. Until the workspace loads, the UI language.
 */
export function useRewindLang(): RewindLang {
  const { i18n } = useTranslation();
  const ws = useQuery({ queryKey: ['currentWorkspace'], queryFn: getCurrentWorkspace });
  const lang = ws.data?.language ?? (i18n.language?.startsWith('en') ? 'en' : 'pt');
  return normalizeRewindLang(lang);
}

/** Owner or admin who sees every client (decision 5): their role, null without access. */
export function useAgencyRewindViewer(): 'owner' | 'admin' | null | 'unknown' {
  const { workspaceRole, membershipResolved, membership } = useAuth();
  if (workspaceRole === null) return membershipResolved === true ? null : 'unknown';
  if (isClientScoped(membership)) return null;
  return workspaceRole === 'owner' ? 'owner' : workspaceRole === 'admin' ? 'admin' : null;
}

/** The current year in São Paulo (the rewind's calendar). */
/** The rewind year: the switch year the function reported, else the São Paulo calendar year. */
export function rewindYearNow(): number {
  const known = rewindSwitchYear();
  if (known !== null) return known;
  const y = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(new Date());
  return Number(y);
}

/** The message key for a failed "Gerar" (the function's error code). */
export function generateErrorKey(code: string | null): string {
  if (code === 'not_enough_data') return 'crm.notEnoughData';
  if (code === 'rewind_not_open') return 'crm.notOpen';
  if (code === 'rate_limited') return 'crm.rateLimited';
  return 'crm.loadError';
}

/**
 * Reports "opened" once per visit for the rewind a page is showing (its id, undefined until there
 * is one). The ref survives the StrictMode double effect and a regenerate, which keeps the id.
 */
export function useReportRewindOpened(id: string | undefined): void {
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!id || reported.current === id) return;
    reported.current = id;
    void reportRewindOpened(id);
  }, [id]);
}
