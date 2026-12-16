/**
 * Transporte en memoria para tests: un «servidor de señalización» de mentira y canales entre
 * objetos del mismo proceso, con latencia, pérdida y cortes controlables.
 *
 * Imita lo que importa de la red real:
 *  - los mensajes viajan serializados (JSON) y llegan en orden tras `latencyMs` (+ `jitterMs`);
 *  - un corte (`cut`) mata los canales EN SILENCIO (nadie recibe `close`, como cuando un móvil
 *    pierde la cobertura) y tira la señalización; al volver (`heal`) los canales viejos NO resucitan;
 *  - un atasco (`stall`/`resume`) retiene los mensajes y los entrega después, como hace SCTP
 *    cuando la red se va unos segundos y vuelve;
 *  - pedir un id que no existe tarda `expireMs` en contestar «peer-unavailable», como PeerServer.
 *
 * Usa `setTimeout` y `Date.now()`, así que con los relojes simulados de Vitest es determinista.
 */
import { Emitter } from '../shared/emitter';
import { decodeFrame, encodeFrame } from './protocol';
import type { NetMessage } from './protocol';
import type { Channel, ChannelEvents, Transport, TransportEvents, TransportFactory, TransportRole } from './transport';

export interface MemoryNetworkOptions {
  /** Latencia por trayecto, en ms. */
  latencyMs?: number;
  /** Variación al azar que se suma a la latencia (el orden de llegada se conserva). */
  jitterMs?: number;
  /** Probabilidad [0, 1] de perder un mensaje en un canal vivo. Un canal real no pierde: es para castigar al protocolo. */
  lossRate?: number;
  /** Lo que tarda en contestar el servidor de señalización. */
  signalDelayMs?: number;
  /** Lo que tarda la señalización en avisar de que el destino no existe. */
  expireMs?: number;
  rng?: () => number;
}

export interface FrameInfo {
  /** Etiqueta del transporte que envía y del que recibe ('T1', 'T2'…). */
  from: string;
  to: string;
}

interface Link {
  a: MemoryChannel;
  b: MemoryChannel;
  /** Muerto en silencio: todo lo que se envía se pierde y nadie se entera. */
  dead: boolean;
  held: Array<{ to: MemoryChannel; raw: unknown }>;
}

export class MemoryNetwork {
  latencyMs: number;
  jitterMs: number;
  lossRate: number;
  signalDelayMs: number;
  expireMs: number;
  /**
   * Intercepta cada mensaje antes de entregarlo. Devuelve el texto a entregar (puede alterarlo)
   * o `null` para perderlo.
   */
  tap: ((frame: string, info: FrameInfo) => string | null) | null = null;
  /** Crea transportes conectados a esta red. Es lo que se le pasa a `NetSession`. */
  readonly factory: TransportFactory = () => new MemoryTransport(this);
  /** Todos los transportes creados, en orden. */
  readonly transports: MemoryTransport[] = [];
  readonly stats = { sent: 0, delivered: 0, dropped: 0 };

  private readonly rng: () => number;
  private readonly registry = new Map<string, MemoryTransport>();
  private readonly links = new Set<Link>();
  private signalReachable = true;
  private stalled = false;

  constructor(options: MemoryNetworkOptions = {}) {
    this.latencyMs = options.latencyMs ?? 0;
    this.jitterMs = options.jitterMs ?? 0;
    this.lossRate = options.lossRate ?? 0;
    this.signalDelayMs = options.signalDelayMs ?? 5;
    this.expireMs = options.expireMs ?? 5000;
    this.rng = options.rng ?? Math.random;
  }

  // ── Controles para los tests ──────────────────────────────────────────────

  /** Corte total: los canales mueren en silencio y la señalización deja de responder. */
  cut(): void {
    this.killLinks();
    this.setSignal(false);
  }

  /** Vuelve la red: la señalización responde otra vez. Los canales muertos siguen muertos. */
  heal(): void {
    this.setSignal(true);
  }

  /** Mata los canales sin avisar a nadie. La señalización no se toca. */
  killLinks(): void {
    for (const link of this.links) {
      link.dead = true;
      link.held = [];
    }
    this.links.clear();
  }

  /** Cierra los canales avisando a los dos extremos (como un ICE «failed»). */
  dropLinks(): void {
    for (const link of [...this.links]) {
      this.links.delete(link);
      link.dead = true;
      link.a.remoteClosed();
      link.b.remoteClosed();
    }
  }

  /**
   * Tira o levanta la señalización. Al caer, el servidor olvida todos los registros.
   * Con `silent`, los extremos no se enteran (socket medio muerto): siguen creyéndose registrados.
   */
  setSignal(reachable: boolean, options: { silent?: boolean } = {}): void {
    this.signalReachable = reachable;
    if (reachable) return;
    const registered = [...this.registry.values()];
    this.registry.clear();
    if (options.silent) return;
    for (const transport of registered) transport.signalLost();
  }

  /** Atasco: los mensajes se retienen hasta `resume()`. */
  stall(): void {
    this.stalled = true;
  }

  resume(): void {
    this.stalled = false;
    for (const link of this.links) {
      const held = link.held;
      link.held = [];
      for (const item of held) this.deliver(link, item.to, item.raw);
    }
  }

  get isSignalReachable(): boolean {
    return this.signalReachable;
  }

  /** Ids registrados ahora mismo en la señalización. */
  registeredIds(): string[] {
    return [...this.registry.keys()];
  }

  /** Canales vivos ahora mismo. */
  get liveLinkCount(): number {
    return this.links.size;
  }

  // ── Uso interno de transportes y canales ──────────────────────────────────

  /** @internal */
  nextLabel(): string {
    return `T${this.transports.length + 1}`;
  }

  /** @internal */
  lookup(id: string): MemoryTransport | undefined {
    return this.registry.get(id);
  }

  /** @internal Devuelve `false` si el id ya es de otro. */
  register(id: string, transport: MemoryTransport): boolean {
    const current = this.registry.get(id);
    if (current && current !== transport) return false;
    this.registry.set(id, transport);
    return true;
  }

  /** @internal */
  unregister(id: string, transport: MemoryTransport): void {
    if (this.registry.get(id) === transport) this.registry.delete(id);
  }

  /** @internal */
  createLink(from: MemoryTransport, to: MemoryTransport): Link {
    const link = { dead: false, held: [] } as unknown as Link;
    link.a = new MemoryChannel(this, link, from);
    link.b = new MemoryChannel(this, link, to);
    this.links.add(link);
    from.channels.add(link.a);
    to.channels.add(link.b);
    return link;
  }

  /** @internal */
  transmit(from: MemoryChannel, raw: unknown): void {
    const link = from.link;
    const to = link.a === from ? link.b : link.a;
    this.stats.sent++;
    if (link.dead) return this.drop();
    if (this.lossRate > 0 && this.rng() < this.lossRate) return this.drop();
    let payload = raw;
    if (this.tap && typeof raw === 'string') {
      const tapped = this.tap(raw, { from: from.owner.label, to: to.owner.label });
      if (tapped === null) return this.drop();
      payload = tapped;
    }
    if (this.stalled) {
      link.held.push({ to, raw: payload });
      return;
    }
    this.deliver(link, to, payload);
  }

  /** @internal */
  closeFrom(from: MemoryChannel): void {
    const link = from.link;
    const to = link.a === from ? link.b : link.a;
    const wasDead = link.dead;
    this.links.delete(link);
    link.dead = true;
    link.held = [];
    // Si el enlace ya estaba muerto, el cierre tampoco llega al otro lado.
    if (wasDead) return;
    const due = Math.max(to.lastDue, Date.now() + this.latencyMs);
    to.lastDue = due;
    setTimeout(() => to.remoteClosed(), due - Date.now());
  }

  private deliver(link: Link, to: MemoryChannel, raw: unknown): void {
    const jitter = this.jitterMs > 0 ? this.rng() * this.jitterMs : 0;
    const now = Date.now();
    // Canal ordenado: nadie adelanta al mensaje anterior, por mucho jitter que haya.
    const due = Math.max(to.lastDue, now + this.latencyMs + jitter);
    to.lastDue = due;
    setTimeout(() => {
      if (link.dead || !to.isOpen) return this.drop();
      const value = decodeFrame(raw);
      if (value === undefined) return this.drop();
      this.stats.delivered++;
      to.events.emit('data', { data: value });
    }, due - now);
  }

  private drop(): void {
    this.stats.dropped++;
  }
}

export class MemoryChannel implements Channel {
  readonly events = new Emitter<ChannelEvents>();
  /** @internal Instante en que se entrega el último mensaje programado hacia este extremo. */
  lastDue = 0;
  private open = true;

  constructor(
    private readonly net: MemoryNetwork,
    /** @internal */
    readonly link: Link,
    /** @internal */
    readonly owner: MemoryTransport,
  ) {}

  get isOpen(): boolean {
    return this.open;
  }

  send(message: NetMessage): boolean {
    if (!this.open) return false;
    const frame = encodeFrame(message);
    if (frame === null) return false;
    this.net.transmit(this, frame);
    return true;
  }

  /** Solo para tests: mete en el canal cualquier cosa, tal cual, como haría un extremo hostil. */
  sendRaw(raw: unknown): void {
    if (!this.open) return;
    this.net.transmit(this, raw);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.owner.channels.delete(this);
    this.net.closeFrom(this);
  }

  /** @internal El otro extremo cerró, o la red tiró el canal. */
  remoteClosed(): void {
    if (!this.open) return;
    this.open = false;
    this.owner.channels.delete(this);
    this.events.emit('close', {});
  }
}

export class MemoryTransport implements Transport {
  readonly events = new Emitter<TransportEvents>();
  readonly label: string;
  /** Canales abiertos de este extremo. */
  readonly channels = new Set<MemoryChannel>();
  /** Cuántas veces se ha llamado a `refresh` (para comprobar la política de reintentos). */
  refreshCount = 0;

  private id: string | null = null;
  private role: TransportRole | null = null;
  private registered = false;
  private closed = false;
  private dialSeq = 0;
  private dialing = 0;

  constructor(private readonly net: MemoryNetwork) {
    this.label = net.nextLabel();
    net.transports.push(this);
  }

  get signalUp(): boolean {
    return this.registered;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get peerId(): string | null {
    return this.id;
  }

  open(id: string, role: TransportRole): void {
    this.id = id;
    this.role = role;
    this.registerSoon();
  }

  connect(remoteId: string): void {
    if (this.closed) return;
    const attempt = ++this.dialSeq;
    this.dialing = attempt;
    setTimeout(() => {
      if (this.closed || this.dialing !== attempt) return;
      if (!this.registered) {
        this.dialing = 0;
        this.events.emit('error', { code: 'signal', detail: 'sin registro en la señalización' });
        return;
      }
      // Registrado «de palabra» pero con la señalización caída: la oferta se pierde sin respuesta.
      if (!this.net.isSignalReachable) return;
      const target = this.net.lookup(remoteId);
      if (!target || target.role !== 'host') {
        setTimeout(() => {
          if (this.closed || this.dialing !== attempt) return;
          this.dialing = 0;
          this.events.emit('error', { code: 'peer-unavailable', detail: `no existe ${remoteId}` });
        }, this.net.expireMs);
        return;
      }
      // Ida y vuelta de la negociación.
      setTimeout(() => {
        if (this.closed || target.closed || this.dialing !== attempt) return;
        this.dialing = 0;
        const link = this.net.createLink(this, target);
        target.events.emit('channel', { channel: link.b, incoming: true });
        this.events.emit('channel', { channel: link.a, incoming: false });
      }, 2 * this.net.latencyMs + this.net.signalDelayMs);
    }, this.net.signalDelayMs);
  }

  cancelConnect(): void {
    this.dialing = 0;
  }

  refresh(force = false): void {
    if (this.closed || this.id === null) return;
    this.refreshCount++;
    if (this.registered && !force) return;
    if (this.registered) {
      this.registered = false;
      this.net.unregister(this.id, this);
    }
    this.registerSoon();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.dialing = 0;
    if (this.id !== null) this.net.unregister(this.id, this);
    this.registered = false;
    for (const channel of [...this.channels]) channel.close();
  }

  /** @internal La red tiró la señalización. */
  signalLost(): void {
    if (this.closed || !this.registered) return;
    this.registered = false;
    setTimeout(() => {
      if (!this.closed) this.events.emit('signalDown', {});
    }, this.net.signalDelayMs);
  }

  private registerSoon(): void {
    const id = this.id;
    if (id === null) return;
    setTimeout(() => {
      if (this.closed || this.registered) return;
      if (!this.net.isSignalReachable) {
        this.events.emit('error', { code: 'signal', detail: 'señalización inalcanzable' });
        return;
      }
      if (!this.net.register(id, this)) {
        this.events.emit('error', { code: 'id-taken', detail: `el id ${id} ya está en uso` });
        return;
      }
      this.registered = true;
      this.events.emit('open', { id });
    }, this.net.signalDelayMs);
  }
}
