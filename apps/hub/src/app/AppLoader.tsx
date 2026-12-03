import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The app's loading mark: the four quarters of the Mesaas Hub disc grow from the centre one by
 * one, hold, and fold back. Lives outside app/ui on purpose: the shell renders it while the lazy
 * app chunks (and their stylesheet) are still loading, so it carries its own styles and its
 * colours match the native splash (light #f2f2f7, dark #0a0c0f) instead of reading kit tokens.
 */
const CSS = `
.hub-app-loader{display:flex;align-items:center;justify-content:center}
.hub-app-loader--screen{position:fixed;inset:0;background:#f2f2f7}
html[data-theme='dark'] .hub-app-loader--screen{background:#0a0c0f}
.hub-app-loader--inline{padding:32px 0}
.hub-app-loader svg{display:block;width:64px;height:64px;border-radius:15px;box-shadow:0 8px 20px rgba(18,21,26,.12)}
.hub-app-loader--inline svg{width:44px;height:44px;border-radius:10px;box-shadow:none}
.hub-app-loader path{transform-box:view-box;transform-origin:511px 512.5px;animation:hub-app-loader-build 2s cubic-bezier(.3,1.3,.5,1) infinite both}
.hub-app-loader path:nth-of-type(2){animation-delay:.12s}
.hub-app-loader path:nth-of-type(3){animation-delay:.24s}
.hub-app-loader path:nth-of-type(4){animation-delay:.36s}
@keyframes hub-app-loader-build{0%{transform:scale(0);opacity:0}22%,70%{transform:scale(1);opacity:1}85%,100%{transform:scale(0);opacity:0}}
@keyframes hub-app-loader-fade{0%,100%{opacity:1}50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.hub-app-loader path{animation:hub-app-loader-fade 2.4s ease-in-out infinite}}
`;

export function AppLoader({ inline = false, label }: { inline?: boolean; label?: string }) {
  const { t } = useTranslation('hubMessages');
  const gradientId = useId();
  return (
    <div
      role="status"
      aria-label={label ?? t('loading', 'Carregando…')}
      className={`hub-app-loader hub-app-loader--${inline ? 'inline' : 'screen'}`}
    >
      <style>{CSS}</style>
      <svg viewBox="0 0 1024 1024" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient
            id={gradientId}
            x1="512"
            y1="513.5"
            x2="1097"
            y2="767.4"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#c6229b" />
            <stop offset="0.284" stopColor="#ea0e78" />
            <stop offset="0.582" stopColor="#fe3452" />
            <stop offset="0.757" stopColor="#fe7340" />
            <stop offset="1" stopColor="#ffc32e" />
          </linearGradient>
        </defs>
        <rect width="512" height="512" fill="#3984ff" />
        <rect x="512" width="512" height="512" fill="#6ac9d0" />
        <rect y="512" width="512" height="512" fill="#ff3f3f" />
        <rect x="512" y="512" width="512" height="512" fill={`url(#${gradientId})`} />
        {/* Clockwise from the top left, the order the quarters appear in. */}
        <g fill="#fdfdfe">
          <path d="M119 501.5A383.5 383.5 0 0 1 502.5 118v383.5z" />
          <path d="M903 501.5A383.5 383.5 0 0 0 519.5 118v383.5z" />
          <path d="M519.5 907A383.5 383.5 0 0 0 903 523.5H519.5z" />
          <path d="M502.5 907A383.5 383.5 0 0 1 119 523.5h383.5z" />
        </g>
      </svg>
    </div>
  );
}
