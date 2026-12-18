// Finales teóricos: lista por tema y pantalla de un final contra Stockfish a máxima fuerza.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_HOLD_MOVES,
  DEFAULT_WIN_MOVES,
  ENDGAME_CATALOG,
  ENDGAME_THEMES,
  EndgameSession,
  GOAL_NAMES,
  MASTERY_STREAK,
  endgameById,
  endgamesByTheme,
  keyMoveInput,
  type EndgameEntry,
  type EndgameOutcome,
  type EndgameRecordResult,
} from '../../../training/endgames';
import type { BoardArrow } from '../../../stage';
import { uciToMove, type MoveInput, type MoveRecord, type PromotionPiece, type Square } from '../../../shared/types';
import { Button, MoveList, TopBar } from '../../components';
import { back, go } from '../../nav';
import { audio, haptic, keepAwake } from '../../services';
import { NO_INTERACTION, StudyPromotion, allLegalUcis, checkSquare, useStudyStage } from './board';
import { TrainingEngine } from './engine';
import { endgameProgress, endgameStore, hookEnabled } from './state';
import './training.css';

/** Todos los finales en orden de estudio (por tema y dificultad). */
const ORDERED: EndgameEntry[] = ENDGAME_THEMES.flatMap((t) => endgamesByTheme(t.id));

type ItemStatus = 'new' | 'tried' | 'mastered';

function statusOf(id: string): ItemStatus {
  const st = endgameProgress.value.items[id];
  if (!st || st.attempts === 0) return 'new';
  return st.mastered ? 'mastered' : 'tried';
}

const STATUS_LABEL: Record<ItemStatus, string> = { new: 'nuevo', tried: 'intentado', mastered: 'dominado ✓' };

export function goalText(e: EndgameEntry): string {
  const side = e.side === 'w' ? 'blancas' : 'negras';
  return e.goal === 'gana' ? `Juegan ${side} y ganan` : `Juegan ${side} y hacen tablas`;
}

function Difficulty(props: { n: number }) {
  return (
    <span class="tr-diff" aria-label={`Dificultad ${props.n} de 5`} title={`Dificultad ${props.n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} class={i <= props.n ? 'is-on' : ''} aria-hidden="true" />
      ))}
    </span>
  );
}

// ── Lista ─────────────────────────────────────────────────────────────────────

export function EndgamesListScreen() {
  useEffect(() => {
    audio.setMood('menu');
  }, []);
  // Repinta con el progreso.
  void endgameProgress.value;
  const total = ENDGAME_CATALOG.length;
  const mastered = endgameStore.masteredCount(ENDGAME_CATALOG.map((e) => e.id));
  const dueIds = endgameStore.dueIds().filter((id) => endgameById(id));
  const open = (id: string, review = false): void => {
    audio.play('ui-open');
    haptic('tap');
    go({ name: 'endgames', id, review });
  };
  return (
    <div class="app-shell tr-menu" data-testid="endgames-root">
      <TopBar title="Finales" tone="magenta" />
      <div class="tr-menu__body">
        <section class="tr-summary panel">
          <div class="tr-summary__stat">
            <span class="tr-summary__num display tabular" data-testid="endgames-mastered">
              {mastered}
              <small>/{total}</small>
            </span>
            <span class="tr-summary__lbl">dominados</span>
          </div>
          <div class="tr-summary__stat">
            <span class={`tr-summary__num display tabular${dueIds.length > 0 ? ' is-due' : ''}`} data-testid="endgames-due">
              {dueIds.length}
            </span>
            <span class="tr-summary__lbl">repasos de hoy</span>
          </div>
          <Button variant="violet" size="small" testId="endgames-reviews-start" disabled={dueIds.length === 0} onClick={() => dueIds[0] && open(dueIds[0], true)}>
            Repasar
          </Button>
          <p class="tr-summary__tip">
            Juegas contra Stockfish a máxima fuerza: si es tablas teóricas, lo encontrará. Un final está <b>dominado</b> con {MASTERY_STREAK} éxitos
            seguidos; si fallas, vuelve mañana a tus repasos.
          </p>
        </section>
        {ENDGAME_THEMES.map((t) => {
          const list = endgamesByTheme(t.id);
          const done = list.filter((e) => statusOf(e.id) === 'mastered').length;
          return (
            <section key={t.id} class="tr-group" aria-label={t.name}>
              <h2 class="tr-group__title display">
                {t.name}
                <span class="tr-group__count tabular">
                  {done}/{list.length}
                </span>
              </h2>
              <p class="tr-group__blurb">{t.blurb}</p>
              <ul class="tr-list">
                {list.map((e) => {
                  const st = statusOf(e.id);
                  return (
                    <li key={e.id}>
                      <button type="button" class={`tr-item is-${st}`} data-testid={`endgame-item-${e.id}`} data-status={st} onClick={() => open(e.id)}>
                        <span class="tr-item__body">
                          <span class="tr-item__name">{e.title}</span>
                          <span class="tr-item__meta">
                            <span class={`tr-goal tr-goal--${e.goal}`}>{e.goal === 'gana' ? GOAL_NAMES.gana : 'Tablas'}</span>
                            <span class="tr-item__side">{e.side === 'w' ? 'con blancas' : 'con negras'}</span>
                            <Difficulty n={e.difficulty} />
                          </span>
                        </span>
                        <span class={`tr-item__status is-${st}`}>{STATUS_LABEL[st]}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ── Un final ──────────────────────────────────────────────────────────────────

interface EndgameHook {
  state(): Record<string, unknown>;
  move(uci: string): string;
  legal(): string[];
}

/** Por qué terminó, en una frase de entrenador (además del mensaje de la sesión). */
const REASON_TIP: Partial<Record<EndgameOutcome['reason'], string>> = {
  drawn: 'Ojo con el ahogado y con dejar que el rey rival se escape del borde.',
  limit: 'Cada jugada debe acercar el mate: encierra al rey, no lo persigas.',
  'advantage-lost': 'Una imprecisión basta: compara con la idea del final y repite.',
  lost: 'Tu defensa dejó pasar al rival. Repasa la idea y vuelve a probar.',
  mated: 'El rey defensor necesita las casillas buenas antes de que lleguen los jaques.',
  held: 'Eso es saber defender: la posición sigue en tablas.',
  draw: 'Tablas reglamentarias: justo lo que buscabas.',
  'opponent-error': 'Fallo del motor, no tuyo: no cuenta como intento.',
};

export function EndgameScreen(props: { id: string; review: boolean }) {
  const entry = endgameById(props.id);
  if (!entry) {
    return (
      <div class="app-shell tr-menu">
        <TopBar title="Finales" tone="magenta" />
        <p class="tr-empty">Ese final ya no existe.</p>
      </div>
    );
  }
  return <EndgamePlay entry={entry} review={props.review} />;
}

interface Run {
  session: EndgameSession;
  abandoned: boolean;
  record: EndgameRecordResult | null;
}

function EndgamePlay(props: { entry: EndgameEntry; review: boolean }) {
  const { entry } = props;
  const boardRef = useRef<HTMLDivElement>(null);
  const engine = useMemo(() => new TrainingEngine(), []);
  const runRef = useRef<Run | null>(null);
  const [serial, setSerial] = useState(0);
  const [records, setRecords] = useState<MoveRecord[]>([]);
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintArrow, setHintArrow] = useState<BoardArrow | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [outcome, setOutcome] = useState<EndgameOutcome | null>(null);
  const refresh = (): void => setSerial((n) => n + 1);

  const stage = useStudyStage(boardRef, entry.side, (from, to) => {
    submit({ from, to });
  });

  function newRun(): void {
    const old = runRef.current;
    if (old && old.session.phase !== 'success' && old.session.phase !== 'failed') {
      // Reiniciar no cuenta como intento: se abandona en silencio.
      old.abandoned = true;
      old.session.resign();
    }
    engine.cancel();
    const run: Run = { session: null as unknown as EndgameSession, abandoned: false, record: null };
    run.session = new EndgameSession(entry, {
      opponent: engine,
      // Siempre con evaluador: sin él, «aguantar N jugadas» podría dar por buena una defensa perdida.
      evaluator: engine,
      onEnd: (o) => {
        if (run.abandoned || o.reason === 'opponent-error') return;
        run.record = endgameStore.record(entry.id, o.success, props.review);
      },
    });
    runRef.current = run;
    setRecords([]);
    setHintText(null);
    setHintArrow(null);
    setPromo(null);
    setOutcome(null);
    refresh();
  }

  useEffect(() => {
    audio.setMood('menu');
    keepAwake(true);
    newRun();
    void engine.preload().then(() => refresh());
    return () => {
      const run = runRef.current;
      if (run) run.abandoned = true;
      keepAwake(false);
      engine.dispose();
    };
  }, []);

  const run = runRef.current;
  const session = run?.session ?? null;
  const engineStatus = engine.status.value;
  const thinking = engine.thinking.value;
  const phase = session?.phase ?? 'player';

  // Tablero: posición, último movimiento, flechas e interacción.
  useEffect(() => {
    if (!stage || !session) return;
    const last = records[records.length - 1];
    stage.setPositionFromFen(session.fen());
    stage.setHighlights({ lastMove: last ? { from: last.from, to: last.to } : null, check: checkSquare(session.fen()), premove: null });
    stage.setArrows(hintArrow ? [hintArrow] : []);
    const canMove = engineStatus === 'ready' && phase === 'player' && !promo;
    stage.setInteraction(canMove ? { color: entry.side, legalMovesFrom: (sq: Square) => session.legalMovesFrom(sq), premoveFor: null } : NO_INTERACTION);
  }, [stage, serial, records, hintArrow, engineStatus, phase, promo]);

  function finish(o: EndgameOutcome): void {
    setOutcome(o);
    setHintArrow(null);
    audio.play(o.success ? 'trophy-gain' : 'trophy-loss', { delayMs: 300 });
    haptic(o.success ? 'win' : 'lose');
    refresh();
  }

  function submit(move: MoveInput): string {
    const r = runRef.current;
    if (!r || engine.status.value !== 'ready') return 'ignored';
    const s = r.session;
    const res = s.play(move);
    if (res.kind === 'promotion') {
      setPromo({ from: move.from, to: move.to });
      audio.play('ui-open');
      return res.kind;
    }
    if (res.kind === 'illegal') {
      audio.play('illegal');
      stage?.clearSelection();
      return res.kind;
    }
    if (res.kind === 'ignored') return res.kind;
    haptic('move');
    setHintArrow(null);
    setRecords(s.history());
    if (res.outcome) {
      finish(res.outcome);
      return 'played';
    }
    refresh();
    void s.reply().then((rep) => {
      if (runRef.current !== r || !rep) return;
      setRecords(s.history());
      if (rep.outcome) finish(rep.outcome);
      else refresh();
    });
    return 'played';
  }

  const pickPromotion = (p: PromotionPiece | null): void => {
    const pending = promo;
    setPromo(null);
    if (!pending || !p) {
      stage?.clearSelection();
      return;
    }
    haptic('select');
    submit({ ...pending, promotion: p });
  };

  const askHint = (): void => {
    if (!session || phase !== 'player') return;
    const h = session.hint();
    audio.play('sparkle');
    setHintText(h.text);
    if (h.keyMove) {
      const m = keyMoveInput(entry);
      if (m) setHintArrow({ from: m.from, to: m.to, tone: 'best' });
    }
    refresh();
  };

  const resign = (): void => {
    if (!session || session.phase === 'success' || session.phase === 'failed') return;
    engine.cancel();
    session.resign();
    if (session.outcome) finish(session.outcome);
  };

  const nextId = (): { id: string; review: boolean } | null => {
    if (props.review) {
      const due = endgameStore.dueIds().filter((id) => id !== entry.id && endgameById(id));
      if (due[0]) return { id: due[0], review: true };
    }
    const i = ORDERED.findIndex((e) => e.id === entry.id);
    const next = ORDERED[(i + 1) % ORDERED.length];
    return next ? { id: next.id, review: false } : null;
  };

  // Gancho de pruebas.
  useEffect(() => {
    if (!hookEnabled()) return;
    const w = window as Window & { __rdnEndgame?: EndgameHook };
    const hook: EndgameHook = {
      state: () => {
        const r = runRef.current;
        const s = r?.session;
        return {
          id: entry.id,
          goal: entry.goal,
          side: entry.side,
          review: props.review,
          engine: engine.status.value,
          thinking: engine.thinking.value,
          phase: s?.phase ?? null,
          fen: s?.fen() ?? null,
          playerMoves: s?.playerMoves ?? 0,
          movesLeft: s?.movesLeft ?? 0,
          outcome: s?.outcome ?? null,
          stats: endgameStore.stats(entry.id),
          dueCount: endgameStore.dueCount(),
        };
      },
      move: (uci) => {
        const m = uciToMove(uci);
        return m ? submit(m) : 'invalid';
      },
      legal: () => {
        const s = runRef.current?.session;
        return s ? allLegalUcis((sq) => s.legalMovesFrom(sq)) : [];
      },
    };
    w.__rdnEndgame = hook;
    return () => {
      if (w.__rdnEndgame === hook) delete w.__rdnEndgame;
    };
  }, [stage]);

  const stats = endgameStore.stats(entry.id);
  const ended = outcome !== null;
  const rec = run?.record ?? null;
  const left = session?.movesLeft ?? entry.moves ?? (entry.goal === 'gana' ? DEFAULT_WIN_MOVES : DEFAULT_HOLD_MOVES);

  return (
    <div class="app-shell tr-study" data-testid="endgame-root" data-phase={phase} data-engine={engineStatus}>
      <TopBar title={entry.title} tone="magenta" />

      <div class="tr-study__board">
        <div class="tr-board" ref={boardRef} data-testid="endgame-board">
          {promo ? <StudyPromotion stage={stage} host={boardRef} to={promo.to} color={entry.side} onPick={pickPromotion} /> : null}
        </div>
        {thinking && !ended ? (
          <span class="tr-thinking" data-testid="endgame-thinking" aria-live="polite">
            <i aria-hidden="true" />
            Stockfish piensa…
          </span>
        ) : null}
      </div>

      <div class="tr-study__side">
        <section class="tr-goalcard panel" data-testid="endgame-goal" data-goal={entry.goal}>
          <span class={`tr-goalcard__goal display tr-goal--${entry.goal}`}>{goalText(entry)}</span>
          <span class="tr-goalcard__meta">
            <Difficulty n={entry.difficulty} />
            {props.review ? <span class="chip tr-chip-review">Repaso</span> : null}
            {stats.mastered ? <span class="chip tr-chip-ok">Dominado ✓</span> : stats.attempts > 0 ? <span class="tr-dim">{stats.successes}/{stats.attempts} éxitos</span> : null}
          </span>
          {!ended ? (
            <span class="tr-goalcard__left tabular" data-testid="endgame-moves-left">
              {entry.goal === 'gana' ? `Te quedan ${left} jugadas para ganar` : `Aguanta ${left} jugadas más`}
            </span>
          ) : null}
        </section>

        {engineStatus === 'error' ? (
          <p class="tr-alert" role="alert" data-testid="endgame-engine-error">
            No he podido cargar Stockfish (¿sin conexión?). Los finales se entrenan contra el motor a máxima fuerza; sin él no tendría sentido.
            Vuelve a intentarlo con conexión.
          </p>
        ) : engineStatus === 'loading' ? (
          <p class="tr-dim">Cargando Stockfish…</p>
        ) : null}

        {!ended ? (
          <div class="tr-actions">
            <Button variant="ghost" block testId="endgame-hint" disabled={phase !== 'player' || engineStatus !== 'ready' || hintArrow !== null} onClick={askHint}>
              Pista
            </Button>
            <Button variant="ghost" block testId="endgame-restart" disabled={engineStatus !== 'ready'} onClick={newRun}>
              Reiniciar
            </Button>
            <Button variant="red" block testId="endgame-resign" disabled={engineStatus !== 'ready' || records.length === 0} onClick={resign}>
              Rendirse
            </Button>
          </div>
        ) : null}

        {ended && outcome ? (
          <section class={`tr-result panel ${outcome.success ? 'is-good' : 'is-bad'}`} data-testid="endgame-result" data-success={outcome.success ? '1' : '0'} data-reason={outcome.reason} aria-live="polite">
            <h2 class="tr-result__title display">{outcome.success ? '¡Conseguido!' : 'Fallado'}</h2>
            <p class="tr-result__msg">{outcome.message}</p>
            {REASON_TIP[outcome.reason] ? <p class="tr-dim">{REASON_TIP[outcome.reason]}</p> : null}
            {rec?.newlyMastered ? <p class="tr-result__mastered" data-testid="endgame-mastered">¡Final dominado! {MASTERY_STREAK} éxitos seguidos.</p> : null}
            {rec && !outcome.success && (rec.srs.kind === 'added' || rec.srs.kind === 'reset') ? <p class="tr-dim">Volverá mañana a tus repasos.</p> : null}
            <div class="tr-actions">
              <Button variant="gold" block testId="endgame-retry" onClick={newRun}>
                Reintentar
              </Button>
              <Button
                variant="lime"
                block
                testId="endgame-next"
                onClick={() => {
                  const n = nextId();
                  if (n) go({ name: 'endgames', id: n.id, review: n.review }, { replace: true });
                }}
              >
                Siguiente final
              </Button>
            </div>
            <Button variant="ghost" block size="small" testId="endgame-exit" onClick={() => back()}>
              Volver a la lista
            </Button>
          </section>
        ) : null}

        <section class="tr-idea panel">
          <h3 class="tr-idea__title">La idea</h3>
          <p>{entry.idea}</p>
          {hintText ? (
            <p class="tr-idea__hint" data-testid="endgame-hint-text">
              <b>Pista:</b> {hintText}
              {hintArrow ? ' La flecha marca la jugada clave.' : ''}
            </p>
          ) : null}
        </section>

        <MoveList records={records} variant="panel" class="tr-moves" testId="endgame-moves" />
      </div>
    </div>
  );
}
