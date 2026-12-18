/**
 * Piezas Staunton del tablero clásico, rasterizadas a un caché por tamaño de casilla (en px de
 * dispositivo): así salen nítidas en pantallas retina y pintar una pieza es un drawImage 1:1.
 *
 * Origen: juego «cburnett» de Lichess (https://github.com/lichess-org/lila, public/piece/cburnett),
 * autor Colin M.L. Burnett, licencia GPLv2 o posterior (compatible con la GPL-3.0 de este proyecto).
 * Los SVG van tal cual en ./pieces/.
 */
import type { Color, PieceType } from '../../shared/types';
import wK from './pieces/wK.svg?raw';
import wQ from './pieces/wQ.svg?raw';
import wR from './pieces/wR.svg?raw';
import wB from './pieces/wB.svg?raw';
import wN from './pieces/wN.svg?raw';
import wP from './pieces/wP.svg?raw';
import bK from './pieces/bK.svg?raw';
import bQ from './pieces/bQ.svg?raw';
import bR from './pieces/bR.svg?raw';
import bB from './pieces/bB.svg?raw';
import bN from './pieces/bN.svg?raw';
import bP from './pieces/bP.svg?raw';

const SOURCES: Record<string, string> = { wK, wQ, wR, wB, wN, wP, bK, bQ, bR, bB, bN, bP };

/** SVG original de una pieza Staunton (para pintarla en DOM, p. ej. el selector de coronación). */
export function classicPieceSvg(color: Color, type: PieceType): string {
  return SOURCES[pieceKey(color, type)] ?? '';
}

export function pieceKey(color: Color, type: PieceType): string {
  return color + type.toUpperCase();
}

/** El SVG con su tamaño intrínseco fijado a `px` (el navegador lo rasteriza vectorial a ese tamaño). */
function sizedSvg(src: string, px: number): string {
  const open = src.indexOf('<svg');
  const end = src.indexOf('>', open);
  let tag = src.slice(open, end);
  tag = tag.replace(/\swidth="[^"]*"/, '').replace(/\sheight="[^"]*"/, '');
  return `${src.slice(0, open)}${tag} width="${px}" height="${px}"${src.slice(end)}`;
}

interface Entry {
  canvas: HTMLCanvasElement | null;
  loading: boolean;
}

/** Caché de piezas rasterizadas. `onReady` avisa cuando llega una (para repintar). */
export class PieceCache {
  private size = 0;
  private entries = new Map<string, Entry>();
  private generation = 0;

  constructor(private readonly onReady: () => void) {}

  /** Cambia el tamaño (px de dispositivo); invalida lo anterior si cambia. */
  setSize(px: number): void {
    const s = Math.max(1, Math.round(px));
    if (s === this.size) return;
    this.size = s;
    this.generation++;
    this.entries.clear();
  }

  /** Lienzo de la pieza al tamaño actual, o null si aún se está rasterizando. */
  get(color: Color, type: PieceType): HTMLCanvasElement | null {
    const key = pieceKey(color, type);
    let e = this.entries.get(key);
    if (!e) {
      e = { canvas: null, loading: true };
      this.entries.set(key, e);
      this.load(key, e);
    }
    return e.canvas;
  }

  /** Rasteriza todas (útil al montar: la primera pintura ya sale completa casi siempre). */
  warm(): void {
    for (const c of ['w', 'b'] as const) for (const t of ['k', 'q', 'r', 'b', 'n', 'p'] as const) this.get(c, t);
  }

  private load(key: string, entry: Entry): void {
    const src = SOURCES[key];
    if (!src || typeof Image === 'undefined') return;
    const gen = this.generation;
    const px = this.size;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (gen !== this.generation) return;
      const c = document.createElement('canvas');
      c.width = px;
      c.height = px;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, px, px);
      entry.canvas = c;
      entry.loading = false;
      this.onReady();
    };
    img.onerror = () => {
      entry.loading = false;
      console.error('[stage] no se pudo cargar la pieza', key);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sizedSvg(src, px))}`;
  }
}
