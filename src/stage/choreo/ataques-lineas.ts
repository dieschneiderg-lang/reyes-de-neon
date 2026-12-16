/**
 * Coreografías propias — Ataques múltiples y líneas (categorías 'ataque' y 'linea').
 *
 * Ids de este archivo (13):
 *   tenedor, ataque-doble, tridente, ataque-cuadruple, tenedor-real,
 *   tenedor-familiar, ataque-descubierto, clavada-absoluta, clavada-relativa, pincho,
 *   rayos-x, bateria, interferencia
 *
 * Cada una cuenta lo que ha pasado en el tablero con un lenguaje visual propio:
 *   · tenedor            un rayo sale del arma, se BIFURCA en un nudo y muerde a las dos víctimas.
 *   · ataque-doble       dos punteros láser rectos y simultáneos (desde una o dos piezas); dos miras
 *                        que se cierran a la vez.
 *   · tridente           mango grueso + travesaño + tres puntas: la silueta de un tridente.
 *   · ataque-cuadruple   onda dorada y cuatro rayos que barren en abanico, como las agujas de un reloj.
 *   · tenedor-real       horquilla DORADA hacia rey y dama; las dos coronas chisporrotean y tiemblan.
 *   · tenedor-familiar   tres rayos dorados y, después, una cadena que ata a la familia entera
 *                        (rey, dama, torre) como en un retrato de grupo… dentro de la mira.
 *   · ataque-descubierto la que se aparta deja un hueco que destella; por él crece el rayo de la de atrás.
 *   · clavada-absoluta   cadena roja arma → clavada → rey; la clavada queda «remachada» al suelo
 *                        (un candado de neón sobre ella, chispas hacia abajo, onda) y forcejea (clip 'pinned').
 *   · clavada-relativa   cadena fina y espaciada (a trazos) hasta la pieza valiosa; la clavada duda,
 *                        nerviosa (respingos a un lado y a otro), y la de detrás brilla: «eso es lo que pierdes».
 *   · pincho             lanza de luz que crece, ensarta a la de delante, asoma por su espalda y sigue
 *                        hasta la de detrás (una brocheta).
 *   · rayos-x            el visor se enciende, un escáner atraviesa a la intermedia (que se vuelve
 *                        translúcida un instante: radiografiada) y marca a la de detrás. Sutil.
 *   · bateria            motas de energía viajan de la pieza de atrás a la de delante, las dos se
 *                        hinchan como un condensador y la de delante apunta a lo largo de la línea. Sutil.
 *   · interferencia      el rayo del defensor rival avanza… y choca contra un muro de luz que levanta la
 *                        pieza recién plantada; el defensor recula y lo que defendía se asusta.
 *
 * Política (kit.ts): cartel/sonido solo de la principal (kit.announce), presupuesto por intensidad
 * (kit.fit / kit.deadline), cámara solo si el presupuesto la permite (kit.punch), colores solo de
 * kit.tones(ctx). Todo va en ctx.timeline; lo que se toca de una entidad (alfa, escala) lo devuelve
 * un tween que siempre termina en apply(1), así que saltar al final lo deja exacto.
 * Las de intensidad 1–2 se quedan en un guiño: sin miras grandes ni cámara.
 */
import type { Square } from '../../shared/types';
import { fileOf, rankOf, squareCenter } from '../board/geometry';
import { CHEST_H, resolveTarget, type FxPoint, type FxTarget } from '../fx/layer';
import { defineChoreography, type ChoreoContext } from '../play/choreography';
import type { Entity } from '../play/world';
import { outCubic } from '../time/easing';
import * as kit from './kit';

type Recipe = (ctx: ChoreoContext) => void;

const A = (ctx: ChoreoContext): number => ctx.times.arrive;
const actorOf = (ctx: ChoreoContext): Square => ctx.tactic.actor ?? ctx.record.to;
/** ¿Merece espectáculo (intensidad ≥ 3) o solo un guiño? */
const loud = (ctx: ChoreoContext): boolean => ctx.tactic.intensity >= 3;

// ── Ayudas propias del grupo ────────────────────────────────────────────────────

const pt = (): FxPoint => ({ bx: 0, by: 0, h: 0 });

/** Instantánea (estática) de un punto de efecto. */
function snap(target: FxTarget): FxPoint {
  return resolveTarget(target, pt());
}

/** Punto de mira del actor: el ojo-visor si es el Vidente (alfil), si no la punta del arma. */
function eyeOf(ctx: ChoreoContext, sq: Square): FxTarget {
  const e = ctx.entityAt(sq);
  if (!e) return sq;
  const anchor = e.type === 'b' ? 'eye' : 'weapon';
  return (): FxPoint => ctx.pointOf(e, anchor);
}

/** Entidad viva (no la víctima de la jugada) en una casilla. */
function live(ctx: ChoreoContext, sq: Square | undefined): Entity | undefined {
  if (!sq) return undefined;
  const e = ctx.entityAt(sq);
  return e && e.square && !e.dying && e !== ctx.victim ? e : undefined;
}

/**
 * Rayo que CRECE de `from` a `to` en `grow` ms y se sostiene `hold` ms (la punta lleva el brillo).
 * El progreso lo lleva un tween de la línea de tiempo: saltar al final lo deja en 1.
 */
function spear(
  ctx: ChoreoContext,
  from: FxTarget,
  to: FxTarget,
  o: { at: number; grow: number; hold: number; color: string; width: number; flicker?: number },
): void {
  let k = 0;
  const a = pt();
  const b = pt();
  const tip = pt();
  const tipAt = (): FxPoint => {
    resolveTarget(from, a);
    resolveTarget(to, b);
    tip.bx = a.bx + (b.bx - a.bx) * k;
    tip.by = a.by + (b.by - a.by) * k;
    tip.h = a.h + (b.h - a.h) * k;
    return tip;
  };
  const duration = kit.fit(ctx, o.at, o.grow + o.hold, 140);
  kit.at(ctx, o.at, () => ctx.fx.beam(from, tipAt, { color: o.color, width: o.width, flicker: ctx.reducedMotion ? 0 : (o.flicker ?? 0.1), duration }));
  ctx.timeline.tween(o.at, Math.max(1, o.grow), (x) => (k = x), outCubic);
}

/**
 * Horquilla: un mango del arma a un nudo y, desde el nudo, una punta a cada objetivo.
 * Con `crossbar`, las puntas exteriores salen de los extremos de un travesaño (silueta de tridente).
 * Devuelve el instante en que las puntas alcanzan a sus objetivos.
 */
function fork(
  ctx: ChoreoContext,
  targets: readonly Square[],
  o: { at: number; color: string; width: number; split?: number; crossbar?: boolean; duration?: number },
): number {
  const actor = actorOf(ctx);
  const src = kit.point(ctx, actor, 'weapon');
  const tips = targets.map((sq) => kit.point(ctx, sq, 'center'));
  const shaftMs = 90;
  const duration = o.duration ?? 420;
  kit.at(ctx, o.at, () => {
    const s = snap(src);
    // Nudo: entre el arma y el centro de los objetivos (en el plano del tablero).
    const c = targets.reduce((acc, sq) => {
      const p = squareCenter(sq);
      return { bx: acc.bx + p.bx / targets.length, by: acc.by + p.by / targets.length };
    }, { bx: 0, by: 0 });
    const f = o.split ?? 0.36;
    const knot: FxPoint = { bx: s.bx + (c.bx - s.bx) * f, by: s.by + (c.by - s.by) * f, h: s.h + (CHEST_H - s.h) * f };
    const life = kit.fit(ctx, o.at, duration, 160);
    ctx.fx.beam(src, knot, { color: o.color, width: o.width * 1.5, flicker: 0.05, duration: life });
    ctx.fx.sparks(knot, o.color, kit.count(ctx, 6), { speed: [0.6, 1.6] });
    // Bases de cada punta: el nudo o, con travesaño, los extremos para las exteriores.
    const bases: FxPoint[] = tips.map(() => knot);
    if (o.crossbar && targets.length >= 3) {
      const dx = c.bx - s.bx;
      const dy = c.by - s.by;
      const len = Math.hypot(dx, dy) || 1;
      const px = -dy / len;
      const py = dx / len;
      const half = 0.42;
      const ends: FxPoint[] = [
        { bx: knot.bx + px * half, by: knot.by + py * half, h: knot.h },
        { bx: knot.bx - px * half, by: knot.by - py * half, h: knot.h },
      ];
      ctx.fx.beam(ends[0], ends[1], { color: o.color, width: o.width * 1.2, flicker: 0, duration: life, delay: shaftMs / 2 });
      // Cada objetivo, a su lado del mango: el más extremo de cada lado sale del travesaño.
      const side = targets.map((sq) => {
        const p = squareCenter(sq);
        return (p.bx - knot.bx) * px + (p.by - knot.by) * py;
      });
      const hi = side.indexOf(Math.max(...side));
      const lo = side.indexOf(Math.min(...side));
      bases[hi] = ends[0];
      bases[lo] = ends[1];
    }
    tips.forEach((tip, i) => {
      ctx.fx.beam(bases[i], tip, { color: o.color, width: o.width, flicker: ctx.reducedMotion ? 0.1 : 0.45, duration: Math.max(120, life - shaftMs), delay: shaftMs + i * 30 });
    });
  });
  return o.at + shaftMs + 40;
}

/** El personaje se vuelve translúcido un instante (radiografía) y vuelve a ser opaco. */
function ghost(ctx: ChoreoContext, sq: Square | undefined, at: number, ms: number, depth: number): void {
  const e = live(ctx, sq);
  if (!e) return;
  const dur = kit.fit(ctx, at, ms, 0);
  if (dur < 80) return;
  ctx.timeline.tween(at, dur, (k) => {
    e.alpha = k >= 1 ? 1 : 1 - depth * Math.sin(Math.PI * k);
  });
}

/** Se hincha y deshincha (carga de energía). */
function throb(ctx: ChoreoContext, sq: Square | undefined, at: number, ms: number, amount: number): void {
  const e = live(ctx, sq);
  if (!e || ctx.reducedMotion) return;
  const dur = kit.fit(ctx, at, ms, 0);
  if (dur < 80) return;
  ctx.timeline.tween(at, dur, (k) => {
    e.scale = k >= 1 ? 1 : 1 + amount * Math.sin(Math.PI * k);
  });
}

/** Temblor: empujones alternos a los huesos (nervios, coronas que tiemblan). */
function tremble(ctx: ChoreoContext, sq: Square | undefined, at: number, o: { times?: number; every?: number; impulse?: number } = {}): void {
  const e = live(ctx, sq);
  if (!e) return;
  const n = ctx.reducedMotion ? 1 : (o.times ?? 4);
  const every = o.every ?? 70;
  const impulse = o.impulse ?? 260;
  for (let i = 0; i < n; i++) {
    const t = at + i * every;
    if (t > kit.deadline(ctx)) break;
    kit.at(ctx, t, () => {
      if (e.square && !e.dying) e.puppet.kick(i % 2 === 0 ? impulse : -impulse);
    });
  }
}

/** Destello del personaje en un instante. */
function flash(ctx: ChoreoContext, sq: Square | undefined, at: number, strength = 0.6, ms = 180): void {
  const e = live(ctx, sq);
  if (!e) return;
  kit.at(ctx, at, () => e.puppet.flash(strength, ms));
}

/** Ángulo en pantalla (aprox.) de `a` hacia `b`, para abanicos de chispas. */
function screenAngle(ctx: ChoreoContext, a: Square, b: Square): number {
  const flip = ctx.world.orientation === 'w' ? 1 : -1;
  const dx = (fileOf(b) - fileOf(a)) * flip;
  const dy = -(rankOf(b) - rankOf(a)) * flip;
  return Math.atan2(dy, dx);
}

// ── Ataques múltiples ───────────────────────────────────────────────────────────

const tenedor: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const strong = loud(ctx);
  kit.channel(ctx, ev.actor, { at: A(ctx), ms: strong ? 380 : 260 });
  const hit = fork(ctx, ev.targets, { at: A(ctx) + 30, color: t.side, width: strong ? 0.11 : 0.08, duration: strong ? 440 : 320 });
  // Las dos víctimas se sobresaltan A LA VEZ: el tenedor no da turno.
  for (const sq of ev.targets) flash(ctx, sq, hit, strong ? 0.7 : 0.4);
  kit.scare(ctx, ev.targets, { at: hit, ms: strong ? 460 : 280, stagger: 0 });
  if (strong) kit.reticles(ctx, ev.targets, { at: hit, color: t.danger, stagger: 0, size: 0.38, duration: 560 });
  kit.punch(ctx, actorOf(ctx), { at: hit });
  kit.announce(ctx);
};

const ataqueDoble: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const strong = loud(ctx);
  const attackers = [ev.actor, ev.partner].filter((s): s is Square => !!s);
  // Dos amenazas que no se bifurcan: punteros rectos y simultáneos, cada uno desde su pieza.
  for (const sq of attackers) kit.pulse(ctx, sq, { at: A(ctx), color: t.side, radius: 0.45, flash: 0.3 });
  kit.channel(ctx, attackers, { at: A(ctx), ms: strong ? 400 : 280, stagger: 0 });
  kit.lines(ctx, { style: 'beam', at: A(ctx) + 60, stagger: 0, color: t.side, width: strong ? 0.07 : 0.05, duration: strong ? 460 : 320 });
  const lock = A(ctx) + 60;
  kit.reticles(ctx, ev.targets, { at: lock, color: t.danger, stagger: 0, size: strong ? 0.46 : 0.34, duration: strong ? 620 : 420 });
  kit.scare(ctx, ev.targets, { at: lock + 140, ms: strong ? 420 : 260, stagger: 0 });
  kit.punch(ctx, actorOf(ctx), { at: lock + 140 });
  kit.announce(ctx);
};

const tridente: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const strong = loud(ctx);
  kit.channel(ctx, ev.actor, { at: A(ctx), ms: 420 });
  const hit = fork(ctx, ev.targets, { at: A(ctx) + 30, color: t.main, width: strong ? 0.11 : 0.08, split: 0.42, crossbar: true, duration: strong ? 520 : 340 });
  // Tres puntas, tres respingos encadenados.
  ev.targets.forEach((sq, i) => {
    flash(ctx, sq, hit + i * 30, 0.6);
    kit.burst(ctx, sq, { at: hit + i * 30, color: t.main, n: 5, kind: 'sparks' });
  });
  kit.scare(ctx, ev.targets, { at: hit, ms: strong ? 480 : 300, stagger: 30 });
  if (strong) kit.reticles(ctx, ev.targets, { at: hit + 60, color: t.danger, stagger: 50, size: 0.34, duration: 520 });
  kit.punch(ctx, actorOf(ctx), { at: hit });
  kit.cheer(ctx, ev.actor, { at: hit + 380, ms: 300 });
  kit.announce(ctx);
};

const ataqueCuadruple: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const actor = actorOf(ctx);
  const strong = loud(ctx);
  const color = t.main;
  // Onda desde el actor y rayos que barren en abanico, uno tras otro, como agujas de reloj.
  kit.pulse(ctx, actor, { at: A(ctx), color, radius: strong ? 1.1 : 0.6, flash: 0.6 });
  kit.channel(ctx, actor, { at: A(ctx), ms: 520 });
  const order = [...ev.targets].sort((p, q) => screenAngle(ctx, actor, p) - screenAngle(ctx, actor, q));
  const every = strong ? 85 : 50;
  const t0 = A(ctx) + 80;
  order.forEach((sq, i) => {
    const at = t0 + i * every;
    spear(ctx, kit.point(ctx, actor, 'weapon'), kit.point(ctx, sq), { at, grow: 70, hold: 380, color, width: strong ? 0.11 : 0.07, flicker: 0.3 });
    flash(ctx, sq, at + 70, 0.7);
    if (strong) kit.reticles(ctx, [sq], { at: at + 70, color: t.danger, size: 0.34, duration: 560 });
  });
  const all = t0 + (order.length - 1) * every + 70;
  kit.scare(ctx, order, { at: t0 + 70, ms: 520, stagger: every });
  if (strong) {
    kit.burst(ctx, actor, { at: all, color: t.epic, n: 12 });
    kit.pulse(ctx, actor, { at: all, color: t.epic, radius: 1.5, flash: 0 });
  }
  kit.punch(ctx, actor, { at: all });
  kit.cheer(ctx, actor, { at: all + 160, ms: 360 });
  kit.announce(ctx);
};

const tenedorReal: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const strong = loud(ctx);
  // Horquilla dorada: es la corona lo que está en juego.
  kit.channel(ctx, ev.actor, { at: A(ctx), ms: 420 });
  const hit = fork(ctx, ev.targets, { at: A(ctx) + 30, color: t.epic, width: strong ? 0.13 : 0.09, duration: 520 });
  // Las dos coronas chisporrotean y tiemblan a la vez.
  for (const sq of ev.targets) {
    const e = live(ctx, sq);
    if (!e) continue;
    flash(ctx, sq, hit, 0.8);
    kit.at(ctx, hit, () => ctx.fx.sparkle(() => ctx.pointOf(e, 'top'), t.epic, kit.count(ctx, strong ? 9 : 5)));
    kit.at(ctx, hit + 40, () => ctx.fx.sparks(() => ctx.pointOf(e, 'top'), t.epic, kit.count(ctx, 6), { angle: -Math.PI / 2, spread: Math.PI * 0.8, speed: [0.8, 2] }));
    tremble(ctx, sq, hit + 60, { times: 5, every: 60, impulse: 320 });
  }
  kit.scare(ctx, ev.targets, { at: hit + 20, ms: 520, stagger: 0 });
  kit.reticles(ctx, ev.targets, { at: hit, color: t.danger, stagger: 0, size: 0.4, duration: 620 });
  kit.punch(ctx, actorOf(ctx), { at: hit });
  kit.cheer(ctx, ev.actor, { at: hit + 420, ms: 320 });
  kit.announce(ctx);
};

const tenedorFamiliar: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const strong = loud(ctx);
  kit.channel(ctx, ev.actor, { at: A(ctx), ms: 420 });
  // Un rayo dorado a cada miembro de la familia…
  kit.lines(ctx, { style: 'beam', at: A(ctx) + 30, stagger: 70, color: t.epic, width: strong ? 0.11 : 0.08, duration: 420 });
  const hit = A(ctx) + 30;
  ev.targets.forEach((sq, i) => flash(ctx, sq, hit + i * 70, 0.6));
  kit.reticles(ctx, ev.targets, { at: hit + 40, color: t.danger, stagger: 70, size: 0.36, duration: 700 });
  kit.scare(ctx, ev.targets, { at: hit + 60, ms: 560, stagger: 70 });
  // …y la familia queda atada en un solo «retrato»: rey, dama y torre, todos en el lío.
  const family = ev.targets.filter((sq) => live(ctx, sq));
  const tie = hit + 70 * family.length + 60;
  if (family.length >= 2) {
    kit.at(ctx, tie, () => ctx.fx.chain(family.map((sq) => kit.point(ctx, sq)), { color: t.danger, duration: kit.fit(ctx, tie, 640, 200), density: 3 }));
  }
  kit.punch(ctx, actorOf(ctx), { at: tie });
  kit.cheer(ctx, ev.actor, { at: tie + 200, ms: 320 });
  kit.announce(ctx);
};

const ataqueDescubierto: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const strong = loud(ctx);
  const hidden = actorOf(ctx);
  const target = ev.targets[0];
  // El hueco que deja la que se aparta destella: «por aquí».
  const gap = ctx.record.from;
  kit.pulse(ctx, gap, { at: A(ctx), color: t.side, radius: 0.5, flash: 0 });
  kit.burst(ctx, gap, { at: A(ctx), color: t.side, n: strong ? 8 : 4 });
  kit.cheer(ctx, ev.partner, { at: A(ctx) + 40, ms: 280 });
  // La de atrás, por fin con vista: su rayo crece por el pasillo hasta el objetivo.
  kit.channel(ctx, hidden, { at: A(ctx) + 60, ms: 420 });
  if (target) {
    const grow = strong ? 200 : 140;
    spear(ctx, kit.point(ctx, hidden, 'weapon'), kit.point(ctx, target), { at: A(ctx) + 90, grow, hold: strong ? 300 : 180, color: t.main, width: strong ? 0.1 : 0.07, flicker: 0.15 });
    const hit = A(ctx) + 90 + grow;
    flash(ctx, target, hit, 0.7);
    if (strong) kit.reticles(ctx, [target], { at: hit, color: t.danger, size: 0.38, duration: 520 });
    kit.scare(ctx, target, { at: hit, ms: strong ? 420 : 260 });
    kit.punch(ctx, target, { at: hit });
  }
  kit.announce(ctx, { where: hidden });
};

// ── Líneas ──────────────────────────────────────────────────────────────────────

const clavadaAbsoluta: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const pinned = ev.through?.[0];
  const king = ev.targets[0];
  kit.channel(ctx, ev.actor, { at: A(ctx), ms: 520 });
  // Cadena de energía: arma → clavada → su rey.
  kit.lines(ctx, { style: 'chain', at: A(ctx) + 20, color: t.danger, duration: kit.fit(ctx, A(ctx) + 20, 900, 300) });
  if (pinned) {
    // Remache: un candado de neón se cierra sobre la clavada, chispas clavadas al suelo y una onda. Ya no se mueve.
    const lock = A(ctx) + 220;
    const lockMs = kit.fit(ctx, lock, 760, 200);
    const pinnedE = ctx.entityAt(pinned);
    kit.at(ctx, lock, () => {
      const head = (): FxPoint => {
        const p = pinnedE ? ctx.pointOf(pinnedE, 'top') : { ...squareCenter(pinned), h: 0.8 };
        return { bx: p.bx, by: p.by, h: p.h + 0.22 };
      };
      ctx.fx.shape(head, 'lock', { color: t.cool, size: 0.36, duration: lockMs });
    });
    kit.at(ctx, lock + 60, () => {
      ctx.fx.sparks(kit.point(ctx, pinned), t.cool, kit.count(ctx, 8), { angle: Math.PI / 2, spread: 0.7, speed: [1.2, 2.6] });
      ctx.fx.shockwave(kit.ground(pinned), { color: t.cool, radius: 0.45, duration: 380 });
    });
    flash(ctx, pinned, lock + 60, 0.5);
    kit.pin(ctx, pinned, { at: lock + 60, ms: 680 });
  }
  if (king) {
    kit.reticles(ctx, [king], { at: A(ctx) + 300, color: t.danger, size: 0.3, duration: 480 });
    kit.scare(ctx, king, { at: A(ctx) + 320, ms: 380 });
  }
  kit.announce(ctx);
};

const clavadaRelativa: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const pinned = ev.through?.[0];
  const prize = ev.targets[0];
  kit.channel(ctx, ev.actor, { at: A(ctx), ms: 460 });
  // Cadena fina y espaciada (a trazos): sujeta, pero no del todo.
  for (const p of kit.paths(ctx)) {
    kit.at(ctx, A(ctx) + 20, () => ctx.fx.chain(p.points, { color: t.side, duration: kit.fit(ctx, A(ctx) + 20, 760, 300), density: 9 }));
  }
  if (pinned) {
    // Duda: respingos a un lado y a otro, sin llegar a moverse.
    kit.scare(ctx, pinned, { at: A(ctx) + 200, ms: 520 });
    tremble(ctx, pinned, A(ctx) + 220, { times: 3, every: 130, impulse: 200 });
  }
  if (prize) {
    // Lo que está en juego detrás brilla un instante.
    flash(ctx, prize, A(ctx) + 300, 0.45, 240);
    kit.burst(ctx, prize, { at: A(ctx) + 300, color: t.side, n: 6 });
  }
  kit.announce(ctx);
};

const pincho: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const actor = actorOf(ctx);
  const strong = loud(ctx);
  const [front, back] = ev.targets;
  const color = t.main;
  const width = strong ? 0.12 : 0.08;
  kit.channel(ctx, actor, { at: A(ctx), ms: 480 });
  if (!front) return void kit.announce(ctx);
  // La lanza ensarta a la de delante…
  const g1 = 150;
  const t1 = A(ctx) + 40;
  spear(ctx, kit.point(ctx, actor, 'weapon'), kit.point(ctx, front), { at: t1, grow: g1, hold: 420, color, width, flicker: 0.1 });
  const pierce = t1 + g1;
  flash(ctx, front, pierce, 0.9);
  kit.scare(ctx, front, { at: pierce, ms: 460 });
  kit.punch(ctx, front, { at: pierce });
  if (back) {
    // …asoma por su espalda y sigue hasta la de detrás (la brocheta).
    kit.at(ctx, pierce, () => ctx.fx.sparks(kit.point(ctx, front), color, kit.count(ctx, 10), { angle: screenAngle(ctx, front, back), spread: 0.6, speed: [1.6, 3.4] }));
    const g2 = 160;
    spear(ctx, kit.point(ctx, front), kit.point(ctx, back), { at: pierce + 30, grow: g2, hold: 300, color, width: width * 0.85, flicker: 0.1 });
    const skewer = pierce + 30 + g2;
    flash(ctx, back, skewer, 0.7);
    kit.reticles(ctx, [back], { at: skewer, color: t.danger, size: 0.36, duration: 520 });
    kit.scare(ctx, back, { at: skewer, ms: 400 });
  }
  kit.announce(ctx);
};

const rayosX: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const actor = actorOf(ctx);
  const target = ev.targets[0];
  const mid = ev.through?.[0];
  const strong = loud(ctx);
  const eye = eyeOf(ctx, actor);
  // El visor se enciende…
  kit.at(ctx, A(ctx), () => ctx.fx.sparkle(eye, t.side, kit.count(ctx, strong ? 6 : 3), { speed: [0.1, 0.5], size: [0.04, 0.08] }));
  flash(ctx, actor, A(ctx), 0.3, 140);
  // El Vidente (alfil) mira con su ojo: clip 'cast' mientras dura el escaneo.
  if (ctx.entityAt(actor)?.puppet.rig.def.piece === 'b') kit.channel(ctx, actor, { at: A(ctx), ms: strong ? 620 : 500 });
  // …el escáner atraviesa a la intermedia (translúcida: radiografiada) y marca a la de detrás.
  const scanAt = A(ctx) + 40;
  if (target) {
    const len = Math.hypot(fileOf(actor) - fileOf(target), rankOf(actor) - rankOf(target)) + 0.3;
    kit.at(ctx, scanAt, () => ctx.fx.scan(eye, kit.point(ctx, target), { color: t.side, length: len, spread: 10, duration: kit.fit(ctx, scanAt, strong ? 560 : 440, 200) }));
  }
  ghost(ctx, mid, scanAt + 60, strong ? 380 : 300, 0.62);
  if (target) {
    kit.reticles(ctx, [target], { at: scanAt + 160, color: t.side, size: 0.28, duration: kit.fit(ctx, scanAt + 160, strong ? 520 : 380, 160) });
    if (strong) kit.scare(ctx, target, { at: scanAt + 180, ms: 320 });
  }
  kit.announce(ctx);
};

const bateria: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const front = actorOf(ctx);
  const back = ev.partner;
  const strong = loud(ctx);
  const aim = ev.lines?.[0]?.to;
  if (back) {
    // Se conectan: enlace corto y motas de energía de la de atrás a la de delante.
    kit.at(ctx, A(ctx), () => ctx.fx.chain([kit.point(ctx, back), kit.point(ctx, front)], { color: t.side, duration: kit.fit(ctx, A(ctx), 520, 200), density: 3 }));
    const a = squareCenter(back);
    const b = squareCenter(front);
    const motes = ctx.reducedMotion ? 3 : 6;
    for (let i = 0; i < motes; i++) {
      const k = (i + 1) / (motes + 1);
      kit.at(ctx, A(ctx) + 40 + i * 30, () => ctx.fx.trail({ bx: a.bx + (b.bx - a.bx) * k, by: a.by + (b.by - a.by) * k, h: CHEST_H }, t.side, 0.14));
    }
    throb(ctx, back, A(ctx) + 20, 260, 0.05);
  }
  // Se cargan: la de delante se hincha y apunta a lo largo de la línea.
  throb(ctx, front, A(ctx) + 120, 280, strong ? 0.09 : 0.06);
  flash(ctx, front, A(ctx) + 200, 0.4);
  kit.channel(ctx, [front, back], { at: A(ctx), ms: 320, stagger: 0 });
  if (aim && aim !== front) {
    const len = Math.hypot(fileOf(front) - fileOf(aim), rankOf(front) - rankOf(aim)) + 0.3;
    kit.at(ctx, A(ctx) + 200, () => ctx.fx.scan(kit.point(ctx, front, 'weapon'), kit.point(ctx, aim), { color: t.side, length: len, spread: 8, duration: kit.fit(ctx, A(ctx) + 200, 360, 140) }));
  }
  if (ev.targets.length > 0) kit.reticles(ctx, ev.targets, { at: A(ctx) + 240, color: t.side, size: 0.28, duration: kit.fit(ctx, A(ctx) + 240, 360, 140) });
  kit.announce(ctx);
};

const interferencia: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const ev = ctx.tactic;
  const wall = actorOf(ctx);
  const line = ev.lines?.[0];
  const defender = line?.from;
  const target = ev.targets[0] ?? line?.to;
  const strong = loud(ctx);
  // El muro: una barra de luz perpendicular a la línea, plantada justo DELANTE de la pieza que se
  // interpone (del lado del defensor), para que se vea y no la tape el personaje.
  const from = defender ?? wall;
  const to = target ?? wall;
  const dx = fileOf(to) - fileOf(from);
  const dy = rankOf(to) - rankOf(from);
  const len = Math.hypot(dx, dy) || 1;
  const c = squareCenter(wall);
  const ahead = defender ? 0.42 : 0;
  const mid: FxPoint = { bx: c.bx - (dx / len) * ahead, by: c.by - (dy / len) * ahead, h: CHEST_H + 0.05 };
  const half = 0.5;
  const px = (-dy / len) * half;
  const py = (dx / len) * half;
  let cut = A(ctx) + 60;
  if (defender) {
    // El rayo del defensor rival avanza hacia lo que protegía…
    const grow = 180;
    spear(ctx, kit.point(ctx, defender, 'weapon'), mid, { at: A(ctx), grow, hold: 220, color: t.foe, width: 0.07, flicker: 0.2 });
    cut = A(ctx) + grow;
    // …y rebota contra el muro: chispas del rival hacia atrás, el defensor recula.
    kit.at(ctx, cut, () => ctx.fx.sparks(mid, t.foe, kit.count(ctx, 10), { angle: screenAngle(ctx, wall, defender), spread: 1.6, speed: [1.2, 3] }));
    kit.react(ctx, defender, 'hit', { at: cut + 20, ms: 300 });
  }
  const barLife = kit.fit(ctx, cut - 40, 560, 200);
  kit.at(ctx, cut - 40, () => {
    ctx.fx.beam({ bx: mid.bx + px, by: mid.by + py, h: mid.h }, { bx: mid.bx - px, by: mid.by - py, h: mid.h }, { color: t.side, width: strong ? 0.12 : 0.08, flicker: 0, duration: barLife });
    // Segunda barra más alta: de lejos se lee como un muro, no como una raya.
    ctx.fx.beam({ bx: mid.bx + px * 0.8, by: mid.by + py * 0.8, h: mid.h + 0.32 }, { bx: mid.bx - px * 0.8, by: mid.by - py * 0.8, h: mid.h + 0.32 }, { color: t.side, width: strong ? 0.08 : 0.06, flicker: 0, duration: barLife, delay: 50 });
  });
  kit.pulse(ctx, wall, { at: cut, color: t.side, radius: 0.6, flash: 0.6 });
  if (target) {
    kit.reticles(ctx, [target], { at: cut + 80, color: t.danger, size: 0.34, duration: 520 });
    kit.scare(ctx, target, { at: cut + 100, ms: 380 });
  }
  kit.announce(ctx);
};

// ── Registro ────────────────────────────────────────────────────────────────────

/** Recetas de este grupo por id (exportado para los tests). */
export const ATAQUES_LINEAS: Readonly<Record<
  | 'tenedor' | 'ataque-doble' | 'tridente' | 'ataque-cuadruple' | 'tenedor-real' | 'tenedor-familiar' | 'ataque-descubierto'
  | 'clavada-absoluta' | 'clavada-relativa' | 'pincho' | 'rayos-x' | 'bateria' | 'interferencia',
  Recipe
>> = {
  tenedor,
  'ataque-doble': ataqueDoble,
  tridente,
  'ataque-cuadruple': ataqueCuadruple,
  'tenedor-real': tenedorReal,
  'tenedor-familiar': tenedorFamiliar,
  'ataque-descubierto': ataqueDescubierto,
  'clavada-absoluta': clavadaAbsoluta,
  'clavada-relativa': clavadaRelativa,
  pincho,
  'rayos-x': rayosX,
  bateria,
  interferencia,
};

/** La llama src/stage/choreo/index.ts una sola vez, después de registrar las genéricas. */
export function register(): void {
  for (const [id, recipe] of Object.entries(ATAQUES_LINEAS) as [keyof typeof ATAQUES_LINEAS, Recipe][]) {
    defineChoreography(id, { during: recipe });
  }
}
