/**
 * Canal UCI con Stockfish compartido: dónde está el motor, cómo se arranca su Web Worker y cómo se
 * leen sus líneas. Lo usan el bot de Stockfish (`stockfish.ts`) y el análisis de partidas
 * (`src/analysis`, la única excepción a la regla de no importar `engine` desde otro módulo).
 *
 * Aquí no hay estado: cada quien crea SU worker (el análisis nunca comparte motor con una partida).
 */

/** Ruta del motor, relativa a la raíz de la app (`base` de Vite). El .wasm va al lado del .js. */
export const STOCKFISH_SCRIPT = 'stockfish/stockfish-19-lite-single.js';

/** Puntuación grande con la que se representa un mate (en centipeones). */
export const MATE_SCORE_CP = 30_000;

/** URL absoluta del motor, respetando la subruta en la que se sirve la app (GitHub Pages, APK…). */
export function stockfishUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const href = typeof location !== 'undefined' ? location.href : 'http://localhost/';
  return new URL(`${base.endsWith('/') ? base : `${base}/`}${STOCKFISH_SCRIPT}`, href).href;
}

/** Crea un worker nuevo de Stockfish. Lanza si el navegador no tiene Workers o WebAssembly. */
export function createStockfishWorker(): Worker {
  if (typeof Worker === 'undefined') throw new Error('Sin Web Workers.');
  if (typeof WebAssembly !== 'object') throw new Error('Sin WebAssembly.');
  return new Worker(stockfishUrl());
}

/** Comando UCI `position` (jugadas UCI desde la posición inicial o desde un FEN). */
export function positionCommand(req: { moves: readonly string[]; startFen?: string }): string {
  const head = req.startFen !== undefined ? `position fen ${req.startFen.trim()}` : 'position startpos';
  return req.moves.length > 0 ? `${head} moves ${req.moves.join(' ')}` : head;
}

/** Trocea un mensaje del worker en líneas UCI no vacías. */
export function uciLines(data: unknown): string[] {
  if (typeof data !== 'string') return [];
  const out: string[] = [];
  for (const line of data.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '') out.push(trimmed);
  }
  return out;
}

/** Lo que trae una línea `info …` de Stockfish. La puntuación es desde el punto de vista del bando que mueve. */
export interface UciInfo {
  depth: number | null;
  seldepth: number | null;
  /** 1 si el motor no manda `multipv`. */
  multipv: number;
  /** Centipeones (si la puntuación es `cp`). */
  cp: number | null;
  /** Mate en N (positivo: da mate el bando que mueve; negativo: lo recibe; 0: ya está mateado). */
  mate: number | null;
  /** La puntuación es solo una cota (fallo de ventana de aspiración): poco fiable. */
  bound: 'lower' | 'upper' | null;
  nodes: number | null;
  nps: number | null;
  timeMs: number | null;
  /** Línea principal en UCI (vacía si la línea no trae `pv`). */
  pv: string[];
}

/** Interpreta una línea `info …`. Devuelve null si no es una línea de búsqueda (p. ej. `info string …`). */
export function parseUciInfo(line: string): UciInfo | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'info' || t[1] === 'string') return null;
  const info: UciInfo = {
    depth: null,
    seldepth: null,
    multipv: 1,
    cp: null,
    mate: null,
    bound: null,
    nodes: null,
    nps: null,
    timeMs: null,
    pv: [],
  };
  const num = (s: string | undefined): number | null => {
    if (s === undefined) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };
  for (let i = 1; i < t.length; i++) {
    const key = t[i];
    switch (key) {
      case 'depth':
        info.depth = num(t[++i]);
        break;
      case 'seldepth':
        info.seldepth = num(t[++i]);
        break;
      case 'multipv':
        info.multipv = num(t[++i]) ?? 1;
        break;
      case 'nodes':
        info.nodes = num(t[++i]);
        break;
      case 'nps':
        info.nps = num(t[++i]);
        break;
      case 'time':
        info.timeMs = num(t[++i]);
        break;
      case 'score': {
        const kind = t[i + 1];
        const value = num(t[i + 2]);
        i += 2;
        if (value === null) break;
        if (kind === 'cp') info.cp = value;
        else if (kind === 'mate') info.mate = value;
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') {
          info.bound = t[i + 1] === 'lowerbound' ? 'lower' : 'upper';
          i++;
        }
        break;
      }
      case 'pv':
        info.pv = t.slice(i + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));
        i = t.length;
        break;
      case 'currmove':
      case 'currmovenumber':
      case 'hashfull':
      case 'tbhits':
      case 'cpuload':
        i++;
        break;
      case 'wdl':
        i += 3;
        break;
      default:
        break;
    }
  }
  return info;
}

/** Puntuación de una línea `info` en centipeones (los mates como ±(MATE_SCORE_CP − N)). */
export function infoScoreCp(info: Pick<UciInfo, 'cp' | 'mate'>): number | null {
  if (info.mate !== null) {
    if (info.mate > 0) return MATE_SCORE_CP - info.mate;
    return -MATE_SCORE_CP - info.mate;
  }
  return info.cp;
}

/** Rango de una opción numérica (`option name X type spin default D min A max B`). */
export interface UciSpinOption {
  name: string;
  default: number;
  min: number;
  max: number;
}

/** Interpreta una línea `option name … type spin …`. Devuelve null para otras líneas u opciones. */
export function parseUciSpinOption(line: string): UciSpinOption | null {
  const m = /^option name (.+?) type spin default (-?\d+) min (-?\d+) max (-?\d+)\s*$/.exec(line.trim());
  if (!m) return null;
  return { name: m[1], default: Number(m[2]), min: Number(m[3]), max: Number(m[4]) };
}

/** Primera palabra tras `bestmove` (puede ser «(none)» en una posición terminal). */
export function parseBestmove(line: string): string | null {
  const t = line.trim().split(/\s+/);
  return t[0] === 'bestmove' ? (t[1] ?? null) : null;
}
