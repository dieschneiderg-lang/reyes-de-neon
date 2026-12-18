// Análisis de partida con Stockfish: tablero clásico grande, barra y gráfica de evaluación, jugadas con
// su clasificación, precisión por bando, «Siguiente error», «Reintentar» (encuentra tú la jugada) y
// «Explorar» (mueve libremente con evaluación en vivo). Un solo Analyzer por pantalla; se cierra al salir.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Analyzer,
  EngineError,
  formatScore,
  MOVE_CLASS_LABEL,
  winPercentFor,
  type GameAnalysis,
  type MovePort,
  type PlyAnalysis,
  type PositionLine,
  type PositionWatch,
  type Score,
} from '../../../analysis';
import { Rules } from '../../../core';
import { Stage, type BoardArrow } from '../../../stage';
import { opposite, uciToMove, type Color, type MoveInput, type MoveRecord, type PromotionPiece, type Square } from '../../../shared/types';
import { Button, TopBar } from '../../components';
import type { ReviewSetup } from '../../nav';
import { audio, classicPalette, equippedTheme, haptic, reducedMotion, toast } from '../../services';
import { PromotionPicker } from '../match/overlays';
import { repertoireNoteForGame } from '../training/state';
import { EvalGraph } from './graph';
import { evalBarWhite, MOVE_CLASS_SYMBOL, moveLabel, nextMistake, replayGame, retryVerdict, scoreAt, MISTAKE_CLASSES } from './logic';
import './review.css';

/** Reglas para el análisis (SAN y FEN de cada jugada), como en dev/analysis. */
const rules: MovePort = (fen, uci) => {
  const move = uciToMove(uci);
  if (!move) return null;
  try {
    const rec = new Rules(fen).play(move);
    return rec ? { san: rec.san, fen: rec.fenAfter } : null;
  } catch {
    return null;
  }
};

/** Tiempo de Stockfish por posición en el análisis de la partida. */
const MOVETIME_MS = 300;
/** Tiempo para juzgar un intento en «Reintentar» (más que el análisis: la comparación es más fina). */
const RETRY_EVAL_MS = 900;
/** Desplazamiento mínimo (px) para que un deslizamiento sobre el tablero cambie de jugada. */
const SWIPE_PX = 40;

type Status = 'running' | 'done' | 'failed' | 'cancelled';
type Mode = 'game' | 'explore' | 'retry';

interface RetryState {
  /** Media jugada que se reintenta (la posición es la de antes: fens[ply - 1]). */
  ply: number;
  phase: 'turn' | 'checking' | 'ok' | 'fail';
  attempt: MoveRecord | null;
  /** Lo que pierde el intento, en puntos de win% (cuando se juzgó con el motor). */
  loss: number | null;
}

interface ExploreState {
  /** Posición desde la que se empezó (medias jugadas de la partida). */
  from: number;
  rules: Rules;
  records: MoveRecord[];
}

interface ReviewHook {
  state(): {
    status: Status;
    progress: number;
    cursor: number;
    plies: number;
    mode: Mode;
    accuracy: { w: number | null; b: number | null } | null;
    classes: string[];
    liveLines: number;
    liveDepth: number;
    retry: string | null;
    /** Mejor jugada del motor para la jugada seleccionada (o la que se reintenta). */
    best: string | null;
    /** Posición del tablero ahora mismo y jugadas hechas en «Explorar». */
    fen: string;
    exploreMoves: number;
  };
  move(uci: string): boolean;
}

function hookEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    return false;
  }
}

const NO_INTERACTION = { color: null, legalMovesFrom: () => [] as MoveInput[], premoveFor: null };

function arrowOf(uci: string | null | undefined, tone: BoardArrow['tone']): BoardArrow | null {
  const m = uci ? uciToMove(uci) : null;
  return m ? { from: m.from, to: m.to, tone } : null;
}

function Eval(props: { score: Score | null; orientation: Color; pending: boolean }) {
  const white = evalBarWhite(props.score);
  // La parte blanca queda del lado de las blancas (abajo si miras con blancas).
  const flipped = props.orientation === 'b';
  const text = props.score ? formatScore(props.score) : props.pending ? '…' : '—';
  return (
    <div class={`review-evalbar${flipped ? ' is-flipped' : ''}`} data-testid="review-eval" data-score={text} role="meter" aria-label={`Evaluación ${text}`}>
      <div class="review-evalbar__white" style={{ transform: `scaleY(${white / 100})` }} />
      <span class={`review-evalbar__text ${white >= 50 ? 'is-white' : 'is-black'}`}>{text}</span>
    </div>
  );
}

export function ReviewScreen(props: { game: ReviewSetup }) {
  const game = useMemo(() => replayGame(props.game.moves, props.game.startFen), [props.game]);
  const total = game.records.length;
  const me = props.game.myColor;

  const boardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const analyzerRef = useRef<Analyzer | null>(null);
  const watchRef = useRef<PositionWatch | null>(null);

  const [cursor, setCursor] = useState(total);
  const [orientation, setOrientation] = useState<Color>(me);
  const [status, setStatus] = useState<Status>('running');
  const [progress, setProgress] = useState(0);
  const [plies, setPlies] = useState<PlyAnalysis[]>([]);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('game');
  const [retry, setRetry] = useState<RetryState | null>(null);
  const [explore, setExplore] = useState<ExploreState | null>(null);
  const [exploreSerial, setExploreSerial] = useState(0);
  /** Evaluación en vivo de «Explorar», con el FEN al que corresponde (lo de otra posición se ignora). */
  const [live, setLive] = useState<{ fen: string; lines: PositionLine[]; depth: number; terminal: string | null } | null>(null);
  const [runSerial, setRunSerial] = useState(0);
  /** Coronación pendiente en «Explorar» o «Reintentar»: falta elegir la pieza. */
  const [promo, setPromo] = useState<{ from: Square; to: Square; color: Color } | null>(null);

  // Referencias vivas para los manejadores del tablero (que se registran una vez).
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const retryRef = useRef(retry);
  retryRef.current = retry;
  const exploreRef = useRef(explore);
  exploreRef.current = explore;
  const pliesRef = useRef(plies);
  pliesRef.current = plies;

  // ── Tablero y analizador: nacen y mueren con la pantalla ──
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    let stage: Stage;
    try {
      stage = new Stage({
        container: el,
        orientation: me,
        audio,
        reducedMotion: reducedMotion.value,
        // El análisis SIEMPRE en clásico: es para entrenar, sin decorado.
        boardStyle: 'classic',
        classicPalette: classicPalette.value,
      });
    } catch (err) {
      console.error('[review] no se pudo crear el tablero', err);
      toast('Tu navegador no puede dibujar el tablero. Prueba con otro.', 'bad', 5000);
      return;
    }
    stageRef.current = stage;
    stage.setInteraction(NO_INTERACTION);
    const off = stage.events.on('moveIntent', ({ from, to }) => onBoardMove(from, to));
    const analyzer = new Analyzer({ rules });
    analyzerRef.current = analyzer;
    return () => {
      off();
      void watchRef.current?.stop();
      watchRef.current = null;
      analyzer.dispose();
      analyzerRef.current = null;
      stage.destroy();
      stageRef.current = null;
    };
  }, []);

  // ── Análisis de la partida entera (al entrar y al reintentar) ──
  useEffect(() => {
    const analyzer = analyzerRef.current;
    if (!analyzer || total === 0) {
      if (total === 0) setStatus('done');
      return;
    }
    let alive = true;
    setStatus('running');
    setProgress(0);
    setPlies([]);
    setFailure(null);
    const acc: PlyAnalysis[] = [];
    analyzer
      .analyzeGame(
        { moves: game.ucis, startFen: game.startFen },
        {
          movetimeMs: MOVETIME_MS,
          onProgress: (f) => alive && setProgress(f),
          onPly: (p) => {
            if (!alive) return;
            acc.push(p);
            setPlies([...acc]);
          },
        },
      )
      .then(
        (result) => {
          if (!alive) return;
          setAnalysis(result);
          setPlies(result.plies);
          setStatus('done');
          setProgress(1);
        },
        (err: unknown) => {
          if (!alive) return;
          if (err instanceof Error && err.name === 'AbortError') {
            setStatus('cancelled');
            return;
          }
          console.warn('[review] el análisis falló', err);
          setStatus('failed');
          setFailure(
            err instanceof EngineError && err.kind === 'load'
              ? 'No se pudo cargar Stockfish (¿sin conexión?). Puedes repasar la partida igualmente, sin evaluaciones.'
              : 'Stockfish se atascó analizando. Puedes repasar la partida o volver a intentarlo.',
          );
        },
      );
    return () => {
      alive = false;
    };
  }, [runSerial]);

  // ── Lo que muestra el tablero según el modo ──
  const selected: PlyAnalysis | null = cursor > 0 ? (plies[cursor - 1] ?? null) : null;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.setOrientation(orientation);
    if (mode === 'game') {
      const rec = game.records[cursor - 1];
      stage.setPositionFromFen(game.fens[cursor]);
      stage.setHighlights({ lastMove: rec ? { from: rec.from, to: rec.to } : null, check: checkSquare(game.fens[cursor]), premove: null });
      stage.setInteraction(NO_INTERACTION);
      const best = selected && selected.bestMove !== selected.uci ? arrowOf(selected.bestMove, 'best') : null;
      stage.setArrows(best ? [best] : []);
    } else if (mode === 'retry' && retry) {
      const fen = retry.attempt ? retry.attempt.fenAfter : game.fens[retry.ply - 1];
      stage.setPositionFromFen(fen);
      stage.setHighlights({ lastMove: retry.attempt ? { from: retry.attempt.from, to: retry.attempt.to } : null, check: checkSquare(fen), premove: null });
      const r = new Rules(game.fens[retry.ply - 1]);
      stage.setInteraction(
        retry.phase === 'turn' ? { color: r.turn(), legalMovesFrom: (sq: Square) => r.legalMovesFrom(sq), premoveFor: null } : NO_INTERACTION,
      );
      const p = plies[retry.ply - 1];
      const show = retry.phase === 'ok' || retry.phase === 'fail';
      stage.setArrows(show && p ? [arrowOf(p.bestMove, 'best')].filter((a): a is BoardArrow => a !== null) : []);
    } else if (mode === 'explore' && explore) {
      const r = explore.rules;
      const last = explore.records[explore.records.length - 1];
      stage.setPositionFromFen(r.fen());
      stage.setHighlights({ lastMove: last ? { from: last.from, to: last.to } : null, check: r.inCheck() ? r.kingSquare(r.turn()) : null, premove: null });
      stage.setInteraction({ color: 'both', legalMovesFrom: (sq: Square) => r.legalMovesFrom(sq), premoveFor: null });
      const arrows = (live && live.fen === r.fen() ? live.lines : [])
        .slice(0, 3)
        .map((l, i) => arrowOf(l.pv.uci[0], i === 0 ? 'best' : 'alt'))
        .filter((a): a is BoardArrow => a !== null);
      stage.setArrows(arrows.reverse());
    }
  }, [mode, cursor, orientation, retry, explore, exploreSerial, live, selected?.bestMove, plies.length]);

  // ── Evaluación en vivo en «Explorar» ──
  useEffect(() => {
    if (mode !== 'explore' || !explore) return;
    const analyzer = analyzerRef.current;
    if (!analyzer) return;
    setLive(null);
    const fen = explore.rules.fen();
    let active = true;
    const watch = analyzer.watchPosition(
      { startFen: fen },
      {
        multiPv: 3,
        maxDepth: 22,
        movetimeMs: 20_000,
        // La última actualización de una búsqueda parada puede llegar tarde: solo vale la de esta posición.
        onUpdate: (u) => active && setLive({ fen, lines: u.lines, depth: u.depth, terminal: u.terminal }),
      },
    );
    watchRef.current = watch;
    watch.done.catch((err: unknown) => {
      if (err instanceof Error && err.name !== 'AbortError') console.warn('[review] evaluación en vivo', err);
    });
    return () => {
      active = false;
      void watch.stop();
      if (watchRef.current === watch) watchRef.current = null;
    };
  }, [mode, exploreSerial]);

  // ── Movimientos en el tablero (Reintentar y Explorar) ──
  function onBoardMove(from: Square, to: Square, promotion?: PromotionPiece): void {
    const m = modeRef.current;
    if (m === 'explore') {
      const ex = exploreRef.current;
      if (!ex) return;
      // Coronar: se pregunta la pieza (no siempre es dama).
      if (!promotion && ex.rules.needsPromotion(from, to)) {
        setPromo({ from, to, color: ex.rules.turn() });
        return;
      }
      const rec = ex.rules.play({ from, to, promotion });
      if (!rec) return;
      haptic('move');
      ex.records.push(rec);
      setExploreSerial((n) => n + 1);
      return;
    }
    if (m === 'retry') {
      const rt = retryRef.current;
      const p = pliesRef.current[(rt?.ply ?? 0) - 1];
      if (!rt || rt.phase !== 'turn' || !p) return;
      const r = new Rules(game.fens[rt.ply - 1]);
      if (!promotion && r.needsPromotion(from, to)) {
        setPromo({ from, to, color: r.turn() });
        return;
      }
      const rec = r.play({ from, to, promotion });
      if (!rec) return;
      haptic('move');
      if (rec.uci === p.bestMove) {
        audio.play('ui-confirm');
        setRetry({ ...rt, phase: 'ok', attempt: rec, loss: 0 });
        return;
      }
      setRetry({ ...rt, phase: 'checking', attempt: rec, loss: null });
      void judgeAttempt(rt.ply, rec, p);
    }
  }

  /** Juzga un intento distinto del del motor: evaluación rápida de la posición resultante. */
  async function judgeAttempt(ply: number, rec: MoveRecord, p: PlyAnalysis): Promise<void> {
    const analyzer = analyzerRef.current;
    if (!analyzer) return;
    let final: Score | null = null;
    try {
      const watch = analyzer.watchPosition({ startFen: rec.fenAfter }, { multiPv: 1, movetimeMs: RETRY_EVAL_MS, onUpdate: () => undefined });
      const u = await watch.done;
      final = u?.lines[0]?.score ?? (u?.terminal === 'checkmate' ? { cp: rec.color === 'w' ? 30_000 : -30_000, mate: 0 } : u?.terminal === 'stalemate' ? { cp: 0, mate: null } : null);
    } catch (err) {
      console.warn('[review] no se pudo juzgar el intento', err);
    }
    const current = retryRef.current;
    if (!current || current.ply !== ply || current.attempt !== rec) return;
    if (!final) {
      setRetry({ ...current, phase: 'fail', loss: null });
      return;
    }
    const attemptWin = winPercentFor(final, rec.color);
    const loss = Math.max(0, p.winBefore - attemptWin);
    const ok = retryVerdict(p.winBefore, attemptWin, false);
    audio.play(ok ? 'ui-confirm' : 'ui-error');
    haptic(ok ? 'win' : 'error');
    setRetry({ ...current, phase: ok ? 'ok' : 'fail', loss });
  }

  // ── Navegación ──
  const goTo = (k: number): void => {
    const next = Math.max(0, Math.min(total, k));
    if (modeRef.current !== 'game') leaveSide();
    setCursor(next);
  };
  const leaveSide = (): void => {
    setPromo(null);
    setMode('game');
    setRetry(null);
    setExplore(null);
    setLive(null);
  };
  const flip = (): void => {
    audio.play('ui-toggle');
    setOrientation((o) => opposite(o));
  };
  const jumpNextMistake = (): void => {
    const k = nextMistake(plies, me, cursor);
    if (k === null) {
      toast(status === 'done' ? 'No hay más fallos tuyos a partir de aquí. ¡Bien jugado!' : 'Aún no hay más fallos analizados.', 'info');
      return;
    }
    audio.play('select');
    goTo(k);
  };
  const startRetry = (): void => {
    if (!selected) return;
    audio.play('ui-open');
    setRetry({ ply: selected.ply, phase: 'turn', attempt: null, loss: null });
    setMode('retry');
  };
  const startExplore = (): void => {
    audio.play('ui-open');
    const base = mode === 'retry' && retry ? retry.ply - 1 : cursor;
    setExplore({ from: base, rules: new Rules(game.fens[base]), records: [] });
    setMode('explore');
    setExploreSerial((n) => n + 1);
  };
  const undoExplore = (): void => {
    const ex = explore;
    if (!ex || ex.records.length === 0) return;
    ex.records.pop();
    const r = new Rules(game.fens[ex.from]);
    for (const rec of ex.records) r.play(rec);
    setExplore({ ...ex, rules: r });
    setExploreSerial((n) => n + 1);
  };

  // Teclado: ←/→ jugada, ↑/Inicio primera, ↓/Fin última, F girar, Esc volver a la partida.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft') goTo(cursor - 1);
      else if (e.key === 'ArrowRight') goTo(cursor + 1);
      else if (e.key === 'Home' || e.key === 'ArrowUp') goTo(0);
      else if (e.key === 'End' || e.key === 'ArrowDown') goTo(total);
      else if (e.key === 'f' || e.key === 'F') flip();
      else if (e.key === 'Escape' && mode !== 'game') leaveSide();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursor, total, mode]);

  // Deslizar sobre el tablero (móvil), solo repasando la partida.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: PointerEvent): void => {
    swipe.current = mode === 'game' ? { x: e.clientX, y: e.clientY } : null;
  };
  const onPointerUp = (e: PointerEvent): void => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || mode !== 'game') return;
    const dx = e.clientX - s.x;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.5) goTo(cursor + (dx < 0 ? 1 : -1));
  };

  // Lista de jugadas: la seleccionada siempre a la vista.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A mano (no scrollIntoView): solo se desplaza la lista, nunca la página con el tablero.
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('.is-current');
    if (!list || !el) return;
    const top = el.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + el.offsetHeight - list.clientHeight;
  }, [cursor]);

  // Gancho de pruebas.
  useEffect(() => {
    if (!hookEnabled()) return;
    const w = window as Window & { __rdnReview?: ReviewHook };
    const hook: ReviewHook = {
      state: () => ({
        status,
        progress,
        cursor,
        plies: total,
        mode,
        accuracy: analysis ? analysis.accuracy : null,
        classes: plies.map((p) => p.classification),
        liveLines: liveNow?.lines.length ?? 0,
        liveDepth: liveNow?.depth ?? 0,
        retry: retry?.phase ?? null,
        best: (retry ? plies[retry.ply - 1]?.bestMove : selected?.bestMove) ?? null,
        fen: explore ? explore.rules.fen() : retry ? (retry.attempt?.fenAfter ?? game.fens[retry.ply - 1]) : game.fens[cursor],
        exploreMoves: explore?.records.length ?? 0,
      }),
      move: (uci) => {
        const m = uciToMove(uci);
        if (!m) return false;
        onBoardMove(m.from, m.to, m.promotion);
        return true;
      },
    };
    w.__rdnReview = hook;
    return () => {
      if (w.__rdnReview === hook) delete w.__rdnReview;
    };
  });

  // ── Vista ──
  const liveNow = live && explore && live.fen === explore.rules.fen() ? live : null;
  const shownScore: Score | null =
    mode === 'explore' ? (liveNow?.lines[0]?.score ?? null) : mode === 'retry' && retry ? scoreAt(plies, retry.ply - 1) : scoreAt(plies, cursor);
  const graphScores: Array<Score | null> = analysis
    ? analysis.evals
    : Array.from({ length: total + 1 }, (_, k) => scoreAt(plies, k));
  const counts = analysis?.counts;
  const names = props.game.names;
  const canSide = status === 'done' && total > 0;
  const repNote = useMemo(() => repertoireNoteForGame(game.ucis, me, game.startFen), [game, me]);
  const mineSelected = selected !== null && selected.color === me && MISTAKE_CLASSES.has(selected.classification);

  return (
    <div class="app-shell review" data-testid="review-root" data-status={status} data-mode={mode}>
      <TopBar
        title="Análisis"
        tone="cyan"
        right={
          <button type="button" class="review-flip" data-testid="review-flip" aria-label="Girar el tablero" title="Girar (F)" onClick={flip}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M7 4v13m0 0-3-3m3 3 3-3M17 20V7m0 0-3 3m3-3 3 3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        }
      />

      <div class="review__layout">
        <section class="review__board-col" aria-label="Tablero">
          <div class="review__players tabular">
            <span class="review__player">
              <i class="review__dot review__dot--w" aria-hidden="true" />
              {names.w}
            </span>
            <span class="review__vs">vs</span>
            <span class="review__player">
              <i class="review__dot review__dot--b" aria-hidden="true" />
              {names.b}
            </span>
          </div>
          <div class="review__board-row">
            <Eval score={shownScore} orientation={orientation} pending={status === 'running'} />
            <div
              class="review__board"
              ref={boardRef}
              data-testid="review-board"
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
            >
              {promo && stageRef.current ? (
                <PromotionPicker
                  rect={stageRef.current.squareRect(promo.to)}
                  arenaHeight={boardRef.current?.clientHeight ?? 400}
                  color={promo.color}
                  theme={equippedTheme.value}
                  classic
                  onPick={(p) => {
                    const pending = promo;
                    setPromo(null);
                    if (p && pending) onBoardMove(pending.from, pending.to, p);
                    else stageRef.current?.clearSelection();
                  }}
                />
              ) : null}
            </div>
          </div>
          <div class="review-nav" role="group" aria-label="Moverse por la partida">
            <button type="button" class="review-nav__btn" data-testid="review-first" aria-label="Primera jugada" onClick={() => goTo(0)} disabled={cursor === 0 && mode === 'game'}>
              ⏮
            </button>
            <button type="button" class="review-nav__btn" data-testid="review-prev" aria-label="Jugada anterior" onClick={() => goTo(cursor - 1)} disabled={cursor === 0 && mode === 'game'}>
              ◀
            </button>
            <span class="review-nav__pos tabular" aria-live="polite">
              {cursor}/{total}
            </span>
            <button type="button" class="review-nav__btn" data-testid="review-next" aria-label="Jugada siguiente" onClick={() => goTo(cursor + 1)} disabled={cursor === total && mode === 'game'}>
              ▶
            </button>
            <button type="button" class="review-nav__btn" data-testid="review-last" aria-label="Última jugada" onClick={() => goTo(total)} disabled={cursor === total && mode === 'game'}>
              ⏭
            </button>
          </div>
        </section>

        <section class="review__side" aria-label="Análisis">
          {status === 'running' ? (
            <div class="review-progress panel" data-testid="review-progress">
              <div class="review-progress__row">
                <span>Stockfish analiza la partida… {Math.round(progress * 100)} %</span>
                <Button size="small" variant="ghost" testId="review-cancel" onClick={() => analyzerRef.current?.cancel()}>
                  Cancelar
                </Button>
              </div>
              <div class="review-progress__bar" aria-hidden="true">
                <div class="review-progress__fill" style={{ transform: `scaleX(${progress})` }} />
              </div>
            </div>
          ) : status === 'failed' || status === 'cancelled' ? (
            <div class="review-progress panel is-off" data-testid="review-progress" role="status">
              <p class="review-progress__msg">{status === 'failed' ? failure : 'Análisis cancelado. Puedes repasar la partida sin evaluaciones.'}</p>
              <Button size="small" variant="violet" testId="review-rerun" onClick={() => setRunSerial((n) => n + 1)}>
                {status === 'failed' ? 'Reintentar' : 'Analizar'}
              </Button>
            </div>
          ) : null}

          {total > 0 ? (
            <EvalGraph scores={graphScores} plies={plies} cursor={cursor} onPick={(k) => goTo(k)} />
          ) : (
            <p class="review-empty">Esta partida no tiene jugadas que analizar.</p>
          )}

          <div class="review-summary">
            {(['w', 'b'] as const).map((c) => (
              <div key={c} class={`review-summary__side${c === me ? ' is-me' : ''}`}>
                <span class="review-summary__name">
                  <i class={`review__dot review__dot--${c}`} aria-hidden="true" />
                  {c === me ? 'Tú' : names[c]}
                </span>
                <span class="review-summary__acc display tabular" data-testid={`review-accuracy-${c}`}>
                  {analysis?.accuracy[c] != null ? `${Math.round(analysis.accuracy[c] ?? 0)} %` : '—'}
                </span>
                <span class="review-summary__lbl">precisión</span>
                <span class="review-summary__counts tabular">
                  <span class="mc--inaccuracy" title="Imprecisiones">?! {counts?.[c].inaccuracy ?? '·'}</span>
                  <span class="mc--mistake" title="Errores">? {counts?.[c].mistake ?? '·'}</span>
                  <span class="mc--blunder" title="Errores graves">?? {counts?.[c].blunder ?? '·'}</span>
                </span>
              </div>
            ))}
          </div>

          {repNote ? (
            <p class="review-repertoire" data-testid="review-repertoire">
              <b>Apertura:</b> {repNote}
            </p>
          ) : null}

          {mode === 'explore' && explore ? (
            <div class="review-move panel" data-testid="review-explore-panel">
              <div class="review-move__head">
                <b>Explorando</b>
                <span class="review-move__dim">
                  {liveNow ? `prof. ${liveNow.depth}` : 'pensando…'} · mueve las piezas de los dos bandos
                </span>
              </div>
              {liveNow?.terminal ? <p class="review-move__dim">{liveNow.terminal === 'checkmate' ? 'Jaque mate.' : 'Ahogado: tablas.'}</p> : null}
              <ol class="review-lines" data-testid="review-lines">
                {(liveNow?.lines ?? []).map((l) => (
                  <li key={l.rank} class="review-lines__line">
                    <span class="review-lines__score tabular">{formatScore(l.score)}</span>
                    <span class="review-lines__pv">{l.pv.san.join(' ')}</span>
                  </li>
                ))}
              </ol>
              {explore.records.length > 0 ? <p class="review-move__dim">Tus jugadas: {explore.records.map((r) => r.san).join(' ')}</p> : null}
              <div class="review-move__actions">
                <Button size="small" variant="ghost" testId="review-explore-undo" disabled={explore.records.length === 0} onClick={undoExplore}>
                  Deshacer
                </Button>
                <Button size="small" variant="violet" testId="review-explore-back" onClick={leaveSide}>
                  Volver a la partida
                </Button>
              </div>
            </div>
          ) : mode === 'retry' && retry ? (
            <RetryPanel retry={retry} ply={plies[retry.ply - 1]} record={game.records[retry.ply - 1]} onAgain={() => setRetry({ ...retry, phase: 'turn', attempt: null, loss: null })} onBack={leaveSide} />
          ) : (
            <div class="review-move panel" data-testid="review-selected">
              {selected ? (
                <>
                  <div class="review-move__head">
                    <b class={`mc--${selected.classification}`}>
                      {moveLabel(game.records[cursor - 1])}
                      {MOVE_CLASS_SYMBOL[selected.classification]}
                    </b>
                    <span class={`review-move__class mc--${selected.classification}`}>{MOVE_CLASS_LABEL[selected.classification]}</span>
                  </div>
                  <p class="review-move__evals tabular">
                    {formatScore(selected.evalBefore)} → {formatScore(selected.evalAfter)}
                    {selected.winLoss >= 1 ? <span class="review-move__dim"> · pierdes {Math.round(selected.winLoss)} % de opciones</span> : null}
                  </p>
                  {selected.bestSan && selected.bestMove !== selected.uci ? (
                    <p class="review-move__best">
                      Mejor: <b>{selected.bestSan}</b> <span class="review-move__dim">{selected.pv.san.join(' ')}</span>
                    </p>
                  ) : (
                    <p class="review-move__best">Es la jugada del motor.</p>
                  )}
                </>
              ) : cursor > 0 && status === 'running' ? (
                <p class="review-move__dim">Analizando esta jugada…</p>
              ) : cursor > 0 ? (
                <p class="review-move__dim">{moveLabel(game.records[cursor - 1])} · sin evaluación.</p>
              ) : (
                <p class="review-move__dim">Posición inicial. Usa ◀ ▶, las flechas del teclado o desliza sobre el tablero.</p>
              )}
              <div class="review-move__actions">
                <Button size="small" variant="magenta" testId="review-next-mistake" disabled={plies.length === 0} onClick={jumpNextMistake}>
                  Siguiente error
                </Button>
                {mineSelected ? (
                  <Button size="small" variant="gold" testId="review-retry" disabled={!canSide} onClick={startRetry}>
                    Reintentar
                  </Button>
                ) : null}
                <Button size="small" variant="violet" testId="review-explore" disabled={!canSide} onClick={startExplore}>
                  Explorar
                </Button>
              </div>
            </div>
          )}

          <div class="review-moves" ref={listRef} data-testid="review-moves" aria-label="Jugadas">
            {rowsOf(game.records).map((row) => (
              <div key={row.no} class="review-moves__row tabular">
                <span class="review-moves__no">{row.no}.</span>
                {row.cells.map((cell, i) =>
                  cell ? (
                    <MoveCell key={cell.ply} ply={cell.ply} san={cell.san} analysis={plies[cell.ply - 1]} current={mode === 'game' && cursor === cell.ply} onPick={goTo} />
                  ) : (
                    <span key={`e${i}`} class="review-moves__cell is-empty">…</span>
                  ),
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function MoveCell(props: { ply: number; san: string; analysis: PlyAnalysis | undefined; current: boolean; onPick: (k: number) => void }) {
  const cls = props.analysis?.classification;
  return (
    <button
      type="button"
      class={`review-moves__cell${cls ? ` mc--${cls}` : ''}${props.current ? ' is-current' : ''}`}
      data-testid={`review-move-${props.ply}`}
      data-class={cls ?? ''}
      onClick={() => props.onPick(props.ply)}
    >
      {props.san}
      {cls ? <span class="review-moves__sym">{MOVE_CLASS_SYMBOL[cls]}</span> : null}
    </button>
  );
}

function RetryPanel(props: { retry: RetryState; ply: PlyAnalysis | undefined; record: MoveRecord | undefined; onAgain: () => void; onBack: () => void }) {
  const { retry, ply } = props;
  const who = props.record?.color === 'w' ? 'blancas' : 'negras';
  return (
    <div class="review-move panel" data-testid="review-retry-panel" data-phase={retry.phase}>
      <div class="review-move__head">
        <b>Reintentar</b>
        <span class="review-move__dim">Juegan {who}. Aquí jugaste {props.record?.san}: encuentra algo mejor.</span>
      </div>
      {retry.phase === 'turn' ? (
        <p class="review-move__best">Mueve en el tablero. Vale la jugada del motor o una igual de buena.</p>
      ) : retry.phase === 'checking' ? (
        <p class="review-move__best">Stockfish mira tu {retry.attempt?.san}…</p>
      ) : retry.phase === 'ok' ? (
        <p class="review-move__best is-good">
          ¡Eso es! {retry.attempt?.san}
          {ply?.bestSan && retry.attempt?.uci !== ply.bestMove ? ` (el motor prefería ${ply.bestSan}, pero la tuya vale)` : ''}.
          {ply ? <span class="review-move__dim"> Línea: {ply.pv.san.join(' ')}</span> : null}
        </p>
      ) : (
        <p class="review-move__best is-bad">
          {retry.attempt?.san} tampoco{retry.loss !== null ? `: pierde ${Math.round(retry.loss)} % de opciones` : ''}. Lo mejor era <b>{ply?.bestSan}</b>{' '}
          <span class="review-move__dim">{ply?.pv.san.join(' ')}</span>
        </p>
      )}
      <div class="review-move__actions">
        {retry.phase === 'ok' || retry.phase === 'fail' ? (
          <Button size="small" variant="gold" testId="review-retry-again" onClick={props.onAgain}>
            Otra vez
          </Button>
        ) : null}
        <Button size="small" variant="violet" testId="review-retry-back" onClick={props.onBack}>
          Volver a la partida
        </Button>
      </div>
    </div>
  );
}

/** Filas «n. blancas negras» con el número de media jugada de cada celda. */
function rowsOf(records: readonly MoveRecord[]): Array<{ no: number; cells: Array<{ ply: number; san: string } | null> }> {
  const rows: Array<{ no: number; cells: Array<{ ply: number; san: string } | null> }> = [];
  records.forEach((r, i) => {
    const full = Number(r.fenAfter.split(' ')[5]) || 1;
    const no = r.color === 'w' ? full : Math.max(1, full - 1);
    const last = rows[rows.length - 1];
    const cell = { ply: i + 1, san: r.san };
    if (r.color === 'b' && last && last.no === no && last.cells.length === 1) last.cells.push(cell);
    else rows.push({ no, cells: r.color === 'w' ? [cell] : [null, cell] });
  });
  return rows;
}

/** Casilla del rey en jaque de una posición (o null). */
function checkSquare(fen: string): Square | null {
  try {
    const r = new Rules(fen);
    return r.inCheck() ? r.kingSquare(r.turn()) : null;
  } catch {
    return null;
  }
}
