/**
 * Clips compilados y su muestreo. Lógica pura (sin DOM): tiene tests.
 *
 * Una POSE es un Float32Array con 6 canales por hueso, en este orden:
 *   [rot (grados), x, y, sx, sy, alpha]
 * La pose neutra es [0, 0, 0, 1, 1, 1] para cada hueso.
 */
import { easing, type Easing } from '../time/easing';
import type { ClipDef, Key } from './types';

export const CH_ROT = 0;
export const CH_X = 1;
export const CH_Y = 2;
export const CH_SX = 3;
export const CH_SY = 4;
export const CH_ALPHA = 5;
export const POSE_STRIDE = 6;

/** Un canal animado de un hueso: instantes, valores y la curva con la que se llega a cada clave. */
export interface Channel {
  /** Índice en la pose: hueso × 6 + canal. */
  slot: number;
  t: number[];
  v: number[];
  e: Easing[];
}

export interface CompiledEvent {
  t: number;
  name: string;
}

export interface CompiledClip {
  name: string;
  /** ms a velocidad 1. */
  duration: number;
  loop: boolean;
  hold: boolean;
  channels: Channel[];
  /** Ordenados por instante. */
  events: CompiledEvent[];
  breath: number;
  look: number;
  blink: boolean;
}

const CHANNEL_KEYS: ReadonlyArray<readonly [keyof Key, number]> = [
  ['rot', CH_ROT],
  ['x', CH_X],
  ['y', CH_Y],
  ['sx', CH_SX],
  ['sy', CH_SY],
  ['alpha', CH_ALPHA],
];

/**
 * Compila un clip. `boneIndex` traduce nombre de hueso → índice; las pistas de huesos que no
 * existen se ignoran (y se avisa con `onWarn`), para que un clip genérico sirva en rigs distintos.
 */
export function compileClip(
  name: string,
  def: ClipDef,
  boneIndex: ReadonlyMap<string, number>,
  onWarn?: (msg: string) => void,
): CompiledClip {
  const channels: Channel[] = [];
  for (const boneName of Object.keys(def.tracks)) {
    const bone = boneIndex.get(boneName);
    if (bone === undefined) {
      onWarn?.(`clip "${name}": el hueso "${boneName}" no existe`);
      continue;
    }
    const keys = [...def.tracks[boneName]].sort((a, b) => a.t - b.t);
    for (const [prop, ch] of CHANNEL_KEYS) {
      const t: number[] = [];
      const v: number[] = [];
      const e: Easing[] = [];
      for (const key of keys) {
        let value = key[prop] as number | undefined;
        // `s` es el atajo para sx y sy; un sx/sy explícito en la misma clave tiene preferencia.
        if (value === undefined && key.s !== undefined && (ch === CH_SX || ch === CH_SY)) value = key.s;
        if (value === undefined) continue;
        t.push(Math.min(1, Math.max(0, key.t)));
        v.push(value);
        e.push(easing(key.ease));
      }
      if (t.length > 0) channels.push({ slot: bone * POSE_STRIDE + ch, t, v, e });
    }
  }
  const events = (def.events ?? [])
    .map((ev) => ({ t: Math.min(1, Math.max(0, ev.t)), name: ev.name as string }))
    .sort((a, b) => a.t - b.t);
  return {
    name,
    duration: Math.max(1, def.duration),
    loop: def.loop === true,
    hold: def.hold === true,
    channels,
    events,
    breath: def.breath ?? 1,
    look: def.look ?? 1,
    blink: def.blink ?? true,
  };
}

/** Valor de un canal en el instante normalizado `t`. Fuera de sus claves mantiene la más cercana. */
export function sampleChannel(ch: Channel, t: number): number {
  const times = ch.t;
  const last = times.length - 1;
  if (t <= times[0]) return ch.v[0];
  if (t >= times[last]) return ch.v[last];
  let i = 1;
  while (times[i] < t) i++;
  const t0 = times[i - 1];
  const span = times[i] - t0;
  if (span <= 0) return ch.v[i];
  const k = ch.e[i]((t - t0) / span);
  return ch.v[i - 1] + (ch.v[i] - ch.v[i - 1]) * k;
}

/** Deja una pose en neutro. */
export function resetPose(pose: Float32Array): void {
  for (let i = 0; i < pose.length; i += POSE_STRIDE) {
    pose[i] = 0;
    pose[i + 1] = 0;
    pose[i + 2] = 0;
    pose[i + 3] = 1;
    pose[i + 4] = 1;
    pose[i + 5] = 1;
  }
}

/** Escribe en `out` la pose del clip en el instante normalizado `t` (0–1). */
export function sampleClip(clip: CompiledClip, t: number, out: Float32Array): void {
  resetPose(out);
  const channels = clip.channels;
  for (let i = 0; i < channels.length; i++) {
    const ch = channels[i];
    out[ch.slot] = sampleChannel(ch, t);
  }
}

/** Mezcla lineal de dos poses: out = a + (b − a) · k. `out` puede ser `b`. */
export function blendPose(a: Float32Array, b: Float32Array, k: number, out: Float32Array): void {
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * k;
}

/**
 * Llama a `emit` por cada evento del clip en el intervalo (from, to] (instantes normalizados).
 * Para que un evento en t = 0 salte al empezar, se arranca con from < 0.
 */
export function eventsBetween(clip: CompiledClip, from: number, to: number, emit: (name: string) => void): void {
  const events = clip.events;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.t > to) break;
    if (ev.t > from) emit(ev.name);
  }
}

/** Instante normalizado del primer evento con ese nombre, o `fallback` si el clip no lo emite. */
export function eventTime(clip: CompiledClip, name: string, fallback: number): number {
  for (const ev of clip.events) if (ev.name === name) return ev.t;
  return fallback;
}
