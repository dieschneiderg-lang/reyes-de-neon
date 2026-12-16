/**
 * PUNTO DE EXTENSIÓN DE LA FASE 2: coreografías por táctica.
 *
 * La jugada base (desplazamiento, ataque, muerte, enroque, coronación) la monta `director.ts`.
 * Encima, cada TacticEvent que llegue con la jugada puede tener una coreografía registrada aquí:
 *
 *   registerChoreography('fork', {
 *     // Antes de la jugada: puede pedir un preámbulo (ms) que retrasa todo lo demás.
 *     before(ctx) { ctx.fx.reticle(ctx.tactic.targets[0]); return 250; },
 *     // Durante: se engancha a los instantes clave de la jugada base (ctx.times).
 *     during(ctx) {
 *       ctx.timeline.at(ctx.times.arrive, () => {
 *         for (const t of ctx.tactic.targets) ctx.fx.beam(() => ctx.pointOf(ctx.mover, 'weapon'), t, { color: ctx.sideColor(ctx.record.color).accent });
 *       });
 *     },
 *     // Después: añade cosas tras ctx.times.end (la partida no espera: es solo visual).
 *     after(ctx) { ctx.timeline.at(ctx.times.end, () => ctx.fx.banner('¡TENEDOR!')); },
 *   });
 *
 * Reglas (las comprueba el invariante de playMove):
 *  - Una coreografía NO cambia casillas, tipos ni entidades: solo efectos, clips, cámara y sonido.
 *    Si mueve visualmente una entidad (un empujón), debe devolverla a su sitio antes de ctx.times.end + su propio final.
 *  - Todo va dentro de `ctx.timeline` (nada de setTimeout): así «saltar al final» la deja limpia.
 *    Las llamadas reciben `skipped = true` cuando se está saltando: ahórrate lo decorativo.
 *  - Los efectos y el sonido se silencian solos mientras se salta (fx.muted / ctx.sfx).
 *  - Varias tácticas en la misma jugada se ejecutan en orden de intensidad (la más fuerte, primero).
 */
import type { TacticEvent, TacticId } from '../../shared/tactics';
import type { MoveRecord, Square, Color } from '../../shared/types';
import type { SidePalette } from '../../shared/themes';
import type { SfxId } from '../../shared/sfx';
import type { Timeline } from '../time/timeline';
import type { FxLayer, FxPoint } from '../fx/layer';
import type { Camera } from '../fx/camera';
import type { Entity, World } from './world';

/** Instantes clave (ms desde el inicio de la línea de tiempo) de la jugada base. */
export interface MoveTimes {
  /** Empieza la jugada base (después del preámbulo de los `before`). */
  start: number;
  /** El arma alcanza a la víctima (solo capturas; si no, = arrive). */
  impact: number;
  /** El que mueve llega a su casilla. */
  arrive: number;
  /** Termina la jugada base. */
  end: number;
}

export interface ChoreoContext {
  record: MoveRecord;
  /** La táctica que se está coreografiando. */
  tactic: TacticEvent;
  /** Todas las de la jugada, por intensidad. */
  tactics: readonly TacticEvent[];
  world: World;
  timeline: Timeline;
  fx: FxLayer;
  camera: Camera;
  times: MoveTimes;
  /** El que mueve (tras la jugada está en record.to) y la víctima, si la hay. */
  mover: Entity;
  victim: Entity | null;
  reducedMotion: boolean;
  /** Entidad viva en una casilla (posición tras la jugada). */
  entityAt(sq: Square): Entity | undefined;
  /** Punto de efecto de un ancla de una entidad ('weapon', 'center', 'top'); se evalúa en el momento. */
  pointOf(entity: Entity, anchor: string): FxPoint;
  /** Paleta del bando en el tema actual. */
  sideColor(color: Color): SidePalette;
  /** Sonido con paneo según la casilla (se silencia solo al saltar). */
  sfx(id: SfxId, at?: Square, intensity?: number): void;
}

export interface Choreography {
  /** Devuelve ms de preámbulo (0 o nada = sin preámbulo). Se usa el MAYOR de todas las tácticas. */
  before?(ctx: ChoreoContext): number | void;
  during?(ctx: ChoreoContext): void;
  after?(ctx: ChoreoContext): void;
}

const registry = new Map<TacticId, Choreography>();

/** Registra (o reemplaza) la coreografía de una táctica. Devuelve la función para quitarla. */
export function registerChoreography(id: TacticId, choreo: Choreography): () => void {
  registry.set(id, choreo);
  return () => {
    if (registry.get(id) === choreo) registry.delete(id);
  };
}

export function choreographyFor(id: TacticId): Choreography | undefined {
  return registry.get(id);
}
