/**
 * Dibujo de partículas y efectos (estado en fx/particles.ts y fx/layer.ts). Se llama con la
 * transformación de la cámara ya puesta (px CSS). Brillos: sprites horneados + 'lighter' y trazos
 * apilados; nunca shadowBlur.
 */
import type { BoardTheme } from '../../shared/themes';
import type { BoardView, Point } from '../board/view';
import { outBack, outCubic } from '../time/easing';
import { clamp, TAU } from '../util/math';
import { WHITE } from '../util/color';
import type { GlowAtlas } from './glow';
import { resolveTarget, type Effect, type FxLayer, type FxPoint, type NeonShape } from './layer';
import { PKind, type Particles } from './particles';

const pA: Point = { x: 0, y: 0 };
const pB: Point = { x: 0, y: 0 };
const fA: FxPoint = { bx: 0, by: 0, h: 0 };
const fB: FxPoint = { bx: 0, by: 0, h: 0 };

export function drawParticles(ctx: CanvasRenderingContext2D, ps: Particles, view: BoardView, atlas: GlowAtlas): void {
  if (ps.count === 0) return;
  const sq = view.sq;
  // 1) Normales: esquirlas y polvo.
  ctx.globalCompositeOperation = 'source-over';
  let cur = -1;
  for (let i = 0; i < ps.count; i++) {
    const kind = ps.kind[i];
    if (kind !== PKind.Shard && kind !== PKind.Dust) continue;
    const p = ps.life[i] / ps.max[i];
    view.toCss(ps.bx[i], ps.by[i], ps.h[i], pA);
    const color = ps.colors[ps.color[i]];
    if (kind === PKind.Shard) {
      ctx.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
      if (ps.color[i] !== cur) {
        ctx.fillStyle = color;
        cur = ps.color[i];
      }
      const s = ps.size[i] * sq;
      const r = ps.rot[i];
      const c = Math.cos(r) * s;
      const n = Math.sin(r) * s;
      ctx.beginPath();
      ctx.moveTo(pA.x + c, pA.y + n);
      ctx.lineTo(pA.x - c * 0.6 - n * 0.8, pA.y - n * 0.6 + c * 0.8);
      ctx.lineTo(pA.x - c * 0.6 + n * 0.8, pA.y - n * 0.6 - c * 0.8);
      ctx.fill();
    } else {
      const s = ps.size[i] * sq * (1 + p * 1.4);
      ctx.globalAlpha = 0.55 * (1 - p);
      ctx.drawImage(atlas.get(color, 'soft'), pA.x - s, pA.y - s * 0.7, s * 2, s * 1.4);
    }
  }
  // 2) Aditivas: chispas y brillos.
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  cur = -1;
  for (let i = 0; i < ps.count; i++) {
    const kind = ps.kind[i];
    if (kind !== PKind.Spark && kind !== PKind.Glow) continue;
    const p = ps.life[i] / ps.max[i];
    view.toCss(ps.bx[i], ps.by[i], ps.h[i], pA);
    const color = ps.colors[ps.color[i]];
    if (kind === PKind.Spark) {
      ctx.globalAlpha = 1 - p * p;
      if (ps.color[i] !== cur) {
        ctx.strokeStyle = color;
        cur = ps.color[i];
      }
      ctx.lineWidth = Math.max(1, ps.size[i] * sq);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pA.x - ps.vu[i] * 0.035 * sq, pA.y + ps.vw[i] * 0.035 * sq);
      ctx.stroke();
    } else {
      const s = ps.size[i] * sq * (1 - p * 0.6);
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(atlas.get(color), pA.x - s, pA.y - s, s * 2, s * 2);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

// ── Formas de neón (Path2D en un cuadro de −1…1, alto total 2; y hacia abajo) ──────────────────

let shapes: Record<NeonShape, Path2D> | null = null;
/** Se construyen la primera vez que se dibujan (Path2D no existe en los tests sin DOM). */
function shapePaths(): Record<NeonShape, Path2D> {
  if (shapes) return shapes;
  const crown = new Path2D();
  crown.moveTo(-0.85, 0.6);
  crown.lineTo(-0.9, -0.35);
  crown.lineTo(-0.45, 0.1);
  crown.lineTo(0, -0.7);
  crown.lineTo(0.45, 0.1);
  crown.lineTo(0.9, -0.35);
  crown.lineTo(0.85, 0.6);
  crown.closePath();
  crown.moveTo(-0.8, 0.85);
  crown.lineTo(0.8, 0.85);
  const heart = new Path2D();
  heart.moveTo(0, 0.85);
  heart.bezierCurveTo(-0.55, 0.45, -1.05, 0.05, -0.9, -0.4);
  heart.bezierCurveTo(-0.75, -0.9, -0.15, -0.95, 0, -0.45);
  heart.bezierCurveTo(0.15, -0.95, 0.75, -0.9, 0.9, -0.4);
  heart.bezierCurveTo(1.05, 0.05, 0.55, 0.45, 0, 0.85);
  heart.closePath();
  const lock = new Path2D();
  // Cuerpo.
  lock.moveTo(-0.7, -0.1);
  lock.lineTo(0.7, -0.1);
  lock.lineTo(0.7, 0.9);
  lock.lineTo(-0.7, 0.9);
  lock.closePath();
  // Arco (el grillete).
  lock.moveTo(-0.42, -0.1);
  lock.lineTo(-0.42, -0.45);
  lock.arc(0, -0.45, 0.42, Math.PI, 0);
  lock.lineTo(0.42, -0.1);
  // Ojo de la cerradura.
  lock.moveTo(0.13, 0.3);
  lock.arc(0, 0.3, 0.13, 0, TAU);
  lock.moveTo(0, 0.43);
  lock.lineTo(0, 0.65);
  shapes = { crown, heart, lock };
  return shapes;
}

/** Trazo de neón apilado (halo ancho y tenue, cuerpo de color y alma blanca), sin shadowBlur. */
function neonStroke(ctx: CanvasRenderingContext2D, stroke: () => void, color: string, w: number, a: number, px = 1): void {
  // `px`: cuánto mide 1 px de pantalla en las unidades del contexto (si está escalado).
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  for (const [k, al] of [
    [3, 0.14],
    [1.7, 0.32],
    [1, 0.95],
  ] as const) {
    ctx.globalAlpha = al * a;
    ctx.lineWidth = Math.max(px, w * k);
    stroke();
  }
  ctx.strokeStyle = WHITE;
  ctx.globalAlpha = 0.85 * a;
  ctx.lineWidth = Math.max(0.75 * px, w * 0.35);
  stroke();
}

/** Fundido de entrada (primer 12 %) y salida (último `out`). */
function envelope(p: number, out = 0.3): number {
  if (p < 0.12) return p / 0.12;
  if (p > 1 - out) return (1 - p) / out;
  return 1;
}

export function drawEffects(ctx: CanvasRenderingContext2D, fx: FxLayer, view: BoardView, atlas: GlowAtlas, theme: BoardTheme): void {
  const list = fx.effects;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.age < e.delay) continue;
    const p = clamp((e.age - e.delay) / e.duration, 0, 1);
    drawEffect(ctx, e, p, view, atlas, theme);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawEffect(ctx: CanvasRenderingContext2D, e: Effect, p: number, view: BoardView, atlas: GlowAtlas, theme: BoardTheme): void {
  const sq = view.sq;
  const t = e.age - e.delay;
  switch (e.kind) {
    case 'beam': {
      view.toCss(resolveTarget(e.from, fA).bx, fA.by, fA.h, pA);
      view.toCss(resolveTarget(e.to, fB).bx, fB.by, fB.h, pB);
      const env = envelope(p, 0.4);
      const flick = 1 - e.flicker * 0.5 * (1 + Math.sin(t * 0.11) * Math.sin(t * 0.037 + 1.3));
      const w = e.width * sq * flick * (0.6 + 0.4 * env);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      // Zigzag de rayo cuando parpadea mucho; recto si no.
      const segs = e.flicker > 0.4 ? 6 : 1;
      const seed = Math.floor(t / 45);
      const path = (): void => {
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const len = Math.hypot(dx, dy) || 1;
        for (let k = 1; k < segs; k++) {
          const f = k / segs;
          const off = Math.sin(seed * 12.9 + k * 78.2) * w * 1.4;
          ctx.lineTo(pA.x + dx * f - (dy / len) * off, pA.y + dy * f + (dx / len) * off);
        }
        ctx.lineTo(pB.x, pB.y);
      };
      path();
      ctx.strokeStyle = e.color;
      for (const [k, a] of [
        [2.8, 0.16],
        [1.5, 0.35],
        [0.7, 0.95],
      ] as const) {
        ctx.globalAlpha = a * env;
        ctx.lineWidth = Math.max(1, w * k);
        ctx.stroke();
      }
      ctx.strokeStyle = WHITE;
      ctx.globalAlpha = 0.9 * env;
      ctx.lineWidth = Math.max(1, w * 0.28);
      ctx.stroke();
      const g = sq * 0.45 * (0.7 + 0.3 * flick);
      ctx.globalAlpha = env;
      ctx.drawImage(atlas.get(e.color), pA.x - g * 0.7, pA.y - g * 0.7, g * 1.4, g * 1.4);
      ctx.drawImage(atlas.get(e.color), pB.x - g, pB.y - g, g * 2, g * 2);
      return;
    }
    case 'chain': {
      const reveal = outCubic(clamp(p / 0.35, 0, 1));
      const alpha = p > 0.75 ? (1 - p) / 0.25 : 1;
      ctx.strokeStyle = e.color;
      ctx.lineCap = 'round';
      for (let s = 0; s + 1 < e.points.length; s++) {
        view.toCss(resolveTarget(e.points[s], fA).bx, fA.by, fA.h, pA);
        view.toCss(resolveTarget(e.points[s + 1], fB).bx, fB.by, fB.h, pB);
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const len = Math.hypot(dx, dy);
        const n = Math.max(2, Math.round((len / sq) * e.density));
        const shown = Math.floor(n * reveal);
        const ang = Math.atan2(dy, dx);
        // Hilo de luz por debajo.
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.25 * alpha;
        ctx.lineWidth = sq * 0.1;
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pA.x + (dx * shown) / n, pA.y + (dy * shown) / n);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(1.2, sq * 0.035);
        const rl = (len / n) * 0.62;
        for (let k = 0; k < shown; k++) {
          const cx = pA.x + (dx * (k + 0.5)) / n;
          const cy = pA.y + (dy * (k + 0.5)) / n;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rl, k % 2 === 0 ? rl * 0.45 : rl * 0.16, ang, 0, TAU);
          ctx.stroke();
        }
      }
      return;
    }
    case 'reticle': {
      view.toCss(resolveTarget(e.at, fA).bx, fA.by, fA.h, pA);
      const close = outCubic(clamp(p / 0.35, 0, 1));
      const r = e.size * sq * (1 + 0.9 * (1 - close));
      const a = envelope(p, 0.25);
      const rot = t * 0.003 + (1 - close) * 1.2;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = e.color;
      ctx.lineCap = 'round';
      for (const [w, al] of [
        [sq * 0.11, 0.2],
        [sq * 0.045, 1],
      ] as const) {
        ctx.globalAlpha = al * a;
        ctx.lineWidth = w;
        for (let k = 0; k < 4; k++) {
          const a0 = rot + (k * TAU) / 4 + 0.25;
          ctx.beginPath();
          ctx.arc(pA.x, pA.y, r, a0, a0 + TAU / 4 - 0.5);
          ctx.stroke();
        }
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a0 = rot + (k * TAU) / 4;
          ctx.moveTo(pA.x + Math.cos(a0) * r * 0.55, pA.y + Math.sin(a0) * r * 0.55);
          ctx.lineTo(pA.x + Math.cos(a0) * r * 1.2, pA.y + Math.sin(a0) * r * 1.2);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = a * 0.8;
      const g = sq * 0.22;
      ctx.drawImage(atlas.get(e.color), pA.x - g, pA.y - g, g * 2, g * 2);
      return;
    }
    case 'scan': {
      view.toCss(resolveTarget(e.from, fA).bx, fA.by, fA.h, pA);
      view.toCss(resolveTarget(e.toward, fB).bx, fB.by, fB.h, pB);
      const base = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      const half = (e.spread * Math.PI) / 360;
      const sweep = base + Math.sin(p * Math.PI * 2) * half * 0.6;
      const len = e.length * sq * outCubic(clamp(p / 0.25, 0, 1));
      const a = envelope(p, 0.3);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = e.color;
      ctx.globalAlpha = 0.14 * a;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.arc(pA.x, pA.y, len, sweep - half, sweep + half);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = e.color;
      ctx.lineWidth = Math.max(1.5, sq * 0.05);
      ctx.globalAlpha = 0.85 * a;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pA.x + Math.cos(sweep) * len, pA.y + Math.sin(sweep) * len);
      ctx.stroke();
      ctx.globalAlpha = 0.5 * a;
      ctx.lineWidth = Math.max(1, sq * 0.02);
      ctx.beginPath();
      ctx.arc(pA.x, pA.y, len, sweep - half, sweep + half);
      ctx.stroke();
      return;
    }
    case 'shock': {
      view.toCss(resolveTarget(e.at, fA).bx, fA.by, fA.h, pA);
      const r = e.radius * sq * outCubic(p);
      const a = 1 - p;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = e.color;
      ctx.globalAlpha = a;
      ctx.lineWidth = Math.max(1, e.width * sq * (1 - p * 0.7));
      ctx.beginPath();
      ctx.ellipse(pA.x, pA.y, Math.max(0.1, r), Math.max(0.1, r * 0.5), 0, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = a * 0.7;
      const g = r * 1.25;
      ctx.drawImage(atlas.get(e.color, 'ring'), pA.x - g, pA.y - g * 0.5, g * 2, g);
      return;
    }
    case 'line': {
      view.toCss(resolveTarget(e.from, fA).bx, fA.by, fA.h, pA);
      view.toCss(resolveTarget(e.to, fB).bx, fB.by, fB.h, pB);
      const a = envelope(p, 0.35);
      neonStroke(
        ctx,
        () => {
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
        },
        e.color,
        e.width * sq,
        a,
      );
      return;
    }
    case 'shape': {
      view.toCss(resolveTarget(e.at, fA).bx, fA.by, fA.h, pA);
      const pop = p < 0.2 ? outBack(p / 0.2) : 1;
      const s = (e.size * sq * pop) / 2;
      if (s < 0.5) return;
      const a = envelope(p, 0.3);
      const path = shapePaths()[e.shape];
      // Dentro del lienzo (arriba del todo se baja lo justo).
      const y = clamp(pA.y - e.rise * sq * outCubic(p), e.size * sq * 0.55 + 2, view.height - e.size * sq * 0.55 - 2);
      ctx.save();
      ctx.translate(pA.x, y);
      ctx.rotate(e.tilt);
      ctx.scale(s, s);
      // Grosor en px de pantalla aunque el contexto esté escalado.
      const w = Math.max(1.2, sq * 0.045) / s;
      if (e.fill) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.22 * a;
        ctx.fillStyle = e.color;
        ctx.fill(path);
      }
      neonStroke(ctx, () => ctx.stroke(path), e.color, w, a, 1 / s);
      ctx.restore();
      return;
    }
    case 'text': {
      view.toCss(resolveTarget(e.at, fA).bx, fA.by, fA.h, pA);
      const pop = p < 0.2 ? outBack(p / 0.2) : 1;
      const size = e.size * sq * pop;
      if (size < 1) return;
      // Siempre dentro del lienzo: arriba del todo (fila superior de la pantalla) no cabe sobre la
      // cabeza; entonces va por debajo (e.below) o, si no lo hay, se baja lo justo.
      const full = e.size * sq;
      const margin = full * 0.65 + 3;
      let y = pA.y - sq * 0.5 - sq * 0.45 * outCubic(p);
      const topY = pA.y - sq * 0.95;
      if (topY < margin) {
        if (e.below) {
          view.toCss(resolveTarget(e.below, fB).bx, fB.by, fB.h, pB);
          pA.x = pB.x;
          y = pB.y + full * 0.7 - sq * 0.12 * outCubic(p);
        }
        y = Math.max(y, margin);
      }
      y = Math.min(y, view.height - margin);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = p > 0.6 ? (1 - p) / 0.4 : 1;
      ctx.font = `${size.toFixed(1)}px 'Russo One', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      // Y a lo ancho, que no se corte por los lados.
      const half = ctx.measureText(e.text).width / 2 + size * 0.15;
      const x = view.width > 2 * half ? clamp(pA.x, half, view.width - half) : view.width / 2;
      ctx.strokeStyle = theme.sides.b.outline;
      ctx.lineWidth = size * 0.22;
      ctx.strokeText(e.text, x, y);
      ctx.fillStyle = e.color;
      ctx.fillText(e.text, x, y);
      return;
    }
  }
}
