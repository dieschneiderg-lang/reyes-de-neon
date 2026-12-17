// Iconos de la práctica (trazo de neón, heredan `currentColor`).
import type { ComponentChildren } from 'preact';

function Icon(props: { size?: number; children: ComponentChildren }) {
  const s = props.size ?? 24;
  return (
    <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      {props.children}
    </svg>
  );
}

/** Diana: práctica. */
export function TargetIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </Icon>
  );
}

/** Dado: al azar. */
export function ShuffleIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" />
      <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" />
      <circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" />
    </Icon>
  );
}

/** Llama: racha. */
export function FlameIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.8.2 1.6.9 2.6 1.8 3 .2-3 .1-5.6 1-8.2Z" />
    </Icon>
  );
}

/** Reloj: tiempo de hoy. */
export function ClockIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

/** Bombilla: pista. */
export function BulbIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" />
    </Icon>
  );
}

/** Ojo: ver solución. */
export function EyeIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

/** Flecha: siguiente. */
export function NextIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="M5 12h13M13 6l6 6-6 6" />
    </Icon>
  );
}

/** Marca de verificación. */
export function CheckIcon(props: { size?: number }) {
  return (
    <Icon size={props.size}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Icon>
  );
}
