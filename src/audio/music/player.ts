/**
 * Reproductor de música: secuenciador con planificación adelantada.
 *
 * Un temporizador impreciso (setInterval, cada ~25 ms) llama a `tick()`; este mira el reloj del
 * contexto de audio y programa las notas que caen dentro de la ventana de adelanto. El ritmo
 * lo marca `AudioContext.currentTime`, no el temporizador. Todo el tiempo y los temporizadores
 * se pueden inyectar, así que la lógica se prueba con un reloj simulado.
 *
 * Cambio de estado: se crea la baraja nueva, entra con un fundido (por defecto 400 ms) mientras
 * la anterior sale con otro, y la anterior se desconecta cuando el fundido termina.
 * Los remates ('victory', 'defeat') suenan una vez y, al acabar, el reproductor vuelve a 'menu'.
 */
import type { MusicMood } from '../../shared/sfx';
import { StepScheduler } from '../scheduler';
import { Deck } from './deck';
import { eventsAt, SONGS, stepSeconds, loopSteps } from './songs';
import type { SongMood } from './songs';

export interface TimerApi {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export const REAL_TIMER: TimerApi = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

export interface MusicPlayerOptions {
  timer?: TimerApi;
  /** Cada cuánto se llama a tick(), en ms. */
  intervalMs?: number;
  /** Ventana de planificación adelantada, en segundos. */
  lookahead?: number;
  /** Duración del fundido cruzado, en segundos. */
  crossfade?: number;
  /** Mood al que vuelven los remates. */
  after?: SongMood;
  /**
   * Renderizado sin conexión: se programa todo por adelantado, así que las barajas apagadas no se
   * pueden desconectar «a su hora» (el audio aún no se ha generado). Se conservan hasta dispose().
   */
  offline?: boolean;
}

interface Track {
  mood: SongMood;
  deck: Deck;
  sched: StepScheduler;
  /** Hora en la que se acaba su remate (solo remates). */
  endsAt: number;
  /** Hora a partir de la cual no se programan más notas (cuando ya está saliendo). */
  cutoff: number;
  /** Hora en la que se desconecta del todo. */
  disposeAt: number;
}

export class MusicPlayer {
  private readonly timer: TimerApi;
  private readonly intervalMs: number;
  private readonly lookahead: number;
  private readonly crossfade: number;
  private readonly after: SongMood;
  private readonly offline: boolean;

  private current: Track | null = null;
  private dying: Track[] = [];
  private handle: unknown = null;
  private _mood: MusicMood = 'off';
  private intensity = 0;
  private suspended = false;
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: AudioNode,
    o: MusicPlayerOptions = {},
  ) {
    this.timer = o.timer ?? REAL_TIMER;
    this.intervalMs = o.intervalMs ?? 25;
    this.lookahead = o.lookahead ?? 0.18;
    this.crossfade = o.crossfade ?? 0.4;
    this.after = o.after ?? 'menu';
    this.offline = o.offline ?? false;
  }

  get mood(): MusicMood {
    return this._mood;
  }

  /** true mientras hay un temporizador en marcha (para pruebas y diagnóstico). */
  get running(): boolean {
    return this.handle !== null;
  }

  /** Barajas vivas (la actual y las que se están apagando). */
  get activeDecks(): number {
    return (this.current ? 1 : 0) + this.dying.length;
  }

  setIntensity(x: number): void {
    this.intensity = Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  }

  setMood(mood: MusicMood): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    if (mood === this._mood && (mood === 'off' || this.current)) {
      // Pedir el mismo estado no reinicia nada, salvo un remate que ya terminó.
      return;
    }
    this._mood = mood;
    this.retireCurrent(now);
    if (mood !== 'off') {
      this.current = this.startTrack(mood, now + 0.05, true);
    }
    this.syncTimer();
    if (!this.suspended) this.tick();
  }

  /** Programa lo que toca. Lo llama el temporizador; también se puede llamar a mano. */
  tick(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.pump(now);
  }

  /** Igual que tick() pero con la hora dada (para renderizar sin temporizador ni reloj real). */
  pump(now: number): void {
    if (this.disposed) return;
    // Remate a punto de acabar → el menú entra con fundido cruzado justo cuando toca.
    const cur = this.current;
    if (cur && cur.endsAt !== Infinity) {
      const handoff = cur.endsAt - this.crossfade;
      if (now + this.lookahead >= handoff) {
        const at = Math.max(handoff, now);
        this._mood = this.after;
        this.retireCurrent(at);
        this.current = this.startTrack(this.after, at, true);
      }
    }
    if (this.current) this.schedule(this.current, now);
    for (const tr of this.dying) this.schedule(tr, now);
    // Barajas que ya se han apagado del todo.
    for (let i = this.dying.length - 1; i >= 0 && !this.offline; i--) {
      if (now >= this.dying[i]!.disposeAt) {
        this.dying[i]!.deck.dispose();
        this.dying.splice(i, 1);
      }
    }
    this.syncTimer();
  }

  suspend(): void {
    this.suspended = true;
    this.stopTimer();
  }

  resume(): void {
    this.suspended = false;
    this.syncTimer();
    if (!this.disposed) this.tick();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTimer();
    this.current?.deck.dispose();
    for (const tr of this.dying) tr.deck.dispose();
    this.current = null;
    this.dying = [];
    this._mood = 'off';
  }

  // ── Interno ─────────────────────────────────────────────────────────────────────────

  private startTrack(mood: SongMood, at: number, fadeIn: boolean): Track {
    const song = SONGS[mood];
    const deck = new Deck(this.ctx, this.dest, song);
    if (fadeIn) deck.fadeIn(at, this.crossfade);
    else deck.fadeIn(at, 0.01);
    const oneShot = song.oneShot;
    const sched = new StepScheduler({
      origin: at,
      stepDur: stepSeconds(song),
      lookahead: this.lookahead,
      totalSteps: oneShot ? loopSteps(song) : undefined,
    });
    return { mood, deck, sched, endsAt: oneShot ? sched.endTime : Infinity, cutoff: Infinity, disposeAt: Infinity };
  }

  private retireCurrent(now: number): void {
    const cur = this.current;
    this.current = null;
    if (!cur) return;
    // Si el relevo aún no ha empezado a sonar (arranca en now + 0,05) el fundido sale desde ya.
    const at = Math.max(now, cur.sched.origin);
    cur.deck.fadeOut(at, this.crossfade);
    cur.cutoff = at + this.crossfade;
    cur.disposeAt = at + this.crossfade + 0.1;
    this.dying.push(cur);
  }

  private schedule(tr: Track, now: number): void {
    tr.sched.advance(
      now,
      (step, time) => {
        for (const ev of eventsAt(SONGS[tr.mood], step, this.intensity)) tr.deck.play(ev, time);
      },
      tr.cutoff,
    );
  }

  private syncTimer(): void {
    const need = !this.disposed && !this.suspended && (this.current !== null || this.dying.length > 0);
    if (need && this.handle === null) {
      this.handle = this.timer.setInterval(() => this.tick(), this.intervalMs);
    } else if (!need) {
      this.stopTimer();
    }
  }

  private stopTimer(): void {
    if (this.handle !== null) {
      this.timer.clearInterval(this.handle);
      this.handle = null;
    }
  }
}
