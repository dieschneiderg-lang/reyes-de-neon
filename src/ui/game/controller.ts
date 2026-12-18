/**
 * GameController: el corazón de una partida. Une Match (reglas y reloj) con la arena, el detector de
 * tácticas, el bot o la sesión de red, el audio y el perfil.
 *
 * No toca window ni document: todo lo de fuera entra inyectado (arena, audio, perfil, fábrica de bot,
 * reloj). Así se prueba en Node. Expone su estado con signals para el HUD y unos pocos eventos
 * (`events`) para lo que es «un instante» (vibrar, avisos).
 *
 * Ciclo de una partida: 'intro' (tarjeta VS y cuenta atrás) → 'playing' → 'over'. En online, una
 * revancha vuelve a 'intro' con otro `Match` dentro del mismo controlador; contra el bot, también.
 */
import { batch, signal, type Signal } from '@preact/signals';
import { Match, Rules, type MatchSnapshot } from '../../core';
import { fallbackLevelForElo } from '../../engine';
import { BOT_ELO, BOT_RD, type MatchRewards, type ProfileStore } from '../../meta';
import { NET_TIMING, type NetSession, type NetStatus, type StartInfo } from '../../net';
import { Emitter } from '../../shared/emitter';
import type { AudioPort, MusicMood, SfxId } from '../../shared/sfx';
import type { TacticEvent, TacticId } from '../../shared/tactics';
import {
  BOT_LEVELS,
  START_FEN,
  TIME_CONTROLS,
  moveToUci,
  opposite,
  uciToMove,
  type BotLevel,
  type Color,
  type EmoteId,
  type GameResult,
  type MoveInput,
  type MoveRecord,
  type PlayerInfo,
  type PromotionPiece,
  type Square,
  type TimeControl,
} from '../../shared/types';
import type { Highlights, InteractionConfig, StageEvents } from '../../stage';
import { detectTactics } from '../../tactics';
import type { GameSetup } from '../nav';
import { outcomeFor, type Outcome } from './format';

// ── Puertos ─────────────────────────────────────────────────────────────────

/** Lo que el controlador usa de la arena (`Stage` lo cumple; los tests pasan una falsa). */
export interface StagePort {
  readonly events: Pick<Emitter<StageEvents>, 'on'>;
  setPositionFromFen(fen: string): void;
  setOrientation(color: Color): void;
  setInteraction(cfg: InteractionConfig): void;
  setHighlights(h: Highlights): void;
  clearSelection(): void;
  playMove(record: MoveRecord, tactics?: TacticEvent[]): Promise<void>;
  /** Escena de fin de partida cuando no la provoca una jugada (tiempo, rendición, abandono, tablas pactadas). */
  playResult?(kind: 'win' | 'loss' | 'draw', winner?: Color): void;
}

/** Petición al bot (la misma forma que `BotThinkRequest` del motor). */
export interface BotRequest {
  moves: string[];
  startFen?: string;
  level: BotLevel;
  clockMs: number;
  incMs: number;
  oppClockMs?: number;
  /** Familia del ritmo: en 'long' el bot «se lo piensa» más (retardo humano de 1–4 s). */
  pace?: 'flash' | 'long';
}

/** Estado de un bot que se carga aparte (Stockfish): cargando, listo o sustituido por el plan B. */
export type BotLoadStatus = 'loading' | 'ready' | 'fallback';

/** Lo que el controlador usa del bot (`BotEngine` y `StockfishEngine` lo cumplen). */
export interface BotPort {
  think(req: BotRequest): Promise<{ move: MoveInput }>;
  cancel(): void;
  dispose(): void;
  /** Solo los bots que cargan aparte. Llama enseguida con el estado actual; devuelve la baja. */
  onStatus?(listener: (status: BotLoadStatus) => void): () => void;
}

export interface GameControllerOptions {
  setup: GameSetup;
  stage: StagePort;
  audio: AudioPort;
  store: ProfileStore;
  /** Obligatoria en modo bot. Recibe el nivel para elegir motor (el 5 es Stockfish). */
  createBot?: (level: BotLevel) => BotPort;
  /** Reloj de pared en ms. Por defecto `Date.now` (la red usa la misma base para el instante de inicio). */
  now?: () => number;
  random?: () => number;
  /** Solo desarrollo: posición de partida. */
  startFen?: string;
  /** Cada cuánto se revisa el reloj. */
  tickMs?: number;
}

export type ControllerPhase = 'intro' | 'playing' | 'over';
export type DrawState = 'none' | 'sent' | 'received';
/** 'gone': el rival se fue de la sala; ya no hay revancha posible. */
export type RematchState = 'none' | 'sent' | 'received' | 'declined' | 'gone';
export type NoticeTone = 'info' | 'good' | 'bad';

export interface EmoteShow {
  id: EmoteId;
  /** Cambia en cada envío: sirve de `key` para relanzar la animación. */
  key: number;
}

export interface NetView {
  status: NetStatus;
  latencyMs: number | null;
  /** Instante (reloj `now`) en que se da por perdida la reconexión; null si no se está reconectando. */
  reconnectUntil: number | null;
}

export type ControllerEvents = {
  /** Una jugada aplicada. `mine` = la hizo el jugador local. */
  move: { record: MoveRecord; mine: boolean; byPremove: boolean };
  end: { result: GameResult; outcome: Outcome; rewards: MatchRewards | null };
  /** Aviso breve para el jugador (la pantalla lo muestra como toast). */
  notice: { text: string; tone: NoticeTone };
  /** Empieza una partida nueva dentro del mismo controlador (revancha). */
  newGame: { serial: number };
};

// ── Constantes ──────────────────────────────────────────────────────────────

/** Intro contra el bot: tarjeta VS y cuenta atrás corta (3-2-1 de medio segundo). */
export const BOT_INTRO_MS = 2_000;
const BOT_COUNT_STEP_MS = 500;
const ONLINE_COUNT_STEP_MS = 1_000;
/** Margen antes de dar por caída la bandera del rival remoto (más que una ida y vuelta mala). */
export const REMOTE_FLAG_GRACE_MS = 4_000;
/** Tu reloj por debajo de esto hace «tic» cada segundo. */
export const LOW_TIME_MS = 10_000;
/** Mínimo entre dos emotes del bot. */
export const BOT_EMOTE_GAP_MS = 15_000;
/** Mínimo entre dos emotes propios (evita el spam con el dedo). */
const MY_EMOTE_GAP_MS = 1_200;
/** Trofeos aproximados que se le atribuyen al bot de cada nivel (coherentes con sus topes). */
const BOT_TROPHIES: Record<BotLevel, number> = {
  1: 60,
  2: 240,
  3: 520,
  4: 900,
  5: 2400,
  // 6–10 (Stockfish 1400–2200): entre el Caballo y la Torre, según su Elo.
  6: 220,
  7: 265,
  8: 310,
  9: 360,
  10: 410,
};
/** Si el bot sigue cargando pasado este rato, se avisa al jugador (con caché suele estar antes). */
const BOT_LOADING_NOTICE_MS = 600;

export const BOT_LOADING_TEXT = 'Despertando al Oráculo: Stockfish se descarga (~2 MB) la primera vez…';
export const BOT_READY_TEXT = 'Stockfish listo. Suerte, la vas a necesitar.';
export const BOT_FALLBACK_TEXT = 'Stockfish no pudo cargar: juega el Rey en su lugar.';

/** Nivel del motor propio que juega si Stockfish no carga (5 → Rey; 6–10 → el más parecido por Elo). */
export function botFallbackLevel(level: BotLevel): BotLevel | null {
  if (level === 5) return 4;
  return level >= 6 ? fallbackLevelForElo(BOT_ELO[level]) : null;
}

/** Avisos de carga de Stockfish según el nivel (el 5 conserva sus textos de siempre). */
export function botStatusTexts(level: BotLevel): { loading: string; ready: string; fallback: string } {
  if (level === 5) return { loading: BOT_LOADING_TEXT, ready: BOT_READY_TEXT, fallback: BOT_FALLBACK_TEXT };
  const name = BOT_LEVELS[level].name;
  const sub = botFallbackLevel(level);
  return {
    loading: `Despertando a ${name}: Stockfish se descarga (~2 MB) la primera vez…`,
    ready: `Stockfish listo: ${name} juega a ${BOT_ELO[level]} de Elo.`,
    fallback: `Stockfish no pudo cargar: juega ${sub ? `el ${BOT_LEVELS[sub].name}` : 'el bot propio'} en su lugar.`,
  };
}

function abortLike(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function sameMove(a: MoveInput | null | undefined, from: Square, to: Square): boolean {
  return !!a && a.from === from && a.to === to;
}

const NO_INTERACTION: InteractionConfig = { color: null, legalMovesFrom: () => [], premoveFor: null };

interface GameParams {
  myColor: Color;
  timeControl: TimeControl;
  opponent: PlayerInfo;
  /** Instante (reloj `now`) en que arrancan los relojes. */
  playStartAt: number;
  gameId: string | null;
  /** Paso de la cuenta atrás. */
  countStepMs: number;
}

/** Finales que no los causa una jugada sobre el tablero. */
const END_WITHOUT_MOVE: ReadonlySet<GameResult['reason']> = new Set(['timeout', 'timeout-insufficient', 'resign', 'abandon', 'agreement']);

export class GameController {
  readonly events = new Emitter<ControllerEvents>();

  // ── Estado para el HUD ──────────────────────────────────────────────────
  readonly mode: 'bot' | 'online';
  readonly botLevel: BotLevel | null;
  readonly phase = signal<ControllerPhase>('intro');
  /** 3, 2, 1 durante la cuenta atrás; 0 = «¡YA!» un instante; null = nada. */
  readonly countdown = signal<number | null>(null);
  readonly myColor = signal<Color>('w');
  readonly me = signal<PlayerInfo>({ name: '', trophies: 0 });
  readonly opponent = signal<PlayerInfo>({ name: '', trophies: 0 });
  readonly snapshot: Signal<MatchSnapshot>;
  /** Relojes al momento (se actualiza en cada vuelta del bucle). */
  readonly clocks = signal<Record<Color, number>>({ w: 0, b: 0 });
  readonly frenzy = signal<Record<Color, boolean>>({ w: false, b: false });
  readonly promotion = signal<{ from: Square; to: Square } | null>(null);
  readonly drawState = signal<DrawState>('none');
  readonly rematch = signal<RematchState>('none');
  readonly result = signal<GameResult | null>(null);
  readonly rewards = signal<MatchRewards | null>(null);
  /** Tácticas logradas por el jugador local en esta partida, sin repetir, en orden de aparición. */
  readonly myTactics = signal<TacticId[]>([]);
  readonly myEmote = signal<EmoteShow | null>(null);
  readonly oppEmote = signal<EmoteShow | null>(null);
  readonly net = signal<NetView>({ status: 'connected', latencyMs: null, reconnectUntil: null });
  /** Sube con cada partida nueva (revancha). */
  readonly gameSerial = signal(0);
  /** Estado de carga del bot (solo bots que cargan aparte, como Stockfish); null = no aplica. */
  readonly botStatus = signal<BotLoadStatus | null>(null);

  // ── Interno ─────────────────────────────────────────────────────────────
  private readonly stage: StagePort;
  private readonly audio: AudioPort;
  private readonly store: ProfileStore;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly startFen: string;
  private readonly customFen: boolean;
  private readonly bot: BotPort | null;
  private readonly session: NetSession | null;
  private match: Match | null = null;
  private matchOff: Array<() => void> = [];
  private readonly off: Array<() => void> = [];
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private interval: ReturnType<typeof setInterval> | null = null;
  private params: GameParams;
  private playStartedAt: number | null = null;
  private lastCount: number | null = null;
  private lastLowSecond: number | null = null;
  private moodFrenzy = false;
  private applied = false;
  private allTactics: TacticId[] = [];
  /** > 0 mientras se aplica un final que viene de la red (no hay que declararlo de vuelta). */
  private remoteDepth = 0;
  /** Al destruir: el final forzado no suena ni celebra. */
  private quiet = false;
  private destroyed = false;
  private botToken = 0;
  private lastBotEmoteAt = Number.NEGATIVE_INFINITY;
  private lastMyEmoteAt = Number.NEGATIVE_INFINITY;
  private emoteSeq = 0;
  private loadingNoticeShown = false;

  constructor(opts: GameControllerOptions) {
    this.stage = opts.stage;
    this.audio = opts.audio;
    this.store = opts.store;
    this.now = opts.now ?? (() => Date.now());
    this.random = opts.random ?? Math.random;
    this.customFen = typeof opts.startFen === 'string' && opts.startFen !== '' && opts.startFen !== START_FEN;
    this.startFen = this.customFen ? (opts.startFen as string) : START_FEN;
    const setup = opts.setup;
    this.mode = setup.mode;
    const meInfo = this.store.playerInfo();

    if (setup.mode === 'bot') {
      if (!opts.createBot) throw new Error('[game] falta createBot para jugar contra el bot');
      this.bot = opts.createBot(setup.level);
      this.session = null;
      this.botLevel = setup.level;
      const myColor: Color = setup.color === 'random' ? (this.random() < 0.5 ? 'w' : 'b') : setup.color;
      const jitter = Math.round((this.random() - 0.5) * 60);
      this.params = {
        myColor,
        timeControl: TIME_CONTROLS[setup.timeControl] ?? TIME_CONTROLS.turbo,
        opponent: {
          name: BOT_LEVELS[setup.level].name,
          trophies: Math.max(0, BOT_TROPHIES[setup.level] + jitter),
          rating: BOT_ELO[setup.level],
          ratingRd: BOT_RD,
        },
        playStartAt: this.now() + BOT_INTRO_MS,
        gameId: null,
        countStepMs: BOT_COUNT_STEP_MS,
      };
    } else {
      this.bot = null;
      this.botLevel = null;
      this.session = setup.session;
      this.params = this.onlineParams(setup.start, setup.receivedAt);
      this.bindSession(setup.session);
    }

    // Placeholder hasta que exista el Match (beginGame lo rellena enseguida).
    this.snapshot = signal<MatchSnapshot>(new Match({ timeControl: this.params.timeControl, startFen: this.startFen }).snapshot());
    this.me.value = meInfo;

    this.off.push(
      this.stage.events.on('moveIntent', ({ from, to, premove }) => this.onMoveIntent(from, to, premove)),
      this.stage.events.on('premoveCancel', () => this.cancelPremove()),
    );

    if (this.bot?.onStatus) this.off.push(this.bot.onStatus((status) => this.onBotStatus(status)));

    this.audio.setMood('match');
    this.beginGame(this.params);
    this.interval = setInterval(() => this.loop(), opts.tickMs ?? 100);
  }

  // ── API para la pantalla ──────────────────────────────────────────────────

  /** El jugador local elige pieza de coronación (null = cancela). */
  choosePromotion(piece: PromotionPiece | null): void {
    const pending = this.promotion.value;
    if (!pending) return;
    this.promotion.value = null;
    if (!piece) {
      this.audio.play('ui-close');
      this.stage.clearSelection();
      this.refreshInteraction();
      return;
    }
    if (!this.playLocal(pending.from, pending.to, piece)) this.refreshInteraction();
  }

  /** Juega una jugada en UCI por el jugador local (gancho de pruebas). Devuelve si se jugó. */
  tryUci(uci: string): boolean {
    const move = uciToMove(uci);
    const m = this.match;
    if (!move || !m || this.phase.value !== 'playing') return false;
    if (m.snapshot().turn !== this.myColor.value) return false;
    if (m.needsPromotion(move.from, move.to) && !move.promotion) return false;
    this.promotion.value = null;
    return this.playLocal(move.from, move.to, move.promotion);
  }

  /** Lo necesario para analizar la partida actual: jugadas, FEN inicial, tu color y los nombres. */
  reviewData(): { moves: string[]; startFen?: string; myColor: Color; names: Record<Color, string> } {
    const s = this.match?.snapshot() ?? this.snapshot.peek();
    const me = this.myColor.peek();
    const names = { [me]: this.me.peek().name, [opposite(me)]: this.opponent.peek().name } as Record<Color, string>;
    return {
      moves: s.history.map((r) => r.uci),
      startFen: this.customFen ? this.startFen : undefined,
      myColor: me,
      names,
    };
  }

  /** Jugadas legales del bando que mueve, en UCI. */
  legalUcis(): string[] {
    const s = this.match?.snapshot();
    if (!s || s.phase !== 'playing') return [];
    try {
      return new Rules(s.fen).legalMoves().map(moveToUci);
    } catch {
      return [];
    }
  }

  get canOfferDraw(): boolean {
    return this.mode === 'online';
  }

  resign(): void {
    const m = this.match;
    if (!m || this.applied) return;
    const me = this.myColor.value;
    this.session?.resign();
    m.resign(me);
  }

  /** Solo online. Si el rival ya las había ofrecido, son tablas. */
  offerDraw(): void {
    const m = this.match;
    if (!this.session || !m || this.phase.value !== 'playing' || this.drawState.value === 'sent') return;
    this.session.offerDraw();
    m.offerDraw(this.myColor.value);
  }

  answerDraw(accept: boolean): void {
    const m = this.match;
    if (!this.session || !m || this.drawState.value !== 'received') return;
    this.session.answerDraw(accept);
    if (accept) m.acceptDraw(this.myColor.value);
    else m.declineDraw(this.myColor.value);
  }

  sendEmote(id: EmoteId): boolean {
    if (!this.store.get().unlocked.emotes.includes(id)) return false;
    const t = this.now();
    if (t - this.lastMyEmoteAt < MY_EMOTE_GAP_MS) return false;
    this.lastMyEmoteAt = t;
    this.myEmote.value = { id, key: ++this.emoteSeq };
    this.sfx(`emote-${id}` as SfxId);
    this.session?.sendEmote(id);
    return true;
  }

  /** Pide (o acepta) la revancha. Contra el bot empieza ya, con los colores cambiados. */
  requestRematch(): void {
    if (this.phase.value !== 'over') return;
    if (this.bot) {
      const p = this.params;
      this.beginGame({
        ...p,
        myColor: opposite(p.myColor),
        playStartAt: this.now() + BOT_INTRO_MS,
      });
      return;
    }
    const state = this.rematch.value;
    if (!this.session || (state !== 'none' && state !== 'received')) return;
    this.rematch.value = 'sent';
    this.session.offerRematch();
  }

  declineRematch(): void {
    if (!this.session || this.rematch.value !== 'received') return;
    this.session.declineRematch();
    this.rematch.value = 'declined';
  }

  /** Al volver de segundo plano: ponerse al día con el reloj. */
  resume(): void {
    if (this.destroyed) return;
    this.loop();
  }

  /**
   * Suelta todo. Si la partida sigue abierta: contra el bot cuenta como rendición (si ya había empezado);
   * online, te rindes y sales de la sala.
   */
  destroy(): void {
    if (this.destroyed) return;
    const m = this.match;
    if (m && !this.applied) {
      this.quiet = true;
      if (this.bot) {
        if (this.phase.value === 'playing') m.resign(this.myColor.value);
      } else {
        this.session?.resign();
        m.resign(this.myColor.value);
      }
    }
    this.destroyed = true;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const off of this.off) off();
    this.off.length = 0;
    this.detachMatch();
    this.match?.dispose();
    this.match = null;
    this.botToken++;
    this.bot?.dispose();
    this.session?.leave();
    this.audio.setMood('menu');
    this.events.clear();
  }

  // ── Partidas ──────────────────────────────────────────────────────────────

  private onlineParams(start: StartInfo, receivedAt: number): GameParams {
    return {
      myColor: start.youAre,
      timeControl: start.timeControl,
      // Foto del rival al EMPEZAR: su Elo de antes de esta partida, aunque luego mande el nuevo.
      opponent: { ...start.opponent },
      playStartAt: receivedAt + Math.max(0, start.startsInMs),
      gameId: start.gameId,
      countStepMs: ONLINE_COUNT_STEP_MS,
    };
  }

  private beginGame(p: GameParams): void {
    this.params = p;
    this.botToken++;
    this.bot?.cancel();
    this.detachMatch();
    this.match?.dispose();
    const opp = opposite(p.myColor);
    const match = new Match({
      timeControl: p.timeControl,
      now: this.now,
      startFen: this.startFen,
      flagGraceMs: this.session ? { [opp]: REMOTE_FLAG_GRACE_MS } : undefined,
    });
    this.match = match;
    this.attachMatch(match);
    this.playStartedAt = null;
    this.lastCount = null;
    this.lastLowSecond = null;
    this.moodFrenzy = false;
    this.applied = false;
    this.allTactics = [];
    const snap = match.snapshot();
    batch(() => {
      this.myColor.value = p.myColor;
      this.opponent.value = { ...p.opponent };
      this.me.value = this.store.playerInfo();
      this.phase.value = 'intro';
      this.countdown.value = null;
      this.snapshot.value = snap;
      this.clocks.value = { ...snap.clocks };
      this.frenzy.value = { w: false, b: false };
      this.promotion.value = null;
      this.drawState.value = 'none';
      this.rematch.value = 'none';
      this.result.value = null;
      this.rewards.value = null;
      this.myTactics.value = [];
      this.myEmote.value = null;
      this.oppEmote.value = null;
      this.gameSerial.value++;
    });
    this.stage.setOrientation(p.myColor);
    this.stage.setPositionFromFen(snap.fen);
    this.stage.setHighlights({ lastMove: null, check: null, premove: null });
    this.stage.setInteraction(NO_INTERACTION);
    this.stage.clearSelection();
    this.audio.setMood('match');
    this.events.emit('newGame', { serial: this.gameSerial.value });
    this.loop();
  }

  private attachMatch(match: Match): void {
    const ev = match.events;
    this.matchOff = [
      ev.on('start', (s) => this.setSnap(s)),
      ev.on('move', (e) => this.onMove(e.record, e.fenBefore, e.byPremove, e.snapshot)),
      ev.on('end', (e) => this.onEnd(e.result, e.snapshot)),
      ev.on('premove', (e) => this.onPremove(e.color, e.move, e.reason)),
      ev.on('drawOffer', ({ by }) => this.onDrawOffer(by)),
      ev.on('frenzy', ({ color }) => this.onFrenzy(color)),
      ev.on('clockSync', () => this.setSnap(match.snapshot())),
    ];
  }

  private detachMatch(): void {
    for (const off of this.matchOff) off();
    this.matchOff = [];
  }

  private setSnap(s: MatchSnapshot): void {
    batch(() => {
      this.snapshot.value = s;
      this.clocks.value = { ...s.clocks };
    });
  }

  /** Bucle del reloj: cuenta atrás, arranque, `tick()` y avisos de poco tiempo. */
  private loop(): void {
    const m = this.match;
    if (this.destroyed || !m) return;
    const phase = this.phase.value;
    if (phase === 'intro') {
      const left = this.params.playStartAt - this.now();
      if (left <= 0) {
        this.startPlay();
        return;
      }
      const n = Math.ceil(left / this.params.countStepMs);
      const shown = n <= 3 ? n : null;
      if (shown !== this.lastCount) {
        this.lastCount = shown;
        this.countdown.value = shown;
        if (shown !== null) this.sfx('countdown-tick');
      }
      return;
    }
    if (phase !== 'playing') return;
    m.tick();
    if (this.match !== m || this.phase.value !== 'playing') return;
    const s = m.snapshot();
    this.clocks.value = { ...s.clocks };
    const me = this.myColor.value;
    const mine = s.clocks[me];
    if (s.running === me && mine > 0 && mine < LOW_TIME_MS) {
      const sec = Math.ceil(mine / 1000);
      if (sec !== this.lastLowSecond) {
        this.lastLowSecond = sec;
        this.sfx('tick-low');
      }
    } else {
      this.lastLowSecond = null;
    }
  }

  private startPlay(): void {
    const m = this.match;
    if (!m) return;
    this.playStartedAt = this.now();
    this.phase.value = 'playing';
    this.countdown.value = 0;
    this.sfx('countdown-go');
    this.later(700, () => {
      if (this.countdown.value === 0) this.countdown.value = null;
    });
    m.start();
    if (this.match !== m) return;
    const s = m.snapshot();
    this.setSnap(s);
    if (s.phase === 'playing') {
      this.refreshInteraction(s);
      this.maybeBotMove(s);
    }
  }

  // ── Jugadas ───────────────────────────────────────────────────────────────

  private onMoveIntent(from: Square, to: Square, premove: boolean): void {
    const m = this.match;
    if (!m || this.phase.value !== 'playing' || this.promotion.value) return;
    const me = this.myColor.value;
    if (premove) {
      const current = m.snapshot().premove[me];
      m.setPremove(me, sameMove(current, from, to) ? null : { from, to });
      return;
    }
    this.playLocal(from, to);
  }

  private cancelPremove(): void {
    const m = this.match;
    if (!m || this.phase.value !== 'playing') return;
    m.setPremove(this.myColor.value, null);
  }

  /** Jugada del jugador local. Si es coronación sin pieza, abre el selector. */
  private playLocal(from: Square, to: Square, promotion?: PromotionPiece): boolean {
    const m = this.match;
    if (!m) return false;
    if (!promotion && m.needsPromotion(from, to)) {
      this.promotion.value = { from, to };
      this.stage.setInteraction(NO_INTERACTION);
      this.sfx('ui-open');
      return true;
    }
    const move: MoveInput = promotion ? { from, to, promotion } : { from, to };
    const record = m.play(this.myColor.value, move);
    if (!record) {
      this.sfx('illegal');
      this.stage.clearSelection();
      return false;
    }
    return true;
  }

  private onMove(record: MoveRecord, fenBefore: string, byPremove: boolean, snap: MatchSnapshot): void {
    const me = this.myColor.value;
    const mine = record.color === me;
    const prior = snap.history.filter((r) => r.ply < record.ply);
    const tactics = detectTactics({ fenBefore, move: record, history: prior, result: snap.phase === 'over' ? snap.result : null });

    // Online: mi jugada sale ya (también la de un premove), con mi reloj tras jugarla.
    if (mine && this.session) this.session.sendMove({ from: record.from, to: record.to, promotion: record.promotion }, record.ply, snap.clocks[me]);

    void this.stage.playMove(record, tactics).catch(() => undefined);
    this.stage.setHighlights({ lastMove: { from: record.from, to: record.to }, check: snap.checkSquare });

    if (mine) {
      const mineTactics = tactics.filter((t) => t.by === me).map((t) => t.id);
      if (mineTactics.length > 0) {
        this.allTactics.push(...mineTactics);
        const unique = [...this.myTactics.value];
        for (const id of mineTactics) if (!unique.includes(id)) unique.push(id);
        this.myTactics.value = unique;
      }
    }
    this.setSnap(snap);

    // El bot se pica (o se ríe) con las damas.
    if (this.bot && record.captured === 'q') {
      if (mine) this.botEmote('uy', 0.6);
      else this.botEmote('risa', 0.7);
    }

    this.events.emit('move', { record, mine, byPremove });
    if (snap.phase === 'playing') {
      this.refreshInteraction(snap);
      this.maybeBotMove(snap);
    }
  }

  private onPremove(color: Color, move: MoveInput | null, reason: 'set' | 'cleared' | 'played' | 'illegal'): void {
    if (color !== this.myColor.value) return;
    if (reason === 'set' && move) {
      this.stage.setHighlights({ premove: { from: move.from, to: move.to } });
    } else {
      this.stage.setHighlights({ premove: null });
      if (reason === 'played') this.sfx('premove-fire');
    }
    const m = this.match;
    if (m) this.snapshot.value = m.snapshot();
  }

  private refreshInteraction(snap?: MatchSnapshot): void {
    const m = this.match;
    if (!m || this.phase.value !== 'playing' || this.promotion.value) {
      this.stage.setInteraction(NO_INTERACTION);
      return;
    }
    const s = snap ?? m.snapshot();
    if (s.phase !== 'playing') {
      this.stage.setInteraction(NO_INTERACTION);
      return;
    }
    const me = this.myColor.value;
    const myTurn = s.turn === me;
    this.stage.setInteraction({
      color: myTurn ? me : null,
      legalMovesFrom: (sq) => (this.match === m ? m.legalMovesFrom(sq) : []),
      premoveFor: myTurn ? null : me,
    });
  }

  // ── Bot ───────────────────────────────────────────────────────────────────

  private maybeBotMove(snap: MatchSnapshot): void {
    const bot = this.bot;
    const m = this.match;
    if (!bot || !m || this.botLevel === null || snap.phase !== 'playing') return;
    const botColor = opposite(this.myColor.value);
    if (snap.turn !== botColor) return;
    const token = ++this.botToken;
    const req: BotRequest = {
      moves: snap.history.map((r) => r.uci),
      level: this.botLevel,
      clockMs: Math.max(0, snap.clocks[botColor]),
      incMs: this.params.timeControl.incMs,
      oppClockMs: Math.max(0, snap.clocks[this.myColor.value]),
      pace: this.params.timeControl.pace,
    };
    if (this.customFen) req.startFen = this.startFen;
    const stillValid = (): boolean => token === this.botToken && this.match === m && !this.destroyed;
    bot.think(req).then(
      (res) => {
        if (!stillValid()) return;
        if (!m.play(botColor, res.move)) this.botFallback(m, botColor);
      },
      (err: unknown) => {
        if (abortLike(err) || !stillValid()) return;
        console.error('[game] el bot falló; juega una jugada de emergencia', err);
        this.botFallback(m, botColor);
      },
    );
  }

  /** Avisos de carga del bot (Stockfish). Diferidos: la pantalla se suscribe tras crear el controlador. */
  private onBotStatus(status: BotLoadStatus): void {
    const previous = this.botStatus.peek();
    this.botStatus.value = status;
    const texts = botStatusTexts(this.botLevel ?? 5);
    if (status === 'loading') {
      this.later(BOT_LOADING_NOTICE_MS, () => {
        if (this.botStatus.peek() !== 'loading') return;
        this.loadingNoticeShown = true;
        this.notice(texts.loading, 'info');
      });
    } else if (status === 'ready') {
      if (previous === 'loading' && this.loadingNoticeShown) this.later(0, () => this.notice(texts.ready, 'good'));
    } else if (previous !== 'fallback') {
      this.later(0, () => this.notice(texts.fallback, 'bad'));
    }
  }

  /** Si el motor no da una jugada válida, el bot no se queda colgado: juega una legal cualquiera. */
  private botFallback(m: Match, botColor: Color): void {
    const s = m.snapshot();
    if (s.phase !== 'playing' || s.turn !== botColor) return;
    try {
      const legal = new Rules(s.fen).legalMoves();
      if (legal.length === 0) return;
      m.play(botColor, legal[Math.floor(this.random() * legal.length) % legal.length]);
    } catch (err) {
      console.error('[game] sin jugada de emergencia', err);
    }
  }

  private botEmote(id: EmoteId, chance: number, delayMs = 700): void {
    if (!this.bot || this.quiet) return;
    if (this.store.get().settings.emotesMuted) return;
    const t = this.now();
    if (t - this.lastBotEmoteAt < BOT_EMOTE_GAP_MS) return;
    if (this.random() > chance) return;
    this.lastBotEmoteAt = t;
    this.later(delayMs, () => this.showOppEmote(id));
  }

  private showOppEmote(id: EmoteId): void {
    if (this.store.get().settings.emotesMuted) return;
    this.oppEmote.value = { id, key: ++this.emoteSeq };
    this.sfx(`emote-${id}` as SfxId);
  }

  // ── Tablas, frenesí y final ───────────────────────────────────────────────

  private onDrawOffer(by: Color | null): void {
    const me = this.myColor.value;
    if (by === null) this.drawState.value = 'none';
    else if (by === me) this.drawState.value = 'sent';
    else {
      this.drawState.value = 'received';
      this.sfx('draw-offer');
    }
    const m = this.match;
    if (m) this.snapshot.value = m.snapshot();
  }

  private onFrenzy(color: Color): void {
    this.frenzy.value = { ...this.frenzy.value, [color]: true };
    if (this.moodFrenzy) return;
    this.moodFrenzy = true;
    this.mood('frenzy');
    this.sfx('frenzy-start');
  }

  private onEnd(result: GameResult, snap: MatchSnapshot): void {
    if (this.applied) return;
    this.applied = true;
    this.botToken++;
    this.bot?.cancel();
    const me = this.myColor.value;
    const outcome = outcomeFor(result, me);

    if (this.session && this.remoteDepth === 0) this.session.declareResult(result);

    batch(() => {
      this.phase.value = 'over';
      this.result.value = { ...result };
      this.promotion.value = null;
      this.drawState.value = 'none';
      this.countdown.value = null;
      this.setSnap(snap);
    });
    this.stage.setInteraction(NO_INTERACTION);
    this.stage.setHighlights({ premove: null, check: snap.checkSquare });
    // Si la partida no acabó con una jugada (que ya trae su propia coreografía), la arena lo escenifica.
    if (END_WITHOUT_MOVE.has(result.reason)) {
      try {
        this.stage.playResult?.(outcome, result.winner ?? undefined);
      } catch (err) {
        console.error('[game] la arena no pudo escenificar el final', err);
      }
    }

    let rewards: MatchRewards | null = null;
    try {
      rewards = this.store.applyMatch({
        mode: this.mode,
        botLevel: this.botLevel ?? undefined,
        opponent: { ...this.opponent.value },
        outcome,
        reason: result.reason,
        tactics: [...this.allTactics],
        plies: snap.ply,
        durationMs: this.playStartedAt === null ? 0 : Math.max(0, this.now() - this.playStartedAt),
        timeControl: this.params.timeControl.id,
        // Si Stockfish no cargó, el nivel 5–10 lo jugó el plan B (motor propio): el Elo se calcula contra ese.
        botEloLevel:
          this.botLevel !== null && this.botStatus.value === 'fallback' ? (botFallbackLevel(this.botLevel) ?? undefined) : undefined,
        // Para poder analizarla luego desde el historial del perfil.
        moves: snap.history.map((r) => r.uci),
        color: this.myColor.value,
        startFen: this.customFen ? this.startFen : undefined,
      });
    } catch (err) {
      console.error('[game] no se pudo guardar el resultado', err);
    }
    this.rewards.value = rewards;
    this.me.value = this.store.playerInfo();
    // El rival se entera de tus trofeos y Elo nuevos (para la revancha). Cada lado aplica SU
    // resultado una sola vez por partida (`applied`), así que esto no cuenta nada dos veces.
    if (rewards && !this.destroyed) {
      try {
        this.session?.updateMe(this.me.value);
      } catch (err) {
        console.error('[game] no se pudo avisar al rival del perfil nuevo', err);
      }
    }

    if (!this.quiet) {
      if (result.reason === 'timeout' || result.reason === 'timeout-insufficient') this.sfx('flag');
      // Tras un mate, la arena ya suena: el veredicto entra un poco después.
      const verdictDelay = result.reason === 'checkmate' ? 900 : 300;
      this.sfx(outcome === 'win' ? 'victory' : outcome === 'loss' ? 'defeat' : 'draw', verdictDelay);
      this.mood(outcome === 'win' ? 'victory' : outcome === 'loss' ? 'defeat' : 'menu');
      if (rewards) {
        if (rewards.trophiesDelta > 0) this.sfx('trophy-gain', 1_700);
        else if (rewards.trophiesDelta < 0) this.sfx('trophy-loss', 1_700);
        if (rewards.promoted) this.sfx('league-up', 2_300);
        if (rewards.unlocked.length > 0) this.sfx('unlock', 2_800);
      }
      if (this.bot) {
        const botColor = opposite(me);
        if (result.reason === 'checkmate' && result.winner === botColor) this.botEmote('corona', 0.9, 1_100);
        else if (result.reason === 'checkmate' && result.winner === me) this.botEmote('gg', 0.85, 1_100);
        else if (result.reason === 'timeout' && result.winner === me) this.botEmote('llanto', 0.7, 900);
        else if (result.reason === 'timeout' && result.winner === botColor) this.botEmote('zzz', 0.7, 900);
      }
    }
    this.events.emit('end', { result: { ...result }, outcome, rewards });
  }

  // ── Red ───────────────────────────────────────────────────────────────────

  private bindSession(session: NetSession): void {
    const ev = session.events;
    session.setStateProvider(() => {
      const s = this.match?.snapshot();
      if (!s) return { gameId: this.params.gameId, moves: [], clocks: { w: 0, b: 0 }, running: null, result: null };
      return {
        gameId: this.params.gameId,
        moves: s.history.map((r) => r.uci),
        clocks: { w: s.clocks.w, b: s.clocks.b },
        running: s.running,
        result: s.result ? { ...s.result } : null,
      };
    });
    this.net.value = { status: session.status, latencyMs: session.latencyMs, reconnectUntil: null };
    this.off.push(
      ev.on('move', ({ move, ply, clockMs }) => this.onRemoteMove(move, ply, clockMs)),
      ev.on('resign', () => this.remote(() => this.match?.resign(opposite(this.myColor.value)))),
      ev.on('drawOffer', () => {
        if (this.phase.value === 'playing') this.match?.offerDraw(opposite(this.myColor.value));
      }),
      ev.on('drawAnswer', ({ accepted }) => {
        const m = this.match;
        if (!m) return;
        if (accepted) {
          this.remote(() => m.endWith({ winner: null, reason: 'agreement' }));
        } else {
          m.declineDraw(opposite(this.myColor.value));
          this.drawState.value = 'none';
          if (this.phase.value === 'playing') this.notice('Tu rival dice que no: ¡a seguir peleando!', 'info');
        }
      }),
      ev.on('gameOver', ({ result }) => this.remote(() => this.match?.endWith(result))),
      ev.on('emote', ({ id }) => this.showOppEmote(id)),
      ev.on('rematchOffer', () => {
        if (this.phase.value !== 'over') return;
        if (this.rematch.value !== 'sent') this.rematch.value = 'received';
      }),
      ev.on('rematchDeclined', () => {
        if (this.phase.value === 'over') this.rematch.value = 'declined';
      }),
      ev.on('start', (info) => {
        if (info.gameId === this.params.gameId) return;
        this.beginGame(this.onlineParams(info, this.now()));
      }),
      ev.on('status', ({ status }) => this.onNetStatus(status)),
      ev.on('latency', ({ rttMs }) => {
        this.net.value = { ...this.net.value, latencyMs: rttMs };
      }),
      ev.on('opponent', ({ info }) => {
        if (info) return;
        this.sfx('opponent-left');
        if (this.applied) {
          this.rematch.value = 'gone';
          this.notice('Tu rival salió de la sala.', 'info');
        } else {
          this.opponentGone();
        }
      }),
      ev.on('error', ({ code, message }) => {
        if (this.destroyed) return;
        if (!this.applied && code === 'lost') {
          this.opponentGone();
        } else if (this.applied) {
          this.rematch.value = 'gone';
        }
        this.notice(message, 'bad');
      }),
      ev.on('resync', (state) => this.onResync(state.moves, state.clocks, state.result)),
    );
  }

  /** Aplica un final que viene de la red sin declararlo de vuelta. */
  private remote(fn: () => void): void {
    this.remoteDepth++;
    try {
      fn();
    } finally {
      this.remoteDepth--;
    }
  }

  private onRemoteMove(move: MoveInput, ply: number, clockMs: number): void {
    const m = this.match;
    if (!m || this.destroyed) return;
    const s = m.snapshot();
    if (s.phase !== 'playing') return;
    const opp = opposite(this.myColor.value);
    if (ply !== s.ply + 1 || s.turn !== opp) {
      console.warn('[game] jugada remota descuadrada: se pide resincronizar', ply, s.ply);
      this.session?.checkConnection();
      return;
    }
    const record = m.play(opp, move, { reportedClockMs: clockMs });
    if (!record && m.snapshot().phase === 'playing') {
      console.warn('[game] jugada remota ilegal: se pide resincronizar', move);
      this.session?.checkConnection();
    }
  }

  private onNetStatus(status: NetStatus): void {
    const prev = this.net.value;
    const reconnectUntil =
      status === 'reconnecting' ? (prev.reconnectUntil ?? this.now() + NET_TIMING.reconnectWindowMs) : null;
    this.net.value = { ...prev, status, reconnectUntil };
    if (status === 'connected' && prev.status === 'reconnecting') {
      this.sfx('reconnected');
      this.notice('¡Conexión recuperada!', 'good');
    }
    if (status === 'closed' && !this.destroyed && !this.applied) this.opponentGone();
  }

  /** El rival no vuelve: ganas por abandono. */
  private opponentGone(): void {
    const m = this.match;
    if (!m || this.applied || this.destroyed) return;
    m.abandon(opposite(this.myColor.value));
  }

  /**
   * El estado acordado tras reconectar no es el mío: lo adopto entero, pero solo si sus jugadas son
   * legales. Si no lo son, algo huele mal: se trata como abandono del rival.
   */
  private onResync(moves: string[], clocks: Record<Color, number>, result: GameResult | null): void {
    const old = this.match;
    if (!old || this.applied || this.destroyed) return;
    try {
      Rules.fromMoves(moves, this.startFen);
    } catch (err) {
      console.warn('[game] resincronización con jugadas ilegales: abandono del rival', err);
      this.opponentGone();
      return;
    }
    const opp = opposite(this.myColor.value);
    const fresh = new Match({
      timeControl: this.params.timeControl,
      now: this.now,
      startFen: this.startFen,
      flagGraceMs: { [opp]: REMOTE_FLAG_GRACE_MS },
    });
    fresh.start();
    for (const uci of moves) {
      const move = uciToMove(uci);
      const turn = fresh.snapshot().turn;
      if (!move || !fresh.play(turn, move, { reportedClockMs: this.params.timeControl.baseMs })) break;
    }
    fresh.setClock('w', clocks.w);
    fresh.setClock('b', clocks.b);

    this.botToken++;
    this.detachMatch();
    old.dispose();
    this.match = fresh;
    this.attachMatch(fresh);
    if (this.phase.value === 'intro') {
      this.phase.value = 'playing';
      this.countdown.value = null;
      this.playStartedAt ??= this.now();
    }
    const s = fresh.snapshot();
    this.setSnap(s);
    this.frenzy.value = { w: s.clocks.w < 20_000, b: s.clocks.b < 20_000 };
    this.stage.setPositionFromFen(s.fen);
    this.stage.setHighlights({
      lastMove: s.lastMove ? { from: s.lastMove.from, to: s.lastMove.to } : null,
      check: s.checkSquare,
      premove: null,
    });
    this.stage.clearSelection();
    this.promotion.value = null;

    if (s.result) {
      this.remote(() => this.onEnd(s.result as GameResult, s));
    } else if (result) {
      this.remote(() => fresh.endWith(result));
    } else {
      this.refreshInteraction(s);
    }
  }

  // ── Utilidades ────────────────────────────────────────────────────────────

  private sfx(id: SfxId, delayMs?: number): void {
    if (this.quiet) return;
    try {
      this.audio.play(id, delayMs ? { delayMs } : undefined);
    } catch (err) {
      console.error('[game] audio.play falló', err);
    }
  }

  private mood(m: MusicMood): void {
    try {
      this.audio.setMood(m);
    } catch (err) {
      console.error('[game] audio.setMood falló', err);
    }
  }

  private notice(text: string, tone: NoticeTone): void {
    if (!this.quiet && !this.destroyed) this.events.emit('notice', { text, tone });
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(t);
  }
}
