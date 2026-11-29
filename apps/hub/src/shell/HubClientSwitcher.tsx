import { useEffect, useId, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../HubContext';
import { groupHubsByWorkspace, hubPathOf } from '../lib/accountHubs';
import { canonicalHubToken } from '../lib/hubLinks';
import {
  clearHubAccountSession,
  getHubAccountSession,
  resolveSentSession,
  tokenFingerprint,
} from '../lib/hubSession';
import { markStaffSessionEnded } from '../lib/staffSessionEnded';
import { bootstrapLoginPayload } from '../api';
import { hubAccountHubsQuery, isLoginRequiredError } from '../queries';
import type { HubAccountHub } from '../types';

/** Child routes that exist for every Hub; anything else (a detail id, a gated page) goes home. */
const FIXED_SECTIONS = new Set([
  'aprovacoes',
  'postagens',
  'agenda',
  'marca',
  'paginas',
  'briefing',
  'ideias',
  'relatorios',
  'mensagens',
]);
const SEARCH_THRESHOLD = 8;

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Team mode only: jumps to another client's Hub without going back to the CRM. Uses the account
 * session (`app_hubs`); with none (a per-link entry), or when the query is refused, it renders
 * nothing and the banner stays.
 */
export function HubClientSwitcher({ onPick }: { onPick?: () => void } = {}) {
  const { t } = useTranslation();
  const { token, readOnly, bootstrap } = useHub();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const panelId = useId();
  const hasAccount = readOnly && getHubAccountSession() !== null;
  const hubs = useQuery({ ...hubAccountHubsQuery(), enabled: hasAccount });

  // `app_hubs` refused a login session (spec section 4): it is cleared, but only while the stored
  // one is still the token that was sent, and never a CRM record (that goes through the ended
  // screen). When that same session is what this link's team view was sent with, the view ends
  // here too: a clear in this tab fires no storage event, and the next reads would go out as an
  // anonymous visitor under the team banner.
  useEffect(() => {
    if (!isLoginRequiredError(hubs.error)) return;
    const sentFp = (hubs.error as { sentFingerprint?: unknown }).sentFingerprint;
    const stored = getHubAccountSession();
    if (typeof sentFp !== 'string' || stored?.source !== 'login') return;
    if (tokenFingerprint(stored.token) !== sentFp) return;
    const sent = resolveSentSession();
    const backsThisView = sent?.from === 'account-login' && sent.token === stored.token;
    if (backsThisView) {
      markStaffSessionEnded(
        bootstrap?.workspace ? bootstrapLoginPayload(bootstrap) : null,
        token,
        sentFp,
        'login',
      );
    }
    clearHubAccountSession();
  }, [hubs.error, bootstrap, token]);

  const entries = useMemo(
    () =>
      (hubs.data?.hubs ?? []).filter(
        (h) => h.role === 'staff' && h.state === 'open' && hubPathOf(h) !== null,
      ),
    [hubs.data],
  );
  const needle = normalize(filter.trim());
  const visible = needle
    ? entries.filter((h) => normalize(h.client_name).includes(needle))
    : entries;
  const groups = groupHubsByWorkspace(visible);

  if (!hasAccount || hubs.isError || !hubs.data) return null;
  if (!entries.some((h) => !isCurrent(h))) return null;

  function isCurrent(h: HubAccountHub): boolean {
    return !!h.token && canonicalHubToken(h.token) === token;
  }

  function choose(h: HubAccountHub) {
    const path = hubPathOf(h);
    if (!path || isCurrent(h)) return;
    // The section is whatever follows the token segment, whichever form of the token the path has.
    const section = /^\/[^/]+\/hub\/[^/]+\/([^/]+)/.exec(pathname)?.[1] ?? '';
    navigate(FIXED_SECTIONS.has(section) ? `${path}/${section}` : path);
    onPick?.();
    setOpen(false);
    setFilter('');
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full min-h-[40px] items-center justify-between gap-2 rounded-lg border hub-border px-3 text-[13.5px] font-medium hub-txt"
      >
        <span>{t('hub.staff.switcher.toggle')}</span>
        <ChevronDown size={16} aria-hidden="true" className={open ? 'rotate-180' : undefined} />
      </button>
      {open && (
        <div id={panelId} className="flex flex-col gap-2">
          {entries.length > SEARCH_THRESHOLD && (
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t('hub.staff.switcher.searchLabel')}
              placeholder={t('hub.staff.switcher.searchPlaceholder')}
              className="w-full box-border h-10 rounded-lg border hub-border hub-bg-card hub-txt px-3 text-[14px] outline-none"
            />
          )}
          <div className="flex max-h-[240px] flex-col gap-2 overflow-y-auto">
            {groups.length === 0 && (
              <p className="m-0 px-1 text-[13px] hub-tx2">{t('hub.staff.switcher.empty')}</p>
            )}
            {groups.map((g) => (
              <div key={g.key} role="group" aria-label={g.name} className="flex flex-col gap-0.5">
                {groupHubsByWorkspace(entries).length > 1 && (
                  <div className="px-2 pt-1 text-[12px] font-semibold uppercase tracking-wide hub-tx3">
                    {g.name}
                  </div>
                )}
                {g.hubs.map((h) => {
                  const current = isCurrent(h);
                  return (
                    <button
                      key={`${g.key}:${h.cliente_id}`}
                      type="button"
                      aria-current={current ? 'true' : undefined}
                      disabled={current}
                      onClick={() => choose(h)}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px] hub-txt hover:bg-[var(--hub-soft)] disabled:opacity-60"
                    >
                      <span className="min-w-0 truncate">{h.client_name}</span>
                      {current && (
                        <span className="shrink-0 text-[12px] hub-tx3">
                          {t('hub.staff.switcher.current')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
