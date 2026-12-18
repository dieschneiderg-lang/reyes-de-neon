// Iconos propios del inicio (trazo de neón, heredan `currentColor`).
import type { ComponentChildren } from 'preact';

function Icon(props: { size?: number; children: ComponentChildren }) {
  const s = props.size ?? 26;
  return (
    <svg
      viewBox="0 0 24 24"
      width={s}
      height={s}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {props.children}
    </svg>
  );
}

/** Escuadrón: casco con visor. */
export function SquadIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M5 14a7 7 0 0 1 14 0v5H5Z" />
      <path d="M8 14h8" />
      <path d="M12 7V3l3 2" />
    </Icon>
  );
}

/** Libro de tácticas: libro abierto con chispa. */
export function BookIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M3 5.5C6 4.5 9 4.8 12 6.5c3-1.7 6-2 9-1V19c-3-1-6-.7-9 1-3-1.7-6-2-9-1Z" />
      <path d="M12 6.5V20" />
      <path d="m16.5 9.2.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6Z" fill="currentColor" stroke-width="1" />
    </Icon>
  );
}

/** Perfil: busto. */
export function ProfileIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4 20.5c1.2-4 4.3-6 8-6s6.8 2 8 6" />
    </Icon>
  );
}

/** Ajustes: engranaje. */
export function SettingsIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </Icon>
  );
}

export function BoltIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M13 2 5 13.5h6L10 22l9-12h-6Z" fill="currentColor" stroke-width="1.4" />
    </Icon>
  );
}

export function LinkIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
    </Icon>
  );
}

export function KeyIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </Icon>
  );
}

export function BotIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <rect x="4.5" y="8" width="15" height="11" rx="3" />
      <path d="M12 8V4.5" />
      <circle cx="12" cy="3.5" r="1" fill="currentColor" />
      <path d="M9 13h.01M15 13h.01" stroke-width="3" />
      <path d="M2.5 12.5v3M21.5 12.5v3" />
    </Icon>
  );
}

export function DownloadIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M12 3v12M7 10l5 5 5-5M4.5 20h15" />
    </Icon>
  );
}

export function DiceIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="3" />
    </Icon>
  );
}

export function CloseIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}

export function CopyIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </Icon>
  );
}

export function ShareIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="6" r="2.6" />
      <circle cx="18" cy="18" r="2.6" />
      <path d="m8.3 10.8 7.4-3.6M8.3 13.2l7.4 3.6" />
    </Icon>
  );
}

/** La corona del logotipo (la de public/icons/icon.svg), en colores de tokens. */
export function CrownMark(props: { size?: number }) {
  const s = props.size ?? 40;
  return (
    <svg viewBox="100 120 312 262" width={s} height={(s * 262) / 312} aria-hidden="true" class="crown-mark">
      <defs>
        <linearGradient id="rdn-crown-neon" gradientUnits="userSpaceOnUse" x1="118" y1="0" x2="394" y2="0">
          <stop offset="0" stop-color="var(--cyan)" />
          <stop offset="0.5" stop-color="var(--violet)" />
          <stop offset="1" stop-color="var(--magenta)" />
        </linearGradient>
      </defs>
      <g fill="none" stroke-linejoin="round" stroke-linecap="round">
        <path
          d="M140 322 L118 196 L198 256 L256 152 L314 256 L394 196 L372 322 Z"
          fill="url(#rdn-crown-neon)"
          fill-opacity="0.22"
          stroke="url(#rdn-crown-neon)"
          stroke-width="18"
        />
        <path d="M140 362 H372" stroke="url(#rdn-crown-neon)" stroke-width="22" />
        <path
          d="M140 322 L118 196 L198 256 L256 152 L314 256 L394 196 L372 322 Z"
          stroke="var(--text)"
          stroke-opacity="0.85"
          stroke-width="5"
        />
      </g>
      <circle cx="118" cy="180" r="20" fill="var(--cyan)" />
      <circle cx="256" cy="134" r="22" fill="var(--text)" />
      <circle cx="394" cy="180" r="20" fill="var(--magenta)" />
    </svg>
  );
}

/** Entrenar: pesa de gimnasio. */
export function TrainIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M3 10v4M6 7v10M18 7v10M21 10v4" />
      <path d="M6 12h12" />
    </Icon>
  );
}
