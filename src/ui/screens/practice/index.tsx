// Práctica: tu rating de ejercicios, la meta de hoy, el botón «Al azar» y los temas para elegir.
import { useEffect } from 'preact/hooks';
import {
  DAILY_GOAL_MS,
  DIFFICULTY_NAMES,
  bitCount,
  currentStreak,
  themeAccuracy,
  themesByGroup,
  todayStats,
  type Difficulty,
  type PuzzleThemeInfo,
} from '../../../practice';
import { BoardStyleToggle, Button, TopBar } from '../../components';
import { go } from '../../nav';
import { audio, boardStyle, haptic } from '../../services';
import { ClockIcon, FlameIcon, ShuffleIcon } from './icons';
import { fmtInt, indexError, loadIndex, practice, practiceStore, puzzleIndex } from './state';
import './practice.css';

export { PracticePlayScreen } from './play';

const DIFFICULTIES: Difficulty[] = ['easier', 'normal', 'harder'];

const GROUP_COLOR: Record<string, string> = {
  tacticas: 'var(--cyan)',
  mates: 'var(--red)',
  patrones: 'var(--magenta)',
  ataque: 'var(--orange)',
  peones: 'var(--lime)',
  finales: 'var(--violet)',
};

function ThemeRow(props: { info: PuzzleThemeInfo; count: number | null; accuracy: number | null }) {
  const { info } = props;
  return (
    <li>
      <button
        type="button"
        class="practice-theme"
        data-testid={`practice-theme-${info.id}`}
        onClick={() => {
          audio.play('ui-open');
          haptic('tap');
          go({ name: 'practice', play: { theme: info.id } });
        }}
      >
        <span class="practice-theme__body">
          <span class="practice-theme__name">{info.name}</span>
          <span class="practice-theme__desc">{info.description}</span>
        </span>
        <span class="practice-theme__meta">
          <span class="practice-theme__count tabular">{props.count === null ? '—' : fmtInt(props.count)}</span>
          {props.accuracy !== null ? (
            <span class={`practice-theme__acc tabular ${props.accuracy >= 70 ? 'is-good' : props.accuracy < 40 ? 'is-bad' : ''}`}>{props.accuracy}%</span>
          ) : (
            <span class="practice-theme__acc practice-theme__acc--off">nuevo</span>
          )}
        </span>
      </button>
    </li>
  );
}

/** Repasos de hoy: ejercicios fallados que vuelven a los 1, 3, 7, 16 y 35 días. */
function ReviewsCard(props: { due: number; queued: number }) {
  const { due, queued } = props;
  const sub =
    due > 0
      ? 'Ejercicios que fallaste: vuelven hasta que los clavas. No cambian tu rating.'
      : queued > 0
        ? `Nada pendiente hoy. ${queued} en la cola para los próximos días.`
        : 'Cuando falles un ejercicio, volverá aquí al día siguiente para que lo afiances.';
  return (
    <section class={`practice-reviews panel${due > 0 ? ' is-due' : ''}`} data-testid="practice-reviews" data-due={due}>
      <span class="practice-reviews__num display tabular">{due}</span>
      <span class="practice-reviews__text">
        <span class="practice-reviews__title">{due === 1 ? 'Repaso para hoy' : 'Repasos para hoy'}</span>
        <span class="practice-reviews__sub">{sub}</span>
      </span>
      <Button variant="violet" block testId="practice-reviews-start" disabled={due === 0} onClick={() => go({ name: 'practice', play: { theme: null, reviews: true } })}>
        Solo repasos
      </Button>
    </section>
  );
}

export function PracticeScreen() {
  useEffect(() => {
    audio.setMood('menu');
    if (!puzzleIndex.value) loadIndex();
  }, []);

  const s = practice.value;
  const now = Date.now();
  const today = todayStats(s, now);
  const streak = currentStreak(s, now);
  const idx = puzzleIndex.value;
  const total = idx?.total ?? 0;
  const played = bitCount(s.played);
  const clean = bitCount(s.clean);
  const minutes = Math.floor(today.ms / 60000);
  const goalPct = Math.min(1, today.ms / DAILY_GOAL_MS);
  const totalPct = total > 0 ? Math.min(1, played / total) : 0;

  const setDifficulty = (d: Difficulty): void => {
    if (d === s.difficulty) return;
    audio.play('ui-toggle');
    haptic('select');
    practiceStore.setDifficulty(d);
  };

  return (
    <div class="app-shell practice" data-testid="practice-root">
      <TopBar title="Práctica" tone="cyan" />
      <div class="practice__body">
        <div class="practice__main">
        <section class="practice-hero panel">
          <div class="practice-hero__rating">
            <span class="practice-hero__label">Tu rating de práctica</span>
            <span class="practice-hero__num display tabular neon-text-cyan" data-testid="practice-rating">
              {s.rating}
            </span>
            <span class="practice-hero__sub tabular">
              {s.games > 0 ? `${s.games} puntuados · ${Math.round((100 * s.wins) / s.games)}% a la primera · máx. ${s.peak}` : 'Empiezas en 1000: resuelve y sube'}
            </span>
          </div>
          <div class="practice-stats">
            <div class={`practice-stat ${streak > 0 ? 'is-hot' : ''}`} data-testid="practice-streak">
              <FlameIcon size={22} />
              <span class="practice-stat__num display tabular">{streak}</span>
              <span class="practice-stat__label">{streak === 1 ? 'día de racha' : 'días de racha'}</span>
            </div>
            <div class={`practice-stat ${today.goalReached ? 'is-done' : ''}`} data-testid="practice-today">
              <ClockIcon size={22} />
              <span class="practice-stat__num display tabular">
                {Math.min(minutes, 999)}
                <small>/15 min</small>
              </span>
              <span class="practice-stat__label">{today.goalReached ? '¡Meta de hoy cumplida!' : `hoy · ${today.count} ejercicios`}</span>
              <span class="practice-bar practice-bar--thin" aria-hidden="true">
                <span class="practice-bar__fill practice-bar__fill--lime" style={{ transform: `scaleX(${goalPct})` }} />
              </span>
            </div>
          </div>
          <div class="practice-total" data-testid="practice-total">
            <div class="practice-total__row">
              <span>Ejercicios jugados</span>
              <span class="tabular">
                <b>{fmtInt(played)}</b> / {total > 0 ? fmtInt(total) : '…'}
              </span>
            </div>
            <span class="practice-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={played} aria-label="Ejercicios jugados">
              <span class="practice-bar__fill" style={{ transform: `scaleX(${totalPct})` }} />
            </span>
            <span class="practice-total__tip">
              {played > 0 ? `${fmtInt(clean)} resueltos a la primera. ` : ''}A 15 minutos al día tienes ejercicios para todo un año.
            </span>
          </div>
        </section>

        <div class="practice-diff" role="radiogroup" aria-label="Dificultad">
          {DIFFICULTIES.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={s.difficulty === d}
              data-testid={`practice-diff-${d}`}
              class={`practice-diff__opt ${s.difficulty === d ? 'is-on' : ''}`}
              onClick={() => setDifficulty(d)}
            >
              {DIFFICULTY_NAMES[d]}
            </button>
          ))}
        </div>

        <Button
          size="big"
          variant="lime"
          block
          testId="practice-random"
          class="practice-random"
          onClick={() => go({ name: 'practice', play: { theme: null } })}
        >
          <ShuffleIcon size={28} />
          <span class="practice-random__text">
            Al azar
            <small>Cualquier táctica, sin pistas de cuál</small>
          </span>
        </Button>

        <ReviewsCard due={practiceStore.dueReviewCount()} queued={s.review.length} />

        {indexError.value ? (
          <p class="practice__error">
            No he podido cargar los ejercicios. ¿Sin conexión?{' '}
            <button type="button" class="practice__retry" onClick={loadIndex}>
              Reintentar
            </button>
          </p>
        ) : null}

        <div class="practice__style">
          <span class="practice__style-label">Tablero</span>
          <BoardStyleToggle style={boardStyle.value} />
        </div>
        </div>

        <div class="practice__topics">
        <h2 class="practice__heading display">Elige un tema</h2>
        {themesByGroup().map((g) => (
          <section key={g.id} class="practice-group" style={{ '--cat': GROUP_COLOR[g.id] }} aria-label={g.name}>
            <h3 class="practice-group__title display">{g.name}</h3>
            <ul class="practice-group__list">
              {g.themes.map((info) => (
                <ThemeRow key={info.id} info={info} count={idx ? (idx.themes[info.id] ?? 0) : null} accuracy={themeAccuracy(s, info.id)} />
              ))}
            </ul>
          </section>
        ))}
        <p class="practice__credit">Ejercicios de la base abierta de Lichess (dominio público).</p>
        </div>
      </div>
    </div>
  );
}
