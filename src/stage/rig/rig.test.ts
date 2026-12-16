import { describe, expect, it } from 'vitest';
import { CLIP_NAMES } from '../../shared/characters';
import { RIGS } from '../characters';
import { compileClip, eventsBetween, eventTime, POSE_STRIDE, sampleChannel, sampleClip } from './clip';
import { clipOf, compileRig } from './compile';
import { Puppet } from './puppet';
import type { RigDef } from './types';

const TINY: RigDef = {
  id: 'tiny',
  piece: 'p',
  height: 50,
  bones: [
    { name: 'body', pivot: [0, -10] },
    { name: 'head', parent: 'body', pivot: [0, -30] },
  ],
  clips: {
    idle: { duration: 1000, loop: true, tracks: {} },
    attack: {
      duration: 400,
      tracks: { body: [{ t: 0, rot: 0 }, { t: 0.5, rot: 90, ease: 'inQuad' }, { t: 1, rot: 0 }], head: [{ t: 0, s: 2 }] },
      events: [{ t: 0.5, name: 'hit' }, { t: 0.25, name: 'swing' }],
    },
    cheer: { duration: 100, loop: true, tracks: {}, events: [{ t: 0, name: 'step' }, { t: 0.9, name: 'land' }] },
  },
};

describe('clips', () => {
  const rig = compileRig(TINY);
  const attack = clipOf(rig, 'attack');

  it('interpola con el easing de la clave de llegada y mantiene los extremos', () => {
    const ch = attack.channels.find((c) => c.slot === rig.boneIndex.get('body')! * POSE_STRIDE)!;
    expect(sampleChannel(ch, 0)).toBe(0);
    expect(sampleChannel(ch, 0.25)).toBeCloseTo(90 * 0.25, 6); // inQuad(0.5) = 0.25
    expect(sampleChannel(ch, 0.5)).toBe(90);
    expect(sampleChannel(ch, 0.75)).toBeCloseTo(45, 6);
    expect(sampleChannel(ch, 2)).toBe(0);
  });

  it('el atajo s fija las dos escalas y los canales sin claves quedan en reposo', () => {
    const pose = new Float32Array(rig.bones.length * POSE_STRIDE);
    sampleClip(attack, 0.3, pose);
    const h = rig.boneIndex.get('head')! * POSE_STRIDE;
    expect([pose[h + 3], pose[h + 4], pose[h + 5], pose[h]]).toEqual([2, 2, 1, 0]);
  });

  it('eventos: intervalo semiabierto y búsqueda por nombre', () => {
    const seen: string[] = [];
    eventsBetween(attack, -1, 0.3, (n) => seen.push(n));
    eventsBetween(attack, 0.3, 0.5, (n) => seen.push(n));
    eventsBetween(attack, 0.5, 1, (n) => seen.push(n));
    expect(seen).toEqual(['swing', 'hit']);
    expect(eventTime(attack, 'hit', 0)).toBe(0.5);
    expect(eventTime(attack, 'nope', 0.42)).toBe(0.42);
  });

  it('un hueso inexistente en un clip se ignora con aviso', () => {
    const warns: string[] = [];
    const c = compileClip('x', { duration: 10, tracks: { ghost: [{ t: 0, rot: 1 }] } }, rig.boneIndex, (m) => warns.push(m));
    expect(c.channels).toHaveLength(0);
    expect(warns[0]).toMatch(/ghost/);
  });
});

describe('Puppet', () => {
  it('emite los eventos en su fotograma, vuelve al clip de fondo y mezcla', () => {
    const p = new Puppet(compileRig(TINY), 3);
    const events: string[] = [];
    p.onEvent = (n) => events.push(n);
    p.play('attack', { blend: 100 });
    p.update(150);
    expect(events).toEqual(['swing']);
    p.update(60);
    expect(events).toEqual(['swing', 'hit']);
    p.update(300);
    expect(p.clipName).toBe('idle');
    expect(p.inBase).toBe(true);
  });

  it('clip que falta → idle sin romper; bucles reemiten eventos al dar la vuelta', () => {
    const p = new Puppet(compileRig(TINY), 1);
    p.play('sad');
    expect(p.clip.name).toBe('idle');
    const ev: string[] = [];
    p.onEvent = (n) => ev.push(n);
    p.play('cheer', { blend: 0 });
    p.update(95);
    p.update(10);
    expect(ev).toEqual(['step', 'land', 'step']);
  });

  it('freezeAt deja una pose exacta y determinista', () => {
    const a = new Puppet(compileRig(TINY), 1);
    const b = new Puppet(compileRig(TINY), 99);
    a.freezeAt('attack', 0.5);
    b.freezeAt('attack', 0.5);
    expect(Array.from(a.world)).toEqual(Array.from(b.world));
    a.update(1000);
    expect(a.t).toBe(0.5);
  });
});

describe('personajes', () => {
  for (const [piece, def] of Object.entries(RIGS)) {
    it(`${def.id} (${piece}) trae los 12 clips, huesos de la convención y eventos obligatorios`, () => {
      const rig = compileRig(def);
      for (const name of CLIP_NAMES) expect(def.clips[name], name).toBeDefined();
      for (const bone of ['root', 'body', 'head', 'eye', 'weapon']) expect(rig.boneIndex.has(bone), bone).toBe(true);
      expect(clipOf(rig, 'attack').events.some((e) => e.name === 'hit')).toBe(true);
      expect(clipOf(rig, 'die').hold).toBe(true);
      expect(clipOf(rig, 'die').events.some((e) => e.name === 'gone')).toBe(true);
      expect(rig.anchors.has('weapon') && rig.anchors.has('center') && rig.anchors.has('top')).toBe(true);
      // Los bucles cierran: pose en t=0 igual a la de t=1.
      for (const name of CLIP_NAMES) {
        const c = clipOf(rig, name);
        if (!c.loop) continue;
        const p0 = new Float32Array(rig.bones.length * POSE_STRIDE);
        const p1 = new Float32Array(rig.bones.length * POSE_STRIDE);
        sampleClip(c, 0, p0);
        sampleClip(c, 1, p1);
        for (let i = 0; i < p0.length; i++) expect(p1[i], `${name}[${i}]`).toBeCloseTo(p0[i], 4);
      }
      // Dentro de los límites de la guía.
      expect(def.height).toBeLessThanOrEqual(135);
      const shapes = def.bones.reduce((n, b) => n + (b.shapes?.length ?? 0), 0);
      const halos = def.bones.reduce((n, b) => n + (b.halos?.length ?? 0), 0);
      expect(shapes).toBeLessThanOrEqual(25);
      expect(halos).toBeLessThanOrEqual(3);
    });
  }
});
