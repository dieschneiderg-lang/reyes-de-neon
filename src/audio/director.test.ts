import { describe, expect, it } from 'vitest';
import { SFX_IDS } from '../shared/sfx';
import { createAudio, MAX_VOICES } from './director';
import { asCtx, FakeContext, FakeTimer } from './testing/fake-context';

function setup() {
  const ctx = new FakeContext();
  const timer = new FakeTimer();
  const audio = createAudio({ context: asCtx(ctx), timer });
  return { ctx, timer, audio };
}

describe('createAudio', () => {
  it('crear el director no toca WebAudio ni crea nodos', () => {
    const { ctx, audio } = setup();
    expect(audio.unlocked).toBe(false);
    expect(ctx.nodes.length).toBe(1); // solo el destino
  });

  it('play y setMood antes de unlock no lanzan ni acumulan nada', async () => {
    const { ctx, audio } = setup();
    for (let i = 0; i < 50; i++) audio.play('ui-tap', { intensity: 1, pan: -1, delayMs: 5 });
    audio.setMood('match');
    audio.setVolumes({ sfx: 0.5 });
    audio.setIntensity(0.4);
    audio.setMuted(false);
    audio.suspend();
    audio.resume();
    expect(ctx.nodes.length).toBe(1);
    await audio.unlock();
    expect(audio.unlocked).toBe(true);
    // Ningún sonido en cola: nada de lo anterior suena al desbloquear; la música sí arranca (preferencia).
    expect(audio.diagnostics().voices).toBe(0);
    expect(audio.diagnostics().musicDecks).toBe(1);
  });

  it('unlock es idempotente y concurrente', async () => {
    const { ctx, audio } = setup();
    await Promise.all([audio.unlock(), audio.unlock(), audio.unlock()]);
    const n = ctx.nodes.length;
    await audio.unlock();
    expect(ctx.nodes.length).toBe(n);
  });

  it('sin AudioContext disponible, unlock no lanza y el audio queda mudo', async () => {
    const audio = createAudio();
    await expect(audio.unlock()).resolves.toBeUndefined();
    expect(audio.unlocked).toBe(false);
    expect(() => audio.play('victory')).not.toThrow();
    audio.dispose();
  });

  it('polifonía limitada: ráfaga de 200 sonidos nunca pasa del máximo', async () => {
    const { audio } = setup();
    await audio.unlock();
    for (let i = 0; i < 200; i++) audio.play(SFX_IDS[i % SFX_IDS.length]!);
    expect(audio.diagnostics().voices).toBeLessThanOrEqual(MAX_VOICES);
    expect(audio.diagnostics().voices).toBeGreaterThan(0);
  });

  it('2000 sonidos no hacen crecer nodos ni voces una vez terminan', async () => {
    const { ctx, audio } = setup();
    await audio.unlock();
    ctx.advance(1); // termina el pitido mudo de desbloqueo
    const base = ctx.liveCount();
    let peak = 0;
    for (let i = 0; i < 2000; i++) {
      audio.play(SFX_IDS[(i * 7) % SFX_IDS.length]!, { intensity: (i % 10) / 10, pan: ((i % 5) - 2) / 2, delayMs: i % 3 === 0 ? 30 : 0 });
      ctx.advance(0.05);
      peak = Math.max(peak, ctx.liveCount());
    }
    ctx.advance(10);
    expect(audio.diagnostics().voices).toBe(0);
    expect(ctx.liveCount()).toBe(base);
    // Con ≤14 voces vivas, los nodos en vuelo están acotados (ni siquiera cerca de 2000 voces).
    expect(peak).toBeLessThan(base + MAX_VOICES * 40);
  });

  it('delayMs y valores raros se aceptan sin lanzar', async () => {
    const { audio } = setup();
    await audio.unlock();
    expect(() => {
      audio.play('whoosh', { delayMs: NaN, intensity: NaN, pan: Infinity });
      audio.play('whoosh', { delayMs: -50 });
      audio.play('whoosh', { delayMs: 1e9 });
      audio.play('nope' as never);
    }).not.toThrow();
  });

  it('mute: no crea voces nuevas y corta las que suenan; al quitarlo vuelve', async () => {
    const { ctx, audio } = setup();
    await audio.unlock();
    audio.play('victory');
    audio.setMuted(true);
    ctx.advance(0.1);
    expect(audio.diagnostics().voices).toBe(0);
    audio.play('ui-tap');
    expect(audio.diagnostics().voices).toBe(0);
    audio.setMuted(false);
    audio.play('ui-tap');
    expect(audio.diagnostics().voices).toBe(1);
  });

  it('suspend/resume: sin temporizador mientras está oculto y la música se recupera', async () => {
    const { audio, timer, ctx } = setup();
    await audio.unlock();
    audio.setMood('match');
    expect(timer.active).toBe(1);
    audio.suspend();
    expect(timer.active).toBe(0);
    audio.play('ui-tap'); // oculto: se ignora
    expect(audio.diagnostics().voices).toBe(0);
    audio.setMood('frenzy'); // el cambio se recuerda
    audio.resume();
    ctx.advance(0.5);
    expect(timer.active).toBe(1);
    audio.suspend();
    audio.suspend();
    audio.resume();
    audio.resume();
    expect(timer.active).toBe(1);
  });

  it('cambios rápidos de mood: no se acumulan barajas ni temporizadores', async () => {
    const { audio, timer, ctx } = setup();
    await audio.unlock();
    const moods = ['menu', 'match', 'frenzy', 'victory', 'defeat', 'off', 'match'] as const;
    for (let i = 0; i < 300; i++) {
      audio.setMood(moods[i % moods.length]!);
      ctx.advance(0.03);
      timer.fire();
    }
    expect(timer.active).toBeLessThanOrEqual(1);
    ctx.advance(2);
    timer.fire();
    timer.fire();
    expect(audio.diagnostics().musicDecks).toBeLessThanOrEqual(1);
  });

  it('dispose desconecta todo, para el temporizador y deja el director inerte', async () => {
    const { audio, timer, ctx } = setup();
    await audio.unlock();
    audio.setMood('frenzy');
    for (let i = 0; i < 20; i++) audio.play('atk-q');
    ctx.advance(0.2);
    timer.fire();
    audio.dispose();
    audio.dispose();
    expect(timer.active).toBe(0);
    expect(audio.unlocked).toBe(false);
    expect(ctx.liveCount()).toBe(0);
    expect(() => {
      audio.play('victory');
      audio.setMood('match');
      audio.setVolumes({ music: 1 });
      audio.setMuted(true);
      audio.suspend();
      audio.resume();
    }).not.toThrow();
    await expect(audio.unlock()).resolves.toBeUndefined();
    expect(audio.unlocked).toBe(false);
  });

  it('volúmenes fuera de rango o NaN se sanean', async () => {
    const { audio } = setup();
    await audio.unlock();
    expect(() => audio.setVolumes({ sfx: NaN, music: 9 })).not.toThrow();
    expect(() => audio.setIntensity(NaN)).not.toThrow();
  });
});
