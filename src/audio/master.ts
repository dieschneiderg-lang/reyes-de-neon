/**
 * Cadena de máster: dos buses (efectos y música) → silencio → compresor → limitador → salida.
 *
 *   sfxBus ─┐
 *           ├→ mute → compresor → ajuste → limitador (WaveShaper) → destino
 * musicBus ─┘
 *
 * El compresor pega la mezcla y hace que la música ceda un poco cuando suena algo gordo.
 * El limitador final es una curva de saturación suave: es lineal hasta 0,7 y a partir de ahí
 * dobla hasta un techo de 0,977. Un WaveShaper recorta la entrada a los extremos de su curva,
 * así que el techo es una garantía estructural: pase lo que pase, la salida no llega a 1,0.
 */

type Samples = Float32Array<ArrayBuffer>;

/** Volumen por defecto de cada bus (posición del deslizador, 0–1). */
export const DEFAULT_VOLUMES = { sfx: 0.8, music: 0.6 } as const;

/** A partir de aquí el limitador empieza a doblar. */
export const LIMITER_KNEE = 0.7;
/** La salida nunca supera este valor. */
export const LIMITER_CEILING = 0.98;
/** El limitador admite entradas de hasta ±2 (+6 dBFS) antes de recortar en seco. */
const LIMITER_RANGE = 2;
const LIMITER_POINTS = 4097;

/**
 * El DynamicsCompressor de los navegadores aplica por su cuenta una ganancia de compensación
 * que depende de umbral, codo y ratio. Con los ajustes de abajo, Chromium sube +3,6 dB todo lo
 * que queda bajo el umbral (medido con dev/audio/measure.cjs); este ajuste lo devuelve a su sitio
 * para que un sonido suelto salga al nivel con el que se diseñó.
 */
export const COMPRESSOR_TRIM = 0.66;

const VOLUME_SMOOTHING = 0.015;

/** Curva del limitador sobre la entrada x (en unidades reales, no las de la tabla). */
export function limit(x: number): number {
  const ax = Math.abs(x);
  if (ax <= LIMITER_KNEE) return x;
  const room = LIMITER_CEILING - LIMITER_KNEE;
  const y = LIMITER_KNEE + room * (1 - Math.exp(-(ax - LIMITER_KNEE) / room));
  return x < 0 ? -y : y;
}

let limiterTable: Samples | null = null;

function limiterCurve(): Samples {
  if (!limiterTable) {
    limiterTable = new Float32Array(LIMITER_POINTS);
    for (let i = 0; i < LIMITER_POINTS; i++) {
      const u = (i / (LIMITER_POINTS - 1)) * 2 - 1;
      limiterTable[i] = limit(u * LIMITER_RANGE);
    }
  }
  return limiterTable;
}

/** Deslizador 0–1 → ganancia. Ley cuadrática: el recorrido del deslizador se percibe uniforme. */
export function volumeToGain(v: number): number {
  const x = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  return x * x;
}

export interface Master {
  readonly sfxBus: GainNode;
  readonly musicBus: GainNode;
  setSfxVolume(v: number, at: number): void;
  setMusicVolume(v: number, at: number): void;
  setMuted(muted: boolean, at: number): void;
  dispose(): void;
}

export interface MasterOptions {
  sfx: number;
  music: number;
  muted?: boolean;
  /** false = sin compresor ni limitador (solo para medir las recetas en crudo). */
  dynamics?: boolean;
}

export function buildMaster(ctx: BaseAudioContext, o: MasterOptions): Master {
  const sfxBus = ctx.createGain();
  const musicBus = ctx.createGain();
  const mute = ctx.createGain();
  sfxBus.gain.value = volumeToGain(o.sfx);
  musicBus.gain.value = volumeToGain(o.music);
  mute.gain.value = o.muted ? 0 : 1;
  sfxBus.connect(mute);
  musicBus.connect(mute);

  const nodes: AudioNode[] = [sfxBus, musicBus, mute];
  if (o.dynamics === false) {
    mute.connect(ctx.destination);
  } else {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const trim = ctx.createGain();
    // El ajuste también reescala la señal al rango de la tabla del limitador.
    trim.gain.value = COMPRESSOR_TRIM / LIMITER_RANGE;
    const limiter = ctx.createWaveShaper();
    limiter.curve = limiterCurve();
    limiter.oversample = 'none';
    mute.connect(comp);
    comp.connect(trim);
    trim.connect(limiter);
    limiter.connect(ctx.destination);
    nodes.push(comp, trim, limiter);
  }

  const glide = (param: AudioParam, target: number, at: number): void => {
    param.setTargetAtTime(target, at, VOLUME_SMOOTHING);
  };

  return {
    sfxBus,
    musicBus,
    setSfxVolume: (v, at) => glide(sfxBus.gain, volumeToGain(v), at),
    setMusicVolume: (v, at) => glide(musicBus.gain, volumeToGain(v), at),
    setMuted: (muted, at) => glide(mute.gain, muted ? 0 : 1, at),
    dispose: () => {
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          // Ya estaba desconectado.
        }
      }
    },
  };
}
