/**
 * Propiedades sobre cientos de partidas completas (al azar y con jugadas «razonables»):
 * nunca lanza, solo ids del catálogo, casillas coherentes con el tablero, sin pares de ids
 * incompatibles… y rendimiento por jugada.
 */
import { describe, expect, it } from 'vitest';
import { isTacticId } from '../shared/tactics';
import type { TacticEvent, TacticId } from '../shared/tactics';
import type { Color, Square } from '../shared/types';
import { START_FEN, isSquare } from '../shared/types';
import { parseFen, sqIndex } from './board';
import type { Board } from './board';
import { detectTactics } from './index';
import { eventOf, last, play, syntheticGame } from './testkit';
import type { Step } from './testkit';

const GAMES = 300;

const MATES: TacticId[] = [
  'mate', 'mate-pasillo', 'mate-coz', 'mate-pastor', 'mate-loco', 'mate-beso', 'mate-charreteras', 'mate-escalera', 'mate-peon',
];
const FORKS: TacticId[] = ['tenedor', 'ataque-doble', 'tridente', 'ataque-cuadruple', 'tenedor-real', 'tenedor-familiar'];
const CHECK_KINDS: TacticId[] = ['jaque-doble', 'jaque-descubierto', 'jaque-cruzado', 'jaque-intermedio', 'molino', 'jaque-perpetuo'];
const MULTI: TacticId[] = ['ataque-descubierto', 'clavada-absoluta', 'clavada-relativa', 'pincho'];
/** En los objetivos de estas, la casilla es la de la pieza capturada (ya no está o la ocupa quien captura). */
const CAPTURE_TARGETS: TacticId[] = ['al-paso', 'pieza-colgada', 'cambio', 'ganar-calidad'];

function colorAt(b: Board, s: Square): Color | null {
  const p = b.sq[sqIndex(s)];
  if (p === 0) return null;
  return p >> 3 === 0 ? 'w' : 'b';
}

/** Devuelve la lista de problemas de una jugada (vacía si todo cuadra). */
function problems(step: Step): string[] {
  const out: string[] = [];
  const after = parseFen(step.move.fenAfter);
  const ids = step.ids;
  const count = (list: TacticId[]): number => ids.filter((id) => list.includes(id)).length;
  const opp = (c: Color): Color => (c === 'w' ? 'b' : 'w');

  for (const e of step.events) {
    if (!isTacticId(e.id)) out.push(`id fuera del catálogo: ${String(e.id)}`);
    if (![1, 2, 3, 4, 5].includes(e.intensity)) out.push(`${e.id}: intensidad ${e.intensity}`);
    const all: Square[] = [...e.targets, ...(e.through ?? [])];
    if (e.actor) all.push(e.actor);
    if (e.partner) all.push(e.partner);
    for (const l of e.lines ?? []) all.push(l.from, l.to);
    for (const s of all) if (!isSquare(s)) out.push(`${e.id}: casilla inválida ${String(s)}`);
    if (e.actor && colorAt(after, e.actor) !== e.by) out.push(`${e.id}: en actor ${e.actor} no hay pieza de ${e.by}`);
    if (e.partner && colorAt(after, e.partner) !== e.by) out.push(`${e.id}: en partner ${e.partner} no hay pieza de ${e.by}`);
    for (const s of e.through ?? []) if (colorAt(after, s) === null) out.push(`${e.id}: through ${s} vacía`);
    for (const t of e.targets) {
      const c = colorAt(after, t);
      if (CAPTURE_TARGETS.includes(e.id)) {
        if (c !== null && t !== e.actor) out.push(`${e.id}: objetivo ${t} ocupado por otra pieza`);
      } else if (c !== opp(e.by)) {
        out.push(`${e.id}: en objetivo ${t} no hay pieza rival de ${e.by}`);
      }
    }
    if (e.targets.length !== new Set(e.targets).size) out.push(`${e.id}: objetivos repetidos`);
  }

  // Incompatibilidades: lo más específico gana.
  if (count(MATES) > 1) out.push(`varios mates: ${ids.join(',')}`);
  if (count(MATES) > 0 && (ids.includes('jaque') || count(CHECK_KINDS) > 0 || ids.includes('ahogado'))) out.push(`mate y jaque/ahogado: ${ids.join(',')}`);
  if (ids.includes('jaque') && count(CHECK_KINDS) > 0) out.push(`jaque y jaque específico: ${ids.join(',')}`);
  if (ids.includes('jaque-doble') && ids.includes('jaque-descubierto')) out.push('jaque doble y descubierto');
  if (ids.includes('molino') && ids.includes('jaque-descubierto')) out.push('molino y descubierto');
  if (ids.includes('coronacion') && ids.includes('subpromocion')) out.push('coronación y subpromoción');
  if (ids.includes('sacrificio') && ids.includes('sacrificio-dama')) out.push('sacrificio y sacrificio de dama');
  if (count(['pieza-colgada', 'cambio', 'ganar-calidad']) > 1) out.push(`varias capturas: ${ids.join(',')}`);
  const forkActors = step.events.filter((e) => FORKS.includes(e.id)).map((e) => e.actor);
  if (forkActors.length !== new Set(forkActors).size) out.push(`dos ataques múltiples con el mismo actor: ${ids.join(',')}`);
  // Solo las tácticas de línea pueden repetirse (una dama puede clavar dos piezas), y nunca sobre la misma pieza.
  for (const id of ids) if (ids.indexOf(id) !== ids.lastIndexOf(id) && !MULTI.includes(id)) out.push(`${id} repetido`);
  const lineKeys = step.events.filter((e) => MULTI.includes(e.id)).map((e) => `${e.id}:${e.actor}:${e.targets.join()}:${(e.through ?? []).join()}`);
  if (lineKeys.length !== new Set(lineKeys).size) out.push('táctica de línea duplicada');
  // Orden: de más a menos intensidad.
  for (let i = 1; i < step.events.length; i++) {
    if (step.events[i].intensity > step.events[i - 1].intensity) out.push('eventos sin ordenar por intensidad');
  }
  // Jaques solo si la jugada da jaque; mates solo si es mate.
  if ((ids.includes('jaque') || ids.includes('jaque-doble') || ids.includes('jaque-descubierto')) && !step.move.isCheck) out.push('jaque sin jaque');
  if (count(MATES) > 0 && !step.move.isCheckmate) out.push('mate sin mate');
  if (step.move.isCheckmate && count(MATES) !== 1) out.push('mate sin anunciar');
  return out;
}

describe('tactics: propiedades sobre partidas completas', () => {
  it(`${GAMES} partidas: sin excepciones, ids válidos, casillas coherentes, sin incompatibles; y rendimiento`, () => {
    const times: number[] = [];
    const early: number[] = [];
    const seen = new Set<TacticId>();
    const errors: string[] = [];
    let plies = 0;
    for (let g = 0; g < GAMES; g++) {
      const steps = syntheticGame(7000 + g, g % 2 === 0 ? 'random' : 'greedy');
      for (const step of steps) {
        plies++;
        times.push(step.ms);
        if (step.move.ply <= 60) early.push(step.ms);
        for (const id of step.ids) seen.add(id);
        for (const p of problems(step)) errors.push(`[partida ${g}] ${step.ctx.fenBefore} ${step.move.san}: ${p}`);
      }
    }
    expect(errors.slice(0, 20)).toEqual([]);

    times.sort((a, b) => a - b);
    const mean = times.reduce((x, y) => x + y, 0) / times.length;
    const p95 = times[Math.floor(times.length * 0.95)];
    const max = times[times.length - 1];
    early.sort((a, b) => a - b);
    const earlyMean = early.reduce((x, y) => x + y, 0) / early.length;
    const earlyP95 = early[Math.floor(early.length * 0.95)];
    console.info(
      `[tactics] ${GAMES} partidas, ${plies} jugadas: media ${mean.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, máx ${max.toFixed(1)} ms; primeras 60 medias jugadas: media ${earlyMean.toFixed(3)} ms, p95 ${earlyP95.toFixed(3)} ms; ids vistos ${seen.size}/50`,
    );
    // Objetivo: < 2 ms de media. Margen amplio porque la máquina de pruebas puede ir cargada.
    expect(mean).toBeLessThan(4);
  });
});

describe('tactics: casos raros y datos rotos', () => {
  it('enroque con jaque de la torre: jaque descubierto (la torre da el jaque)', () => {
    const s = last('5k2/8/8/8/8/8/8/4K2R w K - 0 1', 'O-O+');
    expect(eventOf(s, 'jaque-descubierto')).toMatchObject({ actor: 'f1', partner: 'g1', targets: ['f8'] });
    expect(s.ids).toContain('enroque-corto');
    expect(s.ids).not.toContain('jaque');
  });

  it('al paso que destapa un jaque', () => {
    const s = last('8/8/8/R2pP2k/8/8/8/K7 w - d6 0 1', 'exd6+');
    expect(eventOf(s, 'jaque-descubierto')).toMatchObject({ actor: 'a5', partner: 'd6', targets: ['h5'] });
    expect(s.ids).toContain('al-paso');
  });

  it('la pieza recién coronada cuenta para el tenedor', () => {
    const s = last('2r5/qP2k3/8/8/8/8/7K/8 w - - 0 1', 'bxc8=N+');
    expect(eventOf(s, 'tenedor-real')).toMatchObject({ actor: 'c8', targets: ['e7', 'a7'] });
    expect(s.ids).toContain('subpromocion');
  });

  it('con datos que no cuadran, calla en vez de lanzar', () => {
    const [s] = play(START_FEN, ['e4']);
    expect(detectTactics({ ...s.ctx, move: { ...s.move, piece: 'n' } })).toEqual([]);
    expect(detectTactics({ ...s.ctx, fenBefore: 'basura' })).toEqual([]);
    expect(detectTactics({ ...s.ctx, fenBefore: '', move: { ...s.move, fenAfter: '' } })).toEqual([]);
    expect(detectTactics({ ...s.ctx, move: { ...s.move, from: 'z9' as Square } })).toEqual([]);
  });

  it('un historial que no encaja con la posición se ignora (sin intermedias ni molinos inventados)', () => {
    const steps = play('k7/8/8/3r4/8/8/3R4/3QK3 b - - 0 1', ['Rxd2', 'Qa4+']);
    const ctx = { ...steps[1].ctx, history: [play(START_FEN, ['e4'])[0].move] };
    expect(detectTactics(ctx).map((e) => e.id)).not.toContain('jaque-intermedio');
  });
});
