/**
 * Cartel grande superpuesto («¡TENEDOR!»): un <div> que la Stage crea dentro de su contenedor.
 * Fuente 'Russo One' y colores de tokens.css (var(--…)); solo anima transform y opacity
 * (Web Animations API): entrada con rebote, pausa y salida rápida.
 */
import type { Square } from '../shared/types';
import { squareToScreen } from './board/geometry';
import type { BoardView } from './board/view';
import type { BannerOptions } from './fx/layer';

/** Lo que asoma una cabeza por encima de su casilla (casillas): los personajes sobresalen ~0,35. */
const HEAD_SQ = 0.4;

/**
 * Dónde va el CENTRO vertical del cartel (px CSS del lienzo) para no tapar a los protagonistas:
 *  1. sobre la banda de decorado de arriba (base rival), si tiene alto para él sin pisar las cabezas
 *     de la última fila;
 *  2. si no, en la franja del tablero (arriba o abajo) que menos protagonistas pise y, a igualdad,
 *     la más alejada de ellos;
 *  3. si las dos franjas pisan a alguno (protagonistas arriba y abajo), entre las dos filas del
 *     tablero donde pise a menos (a igualdad, la más alejada).
 * Lógica pura (con tests).
 */
export function bannerCenterY(view: BoardView, height: number, avoid: readonly Square[] = []): number {
  const sq = view.sq;
  const h = Math.max(1, height);
  const half = h / 2;
  // Espacio vertical que ocupa cada protagonista (su casilla y la cabeza que asoma).
  const spans = avoid.map((s) => {
    const top = view.y + squareToScreen(s, view.orientation).row * sq;
    return [top - HEAD_SQ * sq, top + sq] as const;
  });
  const hits = (y: number): number => spans.filter(([a, b]) => y + half > a && y - half < b).length;
  const gap = (y: number): number => (spans.length === 0 ? Infinity : Math.min(...spans.map(([a, b]) => Math.max(a - (y + half), (y - half) - b))));

  // 1. La banda de arriba: del borde del lienzo (o de la banda) a las cabezas de la fila de arriba.
  const bandFrom = Math.max(0, view.y - view.bandTop);
  const bandTo = view.y - HEAD_SQ * sq;
  if (bandTo - bandFrom >= h * 0.92) {
    const y = (bandFrom + bandTo) / 2;
    if (hits(y) === 0) return y;
  }
  // 2. Franja superior o inferior del tablero (pegada al borde, sin salirse del lienzo).
  const top = Math.max(half, Math.max(bandFrom, view.y - HEAD_SQ * sq) + half);
  const bottom = Math.min(view.height - half, view.y + view.size + Math.min(view.bandBottom, sq * 0.2) - half);
  const strips = [top, bottom].sort((a, b) => hits(a) - hits(b) || gap(b) - gap(a));
  if (hits(strips[0]) === 0) return strips[0];
  // 3. Si los protagonistas están arriba Y abajo, entre dos filas donde no pise a ninguno (o a los menos).
  let best = strips[0];
  for (let k = 1; k < 8; k++) {
    const y = view.y + k * sq;
    if (hits(y) < hits(best) || (hits(y) === hits(best) && gap(y) > gap(best))) best = y;
  }
  return best;
}

export class BannerOverlay {
  private readonly layer: HTMLDivElement;
  private current: HTMLElement | null = null;
  private anim: { a: Animation; start: number } | null = null;
  reducedMotion = false;
  /**
   * Reloj manual (pruebas y capturas con el reloj de depuración de la Stage): si es un número, la
   * animación del cartel no corre sola; sigue a ese reloj (ms) con syncClock().
   */
  manualClock: number | null = null;

  constructor(container: HTMLElement) {
    const layer = document.createElement('div');
    layer.setAttribute('aria-live', 'polite');
    Object.assign(layer.style, {
      position: 'absolute',
      inset: '0',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
      overflow: 'hidden',
      zIndex: '2',
      containerType: 'inline-size',
    } satisfies Partial<CSSStyleDeclaration>);
    container.appendChild(layer);
    this.layer = layer;
  }

  /**
   * Muestra el cartel. `place` recibe su alto (px) y devuelve dónde va su CENTRO en vertical (px desde
   * arriba del contenedor); sin él, centrado.
   */
  show(text: string, opts: BannerOptions = {}, place?: (height: number) => number | null): void {
    const tone = opts.tone ?? 'gold';
    const hold = Math.max(200, opts.duration ?? 900);
    this.current?.remove();

    const wrap = document.createElement('div');
    Object.assign(wrap.style, {
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 'var(--sp-1)',
      willChange: 'transform, opacity',
    } satisfies Partial<CSSStyleDeclaration>);
    // Franja diagonal de fondo.
    const band = document.createElement('div');
    Object.assign(band.style, {
      position: 'absolute',
      left: '-30%',
      right: '-30%',
      top: '8%',
      bottom: '8%',
      transform: 'skewY(-6deg)',
      background: `linear-gradient(90deg, transparent, rgba(var(--${tone}-rgb), 0.28) 30%, rgba(var(--${tone}-rgb), 0.28) 70%, transparent)`,
      borderTop: `2px solid rgba(var(--${tone}-rgb), 0.8)`,
      borderBottom: `2px solid rgba(var(--${tone}-rgb), 0.8)`,
    } satisfies Partial<CSSStyleDeclaration>);
    const title = document.createElement('div');
    title.textContent = text;
    Object.assign(title.style, {
      position: 'relative',
      fontFamily: 'var(--font-display)',
      // Los textos largos («¡MATE DE LAS CHARRETERAS!») se encogen para caber en el ancho.
      // (≈ 0,7 em por letra en Russo One + el relleno: con 360 px caben 25 letras a 16 px.)
      fontSize: `clamp(14px, min(10cqw, ${(118 / Math.max(1, [...text].length)).toFixed(2)}cqw), 56px)`,
      lineHeight: '1',
      letterSpacing: '0.02em',
      color: `var(--${tone})`,
      textShadow: `var(--glow-${tone}), 0 3px 0 var(--bg-void)`,
      webkitTextStroke: '1.5px var(--bg-void)',
      whiteSpace: 'nowrap',
      padding: 'var(--sp-2) var(--sp-3)',
    } satisfies Partial<CSSStyleDeclaration>);
    // Un hueco posicionado (top + translateY) y, dentro, el cartel que se anima (solo transform y
    // opacity): así la animación no pisa la colocación.
    const slot = document.createElement('div');
    Object.assign(slot.style, {
      position: 'absolute',
      left: '0',
      right: '0',
      top: '50%',
      display: 'flex',
      justifyContent: 'center',
      transform: 'translateY(-50%)',
    } satisfies Partial<CSSStyleDeclaration>);
    wrap.append(band, title);
    if (opts.sub) {
      const sub = document.createElement('div');
      sub.textContent = opts.sub;
      Object.assign(sub.style, {
        position: 'relative',
        fontFamily: 'var(--font-body)',
        fontWeight: '700',
        fontSize: 'var(--fs-sm)',
        color: 'var(--text)',
        textTransform: 'uppercase',
        letterSpacing: '0.12em',
      } satisfies Partial<CSSStyleDeclaration>);
      wrap.append(sub);
    }
    slot.appendChild(wrap);
    this.layer.appendChild(slot);
    this.current = slot;
    if (place) {
      const y = place(wrap.offsetHeight);
      if (y !== null && Number.isFinite(y)) slot.style.top = `${Math.round(y)}px`;
    }

    const enter = this.reducedMotion ? 120 : 340;
    const exit = 160;
    const total = enter + hold + exit;
    const frames: Keyframe[] = this.reducedMotion
      ? [
          { opacity: 0, offset: 0 },
          { opacity: 1, offset: enter / total },
          { opacity: 1, offset: (enter + hold) / total },
          { opacity: 0, offset: 1 },
        ]
      : [
          { opacity: 0, transform: 'scale(2.4) rotate(-8deg)', offset: 0, easing: 'cubic-bezier(0.2, 0, 0.3, 1)' },
          { opacity: 1, transform: 'scale(0.86) rotate(1deg)', offset: (enter * 0.55) / total, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
          { opacity: 1, transform: 'scale(1) rotate(-2deg)', offset: enter / total },
          { opacity: 1, transform: 'scale(1.04) rotate(-2deg)', offset: (enter + hold) / total, easing: 'cubic-bezier(0.7, 0, 0.84, 0)' },
          { opacity: 0, transform: 'translateY(-30%) scale(1.25) rotate(-2deg)', offset: 1 },
        ];
    const anim = wrap.animate(frames, { duration: total, fill: 'forwards' });
    anim.onfinish = () => {
      slot.remove();
      if (this.current === slot) this.current = null;
    };
    this.anim = { a: anim, start: this.manualClock ?? 0 };
    if (this.manualClock !== null) {
      anim.pause();
      anim.currentTime = 0;
    }
  }

  /** Con reloj manual, coloca la animación del cartel en el instante `now` (ms); sin él, la reanuda. */
  syncClock(now: number | null): void {
    this.manualClock = now;
    const cur = this.anim;
    if (!cur) return;
    if (now === null) {
      if (cur.a.playState === 'paused') cur.a.play();
      return;
    }
    const total = Number(cur.a.effect?.getComputedTiming().endTime ?? 0);
    const t = now - cur.start;
    if (t >= total) {
      cur.a.finish();
      this.anim = null;
      return;
    }
    cur.a.pause();
    cur.a.currentTime = Math.max(0, t);
  }

  /** Quita al momento el cartel que haya (p. ej. al colocar una posición nueva). */
  clear(): void {
    this.anim?.a.cancel();
    this.anim = null;
    this.current?.remove();
    this.current = null;
  }

  destroy(): void {
    this.anim = null;
    this.layer.remove();
    this.current = null;
  }
}
