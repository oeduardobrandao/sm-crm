import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, Sun, Moon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../HubContext';
import { compactHubToken } from '../lib/hubLinks';
import { useHubLook } from '../hooks/useHubLook';
import { usePendingApprovalsCount } from '../hooks/usePendingApprovalsCount';
import { useMensagensUnreadCount } from '../hooks/useMensagensUnreadCount';
import { getVisibleNavItems, type HubBadgeKey } from './navItems';
import { PAUTA_BADGE_CLASS, pautaBadgeStyle } from './pautaNav';
import { ClientAvatar } from '../components/ClientAvatar';
import { WorkspaceMark, isWordmarkStyle } from '../components/WorkspaceMark';
import { HubAccountMenu } from './HubAccountMenu';
import { HubClientSwitcher } from './HubClientSwitcher';
import { FlagIcon } from '@mesaas/ui/FlagIcon';
import { changeLanguage, SUPPORTED_LANGUAGES } from '@mesaas/i18n';
import type { Language } from '@mesaas/i18n';

function cycleLanguage(current: string) {
  const idx = SUPPORTED_LANGUAGES.indexOf(current as Language);
  changeLanguage(SUPPORTED_LANGUAGES[(idx + 1) % SUPPORTED_LANGUAGES.length]);
}

export function HubMobileNav() {
  const { bootstrap, theme, toggleTheme, token, workspace, person, signOut, viewer, readOnly } =
    useHub();
  const accountPerson = readOnly
    ? { nome: viewer.kind === 'staff' ? viewer.nome : '', email: '' }
    : person;
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const pauta = useHubLook() === 'pauta';
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const pendingCount = usePendingApprovalsCount(token, bootstrap.feature_linha_editorial === true);
  const mensagensUnread = useMensagensUnreadCount(token, bootstrap.feature_mensagens);
  const badgeCounts: Record<HubBadgeKey, number> = {
    aprovacoes: pendingCount,
    mensagens: mensagensUnread,
  };
  const pendingTotal = pendingCount + mensagensUnread;
  const navItems = getVisibleNavItems(
    bootstrap.feature_mensagens,
    bootstrap.feature_agenda ?? false,
  );

  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLAnchorElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // A sentinel at the top of the document tells us when the page has scrolled,
  // without caring which element is the scroll container (a scroll listener
  // would have to guess between window and body). Mirrors VideoPrewarm's guard
  // so jsdom, which has no IntersectionObserver, simply stays un-scrolled.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = drawerRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled])',
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    firstItemRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="md:hidden h-px -mb-px" />
      {/* Reserves the flow height the fixed bar no longer occupies. */}
      <div aria-hidden="true" className="md:hidden h-[calc(70px+var(--hub-staff-h,0px))]" />

      {/* The bar detaches into a floating, blurred pill once the page scrolls;
          at rest it sits flush so the page still opens on its own heading.
          `pointer-events-none` keeps the transparent gutter around the pill
          from swallowing taps meant for the content scrolling behind it.

          Deliberately `fixed`, not `sticky`: main.tsx pulls in the CRM's global
          stylesheet, which sets `overflow-x: hidden` on #root. That computes
          overflow-y to `auto`, making #root a scroll container whose scrollport
          is its own full height — so a sticky descendant has nothing to stick
          to and just scrolls away. Ancestor overflow doesn't affect `fixed`. */}
      <header className="md:hidden fixed top-[var(--hub-staff-h,0px)] left-0 right-0 z-20 px-3 py-2 pointer-events-none">
        <div
          className={`pointer-events-auto h-[54px] px-4 ${
            pauta ? 'rounded-[var(--hub-r-card)]' : 'rounded-2xl'
          } flex items-center justify-between border transition-[background-color,border-color,box-shadow] duration-200 ${
            scrolled
              ? 'hub-border shadow-[0_10px_30px_-12px_rgba(0,0,0,.35)]'
              : 'border-transparent'
          }`}
          style={
            scrolled
              ? {
                  background: 'color-mix(in srgb, var(--hub-card) 80%, transparent)',
                  backdropFilter: 'saturate(180%) blur(14px)',
                  WebkitBackdropFilter: 'saturate(180%) blur(14px)',
                }
              : undefined
          }
        >
          <span className="flex items-center gap-2 min-w-0">
            <WorkspaceMark size={28} />
            {!isWordmarkStyle(bootstrap) && (
              <span
                className={
                  pauta
                    ? 'font-display text-[15px] hub-display-title hub-txt truncate'
                    : 'font-display text-[15px] font-medium hub-txt truncate'
                }
              >
                {bootstrap.workspace.name}
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            {/* Next to the account button the name only fits from 360px up; below that it is
                still in the drawer. */}
            <span
              className={`text-[12px] hub-tx3 truncate max-w-[100px] ${
                accountPerson ? 'max-[359px]:hidden' : ''
              }`}
            >
              {bootstrap.cliente_nome}
            </span>
            {accountPerson && (
              <HubAccountMenu person={accountPerson} onSignOut={signOut} staff={readOnly}>
                {(close) => readOnly && <HubClientSwitcher onPick={close} />}
              </HubAccountMenu>
            )}
            <button
              type="button"
              ref={triggerRef}
              aria-label={
                pauta && pendingTotal > 0
                  ? t('nav.openMenuPending', { count: pendingTotal })
                  : t('nav.openMenu', 'Abrir menu')
              }
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => setOpen(true)}
              className={
                pauta
                  ? 'relative w-10 h-10 rounded-[var(--hub-r-ctl)] border hub-border flex items-center justify-center hub-txt'
                  : 'w-10 h-10 rounded-lg border hub-border flex items-center justify-center hub-txt'
              }
            >
              <Menu size={18} />
              {pauta && pendingTotal > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 text-[10.5px] font-bold flex items-center justify-center"
                  style={{
                    background: 'var(--hub-primary)',
                    color: 'var(--hub-primary-fg)',
                    borderRadius: 'var(--hub-r-chip)',
                  }}
                >
                  {pendingTotal}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {open && (
        <div className="md:hidden fixed inset-0 z-40">
          <div
            className="absolute inset-0 bg-black/35"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('nav.menu', 'Menu')}
            className="hub-fade-up absolute top-0 right-0 bottom-0 w-[min(300px,84vw)] hub-bg-card border-l hub-border flex flex-col p-3 overflow-y-auto shadow-[0_20px_40px_rgba(0,0,0,.15)]"
          >
            <div className="flex items-center justify-between px-2 pb-3.5">
              <span className="flex items-center gap-2 min-w-0">
                <WorkspaceMark size={28} />
                {!isWordmarkStyle(bootstrap) && (
                  <span
                    className={
                      pauta
                        ? 'font-display text-[15px] hub-display-title hub-txt truncate'
                        : 'font-display text-[15px] font-medium hub-txt truncate'
                    }
                  >
                    {bootstrap.workspace.name}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('actions.close', 'Fechar')}
                className={`w-9 h-9 ${
                  pauta ? 'rounded-[var(--hub-r-ctl)]' : 'rounded-full'
                } flex items-center justify-center hub-tx2 hover:bg-[var(--hub-soft)]`}
              >
                <X size={18} />
              </button>
            </div>
            <nav className="flex flex-col gap-0.5">
              {navItems.map(({ label, labelKey, icon: Icon, path, badge: badgeKey }, i) => {
                const href = `${base}${path}`;
                const active =
                  path === '' ? pathname === base : pathname.startsWith(`${base}${path}`);
                const badge = badgeKey ? badgeCounts[badgeKey] : null;
                return (
                  <Link
                    key={path}
                    to={href}
                    ref={i === 0 ? firstItemRef : undefined}
                    onClick={() => setOpen(false)}
                    className={
                      pauta
                        ? `flex items-center gap-3 px-3 py-3 rounded-[var(--hub-r-ctl)] min-h-[48px] transition-colors ${
                            active
                              ? 'font-semibold hub-nav-pill'
                              : 'font-medium hub-tx2 hover:bg-[var(--hub-soft)]'
                          }`
                        : `flex items-center gap-3 px-3 py-3 rounded-lg min-h-[48px] transition-colors ${
                            active
                              ? 'font-semibold hub-nav-active hub-bg-soft'
                              : 'font-medium hub-tx2 hover:bg-[var(--hub-soft)]'
                          }`
                    }
                  >
                    <Icon size={18} strokeWidth={active ? 2.25 : 1.75} />
                    <span className="flex-1 text-[15px]">{t(labelKey, label)}</span>
                    {!!badge &&
                      (pauta ? (
                        <span className={PAUTA_BADGE_CLASS} style={pautaBadgeStyle(active)}>
                          {badge}
                        </span>
                      ) : (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full text-[12px] font-bold flex items-center justify-center hub-btn-primary">
                          {badge}
                        </span>
                      ))}
                  </Link>
                );
              })}
            </nav>
            <div className="mt-auto flex items-center gap-3 px-2 pt-3.5 border-t hub-border">
              <ClientAvatar
                name={bootstrap.cliente_nome}
                photoUrl={bootstrap.cliente_foto_url}
                size={32}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold truncate hub-txt">
                  {bootstrap.cliente_nome}
                </div>
              </div>
              <button
                onClick={() => cycleLanguage(i18n.language)}
                aria-label={t('sidebar.language')}
                className={
                  pauta
                    ? 'w-9 h-9 flex items-center justify-center rounded-[var(--hub-r-ctl)] border hub-border hover:bg-[var(--hub-soft)] transition-colors'
                    : 'w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--hub-soft)] transition-colors'
                }
              >
                <FlagIcon lang={(i18n.language as Language) || 'pt'} size={20} />
              </button>
              <button
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? t('sidebar.lightMode') : t('sidebar.darkMode')}
                className={
                  pauta
                    ? 'w-9 h-9 flex items-center justify-center rounded-[var(--hub-r-ctl)] border hub-border hub-tx3 hover:bg-[var(--hub-soft)] transition-colors'
                    : 'w-9 h-9 flex items-center justify-center rounded-full hub-tx3 hover:bg-[var(--hub-soft)] transition-colors'
                }
              >
                {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
