/**
 * Director de jugadas: convierte un MoveRecord en una línea de tiempo (desplazamiento según el
 * TravelStyle, ataque según el AttackStyle, muerte, enroque, al paso, coronación, jaque) y la
 * reproduce. Lógica pura: no dibuja (solo mueve entidades, títeres, efectos, cámara y sonido), así
 * que los tests la recorren entera sin canvas.
 *
 * Reglas:
 *  - El estado LÓGICO del mundo cambia al empezar la jugada; lo visual lo alcanza.
 *  - Cola: si llega otra jugada mientras se anima la anterior, la anterior salta a su estado final.
 *  - INVARIANTE: al terminar o saltarse, el mundo coincide EXACTAMENTE con record.fenAfter. Si no,
 *    se corrige con una sincronización dura y se avisa con console.warn.
 */
import { CHARACTERS } from '../../shared/characters';
import { attackSfx, deathSfx, moveSfx, SILENT_AUDIO, type AudioPort, type SfxId } from '../../shared/sfx';
import { sortByIntensity, type TacticEvent } from '../../shared/tactics';
import { BOARD_THEMES, type BoardTheme } from '../../shared/themes';
import { PIECE_VALUE, type Color, type MoveRecord, type PieceType, type Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { boardToScreenX, squareCenter } from '../board/geometry';
import { FEET_H, RIG_TO_SQ } from '../board/view';
import type { Camera } from '../fx/camera';
import { CHEST_H, type FxLayer, type FxPoint } from '../fx/layer';
import { clipOf, compileRig } from '../rig/compile';
import { rigFor } from '../characters';
import { eventTime } from '../rig/clip';
import { inOutCubic, inOutQuad, inOutSine, linear, outQuart, type Easing } from '../time/easing';
import { Timeline, type Scheduler, type TimelineHandle } from '../time/timeline';
import { clamp, lerp } from '../util/math';
import { budgetFor, choreographyFor, reportChoreoError, type ChoreoContext, type Choreography, type MoveTimes } from './choreography';
import { defaultFacing, type Entity, type World } from './world';
import type { TravelStyle } from '../../shared/characters';

export interface DirectorDeps {
  world: World;
  fx: FxLayer;
  camera: Camera;
  scheduler: Scheduler;
}

export interface PlayMoveOptions {
  /** Sin animación: deja el estado final al momento (sin sonido ni efectos). */
  instant?: boolean;
}

/** Cómo se desplaza cada estilo: curva de avance, altura del arco y aplastamiento al aterrizar. */
const TRAVEL: Record<TravelStyle, { ease: Easing; arc: number; hover: number; squash: number; trail: boolean }> = {
  march: { ease: linear, arc: 0, hover: 0, squash: 0.16, trail: false },
  leap: { ease: inOutSine, arc: 0.62, hover: 0, squash: 0.3, trail: false },
  glide: { ease: inOutCubic, arc: 0, hover: 0.07, squash: 0.06, trail: true },
  roll: { ease: inOutQuad, arc: 0, hover: 0, squash: 0.2, trail: false },
  dash: { ease: outQuart, arc: 0, hover: 0.02, squash: 0.12, trail: true },
  stride: { ease: inOutSine, arc: 0, hover: 0, squash: 0.12, trail: false },
};

/** Duración (ms) de un desplazamiento normal según la distancia en casillas: 180–260. */
export function travelDuration(dist: number): number {
  return clamp(165 + 16 * dist, 180, 260);
}

/** El personaje que SE VE (en una coronación, el tipo lógico cambia antes que el títere). */
function visualPiece(e: Entity): PieceType {
  return e.puppet.rig.def.piece;
}

export class MoveDirector {
  theme: BoardTheme = BOARD_THEMES.neon;
  audio: AudioPort = SILENT_AUDIO;
  reducedMotion = false;
  /** Punto de interés (tablero) al que miran los personajes; lo lee la Stage. */
  focus: { bx: number; by: number; until: number } | null = null;
  /** Reloj interno (ms) para caducar el punto de interés. */
  clock = 0;

  private current: TimelineHandle | null = null;
  private skipping = false;
  private readonly tmpA = { x: 0, y: 0 };

  constructor(private readonly deps: DirectorDeps) {}

  get animating(): boolean {
    return this.current !== null && this.current.running;
  }

  /** Salta al final la animación en curso (si la hay). */
  finishCurrent(): void {
    const h = this.current;
    if (!h || !h.running) return;
    this.skipping = true;
    this.deps.fx.muted = true;
    try {
      h.finish();
    } finally {
      this.skipping = false;
      this.deps.fx.muted = false;
    }
  }

  /** Anima una jugada. La promesa se resuelve al terminar (o al saltarse). Nunca rechaza. */
  play(record: MoveRecord, tactics: readonly TacticEvent[] = [], opts: PlayMoveOptions = {}): Promise<void> {
    this.finishCurrent();
    const { world } = this.deps;
    const target = parseFenPlacement(record.fenAfter);

    const mover = world.at(record.from);
    if (!mover || mover.color !== record.color || mover.type !== record.piece) {
      console.warn(`[stage] la jugada ${record.san} no encaja con lo que hay en pantalla: se sincroniza sin animar`);
      world.sync(target);
      return Promise.resolve();
    }
    const victimSq: Square | null = record.captured ? (record.capturedSquare ?? record.to) : null;
    const victim = victimSq ? (world.at(victimSq) ?? null) : null;
    const rook = record.rookMove ? (world.at(record.rookMove.from) ?? null) : null;

    // Estado lógico: cambia ya.
    if (victim) world.detach(victim);
    world.place(mover, record.to);
    if (rook && record.rookMove) world.place(rook, record.rookMove.to);

    const tl = new Timeline();
    // Cortafuegos: lo que programe una coreografía va etiquetado con su táctica; si falla, se avisa y sigue.
    tl.onError = (err, tag) => reportChoreoError(tag, 'la línea de tiempo', err);
    const sorted = sortByIntensity(tactics);
    const times: MoveTimes = { start: 0, impact: 0, arrive: 0, end: 0 };
    const ctxFor = (tactic: TacticEvent): ChoreoContext => this.context(record, tactic, sorted, tl, times, mover, victim);
    /** Ejecuta un gancho de coreografía sin dejar que un fallo rompa la jugada. */
    const hook = <K extends keyof Choreography>(t: TacticEvent, phase: K): number => {
      const c = choreographyFor(t.id);
      const fn = c?.[phase];
      if (!c || !fn) return 0;
      tl.tag = t.id;
      try {
        const r = (fn as (ctx: ChoreoContext) => number | void).call(c, ctxFor(t));
        return typeof r === 'number' && Number.isFinite(r) ? r : 0;
      } catch (err) {
        reportChoreoError(t.id, phase, err);
        return 0;
      } finally {
        tl.tag = null;
      }
    };

    // Preámbulo de las coreografías (recortado al presupuesto de cada táctica).
    let lead = 0;
    for (const t of sorted) lead = Math.max(lead, clamp(hook(t, 'before'), 0, budgetFor(t).lead));

    const base = new Timeline();
    const local = this.buildBase(base, record, mover, victim, rook);
    // La coronación también es lógica e inmediata; el títere se transforma al llegar.
    if (record.promotion) world.retype(mover, record.promotion, false);
    tl.add(lead, base);
    times.start = lead;
    times.impact = lead + local.impact;
    times.arrive = lead + local.arrive;
    times.end = lead + base.duration;

    for (const t of sorted) hook(t, 'during');
    for (const t of sorted) hook(t, 'after');
    // El cierre espera también a que el rey termine de encajar el jaque (si no, al saltar se quedaría a medias).
    if (local.settle > 0) tl.at(lead + local.settle, () => undefined);

    // Cierre: siempre lo último (mismo instante final que todo lo demás → va detrás por orden de inserción).
    tl.at(tl.duration, (skipped) => this.finalize(record, target, mover, skipped));

    const handle = this.deps.scheduler.play(tl, this.reducedMotion ? 1.6 : 1);
    this.current = handle;
    this.focusOn(squareCenter(record.to), 2600);
    if (opts.instant) this.finishCurrent();
    return handle.finished;
  }

  // ── Jugada base ─────────────────────────────────────────────────────────────

  /** Monta la jugada base en `tl` (empieza en 0). Devuelve los instantes de impacto y llegada. */
  private buildBase(tl: Timeline, rec: MoveRecord, mover: Entity, victim: Entity | null, rook: Entity | null): { impact: number; arrive: number; settle: number } {
    const to = squareCenter(rec.to);
    const info = CHARACTERS[visualPiece(mover)];
    let arrive: number;
    let impact: number;
    /** Hasta cuándo dura lo que la jugada base deja en marcha (el rey encajando el jaque). */
    let settle = 0;

    if (rec.castle && rook && rec.rookMove) {
      tl.at(0, () => this.sfx('castle', rec.to));
      const kd = this.travel(tl, 0, mover, to.bx, to.by, 'stride', 250, { sound: false });
      const rt = squareCenter(rec.rookMove.to);
      const rd = this.travel(tl, 50, rook, rt.bx, rt.by, CHARACTERS.r.travel, 240, { sound: false });
      tl.at(50 + rd, () => this.deps.camera.shake(0.12));
      arrive = Math.max(kd, 50 + rd);
      impact = arrive;
    } else if (victim) {
      const r = info.attack === 'ranged' ? this.rangedCapture(tl, rec, mover, victim) : this.meleeCapture(tl, rec, mover, victim);
      impact = r.impact;
      arrive = r.arrive;
    } else {
      const dist = Math.hypot(to.bx - mover.bx, to.by - mover.by);
      arrive = this.travel(tl, 0, mover, to.bx, to.by, info.travel, travelDuration(dist));
      impact = arrive;
    }

    if (rec.promotion) {
      const promo = rec.promotion;
      tl.at(arrive, (skipped) => {
        this.deps.world.retype(mover, promo, true);
        if (skipped) return;
        mover.puppet.play('spawn', { blend: 0 });
        mover.puppet.flash(1, 260);
        const pal = this.side(mover.color);
        this.deps.fx.shockwave(rec.to, { color: this.theme.fx.lastMove, radius: 0.9, duration: 420 });
        this.deps.fx.sparkle(rec.to, pal.accent, 18);
        this.deps.fx.sparks(rec.to, this.theme.fx.lastMove, 16);
        this.deps.camera.punch(0.05, to.bx, to.by);
        this.sfx('promote', rec.to, 1);
      });
      tl.at(arrive + 420, () => undefined);
      // El cierre espera a que el recién coronado termine su aparición.
      settle = Math.max(settle, arrive + clipOf(compileRig(rigFor(promo)), 'spawn').duration + 40);
    }

    if (rec.isCheck || rec.isCheckmate) {
      tl.at(arrive + 20, (skipped) => {
        const king = this.findKing(rec.color === 'w' ? 'b' : 'w');
        this.sfx(rec.isCheckmate ? 'checkmate' : 'check', king?.square ?? undefined, 1);
        if (!king || skipped) return;
        king.puppet.flash(0.5, 200);
        king.puppet.play(rec.isCheckmate ? 'scared' : 'hit', rec.isCheckmate ? { loop: false, duration: 900 } : {});
        if (rec.isCheckmate) this.deps.camera.shake(0.35);
        this.focusOn({ bx: king.bx, by: king.by }, 2000);
      });
      // La jugada dura hasta que el rey termina de encajar el jaque: así, si se salta (el rival ya
      // movió), el cierre lo devuelve a su reposo en vez de dejarlo a medio golpe.
      // (Fuera de la jugada base, para no mover ctx.times.end de las coreografías.)
      const king = this.findKing(rec.color === 'w' ? 'b' : 'w');
      if (king) settle = Math.max(settle, arrive + 20 + (rec.isCheckmate ? 900 : clipOf(king.puppet.rig, 'hit').duration) + 40);
    }
    return { impact, arrive, settle };
  }

  /** Cuerpo a cuerpo: se acerca, ataca, la víctima muere y el atacante ocupa la casilla. */
  private meleeCapture(tl: Timeline, rec: MoveRecord, mover: Entity, victim: Entity): { impact: number; arrive: number } {
    const v = { bx: victim.bx, by: victim.by };
    const to = squareCenter(rec.to);
    const info = CHARACTERS[visualPiece(mover)];
    const d = Math.hypot(v.bx - mover.bx, v.by - mover.by);
    let px = mover.bx;
    let py = mover.by;
    let tA = 0;
    tl.at(0, (skipped) => {
      if (skipped) return;
      victim.puppet.play('scared', { blend: 80 });
      victim.facing = this.facingToward(victim.bx, mover.bx, victim.facing);
    });
    if (d > 0.8) {
      // Se planta AL LADO de la víctima (misma fila de pantalla), por el lado desde el que llega:
      // en tres cuartos, así se encaran de frente y no se tapan.
      const o = this.deps.world.orientation;
      const du = boardToScreenX(mover.bx, o) - boardToScreenX(v.bx, o);
      const side = Math.abs(du) > 0.05 ? Math.sign(du) : -defaultFacing(mover.color, o);
      px = v.bx + side * 0.62 * (o === 'w' ? 1 : -1);
      py = v.by;
      tA = this.travel(tl, 0, mover, px, py, info.travel, clamp(110 + 12 * d, 130, 190), { land: false });
    }
    const attack = clipOf(mover.puppet.rig, 'attack');
    const dur = attack.duration;
    const tH = tA + eventTime(attack, 'hit', 0.45) * dur;
    tl.at(tA, (skipped) => {
      mover.facing = this.facingToward(px, v.bx, mover.facing);
      if (skipped) return;
      mover.puppet.play('attack', { blend: 60 });
      this.sfx(attackSfx(visualPiece(mover)), rec.to);
    });
    tl.at(tH, (skipped) => this.impact(rec, mover, victim, skipped));
    this.fadeVictim(tl, tH, victim);
    const tE = tH + 110;
    const enter = Math.hypot(to.bx - px, to.by - py);
    const arrive = this.travel(tl, tE, mover, to.bx, to.by, info.travel, enter < 0.02 ? 0 : clamp(100 + 18 * enter, 120, 170), { sound: false, clip: false });
    return { impact: tH, arrive: Math.max(arrive, tE) };
  }

  /** A distancia: dispara desde su casilla, la víctima muere y después se desplaza. */
  private rangedCapture(tl: Timeline, rec: MoveRecord, mover: Entity, victim: Entity): { impact: number; arrive: number } {
    const v = { bx: victim.bx, by: victim.by };
    const to = squareCenter(rec.to);
    const info = CHARACTERS[visualPiece(mover)];
    const attack = clipOf(mover.puppet.rig, 'attack');
    const tH = eventTime(attack, 'hit', 0.42) * attack.duration;
    const heavy = visualPiece(mover) === 'r';
    tl.at(0, (skipped) => {
      mover.facing = this.facingToward(mover.bx, v.bx, mover.facing);
      if (skipped) return;
      victim.puppet.play('scared', { blend: 80 });
      victim.facing = this.facingToward(victim.bx, mover.bx, victim.facing);
      mover.puppet.play('attack', { blend: 60 });
      this.sfx(attackSfx(visualPiece(mover)), rec.from);
    });
    tl.at(tH, (skipped) => {
      if (!skipped) {
        const pal = this.side(mover.color);
        const muzzle = (): FxPoint => this.pointOf(mover, 'weapon');
        this.deps.fx.beam(muzzle, () => this.pointOf(victim, 'center'), {
          color: pal.accent,
          width: heavy ? 0.2 : 0.11,
          flicker: heavy ? 0.2 : 0.55,
          duration: heavy ? 200 : 170,
        });
        this.deps.fx.sparks(muzzle(), pal.accent, 8, { speed: [0.8, 2.4] });
        this.sfx(heavy ? 'impact-heavy' : 'beam', rec.from, 0.8);
      }
      this.impact(rec, mover, victim, skipped);
    });
    this.fadeVictim(tl, tH, victim);
    const dist = Math.hypot(to.bx - mover.bx, to.by - mover.by);
    const tM = tH + 120;
    const arrive = this.travel(tl, tM, mover, to.bx, to.by, info.travel, travelDuration(dist));
    return { impact: tH, arrive };
  }

  /** El golpe: destello, parón, muerte, partículas, cámara y sonido. */
  private impact(rec: MoveRecord, mover: Entity, victim: Entity, skipped: boolean): void {
    this.focusOn({ bx: victim.bx, by: victim.by }, 2200);
    if (skipped) return;
    const { fx, camera } = this.deps;
    const kills = CHARACTERS[visualPiece(mover)].kills;
    const at: FxPoint = { bx: victim.bx, by: victim.by, h: CHEST_H };
    const vp = this.side(victim.color);
    const mp = this.side(mover.color);
    victim.puppet.flash(1, 200);
    victim.puppet.hitStop(70);
    mover.puppet.hitStop(55);
    victim.puppet.play('die', { blend: 0, duration: 400 });
    fx.sparks(at, mp.accent, kills === 'zap' ? 22 : 14);
    fx.shards(at, [vp.body, vp.bodyDark, vp.accent], 14);
    fx.shockwave({ bx: victim.bx, by: victim.by, h: FEET_H }, { color: mp.accent, radius: 0.6, duration: 320 });
    fx.dust({ bx: victim.bx, by: victim.by, h: FEET_H }, vp.bodyDark, 5);
    const heavy = kills === 'blast' || kills === 'crush' || PIECE_VALUE[victim.type] >= 5;
    if (kills === 'blast') fx.shockwave(at, { color: this.theme.fx.lastMove, radius: 1.1, duration: 420, width: 0.12 });
    camera.shake(heavy ? 0.5 : 0.3);
    camera.punch(heavy ? 0.06 : 0.035, victim.bx, victim.by, 240);
    this.sfx(heavy ? 'impact-heavy' : 'impact-light', victim.square ?? rec.to, 0.9);
    this.sfx(deathSfx(victim.type), rec.capturedSquare ?? rec.to);
    if (rec.isEnPassant) this.sfx('en-passant', rec.to);
  }

  /** La víctima se desvanece tras el golpe (su clip 'die' ya hace el espectáculo). */
  private fadeVictim(tl: Timeline, tH: number, victim: Entity): void {
    tl.tween(tH + 170, 140, (k) => {
      victim.alpha = 1 - k;
      victim.shadow = 1 - k;
    });
  }

  /**
   * Desplaza una entidad hasta (bx, by) con el estilo de viaje dado, a partir de `t0`, durante `dur`
   * ms. Devuelve el instante de llegada.
   */
  private travel(
    tl: Timeline,
    t0: number,
    e: Entity,
    bx: number,
    by: number,
    style: TravelStyle,
    dur: number,
    o: { land?: boolean; sound?: boolean; clip?: boolean } = {},
  ): number {
    const land = o.land ?? true;
    const spec = TRAVEL[style];
    let fromX = e.bx;
    let fromY = e.by;
    let dist = 0;
    let arc = 0;
    const trail = { n: 0 };
    tl.tween(
      t0,
      dur,
      (k) => {
        const p = spec.ease(k);
        e.bx = k === 1 ? bx : lerp(fromX, bx, p);
        e.by = k === 1 ? by : lerp(fromY, by, p);
        // Arco (salto) y flotación (planeo), siempre de vuelta a 0 al final.
        const hover = spec.hover * Math.sin(Math.PI * Math.min(1, k * 1.25));
        e.lift = k === 1 ? 0 : arc * Math.sin(Math.PI * p) + (land ? hover : spec.hover);
        if (spec.trail && !this.skipping && k < 1 && dist > 0.02 && trail.n++ % 2 === 0) {
          this.deps.fx.trail({ bx: e.bx, by: e.by, h: FEET_H + e.lift + 0.35 }, this.side(e.color).glow, 0.16);
        }
      },
      linear,
      () => {
        fromX = e.bx;
        fromY = e.by;
        dist = Math.hypot(bx - fromX, by - fromY);
        arc = spec.arc * clamp(0.55 + dist * 0.25, 0.6, 1.2);
        if (dist < 0.02) return;
        e.facing = this.facingToward(fromX, bx, e.facing);
        if (o.clip !== false && !this.skipping) {
          // Marcha: un saltito por casilla; el resto, su ciclo a velocidad normal.
          const hops = Math.max(1, Math.round(dist));
          e.puppet.play('move', style === 'march' ? { duration: dur / hops, blend: 50 } : { blend: 60 });
          e.puppet.setMotion(140 * e.facing, 0);
        }
        if (o.sound !== false && !this.skipping) this.sfx(moveSfx(visualPiece(e)), e.square ?? undefined, 0.7);
      },
    );
    if (land) {
      tl.at(t0 + dur, (skipped) => {
        e.lift = 0;
        e.puppet.setMotion(0, 0);
        if (skipped || dist < 0.02) return;
        e.puppet.toBase(90);
        e.puppet.squash(spec.squash);
        this.deps.fx.dust({ bx, by, h: FEET_H }, this.side(e.color).bodyDark, style === 'roll' || style === 'leap' ? 7 : 4);
        if (style === 'leap' || style === 'roll') this.deps.camera.shake(0.12);
      });
    }
    return t0 + dur;
  }

  private finalize(rec: MoveRecord, target: ReturnType<typeof parseFenPlacement>, mover: Entity, skipped: boolean): void {
    const { world } = this.deps;
    world.sweepDying();
    for (const e of world.entities) {
      if (e.dragged) continue;
      world.settle(e);
      e.puppet.setMotion(0, 0);
    }
    if (rec.promotion) world.retype(mover, rec.promotion, true);
    // Todos a su clip de fondo. Al saltar, al momento (nadie se queda en 'hit', 'scared', 'cheer'…);
    // al terminar sin saltar, solo los que siguen en un clip en bucle o fijo en su último fotograma
    // (los clips sueltos ya vuelven solos al acabar). La excepción es el rey que recibe mate: se queda
    // tumbado (su 'die' termina en pose fija), y si se saltó la caída, se le deja ya en el suelo.
    const mated = rec.isCheckmate ? this.findKing(rec.color === 'w' ? 'b' : 'w') : undefined;
    for (const e of world.entities) {
      if (e.dragged) continue;
      const p = e.puppet;
      if (e === mated) {
        if (p.clipName !== 'die') {
          p.play('die', { blend: skipped ? 0 : 120, startAt: skipped ? 1 : 0 });
          this.sfx('die-k', e.square ?? undefined, 0.9);
        }
        continue;
      }
      if (skipped) p.toBase(0);
      else if (!p.inBase && (p.loop || p.hold)) p.toBase(160);
    }
    const issues = world.reconcile(target);
    if (issues.length > 0) console.warn(`[stage] tras ${rec.san} la arena no coincidía con fenAfter; corregido:`, issues);
  }

  // ── Eventos de clip (los reenvía la Stage desde world.onEvent) ─────────────────

  /**
   * Detalles enganchados a los eventos de los clips de cada personaje (además del polvo genérico de
   * 'step'/'land' que pone la Stage): fogonazo y humo del cañón de Bastión, polvo de la embestida de
   * Galope y el golpe del rey al desplomarse en el mate. Mudo mientras se salta.
   */
  clipEvent(e: Entity, name: string): void {
    if (this.skipping || this.deps.fx.muted || e.alpha < 0.3) return;
    const { fx, camera } = this.deps;
    const piece = visualPiece(e);
    const clip = e.puppet.clipName;
    const pal = this.side(e.color);
    if (piece === 'r' && name === 'fire') {
      // Fogonazo en la boca del cañón y una bocanada de humo que sube (ataque y salva de 'cheer').
      const muzzle = this.pointOf(e, 'weapon');
      fx.sparkle(muzzle, this.theme.fx.lastMove, clip === 'cheer' ? 6 : 9, { speed: [0.6, 2], life: [120, 240] });
      fx.sparks(muzzle, pal.accent, clip === 'cheer' ? 5 : 8, { speed: [1.2, 3] });
      fx.dust(muzzle, pal.bodyDark, clip === 'cheer' ? 4 : 6, { speed: [0.2, 0.7], life: [420, 700], gravity: -0.5 });
    } else if (piece === 'n' && name === 'step' && clip === 'attack') {
      // La embestida de Galope: patada al suelo que levanta polvo.
      fx.dust({ bx: e.bx, by: e.by, h: FEET_H }, pal.bodyDark, 8, { speed: [0.6, 1.7] });
    } else if (piece === 'k' && clip === 'die') {
      if (name === 'land') {
        // El rey da contra el suelo: sacudida y golpe seco.
        camera.shake(0.32);
        fx.shockwave({ bx: e.bx, by: e.by, h: FEET_H }, { color: pal.bodyDark, radius: 0.8, duration: 420 });
        this.sfx('impact-heavy', e.square ?? undefined, 0.7);
      } else if (name === 'step') {
        // Rodillas y corona al tocar el suelo.
        this.sfx('impact-light', e.square ?? undefined, 0.35);
      }
    }
  }

  // ── Ayudas ──────────────────────────────────────────────────────────────────

  private context(
    record: MoveRecord,
    tactic: TacticEvent,
    tactics: readonly TacticEvent[],
    timeline: Timeline,
    times: MoveTimes,
    mover: Entity,
    victim: Entity | null,
  ): ChoreoContext {
    const { world, fx, camera } = this.deps;
    return {
      record,
      tactic,
      tactics,
      world,
      timeline,
      fx,
      camera,
      times,
      mover,
      victim,
      reducedMotion: this.reducedMotion,
      theme: this.theme,
      entityAt: (sq) => world.at(sq),
      pointOf: (e, anchor) => this.pointOf(e, anchor),
      sideColor: (c) => this.side(c),
      sfx: (id, at, intensity) => this.sfx(id, at, intensity),
    };
  }

  /** Punto de efecto de un ancla de una entidad, ya con su posición, escala y orientación. */
  pointOf(e: Entity, anchor: string): FxPoint {
    const a = this.tmpA;
    e.puppet.anchor(anchor, a);
    const k = RIG_TO_SQ * e.scale;
    const du = a.x * k * e.facing;
    return { bx: e.bx + du * (this.deps.world.orientation === 'w' ? 1 : -1), by: e.by, h: FEET_H + e.lift - a.y * k };
  }

  private side(color: Color) {
    return this.theme.sides[color];
  }

  /** Hacia dónde mirar (en pantalla) para ir de `fromBx` a `toBx`; si no hay diferencia, se queda como estaba. */
  private facingToward(fromBx: number, toBx: number, current: 1 | -1): 1 | -1 {
    const o = this.deps.world.orientation;
    const du = boardToScreenX(toBx, o) - boardToScreenX(fromBx, o);
    if (Math.abs(du) < 0.05) return current;
    return du > 0 ? 1 : -1;
  }

  private findKing(color: Color): Entity | undefined {
    for (const e of this.deps.world.entities) if (e.square && e.type === 'k' && e.color === color) return e;
    return undefined;
  }

  private focusOn(p: { bx: number; by: number }, ms: number): void {
    this.focus = { bx: p.bx, by: p.by, until: this.clock + ms };
  }

  /** Sonido con paneo por columna; mudo mientras se salta. */
  sfx(id: SfxId, at?: Square, intensity = 0.8): void {
    if (this.skipping || this.deps.fx.muted) return;
    let pan = 0;
    if (at) pan = clamp((boardToScreenX(squareCenter(at).bx, this.deps.world.orientation) - 4) / 4, -1, 1) * 0.6;
    try {
      this.audio.play(id, { intensity, pan });
    } catch (err) {
      console.error('[stage] audio.play falló', err);
    }
  }
}
