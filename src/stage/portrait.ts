/**
 * Retrato animado de un personaje para la UI (galería, versus, resultado): un canvas pequeño con
 * un solo títere, su luz de suelo y su sombra. Cada retrato tiene su propio bucle (se pausa con la
 * pestaña oculta y cuando sale de la pantalla).
 *
 * Clips: uno en bucle (idle, ready, scared, pinned, sad, cast, move) se queda de fondo; uno de una vez
 * (attack, cheer, hit, die, spawn) se repite con una pausa entre medias, para que la galería esté viva.
 */
import type { ClipName } from '../shared/characters';
import { BOARD_THEMES, type BoardTheme } from '../shared/themes';
import type { Color, PieceType } from '../shared/types';
import { rigFor } from './characters';
import { glowAtlas } from './fx/glow';
import { compileRig } from './rig/compile';
import { resolvePalette } from './rig/palette';
import { Puppet } from './rig/puppet';
import { drawPuppet } from './rig/render';
import { BLACK, mix } from './util/color';
import { clamp } from './util/math';

export interface PortraitOptions {
  piece: PieceType;
  color: Color;
  theme?: BoardTheme;
  clip?: ClipName;
  /** Lado en px CSS. Por defecto, el ancho del contenedor (o 160). */
  size?: number;
}

export interface PortraitHandle {
  setClip(c: ClipName): void;
  setColor(c: Color): void;
  setTheme(t: BoardTheme): void;
  destroy(): void;
  /** Congela el retrato en un instante exacto de un clip (capturas y pruebas). */
  freeze(clip: ClipName, t: number): void;
}

/** Unidades de rig visibles en vertical: cabe el más alto (≈135) con aire. */
const FRAME_UNITS = 146;
let seed = 1;

export function mountPortrait(container: HTMLElement, opts: PortraitOptions): PortraitHandle {
  const size = Math.max(24, opts.size ?? (container.clientWidth || 160));
  let theme = opts.theme ?? BOARD_THEMES.neon;
  let color = opts.color;
  let clip: ClipName = opts.clip ?? 'idle';
  const puppet = new Puppet(compileRig(rigFor(opts.piece)), seed++);
  const canvas = document.createElement('canvas');
  const dpr = clamp(window.devicePixelRatio || 1, 1, 3);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  Object.assign(canvas.style, { width: `${size}px`, height: `${size}px`, display: 'block' } satisfies Partial<CSSStyleDeclaration>);
  canvas.setAttribute('role', 'img');
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let raf = 0;
  let last = 0;
  let destroyed = false;
  let visible = true;
  let frozen = false;
  let idleFor = 0;

  const applyClip = (): void => {
    frozen = false;
    const def = puppet.rig.def.clips[clip];
    if (!def || def.loop) {
      puppet.setBase(def ? clip : 'idle');
      puppet.toBase(120);
    } else {
      puppet.setBase('idle');
      puppet.play(clip);
    }
    idleFor = 0;
  };

  const draw = (): void => {
    if (!ctx) return;
    const side = theme.sides[color];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const px = size * dpr;
    const k = px / FRAME_UNITS;
    // Un poco desplazado hacia la espalda: el arma asoma por delante.
    const facing = color === 'w' ? 1 : -1;
    const fx = px * (0.5 - 0.05 * facing);
    const fy = px * 0.93;
    // Luz de suelo del color del bando y sombra de contacto.
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5;
    const g = px * 0.42;
    ctx.drawImage(glowAtlas.get(side.glow, 'soft'), fx - g, fy - g * 0.3, g * 2, g * 0.6);
    ctx.globalCompositeOperation = 'source-over';
    const lift = clamp(1 - puppet.hop / 60, 0.4, 1);
    const sw = px * 0.2 * lift;
    ctx.globalAlpha = 0.7 * lift;
    ctx.drawImage(glowAtlas.get(mix(theme.board.dark, BLACK, 0.85), 'soft'), fx - sw, fy - sw * 0.3, sw * 2, sw * 0.6);
    ctx.globalAlpha = 1;
    drawPuppet(ctx, puppet, resolvePalette(side, color), glowAtlas, k * facing, 0, 0, k, fx, fy);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  const frame = (ts: number): void => {
    raf = 0;
    if (destroyed) return;
    const dt = last ? clamp(ts - last, 0, 50) : 16;
    last = ts;
    if (!frozen) {
      puppet.update(dt);
      // Clips de una vez: se repiten tras una pausa.
      const def = puppet.rig.def.clips[clip];
      if (def && !def.loop) {
        if (puppet.inBase || puppet.ended) idleFor += dt;
        if (idleFor > (clip === 'die' ? 1300 : 900)) {
          puppet.play(clip, { blend: clip === 'die' || clip === 'spawn' ? 0 : 120 });
          idleFor = 0;
        }
      }
    }
    draw();
    schedule();
  };

  const schedule = (): void => {
    if (!raf && !destroyed && visible && !document.hidden && !frozen) raf = requestAnimationFrame(frame);
  };

  const onVisibility = (): void => {
    last = 0;
    schedule();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          visible = entries.some((e) => e.isIntersecting);
          last = 0;
          schedule();
        })
      : null;
  io?.observe(canvas);

  applyClip();
  draw();
  schedule();

  return {
    setClip(c) {
      clip = c;
      applyClip();
      schedule();
    },
    setColor(c) {
      color = c;
      draw();
    },
    setTheme(t) {
      theme = t;
      draw();
    },
    freeze(c, t) {
      clip = c;
      puppet.freezeAt(c, t);
      frozen = true;
      draw();
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.remove();
    },
  };
}
