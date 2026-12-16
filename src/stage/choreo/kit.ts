/**
 * KIT DE COREOGRAFÍAS: ayudas de alto nivel sobre ChoreoContext para lo que se repite en las 50
 * tácticas, y la POLÍTICA de carteles, sonido e intensidad (centralizada aquí para que el juego no
 * sea un circo). Úsalo desde `during`/`after`; todo se programa en ctx.timeline (nada de setTimeout),
 * así que «saltar al final» lo deja limpio y los personajes vuelven a su reposo.
 *
 * ── Política (léela antes de escribir una coreografía) ──────────────────────────────────────────
 *  · Por jugada, como mucho UN cartel grande: el de la táctica PRINCIPAL (la de mayor intensidad,
 *    ctx.tactics[0]) y solo si su intensidad es ≥ 3. Texto: TACTIC_INFO[id].banner.
 *  · Por jugada, como mucho UN sonido de táctica (TACTIC_CATEGORY_SFX, o 'tactic-epic' en las de
 *    intensidad 5), también de la principal. Si coincide con el que ya pone la jugada base (jaque,
 *    jaque mate), no se repite.
 *  · Como mucho DOS etiquetas pequeñas por jugada (las secundarias y las de intensidad 1–2), sin
 *    excepciones: kit.label es la única vía y corta al llegar al máximo.
 *  · Tiempo AÑADIDO a la jugada (preámbulo + cola tras ctx.times.end), según CHOREO_BUDGET:
 *      1–2 → adorno sutil ≤ 350 ms, sin preámbulo ni cartel (como mucho una etiqueta);
 *      3   → ≤ 600 ms;   4 → ≤ 900 ms con golpe de cámara;   5 → espectáculo (≤ 1,4 s);
 *      mates → la única cinemática larga (≤ 2,5 s).
 *    `deadline(ctx)` da el último instante permitido y todas las ayudas recortan sus duraciones a él.
 *  · Todo es visual y saltable: la partida nunca espera. Con reducedMotion: sin cámara, la mitad
 *    de partículas y efectos más sobrios (las ayudas ya lo hacen solas).
 *  · Colores: solo de la paleta (tones(ctx)); nunca escribas un color suelto.
 *
 * ── Ejemplo (coreografía propia de una táctica, en su archivo de grupo) ─────────────────────────
 *
 *   import { defineChoreography } from '../play/choreography';
 *   import * as kit from './kit';
 *
 *   defineChoreography('tenedor', {
 *     during(ctx) {
 *       const t = kit.tones(ctx);
 *       kit.lines(ctx, { style: 'beam', color: t.side, stagger: 90 });      // arma → cada objetivo
 *       kit.reticles(ctx, ctx.tactic.targets, { color: t.danger });         // miras escalonadas
 *       kit.react(ctx, ctx.tactic.targets, 'scared', { ms: 450 });          // los objetivos tiemblan
 *       kit.react(ctx, ctx.mover, 'cheer', { at: ctx.times.arrive + 200 }); // el atacante lo celebra
 *       kit.announce(ctx);                                                  // cartel/etiqueta + sonido según la política
 *       kit.punch(ctx, ctx.tactic.actor);                                   // solo si su intensidad lo permite
 *     },
 *   });
 *
 *   // Algo a medida: kit.at() programa un adorno (no se ejecuta si se está saltando).
 *   kit.at(ctx, ctx.times.impact, () => ctx.fx.sparks(ctx.record.to, kit.tones(ctx).epic, kit.count(ctx, 12)));
 */
import type { ClipName } from '../../shared/characters';
import { TACTIC_CATEGORY_SFX, type SfxId } from '../../shared/sfx';
import { TACTIC_INFO, type TacticCategory, type TacticEvent, type TacticLine } from '../../shared/tactics';
import { PIECE_VALUE, type Color, type Square } from '../../shared/types';
import { fileOf, rankOf, squareCenter } from '../board/geometry';
import { FEET_H } from '../board/view';
import type { BannerTone, FxPoint, FxTarget } from '../fx/layer';
import { budgetFor, type ChoreoBudget, type ChoreoContext } from '../play/choreography';
import type { Entity } from '../play/world';

// ── Estado por jugada (para la política) ────────────────────────────────────────

interface MoveState {
  banner: boolean;
  sound: boolean;
  labels: number;
  camera: boolean;
}

/** Etiquetas pequeñas como máximo por jugada. */
export const MAX_LABELS = 2;

// La línea de tiempo es única por jugada: sirve de clave (y se libera con ella).
const moveStates = new WeakMap<object, MoveState>();
function stateOf(ctx: ChoreoContext): MoveState {
  let s = moveStates.get(ctx.timeline);
  if (!s) {
    s = { banner: false, sound: false, labels: 0, camera: false };
    moveStates.set(ctx.timeline, s);
  }
  return s;
}

// ── Política e instantes ────────────────────────────────────────────────────────

/** ¿Es la táctica principal de la jugada (la de mayor intensidad)? Solo ella lleva cartel y sonido. */
export function isMain(ctx: ChoreoContext): boolean {
  return ctx.tactics.length === 0 || ctx.tactics[0] === ctx.tactic;
}

export function category(ctx: ChoreoContext): TacticCategory {
  return TACTIC_INFO[ctx.tactic.id].category;
}

/** Presupuesto de ESTA táctica (según la intensidad del evento). */
export function budget(ctx: ChoreoContext): ChoreoBudget {
  return budgetFor(ctx.tactic);
}

/** Último instante (ms de la línea de tiempo) que puede ocupar esta táctica. */
export function deadline(ctx: ChoreoContext): number {
  return ctx.times.end + Math.max(0, budget(ctx).extra - ctx.times.start);
}

/** Recorta una duración para que `at + ms` no pase de deadline(ctx) (mínimo `min`). */
export function fit(ctx: ChoreoContext, at: number, ms: number, min = 0): number {
  return Math.max(min, Math.min(ms, deadline(ctx) - at));
}

/** Programa un adorno en `ms`: no se ejecuta mientras se salta la jugada al final. */
export function at(ctx: ChoreoContext, ms: number, fn: () => void): void {
  ctx.timeline.at(Math.max(0, ms), (skipped) => {
    if (!skipped) fn();
  });
}

/** Cuántas partículas: la mitad con movimiento reducido. */
export function count(ctx: ChoreoContext, n: number): number {
  return ctx.reducedMotion ? Math.max(1, Math.ceil(n / 2)) : n;
}

// ── Tono ────────────────────────────────────────────────────────────────────────

export interface Tones {
  /** Neón del bando que ejecuta la táctica. */
  side: string;
  sideGlow: string;
  /** Neón del bando rival. */
  foe: string;
  /** Dorado épico del tema (último movimiento). */
  epic: string;
  /** Rojo de peligro (jaque). */
  danger: string;
  /** Violeta frío (premovimiento): cadenas, tablas, cosas «técnicas». */
  cool: string;
  /** Color de pistas del tema. */
  hint: string;
  /** Polvo/sombra del bando que ejecuta. */
  sideDark: string;
  /** Lo que corresponde a ESTA táctica: dorado si es de intensidad 5, si no el neón del bando. */
  main: string;
}

export function sideOf(ctx: ChoreoContext): Color {
  return ctx.tactic.by;
}

export function foeOf(ctx: ChoreoContext): Color {
  return ctx.tactic.by === 'w' ? 'b' : 'w';
}

export function tones(ctx: ChoreoContext): Tones {
  const own = ctx.sideColor(sideOf(ctx));
  const foe = ctx.sideColor(foeOf(ctx));
  const fx = ctx.theme.fx;
  return {
    side: own.accent,
    sideGlow: own.glow,
    foe: foe.accent,
    epic: fx.lastMove,
    danger: fx.check,
    cool: fx.premove,
    hint: fx.hint,
    sideDark: own.bodyDark,
    main: ctx.tactic.intensity >= 5 ? fx.lastMove : own.accent,
  };
}

const CATEGORY_TONE: Record<TacticCategory, BannerTone> = {
  especial: 'cyan',
  jaque: 'red',
  mate: 'gold',
  ataque: 'magenta',
  linea: 'violet',
  material: 'lime',
  peon: 'lime',
  final: 'violet',
  estilo: 'cyan',
};

/** Tono del cartel (DOM, tokens.css): dorado para lo épico, si no el de la categoría. */
export function bannerTone(ctx: ChoreoContext): BannerTone {
  return ctx.tactic.intensity >= 5 ? 'gold' : CATEGORY_TONE[category(ctx)];
}

// ── Entidades ───────────────────────────────────────────────────────────────────

export type Who = Square | Entity | null | undefined;

function isEntity(x: Square | Entity): x is Entity {
  return typeof x === 'object';
}

/** Entidades vivas (con casilla) de una lista de casillas/entidades, sin repetir. */
export function entities(ctx: ChoreoContext, who: Who | readonly Who[]): Entity[] {
  const list: readonly Who[] = Array.isArray(who) ? (who as readonly Who[]) : [who as Who];
  const out: Entity[] = [];
  for (const w of list) {
    if (!w) continue;
    const e = isEntity(w) ? w : ctx.entityAt(w);
    if (e && e.square && !e.dying && !out.includes(e)) out.push(e);
  }
  return out;
}

export function kingOf(ctx: ChoreoContext, color: Color): Entity | undefined {
  for (const e of ctx.world.entities) if (e.square && e.type === 'k' && e.color === color) return e;
  return undefined;
}

/** Entidades vivas de un bando, de más cerca a más lejos de `near` (por defecto, su rey). */
export function sideEntities(ctx: ChoreoContext, color: Color, o: { near?: Square; max?: number; except?: readonly Entity[] } = {}): Entity[] {
  const near = o.near ? squareCenter(o.near) : (() => {
    const k = kingOf(ctx, color);
    return k ? { bx: k.bx, by: k.by } : { bx: 4, by: 4 };
  })();
  const list = ctx.world.entities.filter((e) => e.square && !e.dying && e.color === color && !(o.except ?? []).includes(e));
  list.sort((a, b) => Math.hypot(a.bx - near.bx, a.by - near.by) - Math.hypot(b.bx - near.bx, b.by - near.by));
  return list.slice(0, o.max ?? 6);
}

/** Punto de efecto de una casilla: el ancla de quien esté en ella o, si está vacía, la propia casilla. */
export function point(ctx: ChoreoContext, sq: Square, anchor: 'weapon' | 'center' | 'top' = 'center'): FxTarget {
  const e = ctx.entityAt(sq);
  if (!e) return sq;
  return (): FxPoint => ctx.pointOf(e, anchor);
}

/** Punto en el suelo de una casilla (para ondas y polvo). */
export function ground(sq: Square): FxPoint {
  const c = squareCenter(sq);
  return { bx: c.bx, by: c.by, h: FEET_H };
}

// ── Reacciones de personajes ────────────────────────────────────────────────────

export interface ReactOptions {
  /** Instante de inicio (por defecto, ctx.times.arrive). */
  at?: number;
  /** Cuánto dura la reacción antes de volver al reposo (se recorta al presupuesto). Por defecto 500. */
  ms?: number;
  /** Retraso extra entre un personaje y el siguiente. Por defecto 60. */
  stagger?: number;
  /** ms de mezcla de entrada. Por defecto 90. */
  blend?: number;
}

/**
 * Pone a unos personajes en un clip ('scared', 'pinned', 'cheer', 'sad', 'cast', 'hit'…) durante
 * `ms` y los devuelve a su reposo. Si se salta la jugada, no se reproduce nada y vuelven al reposo
 * al momento. Si otra cosa les cambió el clip mientras tanto (p. ej. la jugada base), no se pisa.
 * Devuelve las entidades afectadas.
 *
 *   kit.react(ctx, ctx.tactic.targets, 'scared', { ms: 450 });
 *   kit.react(ctx, ctx.tactic.through, 'pinned', { at: ctx.times.arrive + 120, ms: 600 });
 */
export function react(ctx: ChoreoContext, who: Who | readonly Who[], clip: ClipName, o: ReactOptions = {}): Entity[] {
  const list = entities(ctx, who).filter((e) => e !== ctx.victim);
  const t0 = o.at ?? ctx.times.arrive;
  const stagger = o.stagger ?? 60;
  list.forEach((e, i) => {
    const start = t0 + i * stagger;
    const ms = fit(ctx, start, o.ms ?? 500, 0);
    if (ms < 80) return;
    const puppet = (): Entity['puppet'] => e.puppet;
    let mine = false;
    ctx.timeline.at(start, (skipped) => {
      if (skipped || !e.square || e.dying) return;
      puppet().play(clip, { blend: o.blend ?? 90, loop: true });
      mine = true;
    });
    ctx.timeline.at(start + ms, (skipped) => {
      if (!mine) return;
      mine = false;
      // Solo devuelve al reposo si nadie le ha cambiado el clip mientras tanto.
      if (puppet().clipName === clip) puppet().toBase(skipped ? 0 : 160);
    });
  });
  return list;
}

/** Atajos con nombre. */
export const scare = (ctx: ChoreoContext, who: Who | readonly Who[], o?: ReactOptions): Entity[] => react(ctx, who, 'scared', o);
export const pin = (ctx: ChoreoContext, who: Who | readonly Who[], o?: ReactOptions): Entity[] => react(ctx, who, 'pinned', o);
export const cheer = (ctx: ChoreoContext, who: Who | readonly Who[], o?: ReactOptions): Entity[] => react(ctx, who, 'cheer', o);
export const sadden = (ctx: ChoreoContext, who: Who | readonly Who[], o?: ReactOptions): Entity[] => react(ctx, who, 'sad', o);
/** 'cast': el personaje apunta/canaliza (tácticas de línea). */
export const channel = (ctx: ChoreoContext, who: Who | readonly Who[], o?: ReactOptions): Entity[] => react(ctx, who, 'cast', o);

/**
 * Reacción de un bando entero (los `max` más cercanos a `near`), escalonada por distancia.
 *   kit.reactSide(ctx, kit.sideOf(ctx), 'cheer', { near: ctx.record.to, max: 5 });
 */
export function reactSide(
  ctx: ChoreoContext,
  color: Color,
  clip: ClipName,
  o: ReactOptions & { near?: Square; max?: number; except?: readonly Entity[] } = {},
): Entity[] {
  const list = sideEntities(ctx, color, { near: o.near, max: o.max ?? 6, except: o.except });
  return react(ctx, list, clip, { stagger: 70, ...o });
}

// ── Líneas geométricas de un TacticEvent ───────────────────────────────────────

export type LineStyle = 'beam' | 'chain' | 'scan';

export interface TacticPath {
  /** Casillas en orden: origen, piezas intermedias de la línea, destino. */
  squares: Square[];
  /** Puntos de efecto equivalentes (el origen, en el arma de quien esté allí). */
  points: FxTarget[];
}

/** ¿Está `s` estrictamente entre `a` y `b` en una misma fila, columna o diagonal? */
function between(a: Square, b: Square, s: Square): boolean {
  const ax = fileOf(a), ay = rankOf(a), bx = fileOf(b), by = rankOf(b), sx = fileOf(s), sy = rankOf(s);
  const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
  const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  if (!(ax === bx || ay === by || Math.abs(bx - ax) === Math.abs(by - ay))) return false;
  for (let i = 1; i < n; i++) if (ax + dx * i === sx && ay + dy * i === sy) return true;
  return false;
}

/**
 * Los tramos que dibujar para la táctica: sus `lines` o, si no trae, del actor a cada objetivo.
 * Cada tramo pasa por las piezas intermedias del evento (through, objetivos, compañera) que caigan
 * sobre él, en orden. El origen apunta al ARMA de quien esté en él; el resto, a su centro.
 */
export function paths(ctx: ChoreoContext, tactic: TacticEvent = ctx.tactic): TacticPath[] {
  const segs: TacticLine[] = tactic.lines?.length
    ? tactic.lines
    : tactic.actor
      ? tactic.targets.map((to) => ({ from: tactic.actor!, to }))
      : [];
  const extras: Square[] = [...(tactic.through ?? []), ...tactic.targets, ...(tactic.partner ? [tactic.partner] : [])];
  const out: TacticPath[] = [];
  for (const seg of segs) {
    if (seg.from === seg.to) continue;
    const mids = [...new Set(extras.filter((s) => between(seg.from, seg.to, s)))].sort(
      (p, q) => Math.hypot(fileOf(p) - fileOf(seg.from), rankOf(p) - rankOf(seg.from)) - Math.hypot(fileOf(q) - fileOf(seg.from), rankOf(q) - rankOf(seg.from)),
    );
    const squares = [seg.from, ...mids, seg.to];
    out.push({ squares, points: squares.map((sq, i) => point(ctx, sq, i === 0 ? 'weapon' : 'center')) });
  }
  return out;
}

export interface LinesOptions {
  style?: LineStyle;
  at?: number;
  /** Retraso entre tramos. Por defecto 80. */
  stagger?: number;
  color?: string;
  /** Duración de cada efecto. Por defecto: rayo 360, cadena 800, escáner 650. */
  duration?: number;
  /** Grosor del rayo (casillas). */
  width?: number;
  /** Tramos a dibujar (por defecto, paths(ctx)). */
  paths?: TacticPath[];
}

/**
 * Dibuja las líneas de la táctica con rayo, cadena o escáner, del arma del actor al objetivo
 * pasando por las piezas intermedias. Devuelve los tramos dibujados.
 *   kit.lines(ctx, { style: 'chain', color: kit.tones(ctx).cool });
 */
export function lines(ctx: ChoreoContext, o: LinesOptions = {}): TacticPath[] {
  const list = o.paths ?? paths(ctx);
  const style = o.style ?? 'beam';
  const t0 = o.at ?? ctx.times.arrive;
  const color = o.color ?? tones(ctx).main;
  list.forEach((p, i) => {
    at(ctx, t0 + i * (o.stagger ?? 80), () => {
      const first = p.points[0];
      const last = p.points[p.points.length - 1];
      if (style === 'beam') {
        ctx.fx.beam(first, last, { color, width: o.width ?? 0.1, flicker: ctx.reducedMotion ? 0.1 : 0.4, duration: o.duration ?? 360 });
      } else if (style === 'chain') {
        ctx.fx.chain(p.points, { color, duration: o.duration ?? 800, density: 5 });
      } else {
        const a = p.squares[0];
        const b = p.squares[p.squares.length - 1];
        const len = Math.hypot(fileOf(a) - fileOf(b), rankOf(a) - rankOf(b)) + 0.4;
        ctx.fx.scan(first, last, { color, length: len, spread: 16, duration: o.duration ?? 650 });
      }
    });
  });
  return list;
}

// ── Miras, pulsos, etiquetas ────────────────────────────────────────────────────

/** Miras escalonadas sobre varias casillas (de más a menos valiosa, como vienen en targets). */
export function reticles(
  ctx: ChoreoContext,
  squares: readonly (Square | null | undefined)[],
  o: { at?: number; stagger?: number; color?: string; size?: number; duration?: number } = {},
): void {
  const t0 = o.at ?? ctx.times.arrive;
  squares.forEach((sq, i) => {
    if (!sq) return;
    at(ctx, t0 + i * (o.stagger ?? 90), () => ctx.fx.reticle(point(ctx, sq), { color: o.color ?? tones(ctx).danger, size: o.size ?? 0.42, duration: o.duration ?? 700 }));
  });
}

/** Pulso en el suelo de una casilla (onda) y destello del personaje que haya en ella. */
export function pulse(ctx: ChoreoContext, sq: Square | undefined, o: { at?: number; color?: string; radius?: number; flash?: number } = {}): void {
  if (!sq) return;
  at(ctx, o.at ?? ctx.times.arrive, () => {
    ctx.fx.shockwave(ground(sq), { color: o.color ?? tones(ctx).main, radius: o.radius ?? 0.6, duration: 420 });
    const e = ctx.entityAt(sq);
    if (e && (o.flash ?? 0.4) > 0) e.puppet.flash(o.flash ?? 0.4, 180);
  });
}

/** Chispas o puntos de luz en una casilla (cantidad ya ajustada a reducedMotion). */
export function burst(ctx: ChoreoContext, sq: Square | undefined, o: { at?: number; color?: string; n?: number; kind?: 'sparks' | 'sparkle' } = {}): void {
  if (!sq) return;
  at(ctx, o.at ?? ctx.times.arrive, () => {
    const color = o.color ?? tones(ctx).main;
    const n = count(ctx, o.n ?? 10);
    if (o.kind === 'sparks') ctx.fx.sparks(point(ctx, sq), color, n);
    else ctx.fx.sparkle(point(ctx, sq), color, n);
  });
}

/**
 * Etiqueta pequeña flotante sobre una casilla («+3», «CAMBIO»). Como mucho MAX_LABELS por jugada,
 * sin excepciones (devuelve false si ya no cabía). Si sobre la cabeza no cabe dentro del lienzo
 * (fila superior de la pantalla), se dibuja por debajo de la pieza (fx/draw.ts).
 */
export function label(
  ctx: ChoreoContext,
  sq: Square | undefined,
  text: string,
  o: { at?: number; color?: string; size?: number; follow?: boolean } = {},
): boolean {
  if (!sq) return false;
  const st = stateOf(ctx);
  if (st.labels >= MAX_LABELS) return false;
  const n = st.labels++;
  const e = o.follow === false ? undefined : ctx.entityAt(sq);
  const lift = 0.12 + n * 0.3;
  const c = squareCenter(sq);
  const where: FxTarget = e
    ? (): FxPoint => {
        const p = ctx.pointOf(e, 'top');
        return { bx: p.bx, by: p.by, h: p.h + lift };
      }
    : { ...c, h: 0.9 + lift };
  // Alternativa por debajo: bajo los pies (la segunda etiqueta, un poco más abajo).
  const below: FxTarget = e
    ? (): FxPoint => ({ bx: e.bx, by: e.by, h: FEET_H - 0.08 - n * 0.3 })
    : { ...c, h: FEET_H - 0.08 - n * 0.3 };
  at(ctx, (o.at ?? ctx.times.arrive) + n * 120, () =>
    ctx.fx.floatText(where, text, { color: o.color ?? tones(ctx).main, size: o.size ?? 0.26, duration: 900, below, label: true }),
  );
  return true;
}

// ── Cartel y sonido (la política) ───────────────────────────────────────────────

/** Duración del cartel según la intensidad (los mates, algo más). */
function bannerHold(ctx: ChoreoContext): number {
  if (category(ctx) === 'mate') return 1300;
  return [0, 500, 500, 650, 800, 950][ctx.tactic.intensity] ?? 800;
}

/** Sonido de táctica que tocaría (null si la jugada base ya suena igual). */
export function tacticSfx(ctx: ChoreoContext): SfxId | null {
  const id: SfxId = ctx.tactic.intensity >= 5 ? 'tactic-epic' : TACTIC_CATEGORY_SFX[category(ctx)];
  if (id === 'check' && (ctx.record.isCheck || ctx.record.isCheckmate)) return null;
  if (id === 'checkmate' && ctx.record.isCheckmate) return null;
  return id;
}

export interface AnnounceOptions {
  at?: number;
  /** Texto del cartel (por defecto TACTIC_INFO[id].banner). */
  text?: string;
  /** Línea pequeña bajo el cartel. */
  sub?: string;
  tone?: BannerTone;
  /** Texto de la etiqueta pequeña cuando no toca cartel (por defecto, el del cartel). */
  label?: string;
  /** Sonido a usar en vez del de la categoría; false = sin sonido. */
  sound?: SfxId | false;
  /** Dónde va la etiqueta pequeña (por defecto, el actor o la casilla de llegada). */
  where?: Square;
}

/** Casillas de los protagonistas de la jugada y de sus tácticas (el cartel no debe taparlas). */
export function protagonists(ctx: ChoreoContext): Square[] {
  const out = new Set<Square>([ctx.record.to]);
  if (ctx.record.capturedSquare) out.add(ctx.record.capturedSquare);
  if (ctx.record.rookMove) out.add(ctx.record.rookMove.to);
  for (const ev of ctx.tactics.length ? ctx.tactics : [ctx.tactic]) {
    if (ev.actor) out.add(ev.actor);
    if (ev.partner) out.add(ev.partner);
    for (const s of ev.targets) out.add(s);
    for (const s of ev.through ?? []) out.add(s);
  }
  // Solo las ocupadas (una casilla vacía no tapa a nadie), salvo la de llegada.
  return [...out].filter((s) => s === ctx.record.to || !!ctx.entityAt(s));
}

/**
 * Anuncia la táctica según la política: si es la principal y su intensidad lo permite, cartel
 * grande; si no, como mucho una etiqueta pequeña. El sonido de táctica, solo la principal.
 * Devuelve qué ha puesto.
 */
export function announce(ctx: ChoreoContext, o: AnnounceOptions = {}): 'banner' | 'label' | 'none' {
  const st = stateOf(ctx);
  const t = o.at ?? ctx.times.arrive;
  const info = TACTIC_INFO[ctx.tactic.id];
  const main = isMain(ctx);
  if (main && !st.sound && o.sound !== false) {
    const id = o.sound ?? tacticSfx(ctx);
    st.sound = true;
    if (id) {
      const sq = ctx.tactic.actor ?? ctx.record.to;
      const intensity = 0.5 + ctx.tactic.intensity * 0.1;
      at(ctx, t, () => ctx.sfx(id, sq, intensity));
    }
  }
  if (main && !st.banner && budget(ctx).banner) {
    st.banner = true;
    const text = o.text ?? info.banner;
    const tone = o.tone ?? bannerTone(ctx);
    const hold = bannerHold(ctx);
    const avoid = protagonists(ctx);
    at(ctx, t, () => ctx.fx.banner(text, { tone, sub: o.sub, duration: hold, avoid }));
    return 'banner';
  }
  const where = o.where ?? ctx.tactic.actor ?? ctx.record.to;
  return label(ctx, where, o.label ?? info.banner, { at: t }) ? 'label' : 'none';
}

// ── Cámara ──────────────────────────────────────────────────────────────────────

/**
 * Golpe de cámara (zoom breve + sacudida) hacia una casilla. Solo si el presupuesto de la táctica
 * lo permite, sin movimiento reducido y una vez por jugada (salvo `force`).
 */
export function punch(ctx: ChoreoContext, sq: Square | undefined, o: { at?: number; amount?: number; shake?: number; force?: boolean } = {}): boolean {
  const st = stateOf(ctx);
  if (ctx.reducedMotion || (!o.force && (!budget(ctx).camera || st.camera))) return false;
  st.camera = true;
  const c = squareCenter(sq ?? ctx.record.to);
  const amount = o.amount ?? (ctx.tactic.intensity >= 5 ? 0.07 : 0.045);
  const shake = o.shake ?? (ctx.tactic.intensity >= 5 ? 0.4 : 0.22);
  at(ctx, o.at ?? ctx.times.arrive, () => {
    ctx.camera.punch(amount, c.bx, c.by, 320);
    if (shake > 0) ctx.camera.shake(shake);
  });
  return true;
}

// ── Utilidades varias ───────────────────────────────────────────────────────────

/** Material ganado con la captura de la jugada (valor de lo capturado), o 0. */
export function capturedValue(ctx: ChoreoContext): number {
  return ctx.record.captured ? PIECE_VALUE[ctx.record.captured] : 0;
}

/** Casilla de coronación de un peón del bando `color` en la columna de `sq`. */
export function promotionSquare(sq: Square, color: Color): Square {
  return `${sq[0]}${color === 'w' ? '8' : '1'}` as Square;
}
