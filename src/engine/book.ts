/**
 * Mini libro de aperturas: unas cuantas líneas principales para que las partidas no empiecen
 * siempre igual y el bot abra «como una persona». Cada línea es una secuencia de jugadas UCI
 * desde la posición inicial. Se busca por prefijo exacto (no por transposición).
 *
 * Todas las líneas se validan en los tests (son legales de principio a fin).
 */
export const BOOK_LINES: readonly string[] = [
  // ── 1. e4 e5 ──
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7', // Española
  'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6', // Española, Berlinesa
  'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6', // Italiana
  'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5 e1g1 d7d6', // Dos caballos tranquila
  'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6', // Escocesa
  'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6 f1b5 f8b4 e1g1 e8g8', // Cuatro caballos
  'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5', // Petrov
  'e2e4 e7e5 g1f3 d7d6 d2d4 e5d4 f3d4 g8f6 b1c3 f8e7', // Philidor
  'e2e4 e7e5 b1c3 g8f6 f2f4 d7d5 f4e5 f6e4', // Vienesa
  'e2e4 e7e5 f1c4 g8f6 d2d3 b8c6 g1f3 f8c5', // Apertura de alfil
  // ── Siciliana ──
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6', // Najdorf
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6', // Dragón
  'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5', // Sveshnikov
  'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6 f1d3 g8f6', // Kan
  'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7 d2d3 d7d6', // Cerrada
  'e2e4 c7c5 c2c3 g8f6 e4e5 f6d5 d2d4 c5d4 g1f3 b8c6', // Alapin
  // ── Francesa, Caro-Kann y compañía ──
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7', // Francesa clásica
  'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6', // Francesa del avance
  'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5 g1f3 g8f6 f1d3 f8d6', // Francesa del cambio
  'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6', // Caro-Kann clásica
  'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2 c6c5', // Caro-Kann del avance
  'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c7c6', // Escandinava
  'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 g1f3 f8g7 f1e2 e8g8', // Pirc
  'e2e4 g8f6 e4e5 f6d5 d2d4 d7d6 g1f3 c8g4', // Alekhine
  // ── 1. d4 d5 ──
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8', // Gambito de dama rehusado
  'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 e7e6 e2e3 b8d7', // Semieslava
  'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5', // Eslava
  'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5', // Gambito de dama aceptado
  'd2d4 d7d5 c1f4 g8f6 e2e3 c7c5 c2c3 b8c6 b1d2 e7e6', // Londres
  'd2d4 d7d5 g1f3 g8f6 c2c4 e7e6 b1c3 f8e7 c1f4 e8g8', // Gambito de dama con Af4
  // ── Indias ──
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5', // Nimzoindia
  'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7 f1g2 f8e7', // India de dama
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8', // India de rey
  'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3', // Grünfeld
  'd2d4 g8f6 c2c4 c7c5 d4d5 e7e6 b1c3 e6d5 c4d5 d7d6', // Benoni
  'd2d4 g8f6 g1f3 g7g6 c1f4 f8g7 e2e3 e8g8 f1e2 d7d6', // Londres contra la India de rey
  'd2d4 f7f5 g2g3 g8f6 f1g2 e7e6 g1f3 f8e7', // Holandesa
  // ── Flanco ──
  'g1f3 d7d5 d2d4 g8f6 c2c4 e7e6 b1c3 f8e7',
  'g1f3 g8f6 c2c4 e7e6 b1c3 d7d5 d2d4 f8e7',
  'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7', // Réti / ataque indio de rey
  'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5', // Inglesa, cuatro caballos
  'c2c4 g8f6 b1c3 e7e5 g1f3 b8c6 e2e3 f8b4',
  'c2c4 c7c5 g1f3 g8f6 b1c3 b8c6 g2g3 g7g6', // Inglesa simétrica
  'c2c4 e7e6 b1c3 d7d5 d2d4 g8f6 c1g5 f8e7',
];

/** Prefijo de jugadas (unidas con espacio) → jugadas siguientes conocidas y cuántas líneas las juegan. */
let index: Map<string, Map<string, number>> | null = null;

function buildIndex(): Map<string, Map<string, number>> {
  const map = new Map<string, Map<string, number>>();
  for (const line of BOOK_LINES) {
    const moves = line.split(' ');
    let prefix = '';
    for (const move of moves) {
      let next = map.get(prefix);
      if (!next) {
        next = new Map();
        map.set(prefix, next);
      }
      next.set(move, (next.get(move) ?? 0) + 1);
      prefix = prefix ? `${prefix} ${move}` : move;
    }
  }
  return map;
}

export interface BookMove {
  uci: string;
  /** Número de líneas del libro que continúan así (sirve de peso al elegir). */
  weight: number;
}

/** Jugadas de libro para la partida que lleva estas jugadas desde la posición inicial. */
export function bookMoves(moves: readonly string[]): BookMove[] {
  index ??= buildIndex();
  const next = index.get(moves.join(' '));
  if (!next) return [];
  return [...next].map(([uci, weight]) => ({ uci, weight }));
}

/** Elige una jugada de libro con probabilidad proporcional a su peso. `random01` ∈ [0, 1). */
export function pickBookMove(candidates: readonly BookMove[], random01: number): string | null {
  let total = 0;
  for (const c of candidates) total += c.weight;
  if (total <= 0) return null;
  let roll = random01 * total;
  for (const c of candidates) {
    roll -= c.weight;
    if (roll < 0) return c.uci;
  }
  return candidates[candidates.length - 1].uci;
}
