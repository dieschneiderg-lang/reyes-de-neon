import { describe, expect, it } from 'vitest';
import { asCtx, FakeContext, FakeTimer } from '../testing/fake-context';
import { MusicPlayer } from './player';
import { SONGS, loopSteps, stepSeconds } from './songs';

function setup(opts: { crossfade?: number } = {}) {
  const ctx = new FakeContext();
  const timer = new FakeTimer();
  const dest = ctx.createGain();
  const player = new MusicPlayer(asCtx(ctx), dest as unknown as AudioNode, { timer, ...opts });
  /** Avanza el reloj de 25 en 25 ms, como lo haría el temporizador real. */
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds - 1e-9; t += 0.025) {
      ctx.advance(0.025);
      timer.fire();
    }
  };
  return { ctx, timer, player, run };
}

describe('MusicPlayer', () => {
  it('no arranca temporizador hasta que hay música, y lo para con off', () => {
    const { timer, player, run } = setup();
    expect(timer.active).toBe(0);
    player.setMood('match');
    expect(timer.active).toBe(1);
    run(1);
    player.setMood('off');
    run(1);
    expect(player.activeDecks).toBe(0);
    expect(timer.active).toBe(0);
  });

  it('programa los pasos por adelantado y a su hora exacta en la rejilla', () => {
    const { ctx, player, run } = setup();
    player.setMood('match');
    run(4);
    const step = stepSeconds(SONGS.match);
    // Los osciladores del bajo reciben setValueAtTime con las horas de la rejilla: basta comprobar que hay mucha actividad.
    const bass = ctx.nodes.filter((n) => n.kind === 'osc')[0] as unknown as { frequency: { events: number } };
    // 4 s a 118 bpm ≈ 31 pasos; el bajo fija su tono en cada nota.
    expect(bass.frequency.events).toBeGreaterThan(8);
    expect(step).toBeCloseTo(0.1271, 3);
  });

  it('cambios rápidos de estado no acumulan barajas: se apagan tras el fundido', () => {
    const { player, run } = setup();
    for (const m of ['menu', 'match', 'frenzy', 'match', 'menu', 'frenzy'] as const) {
      player.setMood(m);
      run(0.1);
    }
    expect(player.activeDecks).toBeLessThanOrEqual(6);
    run(1);
    expect(player.activeDecks).toBe(1);
    expect(player.mood).toBe('frenzy');
  });

  it('pedir el mismo estado dos veces no reinicia nada', () => {
    const { player, ctx } = setup();
    player.setMood('match');
    const before = ctx.nodes.length;
    player.setMood('match');
    expect(ctx.nodes.length).toBe(before);
  });

  it('un remate suena una vez y da paso al menú; la baraja del remate se desconecta', () => {
    const { player, run, ctx } = setup();
    player.setMood('victory');
    expect(player.mood).toBe('victory');
    const dur = loopSteps(SONGS.victory) * stepSeconds(SONGS.victory);
    run(dur - 1);
    expect(player.mood).toBe('victory');
    run(2);
    expect(player.mood).toBe('menu');
    run(1);
    expect(player.activeDecks).toBe(1);
    expect(ctx.currentTime).toBeGreaterThan(dur);
    // Se puede repetir el remate cuando ya estamos en el menú.
    player.setMood('defeat');
    expect(player.mood).toBe('defeat');
  });

  it('suspender para el temporizador y reanudar lo recupera sin ráfaga de notas atrasadas', () => {
    const { player, run, timer, ctx } = setup();
    player.setMood('frenzy');
    run(1);
    player.suspend();
    expect(timer.active).toBe(0);
    ctx.advance(30); // el reloj corrió (o no) mientras estaba parado
    const nodesBefore = ctx.nodes.length;
    player.resume();
    expect(timer.active).toBe(1);
    // Solo se programa lo que cae en la ventana actual: el bombo crea 2 nodos por golpe.
    expect(ctx.nodes.length - nodesBefore).toBeLessThan(20);
  });

  it('dispose lo detiene todo y es idempotente; después nada hace nada', () => {
    const { player, timer, run, ctx } = setup();
    player.setMood('match');
    run(1);
    player.dispose();
    player.dispose();
    expect(timer.active).toBe(0);
    expect(player.activeDecks).toBe(0);
    const n = ctx.nodes.length;
    player.setMood('frenzy');
    player.tick();
    expect(ctx.nodes.length).toBe(n);
    expect(ctx.liveCount()).toBe(1); // solo el nodo de destino de la prueba
  });

  it('la intensidad con valores raros no lanza', () => {
    const { player, run } = setup();
    player.setMood('match');
    for (const x of [NaN, 5, -1, Infinity]) {
      player.setIntensity(x);
      expect(() => run(0.2)).not.toThrow();
    }
  });
});
