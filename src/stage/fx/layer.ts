/**
 * Capa de efectos de la arena: PRIMITIVAS REUTILIZABLES para las coreografías (rayo, cadena, mira,
 * cono de escaneo, onda de choque, texto flotante, cartel) y emisores de partículas.
 * Lógica pura: guarda el estado y lo avanza; lo pinta `fx/draw.ts` (el cartel lo pinta la Stage en DOM).
 *
 * Dónde se colocan (FxTarget):
 *   'e4'                       una casilla (a la altura del pecho de un personaje);
 *   { bx, by, h }              un punto de efecto (tablero + altura en casillas, ver board/view.ts);
 *   () => FxPoint              un punto que se mueve (p. ej. la punta del arma de un personaje).
 * Colores: cadenas CSS sacadas del tema (src/shared/themes.ts); sin color se usa el de pistas del tema.
 * Con `muted = true` (se está saltando una animación al final) nada de esto emite ni crea efectos.
 */
import type { Square } from '../../shared/types';
import { BOARD_THEMES, type BoardTheme } from '../../shared/themes';
import { squareCenter } from '../board/geometry';
import { FEET_H } from '../board/view';
import { Particles, PKind, type EmitOptions } from './particles';

export interface FxPoint {
  bx: number;
  by: number;
  /** Altura en casillas sobre el centro de la casilla (hacia arriba en pantalla). */
  h: number;
}

export type FxTarget = Square | FxPoint | (() => FxPoint);

/** Altura a la que apunta un efecto dirigido a una casilla: el pecho de un personaje. */
export const CHEST_H = 0.12;

export function resolveTarget(t: FxTarget, out: FxPoint): FxPoint {
  if (typeof t === 'string') {
    const c = squareCenter(t);
    out.bx = c.bx;
    out.by = c.by;
    out.h = CHEST_H;
  } else if (typeof t === 'function') {
    const p = t();
    out.bx = p.bx;
    out.by = p.by;
    out.h = p.h;
  } else {
    out.bx = t.bx;
    out.by = t.by;
    out.h = t.h;
  }
  return out;
}

interface FxBase {
  age: number;
  duration: number;
  /** ms antes de empezar a verse. */
  delay: number;
}

export interface BeamFx extends FxBase {
  kind: 'beam';
  from: FxTarget;
  to: FxTarget;
  color: string;
  /** Grosor en casillas. */
  width: number;
  /** 0–1: cuánto parpadea. */
  flicker: number;
}
export interface ChainFx extends FxBase {
  kind: 'chain';
  points: FxTarget[];
  color: string;
  /** Eslabones por casilla. */
  density: number;
}
export interface ReticleFx extends FxBase {
  kind: 'reticle';
  at: FxTarget;
  color: string;
  /** Radio final en casillas. */
  size: number;
}
export interface ScanFx extends FxBase {
  kind: 'scan';
  from: FxTarget;
  toward: FxTarget;
  color: string;
  /** Abertura en grados y alcance en casillas. */
  spread: number;
  length: number;
}
export interface ShockFx extends FxBase {
  kind: 'shock';
  at: FxTarget;
  color: string;
  radius: number;
  width: number;
}
export interface TextFx extends FxBase {
  kind: 'text';
  at: FxTarget;
  text: string;
  color: string;
  /** Alto de letra en casillas. */
  size: number;
  /**
   * Dónde ponerlo si encima de `at` no cabe dentro del lienzo (fila superior de la pantalla): un
   * punto por DEBAJO (p. ej. los pies del personaje). Sin él, solo se baja lo justo para que quepa.
   */
  below?: FxTarget;
  /** Es una etiqueta de táctica (kit.label): la cuentan las páginas de prueba para la política. */
  label?: boolean;
}
/** Trazo fino de neón entre dos puntos, SIN los destellos de los extremos del rayo (figuras compuestas). */
export interface LineFx extends FxBase {
  kind: 'line';
  from: FxTarget;
  to: FxTarget;
  color: string;
  /** Grosor en casillas. */
  width: number;
}
/** Formas de neón dibujadas por trazado (nada de glifos de texto: en Android saldrían como emoji o cuadrados). */
export type NeonShape = 'crown' | 'heart' | 'lock';
export interface ShapeFx extends FxBase {
  kind: 'shape';
  at: FxTarget;
  shape: NeonShape;
  color: string;
  /** Alto de la forma en casillas. */
  size: number;
  /** Casillas que sube mientras dura (como el texto flotante). */
  rise: number;
  /** Inclinación en radianes. */
  tilt: number;
  /** ¿Relleno translúcido además del contorno? */
  fill: boolean;
}
export type Effect = BeamFx | ChainFx | ReticleFx | ScanFx | ShockFx | TextFx | LineFx | ShapeFx;

export type BannerTone = 'gold' | 'cyan' | 'magenta' | 'red' | 'lime' | 'violet';
export interface BannerOptions {
  /** Color (token de tokens.css). Por defecto 'gold'. */
  tone?: BannerTone;
  /** Línea pequeña bajo el titular. */
  sub?: string;
  /** ms que se queda en pantalla (sin contar entrada y salida). Por defecto 900. */
  duration?: number;
  /**
   * Casillas de los protagonistas (quien ejecuta, objetivos…): el cartel se coloca donde no los
   * tape (sobre la banda de decorado de arriba si cabe; si no, en la franja del tablero más alejada).
   * Sin ellas, sobre la banda de arriba o, si no cabe, centrado.
   */
  avoid?: readonly Square[];
}

interface Common {
  color?: string;
  duration?: number;
  delay?: number;
}

export class FxLayer {
  readonly particles = new Particles();
  readonly effects: Effect[] = [];
  /** true mientras se salta una animación: no se emite nada. */
  muted = false;
  /** Calidad baja: la mitad de partículas. */
  lowQuality = false;
  /** Tema actual (colores por defecto). */
  theme: BoardTheme = BOARD_THEMES.neon;
  /** Lo conecta la Stage para pintar el cartel en DOM. */
  onBanner: ((text: string, opts: BannerOptions) => void) | null = null;

  private readonly tmp: FxPoint = { bx: 0, by: 0, h: 0 };

  get busy(): boolean {
    return this.particles.count > 0 || this.effects.length > 0;
  }

  update(dtMs: number): void {
    this.particles.update(dtMs);
    const list = this.effects;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const fx = list[i];
      fx.age += dtMs;
      if (fx.age < fx.delay + fx.duration) list[w++] = fx;
    }
    list.length = w;
  }

  clear(): void {
    this.particles.clear();
    this.effects.length = 0;
  }

  private add<T extends Effect>(fx: T): T {
    if (!this.muted) this.effects.push(fx);
    return fx;
  }

  private n(count: number): number {
    return this.lowQuality ? Math.ceil(count / 2) : count;
  }

  // ── Primitivas ────────────────────────────────────────────────────────────

  /** Rayo / haz entre dos puntos. */
  beam(from: FxTarget, to: FxTarget, o: Common & { width?: number; flicker?: number } = {}): BeamFx {
    return this.add({
      kind: 'beam',
      from,
      to,
      color: o.color ?? this.theme.fx.hint,
      width: o.width ?? 0.12,
      flicker: o.flicker ?? 0.35,
      duration: o.duration ?? 220,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Cadena de eslabones que se tiende de un punto al siguiente. */
  chain(points: FxTarget[], o: Common & { density?: number } = {}): ChainFx {
    return this.add({
      kind: 'chain',
      points,
      color: o.color ?? this.theme.fx.premove,
      density: o.density ?? 5,
      duration: o.duration ?? 900,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Mira / retículo que se cierra sobre un punto. */
  reticle(at: FxTarget, o: Common & { size?: number } = {}): ReticleFx {
    return this.add({
      kind: 'reticle',
      at,
      color: o.color ?? this.theme.fx.check,
      size: o.size ?? 0.42,
      duration: o.duration ?? 800,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Cono de escaneo que barre desde `from` hacia `toward`. */
  scan(from: FxTarget, toward: FxTarget, o: Common & { spread?: number; length?: number } = {}): ScanFx {
    return this.add({
      kind: 'scan',
      from,
      toward,
      color: o.color ?? this.theme.fx.hint,
      spread: o.spread ?? 34,
      length: o.length ?? 3,
      duration: o.duration ?? 700,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Onda de choque: aro que se expande en el suelo. */
  shockwave(at: FxTarget, o: Common & { radius?: number; width?: number } = {}): ShockFx {
    return this.add({
      kind: 'shock',
      at,
      color: o.color ?? this.theme.fx.lastMove,
      radius: o.radius ?? 0.75,
      width: o.width ?? 0.08,
      duration: o.duration ?? 380,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Texto pequeño que sube y se desvanece sobre un punto («+3»). */
  floatText(at: FxTarget, text: string, o: Common & { size?: number; below?: FxTarget; label?: boolean } = {}): TextFx {
    return this.add({
      kind: 'text',
      at,
      text,
      color: o.color ?? this.theme.fx.lastMove,
      size: o.size ?? 0.34,
      below: o.below,
      label: o.label,
      duration: o.duration ?? 900,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /**
   * Trazo fino de neón (sin los destellos de los extremos del rayo): para figuras hechas de varios
   * trazos (balanza, aspas, verjas, símbolos) que con `beam` quedarían emborronadas.
   */
  line(from: FxTarget, to: FxTarget, o: Common & { width?: number } = {}): LineFx {
    return this.add({
      kind: 'line',
      from,
      to,
      color: o.color ?? this.theme.fx.hint,
      width: o.width ?? 0.05,
      duration: o.duration ?? 400,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Forma de neón (corona, corazón, candado) centrada en un punto; aparece con un pequeño rebote. */
  shape(at: FxTarget, shape: NeonShape, o: Common & { size?: number; rise?: number; tilt?: number; fill?: boolean } = {}): ShapeFx {
    return this.add({
      kind: 'shape',
      at,
      shape,
      color: o.color ?? this.theme.fx.lastMove,
      size: o.size ?? 0.4,
      rise: o.rise ?? 0,
      tilt: o.tilt ?? 0,
      fill: o.fill ?? true,
      duration: o.duration ?? 800,
      delay: o.delay ?? 0,
      age: 0,
    });
  }

  /** Cartel grande en pantalla («¡TENEDOR!»). Lo pinta la Stage en DOM. */
  banner(text: string, o: BannerOptions = {}): void {
    if (!this.muted) this.onBanner?.(text, o);
  }

  // ── Partículas ────────────────────────────────────────────────────────────

  /** Chispas aditivas en todas direcciones (o en un abanico con `angle`/`spread`). */
  sparks(at: FxTarget, color: string, count = 14, o: EmitOptions = {}): void {
    if (this.muted) return;
    const p = resolveTarget(at, this.tmp);
    this.particles.emit(PKind.Spark, p.bx, p.by, p.h, color, this.n(count), { speed: [1.4, 4.2], life: [180, 380], size: [0.018, 0.034], ...o });
  }

  /** Esquirlas del color de la víctima que saltan, caen y rebotan. */
  shards(at: FxTarget, colors: readonly string[], count = 12, o: EmitOptions = {}): void {
    if (this.muted || colors.length === 0) return;
    const p = resolveTarget(at, this.tmp);
    const n = this.n(count);
    const per = Math.ceil(n / colors.length);
    for (const c of colors) {
      this.particles.emit(PKind.Shard, p.bx, p.by, p.h, c, per, {
        speed: [1.1, 3],
        angle: -Math.PI / 2,
        spread: Math.PI * 1.3,
        life: [520, 900],
        size: [0.035, 0.075],
        jitter: 0.12,
        ...o,
      });
    }
  }

  /** Polvo en el suelo (pisadas, aterrizajes). */
  dust(at: FxTarget, color: string, count = 6, o: EmitOptions = {}): void {
    if (this.muted) return;
    const p = resolveTarget(at, this.tmp);
    // En una casilla, el polvo sale de los pies, no del pecho.
    const h = typeof at === 'string' ? FEET_H : p.h;
    this.particles.emit(PKind.Dust, p.bx, p.by, h, color, this.n(count), {
      speed: [0.3, 1.1],
      angle: -Math.PI / 2,
      spread: Math.PI * 0.9,
      life: [300, 520],
      size: [0.08, 0.15],
      gravity: 0,
      jitter: 0.16,
      ...o,
    });
  }

  /** Puntos de luz (estelas, destellos de coronación). */
  sparkle(at: FxTarget, color: string, count = 10, o: EmitOptions = {}): void {
    if (this.muted) return;
    const p = resolveTarget(at, this.tmp);
    this.particles.emit(PKind.Glow, p.bx, p.by, p.h, color, this.n(count), { speed: [0.2, 1.4], life: [260, 620], size: [0.06, 0.14], gravity: -0.6, jitter: 0.2, ...o });
  }

  /** Una sola mota de estela (se llama varias veces durante un desplazamiento). */
  trail(at: FxTarget, color: string, size = 0.12): void {
    if (this.muted) return;
    const p = resolveTarget(at, this.tmp);
    this.particles.emit(PKind.Glow, p.bx, p.by, p.h, color, 1, { speed: [0, 0.15], life: [160, 260], size: [size * 0.8, size], gravity: 0, jitter: 0.03 });
  }
}
