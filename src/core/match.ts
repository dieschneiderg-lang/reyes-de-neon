/**
 * La partida: reglas + reloj + todo lo que pasa alrededor (premoves, tablas, rendición, banderas).
 *
 * Es una máquina de estados con tres fases: 'idle' → 'playing' → 'over'. No sabe quién es local ni
 * quién remoto, ni usa temporizadores: quien la use llama a `tick()` a menudo y le pasa las jugadas.
 *
 * Dos garantías para quien escucha los eventos:
 *   - El estado cambia entero ANTES de avisar. Una jugada y su respuesta por premove se aplican de una vez;
 *     luego salen los eventos, en orden, cada uno con la foto (`snapshot`) de su momento.
 *   - Los eventos no se pisan: si un listener llama a la partida (p. ej. un bot que responde dentro de
 *     'move'), lo que provoque se encola y se entrega después, a todos en el mismo orden.
 *
 * Al terminar ('end', una sola vez) los premoves y la oferta de tablas pendientes desaparecen sin evento
 * propio: 'end' manda. Después de 'over' todo se ignora sin romper.
 */
import { Emitter } from '../shared/emitter';
import { FRENZY_MS, isSquare, opposite } from '../shared/types';
import type {
  Color,
  EndReason,
  GameResult,
  MoveInput,
  MoveRecord,
  PieceType,
  Position,
  PromotionPiece,
  Square,
  TimeControl,
} from '../shared/types';
import { Clock } from './clock';
import { isPremoveShape } from './premove';
import { Rules } from './rules';

export type MatchPhase = 'idle' | 'playing' | 'over';

export interface MatchSnapshot {
  phase: MatchPhase;
  fen: string;
  position: Position;
  turn: Color;
  ply: number;
  history: MoveRecord[];
  lastMove: MoveRecord | null;
  inCheck: boolean;
  /** Casilla del rey en jaque (el del bando que mueve), o null. */
  checkSquare: Square | null;
  /** Milisegundos de cada reloj en el instante del snapshot. */
  clocks: Record<Color, number>;
  /** Qué reloj corre. */
  running: Color | null;
  result: GameResult | null;
  /** Piezas capturadas POR cada bando, en orden. */
  captured: Record<Color, PieceType[]>;
  /** Ventaja material: blancas − negras, en peones. */
  material: number;
  premove: Record<Color, MoveInput | null>;
  drawOfferBy: Color | null;
  timeControl: TimeControl;
}

// Es un `type` y no una `interface` porque `Emitter` exige `Record<string, unknown>` y las interfaces
// no tienen firma de índice implícita.
export type MatchEvents = {
  start: MatchSnapshot;
  move: { record: MoveRecord; fenBefore: string; byPremove: boolean; snapshot: MatchSnapshot };
  end: { result: GameResult; snapshot: MatchSnapshot };
  /**
   * 'set': premove guardado · 'cleared': retirado por el jugador (move = null) · 'played': se acaba de jugar
   * (move = la jugada, con su pieza de coronación) · 'illegal': descartado (move = el premove descartado).
   */
  premove: { color: Color; move: MoveInput | null; reason: 'set' | 'cleared' | 'played' | 'illegal' };
  /** null = oferta retirada o rechazada. */
  drawOffer: { by: Color | null };
  /** El reloj de ese bando baja de FRENZY_MS por primera vez. */
  frenzy: { color: Color };
  /** Alguien llamó a setClock. */
  clockSync: { color: Color; ms: number };
};

export interface MatchOptions {
  timeControl: TimeControl;
  /** Reloj inyectado (ms). Por defecto, `performance.now()`. */
  now?: () => number;
  startFen?: string;
  /**
   * Margen de cortesía (ms) antes de dar por caída la bandera de cada bando. Por defecto 0.
   *
   * En una partida en red el reloj del rival es una ESTIMACIÓN local que va adelantada (su reloj arrancó
   * cuando le llegó nuestra jugada, no cuando la hicimos). Sin margen, una jugada suya hecha con poco tiempo
   * llegaría con la partida ya cerrada aquí y los dos dispositivos verían finales distintos. Dale al bando
   * remoto un margen mayor que la latencia de ida y vuelta: su jugada (con `reportedClockMs`) o su aviso
   * de bandera (`flag()`) llegarán antes. `Infinity` = no cerrar nunca por nuestra cuenta.
   */
  flagGraceMs?: Partial<Record<Color, number>>;
}

const COLORS: readonly Color[] = ['w', 'b'];
const PROMOTION_PIECES: readonly PromotionPiece[] = ['q', 'r', 'b', 'n'];
const DECISIVE_REASONS: ReadonlySet<EndReason> = new Set<EndReason>(['checkmate', 'timeout', 'resign', 'abandon']);
const DRAW_REASONS: ReadonlySet<EndReason> = new Set<EndReason>([
  'timeout-insufficient',
  'stalemate',
  'insufficient',
  'threefold',
  'fifty-move',
  'agreement',
]);

function isColor(value: unknown): value is Color {
  return value === 'w' || value === 'b';
}

/** Un resultado bien formado: las tablas no tienen ganador y las victorias sí. */
function isCoherentResult(result: GameResult): boolean {
  if (!result || typeof result !== 'object') return false;
  if (result.winner === null) return DRAW_REASONS.has(result.reason);
  return isColor(result.winner) && DECISIVE_REASONS.has(result.reason);
}

function copyMove(move: MoveInput | null): MoveInput | null {
  if (!move) return null;
  const copy: MoveInput = { from: move.from, to: move.to };
  if (move.promotion) copy.promotion = move.promotion;
  return copy;
}

export class Match {
  readonly events = new Emitter<MatchEvents>();

  private readonly rules: Rules;
  private readonly clock: Clock;
  private readonly timeControl: TimeControl;
  private readonly grace: Record<Color, number>;

  private phase: MatchPhase = 'idle';
  private result: GameResult | null = null;
  private premoves: Record<Color, MoveInput | null> = { w: null, b: null };
  private drawOfferBy: Color | null = null;
  private readonly frenzied: Record<Color, boolean> = { w: false, b: false };
  private disposed = false;

  /** Eventos pendientes de entregar, en orden. */
  private readonly outbox: Array<() => void> = [];
  private delivering = false;

  /** @throws si `startFen` no es un FEN válido o el ritmo de juego no tiene sentido. */
  constructor(opts: MatchOptions) {
    this.timeControl = Object.freeze({ ...opts.timeControl });
    this.rules = new Rules(opts.startFen);
    this.clock = new Clock(this.timeControl, opts.now);
    const grace = (color: Color): number => {
      const ms = opts.flagGraceMs?.[color];
      return typeof ms === 'number' && ms > 0 ? ms : 0;
    };
    this.grace = { w: grace('w'), b: grace('b') };
  }

  // ── Consultas ─────────────────────────────────────────────────────────────

  /** Foto completa del estado. Cada llamada devuelve objetos nuevos (los `MoveRecord` son compartidos e inmutables). */
  snapshot(): MatchSnapshot {
    const history = this.rules.history();
    const turn = this.rules.turn();
    const inCheck = this.rules.inCheck();
    return {
      phase: this.phase,
      fen: this.rules.fen(),
      position: this.rules.position(),
      turn,
      ply: history.length,
      history,
      lastMove: history.length > 0 ? history[history.length - 1] : null,
      inCheck,
      checkSquare: inCheck ? this.rules.kingSquare(turn) : null,
      clocks: { w: this.clock.remaining('w'), b: this.clock.remaining('b') },
      running: this.clock.running,
      result: this.result ? { ...this.result } : null,
      captured: this.rules.captured(),
      material: this.rules.materialBalance(),
      premove: { w: copyMove(this.premoves.w), b: copyMove(this.premoves.b) },
      drawOfferBy: this.drawOfferBy,
      timeControl: this.timeControl,
    };
  }

  /** Jugadas legales desde `sq` para el bando que mueve. Vacío si la partida no está en juego. */
  legalMovesFrom(sq: Square): MoveInput[] {
    return this.live ? this.rules.legalMovesFrom(sq) : [];
  }

  /** true si mover de `from` a `to` es una coronación legal ahora mismo (hay que preguntar la pieza). */
  needsPromotion(from: Square, to: Square): boolean {
    return this.live && this.rules.needsPromotion(from, to);
  }

  // ── Ciclo de vida ─────────────────────────────────────────────────────────

  /** Pasa a 'playing' y arranca el reloj de quien mueve. Solo vale una vez. */
  start(): void {
    if (this.disposed || this.phase !== 'idle') return;
    this.phase = 'playing';
    const outcome = this.rules.status().result;
    if (outcome) {
      // Posición inicial ya terminada (mate, ahogado…): empieza y acaba en el acto.
      this.emit('start', this.snapshot());
      this.finish(outcome);
    } else {
      this.clock.start(this.rules.turn());
      this.emit('start', this.snapshot());
      this.checkFrenzy();
    }
    this.deliver();
  }

  /** Suelta los listeners y deja la partida inerte: a partir de aquí todo se ignora. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clock.stop();
    this.outbox.length = 0;
    this.events.clear();
  }

  // ── Jugadas ───────────────────────────────────────────────────────────────

  /**
   * Juega una jugada de `color`. Devuelve null (y no cambia nada) si no es su turno, es ilegal o la partida
   * no está en juego. También devuelve null si la jugada vale pero su bandera ya había caído: entonces la
   * partida termina por tiempo.
   *
   * `reportedClockMs`: reloj que comunica el rival remoto para sí mismo tras su jugada (con su incremento ya
   * sumado). Se aplica en vez del cálculo local y, como él es quien mide su tiempo, la jugada se acepta
   * aunque la estimación local de su reloj ya estuviera a cero.
   */
  play(color: Color, move: MoveInput, opts?: { reportedClockMs?: number }): MoveRecord | null {
    if (!this.live || color !== this.rules.turn()) return null;
    if (!this.rules.isLegal(move)) return null;
    const reported = opts?.reportedClockMs;
    const reportedMs = typeof reported === 'number' && Number.isFinite(reported) && reported >= 0 ? reported : undefined;

    if (reportedMs === undefined && this.isFlagDue(color)) {
      this.flagFall(color);
      this.deliver();
      return null;
    }
    const record = this.applyMove(color, move, reportedMs, false);
    this.resolvePremove();
    this.deliver();
    return record;
  }

  /**
   * Guarda (o borra, con null) la jugada anticipada de `color`. Solo cuando NO es su turno.
   * Si el premove no podrá ser legal nunca (no sale de una pieza suya, o la pieza no mueve así) se descarta
   * en el acto con reason 'illegal'. Un premove nuevo sustituye al anterior.
   */
  setPremove(color: Color, move: MoveInput | null): void {
    if (!this.live || !isColor(color)) return;
    if (!move) {
      if (this.premoves[color]) {
        this.premoves[color] = null;
        this.emit('premove', { color, move: null, reason: 'cleared' });
        this.deliver();
      }
      return;
    }
    if (color === this.rules.turn()) return;
    if (!isSquare(move.from) || !isSquare(move.to)) return;

    const wanted: MoveInput = { from: move.from, to: move.to };
    if (move.promotion && PROMOTION_PIECES.includes(move.promotion)) wanted.promotion = move.promotion;

    const piece = this.rules.pieceAt(wanted.from);
    if (piece && piece.color === color && isPremoveShape(piece, wanted.from, wanted.to)) {
      this.premoves[color] = wanted;
      this.emit('premove', { color, move: copyMove(wanted), reason: 'set' });
    } else {
      this.premoves[color] = null;
      this.emit('premove', { color, move: wanted, reason: 'illegal' });
    }
    this.deliver();
  }

  // ── Finales pactados o impuestos ──────────────────────────────────────────

  /** `color` se rinde: gana el rival. Vale también antes de empezar. */
  resign(color: Color): void {
    if (!this.open || !isColor(color)) return;
    this.finish({ winner: opposite(color), reason: 'resign' });
    this.deliver();
  }

  /** `color` se fue: gana el otro por 'abandon'. Vale también antes de empezar. */
  abandon(color: Color): void {
    if (!this.open || !isColor(color)) return;
    this.finish({ winner: opposite(color), reason: 'abandon' });
    this.deliver();
  }

  /**
   * Cierre impuesto desde fuera (la red dice cómo acabó). Vale también antes de empezar.
   * Un resultado incoherente (tablas con ganador, victoria sin él) se ignora.
   */
  endWith(result: GameResult): void {
    if (!this.open || !isCoherentResult(result)) return;
    // Si alguien perdió por tiempo, que su reloj lo diga.
    if (result.reason === 'timeout' && result.winner) this.clock.set(opposite(result.winner), 0);
    this.finish({ winner: result.winner, reason: result.reason });
    this.deliver();
  }

  /** Fuerza la caída de bandera de `color` (lo comunica la red). */
  flag(color: Color): void {
    if (!this.live || !isColor(color)) return;
    this.flagFall(color);
    this.deliver();
  }

  /**
   * `color` ofrece tablas. La oferta queda en pie hasta que el rival la acepte, la rechace o haga una jugada.
   * Si el rival ya había ofrecido, las dos ofertas se cruzan y son tablas por acuerdo.
   */
  offerDraw(color: Color): void {
    if (!this.live || !isColor(color) || this.drawOfferBy === color) return;
    if (this.drawOfferBy === opposite(color)) {
      this.finish({ winner: null, reason: 'agreement' });
    } else {
      this.drawOfferBy = color;
      this.emit('drawOffer', { by: color });
    }
    this.deliver();
  }

  /** `color` acepta las tablas. Solo vale si la oferta pendiente es del rival. */
  acceptDraw(color: Color): void {
    if (!this.live || !isColor(color) || this.drawOfferBy !== opposite(color)) return;
    this.finish({ winner: null, reason: 'agreement' });
    this.deliver();
  }

  /** `color` rechaza las tablas. Solo vale si la oferta pendiente es del rival. */
  declineDraw(color: Color): void {
    if (!this.live || !isColor(color) || this.drawOfferBy !== opposite(color)) return;
    this.drawOfferBy = null;
    this.emit('drawOffer', { by: null });
    this.deliver();
  }

  // ── Reloj ─────────────────────────────────────────────────────────────────

  /** Llamarlo a menudo (p. ej. cada 100 ms): comprueba caídas de bandera y entradas en frenesí. */
  tick(): void {
    if (!this.live) return;
    const turn = this.rules.turn();
    if (this.isFlagDue(turn)) this.flagFall(turn);
    else if (this.isFlagDue(opposite(turn))) this.flagFall(opposite(turn));
    else this.checkFrenzy();
    this.deliver();
  }

  /** Fija el reloj de `color` (sincronización de red). No cierra la partida: de eso se encarga `tick()`. */
  setClock(color: Color, ms: number): void {
    if (!this.open || !isColor(color) || typeof ms !== 'number' || Number.isNaN(ms)) return;
    const applied = ms > 0 ? ms : 0;
    this.clock.set(color, applied);
    this.emit('clockSync', { color, ms: applied });
    this.checkFrenzy();
    this.deliver();
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  /** La partida está en juego. */
  private get live(): boolean {
    return !this.disposed && this.phase === 'playing';
  }

  /** La partida aún no ha terminado (en juego o sin empezar). */
  private get open(): boolean {
    return !this.disposed && this.phase !== 'over';
  }

  /** La bandera de `color` ha caído y ya pasó su margen de cortesía. */
  private isFlagDue(color: Color): boolean {
    return this.clock.isFlagged(color) && this.clock.overtime(color) >= this.grace[color];
  }

  /** Aplica una jugada ya validada: reglas, reloj, oferta de tablas, final. Encola sus eventos. */
  private applyMove(color: Color, move: MoveInput, reportedMs: number | undefined, byPremove: boolean): MoveRecord | null {
    const fenBefore = this.rules.fen();
    const record = this.rules.play(move);
    if (!record) return null;

    // Reloj. `thinking` = lo que le quedaba al mover, antes del incremento.
    const local = this.clock.remaining(color);
    this.clock.press(color);
    let thinking = local;
    if (reportedMs !== undefined) {
      this.clock.set(color, reportedMs);
      thinking = reportedMs - this.timeControl.incMs;
    } else if (local <= 0) {
      // Jugada aceptada dentro del margen de cortesía con la estimación ya a cero: como mucho le queda el incremento.
      this.clock.set(color, this.timeControl.incMs);
    }

    // Una oferta de tablas se retira sola si quien la recibió hace una jugada.
    const offerWithdrawn = this.drawOfferBy === opposite(color);
    if (offerWithdrawn) this.drawOfferBy = null;

    const outcome = this.rules.status().result;
    if (outcome) this.close(outcome);

    this.emit('move', { record, fenBefore, byPremove, snapshot: this.snapshot() });
    if (outcome) {
      this.announceEnd();
      return record;
    }
    if (offerWithdrawn) this.emit('drawOffer', { by: null });
    if (thinking < FRENZY_MS) this.enterFrenzy(color);
    this.checkFrenzy();
    return record;
  }

  /** Tras una jugada: si quien mueve ahora tenía un premove, se juega al instante o se descarta. */
  private resolvePremove(): void {
    while (this.phase === 'playing') {
      const color = this.rules.turn();
      const stored = this.premoves[color];
      if (!stored) return;
      this.premoves[color] = null;

      // Un peón que corona sin pieza elegida corona a dama; si no corona, la pieza sobra.
      const move: MoveInput = { from: stored.from, to: stored.to };
      if (this.rules.needsPromotion(stored.from, stored.to)) move.promotion = stored.promotion ?? 'q';

      if (!this.rules.isLegal(move)) {
        this.emit('premove', { color, move: stored, reason: 'illegal' });
        return;
      }
      if (this.isFlagDue(color)) {
        this.flagFall(color);
        return;
      }
      this.emit('premove', { color, move: copyMove(move), reason: 'played' });
      this.applyMove(color, move, undefined, true);
    }
  }

  private flagFall(color: Color): void {
    this.clock.set(color, 0);
    const rival = opposite(color);
    // Sin material para dar mate, el rival no puede ganar: tablas.
    this.finish(
      this.rules.hasMatingMaterial(rival) ? { winner: rival, reason: 'timeout' } : { winner: null, reason: 'timeout-insufficient' },
    );
  }

  private checkFrenzy(): void {
    if (this.phase !== 'playing') return;
    for (const color of COLORS) {
      if (this.clock.remaining(color) < FRENZY_MS) this.enterFrenzy(color);
    }
  }

  private enterFrenzy(color: Color): void {
    if (this.frenzied[color]) return;
    this.frenzied[color] = true;
    this.emit('frenzy', { color });
  }

  /** Cierra la partida (solo estado). Lo pendiente —premoves, oferta de tablas— desaparece. */
  private close(result: GameResult): void {
    this.phase = 'over';
    this.result = { winner: result.winner, reason: result.reason };
    this.clock.stop();
    this.premoves = { w: null, b: null };
    this.drawOfferBy = null;
  }

  private announceEnd(): void {
    if (!this.result) return;
    this.emit('end', { result: { ...this.result }, snapshot: this.snapshot() });
  }

  private finish(result: GameResult): void {
    if (this.phase === 'over') return;
    this.close(result);
    this.announceEnd();
  }

  private emit<K extends keyof MatchEvents>(type: K, payload: MatchEvents[K]): void {
    this.outbox.push(() => this.events.emit(type, payload));
  }

  /** Entrega lo encolado. Si ya se está entregando (llamada desde un listener), lo hará la entrega en curso. */
  private deliver(): void {
    if (this.delivering) return;
    this.delivering = true;
    try {
      let job = this.outbox.shift();
      while (job) {
        job();
        job = this.outbox.shift();
      }
    } finally {
      this.delivering = false;
    }
  }
}
