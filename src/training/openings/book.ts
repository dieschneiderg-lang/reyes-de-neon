/**
 * Explorador de aperturas sobre la base libre de Lichess (CC0), generada por scripts/build-openings.mjs en
 * public/openings/openings.json (~640 KB, ~110 KB comprimido; se descarga solo al abrir aperturas).
 *
 *   const book = await loadOpeningBook();                     // fetch relativo a BASE_URL (una vez)
 *   book.explore(['e2e4', 'c7c5', 'c2c3']);
 *   // → { opening: { eco: 'B22', name: 'Defensa Siciliana: Variante Alapin', ply: 3 },
 *   //     continuations: [{ uci: 'd7d5', san: 'd5', eco, name, named: true }, …] }
 *
 * El nombre se busca por POSICIÓN (EPD) en cada paso de la partida, así que reconoce transposiciones.
 */
import { Rules } from '../../core';
import { uciToMove } from '../../shared/types';
import { epdOf } from './moves';

export interface OpeningName {
  eco: string;
  name: string;
}

export interface OpeningLineData {
  eco: string;
  name: string;
  /** Jugadas en UCI desde la posición inicial. */
  moves: string[];
  epd: string;
}

export interface OpeningContinuation extends OpeningName {
  uci: string;
  san: string;
  /** true si la posición tras esta jugada tiene nombre propio; si no, el nombre es el de la línea con nombre más cercana por debajo. */
  named: boolean;
}

export interface ExploreResult {
  /** Apertura (la última posición con nombre alcanzada), o null si aún no hay ninguna. */
  opening: (OpeningName & { ply: number }) | null;
  /** ¿Sigue la posición actual dentro de la base? */
  inBook: boolean;
  /** Continuaciones conocidas desde la posición actual. */
  continuations: OpeningContinuation[];
}

interface Node {
  children: Map<string, Node>;
  /** Índice de la línea que termina aquí, o -1. */
  line: number;
}

const ECO_RE = /^[A-E]\d\d$/;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** Valida y descomprime el JSON. Descarta filas rotas; lanza solo si el formato no es el esperado. */
export function parseOpeningData(raw: unknown): OpeningLineData[] {
  if (typeof raw !== 'object' || raw === null) throw new Error('Base de aperturas: formato desconocido');
  const data = raw as { v?: unknown; names?: unknown; lines?: unknown };
  if (data.v !== 1 || !Array.isArray(data.names) || !Array.isArray(data.lines)) throw new Error('Base de aperturas: versión desconocida');
  const names = data.names as unknown[];
  const out: OpeningLineData[] = [];
  for (const row of data.lines as unknown[]) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const [eco, ni, moves, epd] = row as unknown[];
    const name = typeof ni === 'number' ? names[ni] : undefined;
    if (typeof eco !== 'string' || !ECO_RE.test(eco) || typeof name !== 'string' || typeof moves !== 'string' || typeof epd !== 'string') continue;
    const list = moves.split(' ');
    if (list.length === 0 || !list.every((m) => UCI_RE.test(m))) continue;
    out.push({ eco, name, moves: list, epd });
  }
  return out;
}

export class OpeningBook {
  readonly lines: readonly OpeningLineData[];
  private readonly root: Node = { children: new Map(), line: -1 };
  private readonly byEpd = new Map<string, number>();
  private readonly nodeByLine: Node[] = [];
  private readonly nearestCache = new Map<Node, number>();

  constructor(lines: readonly OpeningLineData[]) {
    this.lines = lines;
    lines.forEach((l, i) => {
      let n = this.root;
      for (const m of l.moves) {
        let c = n.children.get(m);
        if (!c) {
          c = { children: new Map(), line: -1 };
          n.children.set(m, c);
        }
        n = c;
      }
      // Si dos filas llegan al mismo nodo, manda la primera (la más corta: vienen ordenadas).
      if (n.line < 0) n.line = i;
      this.nodeByLine[i] = n;
      if (!this.byEpd.has(l.epd)) this.byEpd.set(l.epd, i);
    });
  }

  get size(): number {
    return this.lines.length;
  }

  /** Nombre de la posición exacta (por EPD), o null. */
  nameOfPosition(fen: string): OpeningName | null {
    const i = this.byEpd.get(epdOf(fen));
    return i === undefined ? null : { eco: this.lines[i].eco, name: this.lines[i].name };
  }

  /**
   * Explora tras una secuencia de jugadas UCI desde la posición inicial.
   * Las jugadas ilegales cortan la secuencia (se explora hasta la última legal).
   */
  explore(ucis: readonly string[]): ExploreResult {
    const rules = new Rules();
    let opening: ExploreResult['opening'] = null;
    let node: Node | null = this.root;
    for (let i = 0; i < ucis.length; i++) {
      const m = uciToMove(ucis[i]);
      if (!m || !rules.play(m)) break;
      node = node?.children.get(ucis[i]) ?? null;
      const li = this.byEpd.get(epdOf(rules.fen()));
      if (li !== undefined) {
        opening = { eco: this.lines[li].eco, name: this.lines[li].name, ply: i + 1 };
        // Transposición: seguimos desde el nodo de esa línea.
        if (!node) node = this.nodeByLine[li];
      }
    }
    if (!node) return { opening, inBook: false, continuations: [] };
    const continuations: OpeningContinuation[] = [];
    for (const [uci, child] of node.children) {
      const rec = rules.clone().play(uciToMove(uci) ?? { from: 'a1', to: 'a1' });
      if (!rec) continue;
      const li = child.line >= 0 ? child.line : this.nearestNamed(child);
      if (li < 0) continue;
      continuations.push({ uci, san: rec.san, eco: this.lines[li].eco, name: this.lines[li].name, named: child.line >= 0 });
    }
    // Primero las que tienen nombre propio; luego por ECO y nombre.
    continuations.sort((a, b) => Number(b.named) - Number(a.named) || a.eco.localeCompare(b.eco) || a.name.localeCompare(b.name));
    return { opening, inBook: true, continuations };
  }

  /**
   * Busca líneas cuyo nombre o ECO contenga todas las palabras del texto (para elegir líneas del catálogo).
   * Sin distinguir mayúsculas, tildes ni guiones: «caro kann», «Caro-Kann» y «CARO KANN» dan lo mismo.
   * Primero las líneas cuyo nombre principal contiene lo buscado y, a igualdad, las más cortas.
   */
  search(text: string, limit = 50): (OpeningLineData & { index: number })[] {
    const words = normalizeSearch(text).split(' ').filter(Boolean);
    if (words.length === 0) return [];
    const q = words.join(' ');
    const hits: { i: number; rank: number }[] = [];
    for (let i = 0; i < this.lines.length; i++) {
      const l = this.lines[i];
      const name = normalizeSearch(l.name);
      const hay = `${l.eco.toLowerCase()} ${name}`;
      if (!words.every((w) => hay.includes(w))) continue;
      // 0: lo buscado está en el nombre principal (antes de «:»); 1: en la variante; 2: palabras sueltas.
      const main = normalizeSearch(l.name.split(':')[0]);
      const rank = main.includes(q) ? 0 : name.includes(q) ? 1 : 2;
      hits.push({ i, rank });
    }
    hits.sort((a, b) => a.rank - b.rank || this.lines[a.i].moves.length - this.lines[b.i].moves.length || a.i - b.i);
    return hits.slice(0, limit).map(({ i }) => ({ ...this.lines[i], index: i }));
  }

  /** Línea con nombre más cercana por debajo de un nodo (la de menos jugadas). */
  private nearestNamed(n: Node): number {
    const cached = this.nearestCache.get(n);
    if (cached !== undefined) return cached;
    let found = -1;
    const queue: Node[] = [n];
    while (queue.length && found < 0) {
      const cur = queue.shift() as Node;
      if (cur.line >= 0) found = cur.line;
      else for (const c of cur.children.values()) queue.push(c);
    }
    this.nearestCache.set(n, found);
    return found;
  }
}

/** Texto para buscar: minúsculas, sin tildes y con cualquier signo convertido en espacio. */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export type OpeningDataLoader = () => Promise<unknown>;

/** Cargador por defecto: fetch relativo a BASE_URL (funciona en GitHub Pages y en el APK). */
export function createOpeningFetchLoader(base: string = import.meta.env.BASE_URL): OpeningDataLoader {
  return async () => {
    const res = await fetch(`${base}openings/openings.json`);
    if (!res.ok) throw new Error(`No se pudo cargar la base de aperturas (${res.status})`);
    return res.json() as Promise<unknown>;
  };
}

let shared: Promise<OpeningBook> | null = null;

/** Carga (una vez) la base de aperturas. Si falla, el siguiente intento vuelve a descargar. */
export function loadOpeningBook(loader: OpeningDataLoader = createOpeningFetchLoader()): Promise<OpeningBook> {
  if (!shared) {
    shared = loader().then((raw) => new OpeningBook(parseOpeningData(raw)));
    shared.catch(() => {
      shared = null;
    });
  }
  return shared;
}
