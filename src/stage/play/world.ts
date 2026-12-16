/**
 * El mundo visual de la arena: las ENTIDADES (un personaje animado por pieza) y su relación con
 * la posición lógica. Lógica pura (sin DOM): la usan la Stage, el director de jugadas y los tests.
 *
 * Cada entidad tiene una casilla LÓGICA (`square`, la que manda) y una posición VISUAL
 * (`bx`, `by`, `lift`…), que las animaciones llevan hacia la lógica. Al terminar cualquier
 * animación las dos coinciden; `verify()` lo comprueba y `reconcile()` lo arregla.
 */
import type { Color, PieceType, Position, Square } from '../../shared/types';
import { FILES, RANKS } from '../../shared/types';
import { compileRig } from '../rig/compile';
import { Puppet } from '../rig/puppet';
import { rigFor } from '../characters';
import { squareCenter } from '../board/geometry';
import { toFenPlacement } from '../board/fen';

export interface Entity {
  readonly id: number;
  type: PieceType;
  color: Color;
  /** Casilla lógica; null mientras muere (ya no cuenta para la posición). */
  square: Square | null;
  /** Posición de los pies en coordenadas de TABLERO (centro de casilla = columna + 0.5, fila + 0.5). */
  bx: number;
  by: number;
  /** Altura sobre el suelo, en casillas (saltos, arrastre). */
  lift: number;
  /** Escala extra (1 = normal). */
  scale: number;
  alpha: number;
  /** Hacia dónde mira EN PANTALLA: 1 = derecha, −1 = izquierda. */
  facing: 1 | -1;
  /** Opacidad de su sombra (0–1). */
  shadow: number;
  puppet: Puppet;
  dying: boolean;
  dragged: boolean;
}

/** Hacia dónde mira en reposo: el bando de abajo, a la derecha; el de arriba, a la izquierda. */
export function defaultFacing(color: Color, orientation: Color): 1 | -1 {
  return color === orientation ? 1 : -1;
}

export class World {
  /** Todas las entidades visibles, incluidas las que están muriendo. */
  readonly entities: Entity[] = [];
  private readonly bySquare = new Map<Square, Entity>();
  private nextId = 1;
  orientation: Color = 'w';
  /** Eventos de clip de cualquier títere ('step', 'land', 'pop', 'hit'…), con su entidad. */
  onEvent: ((entity: Entity, name: string) => void) | null = null;

  private wire(entity: Entity): void {
    entity.puppet.onEvent = (name) => this.onEvent?.(entity, name);
  }

  at(sq: Square): Entity | undefined {
    return this.bySquare.get(sq);
  }

  /** Número de entidades vivas (con casilla). */
  get liveCount(): number {
    return this.bySquare.size;
  }

  create(type: PieceType, color: Color, sq: Square): Entity {
    const old = this.bySquare.get(sq);
    if (old) this.remove(old);
    const c = squareCenter(sq);
    const id = this.nextId++;
    const entity: Entity = {
      id,
      type,
      color,
      square: sq,
      bx: c.bx,
      by: c.by,
      lift: 0,
      scale: 1,
      alpha: 1,
      facing: defaultFacing(color, this.orientation),
      shadow: 1,
      puppet: new Puppet(compileRig(rigFor(type)), id),
      dying: false,
      dragged: false,
    };
    this.wire(entity);
    this.entities.push(entity);
    this.bySquare.set(sq, entity);
    return entity;
  }

  /** Quita una entidad del todo (lógica y visual). */
  remove(entity: Entity): void {
    if (entity.square && this.bySquare.get(entity.square) === entity) this.bySquare.delete(entity.square);
    entity.square = null;
    const i = this.entities.indexOf(entity);
    if (i >= 0) this.entities.splice(i, 1);
  }

  /** La saca de la posición lógica pero la deja en pantalla (para que muera con estilo). */
  detach(entity: Entity): void {
    if (entity.square && this.bySquare.get(entity.square) === entity) this.bySquare.delete(entity.square);
    entity.square = null;
    entity.dying = true;
  }

  /** Mueve la entidad a otra casilla LÓGICA (la visual la lleva la animación). */
  place(entity: Entity, sq: Square): void {
    if (entity.square && this.bySquare.get(entity.square) === entity) this.bySquare.delete(entity.square);
    const occupant = this.bySquare.get(sq);
    if (occupant && occupant !== entity) this.detach(occupant);
    entity.square = sq;
    entity.dying = false;
    this.bySquare.set(sq, entity);
  }

  /**
   * Cambia de personaje (coronación). Con `visual = false` solo cambia el tipo LÓGICO y el títere
   * sigue siendo el de antes hasta que la animación lo transforme (otra llamada con visual = true).
   */
  retype(entity: Entity, type: PieceType, visual = true): void {
    entity.type = type;
    if (visual && entity.puppet.rig.def.piece !== type) {
      entity.puppet = new Puppet(compileRig(rigFor(type)), entity.id + 7919);
      this.wire(entity);
    }
  }

  /** Deja una entidad viva exactamente en su casilla, en reposo visual. */
  settle(entity: Entity): void {
    if (!entity.square) return;
    const c = squareCenter(entity.square);
    entity.bx = c.bx;
    entity.by = c.by;
    entity.lift = 0;
    entity.scale = 1;
    entity.alpha = 1;
    entity.shadow = 1;
    entity.dragged = false;
    entity.dying = false;
    entity.facing = defaultFacing(entity.color, this.orientation);
  }

  /** Quita todas las entidades que estaban muriendo. */
  sweepDying(): void {
    for (let i = this.entities.length - 1; i >= 0; i--) {
      if (this.entities[i].square === null) this.entities.splice(i, 1);
    }
  }

  /**
   * Sincronización dura con una posición: conserva las entidades que ya están bien (para que no
   * reaparezcan de golpe) y crea o quita el resto. Todo queda en reposo visual.
   */
  sync(position: Position): void {
    for (const e of [...this.entities]) {
      const want = e.square ? position[e.square] : undefined;
      if (!e.square || !want || want.type !== e.type || want.color !== e.color || e.puppet.rig.def.piece !== e.type) this.remove(e);
    }
    for (const sq of Object.keys(position) as Square[]) {
      const p = position[sq];
      if (!p) continue;
      if (!this.bySquare.has(sq)) this.create(p.type, p.color, sq);
    }
    for (const e of this.entities) {
      this.settle(e);
      e.puppet.setBase('idle', 0);
      e.puppet.toBase(0);
    }
  }

  /** Posición lógica actual. */
  position(): Position {
    const out: Position = {};
    for (const [sq, e] of this.bySquare) out[sq] = { type: e.type, color: e.color };
    return out;
  }

  /**
   * Diferencias entre el mundo y una posición: lógica (qué hay en cada casilla) y visual (cada
   * entidad viva exactamente en el centro de su casilla, en el suelo, visible y sin muertos sobrantes).
   * Lista vacía = todo coincide.
   */
  verify(position: Position): string[] {
    const issues: string[] = [];
    for (const f of FILES) {
      for (const r of RANKS) {
        const sq = `${f}${r}` as Square;
        const want = position[sq];
        const have = this.bySquare.get(sq);
        if (!want && have) issues.push(`${sq}: sobra ${have.color}${have.type}`);
        else if (want && !have) issues.push(`${sq}: falta ${want.color}${want.type}`);
        else if (want && have && (want.type !== have.type || want.color !== have.color)) {
          issues.push(`${sq}: hay ${have.color}${have.type} y debería haber ${want.color}${want.type}`);
        }
      }
    }
    for (const e of this.entities) {
      // La pieza que el jugador lleva en el dedo no está «en su sitio» a propósito.
      if (e.dragged && e.square) continue;
      if (!e.square) {
        issues.push(`entidad ${e.id} (${e.color}${e.type}) sigue en pantalla sin casilla`);
        continue;
      }
      const c = squareCenter(e.square);
      if (Math.abs(e.bx - c.bx) > 1e-6 || Math.abs(e.by - c.by) > 1e-6 || Math.abs(e.lift) > 1e-6) {
        issues.push(`${e.square}: la entidad no está en su sitio (${e.bx.toFixed(2)}, ${e.by.toFixed(2)}, ${e.lift.toFixed(2)})`);
      }
      if (Math.abs(e.alpha - 1) > 1e-6 || Math.abs(e.scale - 1) > 1e-6) issues.push(`${e.square}: alfa/escala sin restablecer`);
    }
    return issues;
  }

  /** Comprueba y, si algo no cuadra, sincroniza. Devuelve lo que estaba mal. */
  reconcile(position: Position): string[] {
    const issues = this.verify(position);
    if (issues.length > 0) this.sync(position);
    return issues;
  }

  /** Campo de piezas del FEN de la posición lógica (para depurar). */
  placement(): string {
    return toFenPlacement(this.position());
  }

  /** Reorienta: actualiza hacia dónde miran todas. */
  setOrientation(orientation: Color): void {
    this.orientation = orientation;
    for (const e of this.entities) e.facing = defaultFacing(e.color, orientation);
  }

  /** Avanza todos los títeres. */
  update(dtMs: number): void {
    for (let i = 0; i < this.entities.length; i++) this.entities[i].puppet.update(dtMs);
  }
}
