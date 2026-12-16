/**
 * Emisor de eventos tipado y mínimo. Lo usan core, net, etc. para avisar a la UI.
 *
 *   const ev = new Emitter<{ move: MoveRecord; end: GameResult }>();
 *   const off = ev.on('move', (m) => ...);
 *   ev.emit('move', record);
 *   off();
 */
export type Listener<T> = (payload: T) => void;

export class Emitter<Events extends Record<string, unknown>> {
  private listeners: { [K in keyof Events]?: Set<Listener<Events[K]>> } = {};

  /** Suscribe y devuelve la función para desuscribirse. */
  on<K extends keyof Events>(type: K, listener: Listener<Events[K]>): () => void {
    let set = this.listeners[type];
    if (!set) {
      set = new Set();
      this.listeners[type] = set;
    }
    set.add(listener);
    return () => this.off(type, listener);
  }

  once<K extends keyof Events>(type: K, listener: Listener<Events[K]>): () => void {
    const off = this.on(type, (payload) => {
      off();
      listener(payload);
    });
    return off;
  }

  off<K extends keyof Events>(type: K, listener: Listener<Events[K]>): void {
    this.listeners[type]?.delete(listener);
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const set = this.listeners[type];
    if (!set) return;
    // Copia: un listener puede desuscribirse (o suscribir otro) mientras se emite.
    for (const listener of [...set]) {
      try {
        listener(payload);
      } catch (err) {
        console.error(`[emitter] error en listener de "${String(type)}"`, err);
      }
    }
  }

  clear(): void {
    this.listeners = {};
  }
}
