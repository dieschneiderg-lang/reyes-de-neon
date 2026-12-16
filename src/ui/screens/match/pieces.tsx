// Siluetas mínimas de las piezas para el marcador de capturas (se leen a 14–16 px).
import type { Color, PieceType } from '../../../shared/types';

const PATHS: Record<PieceType, string> = {
  p: 'M12 3.5a3.6 3.6 0 0 1 2.3 6.4c1.3.7 2 1.8 2 3.1h-2.1l1.3 4.5H8.5L9.8 13H7.7c0-1.3.7-2.4 2-3.1A3.6 3.6 0 0 1 12 3.5ZM6.5 18.5h11v2.5h-11Z',
  n: 'M7 21h11v-2.2c0-4.6-.9-8.5-3.4-11.3L13.5 4l-1.6 2.2L9 8.5 6.2 13l1.6 1.7 3.4-1.6c-.4 2-2 3.7-4.2 5.7Z',
  b: 'M12 2.5c.9 0 1.6.7 1.6 1.6l-.3.8c2.2 1.3 3.5 3.5 3.5 5.7 0 2-1.1 3.5-2.6 4.2l.9 2.7H8.9l.9-2.7C8.3 14.1 7.2 12.6 7.2 10.6c0-2.2 1.3-4.4 3.5-5.7l-.3-.8c0-.9.7-1.6 1.6-1.6Zm.9 4.5-1.8 4.4 1.3.6 1.8-4.4ZM6.5 18.5h11V21h-11Z',
  r: 'M6 3.5h2.6v2.4h2.1V3.5h2.6v2.4h2.1V3.5H18V9l-2 1.6v6.4l1.5 1.5H6.5L8 17v-6.4L6 9Z M6 19h12v2H6Z',
  q: 'M4 7.5 7 15l2-6.5 3 6.5 3-6.5 2 6.5 3-7.5-1 10H5ZM4.4 6.5a1.6 1.6 0 1 1 0-.1Zm5 .5a1.6 1.6 0 1 1 0-.1Zm5.2 0a1.6 1.6 0 1 1 0-.1Zm5 -.5a1.6 1.6 0 1 1 0-.1ZM5.5 18.5h13V21h-13Z',
  k: 'M11 2h2v2h2v2h-2v2.2c3 .6 5 2.7 5 5.3 0 1.7-.9 3.1-2.2 4H8.2C6.9 16.6 6 15.2 6 13.5c0-2.6 2-4.7 5-5.3V6H9V4h2ZM6.5 18.5h11V21h-11Z',
};

export function PieceGlyph(props: { type: PieceType; color: Color; size?: number }) {
  const s = props.size ?? 16;
  const white = props.color === 'w';
  return (
    <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" class="match-glyph">
      <path
        d={PATHS[props.type]}
        style={{
          fill: white ? 'var(--piece-w-fill)' : 'var(--piece-b-fill)',
          stroke: white ? 'var(--piece-w-stroke)' : 'var(--piece-b-stroke)',
          strokeWidth: 1.3,
          strokeLinejoin: 'round',
          fillRule: 'evenodd',
        }}
      />
    </svg>
  );
}

export const PIECE_NAMES_ES: Record<PieceType, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};
