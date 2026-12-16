/**
 * Fin de partida SIN jugada (tiempo, rendición, abandono, tablas acordadas…): el bando ganador
 * celebra, el perdedor se hunde y en tablas los dos reyes hacen un gesto neutro. Lógica pura: monta
 * una línea de tiempo sobre el mundo; la Stage la reproduce (playResult) y la salta si llega otra cosa.
 * Al terminar (o saltarse) todos vuelven a su reposo: la arena queda lista para otra partida.
 */
import type { BoardTheme } from '../../shared/themes';
import type { Color } from '../../shared/types';
import type { ClipName } from '../../shared/characters';
import { FEET_H } from '../board/view';
import type { Camera } from '../fx/camera';
import type { BannerOptions, FxLayer } from '../fx/layer';
import type { Entity, World } from '../play/world';
import { Timeline } from '../time/timeline';

export type ResultKind = 'win' | 'loss' | 'draw';

export interface ResultDeps {
  world: World;
  fx: FxLayer;
  camera: Camera;
  theme: BoardTheme;
  reducedMotion: boolean;
}

export interface ResultOptions {
  /** Cartel breve: true = texto por defecto, o el texto que quieras. Por defecto, sin cartel (la UI ya muestra el suyo). */
  banner?: boolean | string;
}

/** Cuánto dura la celebración antes de volver al reposo. */
export const RESULT_MS = 2600;

const BANNER_TEXT: Record<ResultKind, string> = { win: '¡VICTORIA!', loss: 'DERROTA', draw: 'TABLAS' };
const BANNER_TONE: Record<ResultKind, NonNullable<BannerOptions['tone']>> = { win: 'gold', loss: 'red', draw: 'violet' };

/**
 * Monta la escena de resultado. `kind` es desde el punto de vista de `viewer` (el jugador local):
 * 'win' = ganó `winner` (por defecto, viewer); 'loss' = perdió viewer (ganó el otro, salvo que se diga).
 */
export function buildResult(deps: ResultDeps, kind: ResultKind, viewer: Color, winner?: Color, o: ResultOptions = {}): Timeline {
  const tl = new Timeline();
  const { world, fx, camera, theme, reducedMotion } = deps;
  const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
  const champ: Color | null = kind === 'draw' ? null : (winner ?? (kind === 'win' ? viewer : other(viewer)));
  const live = world.entities.filter((e) => e.square && !e.dying);
  const king = (c: Color): Entity | undefined => live.find((e) => e.type === 'k' && e.color === c);
  const used: Entity[] = [];

  /** Pone un clip en bucle desde `t0` hasta RESULT_MS y vuelve al reposo (también si se salta). */
  const hold = (e: Entity, clip: ClipName, t0: number): void => {
    used.push(e);
    tl.at(t0, (skipped) => {
      if (!skipped && e.square) e.puppet.play(clip, { blend: 120, loop: true });
    });
  };

  const byDistance = (color: Color): Entity[] => {
    const k = king(color);
    const list = live.filter((e) => e.color === color);
    if (k) list.sort((a, b) => Math.hypot(a.bx - k.bx, a.by - k.by) - Math.hypot(b.bx - k.bx, b.by - k.by));
    return list;
  };

  if (champ) {
    const loser = other(champ);
    // Ganadores: ola de celebración desde su rey hacia fuera.
    byDistance(champ).forEach((e, i) => hold(e, 'cheer', 60 + i * (reducedMotion ? 0 : 55)));
    byDistance(loser).forEach((e, i) => hold(e, 'sad', 120 + i * (reducedMotion ? 0 : 40)));
    const k = king(champ);
    const kl = king(loser);
    tl.at(80, (skipped) => {
      if (skipped) return;
      if (k) {
        fx.shockwave({ bx: k.bx, by: k.by, h: FEET_H }, { color: theme.fx.lastMove, radius: 1.3, duration: 600 });
        fx.sparkle({ bx: k.bx, by: k.by, h: 0.6 }, theme.fx.lastMove, reducedMotion ? 6 : 14);
        k.puppet.flash(0.6, 220);
        if (!reducedMotion) camera.punch(0.04, k.bx, k.by, 360);
      }
      if (kl) fx.shockwave({ bx: kl.bx, by: kl.by, h: FEET_H }, { color: theme.sides[loser].bodyDark, radius: 0.7, duration: 500 });
    });
  } else {
    // Tablas: gesto neutro y breve de los dos reyes; el resto, en calma.
    for (const c of ['w', 'b'] as Color[]) {
      const k = king(c);
      if (!k) continue;
      used.push(k);
      tl.at(100, (skipped) => {
        if (skipped || !k.square) return;
        k.puppet.play('cast', { blend: 120 });
        fx.shockwave({ bx: k.bx, by: k.by, h: FEET_H }, { color: theme.fx.premove, radius: 0.8, duration: 520 });
      });
    }
  }

  if (o.banner) {
    const text = typeof o.banner === 'string' ? o.banner : BANNER_TEXT[kind];
    tl.at(60, (skipped) => {
      if (!skipped) fx.banner(text, { tone: BANNER_TONE[kind], duration: 1100 });
    });
  }

  // Vuelta al reposo para todos los que han actuado.
  tl.at(RESULT_MS, (skipped) => {
    for (const e of used) if (e.square) e.puppet.toBase(skipped ? 0 : 220);
  });
  return tl;
}
