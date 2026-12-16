import { describe, expect, it } from 'vitest';
import { FRENZY_MS, START_FEN, TIME_CONTROLS } from '../shared/types';
import type { Color, GameResult, MoveInput, MoveRecord, Square, TimeControl } from '../shared/types';
import { Match } from './match';
import type { MatchEvents, MatchOptions } from './match';

type EventType = keyof MatchEvents;
const EVENT_TYPES: EventType[] = ['start', 'move', 'end', 'premove', 'drawOffer', 'frenzy', 'clockSync'];

interface Logged {
  type: EventType;
  payload: MatchEvents[EventType];
}

/** Partida con reloj simulado y un registro de todos los eventos, en orden. */
function setup(opts: Partial<MatchOptions> = {}) {
  let t = 5_000;
  const match = new Match({ timeControl: TIME_CONTROLS.turbo, ...opts, now: () => t });
  const log: Logged[] = [];
  for (const type of EVENT_TYPES) match.events.on(type, (payload) => log.push({ type, payload }));
  return {
    match,
    log,
    advance(ms: number) {
      t += ms;
    },
    types: () => log.map((e) => e.type),
    of<K extends EventType>(type: K): Array<MatchEvents[K]> {
      return log.filter((e) => e.type === type).map((e) => e.payload as MatchEvents[K]);
    },
    clear() {
      log.length = 0;
    },
  };
}

function mv(uci: string): MoveInput {
  const move: MoveInput = { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square };
  if (uci.length === 5) move.promotion = uci[4] as MoveInput['promotion'];
  return move;
}

/** Juega jugadas alternas empezando por quien tenga el turno. Falla si alguna es rechazada. */
function playAll(match: Match, ucis: string[]): MoveRecord {
  let last: MoveRecord | null = null;
  for (const uci of ucis) {
    last = match.play(match.snapshot().turn, mv(uci));
    expect(last, `la jugada ${uci} debería aceptarse`).not.toBeNull();
  }
  return last as MoveRecord;
}

const BALA = TIME_CONTROLS.bala; // 60 s, sin incremento
const TURBO = TIME_CONTROLS.turbo; // 120 s + 1 s

describe('Match: ciclo de vida', () => {
  it('antes de empezar está en idle y no acepta jugadas', () => {
    const { match, log, advance } = setup();
    const s = match.snapshot();
    expect(s).toEqual({
      phase: 'idle',
      fen: START_FEN,
      position: s.position,
      turn: 'w',
      ply: 0,
      history: [],
      lastMove: null,
      inCheck: false,
      checkSquare: null,
      clocks: { w: 120_000, b: 120_000 },
      running: null,
      result: null,
      captured: { w: [], b: [] },
      material: 0,
      premove: { w: null, b: null },
      drawOfferBy: null,
      timeControl: TURBO,
    });
    expect(Object.keys(s.position)).toHaveLength(32);

    advance(30_000);
    expect(match.play('w', mv('e2e4'))).toBeNull();
    expect(match.legalMovesFrom('e2')).toEqual([]);
    expect(match.needsPromotion('e2', 'e4')).toBe(false);
    match.tick();
    match.setPremove('b', mv('e7e5'));
    match.offerDraw('w');
    match.acceptDraw('b');
    match.declineDraw('b');
    match.flag('w');
    expect(log).toEqual([]);
    expect(match.snapshot().phase).toBe('idle');
    expect(match.snapshot().clocks).toEqual({ w: 120_000, b: 120_000 });
    expect(match.snapshot().premove).toEqual({ w: null, b: null });
  });

  it('start pasa a playing, arranca el reloj de quien mueve y solo vale una vez', () => {
    const { match, log, advance, of } = setup();
    match.start();
    expect(log.map((e) => e.type)).toEqual(['start']);
    expect(of('start')[0].phase).toBe('playing');
    expect(of('start')[0].running).toBe('w');
    advance(1_500);
    expect(match.snapshot().clocks).toEqual({ w: 118_500, b: 120_000 });
    match.start();
    match.start();
    expect(log.map((e) => e.type)).toEqual(['start']);
    expect(match.snapshot().clocks).toEqual({ w: 118_500, b: 120_000 });
  });

  it('con negras al turno en la posición inicial, arranca el reloj negro', () => {
    const { match, advance } = setup({ startFen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' });
    match.start();
    expect(match.snapshot().running).toBe('b');
    advance(2_000);
    expect(match.snapshot().clocks).toEqual({ w: 120_000, b: 118_000 });
    expect(match.play('w', mv('d2d4'))).toBeNull();
    expect(match.play('b', mv('e7e5'))?.san).toBe('e5');
    expect(match.snapshot().ply).toBe(1);
  });

  it('una posición inicial ya terminada empieza y acaba en el acto', () => {
    const { match, types, of } = setup({ startFen: 'R5k1/5ppp/8/8/8/8/8/4K3 b - - 0 1' });
    match.start();
    expect(types()).toEqual(['start', 'end']);
    expect(of('end')[0].result).toEqual({ winner: 'w', reason: 'checkmate' });
    expect(match.snapshot().phase).toBe('over');
    expect(match.snapshot().running).toBeNull();
  });

  it('lanza con un FEN inicial o un ritmo no válidos', () => {
    expect(() => new Match({ timeControl: TURBO, startFen: 'nada' })).toThrow(/FEN no válido/);
    expect(() => new Match({ timeControl: { ...TURBO, baseMs: Number.NaN } })).toThrow(RangeError);
  });

  it('partida completa hasta el mate (mate del pastor), con relojes', () => {
    const { match, advance, types, of } = setup();
    match.start();
    const script: Array<[number, Color, string]> = [
      [2_000, 'w', 'e2e4'],
      [3_000, 'b', 'e7e5'],
      [1_000, 'w', 'f1c4'],
      [4_000, 'b', 'b8c6'],
      [5_000, 'w', 'd1h5'],
      [2_000, 'b', 'g8f6'],
      [1_500, 'w', 'h5f7'],
    ];
    const records: MoveRecord[] = [];
    for (const [think, color, uci] of script) {
      advance(think);
      const record = match.play(color, mv(uci));
      expect(record, uci).not.toBeNull();
      records.push(record as MoveRecord);
    }
    expect(types()).toEqual(['start', 'move', 'move', 'move', 'move', 'move', 'move', 'move', 'end']);

    const moves = of('move');
    expect(moves.map((m) => m.record.san)).toEqual(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']);
    expect(moves.map((m) => m.record)).toEqual(records);
    expect(moves.every((m) => !m.byPremove)).toBe(true);
    expect(moves[0].fenBefore).toBe(START_FEN);
    for (let i = 1; i < moves.length; i++) expect(moves[i].fenBefore).toBe(moves[i - 1].record.fenAfter);
    // Cada evento lleva la foto de su momento.
    expect(moves.map((m) => m.snapshot.ply)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(moves[0].snapshot.clocks).toEqual({ w: 119_000, b: 120_000 });
    expect(moves[0].snapshot.running).toBe('b');
    expect(moves[1].snapshot.clocks).toEqual({ w: 119_000, b: 118_000 });
    expect(moves[1].snapshot.running).toBe('w');
    expect(moves[4].snapshot.inCheck).toBe(false);
    // La jugada que da mate ya ve la partida cerrada.
    expect(moves[6].snapshot.phase).toBe('over');
    expect(moves[6].snapshot.result).toEqual({ winner: 'w', reason: 'checkmate' });

    const end = of('end')[0];
    expect(end.result).toEqual({ winner: 'w', reason: 'checkmate' });
    expect(end.snapshot).toEqual({
      phase: 'over',
      fen: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4',
      position: end.snapshot.position,
      turn: 'b',
      ply: 7,
      history: records,
      lastMove: records[6],
      inCheck: true,
      checkSquare: 'e8',
      clocks: { w: 114_500, b: 114_000 },
      running: null,
      result: { winner: 'w', reason: 'checkmate' },
      captured: { w: ['p'], b: [] },
      material: 1,
      premove: { w: null, b: null },
      drawOfferBy: null,
      timeControl: TURBO,
    });
    expect(end.snapshot.position.f7).toEqual({ color: 'w', type: 'q' });

    // Terminada la partida, los relojes ya no corren.
    advance(50_000);
    expect(match.snapshot().clocks).toEqual({ w: 114_500, b: 114_000 });
  });
});

describe('Match: jugadas', () => {
  it('rechaza sin cambiar nada las jugadas fuera de turno o ilegales', () => {
    const { match, log, advance, clear } = setup();
    match.start();
    clear();
    advance(1_000);
    expect(match.play('b', mv('e7e5'))).toBeNull(); // no es su turno
    expect(match.play('w', mv('e2e5'))).toBeNull(); // ilegal
    expect(match.play('w', mv('e7e5'))).toBeNull(); // pieza del rival
    expect(match.play('w', { from: 'e2', to: 'e4', promotion: 'q' })).toBeNull(); // la pieza de coronación sobra
    expect(match.play('w', null as unknown as MoveInput)).toBeNull();
    expect(match.play('x' as Color, mv('e2e4'))).toBeNull();
    expect(log).toEqual([]);
    const s = match.snapshot();
    expect(s.ply).toBe(0);
    expect(s.turn).toBe('w');
    expect(s.running).toBe('w');
    expect(s.clocks).toEqual({ w: 119_000, b: 120_000 });
    // Y la buena sí entra.
    expect(match.play('w', mv('e2e4'))?.san).toBe('e4');
    expect(match.play('w', mv('d2d4'))).toBeNull(); // ya no es su turno
  });

  it('expone jugadas legales y coronaciones del bando que mueve', () => {
    const { match } = setup({ startFen: '4k3/P6p/8/8/8/8/7P/4K3 w - - 0 1' });
    match.start();
    expect(match.legalMovesFrom('h2')).toEqual([
      { from: 'h2', to: 'h3' },
      { from: 'h2', to: 'h4' },
    ]);
    expect(match.legalMovesFrom('h7')).toEqual([]);
    expect(match.needsPromotion('a7', 'a8')).toBe(true);
    expect(match.needsPromotion('h2', 'h3')).toBe(false);
    expect(match.play('w', mv('a7a8'))).toBeNull(); // falta la pieza
    const rec = match.play('w', mv('a7a8r'));
    expect(rec?.san).toBe('a8=R+');
    const s = match.snapshot();
    expect(s.inCheck).toBe(true);
    expect(s.checkSquare).toBe('e8');
    expect(s.material).toBe(5);
    expect(s.lastMove).toBe(rec);
    // Terminada la partida ya no hay jugadas que enseñar.
    match.resign('b');
    expect(match.legalMovesFrom('e8')).toEqual([]);
    expect(match.needsPromotion('a7', 'a8')).toBe(false);
  });

  it('el snapshot es una copia: tocarlo no altera la partida', () => {
    const tc: TimeControl = { ...TURBO };
    const { match } = setup({ timeControl: tc });
    tc.baseMs = 5; // cambiar el ritmo después de crear la partida no la afecta
    match.start();
    match.play('w', mv('e2e4'));
    match.setPremove('w', mv('d2d4'));
    const s = match.snapshot();
    delete s.position.e4;
    s.history.length = 0;
    s.clocks.w = 1;
    s.captured.w.push('q');
    (s.premove.w as MoveInput).to = 'h8';
    const again = match.snapshot();
    expect(again.position.e4).toEqual({ color: 'w', type: 'p' });
    expect(again.history).toHaveLength(1);
    expect(again.clocks.w).toBe(121_000);
    expect(again.captured.w).toEqual([]);
    expect(again.premove.w).toEqual({ from: 'd2', to: 'd4' });
    expect(again.timeControl.baseMs).toBe(120_000);
  });

  it('los empates automáticos cierran la partida tras la jugada: ahogado', () => {
    const { match, types, of } = setup({ startFen: '7k/8/6K1/8/8/8/5Q2/8 w - - 0 1' });
    match.start();
    expect(match.play('w', mv('f2f7'))?.san).toBe('Qf7');
    expect(types()).toEqual(['start', 'move', 'end']);
    expect(of('end')[0].result).toEqual({ winner: null, reason: 'stalemate' });
    expect(of('move')[0].snapshot.phase).toBe('over');
  });

  it('empate automático por material insuficiente', () => {
    const { match, of } = setup({ startFen: '8/8/8/4k3/8/8/4p3/4K3 w - - 0 1' });
    match.start();
    match.play('w', mv('e1e2'));
    expect(of('end').map((e) => e.result)).toEqual([{ winner: null, reason: 'insufficient' }]);
    expect(match.snapshot().captured).toEqual({ w: ['p'], b: [] });
  });

  it('empate automático por triple repetición', () => {
    const { match, types, of } = setup();
    match.start();
    playAll(match, ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1']);
    expect(match.snapshot().phase).toBe('playing');
    playAll(match, ['f6g8']);
    expect(types()).toEqual(['start', 'move', 'move', 'move', 'move', 'move', 'move', 'move', 'move', 'end']);
    expect(of('end')[0].result).toEqual({ winner: null, reason: 'threefold' });
    expect(match.play('w', mv('e2e4'))).toBeNull();
  });

  it('empate automático por la regla de las 50 jugadas', () => {
    const { match, of } = setup({ startFen: '8/8/4k3/8/8/8/R3K3/8 w - - 99 80' });
    match.start();
    match.play('w', mv('a2a3'));
    expect(of('end').map((e) => e.result)).toEqual([{ winner: null, reason: 'fifty-move' }]);
  });
});

describe('Match: premoves', () => {
  it('premove legal: se juega al instante cuando mueve el rival', () => {
    const { match, log, advance, types, of } = setup();
    match.start();
    match.setPremove('b', mv('e7e5'));
    expect(types()).toEqual(['start', 'premove']);
    expect(of('premove')[0]).toEqual({ color: 'b', move: { from: 'e7', to: 'e5' }, reason: 'set' });
    expect(match.snapshot().premove).toEqual({ w: null, b: { from: 'e7', to: 'e5' } });

    advance(3_000);
    const record = match.play('w', mv('e2e4'));
    expect(record?.san).toBe('e4'); // play devuelve la jugada pedida, no la del premove
    expect(types()).toEqual(['start', 'premove', 'move', 'premove', 'move']);

    const [first, second] = of('move');
    expect(first.byPremove).toBe(false);
    expect(first.record.san).toBe('e4');
    // La foto de la primera jugada es la de su momento: aún con el premove pendiente.
    expect(first.snapshot.ply).toBe(1);
    expect(first.snapshot.turn).toBe('b');
    expect(first.snapshot.premove.b).toEqual({ from: 'e7', to: 'e5' });
    expect(of('premove')[1]).toEqual({ color: 'b', move: { from: 'e7', to: 'e5' }, reason: 'played' });
    expect(second.byPremove).toBe(true);
    expect(second.record.san).toBe('e5');
    expect(second.record.color).toBe('b');
    expect(second.record.ply).toBe(2);
    expect(second.fenBefore).toBe(first.record.fenAfter);
    expect(second.snapshot.premove).toEqual({ w: null, b: null });

    // El reloj del premove apenas descuenta y suma su incremento.
    const s = match.snapshot();
    expect(s.clocks).toEqual({ w: 118_000, b: 121_000 });
    expect(s.running).toBe('w');
    expect(s.turn).toBe('w');
    expect(s.ply).toBe(2);
    expect(s.premove).toEqual({ w: null, b: null });
    expect(log).toHaveLength(5);
  });

  it('premove ilegal en la nueva posición: se borra con reason illegal', () => {
    const { match, types, of } = setup();
    match.start();
    match.setPremove('b', mv('d8h4')); // la dama aún está tapada por el peón de e7
    match.play('w', mv('e2e4'));
    expect(types()).toEqual(['start', 'premove', 'move', 'premove']);
    expect(of('premove')[1]).toEqual({ color: 'b', move: { from: 'd8', to: 'h4' }, reason: 'illegal' });
    const s = match.snapshot();
    expect(s.premove).toEqual({ w: null, b: null });
    expect(s.turn).toBe('b');
    expect(s.ply).toBe(1);
    expect(s.running).toBe('b');
    // Negras siguen pudiendo jugar con normalidad.
    expect(match.play('b', mv('e7e5'))?.san).toBe('e5');
  });

  it('un premove que deja de ser legal por la jugada del rival se descarta', () => {
    const { match, of } = setup();
    match.start();
    playAll(match, ['e2e4', 'd7d5']);
    match.setPremove('b', mv('d5d4')); // avanzar el peón…
    match.play('w', mv('e4d5')); // …que acaba de ser capturado
    expect(of('premove').map((p) => p.reason)).toEqual(['set', 'illegal']);
    expect(match.snapshot().turn).toBe('b');
  });

  it('un premove imposible se descarta en el acto', () => {
    const { match, of } = setup();
    match.start();
    match.setPremove('b', mv('a8b6')); // una torre no mueve así
    match.setPremove('b', mv('e5e4')); // casilla vacía
    match.setPremove('b', mv('e2e4')); // pieza del rival
    match.setPremove('b', mv('e7e7')); // no se mueve
    expect(of('premove').map((p) => p.reason)).toEqual(['illegal', 'illegal', 'illegal', 'illegal']);
    expect(of('premove')[0]).toEqual({ color: 'b', move: { from: 'a8', to: 'b6' }, reason: 'illegal' });
    expect(match.snapshot().premove.b).toBeNull();
    // Y sustituye (borra) al que hubiera.
    match.setPremove('b', mv('e7e5'));
    expect(match.snapshot().premove.b).toEqual({ from: 'e7', to: 'e5' });
    match.setPremove('b', mv('a8b6'));
    expect(match.snapshot().premove.b).toBeNull();
    // Casillas que no existen: se ignora sin evento y sin tocar nada.
    match.setPremove('b', mv('e7e5'));
    const before = of('premove').length;
    match.setPremove('b', { from: 'z9', to: 'e5' } as unknown as MoveInput);
    expect(of('premove')).toHaveLength(before);
    expect(match.snapshot().premove.b).toEqual({ from: 'e7', to: 'e5' });
  });

  it('en tu turno no hay premove: se ignora', () => {
    const { match, types } = setup();
    match.start();
    match.setPremove('w', mv('e2e4'));
    expect(types()).toEqual(['start']);
    expect(match.snapshot().premove).toEqual({ w: null, b: null });
    expect(match.snapshot().ply).toBe(0);
  });

  it('se puede borrar y sustituir', () => {
    const { match, of } = setup();
    match.start();
    match.setPremove('b', null); // nada que borrar: sin evento
    match.setPremove('b', mv('e7e5'));
    match.setPremove('b', null);
    match.setPremove('b', null);
    expect(of('premove')).toEqual([
      { color: 'b', move: { from: 'e7', to: 'e5' }, reason: 'set' },
      { color: 'b', move: null, reason: 'cleared' },
    ]);
    expect(match.snapshot().premove.b).toBeNull();
    match.setPremove('b', mv('e7e5'));
    match.setPremove('b', mv('d7d5'));
    match.play('w', mv('e2e4'));
    expect(match.snapshot().lastMove?.san).toBe('d5');
    expect(match.snapshot().ply).toBe(2);
  });

  it('un premove de peón que corona sin especificar pieza corona a dama', () => {
    const { match, types, of } = setup({ startFen: '7k/P7/8/8/8/8/8/K7 b - - 0 1' });
    match.start();
    match.setPremove('w', mv('a7a8'));
    match.play('b', mv('h8h7'));
    expect(types()).toEqual(['start', 'premove', 'move', 'premove', 'move']);
    expect(of('premove')[1]).toEqual({ color: 'w', move: { from: 'a7', to: 'a8', promotion: 'q' }, reason: 'played' });
    const promo = of('move')[1];
    expect(promo.byPremove).toBe(true);
    expect(promo.record.promotion).toBe('q');
    expect(promo.record.san).toBe('a8=Q');
    expect(promo.record.piece).toBe('p');
    expect(match.snapshot().position.a8).toEqual({ color: 'w', type: 'q' });
  });

  it('un premove de coronación respeta la pieza elegida (y puede cerrar la partida)', () => {
    const { match, types, of } = setup({ startFen: '7k/P7/8/8/8/8/8/K7 b - - 0 1' });
    match.start();
    match.setPremove('w', mv('a7a8n'));
    match.play('b', mv('h8h7'));
    // Rey y caballo contra rey: tablas por material insuficiente nada más coronar.
    expect(types()).toEqual(['start', 'premove', 'move', 'premove', 'move', 'end']);
    expect(of('move')[1].record.san).toBe('a8=N');
    expect(of('end')[0].result).toEqual({ winner: null, reason: 'insufficient' });
  });

  it('una pieza de coronación que sobra en un premove no lo estropea', () => {
    const { match } = setup();
    match.start();
    match.setPremove('b', { from: 'e7', to: 'e5', promotion: 'q' });
    match.play('w', mv('e2e4'));
    const last = match.snapshot().lastMove;
    expect(last?.san).toBe('e5');
    expect(last).not.toHaveProperty('promotion');
  });

  it('premove de recaptura: apunta a una casilla ocupada por una pieza propia', () => {
    const { match, of } = setup();
    match.start();
    playAll(match, ['e2e4', 'd7d5']);
    match.setPremove('b', mv('d8d5')); // ahora mismo ahí está su propio peón
    match.play('w', mv('e4d5'));
    expect(of('premove').map((p) => p.reason)).toEqual(['set', 'played']);
    expect(match.snapshot().lastMove?.san).toBe('Qxd5');
  });

  it('enroque como premove', () => {
    const { match } = setup({ startFen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1' });
    match.start();
    match.setPremove('b', mv('e8g8'));
    match.play('w', mv('e1c1'));
    const last = match.snapshot().lastMove;
    expect(last?.san).toBe('O-O');
    expect(last?.rookMove).toEqual({ from: 'h8', to: 'f8' });
  });

  it('un premove puede dar mate', () => {
    const { match, types, of } = setup();
    match.start();
    playAll(match, ['f2f3', 'e7e5']);
    match.setPremove('b', mv('d8h4'));
    match.play('w', mv('g2g4'));
    expect(types()).toEqual(['start', 'move', 'move', 'premove', 'move', 'premove', 'move', 'end']);
    expect(of('move')[3].record.san).toBe('Qh4#');
    expect(of('move')[3].byPremove).toBe(true);
    expect(of('end')[0].result).toEqual({ winner: 'b', reason: 'checkmate' });
  });

  it('si la jugada del rival termina la partida, el premove desaparece sin más', () => {
    const { match, types, of } = setup();
    match.start();
    playAll(match, ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6']);
    match.setPremove('b', mv('a7a6'));
    match.play('w', mv('h5f7'));
    expect(types().slice(-3)).toEqual(['premove', 'move', 'end']);
    expect(of('premove').map((p) => p.reason)).toEqual(['set']);
    expect(of('end')[0].snapshot.premove).toEqual({ w: null, b: null });
    expect(match.snapshot().premove).toEqual({ w: null, b: null });
  });

  it('después de un premove el turno vuelve y se puede encadenar otro', () => {
    const { match } = setup();
    match.start();
    match.setPremove('b', mv('e7e5'));
    match.play('w', mv('e2e4'));
    match.setPremove('b', mv('b8c6'));
    match.play('w', mv('g1f3'));
    const s = match.snapshot();
    expect(s.history.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(s.turn).toBe('w');
    // Dos premoves instantáneos: dos incrementos y ni un milisegundo gastado.
    expect(s.clocks.b).toBe(122_000);
  });
});

describe('Match: tablas, rendición y cierres impuestos', () => {
  it('oferta aceptada', () => {
    const { match, types, of } = setup();
    match.start();
    match.offerDraw('w');
    expect(of('drawOffer')).toEqual([{ by: 'w' }]);
    expect(match.snapshot().drawOfferBy).toBe('w');
    match.offerDraw('w'); // repetir no duplica
    match.acceptDraw('w'); // no puede aceptarse a sí mismo
    match.declineDraw('w'); // ni rechazarse
    expect(types()).toEqual(['start', 'drawOffer']);
    expect(match.snapshot().phase).toBe('playing');
    match.acceptDraw('b');
    expect(types()).toEqual(['start', 'drawOffer', 'end']);
    expect(of('end')[0].result).toEqual({ winner: null, reason: 'agreement' });
    expect(of('end')[0].snapshot.drawOfferBy).toBeNull();
    expect(match.snapshot().phase).toBe('over');
  });

  it('oferta rechazada', () => {
    const { match, types, of } = setup();
    match.start();
    match.offerDraw('b');
    match.declineDraw('w');
    expect(of('drawOffer')).toEqual([{ by: 'b' }, { by: null }]);
    expect(match.snapshot().drawOfferBy).toBeNull();
    match.acceptDraw('w'); // ya no hay nada que aceptar
    match.declineDraw('w');
    expect(types()).toEqual(['start', 'drawOffer', 'drawOffer']);
    expect(match.snapshot().phase).toBe('playing');
    // Se puede volver a ofrecer.
    match.offerDraw('b');
    expect(match.snapshot().drawOfferBy).toBe('b');
  });

  it('la oferta se retira sola cuando quien la recibió hace una jugada', () => {
    const { match, types, of } = setup();
    match.start();
    match.offerDraw('w');
    match.play('w', mv('e2e4')); // quien ofrece puede mover: la oferta sigue en pie
    expect(match.snapshot().drawOfferBy).toBe('w');
    expect(of('move')[0].snapshot.drawOfferBy).toBe('w');
    match.play('b', mv('e7e5')); // el que la recibió mueve: retirada
    expect(types()).toEqual(['start', 'drawOffer', 'move', 'move', 'drawOffer']);
    expect(of('drawOffer')).toEqual([{ by: 'w' }, { by: null }]);
    expect(of('move')[1].snapshot.drawOfferBy).toBeNull();
    expect(match.snapshot().drawOfferBy).toBeNull();
    match.acceptDraw('b'); // demasiado tarde
    expect(match.snapshot().phase).toBe('playing');
  });

  it('un premove del que recibió la oferta también la retira', () => {
    const { match, types } = setup();
    match.start();
    match.offerDraw('w');
    match.setPremove('b', mv('e7e5'));
    match.play('w', mv('e2e4'));
    expect(types()).toEqual(['start', 'drawOffer', 'premove', 'move', 'premove', 'move', 'drawOffer']);
    expect(match.snapshot().drawOfferBy).toBeNull();
  });

  it('dos ofertas cruzadas son tablas por acuerdo', () => {
    const { match, types, of } = setup();
    match.start();
    match.offerDraw('b');
    match.offerDraw('w');
    expect(types()).toEqual(['start', 'drawOffer', 'end']);
    expect(of('end')[0].result).toEqual({ winner: null, reason: 'agreement' });
  });

  it('aceptar sin oferta no hace nada', () => {
    const { match, types } = setup();
    match.start();
    match.acceptDraw('w');
    match.acceptDraw('b');
    match.declineDraw('b');
    expect(types()).toEqual(['start']);
    expect(match.snapshot().phase).toBe('playing');
  });

  it('rendición', () => {
    const { match, advance, types, of } = setup();
    match.start();
    match.play('w', mv('e2e4'));
    advance(2_000);
    match.resign('b');
    expect(types()).toEqual(['start', 'move', 'end']);
    expect(of('end')[0].result).toEqual({ winner: 'w', reason: 'resign' });
    const s = match.snapshot();
    expect(s.phase).toBe('over');
    expect(s.running).toBeNull();
    expect(s.result).toEqual({ winner: 'w', reason: 'resign' });
    advance(10_000);
    expect(match.snapshot().clocks).toEqual({ w: 121_000, b: 118_000 });
  });

  it('rendirse o abandonar antes de empezar también cierra la partida', () => {
    const a = setup();
    a.match.resign('w');
    expect(a.types()).toEqual(['end']);
    expect(a.of('end')[0].result).toEqual({ winner: 'b', reason: 'resign' });
    a.match.start(); // ya no empieza
    expect(a.types()).toEqual(['end']);
    expect(a.match.snapshot().phase).toBe('over');

    const b = setup();
    b.match.abandon('b');
    expect(b.of('end')[0].result).toEqual({ winner: 'w', reason: 'abandon' });
  });

  it('abandono del rival', () => {
    const { match, of } = setup();
    match.start();
    match.abandon('w');
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'b', reason: 'abandon' }]);
  });

  it('endWith impone el resultado que diga la red', () => {
    const a = setup();
    a.match.start();
    a.match.endWith({ winner: null, reason: 'agreement' });
    expect(a.of('end')[0].result).toEqual({ winner: null, reason: 'agreement' });

    const b = setup();
    b.match.start();
    b.advance(1_000);
    b.match.endWith({ winner: 'w', reason: 'timeout' });
    expect(b.of('end')[0].result).toEqual({ winner: 'w', reason: 'timeout' });
    // El reloj del que perdió por tiempo queda a cero.
    expect(b.match.snapshot().clocks).toEqual({ w: 119_000, b: 0 });
  });

  it('endWith ignora resultados incoherentes o basura', () => {
    const { match, types } = setup();
    match.start();
    match.endWith({ winner: 'w', reason: 'stalemate' }); // tablas con ganador
    match.endWith({ winner: null, reason: 'checkmate' }); // victoria sin ganador
    match.endWith({ winner: 'x', reason: 'resign' } as unknown as GameResult);
    match.endWith({ winner: 'w', reason: 'porque sí' } as unknown as GameResult);
    match.endWith(null as unknown as GameResult);
    expect(types()).toEqual(['start']);
    expect(match.snapshot().phase).toBe('playing');
  });

  it("todo lo que llega después de 'over' se ignora y 'end' se emite una sola vez", () => {
    const { match, log, advance, of } = setup({ timeControl: BALA });
    match.start();
    match.play('w', mv('e2e4'));
    match.setPremove('w', mv('d2d4'));
    match.offerDraw('b');
    match.resign('w');
    expect(of('end')).toHaveLength(1);
    const frozen = match.snapshot();
    const count = log.length;

    advance(500_000);
    match.tick();
    expect(match.play('b', mv('e7e5'))).toBeNull();
    expect(match.play('w', mv('d2d4'))).toBeNull();
    match.setPremove('w', mv('d2d4'));
    match.setPremove('w', null);
    match.offerDraw('w');
    match.acceptDraw('w');
    match.declineDraw('w');
    match.resign('b');
    match.abandon('b');
    match.flag('b');
    match.endWith({ winner: null, reason: 'agreement' });
    match.setClock('w', 1);
    match.start();
    match.tick();

    expect(log).toHaveLength(count);
    expect(of('end')).toHaveLength(1);
    expect(match.snapshot()).toEqual(frozen);
    expect(frozen.result).toEqual({ winner: 'b', reason: 'resign' });
    expect(frozen.premove).toEqual({ w: null, b: null });
    expect(frozen.drawOfferBy).toBeNull();
  });
});

describe('Match: banderas', () => {
  it('tick detecta la caída de bandera: gana el rival por tiempo', () => {
    const { match, advance, types, of } = setup({ timeControl: BALA });
    match.start();
    advance(59_999);
    match.tick();
    expect(match.snapshot().phase).toBe('playing');
    advance(1);
    match.tick();
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'b', reason: 'timeout' }]);
    expect(types()[types().length - 1]).toBe('end');
    const s = match.snapshot();
    expect(s.clocks).toEqual({ w: 0, b: 60_000 });
    expect(s.running).toBeNull();
    match.tick();
    expect(of('end')).toHaveLength(1);
  });

  it('también cae la bandera de las negras', () => {
    const { match, advance, of } = setup({ timeControl: BALA });
    match.start();
    advance(1_000);
    match.play('w', mv('e2e4'));
    advance(60_000);
    match.tick();
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'w', reason: 'timeout' }]);
    expect(match.snapshot().clocks).toEqual({ w: 59_000, b: 0 });
  });

  it('si el rival no tiene material de mate, la caída de bandera son tablas', () => {
    // Blancas: rey y peón. Negras: rey solo.
    const lone = setup({ timeControl: BALA, startFen: '8/8/4k3/8/8/8/P7/4K3 w - - 0 1' });
    lone.match.start();
    lone.advance(60_000);
    lone.match.tick();
    expect(lone.of('end').map((e) => e.result)).toEqual([{ winner: null, reason: 'timeout-insufficient' }]);

    // Negras: rey y caballo. Tampoco basta.
    const knight = setup({ timeControl: BALA, startFen: '8/8/4k3/8/8/8/Pn6/4K3 w - - 0 1' });
    knight.match.start();
    knight.advance(60_000);
    knight.match.tick();
    expect(knight.of('end').map((e) => e.result)).toEqual([{ winner: null, reason: 'timeout-insufficient' }]);

    // Pero si quien se queda sin tiempo es el del rey solo, gana el del peón.
    const pawn = setup({ timeControl: BALA, startFen: '8/8/4k3/8/8/8/P7/4K3 w - - 0 1' });
    pawn.match.start();
    pawn.match.play('w', mv('a2a3'));
    pawn.advance(60_000);
    pawn.match.tick();
    expect(pawn.of('end').map((e) => e.result)).toEqual([{ winner: 'w', reason: 'timeout' }]);
  });

  it('una jugada que llega con la bandera ya caída no entra: la partida acaba por tiempo', () => {
    const { match, advance, types, of } = setup({ timeControl: BALA });
    match.start();
    advance(61_000); // nadie llamó a tick
    expect(match.play('w', mv('e2e4'))).toBeNull();
    expect(types()).toEqual(['start', 'end']);
    expect(of('end')[0].result).toEqual({ winner: 'b', reason: 'timeout' });
    expect(match.snapshot().ply).toBe(0);
  });

  it('con la bandera caída, una jugada ILEGAL no cambia nada (lo cerrará tick)', () => {
    const { match, advance, types } = setup({ timeControl: BALA });
    match.start();
    advance(61_000);
    expect(match.play('w', mv('e2e5'))).toBeNull();
    expect(types()).toEqual(['start']);
    expect(match.snapshot().phase).toBe('playing');
    match.tick();
    expect(types()).toEqual(['start', 'end']);
  });

  it('un premove no salva a quien ya no tiene tiempo', () => {
    const { match, of } = setup({ timeControl: BALA });
    match.start();
    match.setClock('b', 0);
    match.setPremove('b', mv('e7e5'));
    match.play('w', mv('e2e4'));
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'w', reason: 'timeout' }]);
    expect(match.snapshot().ply).toBe(1);
  });

  it('flag fuerza la caída de bandera que comunica la red', () => {
    const { match, advance, of } = setup({ timeControl: BALA });
    match.start();
    advance(10_000);
    match.flag('b'); // ni siquiera es su turno, y le quedaba tiempo de sobra
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'w', reason: 'timeout' }]);
    expect(match.snapshot().clocks).toEqual({ w: 50_000, b: 0 });

    const draw = setup({ timeControl: BALA, startFen: '8/8/4k3/8/8/8/P7/4K3 w - - 0 1' });
    draw.match.start();
    draw.match.flag('w');
    expect(draw.of('end').map((e) => e.result)).toEqual([{ winner: null, reason: 'timeout-insufficient' }]);
  });

  it('un reloj parado que se pone a cero también pierde por tiempo', () => {
    const { match, of } = setup({ timeControl: BALA });
    match.start();
    match.setClock('b', 0);
    expect(match.snapshot().phase).toBe('playing'); // setClock no cierra: lo hace tick
    match.tick();
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'w', reason: 'timeout' }]);
  });

  it('margen de cortesía: la jugada del rival remoto llega a tiempo aunque la estimación local esté a cero', () => {
    const { match, advance, of } = setup({ timeControl: BALA, flagGraceMs: { b: 1_500 } });
    match.start();
    advance(1_000);
    match.play('w', mv('e2e4'));
    advance(60_000); // aquí, el reloj negro ya marca cero…
    match.tick();
    advance(1_000);
    match.tick();
    expect(match.snapshot().phase).toBe('playing'); // …pero aún está dentro del margen
    expect(match.snapshot().clocks.b).toBe(0);
    const rec = match.play('b', mv('e7e5'), { reportedClockMs: 400 });
    expect(rec?.san).toBe('e5');
    const s = match.snapshot();
    expect(s.clocks).toEqual({ w: 59_000, b: 400 });
    expect(s.running).toBe('w');
    expect(of('end')).toEqual([]);
  });

  it('margen de cortesía: pasado el margen, tick cierra por tiempo', () => {
    const { match, advance, of } = setup({ timeControl: BALA, flagGraceMs: { b: 1_500 } });
    match.start();
    match.play('w', mv('e2e4'));
    advance(61_499);
    match.tick();
    expect(match.snapshot().phase).toBe('playing');
    advance(1);
    match.tick();
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'w', reason: 'timeout' }]);
  });

  it('margen de cortesía: solo cubre al bando indicado', () => {
    const { match, advance, of } = setup({ timeControl: BALA, flagGraceMs: { b: 1_500 } });
    match.start();
    advance(60_000);
    match.tick();
    expect(of('end').map((e) => e.result)).toEqual([{ winner: 'b', reason: 'timeout' }]);
  });

  it('margen de cortesía sin reloj comunicado: a la jugada aceptada le queda el incremento', () => {
    const { match, advance } = setup({ timeControl: TURBO, flagGraceMs: { b: 2_000 } });
    match.start();
    match.play('w', mv('e2e4'));
    advance(120_500);
    expect(match.play('b', mv('e7e5'))?.san).toBe('e5');
    expect(match.snapshot().clocks.b).toBe(1_000);
    expect(match.snapshot().phase).toBe('playing');
  });

  it('con reloj comunicado, la jugada remota se acepta aunque la estimación local ya esté a cero', () => {
    const { match, advance, of } = setup({ timeControl: BALA });
    match.start();
    match.play('w', mv('e2e4'));
    advance(60_200); // estimación local agotada, pero nadie ha llamado a tick
    expect(match.play('b', mv('e7e5'), { reportedClockMs: 150 })?.san).toBe('e5');
    expect(match.snapshot().clocks.b).toBe(150);
    expect(of('end')).toEqual([]);
  });
});

describe('Match: frenesí', () => {
  it('se emite una sola vez por bando, al bajar de FRENZY_MS', () => {
    const { match, advance, of } = setup({ timeControl: BALA });
    match.start();
    advance(60_000 - FRENZY_MS);
    match.tick();
    expect(of('frenzy')).toEqual([]); // justo en el límite todavía no
    advance(1);
    match.tick();
    expect(of('frenzy')).toEqual([{ color: 'w' }]);
    advance(500);
    match.tick();
    match.tick();
    expect(of('frenzy')).toEqual([{ color: 'w' }]);

    match.play('w', mv('e2e4'));
    advance(60_000 - FRENZY_MS + 1);
    match.tick();
    match.tick();
    expect(of('frenzy')).toEqual([{ color: 'w' }, { color: 'b' }]);

    // Siguen jugando en frenesí: no se repite.
    match.play('b', mv('e7e5'));
    advance(3_000);
    match.tick();
    match.play('w', mv('g1f3'));
    advance(3_000);
    match.tick();
    expect(of('frenzy')).toHaveLength(2);
  });

  it('no se repite aunque el incremento devuelva el reloj por encima del umbral', () => {
    const { match, advance, of } = setup({ timeControl: TURBO });
    match.start();
    advance(100_500); // quedan 19,5 s
    match.tick();
    expect(of('frenzy')).toEqual([{ color: 'w' }]);
    match.play('w', mv('e2e4')); // 20,5 s con el incremento
    expect(match.snapshot().clocks.w).toBe(20_500);
    match.play('b', mv('e7e5'));
    advance(5_000); // otra vez por debajo
    match.tick();
    expect(of('frenzy')).toEqual([{ color: 'w' }]);
  });

  it('se detecta al jugar aunque nadie llame a tick, mirando el reloj antes del incremento', () => {
    const { match, advance, types, of } = setup({ timeControl: TURBO });
    match.start();
    advance(100_500);
    match.play('w', mv('e2e4')); // movió con 19,5 s; tras el incremento vuelve a tener 20,5 s
    expect(types()).toEqual(['start', 'move', 'frenzy']);
    expect(of('frenzy')).toEqual([{ color: 'w' }]);
  });

  it('el reloj comunicado y setClock también pueden disparar el frenesí', () => {
    const { match, types, of } = setup({ timeControl: TURBO });
    match.start();
    match.play('w', mv('e2e4'));
    match.play('b', mv('e7e5'), { reportedClockMs: 15_000 });
    expect(of('frenzy')).toEqual([{ color: 'b' }]);
    match.setClock('w', 10_000);
    expect(types()).toEqual(['start', 'move', 'move', 'frenzy', 'clockSync', 'frenzy']);
    expect(of('frenzy')).toEqual([{ color: 'b' }, { color: 'w' }]);
  });

  it('un ritmo que empieza por debajo del umbral entra en frenesí al empezar', () => {
    const { match, types, of } = setup({ timeControl: { ...BALA, baseMs: 10_000 } });
    expect(types()).toEqual([]);
    match.start();
    expect(types()).toEqual(['start', 'frenzy', 'frenzy']);
    expect(of('frenzy')).toEqual([{ color: 'w' }, { color: 'b' }]);
  });

  it('no hay frenesí si la partida termina en esa misma jugada', () => {
    const { match, advance, types } = setup({ timeControl: BALA });
    match.start();
    playAll(match, ['f2f3', 'e7e5', 'g2g4']);
    advance(45_000); // negras dan mate con 15 s
    match.play('b', mv('d8h4'));
    expect(types()).toEqual(['start', 'move', 'move', 'move', 'move', 'end']);
  });
});

describe('Match: sincronización de relojes', () => {
  it('reportedClockMs se aplica en vez del cálculo local', () => {
    const { match, advance } = setup({ timeControl: TURBO });
    match.start();
    advance(2_000);
    match.play('w', mv('e2e4'));
    advance(5_000);
    // El cálculo local daría 120 − 5 + 1 = 116 s; el rival dice que le quedan 117,25 s.
    match.play('b', mv('e7e5'), { reportedClockMs: 117_250 });
    const s = match.snapshot();
    expect(s.clocks).toEqual({ w: 119_000, b: 117_250 });
    expect(s.running).toBe('w');
    advance(1_000);
    expect(match.snapshot().clocks).toEqual({ w: 118_000, b: 117_250 });
  });

  it('un reloj comunicado que no es un número válido se ignora', () => {
    for (const bad of [Number.NaN, -5, Number.POSITIVE_INFINITY, '9000' as unknown as number]) {
      const { match, advance } = setup({ timeControl: TURBO });
      match.start();
      match.play('w', mv('e2e4'));
      advance(5_000);
      match.play('b', mv('e7e5'), { reportedClockMs: bad });
      expect(match.snapshot().clocks.b, String(bad)).toBe(116_000);
    }
  });

  it('setClock fija un reloj, avisa con clockSync y el reloj sigue corriendo', () => {
    const { match, advance, types, of } = setup({ timeControl: TURBO });
    match.start();
    advance(10_000);
    match.setClock('w', 30_000);
    expect(types()).toEqual(['start', 'clockSync']);
    expect(of('clockSync')).toEqual([{ color: 'w', ms: 30_000 }]);
    expect(match.snapshot().clocks).toEqual({ w: 30_000, b: 120_000 });
    expect(match.snapshot().running).toBe('w');
    advance(1_000);
    expect(match.snapshot().clocks.w).toBe(29_000);

    match.setClock('b', 90_000);
    expect(match.snapshot().clocks).toEqual({ w: 29_000, b: 90_000 });
    match.setClock('b', -10); // negativo = cero
    expect(of('clockSync')[2]).toEqual({ color: 'b', ms: 0 });
    match.setClock('b', Number.NaN); // se ignora
    match.setClock('x' as Color, 5);
    expect(of('clockSync')).toHaveLength(3);
  });

  it('setClock vale antes de empezar', () => {
    const { match, advance, of } = setup({ timeControl: TURBO });
    match.setClock('w', 45_000);
    match.setClock('b', 50_000);
    expect(of('clockSync')).toHaveLength(2);
    match.start();
    advance(1_000);
    expect(match.snapshot().clocks).toEqual({ w: 44_000, b: 50_000 });
  });
});

describe('Match: eventos y limpieza', () => {
  it('si un listener juega dentro del evento, los eventos siguen llegando en orden a todos', () => {
    const { match, log } = setup();
    const seenByFirst: string[] = [];
    const seenBySecond: string[] = [];
    let replied: MoveRecord | null = null;
    // Primer listener: un «bot» que contesta en el acto.
    match.events.on('move', ({ record }) => {
      seenByFirst.push(record.san);
      if (record.san === 'e4') replied = match.play('b', mv('e7e5'));
    });
    match.events.on('move', ({ record }) => {
      seenBySecond.push(record.san);
    });
    match.start();
    match.play('w', mv('e2e4'));
    expect((replied as MoveRecord | null)?.san).toBe('e5');
    expect(seenByFirst).toEqual(['e4', 'e5']);
    expect(seenBySecond).toEqual(['e4', 'e5']); // sin la cola, este vería primero e5
    expect(log.map((e) => e.type)).toEqual(['start', 'move', 'move']);
    expect(match.snapshot().ply).toBe(2);
  });

  it('un listener que lanza no rompe la partida ni a los demás listeners', () => {
    const { match, of } = setup();
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      match.events.on('move', () => {
        throw new Error('listener roto');
      });
      match.start();
      expect(match.play('w', mv('e2e4'))?.san).toBe('e4');
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(1);
    expect(of('move')).toHaveLength(1);
    expect(match.play('b', mv('e7e5'))?.san).toBe('e5');
  });

  it("dentro de 'end' la partida ya está cerrada para cualquier llamada", () => {
    const { match, of } = setup();
    match.events.on('end', () => {
      match.resign('w');
      match.endWith({ winner: null, reason: 'agreement' });
      expect(match.snapshot().phase).toBe('over');
    });
    match.start();
    match.resign('b');
    expect(of('end')).toHaveLength(1);
    expect(match.snapshot().result).toEqual({ winner: 'w', reason: 'resign' });
  });

  it('dispose deja la partida inerte y sin listeners', () => {
    const { match, log, advance } = setup();
    match.start();
    match.play('w', mv('e2e4'));
    const count = log.length;
    match.dispose();
    match.dispose();
    advance(500_000);
    expect(match.play('b', mv('e7e5'))).toBeNull();
    match.tick();
    match.resign('b');
    match.setClock('w', 5);
    match.offerDraw('w');
    match.setPremove('w', mv('d2d4'));
    match.flag('w');
    expect(log).toHaveLength(count);
    const s = match.snapshot(); // consultar sigue funcionando
    expect(s.ply).toBe(1);
    expect(s.running).toBeNull();
    expect(s.clocks).toEqual({ w: 121_000, b: 120_000 });
    expect(match.legalMovesFrom('e7')).toEqual([]);
  });

  it('dispose dentro de un listener corta la entrega de lo que quedaba', () => {
    const { match, log } = setup();
    match.start();
    match.setPremove('b', mv('e7e5'));
    log.length = 0;
    match.events.on('premove', () => match.dispose());
    match.play('w', mv('e2e4')); // encola: move, premove(played), move
    expect(log.map((e) => e.type)).toEqual(['move', 'premove']);
  });
});
