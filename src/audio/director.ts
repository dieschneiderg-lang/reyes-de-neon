/**
 * Director de audio: crea el contexto en el primer gesto, monta la cadena de máster y reparte
 * efectos y música. Es lo que implementa `AudioPort` para el resto del juego.
 *
 * Reglas:
 *  - Importar este módulo no toca WebAudio. El contexto se crea en `unlock()` (o se usa el que se
 *    pasa en `opts.context`).
 *  - Antes de `unlock()`, `play()` no hace nada ni guarda nada. `setMood()` sí recuerda el último
 *    estado pedido para arrancarlo al desbloquear (es una preferencia, no un sonido pendiente).
 *  - Polifonía limitada: al pasar de MAX_VOICES se roba la voz más antigua.
 */
import type { AudioPort, MusicMood, SfxId } from '../shared/sfx';
import { buildMaster, DEFAULT_VOLUMES } from './master';
import type { Master } from './master';
import { MusicPlayer } from './music/player';
import type { TimerApi } from './music/player';
import { startSfxVoice } from './sfx';
import type { SfxVoice } from './sfx';
import { RECIPES } from './recipes';
import { PITCH_VARIATION } from './recipes/levels';
import { VoicePool } from './voices';

export const MAX_VOICES = 14;
/** Tope de `delayMs`: más allá, lo más probable es un error de quien llama. */
export const MAX_DELAY_MS = 10_000;
/** Margen para que lo que se programa «ya» no caiga en el pasado. */
const SAFETY = 0.004;

export interface AudioDirector extends AudioPort {
  /** Llamar en el primer gesto del usuario (iOS exige crear/reanudar el contexto dentro de un gesto). */
  unlock(): Promise<void>;
  readonly unlocked: boolean;
  setVolumes(v: { sfx?: number; music?: number }): void;
  setMuted(muted: boolean): void;
  /** 0..1: tensión de la música de partida (sube con el frenesí). */
  setIntensity(x: number): void;
  /** Al ocultar la pestaña. */
  suspend(): void;
  /** Al mostrarla. */
  resume(): void;
  dispose(): void;
}

export interface CreateAudioOptions {
  context?: BaseAudioContext;
  volumes?: { sfx: number; music: number };
  /** Solo para pruebas: temporizador de la música. */
  timer?: TimerApi;
}

/** Diagnóstico para pruebas y para la mesa de sonidos. */
export interface AudioDiagnostics {
  readonly voices: number;
  readonly musicDecks: number;
  readonly musicTimerRunning: boolean;
  readonly state: string;
}

type CtxCtor = new (opts?: AudioContextOptions) => AudioContext;

function contextConstructor(): CtxCtor | null {
  const g = globalThis as { AudioContext?: CtxCtor; webkitAudioContext?: CtxCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export function createAudio(opts: CreateAudioOptions = {}): AudioDirector & { diagnostics(): AudioDiagnostics } {
  let ctx: BaseAudioContext | null = opts.context ?? null;
  const ownsContext = !opts.context;
  let master: Master | null = null;
  let music: MusicPlayer | null = null;
  let pool: VoicePool<SfxVoice> | null = null;
  let unlockPromise: Promise<void> | null = null;
  let built = false;
  let disposed = false;
  let suspended = false;

  const volumes = { sfx: opts.volumes?.sfx ?? DEFAULT_VOLUMES.sfx, music: opts.volumes?.music ?? DEFAULT_VOLUMES.music };
  let muted = false;
  let wantedMood: MusicMood = 'off';
  let intensity = 0;

  function build(c: BaseAudioContext): void {
    master = buildMaster(c, { sfx: volumes.sfx, music: volumes.music, muted });
    music = new MusicPlayer(c, master.musicBus, { timer: opts.timer });
    music.setIntensity(intensity);
    pool = new VoicePool<SfxVoice>(MAX_VOICES);
    built = true;
    if (!suspended) music.setMood(wantedMood);
  }

  async function doUnlock(): Promise<void> {
    if (disposed) return;
    try {
      if (!ctx) {
        const Ctor = contextConstructor();
        if (!Ctor) return;
        ctx = new Ctor({ latencyHint: 'interactive' });
      }
      // iOS: resume() y un pitido mudo dentro del gesto terminan de abrir el audio.
      const resuming = ctx.state === 'suspended' && 'resume' in ctx ? (ctx as AudioContext).resume() : Promise.resolve();
      if (!built && !disposed) build(ctx);
      if (!disposed) {
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        src.connect(ctx.destination);
        src.start(0);
        src.stop(ctx.currentTime + 0.05);
        src.onended = () => src.disconnect();
      }
      await resuming;
    } catch {
      // Sin audio disponible (navegador antiguo, política de autoplay): el juego sigue mudo.
    }
  }

  function reapFinished(now: number): void {
    if (!pool) return;
    for (const v of pool.reap(now)) v.release();
  }

  const director = {
    get unlocked(): boolean {
      return built && !disposed;
    },

    unlock(): Promise<void> {
      if (disposed) return Promise.resolve();
      unlockPromise ??= doUnlock();
      // Si la primera vez no se pudo (p. ej. sin gesto), la siguiente llamada reintenta.
      return unlockPromise.then(() => {
        if (!built && !disposed) unlockPromise = null;
        else if (!disposed && ctx && 'resume' in ctx && ctx.state === 'suspended' && !suspended) {
          return (ctx as AudioContext).resume().catch(() => undefined);
        }
        return undefined;
      });
    },

    play(id: SfxId, o?: { intensity?: number; pan?: number; delayMs?: number }): void {
      if (!built || disposed || suspended || muted || !ctx || !master || !pool) return;
      if (!(id in RECIPES)) return;
      const delay = Number.isFinite(o?.delayMs) ? Math.min(MAX_DELAY_MS, Math.max(0, o!.delayMs as number)) : 0;
      const now = ctx.currentTime;
      reapFinished(now);
      const time = now + SAFETY + delay / 1000;
      // Una pizca de variación de afinación para que lo repetido no suene a ametralladora.
      const spread = PITCH_VARIATION[id] ?? 0;
      const rate = 1 + (Math.random() * 2 - 1) * spread;
      const voice = startSfxVoice(ctx, master.sfxBus, id, {
        time,
        intensity: o?.intensity,
        pan: o?.pan,
        rate,
        onEnded: (v) => pool?.remove(v),
      });
      for (const stolen of pool.add(voice)) stolen.kill(now);
    },

    setMood(mood: MusicMood): void {
      wantedMood = mood;
      if (!built || disposed || suspended) return;
      music?.setMood(mood);
    },

    setVolumes(v: { sfx?: number; music?: number }): void {
      if (v.sfx !== undefined && Number.isFinite(v.sfx)) volumes.sfx = Math.min(1, Math.max(0, v.sfx));
      if (v.music !== undefined && Number.isFinite(v.music)) volumes.music = Math.min(1, Math.max(0, v.music));
      if (master && ctx) {
        master.setSfxVolume(volumes.sfx, ctx.currentTime);
        master.setMusicVolume(volumes.music, ctx.currentTime);
      }
    },

    setMuted(m: boolean): void {
      muted = !!m;
      if (master && ctx) master.setMuted(muted, ctx.currentTime);
      // Al silenciar se cortan las voces en vuelo para que el silencio sea inmediato y no queden pendientes.
      if (muted && pool && ctx) for (const v of pool.clear()) v.kill(ctx.currentTime);
    },

    setIntensity(x: number): void {
      intensity = Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
      music?.setIntensity(intensity);
    },

    suspend(): void {
      if (disposed || suspended) return;
      suspended = true;
      music?.suspend();
      if (ctx && ownsContext && 'suspend' in ctx) void (ctx as AudioContext).suspend().catch(() => undefined);
    },

    resume(): void {
      if (disposed || !suspended) return;
      suspended = false;
      if (ctx && ownsContext && 'resume' in ctx) void (ctx as AudioContext).resume().catch(() => undefined);
      if (built && music) {
        // Los sonidos que vencieron durante la pausa se limpian y la música recupera su estado.
        if (ctx) reapFinished(ctx.currentTime);
        music.resume();
        if (music.mood !== wantedMood) music.setMood(wantedMood);
      }
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      music?.dispose();
      if (pool) for (const v of pool.clear()) v.release();
      master?.dispose();
      music = null;
      pool = null;
      master = null;
      built = false;
      if (ctx && ownsContext && 'close' in ctx) void (ctx as AudioContext).close().catch(() => undefined);
      ctx = null;
    },

    diagnostics(): AudioDiagnostics {
      return {
        voices: pool?.size ?? 0,
        musicDecks: music?.activeDecks ?? 0,
        musicTimerRunning: music?.running ?? false,
        state: ctx?.state ?? 'none',
      };
    },
  };
  return director;
}
