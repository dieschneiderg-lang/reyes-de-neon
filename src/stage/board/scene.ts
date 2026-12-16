/**
 * El ESCENARIO de la arena: una plataforma de losas suspendida en la noche, con muro al fondo, muros
 * laterales finos, canto frontal, la base del rival detrás del muro y la propia delante del canto.
 *
 *  - `paintScene` hornea todo lo estático en el lienzo auxiliar (se repinta solo si cambian tema,
 *    tamaño, orientación o calidad).
 *  - `paintAmbient` pinta cada fotograma 3 acentos baratísimos (pulso de la costura central, chispa que
 *    la recorre, pilotos de los pilonos y motas): una docena de drawImage/fillRect, sin gradientes nuevos.
 *
 * La cuadrícula NO cambia: las casillas son las de `BoardView` (cuadradas, iguales, misma entrada
 * táctil). Todo el decorado vive en las bandas que deja `BoardView.layout`.
 * Colores: siempre del tema (board.*, sides.*); aquí solo se derivan mezclas.
 */
import type { BoardTheme } from '../../shared/themes';
import { FILES, RANKS, type Color, type Square } from '../../shared/types';
import type { GlowAtlas } from '../fx/glow';
import { BLACK, mix, WHITE, withAlpha } from '../util/color';
import { squareToScreen } from './geometry';
import type { BoardView } from './view';

const TAU = Math.PI * 2;

/** Paleta del escenario derivada del tema y de qué bando está abajo. */
interface ScenePalette {
  own: Color;
  opp: Color;
  ownGlow: string;
  oppGlow: string;
  ownAccent: string;
  oppAccent: string;
  frame: string;
  voidTop: string;
  voidBottom: string;
  wallFace: string;
  wallFaceDark: string;
  wallTop: string;
  stone: string;
  stoneLit: string;
  joint: string;
}

function scenePalette(theme: BoardTheme, orientation: Color): ScenePalette {
  const b = theme.board;
  const own = orientation;
  const opp: Color = own === 'w' ? 'b' : 'w';
  return {
    own,
    opp,
    ownGlow: theme.sides[own].glow,
    oppGlow: theme.sides[opp].glow,
    ownAccent: theme.sides[own].accent,
    oppAccent: theme.sides[opp].accent,
    frame: b.frame,
    voidTop: mix(mix(b.dark, b.frame, 0.06), BLACK, 0.5),
    voidBottom: mix(b.dark, BLACK, 0.82),
    wallFace: mix(b.dark, BLACK, 0.35),
    wallFaceDark: mix(b.dark, BLACK, 0.68),
    wallTop: mix(b.light, b.frame, 0.12),
    stone: mix(b.dark, BLACK, 0.45),
    stoneLit: mix(b.light, BLACK, 0.3),
    joint: mix(b.dark, BLACK, 0.62),
  };
}

/** Fondo de la arena alrededor del escenario (lo usa la Stage al mover la cámara). */
export function sceneBackground(theme: BoardTheme): string {
  return mix(mix(theme.board.dark, theme.board.frame, 0.03), BLACK, 0.66);
}

/** Medidas del decorado en px CSS (las comparten el horneado y la capa ambiental). */
export interface SceneGeometry {
  /** Alto del muro del fondo (cara visible) y del canto frontal. */
  wallH: number;
  lipH: number;
  /** Zona de la base rival: de `rivalTop` a `rivalBottom` (justo encima del muro). */
  rivalTop: number;
  rivalBottom: number;
  /** Zona de la base propia: de `homeTop` (bajo el canto) a `homeBottom`. */
  homeTop: number;
  homeBottom: number;
  /** Pilotos de luz de los pilonos (centros en px CSS) y su bando. */
  beacons: Array<{ x: number; y: number; r: number; side: 'own' | 'opp' }>;
}

export function sceneGeometry(view: BoardView): SceneGeometry {
  const { x, y, size, sq, bandTop, bandBottom } = view;
  const wallH = Math.min(Math.max(bandTop * 0.42, sq * 0.15), sq * 0.32);
  const lipH = Math.min(Math.max(bandBottom * 0.42, sq * 0.12), sq * 0.26);
  const rivalBottom = y - wallH;
  const rivalTop = y - bandTop;
  const homeTop = y + size + lipH;
  const homeBottom = y + size + bandBottom;
  const beacons: SceneGeometry['beacons'] = [];
  const rivalH = rivalBottom - rivalTop;
  if (rivalH > sq * 0.45) {
    const ph = Math.min(rivalH * 0.86, sq * 1.5);
    for (const px of [x + sq * 0.85, x + size - sq * 0.85]) beacons.push({ x: px, y: rivalBottom - ph, r: sq * 0.09, side: 'opp' });
  }
  const homeH = homeBottom - homeTop;
  if (homeH > sq * 0.5) {
    const ph = Math.min(homeH * 0.72, sq * 1.1);
    for (const px of [x + sq * 0.5, x + size - sq * 0.5]) beacons.push({ x: px, y: homeBottom - homeH * 0.12 - ph, r: sq * 0.08, side: 'own' });
  }
  return { wallH, lipH, rivalTop, rivalBottom, homeTop, homeBottom, beacons };
}

// ── Utilidades de trazado ───────────────────────────────────────────────────

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/** Trazo de neón: el camino actual con varios anchos apilados (ancho y tenue → fino y brillante). */
function neonStroke(ctx: CanvasRenderingContext2D, color: string, core: number, low: boolean, alpha = 1): void {
  ctx.strokeStyle = color;
  for (const [k, a] of [
    [5, 0.08],
    [2.6, 0.2],
    [1, 1],
  ] as const) {
    if (low && k > 3) continue;
    ctx.globalAlpha = a * alpha;
    ctx.lineWidth = core * k;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Corona del juego (cinco puntas con perlas), centrada en (cx, cy) y de ancho `w`. */
function crownPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number): void {
  const h = w * 0.62;
  const l = cx - w / 2;
  const t = cy - h / 2;
  ctx.beginPath();
  ctx.moveTo(l + w * 0.08, t + h);
  ctx.lineTo(l, t + h * 0.22);
  ctx.lineTo(l + w * 0.27, t + h * 0.55);
  ctx.lineTo(l + w * 0.5, t);
  ctx.lineTo(l + w * 0.73, t + h * 0.55);
  ctx.lineTo(w + l, t + h * 0.22);
  ctx.lineTo(l + w * 0.92, t + h);
  ctx.closePath();
}

/** Generador pseudoaleatorio fijo: el decorado sale igual en cada repintado. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ── Horneado ────────────────────────────────────────────────────────────────

/** Hornea el escenario completo en `ctx` (tamaño del lienzo en px de dispositivo). */
export function paintScene(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme, dpr: number, low: boolean): void {
  const p = scenePalette(theme, view.orientation);
  const g = sceneGeometry(view);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  paintVoid(ctx, view, p, g, low);
  paintRivalBase(ctx, view, p, g, low);
  paintHomeBase(ctx, view, p, g, low);
  paintPlatform(ctx, view, theme, p, g, low);
  paintFloor(ctx, view, theme, p, low);
  paintCoords(ctx, view, theme);
  ctx.globalAlpha = 1;
}

/** Noche con profundidad: degradado, rejilla lejana, luces de grada y motas quietas. */
function paintVoid(ctx: CanvasRenderingContext2D, view: BoardView, p: ScenePalette, g: SceneGeometry, low: boolean): void {
  const { width: W, height: H, x, y, size, sq } = view;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, p.voidTop);
  bg.addColorStop(0.55, mix(p.voidTop, p.voidBottom, 0.6));
  bg.addColorStop(1, p.voidBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  if (low) return;

  // Resplandor del bando rival tras su base y del propio bajo la plataforma.
  const cx = x + size / 2;
  const rg = ctx.createRadialGradient(cx, g.rivalBottom, 0, cx, g.rivalBottom, size * 0.62);
  rg.addColorStop(0, withAlpha(p.oppGlow, 0.16));
  rg.addColorStop(1, withAlpha(p.oppGlow, 0));
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, y + sq);
  const hg = ctx.createRadialGradient(cx, g.homeTop, 0, cx, g.homeTop, size * 0.62);
  hg.addColorStop(0, withAlpha(p.ownGlow, 0.13));
  hg.addColorStop(1, withAlpha(p.ownGlow, 0));
  ctx.fillStyle = hg;
  ctx.fillRect(0, y + size - sq, W, H - (y + size - sq));

  // Rejilla lejana: líneas que se abren desde un punto de fuga sobre la escena (solo se ve en las bandas).
  const vy = g.rivalTop - sq * 2.5;
  ctx.strokeStyle = p.frame;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.06;
  ctx.beginPath();
  for (let i = -10; i <= 10; i++) {
    ctx.moveTo(cx + i * sq * 0.18, vy);
    ctx.lineTo(cx + i * sq * 1.6, H);
  }
  for (let k = 1; k < 14; k++) {
    const yy = vy + (H - vy) * Math.pow(k / 14, 1.8);
    ctx.moveTo(0, yy);
    ctx.lineTo(W, yy);
  }
  ctx.stroke();

  // Luces de grada: dos hileras de puntos lejanos en lo alto (solo si hay sitio).
  if (g.rivalBottom - g.rivalTop > sq * 0.9) {
    const r = rng(7);
    for (let row = 0; row < 2; row++) {
      const yy = g.rivalTop + sq * (0.12 + row * 0.16);
      for (let xx = sq * 0.1 + row * sq * 0.17; xx < W; xx += sq * 0.34) {
        ctx.globalAlpha = 0.18 + r() * 0.3;
        ctx.fillStyle = r() < 0.3 ? p.oppGlow : p.frame;
        ctx.fillRect(xx, yy, Math.max(1, sq * 0.035), Math.max(1, sq * 0.035));
      }
    }
  }

  // Motas quietas.
  const r = rng(31);
  for (let i = 0; i < 40; i++) {
    ctx.globalAlpha = 0.12 + r() * 0.3;
    ctx.fillStyle = r() < 0.5 ? p.frame : WHITE;
    const s = Math.max(1, sq * (0.02 + r() * 0.03));
    ctx.fillRect(r() * W, r() * H, s, s);
  }
  ctx.globalAlpha = 1;

  // Los bordes superior e inferior del lienzo se funden con la noche (sin corte duro).
  const fade = Math.min(sq * 0.8, H * 0.1);
  const ft = ctx.createLinearGradient(0, 0, 0, fade);
  ft.addColorStop(0, p.voidTop);
  ft.addColorStop(1, withAlpha(p.voidTop, 0));
  ctx.fillStyle = ft;
  ctx.fillRect(0, 0, W, fade);
  const fb = ctx.createLinearGradient(0, H - fade, 0, H);
  fb.addColorStop(0, withAlpha(p.voidBottom, 0));
  fb.addColorStop(1, p.voidBottom);
  ctx.fillStyle = fb;
  ctx.fillRect(0, H - fade, W, fade);
}

/** Base del rival, detrás del muro del fondo: muralla almenada, pilonos con estandartes y portón con escudo de energía. */
function paintRivalBase(ctx: CanvasRenderingContext2D, view: BoardView, p: ScenePalette, g: SceneGeometry, low: boolean): void {
  const { x, size, sq, frame: side } = view;
  const bottom = g.rivalBottom;
  const H = bottom - g.rivalTop;
  if (H <= 1) return;
  const cx = x + size / 2;
  const left = x - side;
  const right = x + size + side;

  // Muralla baja de lado a lado, con almenas.
  const rampH = Math.min(H * 0.42, sq * 0.5);
  const rampTop = bottom - rampH;
  const rampG = ctx.createLinearGradient(0, rampTop, 0, bottom);
  rampG.addColorStop(0, mix(p.stone, p.oppGlow, 0.08));
  rampG.addColorStop(1, p.wallFaceDark);
  ctx.fillStyle = rampG;
  ctx.fillRect(left, rampTop, right - left, rampH);
  const merlonW = sq * 0.28;
  const merlonH = Math.min(rampH * 0.35, sq * 0.12);
  if (merlonH > 1.5) {
    for (let mx = left + sq * 0.1; mx < right - merlonW; mx += sq * 0.5) {
      ctx.fillRect(mx, rampTop - merlonH, merlonW, merlonH + 1);
    }
  }
  // Hilo del escudo del rival a lo largo de la muralla.
  ctx.beginPath();
  ctx.moveTo(left, rampTop + 0.5);
  ctx.lineTo(right, rampTop + 0.5);
  neonStroke(ctx, p.oppGlow, Math.max(1, sq * 0.02), low, 0.7);

  // Pilonos con estandarte.
  if (H > sq * 0.45) {
    const ph = Math.min(H * 0.86, sq * 1.5);
    const pw = sq * 0.2;
    for (const [i, px] of [x + sq * 0.85, x + size - sq * 0.85].entries()) {
      const top = bottom - ph;
      const pg = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
      pg.addColorStop(0, p.stoneLit);
      pg.addColorStop(0.5, p.stone);
      pg.addColorStop(1, p.wallFaceDark);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.moveTo(px - pw * 0.6, bottom);
      ctx.lineTo(px - pw * 0.4, top + pw * 0.4);
      ctx.lineTo(px, top);
      ctx.lineTo(px + pw * 0.4, top + pw * 0.4);
      ctx.lineTo(px + pw * 0.6, bottom);
      ctx.closePath();
      ctx.fill();
      // Ranura de energía vertical.
      ctx.beginPath();
      ctx.moveTo(px, top + pw * 0.9);
      ctx.lineTo(px, bottom - rampH * 0.4);
      neonStroke(ctx, p.oppGlow, Math.max(1, sq * 0.014), low, 0.55);
      // Estandarte hacia el centro de la escena.
      const bw = sq * 0.42;
      const bh = Math.min(ph * 0.55, sq * 0.8);
      if (bh > sq * 0.2) {
        const dir = i === 0 ? 1 : -1;
        const bx0 = dir > 0 ? px + pw * 0.45 : px - pw * 0.45 - bw;
        const by0 = top + pw * 0.9;
        ctx.fillStyle = mix(p.oppAccent, BLACK, 0.62);
        ctx.beginPath();
        ctx.moveTo(bx0, by0);
        ctx.lineTo(bx0 + bw, by0);
        ctx.lineTo(bx0 + bw, by0 + bh);
        ctx.lineTo(bx0 + bw / 2, by0 + bh - bw * 0.32);
        ctx.lineTo(bx0, by0 + bh);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = p.oppAccent;
        ctx.lineWidth = Math.max(1, sq * 0.022);
        ctx.stroke();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = p.oppAccent;
        crownPath(ctx, bx0 + bw / 2, by0 + bh * 0.4, bw * 0.55);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  // Bastión central con portón y escudo de energía (solo si hay alto suficiente).
  if (H > sq * 0.7) {
    const tw = sq * 2.7;
    const th = Math.min(H * 0.94, sq * 1.75);
    const tl = cx - tw / 2;
    const tt = bottom - th;
    const tg = ctx.createLinearGradient(0, tt, 0, bottom);
    tg.addColorStop(0, mix(p.stoneLit, p.oppGlow, 0.1));
    tg.addColorStop(1, p.wallFaceDark);
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(tl, bottom);
    ctx.lineTo(tl + tw * 0.06, tt + th * 0.12);
    ctx.lineTo(tl + tw * 0.2, tt + th * 0.12);
    ctx.lineTo(tl + tw * 0.26, tt);
    ctx.lineTo(tl + tw * 0.74, tt);
    ctx.lineTo(tl + tw * 0.8, tt + th * 0.12);
    ctx.lineTo(tl + tw * 0.94, tt + th * 0.12);
    ctx.lineTo(tl + tw, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = mix(p.oppGlow, p.stone, 0.4);
    ctx.lineWidth = Math.max(1, sq * 0.018);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Portón en arco con el escudo.
    const gw = sq * 1.15;
    const gh = th * 0.62;
    const gl = cx - gw / 2;
    ctx.beginPath();
    ctx.moveTo(gl, bottom);
    ctx.lineTo(gl, bottom - gh + gw / 2);
    ctx.arc(cx, bottom - gh + gw / 2, gw / 2, Math.PI, 0);
    ctx.lineTo(gl + gw, bottom);
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, bottom - gh, 0, bottom);
    sg.addColorStop(0, withAlpha(p.oppGlow, 0.5));
    sg.addColorStop(1, withAlpha(p.oppGlow, 0.08));
    ctx.fillStyle = p.wallFaceDark;
    ctx.fill();
    ctx.fillStyle = sg;
    ctx.fill();
    neonStroke(ctx, p.oppGlow, Math.max(1, sq * 0.022), low, 0.9);
    // Líneas de barrido del escudo.
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = p.oppGlow;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    for (let yy = bottom - gh; yy < bottom; yy += Math.max(3, sq * 0.09)) {
      ctx.moveTo(gl, yy);
      ctx.lineTo(gl + gw, yy);
    }
    ctx.stroke();
    ctx.restore();
    // Corona sobre el portón.
    const cw = sq * 0.42;
    if (th - gh > cw * 0.75) {
      crownPath(ctx, cx, bottom - gh - (th - gh) * 0.48, cw);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = mix(p.oppAccent, BLACK, 0.3);
      ctx.fill();
      ctx.strokeStyle = p.oppAccent;
      ctx.lineWidth = Math.max(1, sq * 0.02);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

/** Base propia, delante del canto: terraza escalonada, barrera de energía, pilonos y placa con la corona. */
function paintHomeBase(ctx: CanvasRenderingContext2D, view: BoardView, p: ScenePalette, g: SceneGeometry, low: boolean): void {
  const { x, size, sq, frame: side } = view;
  const top = g.homeTop;
  const H = g.homeBottom - top;
  if (H <= 1) return;
  const cx = x + size / 2;
  const left = x - side;
  const right = x + size + side;

  // Terraza: un escalón que baja hacia el jugador.
  const stepH = Math.min(sq * 0.16, H * 0.3);
  const sg = ctx.createLinearGradient(0, top, 0, top + stepH);
  sg.addColorStop(0, mix(p.wallTop, BLACK, 0.4));
  sg.addColorStop(1, p.wallFaceDark);
  ctx.fillStyle = sg;
  ctx.fillRect(left, top, right - left, stepH);
  ctx.globalAlpha = 0.4;
  ctx.fillStyle = mix(p.wallTop, p.ownGlow, 0.25);
  ctx.fillRect(left, top, right - left, Math.max(1, sq * 0.015));
  ctx.globalAlpha = 1;
  const floorTop = top + stepH;
  const restH = g.homeBottom - floorTop;
  if (restH < sq * 0.2) return;

  // Explanada que se funde con la noche, con la barrera de energía propia a lo ancho.
  const eg = ctx.createLinearGradient(0, floorTop, 0, g.homeBottom);
  eg.addColorStop(0, mix(p.stone, p.ownGlow, 0.07));
  eg.addColorStop(1, withAlpha(p.voidBottom, 0));
  ctx.fillStyle = eg;
  ctx.fillRect(left, floorTop, right - left, restH);
  ctx.beginPath();
  ctx.moveTo(left, floorTop + 0.5);
  ctx.lineTo(right, floorTop + 0.5);
  neonStroke(ctx, p.ownGlow, Math.max(1, sq * 0.018), low, 0.65);

  // Cúpula de energía propia (media elipse que sale del canto hacia el jugador) con la placa de la corona.
  const rx = sq * 1.75;
  const ry = Math.min(restH * 0.92, sq * 1.15);
  ctx.beginPath();
  ctx.ellipse(cx, floorTop, rx, ry, 0, 0, Math.PI);
  ctx.closePath();
  const dg = ctx.createLinearGradient(0, floorTop, 0, floorTop + ry);
  dg.addColorStop(0, withAlpha(p.ownGlow, 0.05));
  dg.addColorStop(1, withAlpha(p.ownGlow, 0.2));
  ctx.fillStyle = mix(p.wallFaceDark, BLACK, 0.2);
  ctx.fill();
  ctx.fillStyle = dg;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, floorTop, rx, ry, 0, 0, Math.PI);
  neonStroke(ctx, p.ownGlow, Math.max(1, sq * 0.02), low, 0.85);
  // Anillos interiores de la cúpula.
  ctx.strokeStyle = p.ownGlow;
  ctx.lineWidth = 1;
  for (const k of [0.72, 0.45]) {
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.ellipse(cx, floorTop, rx * k, ry * k, 0, 0, Math.PI);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const cw = Math.min(sq * 0.62, ry * 1.1);
  if (cw > sq * 0.2) {
    crownPath(ctx, cx, floorTop + ry * 0.5, cw);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = mix(p.ownAccent, BLACK, 0.35);
    ctx.fill();
    ctx.strokeStyle = p.ownAccent;
    ctx.lineWidth = Math.max(1, sq * 0.022);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // Galones a los lados de la cúpula, apuntando hacia ella.
  if (restH > sq * 0.4) {
    ctx.strokeStyle = p.ownGlow;
    ctx.lineWidth = Math.max(1, sq * 0.03);
    const gy = floorTop + Math.min(restH * 0.45, sq * 0.5);
    const gh = Math.min(restH * 0.2, sq * 0.18);
    for (const d of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const ox = cx + d * (rx + sq * (0.6 - k * 0.2));
        ctx.globalAlpha = 0.2 + k * 0.12;
        ctx.beginPath();
        ctx.moveTo(ox, gy - gh);
        ctx.lineTo(ox - d * sq * 0.1, gy);
        ctx.lineTo(ox, gy + gh);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Pilonos propios en las esquinas, con banderola corta.
  for (const b of g.beacons) {
    if (b.side !== 'own') continue;
    const pw = sq * 0.18;
    const base = g.homeBottom - H * 0.12;
    const pg = ctx.createLinearGradient(b.x - pw / 2, 0, b.x + pw / 2, 0);
    pg.addColorStop(0, p.stoneLit);
    pg.addColorStop(0.5, p.stone);
    pg.addColorStop(1, p.wallFaceDark);
    ctx.fillStyle = pg;
    rr(ctx, b.x - pw / 2, b.y, pw, base - b.y, pw * 0.3);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(b.x, b.y + pw);
    ctx.lineTo(b.x, base - pw * 0.6);
    neonStroke(ctx, p.ownGlow, Math.max(1, sq * 0.013), low, 0.5);
    const dir = b.x < cx ? 1 : -1;
    const bw = sq * 0.36;
    const bh = Math.min((base - b.y) * 0.5, sq * 0.42);
    const bx0 = dir > 0 ? b.x + pw * 0.5 : b.x - pw * 0.5 - bw;
    ctx.fillStyle = mix(p.ownAccent, BLACK, 0.6);
    ctx.beginPath();
    ctx.moveTo(bx0, b.y + pw * 0.6);
    ctx.lineTo(bx0 + bw, b.y + pw * 0.6);
    ctx.lineTo(bx0 + bw, b.y + pw * 0.6 + bh);
    ctx.lineTo(bx0 + bw / 2, b.y + pw * 0.6 + bh - bw * 0.3);
    ctx.lineTo(bx0, b.y + pw * 0.6 + bh);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = p.ownAccent;
    ctx.lineWidth = Math.max(1, sq * 0.02);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Piloto apagado (la capa ambiental lo hace latir).
    ctx.fillStyle = mix(p.ownGlow, WHITE, 0.3);
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 0.55, 0, TAU);
    ctx.fill();
  }
  for (const b of g.beacons) {
    if (b.side !== 'opp') continue;
    ctx.fillStyle = mix(p.oppGlow, WHITE, 0.3);
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 0.55, 0, TAU);
    ctx.fill();
  }
}

/** Volumen de la plataforma: muro del fondo, muros laterales, canto frontal y ribete de neón. */
function paintPlatform(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme, p: ScenePalette, g: SceneGeometry, low: boolean): void {
  const { x, y, size, sq, frame: side } = view;
  const left = x - side;
  const right = x + size + side;
  const bottom = y + size;

  // Sombra bajo la plataforma (la separa del vacío).
  if (!low) {
    const sh = ctx.createLinearGradient(0, bottom + g.lipH, 0, bottom + g.lipH + sq * 0.5);
    sh.addColorStop(0, withAlpha(BLACK, 0.55));
    sh.addColorStop(1, withAlpha(BLACK, 0));
    ctx.fillStyle = sh;
    ctx.fillRect(left, bottom + g.lipH, right - left, sq * 0.5);
  }

  // Muro del fondo: cara visible con paneles por columna y troneras con la luz del rival.
  const wt = y - g.wallH;
  const wf = ctx.createLinearGradient(0, wt, 0, y);
  wf.addColorStop(0, p.wallFace);
  wf.addColorStop(1, p.wallFaceDark);
  ctx.fillStyle = wf;
  ctx.fillRect(left, wt, right - left, g.wallH);
  ctx.fillStyle = p.wallTop;
  ctx.fillRect(left, wt, right - left, Math.max(1, sq * 0.035));
  ctx.strokeStyle = p.joint;
  ctx.lineWidth = Math.max(1, sq * 0.025);
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    ctx.moveTo(x + i * sq, wt + sq * 0.035);
    ctx.lineTo(x + i * sq, y);
  }
  ctx.stroke();
  if (g.wallH > sq * 0.14) {
    ctx.fillStyle = p.oppGlow;
    ctx.globalAlpha = 0.55;
    const slotH = Math.max(1, g.wallH * 0.14);
    for (let i = 0; i < 8; i++) ctx.fillRect(x + i * sq + sq * 0.3, wt + g.wallH * 0.5, sq * 0.4, slotH);
    ctx.globalAlpha = 1;
  }

  // Canto frontal: el grosor de la plataforma, con respiraderos de la luz propia.
  const lf = ctx.createLinearGradient(0, bottom, 0, bottom + g.lipH);
  lf.addColorStop(0, p.wallFace);
  lf.addColorStop(1, mix(p.wallFaceDark, BLACK, 0.4));
  ctx.fillStyle = lf;
  ctx.fillRect(left, bottom, right - left, g.lipH);
  ctx.strokeStyle = p.joint;
  ctx.lineWidth = Math.max(1, sq * 0.025);
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    ctx.moveTo(x + i * sq, bottom);
    ctx.lineTo(x + i * sq, bottom + g.lipH);
  }
  ctx.stroke();
  ctx.fillStyle = p.ownGlow;
  ctx.globalAlpha = 0.5;
  const ventH = Math.max(1, g.lipH * 0.16);
  for (let i = 0; i < 8; i++) ctx.fillRect(x + i * sq + sq * 0.32, bottom + g.lipH * 0.5, sq * 0.36, ventH);
  ctx.globalAlpha = 1;

  // Muros laterales: cara superior (se ven desde arriba) con un bisel de luz.
  for (const lx of [left, x + size]) {
    const sg = ctx.createLinearGradient(lx, 0, lx + side, 0);
    sg.addColorStop(0, mix(p.wallTop, BLACK, lx === left ? 0.1 : 0.4));
    sg.addColorStop(1, mix(p.wallTop, BLACK, lx === left ? 0.4 : 0.1));
    ctx.fillStyle = sg;
    ctx.fillRect(lx, wt, side, bottom + g.lipH - wt);
  }
  // Tachuelas de luz en los muros laterales, una por fila.
  ctx.fillStyle = p.frame;
  ctx.globalAlpha = 0.5;
  const stud = Math.max(1, side * 0.28);
  for (let r = 0; r < 8; r++) {
    const yy = y + (r + 0.5) * sq - stud / 2;
    ctx.fillRect(left + side / 2 - stud / 2, yy, stud, stud);
    ctx.fillRect(x + size + side / 2 - stud / 2, yy, stud, stud);
  }
  ctx.globalAlpha = 1;

  // Contorno exterior del bloque (separa del vacío) y ribete de neón del suelo.
  ctx.strokeStyle = mix(theme.board.dark, BLACK, 0.85);
  ctx.lineWidth = Math.max(1, sq * 0.02);
  ctx.strokeRect(left, wt, right - left, bottom + g.lipH - wt);
  rr(ctx, x - 0.5, y - 0.5, size + 1, size + 1, sq * 0.06);
  neonStroke(ctx, p.frame, Math.max(1, side * 0.2), low);
}

/** Suelo de losas, territorios, costura central y emblema. */
function paintFloor(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme, p: ScenePalette, low: boolean): void {
  const { x, y, size, sq } = view;
  const b = theme.board;
  const gap = Math.max(1, sq * 0.035);
  const bev = Math.max(1, sq * 0.05);

  // Juntas: fondo oscuro bajo las losas.
  ctx.fillStyle = p.joint;
  ctx.fillRect(x, y, size, size);

  // Losas: tono base teñido hacia el bando de su mitad, con bisel (luz arriba-izquierda, sombra abajo-derecha).
  const tint = (base: string, glow: string, k: number): string => mix(base, glow, k);
  const tones = {
    top: { light: tint(b.light, p.oppGlow, 0.06), dark: tint(b.dark, p.oppGlow, 0.05) },
    bottom: { light: tint(b.light, p.ownGlow, 0.06), dark: tint(b.dark, p.ownGlow, 0.05) },
  };
  for (let row = 0; row < 8; row++) {
    const half = row < 4 ? tones.top : tones.bottom;
    for (let col = 0; col < 8; col++) {
      const isLight = (row + col) % 2 === 0;
      const base = isLight ? half.light : half.dark;
      const tx = x + col * sq + gap / 2;
      const ty = y + row * sq + gap / 2;
      const ts = sq - gap;
      ctx.fillStyle = base;
      ctx.fillRect(tx, ty, ts, ts);
      // Bisel en cuatro trapecios.
      ctx.fillStyle = mix(base, WHITE, isLight ? 0.2 : 0.13);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + ts, ty);
      ctx.lineTo(tx + ts - bev, ty + bev);
      ctx.lineTo(tx + bev, ty + bev);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = mix(base, WHITE, isLight ? 0.1 : 0.06);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + bev, ty + bev);
      ctx.lineTo(tx + bev, ty + ts - bev);
      ctx.lineTo(tx, ty + ts);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = mix(base, BLACK, 0.38);
      ctx.beginPath();
      ctx.moveTo(tx, ty + ts);
      ctx.lineTo(tx + bev, ty + ts - bev);
      ctx.lineTo(tx + ts - bev, ty + ts - bev);
      ctx.lineTo(tx + ts, ty + ts);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = mix(base, BLACK, 0.24);
      ctx.beginPath();
      ctx.moveTo(tx + ts, ty);
      ctx.lineTo(tx + ts, ty + ts);
      ctx.lineTo(tx + ts - bev, ty + ts - bev);
      ctx.lineTo(tx + ts - bev, ty + bev);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Luz de escena: más claro al fondo, más sombra delante (lectura de suelo).
  const shade = ctx.createLinearGradient(0, y, 0, y + size);
  shade.addColorStop(0, withAlpha(WHITE, 0.035));
  shade.addColorStop(0.5, withAlpha(WHITE, 0));
  shade.addColorStop(1, withAlpha(BLACK, 0.1));
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, size, size);

  // Hilo de luz en las juntas y remaches en los cruces.
  ctx.strokeStyle = b.edge;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    ctx.moveTo(x + i * sq + 0.5, y);
    ctx.lineTo(x + i * sq + 0.5, y + size);
    ctx.moveTo(x, y + i * sq + 0.5);
    ctx.lineTo(x + size, y + i * sq + 0.5);
  }
  ctx.stroke();
  ctx.fillStyle = b.frame;
  ctx.globalAlpha = 0.4;
  const dot = Math.max(1, sq * 0.04);
  for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) ctx.fillRect(x + i * sq - dot / 2, y + j * sq - dot / 2, dot, dot);
  ctx.globalAlpha = 1;

  // Emblema grabado en el centro, bajo las piezas.
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, sq * 1.25, 0, TAU);
  ctx.globalAlpha = 0.09;
  ctx.strokeStyle = b.frame;
  ctx.lineWidth = Math.max(1, sq * 0.04);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, sq * 1.12, 0, TAU);
  ctx.lineWidth = Math.max(1, sq * 0.015);
  ctx.stroke();
  crownPath(ctx, cx, cy, sq * 1.3);
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = b.frame;
  ctx.fill();
  ctx.globalAlpha = 0.13;
  ctx.lineWidth = Math.max(1, sq * 0.035);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Costura de energía en la línea media: cada territorio se ilumina con su color hacia ella.
  const my = y + 4 * sq;
  const reach = sq * 0.55;
  const up = ctx.createLinearGradient(0, my - reach, 0, my);
  up.addColorStop(0, withAlpha(p.oppGlow, 0));
  up.addColorStop(1, withAlpha(p.oppGlow, 0.16));
  ctx.fillStyle = up;
  ctx.fillRect(x, my - reach, size, reach);
  const down = ctx.createLinearGradient(0, my, 0, my + reach);
  down.addColorStop(0, withAlpha(p.ownGlow, 0.16));
  down.addColorStop(1, withAlpha(p.ownGlow, 0));
  ctx.fillStyle = down;
  ctx.fillRect(x, my, size, reach);
  ctx.beginPath();
  ctx.moveTo(x, my);
  ctx.lineTo(x + size, my);
  neonStroke(ctx, p.frame, Math.max(1, sq * 0.022), low, 0.85);
  // Rombos en los extremos de la costura, sobre los muros laterales.
  const dS = view.frame * 0.9;
  ctx.fillStyle = mix(p.frame, WHITE, 0.4);
  for (const ex of [x - view.frame / 2, x + size + view.frame / 2]) {
    ctx.beginPath();
    ctx.moveTo(ex, my - dS);
    ctx.lineTo(ex + dS * 0.6, my);
    ctx.lineTo(ex, my + dS);
    ctx.lineTo(ex - dS * 0.6, my);
    ctx.closePath();
    ctx.fill();
  }
}

/** Coordenadas discretas: letras en la fila de abajo, números en la columna de la izquierda. */
function paintCoords(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme): void {
  const { x, y, size, sq } = view;
  const fs = Math.max(7, sq * 0.19);
  ctx.font = `700 ${fs}px 'Exo 2 Variable', 'Exo 2', system-ui, sans-serif`;
  ctx.fillStyle = theme.board.coord;
  ctx.globalAlpha = 0.8;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';
  for (const file of FILES) {
    const sqName = `${file}${view.orientation === 'w' ? '1' : '8'}` as Square;
    const { col } = squareToScreen(sqName, view.orientation);
    ctx.fillText(file, x + (col + 1) * sq - sq * 0.1, y + size - sq * 0.1);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const rank of RANKS) {
    const sqName = `${view.orientation === 'w' ? 'a' : 'h'}${rank}` as Square;
    const { row } = squareToScreen(sqName, view.orientation);
    ctx.fillText(rank, x + sq * 0.1, y + row * sq + sq * 0.09);
  }
  ctx.globalAlpha = 1;
}

// ── Capa ambiental (cada fotograma) ─────────────────────────────────────────

/** Coste fijo y mínimo: ~12 estampados. Se llama con la transformación de la cámara puesta (px CSS). */
export function paintAmbient(ctx: CanvasRenderingContext2D, view: BoardView, theme: BoardTheme, atlas: GlowAtlas, timeMs: number): void {
  const { x, y, size, sq } = view;
  if (!(sq > 0)) return;
  const t = timeMs / 1000;
  const frame = theme.board.frame;
  const own = view.orientation;
  const opp: Color = own === 'w' ? 'b' : 'w';
  ctx.globalCompositeOperation = 'lighter';

  // 1) Pulso de la costura central y chispa que la recorre (ida y vuelta cada ~7 s).
  const my = y + 4 * sq;
  const pulse = 0.5 + 0.5 * Math.sin(t * 1.6);
  ctx.globalAlpha = 0.05 + 0.07 * pulse;
  ctx.fillStyle = frame;
  ctx.fillRect(x, my - sq * 0.05, size, sq * 0.1);
  const run = (t / 3.5) % 2;
  const k = run < 1 ? run : 2 - run;
  const e = k * k * (3 - 2 * k);
  const sr = sq * 0.32;
  ctx.globalAlpha = 0.55;
  ctx.drawImage(atlas.get(frame, 'halo'), x + e * size - sr, my - sr, sr * 2, sr * 2);

  // 2) Pilotos de los pilonos: laten desfasados.
  const g = sceneGeometry(view);
  for (let i = 0; i < g.beacons.length; i++) {
    const b = g.beacons[i]!;
    const color = theme.sides[b.side === 'own' ? own : opp].glow;
    const a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.7));
    const r = b.r * 3;
    ctx.globalAlpha = a;
    ctx.drawImage(atlas.get(color, 'halo'), b.x - r, b.y - r, r * 2, r * 2);
  }

  // 3) Motas que suben despacio por las bandas de decorado (fuera del suelo).
  ctx.fillStyle = frame;
  const bands: Array<[number, number]> = [];
  if (g.rivalBottom - g.rivalTop > sq * 0.6) bands.push([g.rivalTop, g.rivalBottom]);
  if (g.homeBottom - g.homeTop > sq * 0.6) bands.push([g.homeTop, g.homeBottom]);
  const ms = Math.max(1, sq * 0.04);
  for (const [b0, b1] of bands) {
    const bh = b1 - b0;
    for (let i = 0; i < 5; i++) {
      const ph = (t * (0.07 + i * 0.013) + i * 0.37) % 1;
      const mx = x + ((i * 0.618 + 0.11) % 1) * size + Math.sin(t * 0.7 + i) * sq * 0.15;
      ctx.globalAlpha = 0.5 * Math.sin(ph * Math.PI);
      ctx.fillRect(mx, b1 - ph * bh, ms, ms);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
