/**
 * Coreografías propias — Jugadas especiales y jaques (categorías 'especial' y 'jaque').
 *
 * Una por táctica, cada una CUENTA lo que acaba de pasar en el tablero:
 *   enroque-corto      la torre y el rey se cruzan y, de golpe, se alza una cúpula de escudo sobre el rey.
 *   enroque-largo      la torre derrapa levantando polvo y la muralla se levanta tramo a tramo desde su lado.
 *   al-paso            el fantasma del peón que pasó de largo cruza la casilla saltada y el captor lo
 *                      corta en el aire (tajo en X donde estaba el fantasma).
 *   coronacion         columna de luz dorada, el recluta se eleva y renace con un estallido de corona.
 *   subpromocion       columna fría y, en lo alto, el SELLO de la pieza elegida (la L del caballo, la X del
 *                      alfil, las almenas de la torre): el guiño de artista.
 *   jaque              (pasa muchísimo: sutil) destello de la línea de ataque y la casilla del rey late dos veces.
 *   jaque-doble        dos rayos gruesos a la vez que chocan en el rey: golpe mayor.
 *   jaque-descubierto  la pieza que se aparta descorre un telón de luz y tras él dispara la de atrás.
 *   jaque-cruzado      el rayo rival se estrella en el escudo de quien tapa el jaque y sale el contra-rayo.
 *   jaque-intermedio   un relámpago en zigzag se cuela antes que nada hasta el rey.
 *   jaque-perpetuo     el símbolo de infinito gira sobre el rey perseguido, unido al cazador por una cadena.
 *
 * Política de cartel, sonido y tiempos: la de ./kit.ts (kit.announce, kit.deadline, kit.fit…).
 * Todo va en ctx.timeline; nada toca el estado lógico (las alturas que se animan vuelven a 0).
 * Verificación visual: dev/tactics.html?id=<id>&auto=1 y dev/tactics/sheet.cjs.
 */
import { CHARACTERS } from '../../shared/characters';
import type { PieceType, Square } from '../../shared/types';
import { fileOf, rankOf, squareAt, squareCenter } from '../board/geometry';
import { FEET_H } from '../board/view';
import { resolveTarget, type FxPoint, type FxTarget } from '../fx/layer';
import { defineChoreography, type ChoreoContext, type Choreography } from '../play/choreography';
import type { Entity } from '../play/world';
import { outCubic, outQuad } from '../time/easing';
import * as kit from './kit';

// ── Ayudas geométricas (en el plano vertical de pantalla: bx a lo ancho, h hacia arriba) ──────

const A = (ctx: ChoreoContext): number => ctx.times.arrive;

/** Punto resuelto AHORA (para formas que se calculan en un instante y luego quedan fijas). */
function now(t: FxTarget): FxPoint {
  return resolveTarget(t, { bx: 0, by: 0, h: 0 });
}

/** Arco de `n` tramos alrededor de `c` (de θ0 a θ1, en radianes; 0 = derecha, π/2 = arriba). */
function arc(c: FxPoint, rx: number, ry: number, n: number, th0 = 0, th1 = Math.PI): FxPoint[] {
  const out: FxPoint[] = [];
  for (let i = 0; i <= n; i++) {
    const th = th0 + ((th1 - th0) * i) / n;
    out.push({ bx: c.bx + rx * Math.cos(th), by: c.by, h: c.h + ry * Math.sin(th) });
  }
  return out;
}

interface PolyOptions {
  color: string;
  width: number;
  duration: number;
  /** ms de retraso entre un tramo y el siguiente (se dibujan «en trazo»). */
  stagger?: number;
  flicker?: number;
}

/** Polilínea de rayos (un rayo por tramo). Usa el retraso propio del efecto: no añade llamadas a la línea de tiempo. */
function poly(ctx: ChoreoContext, pts: readonly FxTarget[], o: PolyOptions): void {
  const flicker = ctx.reducedMotion ? 0 : (o.flicker ?? 0.15);
  for (let i = 0; i < pts.length - 1; i++) {
    // Figuras quietas: trazo fino sin los destellos de los extremos (con rayos, cada unión de
    // tramos dejaba una bola de brillo). Si parpadea, sigue siendo un rayo.
    if (flicker <= 0.1) {
      ctx.fx.line(pts[i], pts[i + 1], { color: o.color, width: o.width, duration: o.duration, delay: i * (o.stagger ?? 0) });
      continue;
    }
    ctx.fx.beam(pts[i], pts[i + 1], {
      color: o.color,
      width: o.width,
      duration: o.duration,
      delay: i * (o.stagger ?? 0),
      flicker: ctx.reducedMotion ? 0 : (o.flicker ?? 0.15),
    });
  }
}

/** Glifo (lista de trazos en unidades −1…1) colocado en el plano vertical sobre `c`, de tamaño `s`. */
function glyph(c: FxPoint, s: number, strokes: readonly (readonly (readonly [number, number])[])[]): FxPoint[][] {
  return strokes.map((st) => st.map(([x, y]) => ({ bx: c.bx + x * s, by: c.by, h: c.h + y * s })));
}

/**
 * Sello de cada pieza para la subpromoción: el dibujo de cómo se MUEVE (la L del caballo, la X del
 * alfil) o de su silueta (las almenas de la torre). Si llega otra cosa, una corona de tres puntas.
 */
const SEALS: Record<PieceType, readonly (readonly (readonly [number, number])[])[]> = {
  n: [[[-0.45, 1], [-0.45, -0.7], [0.55, -0.7]]],
  b: [
    [[-0.8, 0.8], [0.8, -0.8]],
    [[-0.8, -0.8], [0.8, 0.8]],
  ],
  r: [[[-0.8, -0.6], [-0.8, 0.6], [-0.3, 0.6], [-0.3, 0.2], [0.3, 0.2], [0.3, 0.6], [0.8, 0.6], [0.8, -0.6]]],
  q: [[[-0.8, -0.5], [-0.8, 0.6], [-0.4, 0.05], [0, 0.8], [0.4, 0.05], [0.8, 0.6], [0.8, -0.5]]],
  k: [[[-0.8, -0.5], [-0.8, 0.6], [-0.4, 0.05], [0, 0.8], [0.4, 0.05], [0.8, 0.6], [0.8, -0.5]]],
  p: [[[-0.8, -0.5], [-0.8, 0.6], [-0.4, 0.05], [0, 0.8], [0.4, 0.05], [0.8, 0.6], [0.8, -0.5]]],
};

/** Latido de peligro en el suelo de una casilla (la casilla del rey en jaque). */
function heartbeat(ctx: ChoreoContext, sq: Square | undefined, at: number, radius: number, color: string): void {
  if (!sq) return;
  kit.at(ctx, at, () => ctx.fx.shockwave(kit.ground(sq), { color, radius, width: 0.07, duration: 300 }));
}

/** Casilla del rey objetivo del jaque (targets[0]) o, si no viene, la del rey rival. */
function targetKing(ctx: ChoreoContext): Square | undefined {
  return ctx.tactic.targets[0] ?? kit.kingOf(ctx, kit.foeOf(ctx))?.square ?? undefined;
}

/** Origen de los rayos de jaque: el arma de quien da jaque (o la casilla de llegada). */
function shooter(ctx: ChoreoContext, sq: Square | undefined = ctx.tactic.actor): FxTarget {
  return kit.point(ctx, sq ?? ctx.record.to, 'weapon');
}

/** Escudo: cúpula de rayos alrededor de una entidad (se evalúa en el instante en que se llama). */
function shield(ctx: ChoreoContext, e: Entity, o: { color: string; rx: number; ry: number; n: number; stagger?: number; reverse?: boolean; duration?: number }): void {
  const c: FxPoint = { bx: e.bx, by: e.by, h: FEET_H + e.lift };
  const pts = o.reverse ? arc(c, o.rx, o.ry, o.n, Math.PI, 0) : arc(c, o.rx, o.ry, o.n);
  poly(ctx, pts, { color: o.color, width: 0.05, duration: o.duration ?? 380, stagger: o.stagger ?? 0, flicker: 0.1 });
}

// ── Jugadas especiales ──────────────────────────────────────────────────────────

/** Enroque: el rey y la torre se cruzan; al llegar, escudo sobre el rey. El largo, con derrape. */
function castle(long: boolean): Choreography {
  return {
    during(ctx) {
      const t = kit.tones(ctx);
      const king = ctx.mover;
      const rookSq = ctx.tactic.partner ?? ctx.record.rookMove?.to;
      const rook = rookSq ? ctx.entityAt(rookSq) : undefined;
      const a = A(ctx);
      if (!long) {
        // Corto: compacto y de golpe. Aro en el suelo + cúpula entera a la vez + chispa en lo alto.
        kit.at(ctx, a, () => {
          ctx.fx.shockwave(kit.ground(king.square ?? ctx.record.to), { color: t.side, radius: 0.55, duration: 360 });
          shield(ctx, king, { color: t.side, rx: 0.5, ry: 0.95, n: 6 });
          ctx.fx.sparkle({ bx: king.bx, by: king.by, h: FEET_H + 0.95 }, t.sideGlow, kit.count(ctx, 5));
        });
        if (rook && rookSq) {
          // La torre planta los pies: es la muralla.
          kit.at(ctx, a + 20, () => {
            if (!ctx.reducedMotion) rook.puppet.squash(0.22);
            ctx.fx.dust(rookSq, t.sideDark, kit.count(ctx, 5));
          });
        }
      } else {
        // Largo: la torre derrapa (polvo a lo largo de su recorrido y chispas al frenar)…
        const path = ctx.record.rookMove;
        if (path && rook) {
          const f0 = fileOf(path.from);
          const f1 = fileOf(path.to);
          const rank = rankOf(path.to);
          const dir = Math.sign(f1 - f0);
          const steps = Math.abs(f1 - f0);
          const t0 = ctx.times.start + 60;
          const span = Math.max(60, a - t0);
          for (let i = 1; i <= steps; i++) {
            const sq = squareAt(f0 + dir * i, rank);
            if (sq) kit.at(ctx, t0 + (span * i) / steps, () => ctx.fx.dust(sq, t.sideDark, kit.count(ctx, i === steps ? 7 : 3)));
          }
          kit.at(ctx, a, () => {
            // Chispas hacia atrás, a ras de suelo, como un frenazo.
            const p = { bx: rook.bx, by: rook.by, h: FEET_H + 0.04 };
            ctx.fx.sparks(p, t.side, kit.count(ctx, 8), { angle: dir > 0 ? Math.PI : 0, spread: 0.7, speed: [1.2, 3] });
            if (!ctx.reducedMotion) rook.puppet.kick(dir * 60);
          });
        }
        // …y la muralla se levanta tramo a tramo desde el lado de la torre.
        kit.at(ctx, a + 40, () => {
          const fromRight = rook ? rook.bx >= king.bx : true;
          shield(ctx, king, { color: t.side, rx: 0.62, ry: 1.05, n: 7, stagger: 30, reverse: !fromRight, duration: 340 });
        });
        kit.at(ctx, a + 250, () => ctx.fx.shockwave(kit.ground(king.square ?? ctx.record.to), { color: t.side, radius: 0.7, duration: 340 }));
      }
      kit.cheer(ctx, king, { at: a + 60, ms: 280 });
      kit.announce(ctx);
    },
  };
}

const alPaso: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const passed = ctx.record.to; // la casilla que el peón rival se saltó
    const victimSq = ctx.tactic.targets[0] ?? ctx.record.capturedSquare;
    const cut = ctx.times.impact;
    if (victimSq) {
      // El fantasma: el recorrido del doble paso rival (de su casilla de salida a donde quedó),
      // trazado por motas frías mientras el captor se lanza. Es lo que ACABA de pasar, no una amenaza.
      const foe = kit.foeOf(ctx);
      const origin = squareAt(fileOf(victimSq), foe === 'w' ? 1 : 6);
      const from = origin ? squareCenter(origin) : squareCenter(passed);
      const to = squareCenter(victimSq);
      const t0 = ctx.times.start;
      const span = Math.max(120, Math.min(300, cut - t0 - 20));
      const motes = 7;
      for (let i = 0; i <= motes; i++) {
        const k = i / motes;
        kit.at(ctx, t0 + span * k, () =>
          ctx.fx.trail({ bx: from.bx + (to.bx - from.bx) * k, by: from.by + (to.by - from.by) * k, h: 0.05 }, t.foe, 0.2),
        );
      }
      // El fantasma queda suspendido en la casilla saltada hasta el tajo.
      kit.at(ctx, t0 + span * 0.5, () =>
        ctx.fx.reticle(passed, { color: t.foe, size: 0.3, duration: Math.max(160, cut - (t0 + span * 0.5) + 120) }),
      );
    }
    // El tajo: una X en el aire, justo donde estaba el fantasma.
    kit.at(ctx, cut, () => {
      const c = squareCenter(passed);
      const h = 0.15;
      const s = 0.3;
      ctx.fx.beam({ bx: c.bx - s, by: c.by, h: h + s }, { bx: c.bx + s, by: c.by, h: h - s }, { color: t.side, width: 0.07, flicker: 0, duration: 260 });
      ctx.fx.beam({ bx: c.bx + s, by: c.by, h: h + s }, { bx: c.bx - s, by: c.by, h: h - s }, { color: t.side, width: 0.07, flicker: 0, duration: 260, delay: 70 });
      // El fantasma se deshace en motas del color rival.
      ctx.fx.sparkle({ bx: c.bx, by: c.by, h }, t.foe, kit.count(ctx, 9));
    });
    kit.cheer(ctx, ctx.mover, { at: A(ctx) + 60, ms: 380 });
    kit.announce(ctx, { at: cut });
  },
};

/**
 * Coronación y subpromoción: columna de luz, el peón se eleva y renace. La real, dorada y con
 * estallido de corona; la de artista, fría y con el sello de la pieza elegida.
 */
function crowning(artist: boolean): Choreography {
  return {
    during(ctx) {
      const t = kit.tones(ctx);
      const sq = ctx.tactic.actor ?? ctx.record.to;
      const c = squareCenter(sq);
      const e = ctx.mover;
      const a = A(ctx);
      const light = artist ? t.cool : t.epic;
      // 1. La columna de luz: se enciende justo antes de llegar (el peón entra en ella).
      // Breve: no debe tapar al recién coronado más que un instante.
      const colAt = Math.max(ctx.times.start, a - 110);
      kit.at(ctx, colAt, () => {
        const foot = { bx: c.bx, by: c.by, h: FEET_H };
        const sky = { bx: c.bx, by: c.by, h: FEET_H + 3.4 };
        ctx.fx.beam(foot, sky, { color: light, width: artist ? 0.17 : 0.21, flicker: 0, duration: 470 });
        ctx.fx.beam(foot, sky, { color: t.side, width: 0.05, flicker: ctx.reducedMotion ? 0 : 0.2, duration: 400, delay: 50 });
      });
      // En la fila de arriba de la pantalla (casi siempre: se corona al fondo) no hay sitio sobre la
      // cabeza: se eleva menos y la corona o el sello se dibujan delante, en la casilla de debajo.
      const top = rankOf(sq) === (ctx.world.orientation === 'w' ? 7 : 0);
      // 2. Se eleva (sin movimiento reducido) y vuelve al suelo con un aplastón.
      const rise = top ? 0.12 : 0.3;
      const upAt = a + 40;
      const up = kit.fit(ctx, upAt, 240);
      const peak = upAt + up;
      if (!ctx.reducedMotion) {
        ctx.timeline.tween(upAt, up, (k) => {
          e.lift = rise * outCubic(k);
        });
        const downAt = peak + 140;
        const down = kit.fit(ctx, downAt, 170);
        ctx.timeline.tween(downAt, down, (k) => {
          e.lift = rise * (1 - outQuad(k));
        });
        kit.at(ctx, downAt + down, () => {
          e.puppet.squash(0.25);
          ctx.fx.dust(sq, t.sideDark, kit.count(ctx, 6));
        });
      }
      // 3. En lo alto: la corona (real) o el sello de la pieza (artista).
      kit.at(ctx, peak, () => {
        const crown = ctx.pointOf(e, 'top');
        const head: FxPoint = top
          ? { bx: e.bx, by: e.by + (ctx.world.orientation === 'w' ? -0.9 : 0.9), h: 0.05 }
          : { bx: crown.bx, by: crown.by, h: crown.h + 0.12 };
        if (!artist) {
          // Estallido de corona: cinco puntas en abanico sobre la cabeza.
          for (const phi of [-0.95, -0.48, 0, 0.48, 0.95]) {
            const len = phi === 0 ? 0.55 : 0.42;
            ctx.fx.beam(head, { bx: head.bx + Math.sin(phi) * len, by: head.by, h: head.h + Math.cos(phi) * len }, { color: t.epic, width: 0.06, flicker: 0, duration: 380 });
          }
          ctx.fx.sparks(head, t.epic, kit.count(ctx, 12), { angle: -Math.PI / 2, spread: Math.PI * 0.9 });
        } else {
          const piece = ctx.record.promotion ?? e.type;
          const seal: FxPoint = { bx: head.bx, by: head.by, h: head.h + (top ? 0.2 : 0.32) };
          // Las almenas tienen más quiebros: más grandes y finas para que no se emborronen.
          const size = piece === 'r' ? 0.36 : 0.28;
          for (const stroke of glyph(seal, size, SEALS[piece])) poly(ctx, stroke, { color: t.side, width: piece === 'r' ? 0.045 : 0.06, duration: 560, stagger: 40, flicker: 0 });
          ctx.fx.sparkle(seal, t.cool, kit.count(ctx, 8));
        }
        ctx.fx.shockwave(kit.ground(sq), { color: light, radius: 1.05, duration: 440 });
      });
      // 4. Los compañeros más cercanos lo celebran.
      kit.reactSide(ctx, kit.sideOf(ctx), 'cheer', { near: sq, max: 3, except: [e], at: peak + 40, ms: 460 });
      const promo = ctx.record.promotion;
      if (artist && promo) kit.announce(ctx, { at: peak, sub: `Elige a ${CHARACTERS[promo].name}` });
      else kit.announce(ctx, { at: peak });
    },
  };
}

// ── Jaques ──────────────────────────────────────────────────────────────────────

/** Jaque a secas: pasa muchísimo. Destello fino de la línea de ataque y dos latidos en la casilla del rey. */
const jaque: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const king = targetKing(ctx);
    const a = A(ctx);
    kit.lines(ctx, { style: 'beam', color: t.side, width: 0.045, duration: 230, stagger: 0, at: a });
    heartbeat(ctx, king, a + 30, 0.42, t.danger);
    heartbeat(ctx, king, a + 230, 0.34, t.danger);
    // (Si el rey está en la fila de arriba, kit.label ya la pone por debajo de él.)
    kit.announce(ctx, { where: king });
  },
};

/** Jaque doble: los dos rayos a la vez, gruesos, chocan en el rey. */
const jaqueDoble: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const king = targetKing(ctx);
    const a = A(ctx);
    const checkers = [ctx.tactic.actor, ctx.tactic.partner].filter((s): s is Square => !!s);
    kit.channel(ctx, checkers, { at: a - 40, ms: 520, stagger: 0 });
    if (king) {
      kit.at(ctx, a + 40, () => {
        for (const s of checkers) ctx.fx.beam(shooter(ctx, s), kit.point(ctx, king), { color: t.side, width: 0.13, flicker: ctx.reducedMotion ? 0.1 : 0.45, duration: 420 });
      });
      // El choque: doble onda, chispas y mira que se cierra.
      kit.at(ctx, a + 120, () => {
        ctx.fx.shockwave(kit.ground(king), { color: t.danger, radius: 0.9, width: 0.1, duration: 420 });
        ctx.fx.sparks(kit.point(ctx, king), t.side, kit.count(ctx, 14));
      });
      heartbeat(ctx, king, a + 260, 0.6, t.danger);
      kit.reticles(ctx, [king], { at: a + 120, color: t.danger, size: 0.5, duration: 600 });
    }
    kit.scare(ctx, king, { at: a + 150, ms: 560 });
    kit.punch(ctx, king, { at: a + 120 });
    kit.announce(ctx, { at: a + 40 });
  },
};

/** Jaque descubierto: la pieza que se aparta descorre un telón de luz; tras él, el rayo de la de atrás. */
const jaqueDescubierto: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const king = targetKing(ctx);
    const back = ctx.tactic.actor;
    const a = A(ctx);
    // Enroque con jaque (O-O+): no hay «hueco» que abrir (la torre no estaba detrás del rey), así
    // que nada de telón: solo el rayo de la torre al rey, cuando ya ha llegado a su casilla.
    if (ctx.record.castle) {
      if (back && king) {
        kit.channel(ctx, back, { at: a, ms: 420 });
        kit.lines(ctx, { style: 'beam', color: t.main, width: 0.1, at: a + 40, duration: 380 });
      }
      kit.announce(ctx);
      return;
    }
    // El telón, en la casilla que deja libre la que se aparta.
    const gap = squareCenter(ctx.record.from);
    let open = 0;
    const s0 = ctx.times.start + 20;
    const slide = kit.fit(ctx, s0, 300, 80);
    ctx.timeline.tween(s0, slide, (k) => {
      open = k;
    }, outCubic);
    const panel = (side: 1 | -1, h: number): FxTarget => (): FxPoint => ({ bx: gap.bx + side * (0.06 + 0.46 * open), by: gap.by, h });
    kit.at(ctx, s0, () => {
      for (const side of [1, -1] as const) {
        ctx.fx.beam(panel(side, FEET_H), panel(side, FEET_H + 1.05), { color: t.side, width: 0.08, flicker: 0, duration: slide + 120 });
      }
    });
    // La de atrás mira por el hueco (escáner) y dispara cuando el telón ya está abierto.
    if (back && king) {
      kit.channel(ctx, back, { at: s0 + 60, ms: 520 });
      kit.lines(ctx, { style: 'scan', color: t.side, at: s0 + 80, duration: 360 });
      kit.lines(ctx, { style: 'beam', color: t.main, width: 0.1, at: Math.max(a, s0 + slide * 0.7), duration: 380 });
    }
    kit.reticles(ctx, [king], { at: a + 60, color: t.danger, size: 0.4, duration: 560 });
    kit.scare(ctx, king, { at: a + 150, ms: 480 });
    // La que se apartó, satisfecha.
    kit.cheer(ctx, ctx.tactic.partner, { at: a + 80, ms: 360 });
    kit.punch(ctx, king, { at: a + 60 });
    kit.announce(ctx);
  },
};

/** ¿Pieza de largo alcance que ataca en la dirección (dx, dy)? */
function slidesAlong(type: PieceType, dx: number, dy: number): boolean {
  const diagonal = dx !== 0 && dy !== 0;
  return type === 'q' || (diagonal ? type === 'b' : type === 'r');
}

/**
 * Jaque cruzado: si la jugada TAPÓ el jaque, la pieza rival que lo daba (detrás de la que tapa, en
 * línea con el rey propio). null si se respondió de otra forma (capturando, moviendo el rey).
 */
function blockedChecker(ctx: ChoreoContext): Square | null {
  const own = kit.kingOf(ctx, kit.sideOf(ctx))?.square;
  const to = ctx.record.to;
  if (!own || own === to) return null;
  const dx = fileOf(to) - fileOf(own);
  const dy = rankOf(to) - rankOf(own);
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return null;
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  let f = fileOf(own) + sx;
  let r = rankOf(own) + sy;
  while (f !== fileOf(to) || r !== rankOf(to)) {
    const s = squareAt(f, r);
    if (!s || ctx.entityAt(s)) return null;
    f += sx;
    r += sy;
  }
  for (f += sx, r += sy; ; f += sx, r += sy) {
    const s = squareAt(f, r);
    if (!s) return null;
    const e = ctx.entityAt(s);
    if (!e) continue;
    return e.color !== kit.sideOf(ctx) && slidesAlong(e.type, sx, sy) ? s : null;
  }
}

/** Jaque cruzado: el rayo rival se estrella en el escudo de quien tapa, y sale el contra-rayo. */
const jaqueCruzado: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const king = targetKing(ctx);
    const a = A(ctx);
    const blocker = ctx.mover;
    const attacker = blockedChecker(ctx);
    // 1. El jaque que venía: rayo rival que muere contra el escudo (si se tapó; si no, escudo solo).
    if (attacker) {
      kit.at(ctx, a, () => ctx.fx.beam(kit.point(ctx, attacker, 'weapon'), kit.point(ctx, blocker.square ?? ctx.record.to), { color: t.foe, width: 0.08, flicker: 0.3, duration: 220 }));
    }
    kit.at(ctx, a + 90, () => {
      shield(ctx, blocker, { color: t.side, rx: 0.46, ry: 0.85, n: 5, duration: 320 });
      if (attacker) ctx.fx.sparks(kit.point(ctx, blocker.square ?? ctx.record.to), t.foe, kit.count(ctx, 8));
      blocker.puppet.flash(0.5, 160);
    });
    // 2. El contra-rayo: inmediato, más grueso, al rey rival.
    kit.channel(ctx, blocker, { at: a + 140, ms: 420 });
    kit.lines(ctx, { style: 'beam', color: t.side, width: 0.12, at: a + 200, duration: 380 });
    if (king) kit.at(ctx, a + 260, () => ctx.fx.shockwave(kit.ground(king), { color: t.danger, radius: 0.7, duration: 380 }));
    kit.reticles(ctx, [king], { at: a + 240, color: t.danger, size: 0.42, duration: 520 });
    kit.scare(ctx, king, { at: a + 280, ms: 460 });
    kit.punch(ctx, king, { at: a + 240 });
    kit.announce(ctx, { at: a + 200 });
  },
};

/** Jaque intermedio: un relámpago en zigzag se cuela antes que nada hasta el rey. */
const jaqueIntermedio: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const king = targetKing(ctx);
    const a = A(ctx);
    if (king) {
      kit.at(ctx, a + 20, () => {
        const p0 = now(shooter(ctx));
        const p1 = now(kit.point(ctx, king));
        const dx = p1.bx - p0.bx;
        const dy = p1.by - p0.by;
        const len = Math.hypot(dx, dy) || 1;
        // Perpendicular en el tablero; los quiebros se alternan a un lado y otro.
        const nx = -dy / len;
        const ny = dx / len;
        const n = Math.max(4, Math.min(7, Math.round(len * 1.4)));
        const amp = 0.22;
        const pts: FxPoint[] = [];
        for (let i = 0; i <= n; i++) {
          const k = i / n;
          const off = i === 0 || i === n ? 0 : (i % 2 ? 1 : -1) * amp;
          pts.push({ bx: p0.bx + dx * k + nx * off, by: p0.by + dy * k + ny * off, h: p0.h + (p1.h - p0.h) * k + Math.abs(off) * 0.4 });
        }
        poly(ctx, pts, { color: t.side, width: 0.075, duration: 340, stagger: 22, flicker: 0.2 });
      });
      // Chispazo cuando el relámpago termina de llegar al rey.
      kit.at(ctx, a + 140, () => ctx.fx.sparks(kit.point(ctx, king), t.side, kit.count(ctx, 9)));
      heartbeat(ctx, king, a + 180, 0.5, t.danger);
    }
    kit.at(ctx, a, () => ctx.mover.puppet.flash(0.6, 180));
    kit.reticles(ctx, [king], { at: a + 160, color: t.danger, size: 0.4, duration: 480 });
    kit.scare(ctx, king, { at: a + 200, ms: 420 });
    kit.announce(ctx, { at: a + 60 });
  },
};

/** Jaque perpetuo: infinito girando sobre el rey perseguido y cadena hasta el cazador. */
const jaquePerpetuo: Choreography = {
  during(ctx) {
    const t = kit.tones(ctx);
    const kingSq = targetKing(ctx);
    const king = kingSq ? ctx.entityAt(kingSq) : undefined;
    const a = A(ctx);
    if (ctx.tactic.actor && kingSq) kit.lines(ctx, { style: 'chain', color: t.cool, at: a, duration: 620 });
    if (king) {
      // El símbolo ∞ (lemniscata) sobre la cabeza del rey: se traza fino y dos cometas lo recorren.
      const t0 = a + 60;
      const ms = kit.fit(ctx, t0, 560, 120);
      const w = 0.58;
      const hgt = 1.1;
      const lemniscate = (c: FxPoint, th: number): FxPoint => {
        const d = 1 + Math.sin(th) ** 2;
        return { bx: c.bx + (w * Math.cos(th)) / d, by: c.by, h: c.h + (hgt * Math.sin(th) * Math.cos(th)) / d };
      };
      const center = (): FxPoint => {
        const top = ctx.pointOf(king, 'top');
        return { bx: top.bx, by: top.by, h: top.h + 0.42 };
      };
      kit.at(ctx, t0, () => {
        const c = center();
        const pts: FxPoint[] = [];
        for (let i = 0; i <= 14; i++) pts.push(lemniscate(c, (i / 14) * Math.PI * 2));
        poly(ctx, pts, { color: t.cool, width: 0.016, duration: ms + 120, stagger: ctx.reducedMotion ? 0 : 10, flicker: 0 });
      });
      if (!ctx.reducedMotion) {
        ctx.timeline.tween(t0, ms, (k) => {
          if (k >= 1) return;
          const c = center();
          for (const phase of [0, Math.PI]) ctx.fx.trail(lemniscate(c, phase + k * Math.PI * 2), t.side, 0.08);
        });
      }
    }
    kit.scare(ctx, kingSq, { at: a + 100, ms: 520 });
    kit.channel(ctx, ctx.tactic.actor, { at: a + 40, ms: 420 });
    kit.announce(ctx, { at: a + 60 });
  },
};

// ── Registro ────────────────────────────────────────────────────────────────────

/** Las 11 coreografías del grupo (exportadas para los tests). */
export const ESPECIALES_JAQUES = {
  'enroque-corto': castle(false),
  'enroque-largo': castle(true),
  'al-paso': alPaso,
  coronacion: crowning(false),
  subpromocion: crowning(true),
  jaque,
  'jaque-doble': jaqueDoble,
  'jaque-descubierto': jaqueDescubierto,
  'jaque-cruzado': jaqueCruzado,
  'jaque-intermedio': jaqueIntermedio,
  'jaque-perpetuo': jaquePerpetuo,
} as const satisfies Record<string, Choreography>;

/** La llama src/stage/choreo/index.ts una sola vez, después de registrar las genéricas. */
export function register(): void {
  for (const [id, choreo] of Object.entries(ESPECIALES_JAQUES) as [keyof typeof ESPECIALES_JAQUES, Choreography][]) {
    defineChoreography(id, choreo);
  }
}
