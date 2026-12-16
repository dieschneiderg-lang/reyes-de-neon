/**
 * Coreografías propias — Material, peones y estilo (categorías 'material', 'peon', 'final' (menos ahogado) y 'estilo').
 *
 * Ids de este archivo (16). Cada una cuenta con imágenes lo que acaba de pasar en el tablero:
 *   · pieza-colgada      nadie la defendía: un aro vacío del color rival se abre donde estaba y saltan
 *                        monedas doradas que rebotan; «+N» sobre quien la cobra.
 *   · ganar-calidad      una balanza de luz aparece sobre el captor y se inclina del lado de lo ganado
 *                        (brazo dorado abajo, el propio arriba); «+2».
 *   · cambio             apretón: dos aros gemelos (un bando y el otro) y dos abanicos de chispas que
 *                        se encuentran. Guiño breve.
 *   · sacrificio         la pieza entregada arde en llama violeta y se planta orgullosa; los rivales
 *                        que pueden aceptarla se ponen en guardia.
 *   · sacrificio-dama    lo mismo a lo grande: el tablero CONTIENE EL ALIENTO (todos se congelan),
 *                        y suelta el aire con una onda dorada y una corona de chispas.
 *   · eliminar-defensor  el vínculo (cadena) que protegía a la otra pieza se tiende desde la casilla
 *                        del defensor caído… y se rompe en esquirlas; la protegida se asusta.
 *   · pieza-atrapada     barrotes de luz se cierran sobre la atrapada y una tapa la encierra.
 *   · sobrecarga         del defensor salen dos líneas temblorosas (sus dos tareas); echa humo y
 *                        chispas y tiembla, agobiado.
 *   · desviacion         el señuelo lanza un anzuelo de luz; el defensor es arrastrado hacia él y la
 *                        cadena que lo ataba a su puesto se suelta.
 *   · atraccion          líneas de campo (motas) fluyen del rey/dama hacia el señuelo, que zumba
 *                        como un imán; la atraída se inclina hacia él.
 *   · molino             aspas de luz giran sobre la pieza que va y viene mientras el eje (la
 *                        descubierta) une a la pieza de atrás con el rey.
 *   · peon-pasado        una pista de luces se enciende casilla a casilla hasta la de coronación. Sutil.
 *   · peon-septima       el peón vibra de impaciencia y la casilla de coronación late como un corazón.
 *   · fianchetto         el alfil se aposta en su nido (el peón destella), apunta, y su gran diagonal
 *                        parpadea dos veces en el suelo. Sutil.
 *   · columna-abierta    los bordes de la columna se encienden como una autopista y unas luces la
 *                        recorren hacia el campo rival. Sutil.
 *   · torre-septima      la torre irrumpe (polvo y onda) y la fila entera da un respingo en cadena. Sutil.
 *
 * Política (kit.ts): cartel/sonido solo de la principal (kit.announce), presupuesto por intensidad
 * (kit.fit / kit.deadline), cámara solo si el presupuesto la permite (kit.punch), colores solo de
 * kit.tones(ctx) y de la paleta del bando. Todo va en ctx.timeline: lo que se programa con kit.at no
 * se ejecuta al saltar, y lo que desplaza a una entidad es un tween que en apply(1) la deja EXACTA en
 * el centro de su casilla. Con movimiento reducido: nada de empujones ni temblores, cámara quieta y
 * la mitad de partículas.
 */
import type { Square } from '../../shared/types';
import { boardToScreenX, boardToScreenY, fileOf, rankOf, squareAt, squareCenter } from '../board/geometry';
import { FEET_H } from '../board/view';
import { CHEST_H, type FxPoint } from '../fx/layer';
import { defineChoreography, type ChoreoContext } from '../play/choreography';
import type { Entity } from '../play/world';
import { inOutSine, linear, outBack, outCubic } from '../time/easing';
import * as kit from './kit';

type Recipe = (ctx: ChoreoContext) => void;

const A = (ctx: ChoreoContext): number => ctx.times.arrive;
const actorOf = (ctx: ChoreoContext): Square => ctx.tactic.actor ?? ctx.record.to;
/** ¿Merece cartel y algo de espectáculo (intensidad ≥ 3) o solo un guiño? */
const loud = (ctx: ChoreoContext): boolean => ctx.tactic.intensity >= 3;

// ── Ayudas propias del grupo ────────────────────────────────────────────────────

/** Centro de una casilla a una altura dada. */
function at(sq: Square, h: number): FxPoint {
  const c = squareCenter(sq);
  return { bx: c.bx, by: c.by, h };
}

/** Punto del ancla de quien esté en `sq` (o de la casilla) desplazado `dh` hacia arriba. */
function above(ctx: ChoreoContext, sq: Square, anchor: 'top' | 'center', dh: number): () => FxPoint {
  return (): FxPoint => {
    const e = ctx.entityAt(sq);
    if (!e) return at(sq, (anchor === 'top' ? 0.7 : CHEST_H) + dh);
    const p = ctx.pointOf(e, anchor);
    return { bx: p.bx, by: p.by, h: p.h + dh };
  };
}

/** Ángulo EN PANTALLA (radianes, y hacia abajo) de la casilla `a` hacia la `b`: para dirigir partículas. */
function screenAngle(ctx: ChoreoContext, a: Square, b: Square): number {
  const o = ctx.world.orientation;
  const ca = squareCenter(a);
  const cb = squareCenter(b);
  const dx = boardToScreenX(cb.bx, o) - boardToScreenX(ca.bx, o);
  const dy = boardToScreenY(cb.by, o) - boardToScreenY(ca.by, o);
  return Math.atan2(dy, dx);
}

/** Punto medio entre dos casillas (a la altura del pecho). */
function mid(a: Square, b: Square, h = CHEST_H + 0.1): FxPoint {
  const ca = squareCenter(a);
  const cb = squareCenter(b);
  return { bx: (ca.bx + cb.bx) / 2, by: (ca.by + cb.by) / 2, h };
}

/**
 * Lleva visualmente a una entidad hacia (dx, dy) casillas y la devuelve, siguiendo `shape(k)` (0→pico→0).
 * En apply(1) queda EXACTA en el centro de su casilla (también al saltar). Sin efecto con movimiento reducido.
 */
function nudge(ctx: ChoreoContext, e: Entity | undefined, dx: number, dy: number, start: number, ms: number, shape: (k: number) => number): void {
  if (!e || ctx.reducedMotion) return;
  const d = kit.fit(ctx, start, ms, 0);
  if (d < 120) return;
  ctx.timeline.tween(start, d, (k) => {
    if (!e.square || e.dying || e.dragged) return;
    const c = squareCenter(e.square);
    const s = k >= 1 ? 0 : shape(k);
    e.bx = c.bx + dx * s;
    e.by = c.by + dy * s;
  }, linear);
}

/** Forma «tirón»: sale rápido, aguanta y vuelve suave. */
const tug = (k: number): number => (k < 0.3 ? outCubic(k / 0.3) : 1 - inOutSine((k - 0.3) / 0.7));

/** Dirección unitaria (en tablero) de `a` hacia `b`. */
function dir(a: Square, b: Square): { dx: number; dy: number } {
  const dx = fileOf(b) - fileOf(a);
  const dy = rankOf(b) - rankOf(a);
  const n = Math.hypot(dx, dy) || 1;
  return { dx: dx / n, dy: dy / n };
}

/** Variable animada 0→1 en la línea de tiempo (para efectos con puntos que se mueven). */
function driver(ctx: ChoreoContext, start: number, ms: number, ease = linear): { k: number } {
  const v = { k: 0 };
  if (ms > 0) ctx.timeline.tween(start, ms, (k) => (v.k = k), ease);
  return v;
}

/** Repite `fn(i)` cada `step` ms desde `start` mientras quepa antes de `end` (y del presupuesto). */
function every(ctx: ChoreoContext, start: number, end: number, step: number, fn: (i: number) => void): void {
  const last = Math.min(end, kit.deadline(ctx) - 60);
  for (let i = 0, t = start; t <= last; i++, t += step) kit.at(ctx, t, () => fn(i));
}

/** Llama de partículas que sube desde los pies de `sq` (sacrificios). */
function flame(ctx: ChoreoContext, sq: Square, colors: readonly string[], start: number, ms: number, tall: number): void {
  every(ctx, start, start + ms, 70, (i) => {
    const color = colors[i % colors.length];
    ctx.fx.sparkle(at(sq, FEET_H + 0.1), color, kit.count(ctx, 4), {
      angle: -Math.PI / 2,
      spread: 0.6,
      speed: [0.6, 1.4 * tall],
      gravity: -1.6 * tall,
      life: [320, 520],
      size: [0.08, 0.17],
      jitter: 0.24,
    });
  });
}

// ── Material ────────────────────────────────────────────────────────────────────

/** Pieza colgada: nadie la defendía (aro vacío del rival) y salta el botín (monedas doradas). */
const piezaColgada: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  const sq = ctx.tactic.targets[0] ?? actor;
  const value = kit.capturedValue(ctx);
  const hit = Math.min(ctx.times.impact, A(ctx));
  kit.at(ctx, hit, () => {
    ctx.fx.shockwave(kit.ground(sq), { color: t.foe, radius: loud(ctx) ? 0.62 : 0.45, width: 0.05, duration: kit.fit(ctx, hit, 420, 120) });
    ctx.fx.shards(at(sq, 0.35), [t.epic], kit.count(ctx, loud(ctx) ? 10 : 5), { speed: [1.1, 2.4], spread: Math.PI * 0.7, size: [0.04, 0.06] });
  });
  kit.at(ctx, A(ctx) + 60, () => ctx.fx.sparkle(kit.point(ctx, actor), t.epic, kit.count(ctx, loud(ctx) ? 7 : 4)));
  const plus = value > 0 ? `+${value}` : undefined;
  if (kit.announce(ctx, { label: plus }) === 'banner' && plus) kit.label(ctx, actor, plus, { at: A(ctx) + 140, color: t.epic });
  kit.cheer(ctx, actor, { at: A(ctx) + 80, ms: loud(ctx) ? 420 : 260 });
};

/** Ganar la calidad: balanza de luz sobre el captor que se inclina del lado de lo ganado. */
const ganarCalidad: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  const start = A(ctx) + 30;
  const ms = kit.fit(ctx, start, 620, 0);
  if (ms >= 200) {
    const hub = above(ctx, actor, 'top', 0.55);
    const swing = Math.min(360, ms - 120);
    const tilt = driver(ctx, start + 120, swing, outBack);
    const L = 0.55;
    const tip = (sign: 1 | -1, dh = 0) => (): FxPoint => {
      const h = hub();
      const a = 0.4 * tilt.k;
      return { bx: h.bx + sign * L * Math.cos(a), by: h.by, h: h.h - sign * L * Math.sin(a) + dh };
    };
    const PAN = -0.26;
    kit.at(ctx, start, () => {
      // Brazo dorado (lo ganado) baja; el del bando (lo entregado) sube. Un poste de eslabones lo
      // sostiene y de cada brazo cuelga su platillo con una cadenita (los rayos dejarían un borrón de brillos).
      ctx.fx.chain([above(ctx, actor, 'top', 0.05), hub], { color: t.side, duration: ms, density: 7 });
      for (const [sign, color] of [[1, t.epic], [-1, t.side]] as const) {
        ctx.fx.beam(hub, tip(sign), { color, width: 0.05, flicker: 0, duration: ms });
        ctx.fx.chain([tip(sign), tip(sign, PAN)], { color, duration: ms, density: 9 });
      }
    });
    // Los platillos: aros que laten bajo cada brazo.
    every(ctx, start + 60, start + ms - 160, 150, () => {
      ctx.fx.shockwave(tip(1, PAN)(), { color: t.epic, radius: 0.24, width: 0.05, duration: 220 });
      ctx.fx.shockwave(tip(-1, PAN)(), { color: t.side, radius: 0.24, width: 0.05, duration: 220 });
    });
    kit.at(ctx, start + 120 + swing, () => ctx.fx.sparkle(tip(1, PAN)(), t.epic, kit.count(ctx, 7), { gravity: 0.8 }));
  }
  if (kit.announce(ctx, { label: '+2' }) === 'banner') kit.label(ctx, actor, '+2', { at: A(ctx) + 420, color: t.epic });
  kit.cheer(ctx, actor, { at: A(ctx) + 420, ms: 260 });
};

/** Cambio: apretón de chispas, dos aros gemelos (uno de cada bando). */
const cambio: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const sq = ctx.tactic.targets[0] ?? actorOf(ctx);
  const hit = Math.min(ctx.times.impact, A(ctx));
  const c = squareCenter(sq);
  const d = kit.fit(ctx, hit, 320, 120);
  kit.at(ctx, hit, () => {
    ctx.fx.shockwave({ bx: c.bx - 0.13, by: c.by, h: FEET_H }, { color: t.side, radius: 0.36, width: 0.05, duration: d });
    ctx.fx.shockwave({ bx: c.bx + 0.13, by: c.by, h: FEET_H }, { color: t.foe, radius: 0.36, width: 0.05, duration: d });
    const n = kit.count(ctx, 5);
    // Cada bando lanza su abanico hacia el otro: se encuentran en el centro.
    ctx.fx.sparks(at(sq, 0.25), t.side, n, { angle: 0, spread: 0.6, speed: [0.8, 1.8] });
    ctx.fx.sparks(at(sq, 0.25), t.foe, n, { angle: Math.PI, spread: 0.6, speed: [0.8, 1.8] });
  });
  kit.announce(ctx);
};

/** Sacrificio: llama violeta alrededor de la pieza entregada; los que pueden aceptarla, en guardia. */
const sacrificio: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  flame(ctx, actor, [t.cool, t.cool, t.side], A(ctx), 620, 1);
  kit.pulse(ctx, actor, { color: t.cool, radius: 0.7, flash: 0.35 });
  kit.cheer(ctx, actor, { at: A(ctx) + 120, ms: 520 });
  kit.react(ctx, ctx.tactic.targets, 'ready', { at: A(ctx) + 160, ms: 420, stagger: 80 });
  kit.announce(ctx);
  kit.punch(ctx, actor, { at: A(ctx) + 40 });
};

/** Sacrificio de dama: el tablero contiene el aliento y lo suelta con una onda dorada. */
const sacrificioDama: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  const breath = 360;
  const release = A(ctx) + breath;
  // Contener el aliento: los que están en reposo se quedan congelados un instante. Ni la protagonista
  // ni el rey en jaque (la jugada base lo hace encajar el golpe y no hay que retrasárselo).
  kit.at(ctx, A(ctx), () => {
    const keep = [ctx.entityAt(actor), ctx.record.isCheck ? kit.kingOf(ctx, kit.foeOf(ctx)) : undefined];
    for (const e of ctx.world.entities) if (e.square && !e.dying && !keep.includes(e) && e.puppet.clipName === 'idle') e.puppet.hitStop(breath);
    ctx.fx.shockwave(kit.ground(actor), { color: t.cool, radius: 0.5, width: 0.06, duration: breath });
  });
  flame(ctx, actor, [t.cool, t.epic, t.cool], A(ctx), 900, 1.5);
  kit.at(ctx, release, () => {
    const d = kit.fit(ctx, release, 620, 150);
    ctx.fx.shockwave(kit.ground(actor), { color: t.epic, radius: ctx.reducedMotion ? 1.3 : 2.2, width: 0.1, duration: d });
    ctx.fx.shockwave(kit.ground(actor), { color: t.cool, radius: 1.3, width: 0.06, duration: d, delay: 90 });
    // Corona de chispas sobre la cabeza.
    ctx.fx.sparks(kit.point(ctx, actor, 'top'), t.epic, kit.count(ctx, 16), { angle: -Math.PI / 2, spread: Math.PI * 0.9, speed: [1.2, 3] });
  });
  kit.cheer(ctx, actor, { at: release, ms: 560 });
  kit.react(ctx, ctx.tactic.targets, 'hit', { at: release + 60, ms: 380 });
  kit.announce(ctx);
  kit.punch(ctx, actor, { at: release });
};

/** Eliminar al defensor: la cadena que protegía a la otra se tiende desde el caído y se rompe. */
const eliminarDefensor: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const actor = actorOf(ctx);
  const hit = Math.min(ctx.times.impact, A(ctx));
  const brk = hit + 220;
  const segs = ctx.tactic.lines?.length ? ctx.tactic.lines : ctx.tactic.targets.map((to) => ({ from: actor, to }));
  segs.forEach((seg, i) => {
    const s = hit + i * 70;
    kit.at(ctx, s, () => ctx.fx.chain([at(seg.from, CHEST_H), kit.point(ctx, seg.to)], { color: t.foe, duration: kit.fit(ctx, s, 300, 120), density: 6 }));
    kit.at(ctx, brk + i * 70, () => {
      ctx.fx.shards(mid(seg.from, seg.to), [t.foe], kit.count(ctx, 8), { speed: [1, 2.4] });
      ctx.fx.shockwave(kit.point(ctx, seg.to), { color: t.foe, radius: 0.42, width: 0.05, duration: 300 });
      ctx.entityAt(seg.to)?.puppet.flash(0.45, 200);
    });
  });
  kit.scare(ctx, ctx.tactic.targets, { at: brk + 40, ms: 460 });
  kit.cheer(ctx, actor, { at: A(ctx) + 160, ms: 300 });
  kit.announce(ctx);
};

/** Pieza atrapada: barrotes de luz que se cierran y una tapa que la encierra. */
const piezaAtrapada: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const target = ctx.tactic.targets[0];
  if (!target) return void kit.announce(ctx);
  const start = A(ctx) + 40;
  const ms = kit.fit(ctx, start, 640, 0);
  if (ms >= 200) {
    const close = driver(ctx, start, Math.min(320, ms * 0.5), outCubic);
    const top = above(ctx, target, 'top', 0.1);
    const c = squareCenter(target);
    const half = (): number => 0.85 - 0.45 * close.k;
    const bar = (f: number, h: 'low' | 'high') => (): FxPoint => ({ bx: c.bx + f * half(), by: c.by, h: h === 'low' ? FEET_H + 0.02 : top().h });
    kit.at(ctx, start, () => {
      for (const f of [-1, -1 / 3, 1 / 3, 1]) ctx.fx.beam(bar(f, 'low'), bar(f, 'high'), { color: t.side, width: 0.04, flicker: 0.1, duration: ms });
    });
    const shut = start + Math.min(320, ms * 0.5);
    kit.at(ctx, shut, () => {
      ctx.fx.chain([bar(-1, 'high'), bar(-1 / 3, 'high'), bar(1 / 3, 'high'), bar(1, 'high')], { color: t.side, duration: kit.fit(ctx, shut, 420, 120), density: 6 });
      ctx.fx.sparks(top, t.side, kit.count(ctx, 6), { angle: -Math.PI / 2, spread: Math.PI });
    });
  }
  // Quien la ataca la apunta; quien cerró la última salida (si es otro) destella.
  kit.channel(ctx, ctx.tactic.actor, { at: A(ctx), ms: 420 });
  if (ctx.tactic.actor !== ctx.record.to) kit.pulse(ctx, ctx.record.to, { color: t.side, radius: 0.45, flash: 0.3 });
  kit.scare(ctx, target, { at: start + 160, ms: 520 });
  kit.announce(ctx);
};

/** Sobrecarga: el defensor con dos tareas (dos líneas temblorosas) echa humo y chispas. */
const sobrecarga: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const foe = ctx.sideColor(kit.foeOf(ctx));
  const def = ctx.tactic.lines?.[0]?.from;
  kit.pulse(ctx, ctx.tactic.actor, { color: t.side, radius: 0.45, flash: 0.25 });
  if (!def) return void kit.announce(ctx);
  const start = A(ctx) + 60;
  (ctx.tactic.lines ?? []).forEach((l, i) => {
    const s = start + i * 90;
    kit.at(ctx, s, () => ctx.fx.beam(kit.point(ctx, l.from), kit.point(ctx, l.to), { color: t.foe, width: 0.04, flicker: 0.7, duration: kit.fit(ctx, s, 520, 120) }));
    kit.at(ctx, s + 60, () => ctx.entityAt(l.to)?.puppet.flash(0.3, 160));
  });
  every(ctx, start + 120, start + 560, 90, (i) => {
    ctx.fx.dust(kit.point(ctx, def, 'top'), foe.bodyDark, kit.count(ctx, 2), { angle: -Math.PI / 2, spread: 0.8, speed: [0.4, 0.9], life: [380, 560] });
    if (i % 2 === 0) ctx.fx.sparks(kit.point(ctx, def, 'top'), t.danger, kit.count(ctx, 4), { speed: [1, 2.6] });
  });
  // Agobiado: tiembla de lado a lado.
  const e = ctx.entityAt(def);
  nudge(ctx, e, 0.05, 0, start + 100, 480, (k) => Math.sin(k * Math.PI * 10) * (1 - k));
  kit.scare(ctx, def, { at: start + 100, ms: 520 });
  kit.announce(ctx);
};

/** Desviación: anzuelo de luz del señuelo al defensor, que es arrastrado fuera de su puesto. */
const desviacion: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const decoy = actorOf(ctx);
  const def = ctx.tactic.targets[0];
  if (!def) return void kit.announce(ctx);
  const s = A(ctx);
  kit.at(ctx, s, () => ctx.fx.beam(kit.point(ctx, decoy, 'weapon'), kit.point(ctx, def), { color: t.side, width: 0.06, flicker: 0.2, duration: kit.fit(ctx, s, 300, 120) }));
  kit.at(ctx, s + 140, () =>
    ctx.fx.sparks(kit.point(ctx, def), t.side, kit.count(ctx, 9), { angle: screenAngle(ctx, def, decoy), spread: 0.35, speed: [1.6, 3.2] }),
  );
  const { dx, dy } = dir(def, decoy);
  nudge(ctx, ctx.entityAt(def), dx * 0.24, dy * 0.24, s + 140, 560, tug);
  kit.react(ctx, def, 'hit', { at: s + 140, ms: 360 });
  // Lo que defendía queda suelto: su cadena se rompe.
  for (const l of ctx.tactic.lines ?? []) {
    kit.at(ctx, s + 60, () => ctx.fx.chain([kit.point(ctx, l.from), kit.point(ctx, l.to)], { color: t.foe, duration: kit.fit(ctx, s + 60, 300, 120), density: 5 }));
    kit.at(ctx, s + 300, () => ctx.fx.shards(mid(l.from, l.to), [t.foe], kit.count(ctx, 7)));
    kit.scare(ctx, l.to, { at: s + 320, ms: 420 });
  }
  kit.channel(ctx, decoy, { at: s, ms: 320 });
  kit.announce(ctx);
  kit.punch(ctx, def, { at: s + 160 });
};

/** Atracción: líneas de campo de la atraída al señuelo, que zumba como un imán. */
const atraccion: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const decoy = actorOf(ctx);
  const target = ctx.tactic.targets[0];
  if (!target) return void kit.announce(ctx);
  const s = A(ctx) + 40;
  const a = squareCenter(target);
  const b = squareCenter(decoy);
  const len = Math.hypot(b.bx - a.bx, b.by - a.by) || 1;
  const px = -(b.by - a.by) / len;
  const py = (b.bx - a.bx) / len;
  // Tres líneas de campo curvas; las motas marchan de la atraída hacia el señuelo.
  every(ctx, s, s + 520, 45, (i) => {
    for (let j = 0; j < 3; j++) {
      const f = (i * 0.16 + j / 3) % 1;
      const bend = Math.sin(Math.PI * f) * 0.38 * (j - 1);
      ctx.fx.trail({ bx: a.bx + (b.bx - a.bx) * f + px * bend, by: a.by + (b.by - a.by) * f + py * bend, h: CHEST_H + 0.1 }, t.cool, 0.17);
    }
  });
  for (const k of [0, 200]) {
    kit.at(ctx, s + k, () => ctx.fx.shockwave(kit.ground(decoy), { color: t.cool, radius: 0.5, width: 0.05, duration: 300 }));
  }
  const { dx, dy } = dir(target, decoy);
  nudge(ctx, ctx.entityAt(target), dx * 0.18, dy * 0.18, s + 80, 560, tug);
  kit.scare(ctx, target, { at: s + 80, ms: 500 });
  kit.channel(ctx, decoy, { at: s, ms: 360 });
  kit.announce(ctx);
  kit.punch(ctx, target, { at: s + 120 });
};

/** Molino: aspas de luz girando sobre la pieza que va y viene; el eje une a la de atrás con el rey. */
const molino: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const arm = ctx.tactic.partner ?? ctx.record.to;
  const king = ctx.tactic.targets[0];
  const start = A(ctx);
  const ms = kit.fit(ctx, start, 900, 0);
  if (ms >= 200) {
    const spin = driver(ctx, start, ms, outCubic);
    const turns = ctx.reducedMotion ? 0.5 : 1.75;
    const hub = above(ctx, arm, 'top', 0.3);
    const blade = (n: number) => (): FxPoint => {
      const h = hub();
      const ang = (n * Math.PI) / 2 + spin.k * turns * Math.PI * 2;
      const L = 0.5 * Math.min(1, spin.k * 6);
      return { bx: h.bx + Math.cos(ang) * L, by: h.by, h: h.h + Math.sin(ang) * L };
    };
    kit.at(ctx, start, () => {
      for (let n = 0; n < 4; n++) ctx.fx.beam(hub, blade(n), { color: n % 2 === 0 ? t.epic : t.side, width: 0.07, flicker: 0.05, duration: ms });
      ctx.fx.shockwave(kit.ground(arm), { color: t.epic, radius: 0.8, duration: 420 });
    });
  }
  if (ctx.tactic.actor && king) {
    kit.at(ctx, start + 80, () => ctx.fx.beam(kit.point(ctx, ctx.tactic.actor!, 'weapon'), kit.point(ctx, king), { color: t.danger, width: 0.08, flicker: 0.3, duration: kit.fit(ctx, start + 80, 420, 120) }));
    kit.channel(ctx, ctx.tactic.actor, { at: start, ms: 420 });
  }
  kit.scare(ctx, king, { at: start + 140, ms: 520 });
  kit.cheer(ctx, arm, { at: start + 300, ms: 420 });
  kit.announce(ctx);
  kit.punch(ctx, arm, { at: start + 40 });
};

// ── Peones ──────────────────────────────────────────────────────────────────────

/** Casillas por delante de un peón hasta la de coronación (incluida). */
function runway(sq: Square, color: 'w' | 'b'): Square[] {
  const out: Square[] = [];
  const f = fileOf(sq);
  const step = color === 'w' ? 1 : -1;
  for (let r = rankOf(sq) + step; r >= 0 && r <= 7; r += step) {
    const s = squareAt(f, r);
    if (s) out.push(s);
  }
  return out;
}

/** Peón pasado: una pista de luces se enciende hasta la casilla de coronación. */
const peonPasado: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const pawn = actorOf(ctx);
  const lane = runway(pawn, ctx.tactic.by);
  const end = kit.deadline(ctx);
  const goalSq = lane[lane.length - 1];
  const dLane = kit.fit(ctx, A(ctx) + 30, 320, 0);
  if (goalSq && dLane >= 120) {
    kit.at(ctx, A(ctx) + 30, () => ctx.fx.beam(at(pawn, FEET_H + 0.02), at(goalSq, FEET_H + 0.02), { color: t.side, width: 0.035, flicker: 0, duration: dLane }));
  }
  lane.forEach((sq, i) => {
    const s = A(ctx) + 30 + i * 40;
    const d = Math.min(300, end - s);
    if (d < 100) return;
    const goal = i === lane.length - 1;
    kit.at(ctx, s, () => {
      ctx.fx.shockwave(kit.ground(sq), { color: goal ? t.epic : t.side, radius: goal ? 0.46 : 0.36, width: 0.06, duration: d });
      if (goal) ctx.fx.sparkle(at(sq, FEET_H + 0.15), t.epic, kit.count(ctx, 4), { gravity: -0.8 });
    });
  });
  kit.announce(ctx);
};

/** Peón en séptima: vibra de impaciencia; la casilla de coronación late. */
const peonSeptima: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const pawn = actorOf(ctx);
  const goal = kit.promotionSquare(pawn, ctx.tactic.by);
  const e = ctx.entityAt(pawn);
  nudge(ctx, e, 0.035, 0, A(ctx) + 40, 480, (k) => Math.sin(k * Math.PI * 14) * (1 - k * 0.6));
  if (!ctx.reducedMotion) for (const k of [60, 200, 340]) kit.at(ctx, A(ctx) + k, () => ctx.entityAt(pawn)?.puppet.squash(-0.12));
  for (const k of [80, 330]) {
    kit.at(ctx, A(ctx) + k, () => ctx.fx.shockwave(kit.ground(goal), { color: t.epic, radius: 0.48, width: 0.06, duration: kit.fit(ctx, A(ctx) + k, 320, 120) }));
  }
  kit.at(ctx, A(ctx) + 100, () => ctx.fx.sparkle(kit.point(ctx, pawn, 'top'), t.side, kit.count(ctx, 6), { gravity: -1 }));
  kit.announce(ctx);
};

// ── Estilo ──────────────────────────────────────────────────────────────────────

/** Último punto de la gran diagonal que mira el alfil (hacia el centro del tablero). */
function longDiagonalEnd(sq: Square): Square {
  const dx = fileOf(sq) < 4 ? 1 : -1;
  const dy = rankOf(sq) < 4 ? 1 : -1;
  let f = fileOf(sq);
  let r = rankOf(sq);
  while (squareAt(f + dx, r + dy)) {
    f += dx;
    r += dy;
  }
  return squareAt(f, r) ?? sq;
}

/** Fianchetto: el francotirador se aposta en su nido y su gran diagonal parpadea en el suelo. */
const fianchetto: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const bishop = actorOf(ctx);
  const far = longDiagonalEnd(bishop);
  if (far !== bishop) {
    // Dos parpadeos de la gran diagonal pintada en el suelo, del nido al otro extremo del tablero.
    for (const k of [40, 200]) {
      const s = A(ctx) + k;
      const d = kit.fit(ctx, s, 150, 0);
      if (d < 90) continue;
      kit.at(ctx, s, () => ctx.fx.beam(at(bishop, FEET_H + 0.02), at(far, FEET_H + 0.02), { color: t.side, width: 0.045, flicker: 0, duration: d }));
    }
  }
  kit.pulse(ctx, ctx.tactic.partner, { color: t.side, radius: 0.36, flash: 0.2 });
  kit.channel(ctx, bishop, { at: A(ctx), ms: 300 });
  kit.announce(ctx);
};

/** Columna abierta: los bordes de la columna se encienden y unas luces la recorren hacia el rival. */
const columnaAbierta: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const rook = actorOf(ctx);
  const line = ctx.tactic.lines?.[0] ?? { from: rook, to: kit.promotionSquare(rook, ctx.tactic.by) };
  const a = squareCenter(line.from);
  const b = squareCenter(line.to);
  const ext = 0.45 * Math.sign(b.by - a.by || 1);
  const s = A(ctx) + 20;
  const d = kit.fit(ctx, s, 330, 0);
  if (d >= 120) {
    kit.at(ctx, s, () => {
      for (const side of [-0.47, 0.47]) {
        ctx.fx.beam({ bx: a.bx + side, by: a.by, h: FEET_H }, { bx: b.bx + side, by: b.by + ext, h: FEET_H }, { color: t.side, width: 0.025, flicker: 0, duration: d });
      }
    });
    const steps = Math.abs(rankOf(line.to) - rankOf(line.from));
    const dirY = Math.sign(b.by - a.by);
    every(ctx, s, s + 220, 30, (i) => {
      const y = a.by + dirY * Math.min(steps, i);
      ctx.fx.trail({ bx: a.bx, by: y, h: FEET_H + 0.04 }, t.side, 0.16);
    });
  }
  kit.announce(ctx);
};

/** Torre en séptima: irrumpe (polvo y onda) y la fila da un respingo en cadena. */
const torreSeptima: Recipe = (ctx) => {
  const t = kit.tones(ctx);
  const rook = actorOf(ctx);
  const own = ctx.sideColor(kit.sideOf(ctx));
  kit.at(ctx, A(ctx), () => {
    ctx.fx.shockwave(kit.ground(rook), { color: t.side, radius: 0.85, width: 0.07, duration: kit.fit(ctx, A(ctx), 320, 120) });
    ctx.fx.dust(rook, own.bodyDark, kit.count(ctx, 6));
  });
  const row = rankOf(rook);
  const d = kit.fit(ctx, A(ctx) + 20, 300, 0);
  if (d >= 120) {
    kit.at(ctx, A(ctx) + 20, () => {
      for (const f of [0, 7]) {
        const end = squareAt(f, row);
        if (end && end !== rook) ctx.fx.beam(at(rook, FEET_H + 0.02), at(end, FEET_H + 0.02), { color: t.side, width: 0.03, flicker: 0, duration: d });
      }
    });
  }
  const targets = [...ctx.tactic.targets].sort((p, q) => Math.abs(fileOf(p) - fileOf(rook)) - Math.abs(fileOf(q) - fileOf(rook)));
  targets.forEach((sq) => {
    const s = A(ctx) + 40 + Math.abs(fileOf(sq) - fileOf(rook)) * 25;
    kit.at(ctx, s, () => ctx.entityAt(sq)?.puppet.flash(0.35, 150));
  });
  kit.react(ctx, targets, 'hit', { at: A(ctx) + 40, ms: 260, stagger: 30 });
  kit.announce(ctx);
};

// ── Registro ────────────────────────────────────────────────────────────────────

export const MATERIAL_ESTILO = {
  'pieza-colgada': piezaColgada,
  'ganar-calidad': ganarCalidad,
  cambio,
  sacrificio,
  'sacrificio-dama': sacrificioDama,
  'eliminar-defensor': eliminarDefensor,
  'pieza-atrapada': piezaAtrapada,
  sobrecarga,
  desviacion,
  atraccion,
  molino,
  'peon-pasado': peonPasado,
  'peon-septima': peonSeptima,
  fianchetto,
  'columna-abierta': columnaAbierta,
  'torre-septima': torreSeptima,
} as const satisfies Readonly<Record<string, Recipe>>;

/** La llama src/stage/choreo/index.ts una sola vez, después de registrar las genéricas. */
export function register(): void {
  for (const [id, recipe] of Object.entries(MATERIAL_ESTILO) as [keyof typeof MATERIAL_ESTILO, Recipe][]) {
    defineChoreography(id, { during: recipe });
  }
}

