/**
 * Compila un RigDef (datos escritos a mano) en una estructura cómoda para animar: huesos en orden
 * padre → hijo con índices, clips con canales planos, capas procedurales resueltas.
 * Lógica pura: no toca canvas (los Path2D los crea `render.ts` la primera vez que se dibuja).
 */
import { compileClip, type CompiledClip } from './clip';
import type { BoneDef, HaloDef, PaletteKey, RigDef, ShapeDef } from './types';

export interface CompiledBone {
  name: string;
  /** Índice del padre, −1 para 'root'. */
  parent: number;
  /** Pivote absoluto en reposo. */
  pivotX: number;
  pivotY: number;
  /** Pivote relativo al del padre (traslación local en reposo). */
  restX: number;
  restY: number;
  z: number;
  shapes: readonly ShapeDef[];
  halos: readonly HaloDef[];
}

export interface CompiledBreath {
  bone: number;
  x: number;
  y: number;
  rot: number;
  sx: number;
  sy: number;
  phase: number;
}

export interface CompiledLook {
  bone: number;
  x: number;
  y: number;
  rot: number;
}

export interface CompiledSway {
  bone: number;
  amount: number;
  lift: number;
  stiffness: number;
  damping: number;
  max: number;
}

export interface CompiledAnchor {
  bone: number;
  /** Relativo al pivote del hueso. */
  x: number;
  y: number;
}

/** Una forma lista para ordenar y dibujar: a qué hueso pertenece y con qué estilo. */
export interface DrawItem {
  bone: number;
  shape: ShapeDef;
}

export interface CompiledRig {
  def: RigDef;
  id: string;
  height: number;
  rimWidth: number;
  bones: CompiledBone[];
  boneIndex: Map<string, number>;
  /** Formas en orden de pintado (z del hueso y, dentro, orden de declaración). */
  drawList: DrawItem[];
  /** Huesos en orden de pintado (para el contorno de silueta). */
  boneDrawOrder: number[];
  clips: Map<string, CompiledClip>;
  idle: CompiledClip;
  breathPeriod: number;
  breath: CompiledBreath[];
  blinkBones: number[];
  blinkEvery: readonly [number, number];
  look: CompiledLook[];
  sway: CompiledSway[];
  anchors: Map<string, CompiledAnchor>;
}

export const DEFAULT_RIM = 6.5;
export const DEFAULT_LINE = 2.4;
export const DEFAULT_HALO_COLOR: PaletteKey = 'glow';

const compiled = new WeakMap<RigDef, CompiledRig>();
const warned = new Set<string>();

function warnOnce(msg: string): void {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn(`[stage/rig] ${msg}`);
}

/** Compila (una sola vez por RigDef; el resultado se guarda). */
export function compileRig(def: RigDef): CompiledRig {
  const hit = compiled.get(def);
  if (hit) return hit;

  // 'root' siempre existe y va el primero.
  const defs: BoneDef[] = [];
  const declaredRoot = def.bones.find((b) => b.name === 'root');
  defs.push(declaredRoot ?? { name: 'root', pivot: [0, 0] });
  const declOrder = new Map<string, number>();
  def.bones.forEach((b, i) => declOrder.set(b.name, i));

  // Orden padre → hijo (estable respecto al de declaración).
  const pending = def.bones.filter((b) => b.name !== 'root');
  const placed = new Set<string>(['root']);
  while (pending.length > 0) {
    const before = pending.length;
    for (let i = 0; i < pending.length; i++) {
      const b = pending[i];
      const parent = b.parent ?? 'root';
      if (placed.has(b.name)) {
        warnOnce(`${def.id}: hueso duplicado "${b.name}"`);
        pending.splice(i--, 1);
      } else if (placed.has(parent)) {
        defs.push(b);
        placed.add(b.name);
        pending.splice(i--, 1);
      }
    }
    if (pending.length === before) {
      // Padres inexistentes o ciclos: se cuelgan de 'root' para no perder el dibujo.
      for (const b of pending) {
        warnOnce(`${def.id}: el padre "${b.parent}" de "${b.name}" no existe; se cuelga de root`);
        defs.push({ ...b, parent: 'root' });
        placed.add(b.name);
      }
      pending.length = 0;
    }
  }

  const boneIndex = new Map<string, number>();
  defs.forEach((b, i) => boneIndex.set(b.name, i));

  const bones: CompiledBone[] = defs.map((b, i) => {
    const parent = i === 0 ? -1 : (boneIndex.get(b.parent ?? 'root') ?? 0);
    const pp = parent >= 0 ? defs[parent].pivot : ([0, 0] as const);
    return {
      name: b.name,
      parent,
      pivotX: b.pivot[0],
      pivotY: b.pivot[1],
      restX: b.pivot[0] - pp[0],
      restY: b.pivot[1] - pp[1],
      z: b.z ?? declOrder.get(b.name) ?? -1,
      shapes: b.shapes ?? [],
      halos: b.halos ?? [],
    };
  });

  const boneDrawOrder = bones.map((_, i) => i).sort((a, b) => bones[a].z - bones[b].z || a - b);
  const drawList: DrawItem[] = [];
  for (const bi of boneDrawOrder) for (const shape of bones[bi].shapes) drawList.push({ bone: bi, shape });

  const clips = new Map<string, CompiledClip>();
  for (const name of Object.keys(def.clips)) {
    const clipDef = def.clips[name];
    if (clipDef) clips.set(name, compileClip(name, clipDef, boneIndex, (m) => warnOnce(`${def.id}: ${m}`)));
  }
  let idle = clips.get('idle');
  if (!idle) {
    warnOnce(`${def.id}: falta el clip "idle"`);
    idle = compileClip('idle', { duration: 2000, loop: true, tracks: {} }, boneIndex);
    clips.set('idle', idle);
  }

  const proc = def.proc ?? {};
  const bone = (name: string, what: string): number => {
    const i = boneIndex.get(name);
    if (i === undefined) warnOnce(`${def.id}: ${what} menciona el hueso "${name}", que no existe`);
    return i ?? -1;
  };

  const breath: CompiledBreath[] = [];
  for (const name of Object.keys(proc.breath?.bones ?? {})) {
    const b = proc.breath!.bones[name];
    const i = bone(name, 'breath');
    if (i >= 0) breath.push({ bone: i, x: b.x ?? 0, y: b.y ?? 0, rot: b.rot ?? 0, sx: b.sx ?? 0, sy: b.sy ?? 0, phase: b.phase ?? 0 });
  }
  const blinkBones = (proc.blink?.bones ?? []).map((n) => bone(n, 'blink')).filter((i) => i >= 0);
  const look: CompiledLook[] = [];
  for (const name of Object.keys(proc.look ?? {})) {
    const l = proc.look![name];
    const i = bone(name, 'look');
    if (i >= 0) look.push({ bone: i, x: l.x ?? 0, y: l.y ?? 0, rot: l.rot ?? 0 });
  }
  const sway: CompiledSway[] = [];
  for (const name of Object.keys(proc.sway ?? {})) {
    const s = proc.sway![name];
    const i = bone(name, 'sway');
    if (i >= 0) {
      sway.push({ bone: i, amount: s.amount, lift: s.lift ?? 0, stiffness: s.stiffness ?? 170, damping: s.damping ?? 9, max: s.max ?? 40 });
    }
  }
  const anchors = new Map<string, CompiledAnchor>();
  for (const name of Object.keys(def.anchors ?? {})) {
    const a = def.anchors![name];
    const i = bone(a.bone, `el ancla "${name}"`);
    if (i >= 0) anchors.set(name, { bone: i, x: a.x - bones[i].pivotX, y: a.y - bones[i].pivotY });
  }

  const rig: CompiledRig = {
    def,
    id: def.id,
    height: def.height,
    rimWidth: def.rim ?? DEFAULT_RIM,
    bones,
    boneIndex,
    drawList,
    boneDrawOrder,
    clips,
    idle,
    breathPeriod: proc.breath?.period ?? 2600,
    breath,
    blinkBones,
    blinkEvery: proc.blink?.every ?? [2200, 5200],
    look,
    sway,
    anchors,
  };
  compiled.set(def, rig);
  return rig;
}

/** Clip por nombre; si el rig no lo tiene, 'idle' (nunca rompe). */
export function clipOf(rig: CompiledRig, name: string): CompiledClip {
  return rig.clips.get(name) ?? rig.idle;
}
