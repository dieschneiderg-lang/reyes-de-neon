/**
 * Dibujo del tablero. El escenario completo (ver `scene.ts`) se hornea en un canvas auxiliar (se
 * repinta solo si cambian tema, tamaño, orientación o calidad); los resaltados (última jugada,
 * selección, pistas, jaque, premove) se pintan cada fotograma encima, que son pocas formas.
 * Colores: siempre del tema (src/shared/themes.ts); solo se derivan mezclas.
 */
import type { BoardTheme } from '../../shared/themes';
import type { Square } from '../../shared/types';
import type { GlowAtlas } from '../fx/glow';
import { paintScene, sceneBackground } from './scene';
import type { BoardView } from './view';

/** Fondo de la arena alrededor del escenario (lo usa también la Stage para limpiar los bordes). */
export function arenaBackground(theme: BoardTheme): string {
  return sceneBackground(theme);
}

/** Hornea el escenario (vacío, bases, plataforma y suelo de losas) en `ctx` (px de dispositivo). */
export function paintBoard(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme, dpr: number, low: boolean): void {
  paintScene(ctx, view, theme, dpr, low);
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
