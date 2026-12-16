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
 *  - Presupuesto (CHOREO_BUDGET): el preámbulo de `before` se recorta al de la intensidad de la
 *    táctica, y lo que se añada tras la jugada base no debería pasar de `extra` (ver choreo/kit.ts).
 *  - Cortafuegos: si un gancho (o algo que programe en ctx.timeline) lanza una excepción, la jugada
 *    sigue como si esa coreografía no existiera; se avisa UNA vez por consola.
 *
 * Tres capas por táctica (manda la más alta que exista):
 *   1. registerDefaultChoreography  → las genéricas por categoría (choreo/defaults.ts);
 *   2. defineChoreography           → las propias de cada táctica (choreo/<grupo>.ts);
 *   3. registerChoreography         → sustituciones explícitas (API pública, tests, páginas dev).
 * Así el orden de carga da igual: lo propio siempre pisa lo genérico.
 */
import { TACTIC_INFO, type TacticEvent, type TacticId, type TacticIntensity } from '../../shared/tactics';
import type { MoveRecord, Square, Color } from '../../shared/types';
import type { BoardTheme, SidePalette } from '../../shared/themes';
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
  /** Tema actual (dorado épico = theme.fx.lastMove, peligro = theme.fx.check…). */
  theme: BoardTheme;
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

// ── Presupuesto por intensidad ──────────────────────────────────────────────────

export interface ChoreoBudget {
  /** Preámbulo máximo (ms) que puede pedir `before`. El director lo recorta a esto. */
  lead: number;
  /** Tiempo AÑADIDO total (preámbulo + cola tras ctx.times.end) que puede sumar a la jugada. */
  extra: number;
  /** ¿Puede llevar cartel grande (si además es la táctica principal de la jugada)? */
  banner: boolean;
  /** ¿Golpe de cámara (zoom breve y sacudida)? */
  camera: boolean;
}

/**
 * Política de intensidad: 1–2 adorno sutil sin preámbulo ni cartel; 3 ≤ 600 ms; 4 ≤ 900 ms con
 * golpe de cámara; 5 espectáculo. Los mates (ver budgetFor) son la única cinemática larga (~2,5 s).
 */
export const CHOREO_BUDGET: Readonly<Record<TacticIntensity, ChoreoBudget>> = {
  1: { lead: 0, extra: 350, banner: false, camera: false },
  2: { lead: 0, extra: 350, banner: false, camera: false },
  3: { lead: 150, extra: 600, banner: true, camera: false },
  4: { lead: 200, extra: 900, banner: true, camera: true },
  5: { lead: 300, extra: 1400, banner: true, camera: true },
};

/** Presupuesto de un mate de intensidad 5: la cinemática larga del juego. */
export const MATE_BUDGET: Readonly<ChoreoBudget> = { lead: 300, extra: 2500, banner: true, camera: true };

/** Presupuesto de un evento concreto (según SU intensidad, que el detector puede ajustar). */
export function budgetFor(tactic: Pick<TacticEvent, 'id' | 'intensity'>): ChoreoBudget {
  const intensity = Math.min(5, Math.max(1, Math.round(tactic.intensity))) as TacticIntensity;
  if (intensity === 5 && TACTIC_INFO[tactic.id]?.category === 'mate') return MATE_BUDGET;
  return CHOREO_BUDGET[intensity];
}

// ── Registro en tres capas ──────────────────────────────────────────────────────

export type ChoreoLayer = 'default' | 'defined' | 'override';
const LAYERS: readonly ChoreoLayer[] = ['override', 'defined', 'default'];
const registries: Record<ChoreoLayer, Map<TacticId, Choreography>> = {
  default: new Map(),
  defined: new Map(),
  override: new Map(),
};
/** Capa más alta que se consulta (solo para páginas de prueba: comparar con las genéricas). */
let ceiling: ChoreoLayer = 'override';

function put(layer: ChoreoLayer, id: TacticId, choreo: Choreography): () => void {
  const map = registries[layer];
  map.set(id, choreo);
  return () => {
    if (map.get(id) === choreo) map.delete(id);
  };
}

/** Registra (o reemplaza) la coreografía de una táctica, por encima de todo. Devuelve la función para quitarla. */
export function registerChoreography(id: TacticId, choreo: Choreography): () => void {
  return put('override', id, choreo);
}

/** La coreografía PROPIA de una táctica (archivos de grupo en src/stage/choreo/). Pisa la genérica. */
export function defineChoreography(id: TacticId, choreo: Choreography): () => void {
  return put('defined', id, choreo);
}

/** La coreografía genérica de respaldo (src/stage/choreo/defaults.ts). */
export function registerDefaultChoreography(id: TacticId, choreo: Choreography): () => void {
  return put('default', id, choreo);
}

export function choreographyFor(id: TacticId): Choreography | undefined {
  for (const layer of LAYERS.slice(LAYERS.indexOf(ceiling))) {
    const c = registries[layer].get(id);
    if (c) return c;
  }
  return undefined;
}

/** De qué capa sale la coreografía que se usaría ahora (o null si no hay). */
export function choreographyLayer(id: TacticId): ChoreoLayer | null {
  for (const layer of LAYERS.slice(LAYERS.indexOf(ceiling))) if (registries[layer].has(id)) return layer;
  return null;
}

/**
 * SOLO PRUEBAS: limita la consulta a una capa y las de debajo ('default' = ver solo las genéricas).
 * Devuelve la función que deja el límite como estaba.
 */
export function limitChoreographyLayer(layer: ChoreoLayer): () => void {
  const prev = ceiling;
  ceiling = layer;
  return () => {
    ceiling = prev;
  };
}

// ── Cortafuegos: avisos únicos ──────────────────────────────────────────────────

const warned = new Set<string>();

/** Avisa por consola de que una coreografía ha fallado; una sola vez por táctica y fase. */
export function reportChoreoError(id: string, phase: string, err: unknown): void {
  const key = `${id}:${phase}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[stage] la coreografía de «${id}» falló en ${phase}; la jugada sigue sin ella.`, err);
}

/** SOLO TESTS: olvida los avisos ya dados. */
export function resetChoreoWarnings(): void {
  warned.clear();
}
