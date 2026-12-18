// Controlador de un ejercicio: une la sesión (src/practice), la arena (src/stage), el audio y el
// progreso guardado. La lógica de reglas y puntuación vive en src/practice; aquí solo hay ritmo y estado de UI.
import { signal } from '@preact/signals';
import {
  PuzzleSession,
  ReviewMixer,
  targetRating,
  type PracticeMode,
  type PlayedMove,
  type Puzzle,
  type PuzzleBank,
  type PuzzleThemeId,
  type PracticeStore,
  type RecordResult,
  type SessionOutcome,
} from '../../../practice';
import { Emitter } from '../../../shared/emitter';
import type { AudioPort } from '../../../shared/sfx';
import type { TacticEvent } from '../../../shared/tactics';
import { uciToMove, type Color, type MoveInput, type MoveRecord, type PromotionPiece, type Square } from '../../../shared/types';
import type { Highlights, InteractionConfig, StageEvents } from '../../../stage';
import { detectTactics } from '../../../tactics';

/** Lo que el controlador usa de la arena (`Stage` lo cumple). */
export interface PracticeStagePort {
  readonly events: Pick<Emitter<StageEvents>, 'on'>;
  setPositionFromFen(fen: string): void;
  setOrientation(color: Color): void;
  setInteraction(cfg: InteractionConfig): void;
  setHighlights(h: Highlights): void;
  clearSelection(): void;
  playMove(record: MoveRecord, tactics?: TacticEvent[]): Promise<void>;
}

export type PracticeStatus = 'loading' | 'opening' | 'turn' | 'reply' | 'solution' | 'done' | 'empty' | 'error';

export type Feedback = { text: string; tone: 'info' | 'good' | 'bad' } | null;

export interface PracticeResultView {
  outcome: SessionOutcome;
  /** Se sirvió como repaso (de la cola): no puntúa. Solo se enseña tras resolverlo. */
  review: boolean;
  /** Resultado de puntuar (null si el veredicto no se llegó a registrar, no debería pasar). */
  record: RecordResult | null;
  puzzle: Puzzle;
}

export interface PracticeControllerEvents {
  /** Jugada del jugador acertada o fallada (para vibración y sacudida). */
  attempt: { ok: boolean };
  done: { outcome: SessionOutcome };
  [key: string]: unknown;
}

const NO_INTERACTION: InteractionConfig = { color: null, legalMovesFrom: () => [], premoveFor: null };
const RECENT_MAX = 60;

export interface PracticeControllerOptions {
  stage: PracticeStagePort;
  audio: AudioPort;
  bank: PuzzleBank;
  store: PracticeStore;
  theme: PuzzleThemeId | null;
  /** 'mixed': al azar con 1 repaso de cada 4; 'reviews': solo repasos vencidos; 'new': por tema. */
  mode: PracticeMode;
  reducedMotion: () => boolean;
}

export class PracticeController {
  readonly status = signal<PracticeStatus>('loading');
  readonly puzzle = signal<Puzzle | null>(null);
  readonly myColor = signal<Color>('w');
  readonly feedback = signal<Feedback>(null);
  readonly hint = signal<{ from: Square; to?: Square } | null>(null);
  readonly promotion = signal<{ from: Square; to: Square } | null>(null);
  readonly result = signal<PracticeResultView | null>(null);
  /** Jugadas del ejercicio en curso (para la lista de jugadas). */
  readonly moves = signal<MoveRecord[]>([]);
  /** Ejercicios empezados en esta visita. */
  readonly served = signal(0);
  /** Se repiten ejercicios porque ya no quedan nuevos (del tema). */
  readonly repeating = signal(false);
  /** El ejercicio en curso es un repaso (no se enseña hasta resolverlo, para no dar pistas). */
  readonly isReview = signal(false);
  readonly events = new Emitter<PracticeControllerEvents>();

  private readonly opts: PracticeControllerOptions;
  private session: PuzzleSession | null = null;
  private record: RecordResult | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private token = 0;
  private readonly recent: number[] = [];
  private destroyed = false;
  private readonly off: Array<() => void>;
  private readonly mixer: ReviewMixer;

  constructor(opts: PracticeControllerOptions) {
    this.opts = opts;
    this.mixer = new ReviewMixer(opts.mode);
    this.off = [opts.stage.events.on('moveIntent', ({ from, to }) => this.onIntent(from, to))];
  }

  destroy(): void {
    this.destroyed = true;
    this.token++;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const f of this.off) f();
  }

  // ── Flujo ────────────────────────────────────────────────────────────────

  /** Carga el siguiente ejercicio. */
  async next(): Promise<void> {
    const token = ++this.token;
    this.clearTimers();
    this.session = null;
    this.record = null;
    this.status.value = 'loading';
    this.feedback.value = null;
    this.hint.value = null;
    this.promotion.value = null;
    this.result.value = null;
    this.moves.value = [];
    const { store, bank, stage } = this.opts;
    stage.setInteraction(NO_INTERACTION);
    const target = targetRating(store.get().rating, store.get().difficulty);
    let picked: { puzzle: Puzzle; repeat: boolean; review: boolean } | null = null;
    try {
      // Repasos: el mezclador decide si toca uno (y nunca el que acabas de ver).
      for (let guard = 0; guard < 20 && !picked; guard++) {
        const src = this.mixer.next(store.nextDueReview(new Set(this.recent.slice(-1))));
        if (src.kind === 'done') break;
        if (src.kind === 'new') {
          const p = await bank.pick({
            target,
            theme: this.opts.theme,
            isPlayed: (gi) => store.isPlayed(gi),
            exclude: new Set(this.recent),
          });
          picked = p ? { ...p, review: false } : null;
          break;
        }
        const puzzle = await bank.byGlobalIndex(src.gi);
        if (puzzle) picked = { puzzle, repeat: false, review: true };
        // Ya no existe en la base (datos nuevos): fuera de la cola.
        else store.dropReview(src.gi);
      }
    } catch (err) {
      if (token !== this.token) return;
      console.error('[practice] no se pudieron cargar los ejercicios', err);
      this.status.value = 'error';
      return;
    }
    if (token !== this.token || this.destroyed) return;
    if (!picked) {
      this.status.value = 'empty';
      return;
    }
    const puzzle = picked.puzzle;
    const review = picked.review;
    this.repeating.value = picked.repeat;
    this.isReview.value = review;
    let session: PuzzleSession;
    try {
      session = new PuzzleSession(puzzle, { onVerdict: (win) => this.onVerdict(puzzle, win, review) });
    } catch (err) {
      console.error('[practice] ejercicio no válido', puzzle.id, err);
      if (review) this.opts.store.dropReview(puzzle.gi);
      this.recent.push(puzzle.gi);
      void this.next();
      return;
    }
    this.session = session;
    this.recent.push(puzzle.gi);
    if (this.recent.length > RECENT_MAX) this.recent.shift();
    this.puzzle.value = puzzle;
    this.myColor.value = session.playerColor;
    this.served.value++;
    stage.setOrientation(session.playerColor);
    stage.setPositionFromFen(puzzle.fen);
    stage.setHighlights({ lastMove: null, check: null, premove: null });
    stage.clearSelection();
    this.status.value = 'opening';
    // Vecinos del nuevo rating en segundo plano: el siguiente sale al instante.
    bank.prefetch(target);
    this.later(this.reduced ? 350 : 750, () => {
      if (this.session !== session) return;
      this.animate(session.start());
      this.toTurn();
    });
  }

  /** Jugada en UCI (gancho de pruebas). */
  tryUci(uci: string): string {
    const m = uciToMove(uci);
    if (!m) return 'invalid';
    return this.submit(m);
  }

  choosePromotion(p: PromotionPiece | null): void {
    const pending = this.promotion.value;
    this.promotion.value = null;
    if (!pending || !p) {
      this.opts.stage.clearSelection();
      this.refreshInteraction();
      return;
    }
    this.submit({ from: pending.from, to: pending.to, promotion: p });
  }

  /** Pista: 1.ª vez la pieza, 2.ª la jugada. */
  askHint(): void {
    const s = this.session;
    if (!s || this.status.value !== 'turn') return;
    const h = s.hint();
    if (!h) return;
    this.hint.value = h.level === 1 ? { from: h.from } : { from: h.move.from, to: h.move.to };
    this.feedback.value = { text: h.level === 1 ? 'Mueve la pieza marcada' : 'Esta es la jugada', tone: 'info' };
    this.opts.audio.play('sparkle');
  }

  /** Muestra la solución jugada a jugada. */
  showSolution(): void {
    const s = this.session;
    if (!s || (this.status.value !== 'turn' && this.status.value !== 'opening')) return;
    this.clearTimers();
    this.promotion.value = null;
    this.hint.value = null;
    this.opts.stage.clearSelection();
    this.opts.stage.setInteraction(NO_INTERACTION);
    s.reveal();
    this.status.value = 'solution';
    this.feedback.value = { text: 'Mira la solución…', tone: 'info' };
    this.stepSolution(s, 250);
  }

  /** Jugadas legales del jugador ahora (gancho de pruebas). */
  legalUcis(): string[] {
    const s = this.session;
    if (!s || this.status.value !== 'turn') return [];
    const out: string[] = [];
    for (const f of 'abcdefgh') for (const r of '12345678') for (const m of s.legalMovesFrom(`${f}${r}` as Square)) out.push(m.from + m.to + (m.promotion ?? ''));
    return out;
  }

  /** Estado para el gancho de pruebas. */
  debug(): Record<string, unknown> {
    const s = this.session;
    const p = this.puzzle.value;
    return {
      status: this.status.value,
      puzzleId: p?.id ?? null,
      gi: p?.gi ?? null,
      puzzleRating: p?.rating ?? null,
      themes: p?.themes ?? [],
      fen: s?.fen() ?? null,
      me: this.myColor.value,
      step: s?.step ?? 0,
      mistakes: s?.mistakes ?? 0,
      rating: this.opts.store.get().rating,
      review: this.isReview.value,
      mode: this.opts.mode,
      dueReviews: this.opts.store.dueReviewCount(),
      result: this.result.value ? { outcome: this.result.value.outcome, record: this.result.value.record } : null,
    };
  }

  // ── Interno ──────────────────────────────────────────────────────────────

  private get reduced(): boolean {
    return this.opts.reducedMotion();
  }

  private onIntent(from: Square, to: Square): void {
    if (this.status.value !== 'turn' || this.promotion.value) return;
    this.submit({ from, to });
  }

  private submit(move: MoveInput): string {
    const s = this.session;
    if (!s || this.status.value !== 'turn') return 'ignored';
    const r = s.attempt(move);
    const { stage, audio } = this.opts;
    switch (r.kind) {
      case 'promotion':
        this.promotion.value = { from: move.from, to: move.to };
        stage.setInteraction(NO_INTERACTION);
        audio.play('ui-open');
        return r.kind;
      case 'illegal':
        audio.play('illegal');
        stage.clearSelection();
        return r.kind;
      case 'wrong':
        audio.play('ui-error');
        stage.clearSelection();
        this.feedback.value = { text: 'Esa no es. Inténtalo de nuevo', tone: 'bad' };
        this.events.emit('attempt', { ok: false });
        return r.kind;
      case 'ignored':
        return r.kind;
      case 'correct':
        this.hint.value = null;
        this.animate(r.played);
        this.events.emit('attempt', { ok: true });
        if (r.done) {
          this.finish(s);
        } else {
          this.status.value = 'reply';
          this.feedback.value = { text: '¡Bien! Sigue…', tone: 'good' };
          stage.setInteraction(NO_INTERACTION);
          this.later(this.reduced ? 400 : 750, () => {
            if (this.session !== s) return;
            const reply = s.advance();
            if (reply) this.animate(reply);
            if (s.phase === 'done') this.finish(s);
            else this.toTurn();
          });
        }
        return r.kind;
    }
  }

  private toTurn(): void {
    const s = this.session;
    if (!s) return;
    this.status.value = 'turn';
    if (!this.feedback.value || this.feedback.value.tone !== 'good') this.feedback.value = { text: 'Encuentra la mejor jugada', tone: 'info' };
    this.refreshInteraction();
  }

  private refreshInteraction(): void {
    const s = this.session;
    if (!s || this.status.value !== 'turn') {
      this.opts.stage.setInteraction(NO_INTERACTION);
      return;
    }
    this.opts.stage.setInteraction({
      color: s.playerColor,
      legalMovesFrom: (sq) => (this.session === s ? s.legalMovesFrom(sq) : []),
      premoveFor: null,
    });
  }

  private stepSolution(s: PuzzleSession, delay: number): void {
    this.later(delay, () => {
      if (this.session !== s) return;
      const played = s.advance();
      if (played) this.animate(played);
      if (s.phase === 'done') this.finish(s);
      else this.stepSolution(s, this.reduced ? 600 : 1000);
    });
  }

  private animate(p: PlayedMove): void {
    // Solo se celebran las jugadas del jugador: un cartel sobre la jugada del rival («¡Regalo!»…)
    // destriparía el ejercicio.
    const mine = p.record.color === this.myColor.value;
    const tactics = mine ? detectTactics({ fenBefore: p.fenBefore, move: p.record, history: p.history, result: p.result }) : [];
    const { stage } = this.opts;
    this.moves.value = [...this.moves.value, p.record];
    void stage.playMove(p.record, tactics).catch(() => undefined);
    stage.setHighlights({ lastMove: { from: p.record.from, to: p.record.to }, check: p.record.isCheck ? this.kingSquare(p.record) : null });
  }

  /** Casilla del rey en jaque tras una jugada (del FEN resultante). */
  private kingSquare(r: MoveRecord): Square | null {
    const king = r.color === 'w' ? 'k' : 'K';
    const rows = r.fenAfter.split(' ')[0].split('/');
    for (let i = 0; i < 8; i++) {
      let file = 0;
      for (const ch of rows[i] ?? '') {
        if (ch >= '1' && ch <= '8') file += Number(ch);
        else {
          if (ch === king) return `${'abcdefgh'[file]}${8 - i}` as Square;
          file++;
        }
      }
    }
    return null;
  }

  private onVerdict(puzzle: Puzzle, win: boolean, review: boolean): void {
    this.record = this.opts.store.record({ gi: puzzle.gi, puzzleRating: puzzle.rating, themes: puzzle.themes, win, review });
  }

  private finish(s: PuzzleSession): void {
    const outcome = s.outcome ?? 'solved';
    this.status.value = 'done';
    this.hint.value = null;
    this.promotion.value = null;
    this.opts.stage.setInteraction(NO_INTERACTION);
    this.feedback.value =
      outcome === 'clean'
        ? { text: '¡Resuelto a la primera!', tone: 'good' }
        : outcome === 'solved'
          ? { text: 'Resuelto (con ayuda o fallos)', tone: 'info' }
          : { text: 'Esta era la solución', tone: 'bad' };
    this.result.value = { outcome, review: this.isReview.value, record: this.record, puzzle: s.puzzle };
    this.opts.audio.play(outcome === 'clean' ? 'trophy-gain' : outcome === 'solved' ? 'ui-confirm' : 'trophy-loss', { delayMs: 350 });
    this.events.emit('done', { outcome });
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(t);
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
