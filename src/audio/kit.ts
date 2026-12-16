/**
 * «Kit» de síntesis: las piezas con las que se construyen las recetas de efectos
 * (osciladores con barrido, FM, ruido filtrado, envolventes, saturación, bitcrush, eco).
 *
 * Reglas que el kit garantiza por construcción, para que ninguna receta pueda saltárselas:
 *  - Toda fuente pasa por una envolvente que empieza y acaba en cero, con ataque ≥ 3 ms y
 *    relajación ≥ 5 ms: no hay clics.
 *  - Toda fuente tiene hora de parada: ninguna voz suena para siempre.
 *  - Todo nodo creado queda registrado: al terminar la voz se desconecta entero (sin fugas).
 *
 * Los tiempos de las recetas son segundos relativos al inicio de la voz (`at`); las curvas son
 * un valor fijo o puntos [segundos desde el inicio de la nota, valor].
 */
import { mulberry32 } from './rng';

export type Pt = readonly [number, number];
/** Valor fijo o automatización por puntos [segundos desde el inicio de la nota, valor]. */
export type Curve = number | readonly Pt[];

export const MIN_ATTACK = 0.003;
export const MIN_RELEASE = 0.005;
/** Las fuentes se paran un poco después de que su envolvente llegue a cero. */
const STOP_MARGIN = 0.012;
const NOISE_SECONDS = 1.5;

type Samples = Float32Array<ArrayBuffer>;

// ── Curvas y tablas compartidas (se crean la primera vez que se usan, nunca al importar) ──

/** Programa una curva en un AudioParam. Entre puntos positivos la rampa es exponencial (natural para Hz). */
export function applyCurve(param: AudioParam, t0: number, curve: Curve, scale = 1): void {
  if (typeof curve === 'number') {
    param.setValueAtTime(curve * scale, t0);
    return;
  }
  let prev = 0;
  for (let i = 0; i < curve.length; i++) {
    const [dt, raw] = curve[i]!;
    const v = raw * scale;
    if (i === 0) {
      param.setValueAtTime(v, t0);
      if (dt > 0) param.setValueAtTime(v, t0 + dt);
    } else if (v > 0 && prev > 0) {
      param.exponentialRampToValueAtTime(v, t0 + dt);
    } else {
      param.linearRampToValueAtTime(v, t0 + dt);
    }
    prev = v;
  }
}

export function firstValue(curve: Curve): number {
  return typeof curve === 'number' ? curve : curve[0]![1];
}

export function scaleCurve(curve: Curve, k: number): Curve {
  return typeof curve === 'number' ? curve * k : curve.map(([t, v]) => [t, v * k] as const);
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Ruido blanco determinista, un búfer por contexto. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseCache.get(ctx);
  if (!buffer) {
    const length = Math.floor(ctx.sampleRate * NOISE_SECONDS);
    buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const rand = mulberry32(0x5eed);
    for (let i = 0; i < length; i++) data[i] = rand() * 2 - 1;
    noiseCache.set(ctx, buffer);
  }
  return buffer;
}

const shaperCache = new Map<string, Samples>();
const SHAPER_POINTS = 2049;

/** Saturación suave (tanh). `amount` ≥ 1: cuanto mayor, más armónicos. Normalizada: ±1 → ±1. */
export function driveCurve(amount: number): Samples {
  const key = `drive:${amount}`;
  let curve = shaperCache.get(key);
  if (!curve) {
    curve = new Float32Array(SHAPER_POINTS);
    const norm = Math.tanh(amount);
    for (let i = 0; i < SHAPER_POINTS; i++) {
      const x = (i / (SHAPER_POINTS - 1)) * 2 - 1;
      curve[i] = Math.tanh(amount * x) / norm;
    }
    shaperCache.set(key, curve);
  }
  return curve;
}

/**
 * Bitcrush de amplitud: cuantiza a `levels` escalones por lado. El cuantizador es «mid-tread»
 * (el cero se queda en cero), así que el silencio sigue siendo silencio y no mete continua.
 */
export function crushCurve(levels: number): Samples {
  const key = `crush:${levels}`;
  let curve = shaperCache.get(key);
  if (!curve) {
    curve = new Float32Array(SHAPER_POINTS);
    for (let i = 0; i < SHAPER_POINTS; i++) {
      const x = (i / (SHAPER_POINTS - 1)) * 2 - 1;
      curve[i] = Math.round(x * levels) / levels;
    }
    shaperCache.set(key, curve);
  }
  return curve;
}

// ── Opciones de las piezas ───────────────────────────────────────────────────────────────

export interface EnvOpts {
  /** Ataque en segundos (mínimo 3 ms). */
  a?: number;
  /** Relajación final en segundos (mínimo 5 ms). */
  r?: number;
  /**
   * 'perc' (por defecto): sube y cae exponencialmente durante toda la nota.
   * 'flat': sube, se mantiene y suelta.
   */
  shape?: 'perc' | 'flat';
  /** 'perc': nivel relativo al que llega la caída justo antes de soltar (0,01 = −40 dB). */
  floor?: number;
  /** 'perc': segundos que aguanta en el pico antes de caer. */
  hold?: number;
  /**
   * Envolvente a medida: puntos [fracción de la nota 0–1, nivel 0–1] unidos con rampas lineales.
   * Siempre empieza y acaba en cero. Sustituye a `shape`.
   */
  pts?: readonly Pt[];
}

interface FilterOpts {
  /** Paso bajo (Hz). */
  lp?: Curve;
  /** Paso alto (Hz). */
  hp?: Curve;
  /** Paso banda (Hz). */
  bp?: Curve;
  /** Resonancia del paso banda (o del único filtro que haya). */
  q?: number;
}

export interface ToneOpts extends EnvOpts, FilterOpts {
  type?: OscillatorType;
  /** Inicio, en segundos desde el comienzo de la voz. */
  at?: number;
  /** Duración total de la nota, relajación incluida. */
  dur: number;
  /** Frecuencia (Hz). */
  f: Curve;
  /** Nivel de pico. */
  gain?: number;
  /** Desafinación fija en cents. */
  detune?: number;
  /** Vibrato: oscilación de tono en cents. */
  vib?: { rate: Curve; cents: number; delay?: number };
  /** FM: moduladora a `ratio`×f con desviación `index`×(frecuencia de la moduladora). */
  fm?: { ratio: number; index: Curve; type?: OscillatorType };
  /** Trémolo: modulación de amplitud, `depth` 0–1. */
  trem?: { rate: Curve; depth: number; type?: OscillatorType };
  /** Saturación (≥ 1). */
  drive?: number;
  /** Bitcrush: escalones de cuantización por lado (menos = más sucio). */
  crush?: number;
  /** Destino; por defecto, la salida de la voz. */
  to?: AudioNode;
}

export interface NoiseOpts extends EnvOpts, FilterOpts {
  at?: number;
  dur: number;
  gain?: number;
  trem?: { rate: Curve; depth: number; type?: OscillatorType };
  drive?: number;
  to?: AudioNode;
}

export interface ToneNodes {
  osc: OscillatorNode;
  env: GainNode;
  filters: BiquadFilterNode[];
}

export interface KitOptions {
  /** 0–1: energía pedida por quien lanza el sonido. Las recetas pueden usarla para añadir capas. */
  intensity?: number;
  /** Multiplicador de afinación (1 = exacta). Sirve para que los sonidos repetidos no suenen clónicos. */
  rate?: number;
  /** Semilla del azar interno de la receta. */
  seed?: number;
}

export class Kit {
  readonly ctx: BaseAudioContext;
  /** Salida de la voz: todo lo que crea el kit acaba aquí. */
  readonly out: AudioNode;
  /** Hora de inicio de la voz, en el reloj del contexto. */
  readonly t0: number;
  readonly intensity: number;
  readonly rate: number;
  /** Azar determinista en [0, 1). */
  readonly rand: () => number;

  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private lastStop: number;
  private tail = 0;

  constructor(ctx: BaseAudioContext, out: AudioNode, t0: number, opts: KitOptions = {}) {
    this.ctx = ctx;
    this.out = out;
    this.t0 = t0;
    this.intensity = opts.intensity ?? 1;
    this.rate = opts.rate ?? 1;
    this.rand = mulberry32(opts.seed ?? 1);
    this.lastStop = t0;
  }

  // ── Bloques básicos ─────────────────────────────────────────────────────────────────

  /** Registra un nodo para desconectarlo al terminar la voz. */
  track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  gain(value = 1): GainNode {
    const g = this.track(this.ctx.createGain());
    g.gain.value = value;
    return g;
  }

  /** Filtro. Las frecuencias siguen la afinación de la voz (`rate`). */
  filter(type: BiquadFilterType, f: Curve, q = 0.707, at = 0): BiquadFilterNode {
    const node = this.track(this.ctx.createBiquadFilter());
    node.type = type;
    node.Q.value = q;
    const clamped = clampCurve(scaleCurve(f, this.rate), 20, this.ctx.sampleRate * 0.45);
    node.frequency.value = firstValue(clamped);
    applyCurve(node.frequency, this.t0 + at, clamped);
    return node;
  }

  /** Oscilador ya programado: arranca en `at` y se para al acabar `dur`. */
  osc(type: OscillatorType, f: Curve, at: number, dur: number, scaled = true): OscillatorNode {
    const node = this.track(this.ctx.createOscillator());
    node.type = type;
    const curve = scaled ? scaleCurve(f, this.rate) : f;
    node.frequency.value = firstValue(curve);
    applyCurve(node.frequency, this.t0 + at, curve);
    this.run(node, at, dur);
    return node;
  }

  /** Fuente de ruido blanco ya programada. */
  noiseSource(at: number, dur: number): AudioBufferSourceNode {
    const node = this.track(this.ctx.createBufferSource());
    const buffer = noiseBuffer(this.ctx);
    node.buffer = buffer;
    node.loop = true;
    // Cada ráfaga arranca en un punto distinto del búfer: dos ruidos nunca son la misma muestra.
    const offset = this.rand() * Math.max(0, buffer.duration - 0.05);
    const start = this.t0 + Math.max(0, at);
    node.start(start, offset);
    this.scheduleStop(node, start + dur + STOP_MARGIN);
    return node;
  }

  /** Envolvente: un GainNode que va de cero a `peak` y vuelve a cero dentro de `dur`. */
  env(at: number, dur: number, peak: number, o: EnvOpts = {}): GainNode {
    const g = this.gain(0);
    const p = g.gain;
    const t = this.t0 + Math.max(0, at);
    const a = Math.max(MIN_ATTACK, o.a ?? 0.004);
    const r = Math.max(MIN_RELEASE, o.r ?? 0.008);
    const d = Math.max(dur, a + r + 0.001);
    p.setValueAtTime(0, t);
    if (o.pts) {
      // Los puntos se recortan para respetar el ataque y la relajación mínimos.
      const lo = MIN_ATTACK / d;
      const hi = 1 - MIN_RELEASE / d;
      let last = 0;
      for (const [frac, level] of o.pts) {
        const x = Math.min(hi, Math.max(lo, frac, last));
        p.linearRampToValueAtTime(Math.max(0, level) * peak, t + x * d);
        last = x;
      }
      p.linearRampToValueAtTime(0, t + d);
    } else if (o.shape === 'flat') {
      p.linearRampToValueAtTime(peak, t + a);
      p.setValueAtTime(peak, t + d - r);
      p.linearRampToValueAtTime(0, t + d);
    } else {
      const hold = Math.min(o.hold ?? 0, Math.max(0, d - a - r - 0.001));
      p.linearRampToValueAtTime(peak, t + a);
      if (hold > 0) p.setValueAtTime(peak, t + a + hold);
      p.exponentialRampToValueAtTime(Math.max(1e-5, peak * (o.floor ?? 0.01)), t + d - r);
      p.linearRampToValueAtTime(0, t + d);
    }
    return g;
  }

  /** Oscilador lento (o no tan lento) que modula un parámetro: vibrato, trémolo, barrido de filtro. */
  lfo(rate: Curve, depth: number, at: number, dur: number, target: AudioParam, type: OscillatorType = 'sine'): void {
    const osc = this.osc(type, rate, at, dur, false);
    const amount = this.gain(depth);
    osc.connect(amount);
    amount.connect(target);
  }

  shaper(kind: 'drive' | 'crush', amount: number): WaveShaperNode {
    const node = this.track(this.ctx.createWaveShaper());
    node.curve = kind === 'drive' ? driveCurve(amount) : crushCurve(amount);
    return node;
  }

  /**
   * Eco con realimentación (barato: una línea de retardo y un filtro). Devuelve el nodo de
   * entrada; lo que entra sale seco por la voz y además alimenta el eco.
   */
  echo(time: number, feedback: number, wet = 0.4, tone = 3200): GainNode {
    const input = this.gain(1);
    const delay = this.track(this.ctx.createDelay(1));
    delay.delayTime.value = time;
    const damp = this.filter('lowpass', tone);
    const fb = this.gain(Math.min(0.85, feedback));
    const wetGain = this.gain(wet);
    input.connect(this.out);
    input.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    damp.connect(wetGain);
    wetGain.connect(this.out);
    // Cola: repeticiones hasta que el eco cae ~46 dB.
    const repeats = Math.ceil(Math.log(0.005) / Math.log(Math.max(0.05, Math.min(0.85, feedback))));
    this.tail = Math.max(this.tail, time * (repeats + 1));
    return input;
  }

  /** Conecta en serie `a → b → c …` y el último a la salida de la voz. Devuelve el primero. */
  through<T extends AudioNode>(first: T, ...rest: AudioNode[]): T {
    let prev: AudioNode = first;
    for (const node of rest) {
      prev.connect(node);
      prev = node;
    }
    prev.connect(this.out);
    return first;
  }

  // ── Piezas de alto nivel ────────────────────────────────────────────────────────────

  /** Una nota de oscilador con todo lo opcional: barrido, vibrato, FM, filtro, saturación, trémolo. */
  tone(o: ToneOpts): ToneNodes {
    const at = Math.max(0, o.at ?? 0);
    const osc = this.osc(o.type ?? 'sine', o.f, at, o.dur);
    if (o.detune) osc.detune.value = o.detune;
    if (o.vib) {
      const delay = Math.min(o.vib.delay ?? 0, o.dur * 0.8);
      this.lfo(o.vib.rate, o.vib.cents, at + delay, o.dur - delay, osc.detune);
    }
    if (o.fm) {
      const modFreq = firstValue(o.f) * this.rate * o.fm.ratio;
      const mod = this.osc(o.fm.type ?? 'sine', scaleCurve(o.f, o.fm.ratio), at, o.dur);
      const depth = this.gain(0);
      applyCurve(depth.gain, this.t0 + at, o.fm.index, modFreq);
      mod.connect(depth);
      depth.connect(osc.frequency);
    }
    const env = this.env(at, o.dur, o.gain ?? 0.3, o);
    const filters = this.insert(osc, env, o, at);
    this.finishChain(env, o, at, o.dur);
    return { osc, env, filters };
  }

  /** Una ráfaga de ruido filtrado. */
  noise(o: NoiseOpts): { env: GainNode; filters: BiquadFilterNode[] } {
    const at = Math.max(0, o.at ?? 0);
    const src = this.noiseSource(at, o.dur);
    const env = this.env(at, o.dur, o.gain ?? 0.3, o);
    const filters = this.insert(src, env, o, at);
    this.finishChain(env, o, at, o.dur);
    return { env, filters };
  }

  /** Campana FM: ataque brillante que se apaga hacia un seno puro. */
  bell(at: number, f: number, dur: number, gain: number, ratio = 3.5, index = 2.2, to?: AudioNode): ToneNodes {
    return this.tone({
      at,
      f,
      dur,
      gain,
      to,
      a: 0.003,
      r: 0.02,
      floor: 0.004,
      fm: { ratio, index: [[0, index], [dur * 0.55, index * 0.04]] },
    });
  }

  /** Golpe grave: seno que cae de `f0` a `f1`. */
  thump(at: number, f0: number, f1: number, dur: number, gain: number, drive?: number, to?: AudioNode): ToneNodes {
    return this.tone({ at, dur, gain, drive, to, f: [[0, f0], [dur * 0.6, f1]], a: 0.003, r: 0.02, floor: 0.006 });
  }

  /** Chasquido muy corto de ruido en banda. */
  click(at: number, f: number, gain: number, q = 1.5, dur = 0.018): void {
    this.noise({ at, dur, gain, bp: f, q, a: 0.003, r: 0.006 });
  }

  // ── Ciclo de vida ───────────────────────────────────────────────────────────────────

  /** Hora (reloj del contexto) en la que la voz ha terminado del todo, colas de eco incluidas. */
  get end(): number {
    return this.lastStop + this.tail;
  }

  /** Para todas las fuentes en `when` (para robar la voz o al cerrar). */
  stop(when: number): void {
    for (const src of this.sources) {
      try {
        src.stop(when);
      } catch {
        // Ya había terminado: nada que parar.
      }
    }
  }

  /** Desconecta todos los nodos de la voz. */
  dispose(): void {
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Un nodo ya desconectado no es un problema.
      }
    }
    this.nodes.length = 0;
    this.sources.length = 0;
  }

  get nodeCount(): number {
    return this.nodes.length;
  }

  // ── Interno ─────────────────────────────────────────────────────────────────────────

  private run(node: OscillatorNode, at: number, dur: number): void {
    const start = this.t0 + Math.max(0, at);
    node.start(start);
    this.scheduleStop(node, start + Math.max(dur, MIN_ATTACK + MIN_RELEASE) + STOP_MARGIN);
  }

  private scheduleStop(node: AudioScheduledSourceNode, when: number): void {
    node.stop(when);
    this.sources.push(node);
    if (when > this.lastStop) this.lastStop = when;
  }

  /** Coloca saturación, bitcrush y filtros entre la fuente y la envolvente. */
  private insert(src: AudioNode, env: GainNode, o: FilterOpts & { drive?: number; crush?: number }, at: number): BiquadFilterNode[] {
    let prev: AudioNode = src;
    const link = (node: AudioNode): void => {
      prev.connect(node);
      prev = node;
    };
    if (o.drive) link(this.shaper('drive', o.drive));
    if (o.crush) link(this.shaper('crush', o.crush));
    const filters: BiquadFilterNode[] = [];
    const only = Number(o.hp !== undefined) + Number(o.bp !== undefined) + Number(o.lp !== undefined) === 1;
    const add = (type: BiquadFilterType, f: Curve | undefined, resonant: boolean): void => {
      if (f === undefined) return;
      const node = this.filter(type, f, resonant && o.q !== undefined ? o.q : 0.707, at);
      filters.push(node);
      link(node);
    };
    add('highpass', o.hp, only);
    add('bandpass', o.bp, true);
    add('lowpass', o.lp, only);
    prev.connect(env);
    return filters;
  }

  private finishChain(env: GainNode, o: { trem?: { rate: Curve; depth: number; type?: OscillatorType }; to?: AudioNode }, at: number, dur: number): void {
    let last: AudioNode = env;
    if (o.trem) {
      const depth = Math.min(1, Math.max(0, o.trem.depth));
      const am = this.gain(1 - depth / 2);
      this.lfo(o.trem.rate, depth / 2, at, dur, am.gain, o.trem.type ?? 'sine');
      env.connect(am);
      last = am;
    }
    last.connect(o.to ?? this.out);
  }
}

function clampCurve(curve: Curve, lo: number, hi: number): Curve {
  const clamp = (v: number): number => Math.min(hi, Math.max(lo, v));
  return typeof curve === 'number' ? clamp(curve) : curve.map(([t, v]) => [t, clamp(v)] as const);
}
