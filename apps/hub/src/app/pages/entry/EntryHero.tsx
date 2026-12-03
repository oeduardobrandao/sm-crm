import type { ReactNode } from 'react';

/** The Mesaas Hub app icon, drawn inline so the entry needs no hosted asset. */
function HubAppMark() {
  return (
    <svg
      className="hub-app-entry__mark"
      viewBox="0 0 64 64"
      role="img"
      aria-label="Mesaas Hub"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <clipPath id="hub-app-mark-clip">
          <rect width="64" height="64" rx="15" />
        </clipPath>
        <linearGradient
          id="hub-app-mark-warm"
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
      {/* Drawn on the icon's own 1024 grid, scaled down to the 64 viewBox. */}
      <g clipPath="url(#hub-app-mark-clip)">
        <g transform="scale(0.0625)">
          <rect width="512" height="512" fill="#3984ff" />
          <rect x="512" width="512" height="512" fill="#6ac9d0" />
          <rect y="512" width="512" height="512" fill="#ff3f3f" />
          <rect x="512" y="512" width="512" height="512" fill="url(#hub-app-mark-warm)" />
          <g fill="#fdfdfe">
            <path d="M903 501.5A383.5 383.5 0 0 0 519.5 118v383.5z" />
            <path d="M119 501.5A383.5 383.5 0 0 1 502.5 118v383.5z" />
            <path d="M519.5 907A383.5 383.5 0 0 0 903 523.5H519.5z" />
            <path d="M502.5 907A383.5 383.5 0 0 1 119 523.5h383.5z" />
          </g>
        </g>
      </g>
    </svg>
  );
}

interface Props {
  title: string;
  subtitle: ReactNode;
}

/** Centered head of the sign-in steps (Entrar, Código): app icon, title, one line of help. */
export function EntryHero({ title, subtitle }: Props) {
  return (
    <header className="hub-app-entry__hero">
      <HubAppMark />
      <h1 className="hub-app-entry__title">{title}</h1>
      <p className="hub-app-entry__subtitle">{subtitle}</p>
    </header>
  );
}
