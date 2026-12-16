/**
 * La Stage: la arena en un <canvas>. Une el tablero, los personajes, los efectos, la cámara y la
 * interacción, y lleva el bucle de animación.
 *
 *  - El lienzo llena su contenedor (se adapta con ResizeObserver) y el tablero se encaja dejando
 *    margen arriba para las cabezas de la última fila. devicePixelRatio limitado a 3 (2 en calidad baja).
 *  - Bucle con requestAnimationFrame y dt acotado: 60 fps cuando hay acción, ~30 en reposo, nada
 *    con la pestaña oculta.
 *  - Lo pesado está fuera: lógica en play/ (mundo y director), fx/ (efectos), input/ (gestos) y
 *    rig/ (personajes). Aquí solo se orquesta y se pinta.
 */
import type { ClipName } from '../shared/characters';
import { Emitter } from '../shared/emitter';
import { SILENT_AUDIO, type AudioPort } from '../shared/sfx';
import type { TacticEvent } from '../shared/tactics';
import { BOARD_THEMES, type BoardTheme } from '../shared/themes';
import type { Color, MoveRecord, PieceType, Position, Square } from '../shared/types';
import { BannerOverlay } from './banner';
import { parseFenPlacement } from './board/fen';
import { squareCenter } from './board/geometry';
import { arenaBackground, paintBoard, paintHighlights, type HighlightState } from './board/paint';
import { FEET_H, RIG_TO_SQ, BoardView, type Rect } from './board/view';
import { Camera } from './fx/camera';
import { drawEffects, drawParticles } from './fx/draw';
import { glowAtlas } from './fx/glow';
import { FxLayer } from './fx/layer';
import { InteractionController, type InteractionConfig } from './input/interaction';
import { MoveDirector } from './play/director';
import { defaultFacing, World, type Entity } from './play/world';
import { resolvePalette } from './rig/palette';
import { drawPuppet } from './rig/render';
import { outBack, outCubic } from './time/easing';
import { Scheduler, Timeline, type TimelineHandle } from './time/timeline';
import { BLACK, mix } from './util/color';
import { clamp, lerp } from './util/math';

export type { InteractionConfig };

export interface StageOptions {
  container: HTMLElement;
  theme?: BoardTheme;
  orientation?: Color;
  audio?: AudioPort;
  quality?: 'high' | 'low';
  reducedMotion?: boolean;
}

export interface StageEvents {
  moveIntent: { from: Square; to: Square; premove: boolean };
  select: { square: Square | null };
  premoveCancel: {};
  [key: string]: unknown;
}

export interface Highlights {
  lastMove?: { from: Square; to: Square } | null;
  check?: Square | null;
  premove?: { from: Square; to: Square } | null;
}

export interface DebugState {
  pieces: Array<{ square: Square; type: PieceType; color: Color; clip: string }>;
  animating: boolean;
  fps: number;
  frameMs: number;
}

/** Altura (casillas) a la que se levanta la pieza arrastrada: más con el dedo para que no lo tape. */
const DRAG_LIFT_TOUCH = 0.72;
const DRAG_LIFT_MOUSE = 0.18;
const DRAG_SCALE = 1.18;
const MAX_DT = 50;

export class Stage {
  readonly events = new Emitter<StageEvents>();

  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly boardCanvas: HTMLCanvasElement;
  private readonly view = new BoardView();
  private readonly world = new World();
  private readonly fxLayer = new FxLayer();
  private readonly camera = new Camera();
  private readonly scheduler = new Scheduler();
  private readonly director: MoveDirector;
  private readonly input: InteractionController;
  private readonly banner: BannerOverlay;
  private readonly ro: ResizeObserver | null;

  private theme: BoardTheme;
  private quality: 'high' | 'low';
  private reducedMotion: boolean;
  private audio: AudioPort;
  private dpr = 1;
  private boardDirty = true;
  private bg = '';
  private shadowColor = '';
  private highlights: Required<Highlights> = { lastMove: null, check: null, premove: null };
  private readonly hl: HighlightState;

  private raf = 0;
  private lastFrame = 0;
  private time = 0;
  private fps = 0;
  private frameMs = 0;
  private destroyed = false;
  private paused = false;
  private sorted: Entity[] = [];
  private readonly uiTweens = new Map<Entity, TimelineHandle>();
  private drag: { entity: Entity; touch: boolean; x: number; y: number } | null = null;
  private pointerRect: DOMRect | null = null;
  private pointer: { id: number; touch: boolean } | null = null;
  private readonly tmpP = { x: 0, y: 0 };
  private readonly tmpB = { bx: 0, by: 0 };
  /** Instantes congelados (solo para capturas y la página de pruebas). */
  private frozen: { clip: ClipName; t: number } | null = null;

  constructor(opts: StageOptions) {
    this.container = opts.container;
    this.theme = opts.theme ?? BOARD_THEMES.neon;
    this.quality = opts.quality ?? 'high';
    this.reducedMotion = opts.reducedMotion ?? false;
    this.audio = opts.audio ?? SILENT_AUDIO;
    this.view.orientation = opts.orientation ?? 'w';
    this.world.setOrientation(this.view.orientation);

    if (getComputedStyle(this.container).position === 'static') this.container.style.position = 'relative';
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
    this.container.appendChild(canvas);
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('[stage] el navegador no da contexto 2D');
    this.ctx = ctx;
    this.boardCanvas = document.createElement('canvas');
    this.banner = new BannerOverlay(this.container);

    this.director = new MoveDirector({ world: this.world, fx: this.fxLayer, camera: this.camera, scheduler: this.scheduler });
    this.fxLayer.onBanner = (text, o) => this.banner.show(text, o);
    this.input = new InteractionController({
      squareAt: (x, y) => this.view.squareAt(x, y),
      pieceAt: (sq) => {
        const e = this.world.at(sq);
        return e ? { color: e.color, type: e.type } : null;
      },
      select: (sq) => this.onSelect(sq),
      moveIntent: (from, to, premove) => {
        this.sfx(premove ? 'premove-set' : 'ui-tap');
        this.events.emit('moveIntent', { from, to, premove });
      },
      dragStart: (from, x, y) => this.onDragStart(from, x, y),
      dragMove: (x, y) => this.onDragMove(x, y),
      dragEnd: (from, to, ok) => this.onDragEnd(from, to, ok),
      tapEmpty: () => {
        if (this.highlights.premove) this.events.emit('premoveCancel', {});
      },
    });
    this.hl = {
      lastMove: null,
      check: null,
      premove: null,
      selected: null,
      dests: this.input.dests,
      captures: this.input.captures,
      hover: null,
    };
    this.applyTheme();
    this.applyMotion();
    this.applyQuality();

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('lostpointercapture', this.onPointerCancel);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.ro?.observe(this.container);
    this.resize();
    this.wake();
  }

  // ── API pública ───────────────────────────────────────────────────────────

  /** Sincronización dura, sin animación. */
  setPosition(position: Position): void {
    this.director.finishCurrent();
    this.cancelUiTweens();
    if (this.drag) this.input.cancelDrag();
    this.world.sync(position);
    this.frozen = null;
    this.input.revalidate();
    this.refreshSelectedPose();
    this.wake();
  }

  setPositionFromFen(fen: string): void {
    this.setPosition(parseFenPlacement(fen));
  }

  setOrientation(color: Color): void {
    if (this.view.orientation === color) return;
    this.view.orientation = color;
    this.world.setOrientation(color);
    this.fxLayer.particles.signX = color === 'w' ? 1 : -1;
    this.boardDirty = true;
    this.wake();
  }

  setTheme(theme: BoardTheme): void {
    this.theme = theme;
    this.applyTheme();
    this.wake();
  }

  setQuality(q: 'high' | 'low'): void {
    this.quality = q;
    this.applyQuality();
    this.resize();
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.applyMotion();
  }

  setAudio(audio: AudioPort): void {
    this.audio = audio;
    this.director.audio = audio;
  }

  setInteraction(cfg: InteractionConfig): void {
    this.input.setConfig(cfg);
    this.refreshSelectedPose();
    this.wake();
  }

  setHighlights(h: Highlights): void {
    if (h.lastMove !== undefined) this.highlights.lastMove = h.lastMove;
    if (h.check !== undefined) this.highlights.check = h.check;
    if (h.premove !== undefined) this.highlights.premove = h.premove;
    this.wake();
  }

  /** Quita la selección y devuelve a su casilla cualquier pieza que se hubiera adelantado (p. ej. tras cancelar una coronación). */
  clearSelection(): void {
    if (this.drag) this.input.cancelDrag();
    this.input.deselect();
    if (!this.director.animating) {
      for (const e of this.world.entities) if (e.square && !e.dragged && this.isOffSquare(e)) this.returnHome(e, 160);
    }
    this.wake();
  }

  /**
   * Anima una jugada (ya aplicada por el anfitrión). Si llega otra mientras se anima la anterior,
   * la anterior salta a su estado final. La promesa se resuelve al terminar o saltarse.
   */
  playMove(record: MoveRecord, tactics?: TacticEvent[], opts?: { instant?: boolean }): Promise<void> {
    this.frozen = null;
    this.cancelUiTweens();
    if (this.drag) {
      const sq = this.drag.entity.square;
      if (sq === record.from || sq === record.to || sq === record.capturedSquare || sq === record.rookMove?.from) this.input.cancelDrag();
    }
    const p = this.director.play(record, tactics ?? [], opts);
    this.input.revalidate();
    this.refreshSelectedPose();
    this.wake();
    return p;
  }

  /** Rectángulo de una casilla en px CSS relativos al contenedor (para colocar UI encima). */
  squareRect(sq: Square): { x: number; y: number; width: number; height: number } {
    const r: Rect = this.view.squareRect(sq);
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }

  debugState(): DebugState {
    const pieces: DebugState['pieces'] = [];
    for (const e of this.world.entities) {
      if (e.square) pieces.push({ square: e.square, type: e.type, color: e.color, clip: e.puppet.clipName });
    }
    pieces.sort((a, b) => (a.square < b.square ? -1 : 1));
    return { pieces, animating: this.director.animating, fps: Math.round(this.fps * 10) / 10, frameMs: Math.round(this.frameMs * 100) / 100 };
  }

  /**
   * Reproduce un clip en los personajes (todos, o los de un bando / unas casillas). Los clips en
   * bucle pasan a ser el de fondo; el resto se reproduce una vez. Útil para celebraciones y pruebas.
   */
  playClip(clip: ClipName, filter: { color?: Color; squares?: Square[] } = {}): void {
    this.frozen = null;
    for (const e of this.world.entities) {
      if (!e.square || (filter.color && e.color !== filter.color) || (filter.squares && !filter.squares.includes(e.square))) continue;
      const def = e.puppet.rig.def.clips[clip];
      if (def?.loop) e.puppet.setBase(clip);
      else {
        e.puppet.setBase(e.square === this.input.selected ? 'ready' : 'idle');
        e.puppet.play(clip);
      }
    }
    this.wake();
  }

  /** Congela a todos en un instante exacto de un clip (capturas y pruebas). null = descongelar. */
  freezeClip(clip: ClipName | null, t = 0): void {
    this.frozen = clip ? { clip, t: clamp(t, 0, 1) } : null;
    for (const e of this.world.entities) {
      if (clip) e.puppet.freezeAt(clip, t);
      else e.puppet.toBase(0);
    }
    this.wake();
  }

  /**
   * Control del reloj para pruebas y capturas: `paused` detiene el tiempo (se sigue pintando) y
   * `step` avanza exactamente esos ms en pasos de 16 ms y pinta. No lo uses en el juego.
   */
  debugClock(o: { paused?: boolean; step?: number }): void {
    if (o.paused !== undefined) this.paused = o.paused;
    let left = Math.max(0, o.step ?? 0);
    while (left > 0) {
      const d = Math.min(16, left);
      this.update(d);
      left -= d;
    }
    if (o.step) this.render();
    this.wake();
  }

  /** Capa de efectos (las coreografías la reciben en su contexto; aquí para pruebas y UI). */
  get fx(): FxLayer {
    return this.fxLayer;
  }

  /** Cámara (sacudidas y zoom), para pruebas y UI. Respeta el movimiento reducido. */
  get cam(): Camera {
    return this.camera;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.director.finishCurrent();
    this.scheduler.cancelAll();
    this.ro?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerCancel);
    c.removeEventListener('lostpointercapture', this.onPointerCancel);
    c.removeEventListener('contextmenu', this.onContextMenu);
    c.remove();
    this.banner.destroy();
    this.fxLayer.clear();
    this.events.clear();
  }

  // ── Configuración ─────────────────────────────────────────────────────────

  private applyTheme(): void {
    this.fxLayer.theme = this.theme;
    this.director.theme = this.theme;
    this.bg = arenaBackground(this.theme);
    this.shadowColor = mix(this.theme.board.dark, BLACK, 0.85);
    this.boardDirty = true;
  }

  private applyMotion(): void {
    this.camera.enabled = !this.reducedMotion;
    this.director.reducedMotion = this.reducedMotion;
    this.banner.reducedMotion = this.reducedMotion;
  }

  private applyQuality(): void {
    this.fxLayer.lowQuality = this.quality === 'low';
    this.boardDirty = true;
  }

  private sfx(id: Parameters<AudioPort['play']>[0]): void {
    try {
      this.audio.play(id, { intensity: 0.6 });
    } catch (err) {
      console.error('[stage] audio.play falló', err);
    }
  }

  private resize(): void {
    if (this.destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const maxDpr = this.quality === 'low' ? 2 : 3;
    const dpr = clamp(window.devicePixelRatio || 1, 1, maxDpr);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.boardCanvas.width = pw;
      this.boardCanvas.height = ph;
    }
    this.dpr = dpr;
    this.view.layout(w, h);
    this.boardDirty = true;
    this.wake();
  }

  // ── Bucle ─────────────────────────────────────────────────────────────────

  private wake(): void {
    if (this.destroyed || this.raf || (typeof document !== 'undefined' && document.hidden)) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly onVisibility = (): void => {
    if (document.hidden) {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      // Al ocultarse, lo que se estuviera animando salta a su final: al volver todo está en su sitio.
      this.director.finishCurrent();
    } else {
      this.lastFrame = 0;
      this.wake();
    }
  };

  /** ¿Hay acción (60 fps) o solo reposo (30 fps)? */
  private get active(): boolean {
    if (this.director.animating || this.scheduler.busy || this.fxLayer.busy || this.camera.busy || this.drag) return true;
    if (this.input.selected || this.highlights.check) return true;
    for (const e of this.world.entities) if (!e.puppet.calm) return true;
    return false;
  }

  private readonly frame = (ts: number): void => {
    this.raf = 0;
    if (this.destroyed) return;
    const since = this.lastFrame ? ts - this.lastFrame : 1000 / 60;
    // En reposo, un fotograma de cada dos (~30 fps). El margen evita saltarse uno por jitter.
    if (this.lastFrame && !this.active && since < 1000 / 30 - 4) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    const dt = this.paused ? 0 : clamp(since, 0, MAX_DT);
    const t0 = performance.now();
    this.update(dt);
    this.render();
    const spent = performance.now() - t0;
    this.frameMs = this.frameMs ? lerp(this.frameMs, spent, 0.08) : spent;
    if (this.lastFrame) this.fps = this.fps ? lerp(this.fps, 1000 / Math.max(1, since), 0.08) : 1000 / Math.max(1, since);
    this.lastFrame = ts;
    this.raf = requestAnimationFrame(this.frame);
  };

  private update(dt: number): void {
    this.time += dt;
    this.director.clock = this.time;
    this.scheduler.update(dt);
    if (!this.frozen) this.world.update(dt);
    this.updateLooks();
    this.fxLayer.update(dt);
    this.camera.update(dt);
  }

  /** Ojos y cabeza hacia el punto de interés (el dedo al arrastrar o la última acción). */
  private updateLooks(): void {
    let fbx = 0;
    let fby = 0;
    let has = false;
    if (this.drag) {
      fbx = this.drag.entity.bx;
      fby = this.drag.entity.by;
      has = true;
    } else if (this.director.focus && this.director.focus.until > this.time) {
      fbx = this.director.focus.bx;
      fby = this.director.focus.by;
      has = true;
    }
    const sx = this.view.screenSignX;
    for (const e of this.world.entities) {
      if (!has || e.dragged || e.dying) {
        e.puppet.lookFree();
        continue;
      }
      const du = (fbx - e.bx) * sx;
      const dv = -(fby - e.by) * sx;
      if (Math.abs(du) + Math.abs(dv) < 0.3) {
        e.puppet.lookFree();
        continue;
      }
      const d = Math.max(1.2, Math.hypot(du, dv));
      e.puppet.lookAt((du / d) * e.facing, clamp(dv / d, -1, 1) * 0.8);
    }
  }

  // ── Pintado ───────────────────────────────────────────────────────────────

  private render(): void {
    const ctx = this.ctx;
    const view = this.view;
    const dpr = this.dpr;
    if (this.boardDirty) {
      const bctx = this.boardCanvas.getContext('2d');
      if (bctx) paintBoard(bctx, view, this.theme, dpr, this.quality === 'low');
      this.boardDirty = false;
    }

    // Cámara: zoom alrededor del foco, giro y sacudida. Matriz css → dispositivo.
    const cam = this.camera;
    view.toCss(cam.focusBx, cam.focusBy, 0, this.tmpP);
    const fx = this.tmpP.x;
    const fy = this.tmpP.y;
    const z = cam.zoom;
    const cos = Math.cos(cam.angle) * z * dpr;
    const sin = Math.sin(cam.angle) * z * dpr;
    const ca = cos;
    const cb = sin;
    const cc = -sin;
    const cd = cos;
    const ce = dpr * (fx + cam.offsetX * view.sq) - (ca * fx + cc * fy);
    const cf = dpr * (fy + cam.offsetY * view.sq) - (cb * fx + cd * fy);
    const moved = z !== 1 || cam.offsetX !== 0 || cam.offsetY !== 0 || cam.angle !== 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (moved) {
      ctx.fillStyle = this.bg;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.setTransform(ca / dpr, cb / dpr, cc / dpr, cd / dpr, ce, cf);
    }
    ctx.drawImage(this.boardCanvas, 0, 0, this.canvas.width, this.canvas.height, 0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(ca, cb, cc, cd, ce, cf);

    // Resaltados.
    const hl = this.hl;
    hl.lastMove = this.highlights.lastMove;
    hl.check = this.highlights.check;
    hl.premove = this.highlights.premove;
    hl.selected = this.input.selected;
    hl.hover = this.input.dragging ? this.input.hover : null;
    paintHighlights(ctx, view, this.theme, hl, glowAtlas, this.time);

    // Orden de pintado: de arriba abajo en pantalla; la pieza arrastrada, la última.
    const list = this.sorted;
    list.length = 0;
    for (const e of this.world.entities) list.push(e);
    const sy = view.orientation === 'w' ? -1 : 1;
    list.sort((a, b) => (a.dragged ? 1 : 0) - (b.dragged ? 1 : 0) || (a.by - b.by) * sy || (a.dying ? -1 : 0) - (b.dying ? -1 : 0));

    // Sombras de contacto (todas antes que los personajes).
    const shadow = glowAtlas.get(this.shadowColor, 'soft');
    for (const e of list) {
      if (e.alpha <= 0.01 || e.shadow <= 0.01) continue;
      view.toCss(e.bx, e.by, FEET_H, this.tmpP);
      const up = e.lift + e.puppet.hop * RIG_TO_SQ;
      const k = clamp(1 - up * 0.9, 0.35, 1) * e.scale;
      const w = view.sq * 0.42 * k;
      ctx.globalAlpha = 0.75 * e.shadow * e.alpha * k;
      ctx.drawImage(shadow, this.tmpP.x - w, this.tmpP.y - w * 0.36, w * 2, w * 0.72);
    }
    ctx.globalAlpha = 1;

    const halos = this.quality !== 'low';
    const unit = view.sq * RIG_TO_SQ;
    for (const e of list) {
      if (e.alpha <= 0.01) continue;
      view.toCss(e.bx, e.by, FEET_H + e.lift, this.tmpP);
      const k = unit * e.scale;
      const la = k * e.facing;
      const px = this.tmpP.x;
      const py = this.tmpP.y;
      const pal = resolvePalette(this.theme.sides[e.color], e.color);
      drawPuppet(ctx, e.puppet, pal, glowAtlas, ca * la, cb * la, cc * k, cd * k, ca * px + cc * py + ce, cb * px + cd * py + cf, {
        alpha: e.alpha,
        halos,
      });
    }

    ctx.setTransform(ca, cb, cc, cd, ce, cf);
    drawParticles(ctx, this.fxLayer.particles, view, glowAtlas);
    drawEffects(ctx, this.fxLayer, view, glowAtlas, this.theme);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
  }

  // ── Selección y arrastre ──────────────────────────────────────────────────

  private onSelect(sq: Square | null): void {
    this.sfx(sq ? 'select' : 'deselect');
    this.events.emit('select', { square: sq });
    this.refreshSelectedPose();
    if (sq) {
      const e = this.world.at(sq);
      if (e && !this.reducedMotion) e.puppet.squash(-0.12);
    }
    this.wake();
  }

  /** La pieza seleccionada se pone en guardia; las demás, en reposo. */
  private refreshSelectedPose(): void {
    const sel = this.input.selected;
    for (const e of this.world.entities) {
      if (!e.square) continue;
      const want = e.square === sel ? 'ready' : 'idle';
      if (e.puppet.base === 'ready' || e.puppet.base === 'idle') e.puppet.setBase(want);
    }
  }

  private onDragStart(from: Square, x: number, y: number): void {
    const e = this.world.at(from);
    if (!e) return;
    this.uiTweens.get(e)?.cancel();
    this.uiTweens.delete(e);
    const touch = this.pointer?.touch ?? true;
    this.drag = { entity: e, touch, x, y };
    e.dragged = true;
    const lift = touch ? DRAG_LIFT_TOUCH : DRAG_LIFT_MOUSE;
    const ui = new Timeline().to(0, e, { lift, scale: DRAG_SCALE }, this.reducedMotion ? 0 : 110, outCubic);
    this.uiTweens.set(e, this.scheduler.play(ui));
    e.puppet.kick(-160);
    this.onDragMove(x, y);
  }

  private onDragMove(x: number, y: number): void {
    const d = this.drag;
    if (!d) return;
    d.x = x;
    d.y = y;
    const b = this.view.cssToBoard(x, y, this.tmpB);
    const e = d.entity;
    const vx = (b.bx - e.bx) * 1000;
    e.bx = clamp(b.bx, 0, 8);
    e.by = clamp(b.by, 0, 8);
    e.puppet.setMotion(clamp(vx * e.facing * this.view.screenSignX, -400, 400), 0);
    this.wake();
  }

  private onDragEnd(from: Square, to: Square | null, accepted: boolean): void {
    const d = this.drag;
    this.drag = null;
    const e = d?.entity ?? this.world.at(from);
    if (!e) return;
    e.dragged = false;
    e.puppet.setMotion(0, 0);
    this.uiTweens.get(e)?.cancel();
    this.uiTweens.delete(e);
    if (accepted && to) {
      // Predicción visual: se posa ya en el destino; playMove (que llega enseguida) lo remata.
      const c = squareCenter(to);
      const ui = new Timeline().to(0, e, { bx: c.bx, by: c.by, lift: 0, scale: 1 }, this.reducedMotion ? 0 : 80, outCubic).at(80, (skipped) => {
        if (!skipped) e.puppet.squash(0.18);
      });
      this.uiTweens.set(e, this.scheduler.play(ui));
    } else {
      this.returnHome(e, 150);
    }
    this.wake();
  }

  /** Devuelve una entidad a su casilla lógica con un pequeño rebote. */
  private returnHome(e: Entity, ms: number): void {
    if (!e.square) return;
    this.uiTweens.get(e)?.cancel();
    const c = squareCenter(e.square);
    const ui = new Timeline()
      .to(0, e, { bx: c.bx, by: c.by, lift: 0, scale: 1 }, this.reducedMotion ? 0 : ms, outBack)
      .at(ms, () => {
        e.facing = defaultFacing(e.color, this.view.orientation);
        e.puppet.squash(0.12);
      });
    this.uiTweens.set(e, this.scheduler.play(ui));
  }

  private isOffSquare(e: Entity): boolean {
    if (!e.square) return false;
    const c = squareCenter(e.square);
    return Math.abs(e.bx - c.bx) > 1e-6 || Math.abs(e.by - c.by) > 1e-6 || e.lift !== 0 || e.scale !== 1;
  }

  private cancelUiTweens(): void {
    for (const [e, h] of this.uiTweens) {
      h.cancel();
      if (!e.dragged) {
        e.lift = 0;
        e.scale = 1;
      }
    }
    this.uiTweens.clear();
  }

  // ── Punteros ──────────────────────────────────────────────────────────────

  private local(ev: PointerEvent): { x: number; y: number } {
    const r = this.pointerRect ?? this.canvas.getBoundingClientRect();
    // El lienzo puede estar escalado por CSS (transform): se corrige con la relación de tamaños.
    const sx = r.width > 0 ? this.view.width / r.width : 1;
    const sy = r.height > 0 ? this.view.height / r.height : 1;
    return { x: (ev.clientX - r.left) * sx, y: (ev.clientY - r.top) * sy };
  }

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (ev.button > 0) return;
    // Solo un puntero a la vez: un segundo dedo se ignora y no rompe el gesto del primero.
    if (this.pointer) return;
    ev.preventDefault();
    this.pointerRect = this.canvas.getBoundingClientRect();
    const touch = ev.pointerType !== 'mouse';
    this.pointer = { id: ev.pointerId, touch };
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Algunos navegadores lo rechazan con punteros sintéticos: no es grave.
    }
    const p = this.local(ev);
    this.input.pointerDown(ev.pointerId, p.x, p.y, touch);
    this.wake();
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (this.pointer?.id !== ev.pointerId) return;
    const p = this.local(ev);
    this.input.pointerMove(ev.pointerId, p.x, p.y);
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    if (this.pointer?.id !== ev.pointerId) return;
    const p = this.local(ev);
    this.input.pointerUp(ev.pointerId, p.x, p.y);
    this.endPointer(ev.pointerId);
    this.wake();
  };

  private readonly onPointerCancel = (ev: PointerEvent): void => {
    if (this.pointer?.id !== ev.pointerId) return;
    this.input.pointerCancel(ev.pointerId);
    this.endPointer(ev.pointerId);
    this.wake();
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

  private readonly onContextMenu = (ev: Event): void => {
    ev.preventDefault();
  };
}
