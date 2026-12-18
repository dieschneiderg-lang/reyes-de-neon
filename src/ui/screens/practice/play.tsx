// Un ejercicio tras otro en la misma arena que la partida: tablero vivo, coreografías de táctica,
// pista, solución y resultado con la variación de rating.
import { useEffect, useRef, useState } from 'preact/hooks';
import { PUZZLE_THEMES, SRS_INTERVALS, todayStats, DAILY_GOAL_MS } from '../../../practice';
import { Stage } from '../../../stage';
import type { PromotionPiece, Square } from '../../../shared/types';
import { BoardStyleToggle, Button, MoveList, TopBar } from '../../components';
import { audio, boardStyle, classicPalette, equippedTheme, haptic, keepAwake, reducedMotion, settings, toast } from '../../services';
import { back } from '../../nav';
import { PromotionPicker } from '../match/overlays';
import { PracticeController, type PracticeResultView } from './controller';
import { BulbIcon, CheckIcon, ClockIcon, EyeIcon, NextIcon } from './icons';
import { asTheme, bank, practice, practiceStore } from './state';
import './practice.css';

/** Tiempo sin tocar la pantalla a partir del cual deja de contar para la meta diaria. */
const IDLE_MS = 90_000;
const TICK_MS = 5_000;

function hookEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    return false;
  }
}

interface PracticeHook {
  state(): Record<string, unknown>;
  move(uci: string): string;
  solution(): string[];
  legal(): string[];
}

/** Qué pasa con el ejercicio en tus repasos (o null si nada que contar). */
function reviewNote(view: PracticeResultView): string | null {
  const ch = view.record?.srs;
  if (!ch) return null;
  switch (ch.kind) {
    case 'added':
    case 'reset':
      return 'Volverá mañana a tus repasos.';
    case 'promoted': {
      const days = SRS_INTERVALS[ch.box] ?? 1;
      return `Bien recordado: vuelve dentro de ${days} días.`;
    }
    case 'graduated':
      return '¡Aprendido! Sale de tus repasos.';
    default:
      return null;
  }
}

function ResultCard(props: { view: PracticeResultView; theme: string | null; onNext: () => void }) {
  const { view } = props;
  const rec = view.record;
  const delta = rec && rec.rated ? rec.delta : null;
  const note = reviewNote(view);
  const title = view.outcome === 'clean' ? '¡Resuelto!' : view.outcome === 'solved' ? 'Resuelto' : 'Fallado';
  const tone = view.outcome === 'clean' ? 'good' : view.outcome === 'solved' ? 'mid' : 'bad';
  return (
    <section class={`practice-result panel is-${tone}`} data-testid="practice-result" data-outcome={view.outcome} aria-live="polite">
      <div class="practice-result__head">
        <span class="practice-result__icon" aria-hidden="true">
          {view.outcome === 'revealed' ? <EyeIcon size={22} /> : <CheckIcon size={24} />}
        </span>
        <h2 class="practice-result__title display">{title}</h2>
        <span class={`practice-result__delta display tabular ${delta === null ? 'is-none' : delta >= 0 ? 'is-up' : 'is-down'}`} data-testid="practice-delta">
          {delta === null ? 'Sin puntuar' : `${delta >= 0 ? '+' : '−'}${Math.abs(delta)}`}
        </span>
      </div>
      {view.review || note ? (
        <p class="practice-result__review" data-testid="practice-review-note">
          {view.review ? (
            <span class="chip practice-result__review-chip" data-testid="practice-review-chip">
              Repaso
            </span>
          ) : null}
          <span>
            {view.review ? 'Repaso: no cambia tu rating. ' : ''}
            {note ?? ''}
          </span>
        </p>
      ) : null}
      <div class="practice-result__meta">
        <span class="chip tabular">Ejercicio {view.puzzle.rating}</span>
        {view.puzzle.themes.map((t) => (
          <span key={t} class={`chip practice-result__tag ${props.theme === t ? 'is-current' : ''}`}>
            {PUZZLE_THEMES[t].name}
          </span>
        ))}
      </div>
      <Button size="big" variant="lime" block testId="practice-next" onClick={props.onNext}>
        Siguiente
        <NextIcon size={26} />
        <kbd class="kbd-hint" aria-hidden="true">Espacio</kbd>
      </Button>
    </section>
  );
}

export function PracticePlayScreen(props: { theme: string | null; reviews?: boolean }) {
  const theme = asTheme(props.theme);
  const mode = props.reviews ? 'reviews' : theme ? 'new' : 'mixed';
  const arenaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const [ctl, setCtl] = useState<PracticeController | null>(null);
  const [arenaH, setArenaH] = useState(0);
  const [shake, setShake] = useState(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    const el = arenaRef.current;
    if (!el) return;
    const s = settings.value;
    let stage: Stage;
    try {
      stage = new Stage({
        container: el,
        theme: equippedTheme.value,
        orientation: 'w',
        audio,
        quality: s.quality,
        reducedMotion: reducedMotion.value,
        boardStyle: boardStyle.value,
        classicPalette: classicPalette.value,
      });
    } catch (err) {
      console.error('[practice] no se pudo crear la arena', err);
      toast('Tu navegador no puede dibujar la arena. Prueba con otro.', 'bad', 5000);
      return;
    }
    stageRef.current = stage;
    const controller = new PracticeController({
      stage,
      audio,
      bank,
      store: practiceStore,
      theme: mode === 'reviews' ? null : theme,
      mode,
      reducedMotion: () => reducedMotion.peek(),
    });
    const offs = [
      controller.events.on('attempt', ({ ok }) => {
        if (ok) haptic('move');
        else {
          haptic('error');
          setShake((n) => n + 1);
        }
      }),
      controller.events.on('done', ({ outcome }) => haptic(outcome === 'revealed' ? 'lose' : 'win')),
    ];
    setCtl(controller);
    void controller.next();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => setArenaH(el.clientHeight)) : null;
    ro?.observe(el);
    setArenaH(el.clientHeight);
    return () => {
      ro?.disconnect();
      for (const off of offs) off();
      controller.destroy();
      stage.destroy();
      stageRef.current = null;
    };
  }, []);

  // Ajustes en caliente, como en la partida.
  const boardTheme = equippedTheme.value;
  const quality = settings.value.quality;
  const motion = reducedMotion.value;
  useEffect(() => stageRef.current?.setTheme(boardTheme), [boardTheme]);
  useEffect(() => stageRef.current?.setQuality(quality), [quality]);
  useEffect(() => stageRef.current?.setReducedMotion(motion), [motion]);
  const style = boardStyle.value;
  const palette = classicPalette.value;
  useEffect(() => stageRef.current?.setBoardStyle(style), [style]);
  useEffect(() => stageRef.current?.setClassicPalette(palette), [palette]);

  // Teclado (escritorio): Espacio o Intro = siguiente ejercicio; H = pista.
  useEffect(() => {
    if (!ctl) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      // Sobre un botón o un campo, Intro/Espacio ya hacen lo suyo: no lo duplicamos.
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.isContentEditable)) return;
      if ((e.key === ' ' || e.key === 'Enter') && ctl.result.value) {
        e.preventDefault();
        void ctl.next();
      } else if ((e.key === 'h' || e.key === 'H') && ctl.status.value === 'turn' && ctl.hint.value?.to === undefined) {
        e.preventDefault();
        ctl.askHint();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctl]);

  // Tiempo de práctica de hoy (solo con la app delante y si has tocado algo hace poco).
  useEffect(() => {
    audio.setMood('menu');
    keepAwake(true);
    let last = Date.now();
    const touch = (): void => {
      last = Date.now();
    };
    window.addEventListener('pointerdown', touch, true);
    const id = window.setInterval(() => {
      if (document.hidden || Date.now() - last > IDLE_MS) return;
      practiceStore.addTime(TICK_MS);
      setTick((n) => n + 1);
    }, TICK_MS);
    return () => {
      keepAwake(false);
      window.clearInterval(id);
      window.removeEventListener('pointerdown', touch, true);
    };
  }, []);

  // Gancho de pruebas.
  useEffect(() => {
    if (!ctl || !hookEnabled()) return;
    const w = window as Window & { __rdnPractice?: PracticeHook };
    const hook: PracticeHook = {
      state: () => ctl.debug(),
      move: (uci) => ctl.tryUci(uci),
      solution: () => [...(ctl.puzzle.value?.moves ?? [])],
      legal: () => ctl.legalUcis(),
    };
    w.__rdnPractice = hook;
    return () => {
      if (w.__rdnPractice === hook) delete w.__rdnPractice;
    };
  }, [ctl]);

  const status = ctl?.status.value ?? 'loading';
  const puzzle = ctl?.puzzle.value ?? null;
  const me = ctl?.myColor.value ?? 'w';
  const feedback = ctl?.feedback.value ?? null;
  const hint = ctl?.hint.value ?? null;
  const promo = ctl?.promotion.value ?? null;
  const result = ctl?.result.value ?? null;
  const st = practice.value;
  const today = todayStats(st, Date.now());
  const stage = stageRef.current;

  const ring = (sq: Square, kind: 'from' | 'to') => {
    if (!stage) return null;
    const r = stage.squareRect(sq);
    return <span key={kind} class={`practice-hint practice-hint--${kind}`} style={{ left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` }} aria-hidden="true" />;
  };

  const title = mode === 'reviews' ? 'Solo repasos' : theme ? PUZZLE_THEMES[theme].name : 'Al azar';
  const sideText = me === 'w' ? 'Juegan blancas' : 'Juegan negras';
  const playing = status === 'turn' || status === 'reply' || status === 'opening';

  const pickPromotion = (p: PromotionPiece | null): void => {
    if (p) haptic('select');
    ctl?.choosePromotion(p);
  };

  return (
    <div class={`app-shell match practice-play practice-play--${style}`} data-testid="practice-board" data-status={status} data-board-style={style}>
      <TopBar
        title={title}
        tone={theme ? 'magenta' : 'cyan'}
        right={
          <span class="chip practice-play__rating tabular" data-testid="practice-rating" aria-label="Tu rating de práctica">
            {st.rating}
          </span>
        }
      />

      <div class="practice-play__info">
        <span class={`practice-side practice-side--${me}`} data-testid="practice-side">
          <span class="practice-side__dot" aria-hidden="true" />
          {puzzle ? sideText : 'Cargando…'}
        </span>
        <BoardStyleToggle style={style} compact />
      </div>

      <div key={`shake-${shake}`} class={`practice-play__feedback ${feedback ? `is-${feedback.tone}` : ''} ${shake > 0 && feedback?.tone === 'bad' ? 'is-shake' : ''}`} aria-live="polite" data-testid="practice-feedback">
        {status === 'loading'
          ? 'Buscando ejercicio…'
          : status === 'empty'
            ? 'No hay ejercicios de este tema.'
            : status === 'error'
              ? 'No he podido cargar los ejercicios.'
              : status === 'opening'
                ? 'Mira la jugada del rival…'
                : (feedback?.text ?? '')}
      </div>

      <div key="arena" class={`match-arena practice-play__arena ${shake > 0 ? `shake-${shake % 2}` : ''}`} ref={arenaRef}>
        {hint && stage ? (
          <>
            {ring(hint.from, 'from')}
            {hint.to ? ring(hint.to, 'to') : null}
          </>
        ) : null}
        {promo && stage ? (
          <PromotionPicker rect={stage.squareRect(promo.to)} arenaHeight={arenaH} color={me} theme={boardTheme} classic={style === 'classic'} onPick={pickPromotion} />
        ) : null}
        {status === 'empty' && mode === 'reviews' ? (
          <div class="practice-play__overlay">
            <Button variant="lime" testId="practice-reviews-done" onClick={() => back()}>
              Volver
            </Button>
          </div>
        ) : null}
        {status === 'error' ? (
          <div class="practice-play__overlay">
            <Button variant="gold" onClick={() => void ctl?.next()}>
              Reintentar
            </Button>
          </div>
        ) : null}
      </div>

      <MoveList records={ctl?.moves.value ?? []} variant="panel" class="practice-play__moves" testId="move-list" />
      {style === 'classic' ? <MoveList records={ctl?.moves.value ?? []} variant="strip" class="practice-play__strip" testId="move-strip" /> : null}

      <div class="practice-play__foot">
        {result ? (
          <ResultCard view={result} theme={theme} onNext={() => void ctl?.next()} />
        ) : (
          <>
          <p class="practice-play__session tabular">
            <span>
              Hoy <b>{today.count}</b> {today.count === 1 ? 'ejercicio' : 'ejercicios'}
            </span>
            <span class="practice-play__today" title="Tiempo de práctica de hoy">
              <ClockIcon size={14} />
              <b>{Math.floor(today.ms / 60000)}</b>/{Math.round(DAILY_GOAL_MS / 60000)} min
            </span>
            <span>
              Esta sesión <b>{ctl?.served.value ?? 0}</b>
            </span>
          </p>
          <div class="practice-play__actions">
            <Button variant="ghost" block testId="practice-hint" disabled={status !== 'turn' || (ctl?.hint.value?.to !== undefined)} onClick={() => ctl?.askHint()}>
              <BulbIcon size={22} />
              Pista
              <kbd class="kbd-hint" aria-hidden="true">H</kbd>
            </Button>
            <Button variant="ghost" block testId="practice-solution" disabled={!playing || status === 'reply'} onClick={() => ctl?.showSolution()}>
              <EyeIcon size={22} />
              Ver solución
            </Button>
          </div>
          </>
        )}
        {ctl?.repeating.value && !result ? <p class="practice-play__note">Ya los has jugado todos: repasamos alguno.</p> : null}
      </div>
    </div>
  );
}
