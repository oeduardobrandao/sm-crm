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
      <rect width="64" height="64" rx="15" fill="#12151a" />
      <path d="M17 20h8v9h14v-9h8v25h-8v-9H25v9h-8z" fill="#fff" />
      <circle cx="50.5" cy="14.5" r="4.5" fill="#4fc3a1" />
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
