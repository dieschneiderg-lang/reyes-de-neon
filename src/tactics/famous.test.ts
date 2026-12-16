/**
 * Regresión con partidas famosas: eventos concretos en jugadas concretas.
 */
import { describe, expect, it } from 'vitest';
import { GAMES, at, eventOf, play, playGame } from './testkit';

describe('tactics: partidas famosas', () => {
  it('la Ópera (Morphy, 1858): clavadas, enroque largo, sacrificios y mate', () => {
    const g = playGame(GAMES.opera);
    expect(eventOf(at(g, 3, 'b'), 'clavada-relativa')).toMatchObject({ actor: 'g4', through: ['f3'], targets: ['d1'] });
    expect(eventOf(at(g, 7, 'w'), 'bateria')).toMatchObject({ actor: 'b3', partner: 'c4', targets: ['f7'] });
    expect(eventOf(at(g, 9, 'w'), 'clavada-relativa')).toMatchObject({ actor: 'g5', through: ['f6'], targets: ['e7'] });
    expect(eventOf(at(g, 12, 'w'), 'enroque-largo')).toMatchObject({ actor: 'c1', partner: 'd1' });
    expect(at(g, 13, 'w').ids).toContain('sacrificio');
    expect(eventOf(at(g, 16, 'w'), 'sacrificio-dama')).toMatchObject({ actor: 'b8', targets: ['d7'] });
    expect(eventOf(at(g, 16, 'w'), 'desviacion')).toMatchObject({ actor: 'b8', targets: ['d7'] });
    expect(at(g, 16, 'w').ids).not.toContain('jaque-intermedio');
    expect(at(g, 17, 'w').ids).toEqual(['mate']);
    expect(eventOf(at(g, 17, 'w'), 'mate')).toMatchObject({ actor: 'd8', targets: ['e8'] });
  });

  it('el mate de Legal: sacrificio de dama encubierto, jaque intermedio y mate', () => {
    const g = playGame(GAMES.legal);
    expect(at(g, 3, 'b').ids).toContain('clavada-relativa');
    expect(eventOf(at(g, 5, 'w'), 'sacrificio')).toMatchObject({ actor: 'e5' });
    expect(eventOf(at(g, 6, 'w'), 'jaque-intermedio')).toMatchObject({ actor: 'f7', targets: ['e8'] });
    expect(at(g, 7, 'w').ids).toEqual(['mate']);
  });

  it('el mate del pastor y el del loco', () => {
    const pastor = playGame(GAMES.pastor);
    expect(at(pastor, 3, 'w').ids).toContain('rayos-x');
    expect(eventOf(at(pastor, 4, 'w'), 'mate-pastor')).toMatchObject({ actor: 'f7', partner: 'c4', targets: ['e8'] });
    expect(at(pastor, 4, 'w').ids).toEqual(['mate-pastor']);
    const loco = playGame(GAMES.loco);
    expect(at(loco, 2, 'b').ids).toEqual(['mate-loco']);
    expect(eventOf(at(loco, 2, 'b'), 'mate-loco')).toMatchObject({ actor: 'h4', targets: ['e1'], by: 'b' });
  });

  it('el legado de Philidor: jaque doble, sacrificio de dama y mate de la coz', () => {
    const g = play('r6k/6pp/8/4N3/8/1Q6/6PP/6K1 w - - 0 1', ['Nf7+', 'Kg8', 'Nh6+', 'Kh8', 'Qg8+', 'Rxg8', 'Nf7#']);
    expect(g[2].ids).toContain('jaque-doble');
    expect(g[4].ids).toContain('sacrificio-dama');
    expect(g[6].ids).toEqual(['mate-coz']);
    expect(eventOf(g[6], 'mate-coz')).toMatchObject({ actor: 'f7', targets: ['h8'] });
  });

  it('Torre – Lasker (1925): el molino', () => {
    const g = playGame(GAMES.torreLasker);
    expect(eventOf(at(g, 27, 'w'), 'jaque-descubierto')).toMatchObject({ actor: 'f6', partner: 'f7', targets: ['h8'] });
    expect(eventOf(at(g, 29, 'w'), 'molino')).toMatchObject({ actor: 'f6', partner: 'b7', targets: ['h8'] });
    expect(at(g, 29, 'w').ids).not.toContain('jaque-descubierto');
    expect(at(g, 31, 'w').ids).toContain('molino');
    expect(at(g, 11, 'w').ids).toContain('enroque-corto');
    expect(at(g, 11, 'b').ids).toContain('enroque-corto');
  });

  it('miniatura con al paso, subpromoción y enroque largo', () => {
    const g = playGame(GAMES.especiales);
    expect(eventOf(at(g, 3, 'w'), 'al-paso')).toMatchObject({ actor: 'f6', targets: ['f5'] });
    expect(eventOf(at(g, 5, 'w'), 'subpromocion')).toMatchObject({ actor: 'h8' });
    expect(at(g, 5, 'w').ids).not.toContain('coronacion');
    expect(eventOf(at(g, 7, 'b'), 'enroque-largo')).toMatchObject({ actor: 'c8', partner: 'd8' });
  });
});
