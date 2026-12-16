/**
 * Renderizado sin conexión (OfflineAudioContext): para medir y probar los sonidos sin altavoces.
 * Pasa por la misma cadena de máster que el juego, con los buses a tope para medir la señal entera.
 */
import type { MusicMood, SfxId } from '../shared/sfx';
import { buildMaster } from './master';
import { MusicPlayer } from './music/player';
import { SONGS, stepSeconds, STEPS_PER_BAR } from './music/songs';
import type { SongMood } from './music/songs';
import { startSfxVoice } from './sfx';

export interface OfflineOptions {
  /** false = sin compresor ni limitador (mide la receta en crudo). */
  dynamics?: boolean;
  intensity?: number;
}

/** Duración máxima que se renderiza para un efecto: la fanfarria más larga cabe de sobra. */
export const SFX_RENDER_SECONDS = 5;

export async function renderSfxOffline(id: SfxId, sampleRate = 44100, opts: OfflineOptions = {}): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(sampleRate * SFX_RENDER_SECONDS), sampleRate);
  const master = buildMaster(ctx, { sfx: 1, music: 1, dynamics: opts.dynamics });
  startSfxVoice(ctx, master.sfxBus, id, { time: 0.02, intensity: opts.intensity });
  return ctx.startRendering();
}

export interface MusicRenderOptions extends OfflineOptions {
  /** Compases a renderizar (por defecto 16). */
  bars?: number;
}

/** Renderiza `bars` compases de un estado de música (el primero empieza en t = 0,05 s). */
export async function renderMusicOffline(mood: SongMood, sampleRate = 44100, opts: MusicRenderOptions = {}): Promise<AudioBuffer> {
  const bars = opts.bars ?? 16;
  const seconds = bars * STEPS_PER_BAR * stepSeconds(SONGS[mood]) + 0.6;
  const ctx = new OfflineAudioContext(2, Math.ceil(sampleRate * seconds), sampleRate);
  const master = buildMaster(ctx, { sfx: 1, music: 1, dynamics: opts.dynamics });
  const player = new MusicPlayer(ctx, master.musicBus, { offline: true, timer: { setInterval: () => 0, clearInterval: () => undefined } });
  player.setIntensity(opts.intensity ?? 0.5);
  player.setMood(mood as MusicMood);
  // Sin reloj real: se avanza a mano, programando por adelantado toda la pieza.
  for (let t = 0; t < seconds; t += 0.05) player.pump(t);
  const buffer = await ctx.startRendering();
  player.dispose();
  return buffer;
}
