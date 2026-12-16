/**
 * Una voz de efecto: la receta montada sobre su cadena de salida
 *
 *   [nodos de la receta] → ganancia de voz → (paso bajo de brillo) → (panorama) → bus
 *
 * y con su ciclo de vida: avisa al terminar, se puede cortar con un fundido corto (robo de voz)
 * y al acabar desconecta todos sus nodos.
 */
import type { SfxId } from '../shared/sfx';
import { Kit, noiseBuffer } from './kit';
import { RECIPES } from './recipes';
import { LEVELS, PROTECTED } from './recipes/levels';
import { hashSeed } from './rng';
import type { PoolVoice } from './voices';

/** Intensidad con la que suena un efecto si quien lo lanza no dice nada. */
export const DEFAULT_INTENSITY = 0.8;
/** Fundido con el que se corta una voz robada: lo bastante largo para no hacer clic. */
export const STEAL_FADE = 0.012;

export function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/** La intensidad escala el volumen: 0 → −8 dB, 1 → 0 dB. */
export function intensityGain(intensity: number): number {
  return 0.4 + 0.6 * clamp01(intensity);
}

/** …y el brillo: 0 → paso bajo a 1,8 kHz (apagado), 1 → 19 kHz (abierto del todo). */
export function intensityCutoff(intensity: number): number {
  return 1800 * 2 ** (3.4 * clamp01(intensity));
}

export interface SfxVoiceOptions {
  /** Hora de inicio en el reloj del contexto. */
  time: number;
  intensity?: number;
  /** −1 (izquierda) … 1 (derecha). */
  pan?: number;
  /** Multiplicador de afinación. */
  rate?: number;
  /** Se llama una vez, cuando la voz ha terminado (sola o robada) y ya está desconectada. */
  onEnded?: (voice: SfxVoice) => void;
}

export interface SfxVoice extends PoolVoice {
  readonly id: SfxId;
  /** Número de nodos de audio que ha creado la voz (para diagnóstico). */
  readonly nodeCount: number;
  /** Corta la voz con un fundido corto a partir de `at`. */
  kill(at: number): void;
  /** Limpieza inmediata, sin fundido: para voces que ya han terminado y al cerrar el audio. */
  release(): void;
}

/** Monta y programa un efecto. Los nodos quedan vivos hasta que la voz termina. */
export function startSfxVoice(ctx: BaseAudioContext, bus: AudioNode, id: SfxId, o: SfxVoiceOptions): SfxVoice {
  const intensity = clamp01(o.intensity ?? DEFAULT_INTENSITY);
  const level = LEVELS[id] * intensityGain(intensity);

  const voiceGain = ctx.createGain();
  voiceGain.gain.value = level;
  const chain: AudioNode[] = [voiceGain];
  let tail: AudioNode = voiceGain;

  const cutoff = intensityCutoff(intensity);
  if (cutoff < 16000) {
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = cutoff;
    tone.Q.value = 0.5;
    tail.connect(tone);
    chain.push(tone);
    tail = tone;
  }
  const pan = Number.isFinite(o.pan) ? Math.min(1, Math.max(-1, o.pan as number)) : 0;
  if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    tail.connect(panner);
    chain.push(panner);
    tail = panner;
  }
  tail.connect(bus);

  const kit = new Kit(ctx, voiceGain, o.time, { intensity, rate: o.rate ?? 1, seed: hashSeed(id) });
  RECIPES[id](kit);
  const nodeCount = kit.nodeCount + chain.length + 2;
  let end = kit.end;

  // Centinela mudo: una fuente que termina justo cuando acaba la voz (colas de eco incluidas)
  // y cuyo evento `ended` dispara la limpieza.
  const sentinel = ctx.createBufferSource();
  sentinel.buffer = noiseBuffer(ctx);
  sentinel.loop = true;
  const silence = ctx.createGain();
  silence.gain.value = 0;
  sentinel.connect(silence);
  silence.connect(voiceGain);
  sentinel.start(o.time);
  sentinel.stop(end);

  let finished = false;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    sentinel.onended = null;
    kit.stop(0);
    kit.dispose();
    for (const node of [sentinel, silence, ...chain]) {
      try {
        node.disconnect();
      } catch {
        // Ya estaba desconectado.
      }
    }
    o.onEnded?.(voice);
  };
  sentinel.onended = finish;

  const voice: SfxVoice = {
    id,
    start: o.time,
    get end() {
      return end;
    },
    priority: PROTECTED.has(id) ? 1 : 0,
    nodeCount,
    kill(at: number): void {
      if (finished) return;
      const t = Math.max(0, at);
      voiceGain.gain.setValueAtTime(level, t);
      voiceGain.gain.linearRampToValueAtTime(0, t + STEAL_FADE);
      kit.stop(t + STEAL_FADE + 0.004);
      end = Math.min(end, t + STEAL_FADE + 0.008);
      try {
        sentinel.stop(end);
      } catch {
        finish();
      }
    },
    release: finish,
  };
  return voice;
}
