/**
 * Tablero CLÁSICO: 2D plano visto desde arriba, piezas Staunton, sin escenario, cámara ni
 * coreografías. Es el modo para entrenar en serio (lo que verás en un torneo). Lo monta la Stage
 * cuando el estilo es 'classic' y le reenvía la misma API (posición, interacción, resaltados,
 * jugadas), así que partida y práctica no cambian de lógica.
 *
 *  - Pinta bajo demanda: sin animación no hay bucle (un fotograma por cambio).
 *  - Jugadas: solo un deslizamiento rápido (SLIDE_MS; 0 con movimiento reducido). Capturas sin efectos.
 *  - Tocar-tocar y arrastrar-soltar (InteractionController, el mismo que la arena).
 */
import type { SfxId } from '../../shared/sfx';
import { CLASSIC_ARROW_COLORS, type ArrowTone, type ClassicPalette } from '../../shared/themes';
import type { Color, MoveRecord, Piece, PieceType, Position, Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { InteractionController, type InteractionConfig } from '../input/interaction';
import { SLIDE_MS, slideProgress } from './anim';
import { ClassicGeometry } from './geometry';
import { PieceCache } from './pieces';

export interface ClassicHost {
  select(sq: Square | null): void;
  moveIntent(from: Square, to: Square, premove: boolean): void;
  premoveCancel(): void;
  sfx(id: SfxId, intensity?: number): void;
}

export interface ClassicHighlights {
  lastMove: { from: Square; to: Square } | null;
  check: Square | null;
  premove: { from: Square; to: Square } | null;
}

/** Flecha de análisis: de una casilla a otra, con su tono. */
export interface BoardArrow {
  from: Square;
  to: Square;
  tone?: ArrowTone;
}

interface Slide {
  piece: Piece;
  from: Square;
  to: Square;
}

const FILE_CHARS = 'abcdefgh';

export class ClassicBoard {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly geom = new ClassicGeometry();
  private readonly pieces: PieceCache;
  private readonly input: InteractionController;
  private readonly ro: ResizeObserver | null;

  private pos: Position = {};
  private palette: ClassicPalette;
  private reducedMotion: boolean;
  private hl: ClassicHighlights = { lastMove: null, check: null, premove: null };
  private arrows: BoardArrow[] = [];

  private raf = 0;
  private destroyed = false;
  private slides: Slide[] = [];
  private slideStart = 0;
  private slideMs = 0;
  private slideDone: (() => void) | null = null;
  private slideTimer: ReturnType<typeof setTimeout> | null = null;
  /** Jugada que se acaba de soltar arrastrando: ya está en su sitio, no se desliza. */
  private dropped: { from: Square; to: Square } | null = null;
  private drag: { from: Square; x: number; y: number } | null = null;
  private pointer: { id: number; touch: boolean } | null = null;
  private pointerRect: DOMRect | null = null;

  constructor(
    container: HTMLElement,
    private readonly host: ClassicHost,
    opts: { orientation: Color; palette: ClassicPalette; reducedMotion: boolean },
  ) {
    this.container = container;
    this.palette = opts.palette;
    this.reducedMotion = opts.reducedMotion;
    this.geom.orientation = opts.orientation;

    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      display: 'block',
      touchAction: 'none',
      userSelect: 'none',
      webkitUserSelect: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    canvas.style.setProperty('-webkit-tap-highlight-color', 'transparent');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Tablero de ajedrez');
    canvas.dataset.boardStyle = 'classic';
    // Detrás de las capas de UI que la pantalla pone encima (pistas, coronación…), como la arena.
    container.insertBefore(canvas, container.firstChild);
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('[stage] el navegador no da contexto 2D');
    this.ctx = ctx;

    this.pieces = new PieceCache(() => this.invalidate());
    this.input = new InteractionController({
      squareAt: (x, y) => this.geom.squareAt(x, y),
      pieceAt: (sq) => this.pos[sq] ?? null,
      select: (sq) => {
        this.host.sfx(sq ? 'select' : 'deselect', 0.5);
        this.host.select(sq);
        this.invalidate();
      },
      moveIntent: (from, to, premove) => {
        if (premove) this.host.sfx('premove-set', 0.6);
        this.host.moveIntent(from, to, premove);
        this.invalidate();
      },
      dragStart: (from, x, y) => {
        this.drag = { from, x, y };
        this.invalidate();
      },
      dragMove: (x, y) => {
        if (this.drag) {
          this.drag.x = x;
          this.drag.y = y;
        }
        this.invalidate();
      },
      dragEnd: (from, to, accepted) => {
        this.drag = null;
        this.dropped = accepted && to ? { from, to } : null;
        this.invalidate();
      },
      tapEmpty: () => {
        if (this.hl.premove) this.host.premoveCancel();
      },
    });

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('lostpointercapture', this.onPointerCancel);
    canvas.addEventListener('contextmenu', this.onContextMenu);

    this.ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.ro?.observe(container);
    this.resize();
  }

  // ── API (la misma que la Stage reenvía) ───────────────────────────────────

  get position(): Position {
    return { ...this.pos };
  }

  get interaction(): InteractionConfig | null {
    return this.input.config;
  }

  get animating(): boolean {
    return this.slides.length > 0;
  }

  get selected(): Square | null {
    return this.input.selected;
  }

  setPosition(position: Position): void {
    this.finishSlides();
    if (this.drag) this.input.cancelDrag();
    this.dropped = null;
    this.pos = { ...position };
    this.input.revalidate();
    this.invalidate();
  }

  setOrientation(color: Color): void {
    if (this.geom.orientation === color) return;
    this.geom.orientation = color;
    this.invalidate();
  }

  setPalette(p: ClassicPalette): void {
    this.palette = p;
    this.invalidate();
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
  }

  setInteraction(cfg: InteractionConfig | null): void {
    this.input.setConfig(cfg);
    this.invalidate();
  }

  setHighlights(h: ClassicHighlights): void {
    this.hl = { ...h };
    this.invalidate();
  }

  /** Flechas de análisis (sustituye las anteriores; [] las quita). */
  setArrows(arrows: readonly BoardArrow[]): void {
    this.arrows = arrows.filter((a) => a.from !== a.to).map((a) => ({ ...a }));
    this.invalidate();
  }

  clearSelection(): void {
    if (this.drag) this.input.cancelDrag();
    this.input.deselect();
    this.invalidate();
  }

  /** Aplica una jugada (ya validada por el anfitrión) con un deslizamiento corto. */
  playMove(record: MoveRecord, opts?: { instant?: boolean }): Promise<void> {
    this.finishSlides();
    const before = this.pos;
    const mover = before[record.from];
    const dropped = this.dropped;
    this.dropped = null;
    if (this.drag && (this.drag.from === record.from || this.drag.from === record.to)) this.input.cancelDrag();
    this.pos = parseFenPlacement(record.fenAfter);
    this.playSound(record);
    this.input.revalidate();

    const slides: Slide[] = [];
    const wasDropped = dropped !== null && dropped.from === record.from && dropped.to === record.to;
    // La pieza llega ya con su forma final (si corona, desliza la dama).
    const landed = this.pos[record.to] ?? mover;
    if (landed && !wasDropped) slides.push({ piece: landed, from: record.from, to: record.to });
    if (record.rookMove) {
      const rook = this.pos[record.rookMove.to];
      if (rook) slides.push({ piece: rook, from: record.rookMove.from, to: record.rookMove.to });
    }
    const ms = opts?.instant || this.reducedMotion ? 0 : SLIDE_MS;
    if (ms === 0 || slides.length === 0) {
      this.invalidate();
      return Promise.resolve();
    }
    this.slides = slides;
    this.slideStart = performance.now();
    this.slideMs = ms;
    // Red de seguridad: con la pestaña oculta no hay fotogramas, pero la promesa se resuelve igual.
    this.slideTimer = setTimeout(() => this.finishSlides(), ms + 60);
    const p = new Promise<void>((resolve) => {
      this.slideDone = resolve;
    });
    this.invalidate();
    return p;
  }

  squareRect(sq: Square): { x: number; y: number; width: number; height: number } {
    return this.geom.squareRect(sq);
  }

  debugPieces(): Array<{ square: Square; type: PieceType; color: Color; clip: string }> {
    const out: Array<{ square: Square; type: PieceType; color: Color; clip: string }> = [];
    for (const [sq, p] of Object.entries(this.pos) as Array<[Square, Piece]>) out.push({ square: sq, type: p.type, color: p.color, clip: 'classic' });
    out.sort((a, b) => (a.square < b.square ? -1 : 1));
    return out;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.finishSlides();
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro?.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerCancel);
    c.removeEventListener('lostpointercapture', this.onPointerCancel);
    c.removeEventListener('contextmenu', this.onContextMenu);
    c.remove();
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private playSound(r: MoveRecord): void {
    let id: SfxId;
    if (r.castle) id = 'castle';
    else if (r.promotion) id = 'promote';
    else if (r.captured) id = 'impact-light';
    else id = `move-${r.piece}` as SfxId;
    this.host.sfx(id, 0.7);
    if (r.isCheck) this.host.sfx(r.isCheckmate ? 'checkmate' : 'check', 0.8);
  }

  private finishSlides(): void {
    if (this.slideTimer) clearTimeout(this.slideTimer);
    this.slideTimer = null;
    const had = this.slides.length > 0;
    this.slides = [];
    const done = this.slideDone;
    this.slideDone = null;
    done?.();
    if (had) this.invalidate();
  }

  private resize(): void {
    if (this.destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.geom.layout(w, h, dpr);
    this.pieces.setSize(this.geom.sqDev);
    this.pieces.warm();
    this.paint(performance.now());
  }

  private invalidate(): void {
    if (this.destroyed || this.raf) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (ts: number): void => {
    this.raf = 0;
    if (this.destroyed) return;
    this.paint(ts);
    if (this.slides.length > 0) {
      if (ts - this.slideStart >= this.slideMs) this.finishSlides();
      else this.invalidate();
    }
  };

  private paint(now: number): void {
    const ctx = this.ctx;
    const g = this.geom;
    const pal = this.palette;
    const s = g.sqDev;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = pal.background;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (s <= 0) return;

    // Casillas.
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? pal.light : pal.dark;
        ctx.fillRect(g.xDev + col * s, g.yDev + row * s, s, s);
      }
    }

    // Resaltados de casilla.
    const fill = (sq: Square | null | undefined, color: string): void => {
      if (!sq) return;
      const r = g.squareRectDev(sq);
      ctx.fillStyle = color;
      ctx.fillRect(r.x, r.y, r.width, r.height);
    };
    if (this.hl.lastMove) {
      fill(this.hl.lastMove.from, pal.lastMove);
      fill(this.hl.lastMove.to, pal.lastMove);
    }
    if (this.hl.premove) {
      fill(this.hl.premove.from, pal.premove);
      fill(this.hl.premove.to, pal.premove);
    }
    fill(this.input.selected, pal.selected);
    if (this.drag && this.input.hover && this.input.hover !== this.drag.from) fill(this.input.hover, pal.hover);
    if (this.hl.check) {
      const r = g.squareRectDev(this.hl.check);
      const cx = r.x + s / 2;
      const cy = r.y + s / 2;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.62);
      grad.addColorStop(0, pal.checkInner);
      grad.addColorStop(0.3, pal.checkInner);
      grad.addColorStop(1, pal.checkOuter);
      ctx.fillStyle = grad;
      ctx.fillRect(r.x, r.y, r.width, r.height);
    }

    // Piezas quietas (las que se deslizan y la arrastrada, aparte).
    const moving = new Set<Square>();
    for (const sl of this.slides) moving.add(sl.to);
    for (const [sq, p] of Object.entries(this.pos) as Array<[Square, Piece]>) {
      if (moving.has(sq)) continue;
      const r = g.squareRectDev(sq);
      if (this.drag && this.drag.from === sq) {
        ctx.globalAlpha = 0.3;
        this.drawPiece(p, r.x, r.y);
        ctx.globalAlpha = 1;
        continue;
      }
      this.drawPiece(p, r.x, r.y);
    }

    // Coordenadas encima de las piezas quietas: siempre legibles.
    this.paintCoords();

    // Destinos: punto en casilla vacía, aro en captura.
    if (this.input.selected) {
      ctx.fillStyle = pal.dest;
      ctx.strokeStyle = pal.dest;
      for (const sq of this.input.dests) {
        const r = g.squareRectDev(sq);
        const cx = r.x + s / 2;
        const cy = r.y + s / 2;
        ctx.beginPath();
        if (this.input.captures.has(sq) || this.pos[sq]) {
          ctx.lineWidth = Math.max(2, s * 0.08);
          ctx.arc(cx, cy, s / 2 - ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.arc(cx, cy, s * 0.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Deslizamientos.
    if (this.slides.length > 0) {
      const k = slideProgress(now - this.slideStart, this.slideMs);
      for (const sl of this.slides) {
        const a = g.squareRectDev(sl.from);
        const b = g.squareRectDev(sl.to);
        this.drawPiece(sl.piece, Math.round(a.x + (b.x - a.x) * k), Math.round(a.y + (b.y - a.y) * k));
      }
    }

    // Flechas de análisis, encima de las piezas.
    for (const a of this.arrows) this.paintArrow(a);

    // La arrastrada, encima de todo y centrada en el puntero.
    if (this.drag) {
      const p = this.pos[this.drag.from];
      if (p) this.drawPiece(p, Math.round(this.drag.x * g.dpr - s / 2), Math.round(this.drag.y * g.dpr - s / 2));
    }
  }

  /** Flecha gruesa con punta triangular, de centro a centro de casilla (se acorta un poco al final). */
  private paintArrow(a: BoardArrow): void {
    const ctx = this.ctx;
    const s = this.geom.sqDev;
    const ra = this.geom.squareRectDev(a.from);
    const rb = this.geom.squareRectDev(a.to);
    const x1 = ra.x + s / 2;
    const y1 = ra.y + s / 2;
    const x2 = rb.x + s / 2;
    const y2 = rb.y + s / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ux = dx / len;
    const uy = dy / len;
    const head = s * 0.42;
    const width = s * 0.16;
    const tipX = x2 - ux * s * 0.12;
    const tipY = y2 - uy * s * 0.12;
    const baseX = tipX - ux * head;
    const baseY = tipY - uy * head;
    const px = -uy;
    const py = ux;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = CLASSIC_ARROW_COLORS[a.tone ?? 'best'];
    ctx.beginPath();
    const sx = x1 + ux * s * 0.18;
    const sy = y1 + uy * s * 0.18;
    ctx.moveTo(sx + (px * width) / 2, sy + (py * width) / 2);
    ctx.lineTo(baseX + (px * width) / 2, baseY + (py * width) / 2);
    ctx.lineTo(baseX + px * head * 0.5, baseY + py * head * 0.5);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(baseX - px * head * 0.5, baseY - py * head * 0.5);
    ctx.lineTo(baseX - (px * width) / 2, baseY - (py * width) / 2);
    ctx.lineTo(sx - (px * width) / 2, sy - (py * width) / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawPiece(p: Piece, x: number, y: number): void {
    const img = this.pieces.get(p.color, p.type);
    if (img) this.ctx.drawImage(img, x, y);
  }

  /** Coordenadas dentro del tablero: filas arriba a la izquierda de la 1.ª columna, columnas abajo a la derecha de la última fila. */
  private paintCoords(): void {
    const ctx = this.ctx;
    const g = this.geom;
    const s = g.sqDev;
    const fontPx = Math.max(9 * g.dpr, Math.round(s * 0.2));
    ctx.font = `700 ${fontPx}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    const pad = Math.max(2, Math.round(s * 0.06));
    const white = g.orientation === 'w';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let row = 0; row < 8; row++) {
      const rank = white ? 8 - row : row + 1;
      // Columna 0: la casilla (0, row) es clara si row es par.
      ctx.fillStyle = row % 2 === 0 ? this.palette.coordOnLight : this.palette.coordOnDark;
      ctx.fillText(String(rank), g.xDev + pad, g.yDev + row * s + pad);
    }
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'right';
    for (let col = 0; col < 8; col++) {
      const file = FILE_CHARS[white ? col : 7 - col];
      // Fila 7: la casilla (col, 7) es clara si col es impar.
      ctx.fillStyle = col % 2 === 1 ? this.palette.coordOnLight : this.palette.coordOnDark;
      ctx.fillText(file, g.xDev + (col + 1) * s - pad, g.yDev + 8 * s - pad * 0.6);
    }
  }

  // ── Punteros ──────────────────────────────────────────────────────────────

  private local(ev: PointerEvent): { x: number; y: number } {
    const r = this.pointerRect ?? this.canvas.getBoundingClientRect();
    const sx = r.width > 0 ? this.geom.width / r.width : 1;
    const sy = r.height > 0 ? this.geom.height / r.height : 1;
    return { x: (ev.clientX - r.left) * sx, y: (ev.clientY - r.top) * sy };
  }

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (ev.button > 0 || this.pointer) return;
    ev.preventDefault();
    this.pointerRect = this.canvas.getBoundingClientRect();
    const touch = ev.pointerType !== 'mouse';
    this.pointer = { id: ev.pointerId, touch };
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Punteros sintéticos: no es grave.
    }
    const p = this.local(ev);
    this.input.pointerDown(ev.pointerId, p.x, p.y, touch);
    this.invalidate();
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (!this.pointer) {
      // Ratón por encima: mano de agarrar sobre las piezas que se pueden mover.
      if (ev.pointerType === 'mouse') this.updateCursor(this.local(ev));
      return;
    }
    if (this.pointer.id !== ev.pointerId) return;
    const p = this.local(ev);
    this.input.pointerMove(ev.pointerId, p.x, p.y);
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    if (this.pointer?.id !== ev.pointerId) return;
    const p = this.local(ev);
    this.input.pointerUp(ev.pointerId, p.x, p.y);
    this.endPointer(ev.pointerId);
    this.invalidate();
  };

  private readonly onPointerCancel = (ev: PointerEvent): void => {
    if (this.pointer?.id !== ev.pointerId) return;
    this.input.pointerCancel(ev.pointerId);
    this.endPointer(ev.pointerId);
    this.invalidate();
  };

  private endPointer(id: number): void {
    this.pointer = null;
    this.pointerRect = null;
    try {
      if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    } catch {
      // Ya liberado.
    }
  }

  private updateCursor(p: { x: number; y: number }): void {
    const sq = this.geom.squareAt(p.x, p.y);
    const piece = sq ? this.pos[sq] : undefined;
    const cfg = this.input.config;
    let cursor = 'default';
    if (sq && this.input.selected && this.input.dests.has(sq)) cursor = 'pointer';
    else if (piece && cfg && (cfg.color === 'both' || cfg.color === piece.color || cfg.premoveFor === piece.color)) cursor = 'grab';
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  private readonly onContextMenu = (ev: Event): void => {
    ev.preventDefault();
  };
}
