/**
 * Interacción con el tablero: tocar-tocar y arrastrar. Máquina de estados SIN DOM: la Stage le pasa
 * los eventos de puntero ya convertidos a px CSS del lienzo y ella decide qué pasa. Así se prueba en Node.
 *
 *  · Tocar una pieza propia la selecciona (y muestra sus destinos). Tocar la misma, la deselecciona.
 *    Tocar otra propia cambia la selección. Tocar un destino válido emite la jugada. Tocar fuera deselecciona.
 *  · Arrastrar: al pasar el umbral la pieza se levanta y sigue al dedo; al soltar sobre un destino
 *    válido emite la jugada; si no, vuelve a su casilla (y sigue seleccionada).
 *  · Solo cuenta un puntero a la vez (el resto se ignora: multitáctil no rompe nada). pointercancel
 *    cancela el arrastre sin emitir nada.
 *  · Premove: si la pieza es del bando `premoveFor` (y no del que juega ahora), cualquier destino
 *    distinto del origen vale y la jugada sale con premove = true.
 */
import type { Color, MoveInput, Piece, Square } from '../../shared/types';

export interface InteractionConfig {
  /** Bando que puede mover ahora ('both' = los dos, null = nadie). */
  color: Color | 'both' | null;
  /** Jugadas legales desde una casilla (las calcula el anfitrión: la arena no sabe de reglas). */
  legalMovesFrom: (sq: Square) => MoveInput[];
  /** Bando que puede preparar premoves (normalmente el del jugador mientras piensa el rival). */
  premoveFor?: Color | null;
}

export interface InteractionHost {
  squareAt(x: number, y: number): Square | null;
  pieceAt(sq: Square): Piece | null;
  select(sq: Square | null): void;
  moveIntent(from: Square, to: Square, premove: boolean): void;
  dragStart(from: Square, x: number, y: number): void;
  dragMove(x: number, y: number, over: Square | null): void;
  /** `accepted` = se soltó sobre un destino válido (ya se emitió la jugada). */
  dragEnd(from: Square, to: Square | null, accepted: boolean): void;
  /** Se tocó fuera sin nada seleccionado: el anfitrión puede anular un premove. */
  tapEmpty(): void;
}

interface Press {
  id: number;
  from: Square;
  x0: number;
  y0: number;
  threshold: number;
  dragging: boolean;
  /** Se pulsó sobre la pieza ya seleccionada: si no se arrastra, se deselecciona al soltar. */
  toggle: boolean;
}

export class InteractionController {
  config: InteractionConfig | null = null;
  selected: Square | null = null;
  /** Destinos marcados de la selección actual. */
  readonly dests = new Set<Square>();
  /** Destinos que son captura (para pintar anillo en vez de punto). */
  readonly captures = new Set<Square>();
  /** La selección actual es de premove (cualquier destino vale). */
  premoveMode = false;
  /** Casilla bajo el dedo durante un arrastre. */
  hover: Square | null = null;
  private press: Press | null = null;

  constructor(private readonly host: InteractionHost) {}

  get dragging(): boolean {
    return this.press?.dragging === true;
  }

  get dragFrom(): Square | null {
    return this.press?.dragging ? this.press.from : null;
  }

  setConfig(cfg: InteractionConfig | null): void {
    this.config = cfg;
    this.revalidate();
  }

  /** Tras un cambio de posición o de configuración: conserva la selección solo si sigue valiendo. */
  revalidate(): void {
    const sq = this.selected;
    if (!sq) return;
    const piece = this.host.pieceAt(sq);
    if (!piece || this.modeFor(piece.color) === null) {
      if (this.press?.dragging) this.cancelDrag();
      this.deselect();
      return;
    }
    this.computeDests(sq, piece.color);
  }

  /** ¿Puede tocar piezas de este bando? 'move' = jugar ya; 'premove' = preparar; null = no. */
  private modeFor(color: Color): 'move' | 'premove' | null {
    const cfg = this.config;
    if (!cfg) return null;
    if (cfg.color === 'both' || cfg.color === color) return 'move';
    if (cfg.premoveFor === color) return 'premove';
    return null;
  }

  private computeDests(sq: Square, color: Color): void {
    this.dests.clear();
    this.captures.clear();
    const cfg = this.config;
    if (!cfg) return;
    this.premoveMode = this.modeFor(color) === 'premove';
    let moves: MoveInput[] = [];
    try {
      moves = cfg.legalMovesFrom(sq) ?? [];
    } catch (err) {
      console.error('[stage] legalMovesFrom falló', err);
    }
    for (const m of moves) {
      if (m.from !== sq) continue;
      this.dests.add(m.to);
      const target = this.host.pieceAt(m.to);
      if (target && target.color !== color) this.captures.add(m.to);
    }
  }

  /** ¿Es `to` un destino válido para la selección actual? */
  canDrop(from: Square, to: Square): boolean {
    if (to === from) return false;
    if (this.dests.has(to)) return true;
    return this.premoveMode && this.dests.size === 0;
  }

  private selectSq(sq: Square, color: Color): void {
    this.selected = sq;
    this.computeDests(sq, color);
    this.host.select(sq);
  }

  deselect(): void {
    if (!this.selected) return;
    this.selected = null;
    this.dests.clear();
    this.captures.clear();
    this.premoveMode = false;
    this.host.select(null);
  }

  private emit(from: Square, to: Square): void {
    const premove = this.premoveMode;
    this.deselect();
    this.host.moveIntent(from, to, premove);
  }

  pointerDown(id: number, x: number, y: number, touch: boolean): void {
    if (this.press) return; // otro dedo: se ignora
    const sq = this.host.squareAt(x, y);
    if (!sq) {
      if (this.selected) this.deselect();
      else this.host.tapEmpty();
      return;
    }
    const piece = this.host.pieceAt(sq);
    const sel = this.selected;
    if (sel && this.canDrop(sel, sq) && !(piece && this.modeFor(piece.color) && piece.color === this.host.pieceAt(sel)?.color)) {
      this.emit(sel, sq);
      return;
    }
    if (piece && this.modeFor(piece.color)) {
      const toggle = sel === sq;
      if (!toggle) this.selectSq(sq, piece.color);
      this.press = { id, from: sq, x0: x, y0: y, threshold: touch ? 9 : 4, dragging: false, toggle };
      return;
    }
    if (sel) this.deselect();
    else this.host.tapEmpty();
  }

  pointerMove(id: number, x: number, y: number): void {
    const p = this.press;
    if (!p || p.id !== id) return;
    if (!p.dragging) {
      if (Math.hypot(x - p.x0, y - p.y0) < p.threshold) return;
      p.dragging = true;
      this.host.dragStart(p.from, x, y);
    }
    this.hover = this.host.squareAt(x, y);
    this.host.dragMove(x, y, this.hover);
  }

  pointerUp(id: number, x: number, y: number): void {
    const p = this.press;
    if (!p || p.id !== id) return;
    this.press = null;
    this.hover = null;
    if (!p.dragging) {
      if (p.toggle) this.deselect();
      return;
    }
    const to = this.host.squareAt(x, y);
    if (to && this.selected === p.from && this.canDrop(p.from, to)) {
      this.host.dragEnd(p.from, to, true);
      this.emit(p.from, to);
    } else {
      this.host.dragEnd(p.from, null, false);
    }
  }

  pointerCancel(id: number): void {
    if (!this.press || this.press.id !== id) return;
    this.cancelDrag();
  }

  /** Corta el gesto en curso (la pieza vuelve; no se emite nada). */
  cancelDrag(): void {
    const p = this.press;
    this.press = null;
    this.hover = null;
    if (p?.dragging) this.host.dragEnd(p.from, null, false);
  }
}
