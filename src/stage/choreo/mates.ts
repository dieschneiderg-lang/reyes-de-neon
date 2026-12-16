/**
 * Coreografías propias — Mates y ahogado (categorías 'mate' + 'ahogado').
 *
 * Ids de este archivo (10):
 *   mate, mate-pasillo, mate-coz, mate-pastor, mate-loco,
 *   mate-beso, mate-charreteras, mate-escalera, mate-peon, ahogado
 *
 * Los mates son la ÚNICA cinemática larga del juego (MATE_BUDGET, ~2,5 s). Cada uno tiene dos actos:
 *   1. FIRMA (≈ 0,7 s desde que llega quien remata): cuenta CÓMO fue el mate, distinta en cada id.
 *   2. CAÍDA DEL REY (común, para que todos los finales se reconozcan): la corona salta de la cabeza
 *      del rey, vuela en parábola y rueda por el suelo; el rey encaja el golpe y se hunde (se encoge);
 *      su bando se derrumba y el que gana lo celebra alrededor de quien remató.
 * Las firmas:
 *   · mate             golpe a cámara lenta (fotograma congelado + clips al 30 %), rayos dorados de
 *                      quien da mate al rey, mira que se cierra y onda grande.
 *   · mate-pasillo     la fila del rey se enciende casilla a casilla como un pasillo hasta él, y una
 *                      verja de barrotes de luz se levanta entre el rey y sus peones: ellos son el muro.
 *   · mate-coz         onda expansiva doble en la casilla del caballo, el rey recibe la coz (sacudida)
 *                      y una cadena de su propio color une a las piezas que lo rodean: lo asfixian los suyos.
 *   · mate-pastor      el alfil escanea su diagonal y tiende un láser hasta la dama; ella remata: los dos
 *                      rayos se cruzan en f7/f2, que estalla en dos ondas (la del alfil y la de la dama).
 *   · mate-loco        la diagonal entera se enciende como una pista de aterrizaje y cae un relámpago
 *                      vertical sobre el rey.
 *   · mate-beso        corazones de neón suben entre la dama y el rey, una cadena une a la protectora
 *                      con la dama («nadie la toca») y el rey se funde (se vuelve translúcido).
 *   · mate-charreteras las dos piezas a los lados del rey se encienden como hombreras, sueltan chispas y
 *                      le apuntan con un rayo: lo delatan.
 *   · mate-escalera    dos peldaños de luz: primero la línea que controla la compañera, luego la del
 *                      mate, pegada al borde; las dos pesadas canalizan.
 *   · mate-peon        foco cenital sobre el peón, que crece un instante y lo celebra.
 *   · ahogado          (intensidad 4, sin gloria) quien movió se lamenta, el rey se encoge de hombros, el
 *                      resto del tablero se apaga a medias y sobre el rey suben unas «z» frías.
 *
 * Política (kit.ts): cartel y sonido solo de la principal (kit.announce), tiempos recortados con
 * kit.fit al presupuesto, cámara con kit.punch (nada con movimiento reducido: ni cámara, ni sacudidas
 * del cuerpo, ni crecimientos), colores solo de kit.tones(ctx) y de la paleta de los bandos. Todo va en
 * ctx.timeline; lo que se toca de una entidad (escala, alfa, velocidad del clip) lo devuelve un tween
 * que siempre termina en apply(1) o una llamada que se ejecuta también al saltar.
 */
import { TACTIC_INFO } from '../../shared/tactics';
import type { Color, Square } from '../../shared/types';
import { fileOf, rankOf, squareAt, squareCenter } from '../board/geometry';
import { FEET_H } from '../board/view';
import type { FxPoint, FxTarget } from '../fx/layer';
import { defineChoreography, type ChoreoContext } from '../play/choreography';
import type { Entity } from '../play/world';
import { linear, outCubic } from '../time/easing';
import * as kit from './kit';

type Recipe = (ctx: ChoreoContext) => void;

const A = (ctx: ChoreoContext): number => ctx.times.arrive;
const actorOf = (ctx: ChoreoContext): Square => ctx.tactic.actor ?? ctx.record.to;
const kingSqOf = (ctx: ChoreoContext): Square | undefined => ctx.tactic.targets[0];

/** Inicio del acto común (la caída del rey), en ms tras la llegada. */
const FINALE_AT = 700;

// ── Geometría ───────────────────────────────────────────────────────────────────

/** Casillas de `a` a `b` (ambas incluidas) si están en la misma fila, columna o diagonal; si no, [a, b]. */
function squaresOn(a: Square, b: Square): Square[] {
  const ax = fileOf(a), ay = rankOf(a), bx = fileOf(b), by = rankOf(b);
  const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
  const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  if (!(ax === bx || ay === by || Math.abs(bx - ax) === Math.abs(by - ay))) return [a, b];
  const out: Square[] = [];
  for (let i = 0; i <= n; i++) {
    const s = squareAt(ax + dx * i, ay + dy * i);
    if (s) out.push(s);
  }
  return out;
}

/** Punto de efecto fijo a una altura dada sobre el centro de una casilla. */
function above(sq: Square, h: number): FxPoint {
  const c = squareCenter(sq);
  return { bx: c.bx, by: c.by, h };
}

/** Piezas del bando `color` en las casillas vecinas de `sq`, ordenadas en círculo a su alrededor. */
function ringOf(ctx: ChoreoContext, sq: Square, color: Color): Entity[] {
  const f = fileOf(sq), r = rankOf(sq);
  const out: { e: Entity; a: number }[] = [];
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const s = squareAt(f + df, r + dr);
      const e = s ? ctx.entityAt(s) : undefined;
      if (e && e.color === color && !e.dying) out.push({ e, a: Math.atan2(dr, df) });
    }
  }
  return out.sort((x, y) => x.a - y.a).map((x) => x.e);
}

// ── Ayudas de cuerpo (escala, alfa, velocidad del clip) ─────────────────────────

/** Envolvente 0 → 1 → 0: sube en el primer `rise` y baja en el último `fall` (vale 0 en k = 1). */
function envelope(k: number, rise = 0.2, fall = 0.25): number {
  if (k >= 1) return 0;
  if (k < rise) return outCubic(k / rise);
  if (k > 1 - fall) return 1 - outCubic((k - (1 - fall)) / fall);
  return 1;
}

/**
 * Lleva una propiedad numérica de unas entidades de su valor a `to` y de vuelta, entre `t0` y
 * `t0 + ms` (recortado al presupuesto). Siempre acaba en el valor original, también al saltar.
 */
function swell(
  ctx: ChoreoContext,
  list: readonly Entity[],
  prop: 'scale' | 'alpha',
  to: number,
  t0: number,
  ms: number,
  rise = 0.2,
  fall = 0.25,
): void {
  const dur = kit.fit(ctx, t0, ms, 0);
  if (dur < 120 || list.length === 0) return;
  const base = list.map((e) => e[prop]);
  ctx.timeline.tween(t0, dur, (k) => {
    const v = envelope(k, rise, fall);
    list.forEach((e, i) => {
      e[prop] = k >= 1 ? base[i] : base[i] + (to - base[i]) * v;
    });
  }, linear);
}

/**
 * Cámara lenta: los clips de todos los personajes vivos van a `rate` de su velocidad durante `ms`.
 * Al final (también si se salta) vuelven a la suya, salvo que alguien les haya cambiado el clip.
 */
function slowMotion(ctx: ChoreoContext, t0: number, ms: number, rate: number): void {
  const dur = kit.fit(ctx, t0, ms, 0);
  if (dur < 120) return;
  const saved: { e: Entity; clip: string; rate: number; slowed: number }[] = [];
  ctx.timeline.at(t0, (skipped) => {
    if (skipped) return;
    for (const e of ctx.world.entities) {
      if (!e.square || e.dying) continue;
      const p = e.puppet;
      const slowed = p.rate * rate;
      saved.push({ e, clip: p.clipName, rate: p.rate, slowed });
      p.rate = slowed;
    }
  });
  ctx.timeline.at(t0 + dur, () => {
    for (const s of saved) {
      const p = s.e.puppet;
      if (p.clipName === s.clip && p.rate === s.slowed) p.rate = s.rate;
    }
    saved.length = 0;
  });
}

/** Fotograma congelado: todos los personajes vivos se detienen `ms` a la vez. */
function freezeFrame(ctx: ChoreoContext, t0: number, ms: number): void {
  kit.at(ctx, t0, () => {
    for (const e of ctx.world.entities) if (e.square && !e.dying) e.puppet.hitStop(ms);
  });
}

// ── Acto común: la caída del rey ────────────────────────────────────────────────

/**
 * La corona salta de la cabeza del rey, vuela en parábola alejándose de quien remata y rueda por el
 * suelo, donde se apaga. Es un glifo de neón (texto flotante) cuya posición se calcula en cada
 * fotograma; se descuenta la subida propia del texto flotante para que la trayectoria sea la nuestra.
 */
function crownFlight(ctx: ChoreoContext, king: Entity, t0: number): void {
  const dur = kit.fit(ctx, t0, 1500, 0);
  if (dur < 500) return;
  const t = kit.tones(ctx);
  const foe = ctx.sideColor(king.color);
  // Cae por DELANTE del rey (hacia abajo en pantalla) y hacia el centro del tablero: así se ve
  // siempre, también con el rey en la fila de arriba o pegado a una banda.
  // (Con el rey en la fila de abajo de la pantalla, cae un poco por detrás para no salirse.)
  const row = boardRowFromTop(ctx, king);
  const down = (ctx.world.orientation === 'w' ? -1 : 1) * (row === 7 ? -0.6 : 1);
  const side = king.bx < 4 ? 1 : -1;
  const topRow = row === 0;
  const reach = ctx.reducedMotion ? 0.35 : 0.6;
  const peak = ctx.reducedMotion ? 0.2 : topRow ? 0.3 : 0.75;
  const size = 0.5;
  const landK = 0.5;
  const st = { k: 0 };
  let start: FxPoint | null = null;
  let land: FxPoint | null = null;
  ctx.timeline.tween(t0, dur, (k) => {
    st.k = k;
  }, linear);
  kit.at(ctx, t0, () => {
    const top = ctx.pointOf(king, 'top');
    const s0: FxPoint = { bx: top.bx, by: top.by, h: top.h - 0.05 };
    const l0: FxPoint = { bx: s0.bx + side * reach, by: s0.by + down * 0.45, h: FEET_H };
    start = s0;
    land = l0;
    const groundH = FEET_H + size * 0.45;
    const where = (): FxPoint => {
      const k = st.k;
      const f = Math.min(1, k / landK);
      let h = s0.h + (groundH - s0.h) * f + 4 * peak * f * (1 - f);
      // Botecito al tocar el suelo.
      if (k > landK && k < landK + 0.14) h += 0.1 * Math.sin((Math.PI * (k - landK)) / 0.14);
      const roll = k > landK ? outCubic(Math.min(1, (k - landK) / 0.3)) : 0;
      // El texto flotante sube solo 0,5 + 0,45·outCubic(p) casillas: se descuenta.
      return {
        bx: s0.bx + (l0.bx - s0.bx) * f + side * 0.15 * roll,
        by: s0.by + (l0.by - s0.by) * f,
        h: h - 0.5 - 0.45 * outCubic(k),
      };
    };
    ctx.fx.floatText(where, '♚', { color: t.epic, size, duration: dur });
    ctx.fx.sparkle({ ...s0 }, t.epic, kit.count(ctx, 10));
    ctx.sfx('whoosh', king.square ?? undefined, 0.6);
  });
  kit.at(ctx, t0 + dur * landK, () => {
    if (!start || !land) return;
    ctx.fx.shockwave(land, { color: t.epic, radius: 0.4, duration: 380 });
    ctx.fx.dust(land, foe.bodyDark, kit.count(ctx, 5));
    ctx.sfx('impact-light', king.square ?? undefined, 0.5);
  });
}

/** Fila de pantalla (0 = arriba) en la que está una entidad. */
function boardRowFromTop(ctx: ChoreoContext, e: Entity): number {
  const rank = Math.floor(e.by);
  return ctx.world.orientation === 'w' ? 7 - rank : rank;
}

/**
 * ¿Es este el primer mate de la jugada? Si llegan dos (p. ej. uno específico y el genérico), solo el
 * primero hace la caída del rey y la cámara lenta: una sola corona, un solo derrumbe.
 */
function ownsFinale(ctx: ChoreoContext): boolean {
  const first = ctx.tactics.find((e) => TACTIC_INFO[e.id].category === 'mate');
  return !first || first === ctx.tactic;
}

/** El acto común de todos los mates, a partir de `t0` (solo el primer mate de la jugada). */
function kingFalls(ctx: ChoreoContext, t0: number): void {
  if (!ownsFinale(ctx)) return;
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const king = ksq ? ctx.entityAt(ksq) : undefined;
  const win = kit.sideOf(ctx);
  const lose = kit.foeOf(ctx);
  const end = kit.deadline(ctx);
  if (king) {
    crownFlight(ctx, king, t0);
    kit.at(ctx, t0, () => {
      king.puppet.flash(0.9, 220);
      if (!ctx.reducedMotion) {
        king.puppet.squash(0.35);
        king.puppet.kick(220);
      }
    });
    kit.react(ctx, king, 'hit', { at: t0, ms: 260, blend: 40 });
    kit.sadden(ctx, king, { at: t0 + 260, ms: end - (t0 + 260) - 120 });
    // Se hunde: se encoge un poco y, al final, recupera su tamaño.
    if (!ctx.reducedMotion) swell(ctx, [king], 'scale', 0.8, t0 + 200, end - (t0 + 200), 0.25, 0.15);
  }
  const except = king ? [king] : [];
  kit.reactSide(ctx, lose, 'sad', { near: ksq, max: 5, except, at: t0 + 140, ms: end - (t0 + 140) - 160 });
  kit.reactSide(ctx, win, 'cheer', { near: actorOf(ctx), max: 6, at: t0 + 220, ms: end - (t0 + 220) - 160 });
  kit.burst(ctx, actorOf(ctx), { at: t0 + 260, color: t.epic, n: 12 });
}

/** Rayo de quien da mate al rey (del arma al pecho). */
function strike(ctx: ChoreoContext, at: number, o: { color?: string; width?: number; flicker?: number; duration?: number } = {}): void {
  const ksq = kingSqOf(ctx);
  if (!ksq) return;
  const actor = actorOf(ctx);
  const d = kit.fit(ctx, at, o.duration ?? 480, 0);
  if (d < 100) return;
  kit.at(ctx, at, () =>
    ctx.fx.beam(kit.point(ctx, actor, 'weapon'), kit.point(ctx, ksq), {
      color: o.color ?? kit.tones(ctx).epic,
      width: o.width ?? 0.14,
      flicker: ctx.reducedMotion ? 0.1 : (o.flicker ?? 0.35),
      duration: d,
    }),
  );
}

/** Casillas que se encienden una tras otra en el suelo (pista, pasillo, peldaño). */
function runway(ctx: ChoreoContext, squares: readonly Square[], at: number, o: { color: string; stagger?: number; radius?: number }): number {
  const stagger = o.stagger ?? 55;
  squares.forEach((sq, i) => {
    kit.at(ctx, at + i * stagger, () => ctx.fx.shockwave(kit.ground(sq), { color: o.color, radius: o.radius ?? 0.42, width: 0.1, duration: 460 }));
  });
  return at + squares.length * stagger;
}

/** Cartel del mate con una línea que lo explica (para quien no sabe el nombre). */
function announceMate(ctx: ChoreoContext, sub: string): void {
  kit.announce(ctx, { at: A(ctx) + 120, sub });
}

// ── Las firmas ──────────────────────────────────────────────────────────────────

const mate: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  // El golpe, a cámara lenta: un instante congelado y los clips a un tercio de su velocidad.
  if (ownsFinale(ctx)) {
    freezeFrame(ctx, a + 30, 110);
    slowMotion(ctx, a + 140, 460, 0.3);
  }
  kit.lines(ctx, { style: 'beam', color: t.epic, width: 0.15, duration: 560, stagger: 110, at: a + 40 });
  kit.reticles(ctx, [ksq], { at: a + 60, color: t.danger, size: 0.6, duration: 900 });
  kit.pulse(ctx, ksq, { at: a + 140, color: t.epic, radius: 1.5, flash: 0.8 });
  kit.burst(ctx, ksq, { at: a + 160, color: t.danger, n: 12, kind: 'sparks' });
  kit.punch(ctx, ksq, { at: a + 140, amount: 0.09, shake: 0.45 });
  announceMate(ctx, '¡Sin escapatoria!');
  kingFalls(ctx, a + FINALE_AT - 100);
};

const matePasillo: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  if (ksq) {
    // El pasillo: de quien da mate al rey, casilla a casilla por la última fila.
    const corridor = squaresOn(actor, ksq).slice(1);
    const reached = runway(ctx, corridor, a, { color: t.side, stagger: Math.max(30, Math.round(260 / Math.max(1, corridor.length))) });
    strike(ctx, reached, { width: 0.13, flicker: 0.2, duration: 520 });
    // La verja: barrotes de luz en la frontera entre el rey y sus peones (sus peones son el muro).
    const kf = fileOf(ksq);
    const home = rankOf(ksq);
    const fenceBy = home === 0 ? 1 : 7;
    const front = home === 0 ? 1 : 6;
    const bars: number[] = [];
    for (let x = kf - 1; x <= kf + 2; x++) if (x >= 0 && x <= 8) bars.push(x);
    bars.sort((p, q) => Math.abs(p - (kf + 0.5)) - Math.abs(q - (kf + 0.5)));
    bars.forEach((x, i) => {
      const t0 = a + 120 + i * 70;
      const d = kit.fit(ctx, t0, 980 - i * 70, 0);
      if (d < 150) return;
      kit.at(ctx, t0, () =>
        ctx.fx.beam({ bx: x, by: fenceBy, h: FEET_H }, { bx: x, by: fenceBy, h: 0.78 }, { color: t.cool, width: 0.07, flicker: 0, duration: d }),
      );
    });
    // Los peones del muro forcejean: no pueden apartarse.
    const wall: Square[] = [];
    for (let f = kf - 1; f <= kf + 1; f++) {
      const s = squareAt(f, front);
      if (s) wall.push(s);
    }
    kit.pin(ctx, wall.filter((s) => ctx.entityAt(s)?.color === kit.foeOf(ctx)), { at: a + 260, ms: 520, stagger: 50 });
    kit.punch(ctx, ksq, { at: reached, amount: 0.07, shake: 0.3 });
  }
  announceMate(ctx, 'Sus propios peones le cierran el paso');
  kingFalls(ctx, a + FINALE_AT);
};

const mateCoz: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  // La coz: el caballo cae y la arena tiembla en dos ondas.
  kit.at(ctx, a, () => {
    ctx.fx.shockwave(kit.ground(actor), { color: t.side, radius: 1.6, width: 0.12, duration: 520 });
    ctx.fx.dust(kit.ground(actor), t.sideDark, kit.count(ctx, 8));
  });
  kit.at(ctx, a + 110, () => ctx.fx.shockwave(kit.ground(actor), { color: t.epic, radius: 1.1, width: 0.08, duration: 440 }));
  kit.punch(ctx, actor, { at: a + 20, amount: 0.07, shake: 0.5 });
  if (ksq) {
    const king = ctx.entityAt(ksq);
    kit.at(ctx, a + 140, () => {
      ctx.fx.sparks(kit.point(ctx, ksq), t.epic, kit.count(ctx, 12));
      if (king && !ctx.reducedMotion) king.puppet.kick(320);
    });
    // Los suyos lo rodean y lo asfixian: una cadena de su color une a todos sus vecinos.
    const ring = ringOf(ctx, ksq, kit.foeOf(ctx));
    if (ring.length >= 2) {
      const pts: FxTarget[] = ring.map((e) => (): FxPoint => ctx.pointOf(e, 'center'));
      if (ring.length >= 5) pts.push(pts[0]);
      const d = kit.fit(ctx, a + 200, 1100, 0);
      if (d > 200) kit.at(ctx, a + 200, () => ctx.fx.chain(pts, { color: t.foe, duration: d, density: 4 }));
      kit.scare(ctx, ring, { at: a + 260, ms: 560, stagger: 40 });
    }
  }
  announceMate(ctx, 'Ahogado entre los suyos');
  kingFalls(ctx, a + FINALE_AT);
};

const matePastor: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  const bishop = ctx.tactic.partner;
  if (bishop) {
    // El vidente mira por su diagonal y tiende el láser hasta la dama.
    const len = Math.hypot(fileOf(actor) - fileOf(bishop), rankOf(actor) - rankOf(bishop)) + 0.4;
    kit.channel(ctx, bishop, { at: a - 120 > ctx.times.start ? a - 120 : a, ms: 760 });
    kit.at(ctx, a, () => ctx.fx.scan(kit.point(ctx, bishop, 'weapon'), kit.point(ctx, actor), { color: t.side, length: len, spread: 12, duration: 420 }));
    const d = kit.fit(ctx, a + 160, 820, 0);
    if (d > 150) kit.at(ctx, a + 160, () => ctx.fx.beam(kit.point(ctx, bishop, 'weapon'), kit.point(ctx, actor), { color: t.side, width: 0.08, flicker: 0.05, duration: d }));
  }
  // La dama remata: su rayo y el del alfil se cruzan en la casilla débil, que estalla dos veces.
  strike(ctx, a + 260, { duration: 560 });
  kit.at(ctx, a + 300, () => {
    ctx.fx.shockwave(kit.ground(actor), { color: t.side, radius: 0.9, duration: 480 });
    ctx.fx.sparkle(kit.point(ctx, actor), t.epic, kit.count(ctx, 10));
  });
  kit.at(ctx, a + 400, () => ctx.fx.shockwave(kit.ground(actor), { color: t.epic, radius: 1.2, duration: 520 }));
  kit.reticles(ctx, [kingSqOf(ctx)], { at: a + 280, color: t.danger, size: 0.5, duration: 700 });
  kit.punch(ctx, actor, { at: a + 300, amount: 0.07, shake: 0.3 });
  announceMate(ctx, `Dama y alfil contra ${actor}`);
  kingFalls(ctx, a + FINALE_AT);
};

const mateLoco: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  if (ksq) {
    // La diagonal que el rival se abrió él solo, encendida como una pista hacia su rey.
    const track = squaresOn(actor, ksq);
    const reached = runway(ctx, track, a, { color: t.epic, stagger: 70, radius: 0.5 });
    strike(ctx, a + 40, { color: t.side, width: 0.09, flicker: 0.15, duration: 700 });
    // Y cae el relámpago.
    const bolt = Math.max(reached, a + 260);
    const d = kit.fit(ctx, bolt, 460, 0);
    if (d > 120) {
      kit.at(ctx, bolt, () => {
        ctx.fx.beam(above(ksq, 3.4), kit.point(ctx, ksq, 'top'), { color: t.epic, width: 0.2, flicker: ctx.reducedMotion ? 0.1 : 0.9, duration: d });
        ctx.fx.shockwave(kit.ground(ksq), { color: t.epic, radius: 1.2, duration: 460 });
        ctx.fx.sparks(kit.point(ctx, ksq, 'top'), t.epic, kit.count(ctx, 14));
        ctx.entityAt(ksq)?.puppet.flash(1, 240);
        ctx.sfx('beam', ksq, 0.8);
      });
    }
    kit.punch(ctx, ksq, { at: bolt, amount: 0.08, shake: 0.5 });
  }
  announceMate(ctx, 'El mate más rápido posible');
  kingFalls(ctx, a + FINALE_AT);
};

const mateBeso: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  const guard = ctx.tactic.partner;
  if (guard) {
    // La protectora: una cadena la une a la dama. Nadie puede tocarla.
    const d = kit.fit(ctx, a + 80, 900, 0);
    if (d > 200) kit.at(ctx, a + 80, () => ctx.fx.chain([kit.point(ctx, guard, 'weapon'), kit.point(ctx, actor)], { color: t.side, duration: d, density: 4 }));
    kit.channel(ctx, guard, { at: a + 80, ms: 560 });
  }
  if (ksq) {
    // El beso: corazones que suben entre los dos.
    const q = squareCenter(actor);
    const k = squareCenter(ksq);
    const mid = (h: number): FxPoint => ({ bx: (q.bx + k.bx) / 2, by: (q.by + k.by) / 2, h });
    [0.22, 0.3, 0.4].forEach((size, i) => {
      const t0 = a + 60 + i * 150;
      const d = kit.fit(ctx, t0, 1000, 0);
      if (d > 200) kit.at(ctx, t0, () => ctx.fx.floatText({ ...mid(-0.2 + i * 0.12), bx: mid(0).bx + (i - 1) * 0.12 }, '♥', { color: t.side, size, duration: d }));
    });
    kit.at(ctx, a + 60, () => ctx.fx.sparkle(mid(0.4), t.side, kit.count(ctx, 8)));
    kit.pulse(ctx, ksq, { at: a + 220, color: t.side, radius: 0.7, flash: 0.6 });
    // Y el rey se funde.
    const king = ctx.entityAt(ksq);
    if (king) swell(ctx, [king], 'alpha', 0.4, a + 300, 1300, 0.35, 0.25);
  }
  kit.cheer(ctx, actor, { at: a + 140, ms: 480 });
  announceMate(ctx, 'La dama, pegada y protegida');
  kingFalls(ctx, a + FINALE_AT);
};

const mateCharreteras: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  strike(ctx, a + 20, { duration: 520 });
  if (ksq) {
    const kf = fileOf(ksq), kr = rankOf(ksq);
    const vertical = fileOf(actor) === kf;
    const horizontal = rankOf(actor) === kr;
    const sides = (vertical ? [squareAt(kf - 1, kr), squareAt(kf + 1, kr)] : horizontal ? [squareAt(kf, kr - 1), squareAt(kf, kr + 1)] : [])
      .filter((s): s is Square => !!s && ctx.entityAt(s)?.color === kit.foeOf(ctx));
    // Las hombreras se encienden con el color de su bando…
    sides.forEach((s, i) => {
      kit.pulse(ctx, s, { at: a + 140 + i * 90, color: t.foe, radius: 0.55, flash: 0.9 });
      kit.at(ctx, a + 160 + i * 90, () => ctx.fx.sparks(kit.point(ctx, s, 'top'), t.foe, kit.count(ctx, 8), { angle: -Math.PI / 2, spread: 1.4, speed: [0.8, 1.8] }));
    });
    // …y lo delatan: apuntan al rey.
    sides.forEach((s, i) => {
      const t0 = a + 360 + i * 60;
      const d = kit.fit(ctx, t0, 520, 0);
      if (d > 120) kit.at(ctx, t0, () => ctx.fx.beam(kit.point(ctx, s, 'top'), kit.point(ctx, ksq, 'top'), { color: t.danger, width: 0.06, flicker: 0.1, duration: d }));
    });
    kit.scare(ctx, sides, { at: a + 200, ms: 520, stagger: 90 });
    kit.reticles(ctx, [ksq], { at: a + 400, color: t.danger, size: 0.5, duration: 700 });
    kit.punch(ctx, ksq, { at: a + 380, amount: 0.07, shake: 0.3 });
  }
  announceMate(ctx, 'Sus hombreras le tapan la huida');
  kingFalls(ctx, a + FINALE_AT);
};

const mateEscalera: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const a = A(ctx);
  const [mateLine, partnerLine] = ctx.tactic.lines ?? [];
  const partner = ctx.tactic.partner;
  // Peldaño 1: la línea que sujeta la compañera. Peldaño 2: la del mate, contra el borde.
  let t0 = a;
  if (partnerLine) {
    const rung = squaresOn(partnerLine.from, partnerLine.to);
    kit.channel(ctx, partner, { at: a, ms: 700 });
    t0 = runway(ctx, rung, a, { color: t.side, stagger: 40, radius: 0.38 });
    const d = kit.fit(ctx, a + 60, 700, 0);
    if (d > 150) kit.at(ctx, a + 60, () => ctx.fx.beam(kit.point(ctx, partnerLine.from, 'weapon'), kit.ground(partnerLine.to), { color: t.side, width: 0.07, flicker: 0.05, duration: d }));
  }
  const step2 = Math.max(t0, a + 240);
  if (mateLine) {
    const rung = squaresOn(mateLine.from, mateLine.to);
    kit.channel(ctx, ctx.tactic.actor, { at: step2 - 80, ms: 600 });
    const top = runway(ctx, rung, step2, { color: t.epic, stagger: 40, radius: 0.42 });
    strike(ctx, step2 + 40, { duration: 560, flicker: 0.2 });
    kit.punch(ctx, mateLine.to, { at: top, amount: 0.07, shake: 0.35 });
  } else {
    strike(ctx, step2, { duration: 560 });
  }
  announceMate(ctx, 'Peldaño a peldaño, hasta el borde');
  kingFalls(ctx, Math.max(a + FINALE_AT, step2 + 380));
};

const matePeon: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const a = A(ctx);
  const pawn = actorOf(ctx);
  const ksq = kingSqOf(ctx);
  // Foco cenital sobre el humilde peón.
  const d = kit.fit(ctx, a, 1200, 0);
  if (d > 200) {
    kit.at(ctx, a, () => {
      ctx.fx.scan(above(pawn, 3.4), kit.point(ctx, pawn, 'center'), { color: t.epic, spread: 20, length: 3.5, duration: d });
      ctx.fx.shockwave(kit.ground(pawn), { color: t.epic, radius: 0.55, duration: 600 });
    });
  }
  const e = ctx.entityAt(pawn);
  // Crece un instante (con movimiento reducido, solo destella).
  if (e && !ctx.reducedMotion) swell(ctx, [e], 'scale', 1.4, a + 120, 760, 0.3, 0.35);
  kit.pulse(ctx, pawn, { at: a + 120, color: t.epic, radius: 0.5, flash: 0.7 });
  kit.burst(ctx, pawn, { at: a + 200, color: t.epic, n: 12 });
  kit.cheer(ctx, pawn, { at: a + 150, ms: 700 });
  strike(ctx, a + 60, { color: t.side, width: 0.09, flicker: 0.2, duration: 380 });
  kit.reticles(ctx, [ksq], { at: a + 220, color: t.danger, size: 0.48, duration: 650 });
  kit.punch(ctx, pawn, { at: a + 120, amount: 0.08, shake: 0.2 });
  announceMate(ctx, 'Remata el más humilde');
  kingFalls(ctx, a + FINALE_AT + 80);
};

const ahogado: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ksq = kingSqOf(ctx);
  const a = A(ctx);
  const actor = actorOf(ctx);
  const end = kit.deadline(ctx);
  // Quien movió se da cuenta tarde: «uy».
  kit.sadden(ctx, actor, { at: a + 60, ms: 760 });
  if (ksq) {
    const king = ctx.entityAt(ksq);
    kit.pulse(ctx, ksq, { at: a + 80, color: t.cool, radius: 0.8, flash: 0.3 });
    // El rey se encoge de hombros: arriba y abajo.
    if (king && !ctx.reducedMotion) {
      kit.at(ctx, a + 160, () => king.puppet.squash(-0.28));
      kit.at(ctx, a + 360, () => king.puppet.squash(0.2));
    }
    // Todo lo demás se apaga a medias: tablas sin gloria.
    const rest = ctx.world.entities.filter((e) => e.square && !e.dying && e !== king);
    swell(ctx, rest, 'alpha', 0.45, a + 120, end - (a + 120), 0.25, 0.3);
    // Zzz.
    ['z', 'z', 'Z'].forEach((z, i) => {
      const t0 = a + 300 + i * 190;
      const d = kit.fit(ctx, t0, 760, 0);
      if (d < 200) return;
      kit.at(ctx, t0, () => {
        if (!king) return;
        const p = ctx.pointOf(king, 'top');
        // Al lado del rey, hacia el centro del tablero, a la altura de los hombros (el texto flotante ya sube solo).
        const side = king.bx < 4 ? 1 : -1;
        const low = boardRowFromTop(ctx, king) === 0 ? 0.45 : 0;
        ctx.fx.floatText({ bx: p.bx + side * (0.38 + i * 0.2), by: p.by, h: p.h - 0.95 - low + i * 0.16 }, z, { color: t.cool, size: 0.3 + i * 0.08, duration: d });
      });
    });
  }
  kit.announce(ctx, { at: a + 100, tone: 'violet', sub: 'Sin jugadas y sin jaque: tablas' });
};

// ── Registro ────────────────────────────────────────────────────────────────────

export const MATES: Readonly<Record<
  | 'mate' | 'mate-pasillo' | 'mate-coz' | 'mate-pastor' | 'mate-loco'
  | 'mate-beso' | 'mate-charreteras' | 'mate-escalera' | 'mate-peon' | 'ahogado',
  Recipe
>> = {
  mate,
  'mate-pasillo': matePasillo,
  'mate-coz': mateCoz,
  'mate-pastor': matePastor,
  'mate-loco': mateLoco,
  'mate-beso': mateBeso,
  'mate-charreteras': mateCharreteras,
  'mate-escalera': mateEscalera,
  'mate-peon': matePeon,
  ahogado,
};

/** La llama src/stage/choreo/index.ts una sola vez, después de registrar las genéricas. */
export function register(): void {
  for (const [id, recipe] of Object.entries(MATES) as [keyof typeof MATES, Recipe][]) {
    defineChoreography(id, { during: recipe });
  }
}
