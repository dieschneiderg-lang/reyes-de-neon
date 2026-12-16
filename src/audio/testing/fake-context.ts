/**
 * Contexto de audio falso para pruebas en Node: lleva la cuenta de nodos creados, conectados y
 * desconectados, y un reloj que se avanza a mano (`advance`), disparando `onended` de las fuentes
 * que ya han terminado. No genera sonido: sirve para probar planificación, ciclo de vida y fugas.
 */

export class FakeParam {
  value = 0;
  events = 0;
  setValueAtTime(v: number): this {
    this.value = v;
    this.events++;
    return this;
  }
  linearRampToValueAtTime(): this {
    this.events++;
    return this;
  }
  exponentialRampToValueAtTime(): this {
    this.events++;
    return this;
  }
  setTargetAtTime(): this {
    this.events++;
    return this;
  }
  setValueCurveAtTime(): this {
    this.events++;
    return this;
  }
  cancelScheduledValues(): this {
    return this;
  }
}

export class FakeNode {
  connections = new Set<FakeNode>();
  disconnected = false;
  onended: (() => void) | null = null;
  startTime: number | null = null;
  stopTime: number | null = null;
  ended = false;
  buffer: unknown = null;
  loop = false;
  type = '';
  curve: unknown = null;
  oversample = '';
  private readonly params = new Map<string, FakeParam>();
  constructor(
    readonly ctx: FakeContext,
    readonly kind: string,
  ) {
    // Cualquier AudioParam que se pida existe.
    const proxy = new Proxy(this, {
      get: (target, prop, receiver) => {
        if (prop in target || typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
        if (['gain', 'frequency', 'detune', 'Q', 'pan', 'delayTime', 'threshold', 'knee', 'ratio', 'attack', 'release'].includes(prop)) {
          let p = target.params.get(prop);
          if (!p) target.params.set(prop, (p = new FakeParam()));
          return p;
        }
        return undefined;
      },
    });
    ctx.nodes.push(proxy);
    return proxy;
  }
  connect(to: FakeNode | FakeParam): FakeNode | FakeParam {
    if (to instanceof FakeNode) this.connections.add(to);
    return to;
  }
  disconnect(): void {
    this.connections.clear();
    this.disconnected = true;
  }
  start(t = 0): void {
    this.startTime = t;
  }
  stop(t = 0): void {
    this.stopTime = this.stopTime === null ? t : Math.min(this.stopTime, t);
  }
}

export class FakeContext {
  currentTime = 0;
  sampleRate = 44100;
  state: 'running' | 'suspended' | 'closed' = 'running';
  nodes: FakeNode[] = [];
  destination = new FakeNode(this, 'destination');
  constructor() {
    this.nodes.length = 0;
    this.nodes.push(this.destination);
  }
  private make(kind: string): FakeNode {
    return new FakeNode(this, kind);
  }
  createGain = () => this.make('gain');
  createOscillator = () => this.make('osc');
  createBiquadFilter = () => this.make('biquad');
  createBufferSource = () => this.make('source');
  createDelay = () => this.make('delay');
  createStereoPanner = () => this.make('panner');
  createWaveShaper = () => this.make('shaper');
  createDynamicsCompressor = () => this.make('comp');
  createBuffer(_ch: number, length: number): { getChannelData(): Float32Array } {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
  async resume(): Promise<void> {
    this.state = 'running';
  }
  async suspend(): Promise<void> {
    this.state = 'suspended';
  }
  async close(): Promise<void> {
    this.state = 'closed';
  }

  /** Avanza el reloj y dispara `onended` de las fuentes cuya hora de parada ya ha pasado. */
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const n of this.nodes) {
      if (!n.ended && n.stopTime !== null && n.stopTime <= this.currentTime) {
        n.ended = true;
        n.onended?.();
      }
    }
  }

  /** Nodos creados que siguen conectados a algo o a la espera de terminar (excluye máster y destino). */
  liveCount(kinds?: readonly string[]): number {
    return this.nodes.filter((n) => !n.disconnected && n.kind !== 'destination' && (!kinds || kinds.includes(n.kind))).length;
  }
}

/** Temporizador falso: `fire()` ejecuta una vuelta. */
export class FakeTimer {
  callbacks = new Map<number, () => void>();
  private next = 1;
  setInterval = (fn: () => void): number => {
    const id = this.next++;
    this.callbacks.set(id, fn);
    return id;
  };
  clearInterval = (h: unknown): void => {
    this.callbacks.delete(h as number);
  };
  get active(): number {
    return this.callbacks.size;
  }
  fire(): void {
    for (const fn of [...this.callbacks.values()]) fn();
  }
}

export function asCtx(c: FakeContext): BaseAudioContext {
  return c as unknown as BaseAudioContext;
}
