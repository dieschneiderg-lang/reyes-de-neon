/**
 * Datos de los ejercicios: formato de `public/puzzles/*.json`, validación y carga perezosa por trozos.
 *
 *   index.json = { version, total, chunks: [{ file, count, minRating, maxRating }], themes: { tema: n } }
 *   NN.json    = [[idLichess, fen, "uci uci …", rating, "tema tema …"], …]   (ordenados por rating)
 *
 * Convención de Lichess: el FEN es la posición ANTES de la jugada del rival; la 1.ª jugada de la lista
 * la hace el rival y el jugador busca la 2.ª, 4.ª…
 *
 * Cada ejercicio tiene un índice global (`gi`): su posición en el orden de los trozos. Es lo que se
 * guarda en el progreso (bitset), así que el orden de los archivos es parte del contrato.
 */
import { isPuzzleThemeId, type PuzzleThemeId } from './themes';

export interface PuzzleChunkInfo {
  file: string;
  count: number;
  minRating: number;
  maxRating: number;
  /** Índice global del primer ejercicio del trozo. */
  start: number;
}

export interface PuzzleIndex {
  version: number;
  total: number;
  chunks: PuzzleChunkInfo[];
  themes: Partial<Record<PuzzleThemeId, number>>;
}

export interface Puzzle {
  /** Índice global (posición en el orden de los trozos). */
  gi: number;
  /** Id de Lichess (para enlazar: lichess.org/training/<id>). */
  id: string;
  fen: string;
  /** Jugadas en UCI: [rival, jugador, rival, jugador, …]. */
  moves: string[];
  rating: number;
  themes: PuzzleThemeId[];
}

const FILE_RE = /^[\w-]+\.json$/;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/** Valida index.json. Lanza si no tiene la forma esperada (sin él no hay nada que hacer). */
export function parseIndex(raw: unknown): PuzzleIndex {
  if (!raw || typeof raw !== 'object') throw new Error('Índice de ejercicios no válido');
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.chunks)) throw new Error('Índice de ejercicios sin trozos');
  const chunks: PuzzleChunkInfo[] = [];
  let start = 0;
  for (const c of o.chunks as unknown[]) {
    const r = (c ?? {}) as Record<string, unknown>;
    if (typeof r.file !== 'string' || !FILE_RE.test(r.file) || !isFiniteNumber(r.count) || r.count < 0) {
      throw new Error('Trozo de ejercicios no válido en el índice');
    }
    const minRating = isFiniteNumber(r.minRating) ? r.minRating : 0;
    const maxRating = isFiniteNumber(r.maxRating) ? r.maxRating : 4000;
    chunks.push({ file: r.file, count: Math.floor(r.count), minRating, maxRating, start });
    start += Math.floor(r.count);
  }
  const themes: Partial<Record<PuzzleThemeId, number>> = {};
  if (o.themes && typeof o.themes === 'object') {
    for (const [k, v] of Object.entries(o.themes as Record<string, unknown>)) {
      if (isPuzzleThemeId(k) && isFiniteNumber(v)) themes[k] = v;
    }
  }
  return { version: isFiniteNumber(o.version) ? o.version : 1, total: start, chunks, themes };
}

/** Convierte una fila de un trozo en ejercicio. Devuelve null si está mal formada. */
export function parsePuzzleRow(row: unknown, gi: number): Puzzle | null {
  if (!Array.isArray(row) || row.length < 5) return null;
  const [id, fen, moves, rating, themes] = row as unknown[];
  if (typeof id !== 'string' || typeof fen !== 'string' || typeof moves !== 'string' || !isFiniteNumber(rating) || typeof themes !== 'string') {
    return null;
  }
  const list = moves.trim().split(/\s+/);
  if (list.length < 2 || !list.every((m) => UCI_RE.test(m))) return null;
  if (fen.split(' ').length < 4) return null;
  return {
    gi,
    id,
    fen,
    moves: list,
    rating: Math.round(rating),
    themes: themes.split(/\s+/).filter(isPuzzleThemeId),
  };
}

/** Convierte un trozo entero. Las filas rotas se saltan (el índice global de las demás se respeta). */
export function parseChunk(raw: unknown, start: number): Puzzle[] {
  if (!Array.isArray(raw)) throw new Error('Trozo de ejercicios no válido');
  const out: Puzzle[] = [];
  raw.forEach((row, i) => {
    const p = parsePuzzleRow(row, start + i);
    if (p) out.push(p);
  });
  return out;
}

/** Lee un archivo de `puzzles/` y devuelve su JSON ya parseado. */
export type PuzzleLoader = (file: string) => Promise<unknown>;

/**
 * Cargador por defecto: `fetch` relativo a la base de la app (nunca desde «/»: la app vive en una
 * subruta en GitHub Pages y con recursos locales dentro del APK).
 */
export function createFetchLoader(base: string = import.meta.env.BASE_URL ?? './'): PuzzleLoader {
  const root = base.endsWith('/') ? base : `${base}/`;
  return async (file) => {
    const res = await fetch(`${root}puzzles/${file}`);
    if (!res.ok) throw new Error(`No se pudo cargar ${file} (${res.status})`);
    return res.json();
  };
}
