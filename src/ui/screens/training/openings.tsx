// Entrenador de aperturas: Entrenar (repaso espaciado de tu repertorio), Mi repertorio y Explorador.
import { signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Rules } from '../../../core';
import type { BoardArrow } from '../../../stage';
import {
  LineDrill,
  PRESET_LINES,
  loadOpeningBook,
  type AddLineResult,
  type LinePick,
  type OpeningBook,
  type RepertoireColor,
  type RepertoireLine,
} from '../../../training/openings';
import { uciToMove, type MoveInput, type MoveRecord, type PromotionPiece, type Square } from '../../../shared/types';
import { Button, TopBar } from '../../components';
import { go } from '../../nav';
import { audio, haptic, toast } from '../../services';
import { NO_INTERACTION, StudyPromotion, checkSquare, useStudyStage } from './board';
import { hookEnabled, numberedSan, repertoire, repertoireState, sanLine } from './state';
import './training.css';

export type OpeningsTab = 'train' | 'rep' | 'explore';

/** Color con el que entrenas / añades líneas (se recuerda mientras la app está abierta). */
const workColor = signal<RepertoireColor>('w');

interface OpeningHook {
  state(): Record<string, unknown>;
  move(uci: string): string;
  expected(): string | null;
}
type HookImpl = Partial<OpeningHook>;

const COLOR_NAME: Record<RepertoireColor, string> = { w: 'Blancas', b: 'Negras' };

function ColorToggle(props: { value: RepertoireColor; onChange: (c: RepertoireColor) => void; testPrefix: string }) {
  return (
    <div class="tr-seg" role="radiogroup" aria-label="Color">
      {(['w', 'b'] as const).map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={props.value === c}
          class={`tr-seg__opt${props.value === c ? ' is-on' : ''}`}
          data-testid={`${props.testPrefix}-${c}`}
          onClick={() => {
            if (c === props.value) return;
            audio.play('ui-toggle');
            haptic('select');
            props.onChange(c);
          }}
        >
          <i class={`tr-dot tr-dot--${c}`} aria-hidden="true" />
          {COLOR_NAME[c]}
        </button>
      ))}
    </div>
  );
}

// ── Pantalla ─────────────────────────────────────────────────────────────────

export function OpeningsScreen(props: { tab: OpeningsTab }) {
  const [tab, setTab] = useState<OpeningsTab>(props.tab);
  const [book, setBook] = useState<OpeningBook | null>(null);
  const [bookError, setBookError] = useState(false);
  const impl = useRef<HookImpl>({});

  const loadBook = (): void => {
    setBookError(false);
    loadOpeningBook().then(setBook, (err: unknown) => {
      console.warn('[openings] base de aperturas', err);
      setBookError(true);
    });
  };
  useEffect(() => {
    audio.setMood('menu');
    loadBook();
  }, []);

  useEffect(() => {
    if (!hookEnabled()) return;
    const w = window as Window & { __rdnOpening?: OpeningHook };
    const hook: OpeningHook = {
      state: () => ({ tab, lines: repertoire.lines().length, ...(impl.current.state?.() ?? {}) }),
      move: (uci) => impl.current.move?.(uci) ?? 'ignored',
      expected: () => impl.current.expected?.() ?? null,
    };
    w.__rdnOpening = hook;
    return () => {
      if (w.__rdnOpening === hook) delete w.__rdnOpening;
    };
  }, [tab]);

  const tabs: Array<{ id: OpeningsTab; label: string }> = [
    { id: 'train', label: 'Entrenar' },
    { id: 'rep', label: 'Mi repertorio' },
    { id: 'explore', label: 'Explorador' },
  ];

  void repertoireState.value;
  const noBoard = tab === 'rep' || (tab === 'train' && repertoire.lines().length === 0);
  return (
    <div class={`app-shell tr-study tr-study--tabs${noBoard ? ' tr-study--noboard' : ''}`} data-testid="openings-root" data-tab={tab}>
      <TopBar title="Aperturas" tone="cyan" />
      <nav class="tr-tabs" role="tablist" aria-label="Aperturas">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            class={`tr-tabs__tab${tab === t.id ? ' is-on' : ''}`}
            data-testid={`openings-tab-${t.id}`}
            onClick={() => {
              if (t.id === tab) return;
              audio.play('ui-toggle');
              haptic('select');
              impl.current = {};
              setTab(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === 'train' ? (
        <TrainTab impl={impl} onExplore={() => setTab('explore')} />
      ) : tab === 'rep' ? (
        <RepertoireTab impl={impl} onExplore={() => setTab('explore')} />
      ) : (
        <ExploreTab impl={impl} book={book} bookError={bookError} onRetry={loadBook} />
      )}
    </div>
  );
}

// ── Entrenar ─────────────────────────────────────────────────────────────────

const PRESET_TEXT = {
  w: 'Blancas con 1.e4: Italiana lenta (c3 y d3) contra 1…e5, Alapin (2.c3) contra la Siciliana, Avance contra la Francesa y la Caro-Kann, y líneas sencillas contra Escandinava, Pirc, Moderna, Alekhine, Philidor y Petrov.',
  b: 'Negras: Caro-Kann contra 1.e4 (Clásica, Avance, Cambio, Panov y Dos Caballos) y Gambito de Dama Rehusado contra 1.d4, 1.c4 y 1.Cf3, con planes contra el Londres, el Colle, la Catalana, la Inglesa y la Réti.',
};

function PresetOffer(props: { color: RepertoireColor | 'both' }) {
  const n = PRESET_LINES.filter((p) => props.color === 'both' || p.color === props.color).length;
  return (
    <section class="tr-presets panel" data-testid="openings-presets">
      <h3 class="tr-presets__title display">Repertorio recomendado de club</h3>
      <p class="tr-dim">
        {n} líneas sólidas de unas 10 jugadas, comprobadas con Stockfish: ninguna jugada tuya pierde más de medio peón. Sin trampas de
        chiste: estructuras que se juegan igual contra cualquier rival.
      </p>
      {props.color !== 'b' ? <p class="tr-presets__text">{PRESET_TEXT.w}</p> : null}
      {props.color !== 'w' ? <p class="tr-presets__text">{PRESET_TEXT.b}</p> : null}
      <Button
        size="big"
        variant="lime"
        block
        testId="openings-use-presets"
        onClick={() => {
          const added = repertoire.addPresets(props.color);
          toast(added > 0 ? `${added} líneas añadidas a tu repertorio` : 'Ya las tenías todas', 'good');
        }}
      >
        Usar el repertorio recomendado
      </Button>
    </section>
  );
}

type DrillUi =
  | { kind: 'idle' }
  | { kind: 'turn' }
  | { kind: 'reply' }
  /** Fallaste: hay que jugar la del repertorio (flecha) antes de seguir. */
  | { kind: 'correction'; uci: string; san: string; fenBefore: string }
  | { kind: 'done' };

function TrainTab(props: { impl: RefObject<HookImpl>; onExplore: () => void }) {
  void repertoireState.value;
  if (repertoire.lines().length === 0) {
    props.impl.current.state = () => ({ phase: 'empty' });
    return (
      <div class="tr-study__side tr-study__side--wide">
        <p class="tr-lead">
          Tu repertorio está vacío. Empieza con uno probado o crea el tuyo desde el{' '}
          <button type="button" class="tr-link" onClick={props.onExplore}>
            Explorador
          </button>
          .
        </p>
        <PresetOffer color="both" />
      </div>
    );
  }
  return <TrainDrill impl={props.impl} />;
}

/** Entrenamiento con tablero (solo existe si hay repertorio: así el tablero nace con su contenedor). */
function TrainDrill(props: { impl: RefObject<HookImpl> }) {
  const color = workColor.value;
  void repertoireState.value;
  const lines = repertoire.lines(color);
  const st = repertoire.stats(color);
  const boardRef = useRef<HTMLDivElement>(null);
  const drillRef = useRef<LineDrill | null>(null);
  const pickRef = useRef<LinePick | null>(null);
  const recent = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ui, setUi] = useState<DrillUi>({ kind: 'idle' });
  const [view, setView] = useState<{ fen: string; last: { from: Square; to: Square } | null }>({ fen: new Rules().fen(), last: null });
  const [feedback, setFeedback] = useState<{ text: string; tone: 'info' | 'good' | 'bad' } | null>(null);
  const [arrow, setArrow] = useState<BoardArrow | null>(null);
  const [sessionCount, setSessionCount] = useState({ lines: 0, mistakes: 0 });
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const stage = useStudyStage(boardRef, color, (from, to) => {
    submit({ from, to });
  });

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Cambiar de color corta la línea en curso.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    drillRef.current = null;
    setUi({ kind: 'idle' });
    setArrow(null);
    setFeedback(null);
    setView({ fen: new Rules().fen(), last: null });
  }, [color]);

  useEffect(() => {
    if (!stage) return;
    stage.setPositionFromFen(view.fen);
    stage.setHighlights({ lastMove: view.last, check: checkSquare(view.fen), premove: null });
    stage.setArrows(arrow ? [arrow] : []);
    const d = drillRef.current;
    if (ui.kind === 'turn' && d) {
      stage.setInteraction({ color, legalMovesFrom: (sq: Square) => d.legalMovesFrom(sq), premoveFor: null });
    } else if (ui.kind === 'correction') {
      const r = new Rules(ui.fenBefore);
      stage.setInteraction({ color, legalMovesFrom: (sq: Square) => r.legalMovesFrom(sq), premoveFor: null });
    } else stage.setInteraction(NO_INTERACTION);
  }, [stage, view, arrow, ui]);

  const lastOf = (d: LineDrill): { from: Square; to: Square } | null => {
    const h = d.history();
    const m = h[h.length - 1];
    return m ? { from: m.from, to: m.to } : null;
  };

  function startLine(): void {
    if (timer.current) clearTimeout(timer.current);
    const pick = repertoire.pickNextLine(color, new Set(recent.current.slice(-Math.max(0, lines.length - 1))));
    if (!pick) return;
    let d: LineDrill;
    try {
      d = new LineDrill(pick.line, { index: repertoire.index(color), onPosition: (fen, ok) => repertoire.recordPosition(color, fen, ok) });
    } catch (err) {
      console.warn('[openings] línea rota', pick.line.id, err);
      toast('Esa línea está rota: bórrala en «Mi repertorio».', 'bad');
      return;
    }
    recent.current.push(pick.line.id);
    if (recent.current.length > 30) recent.current.shift();
    drillRef.current = d;
    pickRef.current = pick;
    audio.play('ui-open');
    d.start();
    setArrow(null);
    setView({ fen: d.fen(), last: lastOf(d) });
    setFeedback({ text: color === 'w' ? 'Empiezas tú: juega tu primera jugada' : 'Tu rival ya movió: responde con tu repertorio', tone: 'info' });
    setUi({ kind: 'turn' });
  }

  function continueAfterMine(d: LineDrill): void {
    setView({ fen: d.fen(), last: lastOf(d) });
    if (d.phase === 'done') {
      finishLine(d);
      return;
    }
    setUi({ kind: 'reply' });
    timer.current = setTimeout(() => {
      if (drillRef.current !== d) return;
      d.advance();
      setView({ fen: d.fen(), last: lastOf(d) });
      if (d.phase === 'done') finishLine(d);
      else setUi({ kind: 'turn' });
    }, 450);
  }

  function finishLine(d: LineDrill): void {
    setUi({ kind: 'done' });
    setArrow(null);
    setSessionCount((c) => ({ lines: c.lines + 1, mistakes: c.mistakes + d.mistakes }));
    setFeedback(
      d.mistakes === 0
        ? { text: '¡Línea completa sin un fallo!', tone: 'good' }
        : { text: `Línea completa con ${d.mistakes} ${d.mistakes === 1 ? 'fallo' : 'fallos'}: volverán antes a tus repasos.`, tone: 'info' },
    );
    audio.play(d.mistakes === 0 ? 'trophy-gain' : 'ui-confirm');
  }

  function submit(move: MoveInput): string {
    const d = drillRef.current;
    const cur = uiRef.current;
    if (!d) return 'ignored';
    if (cur.kind === 'correction') {
      const r = new Rules(cur.fenBefore);
      const rec = r.play({ ...move, promotion: move.promotion ?? (r.needsPromotion(move.from, move.to) ? 'q' : undefined) });
      if (!rec) return 'illegal';
      if (rec.uci !== cur.uci) {
        audio.play('ui-error');
        stage?.clearSelection();
        setFeedback({ text: `Juega ${cur.san}: es la de tu repertorio`, tone: 'bad' });
        return 'wrong';
      }
      haptic('move');
      setArrow(null);
      setFeedback({ text: 'Eso es. Seguimos…', tone: 'info' });
      continueAfterMine(d);
      return 'correct';
    }
    if (cur.kind !== 'turn') return 'ignored';
    const fenBefore = d.fen();
    let r = d.attempt(move);
    // En una apertura coronar es rarísimo: se corona a dama.
    if (r.kind === 'promotion') r = d.attempt({ ...move, promotion: 'q' });
    switch (r.kind) {
      case 'illegal':
        audio.play('illegal');
        stage?.clearSelection();
        return r.kind;
      case 'ignored':
      case 'promotion':
        return r.kind;
      case 'alternative':
        audio.play('ui-toggle');
        stage?.clearSelection();
        setFeedback({ text: `${r.san} también está en tu repertorio, pero esta línea sigue por otro camino. Prueba la otra.`, tone: 'info' });
        return r.kind;
      case 'correct':
        haptic('move');
        audio.play('ui-confirm');
        setFeedback({ text: '¡Bien! Sigue…', tone: 'good' });
        continueAfterMine(d);
        return r.kind;
      case 'wrong': {
        audio.play('ui-error');
        haptic('error');
        stage?.clearSelection();
        const m = uciToMove(r.correct.uci);
        setArrow(m ? { from: m.from, to: m.to, tone: 'best' } : null);
        const ply = d.step - 1;
        setFeedback({ text: `No es la de tu repertorio. Tu repertorio dice ${numberedSan(ply, r.correct.san)}: júgala.`, tone: 'bad' });
        setView({ fen: fenBefore, last: view.last });
        setUi({ kind: 'correction', uci: r.correct.uci, san: r.correct.san, fenBefore });
        return r.kind;
      }
    }
  }

  props.impl.current.state = () => {
    const d = drillRef.current;
    return {
      color,
      phase: uiRef.current.kind,
      fen: uiRef.current.kind === 'correction' ? uiRef.current.fenBefore : (d?.fen() ?? null),
      line: d ? { id: d.line.id, name: d.line.name, step: d.step, total: d.total } : null,
      mistakes: d?.mistakes ?? 0,
      feedback: feedback?.text ?? null,
      stats: repertoire.stats(color),
    };
  };
  props.impl.current.move = (uci) => {
    const m = uciToMove(uci);
    return m ? submit(m) : 'invalid';
  };
  props.impl.current.expected = () => {
    const cur = uiRef.current;
    if (cur.kind === 'correction') return cur.uci;
    return drillRef.current?.expected()?.uci ?? null;
  };

  const d = drillRef.current;
  const pick = pickRef.current;

  return (
    <>
      <div class="tr-study__board">
        <div class="tr-board" ref={boardRef} data-testid="opening-drill-board" />
      </div>
      <div class="tr-study__side">
        <ColorToggle value={color} onChange={(c) => (workColor.value = c)} testPrefix="openings-color" />
        <section class="tr-summary tr-summary--rep panel" data-testid="openings-stats">
          <div class="tr-summary__stat">
            <span class={`tr-summary__num display tabular${st.due > 0 ? ' is-due' : ''}`}>{st.due}</span>
            <span class="tr-summary__lbl">vencidas hoy</span>
          </div>
          <div class="tr-summary__stat">
            <span class="tr-summary__num display tabular">{st.fresh}</span>
            <span class="tr-summary__lbl">nuevas</span>
          </div>
          <div class="tr-summary__stat">
            <span class="tr-summary__num display tabular">{st.positions}</span>
            <span class="tr-summary__lbl">posiciones · {st.lines} líneas</span>
          </div>
        </section>

        {lines.length === 0 ? (
          <PresetOffer color={color} />
        ) : (
          <>
            {d ? (
              <section class="tr-drill panel" data-testid="opening-drill" data-phase={ui.kind}>
                <div class="tr-drill__head">
                  <b data-testid="opening-line-name">{d.line.name || 'Línea sin nombre'}</b>
                  <span class="tr-dim tabular">
                    {Math.min(d.step, d.total)}/{d.total}
                    {pick ? ` · ${pick.reason === 'due' ? 'repaso' : pick.reason === 'new' ? 'nueva' : 'repaso libre'}` : ''}
                  </span>
                </div>
                {feedback ? (
                  <p class={`tr-feedback is-${feedback.tone}`} data-testid="opening-feedback" aria-live="polite">
                    {feedback.text}
                  </p>
                ) : null}
                {ui.kind === 'done' ? (
                  <>
                    <p class="tr-dim tabular" data-testid="opening-line-done">
                      {sanLine(d.line.moves)}
                    </p>
                    <div class="tr-actions">
                      <Button variant="lime" block testId="opening-next-line" onClick={startLine}>
                        Siguiente línea
                      </Button>
                    </div>
                  </>
                ) : null}
              </section>
            ) : (
              <section class="tr-drill panel">
                <p class="tr-dim">
                  Te toca jugar tu repertorio con {color === 'w' ? 'blancas' : 'negras'}: el rival juega sus jugadas y tú respondes. Primero las posiciones
                  vencidas, luego las nuevas. Cada acierto la aleja en el calendario (3, 7, 16, 35 días); cada fallo la trae mañana.
                </p>
                <Button size="big" variant="lime" block testId="opening-start" onClick={startLine}>
                  {st.due > 0 ? `Repasar (${st.due} vencidas)` : st.fresh > 0 ? 'Aprender líneas nuevas' : 'Repaso libre'}
                </Button>
              </section>
            )}
            {sessionCount.lines > 0 ? (
              <p class="tr-dim tabular">
                Hoy en esta sesión: {sessionCount.lines} {sessionCount.lines === 1 ? 'línea' : 'líneas'}, {sessionCount.mistakes}{' '}
                {sessionCount.mistakes === 1 ? 'fallo' : 'fallos'}.
              </p>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}

// ── Mi repertorio ────────────────────────────────────────────────────────────

/** Mensaje de error de añadir una línea (null si se añadió sin problema). */
function addLineMessage(r: AddLineResult): string | null {
  if (!r.ok) return r.error;
  if (!r.added) return 'Esa línea ya estaba en tu repertorio.';
  if (r.conflicts.length > 0) {
    const c = r.conflicts[0];
    return `Contradice tu repertorio: en ${numberedSan(c.ply, c.played)} ya tienes ${c.existing.map((s) => numberedSan(c.ply, s)).join(' o ')}. Ante la misma posición, mejor una sola respuesta.`;
  }
  return null;
}

/**
 * Añade una línea; si contradice otra (otra jugada propia en la misma posición), la deshace y devuelve el
 * aviso, salvo con `force`.
 */
export function tryAddLine(color: RepertoireColor, moves: string | readonly string[], name: string, force: boolean, source: 'catalog' | 'custom' = 'custom'): { ok: boolean; message: string | null; conflict: boolean } {
  const r = repertoire.addLine(color, moves, name, source);
  if (r.ok && r.added && r.conflicts.length > 0 && !force) {
    repertoire.removeLine(r.line.id);
    return { ok: false, message: addLineMessage(r), conflict: true };
  }
  if (r.ok && r.added) return { ok: true, message: null, conflict: false };
  return { ok: false, message: addLineMessage(r), conflict: false };
}

function LineRow(props: { line: RepertoireLine }) {
  const { line } = props;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(line.name);
  const [confirm, setConfirm] = useState(false);
  return (
    <li class="tr-repline" data-testid={`rep-line-${line.id}`}>
      <div class="tr-repline__head">
        {editing ? (
          <form
            class="tr-repline__rename"
            onSubmit={(e) => {
              e.preventDefault();
              repertoire.renameLine(line.id, name.trim());
              setEditing(false);
            }}
          >
            <input class="tr-input" value={name} maxLength={120} aria-label="Nombre de la línea" data-testid={`rep-rename-input-${line.id}`} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            <Button size="small" variant="lime" testId={`rep-rename-save-${line.id}`} onClick={() => {
              repertoire.renameLine(line.id, name.trim());
              setEditing(false);
            }}>
              Guardar
            </Button>
          </form>
        ) : (
          <b class="tr-repline__name">{line.name || 'Línea sin nombre'}</b>
        )}
        {line.source === 'preset' ? <span class="chip tr-chip-mini">recomendada</span> : null}
      </div>
      <p class="tr-repline__moves tabular">{sanLine(line.moves)}</p>
      <div class="tr-repline__actions">
        {!editing ? (
          <button type="button" class="tr-link" data-testid={`rep-rename-${line.id}`} onClick={() => setEditing(true)}>
            Renombrar
          </button>
        ) : null}
        {confirm ? (
          <>
            <button type="button" class="tr-link tr-link--danger" data-testid={`rep-delete-confirm-${line.id}`} onClick={() => repertoire.removeLine(line.id)}>
              Sí, borrar
            </button>
            <button type="button" class="tr-link" onClick={() => setConfirm(false)}>
              No
            </button>
          </>
        ) : (
          <button type="button" class="tr-link tr-link--danger" data-testid={`rep-delete-${line.id}`} onClick={() => setConfirm(true)}>
            Borrar
          </button>
        )}
      </div>
    </li>
  );
}

function RepertoireTab(props: { impl: RefObject<HookImpl>; onExplore: () => void }) {
  void repertoireState.value;
  const [color, setColor] = useState<RepertoireColor>(workColor.value);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const presetCount = repertoire.lines().filter((l) => l.source === 'preset').length;

  props.impl.current.state = () => ({ w: repertoire.lines('w').map((l) => l.name), b: repertoire.lines('b').map((l) => l.name), error: error?.text ?? null });

  const add = (force: boolean): void => {
    const r = tryAddLine(color, text, name.trim(), force);
    if (r.ok) {
      audio.play('ui-confirm');
      toast('Línea añadida a tu repertorio', 'good');
      setText('');
      setName('');
      setError(null);
    } else {
      audio.play('ui-error');
      setError({ text: r.message ?? 'No se pudo añadir.', conflict: r.conflict });
    }
  };

  return (
    <div class="tr-study__side tr-study__side--wide" data-testid="rep-root">
      {(['w', 'b'] as const).map((c) => {
        const list = repertoire.lines(c);
        return (
          <section key={c} class="tr-group" aria-label={`Repertorio con ${COLOR_NAME[c].toLowerCase()}`}>
            <h2 class="tr-group__title display">
              <i class={`tr-dot tr-dot--${c}`} aria-hidden="true" />
              Con {COLOR_NAME[c].toLowerCase()}
              <span class="tr-group__count tabular">{list.length}</span>
            </h2>
            {list.length === 0 ? (
              <p class="tr-dim">Sin líneas todavía.</p>
            ) : (
              <ul class="tr-replist" data-testid={`rep-list-${c}`}>
                {list.map((l) => (
                  <LineRow key={l.id} line={l} />
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <section class="tr-addline panel" aria-label="Añadir línea">
        <h3 class="tr-presets__title display">Añadir una línea</h3>
        <p class="tr-dim">
          Pega las jugadas en notación algebraica (inglesa o con números: «1.e4 c6 2.d4 d5») o constrúyela en el{' '}
          <button type="button" class="tr-link" onClick={props.onExplore}>
            Explorador
          </button>
          .
        </p>
        <ColorToggle value={color} onChange={setColor} testPrefix="rep-add-color" />
        <input class="tr-input" placeholder="Nombre (opcional)" value={name} maxLength={120} data-testid="rep-add-name" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <textarea
          class="tr-input tr-input--area"
          placeholder="1.e4 c6 2.d4 d5 3.e5 Bf5"
          value={text}
          rows={3}
          data-testid="rep-add-moves"
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
        {error ? (
          <p class="tr-alert" role="alert" data-testid="rep-add-error">
            {error.text}
          </p>
        ) : null}
        <div class="tr-actions">
          <Button variant="lime" block testId="rep-add-submit" disabled={text.trim() === ''} onClick={() => add(false)}>
            Añadir
          </Button>
          {error?.conflict ? (
            <Button variant="ghost" block testId="rep-add-force" onClick={() => add(true)}>
              Añadir de todos modos
            </Button>
          ) : null}
        </div>
      </section>

      <section class="tr-addline panel" aria-label="Repertorio recomendado">
        <h3 class="tr-presets__title display">Repertorio recomendado</h3>
        <p class="tr-dim">
          {presetCount > 0 ? `Tienes ${presetCount} de sus ${PRESET_LINES.length} líneas.` : `${PRESET_LINES.length} líneas de club comprobadas con Stockfish.`} {PRESET_TEXT.w}{' '}
          {PRESET_TEXT.b}
        </p>
        <div class="tr-actions">
          <Button
            variant="violet"
            block
            testId="rep-presets-add"
            disabled={presetCount >= PRESET_LINES.length}
            onClick={() => {
              const n = repertoire.addPresets('both');
              toast(n > 0 ? `${n} líneas añadidas` : 'Ya las tenías todas', 'good');
            }}
          >
            Añadir el recomendado
          </Button>
          <Button
            variant="ghost"
            block
            testId="rep-presets-remove"
            disabled={presetCount === 0}
            onClick={() => {
              for (const l of repertoire.lines().filter((x) => x.source === 'preset')) repertoire.removeLine(l.id);
              toast('Líneas recomendadas quitadas', 'info');
            }}
          >
            Quitar el recomendado
          </Button>
        </div>
      </section>
    </div>
  );
}

// ── Explorador ───────────────────────────────────────────────────────────────

function ExploreTab(props: { impl: RefObject<HookImpl>; book: OpeningBook | null; bookError: boolean; onRetry: () => void }) {
  const { book } = props;
  const boardRef = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [query, setQuery] = useState('');
  const [addColor, setAddColor] = useState<RepertoireColor>(workColor.value);
  const [addMsg, setAddMsg] = useState<{ text: string; tone: 'good' | 'bad'; conflict: boolean } | null>(null);
  void repertoireState.value;

  const moves = line.slice(0, cursor);
  const rules = new Rules();
  const records: MoveRecord[] = [];
  for (const u of moves) {
    const m = uciToMove(u);
    const rec = m ? rules.play(m) : null;
    if (!rec) break;
    records.push(rec);
  }
  const fen = rules.fen();
  const explored = book ? book.explore(moves) : null;

  const stateRef = useRef({ line, cursor });
  stateRef.current = { line, cursor };

  const play = (move: MoveInput): string => {
    const { line: l, cursor: c } = stateRef.current;
    const r = new Rules();
    for (const u of l.slice(0, c)) {
      const m = uciToMove(u);
      if (m) r.play(m);
    }
    if (!move.promotion && r.needsPromotion(move.from, move.to)) {
      setPromo({ from: move.from, to: move.to });
      return 'promotion';
    }
    const rec = r.play(move);
    if (!rec) {
      audio.play('illegal');
      return 'illegal';
    }
    haptic('move');
    // Si es la misma jugada que ya venía después, solo avanza; si no, la línea se corta aquí.
    const nextLine = l[c] === rec.uci ? l : [...l.slice(0, c), rec.uci];
    setLine(nextLine);
    setCursor(c + 1);
    setAddMsg(null);
    return 'played';
  };

  const [orient, setOrient] = useState<'w' | 'b'>('w');
  const stage = useStudyStage(boardRef, orient, (from, to) => {
    play({ from, to });
  });

  useEffect(() => {
    if (!stage) return;
    const last = records[records.length - 1];
    stage.setPositionFromFen(fen);
    stage.setHighlights({ lastMove: last ? { from: last.from, to: last.to } : null, check: checkSquare(fen), premove: null });
    stage.setArrows([]);
    stage.setInteraction(promo ? NO_INTERACTION : { color: 'both', legalMovesFrom: (sq: Square) => rules.legalMovesFrom(sq), premoveFor: null });
  }, [stage, fen, promo]);

  props.impl.current.state = () => ({
    explorer: { moves: stateRef.current.line.slice(0, stateRef.current.cursor), opening: explored?.opening ?? null, continuations: explored?.continuations.length ?? 0 },
  });
  props.impl.current.move = (uci) => {
    const m = uciToMove(uci);
    return m ? play(m) : 'invalid';
  };
  props.impl.current.expected = () => null;

  const results = book && query.trim() ? book.search(query, 30) : [];

  const addLine = (force: boolean): void => {
    if (moves.length === 0) return;
    const name = explored?.opening?.name ?? '';
    const r = tryAddLine(addColor, moves, name, force, explored?.opening ? 'catalog' : 'custom');
    if (r.ok) {
      audio.play('ui-confirm');
      setAddMsg({ text: `Añadida a tu repertorio con ${COLOR_NAME[addColor].toLowerCase()}.`, tone: 'good', conflict: false });
    } else {
      audio.play('ui-error');
      setAddMsg({ text: r.message ?? 'No se pudo añadir.', tone: 'bad', conflict: r.conflict });
    }
  };

  const sanText = records.map((r, i) => (i % 2 === 0 ? `${i / 2 + 1}.${r.san}` : r.san)).join(' ');

  return (
    <>
      <div class="tr-study__board">
        <div class="tr-board" ref={boardRef} data-testid="opening-explore-board">
          {promo ? (
            <StudyPromotion
              stage={stage}
              host={boardRef}
              to={promo.to}
              color={rules.turn()}
              onPick={(p: PromotionPiece | null) => {
                const pending = promo;
                setPromo(null);
                if (p && pending) play({ ...pending, promotion: p });
                else stage?.clearSelection();
              }}
            />
          ) : null}
        </div>
        <div class="tr-nav" role="group" aria-label="Moverse por la línea">
          <button type="button" class="tr-nav__btn" data-testid="opening-reset" aria-label="Posición inicial" disabled={cursor === 0} onClick={() => setCursor(0)}>
            ⏮
          </button>
          <button type="button" class="tr-nav__btn" data-testid="opening-back" aria-label="Atrás" disabled={cursor === 0} onClick={() => setCursor(cursor - 1)}>
            ◀
          </button>
          <button type="button" class="tr-nav__btn" data-testid="opening-forward" aria-label="Adelante" disabled={cursor >= line.length} onClick={() => setCursor(cursor + 1)}>
            ▶
          </button>
          <button type="button" class="tr-nav__btn" data-testid="opening-flip" aria-label="Girar el tablero" onClick={() => setOrient(orient === 'w' ? 'b' : 'w')}>
            ⇅
          </button>
        </div>
      </div>
      <div class="tr-study__side">
        <section class="tr-opening panel">
          <span class="tr-opening__eco tabular">{explored?.opening?.eco ?? (moves.length === 0 ? '' : '—')}</span>
          <h2 class="tr-opening__name" data-testid="opening-name">
            {props.bookError ? 'Sin base de aperturas' : !book ? 'Cargando aperturas…' : (explored?.opening?.name ?? (moves.length === 0 ? 'Posición inicial' : 'Sin nombre conocido'))}
          </h2>
          <p class="tr-dim tabular" data-testid="opening-moves">
            {sanText || 'Mueve las piezas de los dos bandos o elige una continuación.'}
          </p>
          {props.bookError ? (
            <Button size="small" variant="violet" onClick={props.onRetry}>
              Reintentar
            </Button>
          ) : null}
          {explored && !explored.inBook && moves.length > 0 ? <p class="tr-dim">Fuera de la base: aquí ya no hay teoría con nombre.</p> : null}
        </section>

        {explored && explored.continuations.length > 0 ? (
          <section class="tr-conts" aria-label="Continuaciones conocidas">
            <h3 class="tr-idea__title">Continuaciones</h3>
            <ul class="tr-conts__list">
              {explored.continuations.map((c) => (
                <li key={c.uci}>
                  <button type="button" class="tr-cont" data-testid={`opening-cont-${c.uci}`} onClick={() => {
                    const m = uciToMove(c.uci);
                    if (m) play(m);
                  }}>
                    <b class="tr-cont__san tabular">{numberedSan(moves.length, c.san)}</b>
                    <span class={`tr-cont__name${c.named ? '' : ' is-dim'}`}>{c.named ? c.name : `→ ${c.name}`}</span>
                    <span class="tr-cont__eco tabular">{c.eco}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section class="tr-addline panel" aria-label="Añadir al repertorio">
          <ColorToggle value={addColor} onChange={setAddColor} testPrefix="opening-add-color" />
          <Button variant="lime" block testId="opening-add-line" disabled={moves.length === 0} onClick={() => addLine(false)}>
            Añadir esta línea a mi repertorio
          </Button>
          {addMsg ? (
            <p class={addMsg.tone === 'good' ? 'tr-ok' : 'tr-alert'} data-testid="opening-add-msg" role="status">
              {addMsg.text}{' '}
              {addMsg.tone === 'good' ? (
                <button type="button" class="tr-link" onClick={() => go({ name: 'openings', tab: 'rep' }, { replace: true })}>
                  Ver mi repertorio
                </button>
              ) : null}
            </p>
          ) : null}
          {addMsg?.conflict ? (
            <Button variant="ghost" block testId="opening-add-force" onClick={() => addLine(true)}>
              Añadir de todos modos
            </Button>
          ) : null}
        </section>

        <section class="tr-search panel" aria-label="Buscar apertura">
          <input
            class="tr-input"
            type="search"
            placeholder="Buscar apertura: «caro kann», «siciliana najdorf», «B12»…"
            value={query}
            data-testid="opening-search"
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          />
          {query.trim() && book ? (
            results.length === 0 ? (
              <p class="tr-dim">Nada con ese nombre.</p>
            ) : (
              <ul class="tr-conts__list tr-search__list" data-testid="opening-search-results">
                {results.map((l) => (
                  <li key={l.index}>
                    <button
                      type="button"
                      class="tr-cont"
                      data-testid={`opening-result-${l.index}`}
                      onClick={() => {
                        audio.play('select');
                        setLine([...l.moves]);
                        setCursor(l.moves.length);
                        setAddMsg(null);
                      }}
                    >
                      <span class="tr-cont__name">{l.name}</span>
                      <span class="tr-cont__eco tabular">{l.eco}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </section>
      </div>
    </>
  );
}

