/**
 * Dibujo de un Puppet en un canvas 2D. Es el ÚNICO sitio que pinta personajes.
 *
 * Pasadas (ver §3 de la guía en types.ts):
 *   1. contorno de silueta: un trazo grueso por hueso con la unión de sus formas;
 *   2. rellenos en orden z, con su trazo fino de detalle;
 *   3. destello blanco de impacto (solo si lo hay);
 *   4. halos aditivos.
 *
 * Rendimiento: los Path2D se crean una vez por rig; por fotograma no se reserva memoria, no se
 * usa save/restore (se llama a setTransform con la matriz ya compuesta) y no hay shadowBlur.
 */
import type { GlowAtlas } from '../fx/glow';
import { DEFAULT_HALO_COLOR, DEFAULT_LINE, type CompiledRig } from './compile';
import { paletteIndex, type ResolvedPalette } from './palette';
import type { Puppet } from './puppet';

interface ShapeGfx {
  bone: number;
  path: Path2D;
  /** Índices de paleta; −1 = sin relleno / sin trazo. */
  fill: number;
  stroke: number;
  lineWidth: number;
  alpha: number;
}

interface RimGfx {
  bone: number;
  path: Path2D;
}

interface HaloGfx {
  bone: number;
  x: number;
  y: number;
  r: number;
  color: number;
  alpha: number;
}

interface RigGfx {
  shapes: ShapeGfx[];
  rims: RimGfx[];
  halos: HaloGfx[];
}

const RIM = paletteIndex('rim');
const WHITE_IDX = paletteIndex('white');
const gfxCache = new WeakMap<CompiledRig, RigGfx>();

function buildGfx(rig: CompiledRig): RigGfx {
  const shapes: ShapeGfx[] = [];
  const rimByBone = new Map<number, Path2D>();
  for (const item of rig.drawList) {
    const bone = rig.bones[item.bone];
    // Los paths están escritos en coordenadas absolutas: se llevan al espacio del hueso (pivote = origen).
    const path = new Path2D();
    path.addPath(new Path2D(item.shape.d), { e: -bone.pivotX, f: -bone.pivotY });
    const s = item.shape;
    shapes.push({
      bone: item.bone,
      path,
      fill: s.fill ? paletteIndex(s.fill) : -1,
      stroke: s.stroke ? paletteIndex(s.stroke) : -1,
      lineWidth: s.lineWidth ?? DEFAULT_LINE,
      alpha: s.alpha ?? 1,
    });
    if (s.fill && s.rim !== false) {
      let rim = rimByBone.get(item.bone);
      if (!rim) {
        rim = new Path2D();
        rimByBone.set(item.bone, rim);
      }
      rim.addPath(path);
    }
  }
  const rims: RimGfx[] = [];
  for (const bi of rig.boneDrawOrder) {
    const path = rimByBone.get(bi);
    if (path) rims.push({ bone: bi, path });
  }
  const halos: HaloGfx[] = [];
  rig.bones.forEach((bone, bi) => {
    for (const h of bone.halos) {
      halos.push({
        bone: bi,
        x: h.x - bone.pivotX,
        y: h.y - bone.pivotY,
        r: h.r,
        color: paletteIndex(h.color ?? DEFAULT_HALO_COLOR),
        alpha: h.alpha ?? 0.7,
      });
    }
  });
  return { shapes, rims, halos };
}

function gfxOf(rig: CompiledRig): RigGfx {
  let gfx = gfxCache.get(rig);
  if (!gfx) {
    gfx = buildGfx(rig);
    gfxCache.set(rig, gfx);
  }
  return gfx;
}

export interface DrawPuppetOptions {
  /** Opacidad global del personaje (0–1). */
  alpha?: number;
  /** Dibujar los halos aditivos (se apagan en calidad baja). */
  halos?: boolean;
}

/**
 * Dibuja el personaje. (a, b, c, d, e, f) es la matriz que lleva las unidades del rig a píxeles
 * del canvas: incluye posición de los pies, escala, espejo, cámara y devicePixelRatio.
 * Deja el contexto con una transformación arbitraria: quien llama la restablece.
 */
export function drawPuppet(
  ctx: CanvasRenderingContext2D,
  puppet: Puppet,
  pal: ResolvedPalette,
  atlas: GlowAtlas,
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
  opts?: DrawPuppetOptions,
): void {
  const rig = puppet.rig;
  const gfx = gfxOf(rig);
  const world = puppet.world;
  const boneAlpha = puppet.alpha;
  const alphaMul = opts?.alpha ?? 1;
  if (alphaMul <= 0.004) return;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  let curAlpha = -1;
  let curBone = -1;

  const useBone = (bone: number): boolean => {
    if (bone === curBone) return true;
    const w = bone * 6;
    const wa = world[w];
    const wb = world[w + 1];
    const wc = world[w + 2];
    const wd = world[w + 3];
    // Escala nula (un hueso «reventado» en una muerte): no hay nada que pintar.
    if (Math.abs(wa * wd - wb * wc) < 1e-5) return false;
    const we = world[w + 4];
    const wf = world[w + 5];
    ctx.setTransform(
      a * wa + c * wb,
      b * wa + d * wb,
      a * wc + c * wd,
      b * wc + d * wd,
      a * we + c * wf + e,
      b * we + d * wf + f,
    );
    curBone = bone;
    return true;
  };

  // 1) Contorno de silueta.
  ctx.strokeStyle = pal[RIM];
  ctx.lineWidth = rig.rimWidth;
  const rims = gfx.rims;
  for (let i = 0; i < rims.length; i++) {
    const rim = rims[i];
    const al = boneAlpha[rim.bone] * alphaMul;
    if (al <= 0.01 || !useBone(rim.bone)) continue;
    if (al !== curAlpha) ctx.globalAlpha = curAlpha = al;
    ctx.stroke(rim.path);
  }

  // 2) Rellenos y trazos de detalle.
  const shapes = gfx.shapes;
  let curFill = -1;
  let curStroke = RIM;
  let curLine = rig.rimWidth;
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    const al = boneAlpha[s.bone] * s.alpha * alphaMul;
    if (al <= 0.01 || !useBone(s.bone)) continue;
    if (al !== curAlpha) ctx.globalAlpha = curAlpha = al;
    if (s.fill >= 0) {
      if (s.fill !== curFill) ctx.fillStyle = pal[(curFill = s.fill)];
      ctx.fill(s.path);
    }
    if (s.stroke >= 0) {
      if (s.stroke !== curStroke) ctx.strokeStyle = pal[(curStroke = s.stroke)];
      if (s.lineWidth !== curLine) ctx.lineWidth = curLine = s.lineWidth;
      ctx.stroke(s.path);
    }
  }

  // 3) Destello de impacto: todo el personaje hacia el blanco.
  const flash = puppet.flashAmount;
  if (flash > 0.02) {
    ctx.fillStyle = pal[WHITE_IDX];
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i];
      if (s.fill < 0) continue;
      const al = boneAlpha[s.bone] * s.alpha * alphaMul * flash;
      if (al <= 0.01 || !useBone(s.bone)) continue;
      if (al !== curAlpha) ctx.globalAlpha = curAlpha = al;
      ctx.fill(s.path);
    }
  }

  // 4) Halos aditivos.
  const halos = gfx.halos;
  if (halos.length > 0 && opts?.halos !== false) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < halos.length; i++) {
      const h = halos[i];
      const al = boneAlpha[h.bone] * h.alpha * alphaMul;
      if (al <= 0.01 || !useBone(h.bone)) continue;
      if (al !== curAlpha) ctx.globalAlpha = curAlpha = al;
      ctx.drawImage(atlas.get(pal[h.color]), h.x - h.r, h.y - h.r, h.r * 2, h.r * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = 1;
}
