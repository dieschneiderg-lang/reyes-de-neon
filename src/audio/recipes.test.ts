import { describe, expect, it } from 'vitest';
import { SFX_IDS } from '../shared/sfx';
import { RECIPES } from './recipes';
import { LEVELS, PROTECTED } from './recipes/levels';
import { startSfxVoice, intensityGain, intensityCutoff, clamp01 } from './sfx';
import { asCtx, FakeContext } from './testing/fake-context';

describe('recetas de efectos', () => {
  it('todos los SfxId tienen receta y nivel, y no sobra ninguno', () => {
    expect(Object.keys(RECIPES).sort()).toEqual([...SFX_IDS].sort());
    expect(Object.keys(LEVELS).sort()).toEqual([...SFX_IDS].sort());
    for (const id of SFX_IDS) {
      expect(typeof RECIPES[id]).toBe('function');
      expect(LEVELS[id]).toBeGreaterThan(0);
      expect(LEVELS[id]).toBeLessThan(4);
    }
    for (const id of PROTECTED) expect(SFX_IDS).toContain(id);
  });

  it.each(SFX_IDS)('%s: se monta, dura algo razonable y se desconecta del todo al acabar', (id) => {
    const ctx = new FakeContext();
    const bus = ctx.createGain();
    let ended = 0;
    const voice = startSfxVoice(asCtx(ctx), bus as unknown as AudioNode, id, { time: 0.01, onEnded: () => ended++ });
    expect(voice.end).toBeGreaterThan(0.01);
    expect(voice.end).toBeLessThan(4);
    expect(voice.nodeCount).toBeGreaterThan(2);
    ctx.advance(voice.end + 0.1);
    expect(ended).toBe(1);
    // Todo lo que creó la voz está desconectado (solo queda el bus de la prueba).
    expect(ctx.liveCount()).toBe(1);
  });

  it('kill corta con fundido y limpia; release después no duplica el aviso', () => {
    const ctx = new FakeContext();
    const bus = ctx.createGain();
    let ended = 0;
    const voice = startSfxVoice(asCtx(ctx), bus as unknown as AudioNode, 'victory', { time: 0, onEnded: () => ended++ });
    ctx.advance(0.3);
    voice.kill(ctx.currentTime);
    expect(voice.end).toBeLessThan(0.4);
    ctx.advance(0.1);
    voice.release();
    expect(ended).toBe(1);
    expect(ctx.liveCount()).toBe(1);
  });

  it('intensidad y brillo son monótonos y están acotados; los valores raros no rompen', () => {
    expect(intensityGain(0)).toBeCloseTo(0.4);
    expect(intensityGain(1)).toBeCloseTo(1);
    expect(intensityCutoff(0)).toBeCloseTo(1800);
    expect(intensityCutoff(1)).toBeGreaterThan(16000);
    expect(clamp01(NaN)).toBe(0);
    expect(clamp01(7)).toBe(1);
    expect(clamp01(-3)).toBe(0);
    const ctx = new FakeContext();
    const bus = ctx.createGain();
    for (const intensity of [NaN, -5, 99, Infinity]) {
      expect(() => startSfxVoice(asCtx(ctx), bus as unknown as AudioNode, 'ui-tap', { time: 0, intensity, pan: NaN })).not.toThrow();
    }
  });
});
