// Componentes compartidos por todas las pantallas. Estilos en ./components.css.
import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { formatElo, PROVISIONAL_RD } from '../../meta';
import type { PlayerInfo } from '../../shared/types';
import { back } from '../nav';
import { audio, haptic, toasts } from '../services';
import './components.css';

/** Barra superior con botón «atrás» y título. */
export function TopBar(props: { title: string; onBack?: () => void; right?: ComponentChildren; tone?: 'cyan' | 'magenta' | 'gold' }) {
  const onBack = (): void => {
    audio.play('ui-back');
    haptic('tap');
    if (props.onBack) props.onBack();
    else back();
  };
  return (
    <header class="topbar">
      <button type="button" class="topbar__back" aria-label="Volver" onClick={onBack}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <h1 class={`topbar__title display neon-text-${props.tone ?? 'cyan'}`}>{props.title}</h1>
      <div class="topbar__right">{props.right}</div>
    </header>
  );
}

/** Panel inferior deslizante (menús, confirmaciones). Se cierra tocando fuera o con Escape. */
export function Sheet(props: { open: boolean; onClose?: () => void; title?: string; children: ComponentChildren; dismissable?: boolean }) {
  const dismissable = props.dismissable !== false;
  useEffect(() => {
    if (!props.open || !dismissable) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.open, dismissable, props.onClose]);
  if (!props.open) return null;
  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={props.title}>
      <div class="sheet__scrim" onClick={dismissable ? props.onClose : undefined} />
      <div class="sheet__panel panel">
        {props.title ? <h2 class="sheet__title display">{props.title}</h2> : null}
        {props.children}
      </div>
    </div>
  );
}

/** Avisos breves. Se monta una vez en la raíz. */
export function Toasts() {
  return (
    <div class="toasts" aria-live="polite">
      {toasts.value.map((t) => (
        <div key={t.id} class={`toast toast--${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Icono de trofeo (inline, hereda color). */
export function TrophyIcon(props: { size?: number }) {
  const s = props.size ?? 18;
  return (
    <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" class="icon-trophy">
      <path
        d="M7 3h10v3h3v2a5 5 0 0 1-4.4 5A5 5 0 0 1 13 15.9V18h3v3H8v-3h3v-2.1A5 5 0 0 1 8.400 13 5 5 0 0 1 4 8V6h3V3Zm0 5H6a3 3 0 0 0 1.500 2.600A9 9 0 0 1 7 8Zm10 0a9 9 0 0 1-.5 2.600A3 3 0 0 0 18 8h-1Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Elo de partidas en una píldora: «Elo 1500?» (el «?» = aún provisional). Para el rival sin Elo
 * (versión antigua del juego) no se pinta nada.
 */
export function EloTag(props: { rating?: number; provisional?: boolean; testId?: string; compact?: boolean; class?: string }) {
  if (typeof props.rating !== 'number' || !Number.isFinite(props.rating)) return null;
  const text = formatElo(props.rating, !!props.provisional);
  return (
    <span
      class={`elo-tag tabular${props.compact ? ' elo-tag--compact' : ''}${props.class ? ` ${props.class}` : ''}`}
      data-testid={props.testId}
      aria-label={`Elo ${text}${props.provisional ? ' (provisional)' : ''}`}
    >
      <span class="elo-tag__label">Elo</span>
      {text}
    </span>
  );
}

/** Elo de un jugador tal como lo presenta (rival o yo): provisional si su RD es alto. */
export function PlayerElo(props: { info: PlayerInfo; testId?: string; compact?: boolean; class?: string }) {
  const { rating, ratingRd } = props.info;
  return (
    <EloTag
      rating={rating}
      provisional={(ratingRd ?? PROVISIONAL_RD + 1) > PROVISIONAL_RD}
      testId={props.testId}
      compact={props.compact}
      class={props.class}
    />
  );
}

/** Botón arcade con sonido y vibración. `variant`: clases de base.css (magenta, gold, lime, violet, red, ghost). */
export function Button(props: {
  children: ComponentChildren;
  onClick?: () => void;
  variant?: 'magenta' | 'gold' | 'lime' | 'violet' | 'red' | 'ghost';
  size?: 'big' | 'small';
  block?: boolean;
  disabled?: boolean;
  class?: string;
  ariaLabel?: string;
  testId?: string;
}) {
  const cls = ['btn'];
  if (props.variant) cls.push(`btn--${props.variant}`);
  if (props.size) cls.push(`btn--${props.size}`);
  if (props.block) cls.push('btn--block');
  if (props.class) cls.push(props.class);
  return (
    <button
      type="button"
      class={cls.join(' ')}
      disabled={props.disabled}
      aria-label={props.ariaLabel}
      data-testid={props.testId}
      onClick={() => {
        audio.play('ui-tap');
        haptic('tap');
        props.onClick?.();
      }}
    >
      {props.children}
    </button>
  );
}
export { BoardStyleToggle, MoveList } from './board-ui';
