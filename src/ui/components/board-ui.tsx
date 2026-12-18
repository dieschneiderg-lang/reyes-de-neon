// Piezas de interfaz alrededor del tablero: lista de jugadas y el interruptor Arena/Clásico.
import { useEffect, useRef } from 'preact/hooks';
import type { BoardStyle } from '../../meta';
import { moveRows } from '../game/format';
import { audio, haptic, store } from '../services';

interface SanRecord {
  color: 'w' | 'b';
  san: string;
  fenAfter: string;
}

/**
 * Lista de jugadas en notación algebraica (SAN). `panel`: tabla con scroll (escritorio);
 * `strip`: una sola línea desplazable (móvil). Siempre se queda mostrando la última jugada.
 */
export function MoveList(props: { records: readonly SanRecord[]; variant: 'panel' | 'strip'; testId?: string; class?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const rows = moveRows(props.records);
  const count = props.records.length;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (props.variant === 'strip') el.scrollLeft = el.scrollWidth;
    else el.scrollTop = el.scrollHeight;
  }, [count, props.variant]);
  const lastIndex = count - 1;
  let i = -1;
  const cell = (san: string | undefined, side: 'w' | 'b') => {
    if (san === undefined) return <span class={`movelist__san movelist__san--${side} is-empty`}>{side === 'w' ? '…' : ''}</span>;
    i++;
    return <span class={`movelist__san movelist__san--${side}${i === lastIndex ? ' is-last' : ''}`}>{san}</span>;
  };
  return (
    <div
      ref={ref}
      class={`movelist movelist--${props.variant}${props.class ? ` ${props.class}` : ''}`}
      data-testid={props.testId ?? 'move-list'}
      data-count={count}
      aria-label="Lista de jugadas"
      role="log"
    >
      {rows.length === 0 ? <span class="movelist__empty">Sin jugadas todavía</span> : null}
      {rows.map((r) => (
        <div key={r.no} class="movelist__row tabular">
          <span class="movelist__no">{r.no}.</span>
          {cell(r.w, 'w')}
          {cell(r.b, 'b')}
        </div>
      ))}
    </div>
  );
}

/** Interruptor rápido entre el tablero Arena y el Clásico (se guarda en los ajustes). */
export function BoardStyleToggle(props: { style: BoardStyle; testId?: string; compact?: boolean }) {
  const next: BoardStyle = props.style === 'arena' ? 'classic' : 'arena';
  return (
    <button
      type="button"
      class={`style-toggle${props.compact ? ' style-toggle--compact' : ''}`}
      data-testid={props.testId ?? 'practice-style-toggle'}
      data-style={props.style}
      aria-label={`Tablero: ${props.style === 'arena' ? 'Arena' : 'Clásico'}. Toca para cambiar a ${next === 'arena' ? 'Arena' : 'Clásico'}.`}
      onClick={() => {
        store.updateSettings({ boardStyle: next });
        audio.play('ui-toggle');
        haptic('select');
      }}
    >
      <span class={`style-toggle__opt${props.style === 'arena' ? ' is-on' : ''}`}>Arena</span>
      <span class={`style-toggle__opt${props.style === 'classic' ? ' is-on' : ''}`}>Clásico</span>
    </button>
  );
}
