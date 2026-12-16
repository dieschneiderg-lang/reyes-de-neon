/**
 * Gestión de voces (polifonía limitada). Lógica pura: no sabe nada de WebAudio.
 *
 * Cada efecto que suena es una «voz». Si al lanzar uno nuevo ya se ha llegado al límite, se roba
 * la voz más antigua. Las voces protegidas (fanfarrias, mate…) solo se roban si no queda ninguna
 * normal: que una ráfaga de toques de interfaz no corte la fanfarria de victoria a la mitad.
 */

export interface PoolVoice {
  /** Hora de inicio (reloj de audio, segundos). */
  readonly start: number;
  /** Hora en la que la voz termina sola. */
  readonly end: number;
  /** 0 = normal, 1 = protegida. */
  readonly priority: number;
}

export class VoicePool<V extends PoolVoice> {
  private readonly voices: V[] = [];

  constructor(readonly limit: number) {
    if (!(limit >= 1)) throw new Error('[audio] el límite de voces debe ser al menos 1');
  }

  get size(): number {
    return this.voices.length;
  }

  /** Voces activas, en orden de llegada. */
  list(): readonly V[] {
    return this.voices;
  }

  /**
   * Añade una voz. Devuelve las que ha habido que robar para respetar el límite
   * (ya retiradas del grupo; quien llama es responsable de silenciarlas).
   */
  add(voice: V): V[] {
    const stolen: V[] = [];
    while (this.voices.length >= this.limit) {
      const victim = this.pickVictim();
      this.remove(victim);
      stolen.push(victim);
    }
    this.voices.push(voice);
    return stolen;
  }

  /** Retira una voz (porque ha terminado). Devuelve false si ya no estaba. */
  remove(voice: V): boolean {
    const index = this.voices.indexOf(voice);
    if (index < 0) return false;
    this.voices.splice(index, 1);
    return true;
  }

  /** Retira y devuelve las voces que ya han terminado a la hora `now`. */
  reap(now: number): V[] {
    const done: V[] = [];
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const voice = this.voices[i]!;
      if (voice.end <= now) {
        this.voices.splice(i, 1);
        done.push(voice);
      }
    }
    return done.reverse();
  }

  /** Vacía el grupo y devuelve lo que había. */
  clear(): V[] {
    return this.voices.splice(0, this.voices.length);
  }

  /** La más antigua entre las de menor prioridad. A igualdad de inicio, la que llegó antes. */
  private pickVictim(): V {
    let victim = this.voices[0]!;
    for (const voice of this.voices) {
      if (voice.priority < victim.priority || (voice.priority === victim.priority && voice.start < victim.start)) {
        victim = voice;
      }
    }
    return victim;
  }
}
