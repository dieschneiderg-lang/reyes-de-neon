/**
 * Dibujo del tablero. El fondo, las casillas, el marco de neón y las coordenadas se hornean en un
 * canvas auxiliar (se repinta solo si cambian tema, tamaño u orientación); los resaltados (última
 * jugada, selección, pistas, jaque, premove) se pintan cada fotograma encima, que son pocas formas.
 * Colores: siempre del tema (src/shared/themes.ts); solo se derivan mezclas.
 */
import type { BoardTheme } from '../../shared/themes';
import { FILES, RANKS, type Square } from '../../shared/types';
import type { GlowAtlas } from '../fx/glow';
import { BLACK, mix, WHITE } from '../util/color';
import { squareToScreen } from './geometry';
import type { BoardView } from './view';

/** Fondo de la arena alrededor del tablero (lo usa también la Stage para limpiar los bordes). */
export function arenaBackground(theme: BoardTheme): string {
  return mix(theme.board.dark, BLACK, 0.72);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Hornea fondo + tablero en `ctx` (tamaño del lienzo en px de dispositivo). */
export function paintBoard(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme, dpr: number, low: boolean): void {
  const { x, y, size, sq, frame } = view;
  const b = theme.board;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Noche: degradado vertical y un resplandor del color del marco detrás del tablero.
  const bg = ctx.createLinearGradient(0, 0, 0, view.height);
  bg.addColorStop(0, mix(b.dark, BLACK, 0.55));
  bg.addColorStop(1, mix(b.dark, BLACK, 0.8));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, view.width, view.height);
  if (!low) {
    const glow = ctx.createRadialGradient(x + size / 2, y + size / 2, size * 0.2, x + size / 2, y + size / 2, size * 0.85);
    glow.addColorStop(0, mix(b.frame, BLACK, 0.82));
    glow.addColorStop(1, mix(b.dark, BLACK, 0.8));
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, view.width, view.height);
    ctx.globalAlpha = 1;
  }

  // Marco de neón: trazos apilados (ancho y tenue → fino y brillante).
  const fx = x - frame * 0.5;
  const fy = y - frame * 0.5;
  const fs = size + frame;
  const radius = frame * 1.6;
  ctx.strokeStyle = b.frame;
  for (const [w, a] of [
    [frame * 4.2, 0.07],
    [frame * 2.4, 0.16],
    [frame * 1.2, 0.55],
    [frame * 0.45, 1],
  ] as const) {
    if (low && w > frame * 3) continue;
    ctx.globalAlpha = a;
    ctx.lineWidth = w;
    roundRect(ctx, fx, fy, fs, fs, radius);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Casillas.
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      ctx.fillStyle = (r + f) % 2 === 1 ? b.light : b.dark;
      ctx.fillRect(x + f * sq, y + r * sq, sq + 0.5, sq + 0.5);
    }
  }
  // Volumen sutil: más luz arriba, más sombra abajo (lectura de «suelo»).
  const shade = ctx.createLinearGradient(0, y, 0, y + size);
  shade.addColorStop(0, mix(b.light, WHITE, 0.2));
  shade.addColorStop(0.5, b.light);
  shade.addColorStop(1, BLACK);
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, size, size);
  // Bisel: una línea de luz en el borde superior de cada casilla clara.
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = mix(b.light, WHITE, 0.6);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) ctx.fillRect(x + f * sq, y + r * sq, sq, Math.max(1, sq * 0.03));
  }
  ctx.globalAlpha = 1;

  // Líneas finas entre casillas.
  ctx.strokeStyle = b.edge;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    ctx.moveTo(x + i * sq, y);
    ctx.lineTo(x + i * sq, y + size);
    ctx.moveTo(x, y + i * sq);
    ctx.lineTo(x + size, y + i * sq);
  }
  ctx.stroke();

  // Coordenadas pequeñas: letras en la fila de abajo (esquina inferior derecha), números en la
  // columna de la izquierda (esquina superior izquierda).
  const fs2 = Math.max(7, sq * 0.2);
  ctx.font = `700 ${fs2}px 'Exo 2 Variable', 'Exo 2', system-ui, sans-serif`;
  ctx.fillStyle = b.coord;
  ctx.globalAlpha = 0.85;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';
  for (const file of FILES) {
    const sqName = `${file}${view.orientation === 'w' ? '1' : '8'}` as Square;
    const { col } = squareToScreen(sqName, view.orientation);
    ctx.fillText(file, x + (col + 1) * sq - sq * 0.07, y + size - sq * 0.07);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const rank of RANKS) {
    const sqName = `${view.orientation === 'w' ? 'a' : 'h'}${rank}` as Square;
    const { row } = squareToScreen(sqName, view.orientation);
    ctx.fillText(rank, x + sq * 0.07, y + row * sq + sq * 0.06);
  }
  ctx.globalAlpha = 1;
}

export interface HighlightState {
  lastMove: { from: Square; to: Square } | null;
  check: Square | null;
  premove: { from: Square; to: Square } | null;
  selected: Square | null;
  dests: ReadonlySet<Square>;
  captures: ReadonlySet<Square>;
  hover: Square | null;
}

/** Resaltados de casilla. Se llama con la transformación de la cámara ya puesta (px CSS). */
export function paintHighlights(
  ctx: CanvasRenderingContext2D,
  view: BoardView,
  theme: BoardTheme,
  h: HighlightState,
  atlas: GlowAtlas,
  timeMs: number,
): void {
  const sq = view.sq;
  const fx = theme.fx;
  const fillSq = (s: Square, color: string, alpha: number, inset = 0): void => {
    const r = view.squareRect(s);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(r.x + inset, r.y + inset, r.width - 2 * inset, r.height - 2 * inset);
  };
  const strokeSq = (s: Square, color: string, alpha: number, width: number): void => {
    const r = view.squareRect(s);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.strokeRect(r.x + width / 2, r.y + width / 2, r.width - width, r.height - width);
  };

  if (h.lastMove) {
    // Aditivo: el dorado ilumina la casilla en vez de agrisarla.
    ctx.globalCompositeOperation = 'lighter';
    fillSq(h.lastMove.from, fx.lastMove, 0.1);
    fillSq(h.lastMove.to, fx.lastMove, 0.16);
    ctx.globalCompositeOperation = 'source-over';
    strokeSq(h.lastMove.from, fx.lastMove, 0.3, Math.max(1, sq * 0.025));
    strokeSq(h.lastMove.to, fx.lastMove, 0.6, Math.max(1, sq * 0.035));
  }
  if (h.premove) {
    fillSq(h.premove.from, fx.premove, 0.3);
    fillSq(h.premove.to, fx.premove, 0.45);
  }
  if (h.check) {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.008);
    fillSq(h.check, fx.check, 0.22 + 0.2 * pulse);
    const r = view.squareRect(h.check);
    const rad = sq * (0.75 + 0.15 * pulse);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55 + 0.35 * pulse;
    ctx.drawImage(atlas.get(fx.check, 'soft'), r.x + r.width / 2 - rad, r.y + r.height / 2 - rad, rad * 2, rad * 2);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (h.selected) {
    fillSq(h.selected, fx.select, 0.26);
    strokeSq(h.selected, fx.select, 0.8, Math.max(1.5, sq * 0.045));
  }
  if (h.hover && h.hover !== h.selected) strokeSq(h.hover, fx.select, 0.9, Math.max(2, sq * 0.06));

  // Pistas: punto en casilla vacía, anillo en capturas.
  if (h.dests.size > 0) {
    ctx.fillStyle = fx.hint;
    ctx.strokeStyle = fx.hint;
    for (const d of h.dests) {
      const r = view.squareRect(d);
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      if (h.captures.has(d)) {
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = sq * 0.075;
        ctx.beginPath();
        ctx.arc(cx, cy, sq * 0.42, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(cx, cy, sq * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}
