/**
 * Repertorio inicial «de club», compacto y sólido. Validado con Stockfish 19 (scripts/validate-repertoire.mjs):
 * todas las jugadas son legales y ninguna jugada del bando del repertorio pierde más de ~60 cp a profundidad 20.
 *
 *  - Blancas: 1.e4 con la Italiana lenta (c3 + d3) contra 1…e5, Alapin (2.c3) contra la Siciliana, Avance
 *    contra Francesa y Caro-Kann, y líneas sencillas contra Escandinava, Pirc/Moderna, Alekhine, Philidor y Petrov.
 *  - Negras: Caro-Kann contra 1.e4; Gambito de Dama Rehusado contra 1.d4/1.c4/1.Nf3 (incluido el Londres).
 *
 * Solo `import type`: este archivo lo carga también Node (validador) sin compilar.
 */
import type { PresetLine } from './types';

export const PRESET_LINES: readonly PresetLine[] = [
  // ── Blancas ────────────────────────────────────────────────────────────────
  { color: 'w', name: 'Italiana: Giuoco Pianissimo', san: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 a4 Ba7 h3 h6 Nbd2 Re8' },
  { color: 'w', name: 'Italiana: Dos Caballos con d3', san: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6 c3 Na5 Bb5 a6 Ba4 b5 Bc2 c5' },
  { color: 'w', name: 'Italiana: Dos Caballos con …Bc5 y …d5', san: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 c3 O-O O-O d5 exd5 Nxd5 Re1 Bg4 h3 Bh5 Nbd2 Nf4' },
  { color: 'w', name: 'Italiana contra la Húngara', san: 'e4 e5 Nf3 Nc6 Bc4 Be7 d4 d6 d5 Nb8 Bd3 Nf6 c4 O-O Nc3 Nbd7 h3 Nc5 Bc2 a5' },
  { color: 'w', name: 'Contra la Philidor', san: 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7 Bf4 O-O Qd2 a6 O-O-O d5' },
  { color: 'w', name: 'Contra la Petrov', san: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Nc6 O-O Be7 c4 Nb4 Be2 O-O Nc3 Be6' },
  { color: 'w', name: 'Siciliana Alapin: 2…Nf6', san: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb5 dxe5 Nxe5 Bd7 Nxd7 Qxd7' },
  { color: 'w', name: 'Siciliana Alapin: 2…d5', san: 'e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3 e6 Be2 Nc6 O-O cxd4 cxd4 Be7 Nc3 Qd6 Be3 O-O' },
  { color: 'w', name: 'Siciliana Alapin: 2…e6', san: 'e4 c5 c3 e6 d4 d5 exd5 exd5 Nf3 Nc6 Bb5 Bd6 dxc5 Bxc5 O-O Ne7 Nbd2 O-O Nb3 Bb6' },
  { color: 'w', name: 'Siciliana Alapin: 2…d6', san: 'e4 c5 c3 d6 d4 Nf6 Bd3 cxd4 cxd4 Nc6 Ne2 g6 Nbc3 Bg7 O-O O-O h3 e5 d5 Nd4' },
  { color: 'w', name: 'Francesa: Avance con …Qb6', san: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 c4 Nbd2 Na5 Rb1 Bd7 Be2 Ne7 O-O Nf5' },
  { color: 'w', name: 'Francesa: Avance con …Bd7', san: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Bd7 Be2 Nge7 Na3 cxd4 cxd4 Nf5 Nc2 Qb6 O-O Be7' },
  { color: 'w', name: 'Caro-Kann: Avance (sistema Short)', san: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Nd7 O-O Ne7 c4 dxc4 Na3 Nd5 Nxc4 Be7' },
  { color: 'w', name: 'Escandinava: 3…Qa5', san: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Qe2 Bb4 O-O-O Nbd7 a3 Bxc3' },
  { color: 'w', name: 'Escandinava: 2…Nf6', san: 'e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6 c4 Nb6 Nc3 Bg7 h3 O-O Be3 Nc6 Qd2 e5 d5 Ne7' },
  { color: 'w', name: 'Contra la Pirc', san: 'e4 d6 d4 Nf6 Nc3 g6 Be3 Bg7 Qd2 c6 f3 b5 Nge2 Nbd7 Bh6 Bxh6 Qxh6 Bb7 a3 e5' },
  { color: 'w', name: 'Contra la Moderna', san: 'e4 g6 d4 Bg7 Nc3 d6 Be3 a6 Qd2 Nd7 h4 h5 Nf3 b5 Bd3 Bb7 a4 b4 Nd1 c5' },
  { color: 'w', name: 'Contra la Alekhine', san: 'e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4 Be2 e6 O-O Be7 h3 Bh5 c4 Nb6 Nc3 O-O Be3 d5' },

  // ── Negras ─────────────────────────────────────────────────────────────────
  { color: 'b', name: 'Caro-Kann: Clásica', san: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bd2 Ngf6 O-O-O Be7' },
  { color: 'b', name: 'Caro-Kann: Clásica con 3.Nd2', san: 'e4 c6 d4 d5 Nd2 dxe4 Nxe4 Bf5 Ng3 Bg6 Nf3 Nd7 h4 h6 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bf4 Ngf6' },
  { color: 'b', name: 'Caro-Kann: Avance (Short)', san: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Nd7 O-O Ne7 c4 dxc4 Na3 Nd5 Nxc4 Be7' },
  { color: 'b', name: 'Caro-Kann: Avance con 4.Nc3', san: 'e4 c6 d4 d5 e5 Bf5 Nc3 e6 g4 Bg6 Nge2 c5 h4 h5 Nf4 Bh7 Nxh5 cxd4 Qxd4 Nc6' },
  { color: 'b', name: 'Caro-Kann: Cambio', san: 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4 Qb3 Qd7 Nd2 e6 Ngf3 Bd6 Bxd6 Qxd6' },
  { color: 'b', name: 'Caro-Kann: Ataque Panov', san: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Be7 cxd5 Nxd5 Bd3 Nc6 O-O O-O Re1 Bf6' },
  { color: 'b', name: 'Caro-Kann: Dos Caballos', san: 'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3 e6 d4 Nf6 Bd3 dxe4 Nxe4 Qxd4 c3 Qd8 O-O Nbd7' },
  { color: 'b', name: 'Gambito de Dama Rehusado: Ortodoxa', san: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7 Nxd5 exd5 Rc1 Be6' },
  { color: 'b', name: 'Gambito de Dama Rehusado: Cambio', san: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6 e3 Be7 Bd3 Nbd7 Qc2 O-O Nf3 Re8 O-O Nf8' },
  { color: 'b', name: 'Gambito de Dama Rehusado: 5.Bf4', san: 'd4 d5 c4 e6 Nf3 Nf6 Nc3 Be7 Bf4 O-O e3 c5 dxc5 Bxc5 Qc2 Nc6 a3 Qa5 Rd1 Re8' },
  { color: 'b', name: 'Catalana', san: 'd4 d5 c4 e6 Nf3 Nf6 g3 Be7 Bg2 O-O O-O dxc4 Qc2 a6 a4 Bd7 Qxc4 Bc6 Bg5 a5' },
  { color: 'b', name: 'Contra el Londres', san: 'd4 d5 Bf4 Nf6 e3 c5 Nf3 Nc6 c3 e6 Nbd2 Bd6 Bg3 O-O Bd3 b6 Ne5 Bb7 f4 Ne7' },
  { color: 'b', name: 'Contra el Colle-Zukertort', san: 'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5 b3 Nc6 O-O Bd6 Bb2 O-O Nbd2 b6 a3 Bb7 Ne5 Qc7' },
  { color: 'b', name: 'Contra la Inglesa', san: 'c4 e6 Nf3 d5 g3 Nf6 Bg2 Be7 O-O O-O b3 c5 Bb2 Nc6 e3 b6 Nc3 Bb7 cxd5 Nxd5' },
  { color: 'b', name: 'Contra la Réti', san: 'Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O Nbd2 c5 e4 Nc6 Re1 b5 e5 Nd7' },
];
