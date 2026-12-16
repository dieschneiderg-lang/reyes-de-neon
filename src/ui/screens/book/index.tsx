// Libro de tácticas: las 50 situaciones que celebra el juego, con tu progreso y tu maestría en cada una.
import { useState } from 'preact/hooks';
import { CATEGORY_NAMES, TACTIC_INFO, type TacticCategory, type TacticInfo } from '../../../shared/tactics';
import { TopBar } from '../../components';
import { audio, haptic, profile } from '../../services';
import { groupTactics, isFound, masteryView, summarize, type BookFilter } from './logic';
import './book.css';

/** Color de neón de cada categoría (variables de tokens.css). */
const CATEGORY_COLOR: Record<TacticCategory, string> = {
  especial: 'var(--cyan)',
  jaque: 'var(--gold)',
  mate: 'var(--red)',
  ataque: 'var(--orange)',
  linea: 'var(--violet)',
  material: 'var(--lime)',
  peon: 'var(--cyan)',
  final: 'var(--violet)',
  estilo: 'var(--magenta)',
};

const FILTERS: ReadonlyArray<{ id: BookFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'found', label: 'Descubiertas' },
  { id: 'missing', label: 'Por descubrir' },
];

const EMPTY_TEXT: Record<BookFilter, string> = {
  all: '',
  found: 'Aún no has descubierto ninguna. Sal a la arena y haz que algo pase.',
  missing: '¡Las tienes todas! Eres una enciclopedia con patas.',
};

const INTENSITY_NAMES = ['', 'Detalle sutil', 'Buena jugada', 'Gran jugada', 'Jugadón', 'Momento épico'];

function Bolts(props: { n: number }) {
  return (
    <span class="book-bolts" role="img" aria-label={`Intensidad ${props.n} de 5: ${INTENSITY_NAMES[props.n] ?? ''}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} viewBox="0 0 24 24" width="12" height="12" class={i <= props.n ? 'book-bolt is-on' : 'book-bolt'} aria-hidden="true">
          <path d="M13.5 2 5 13.5h6L9.5 22 19 9.8h-6.2L13.5 2Z" fill="currentColor" />
        </svg>
      ))}
    </span>
  );
}

function Lock() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" class="book-lock">
      <path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.5A1.5 1.5 0 0 1 20 11.500v8A1.5 1.5 0 0 1 18.500 21h-13A1.5 1.5 0 0 1 4 19.500v-8A1.5 1.5 0 0 1 5.500 10H7Zm2.500 0h5V7.500a2.500 2.500 0 0 0-5 0V10Z" fill="currentColor" />
    </svg>
  );
}

function Medal(props: { level: number }) {
  return <span class={`book-medal book-medal--${props.level}`} aria-hidden="true" />;
}

function TacticCard(props: { info: TacticInfo; count: number }) {
  const { info, count } = props;
  const found = count > 0;
  const m = masteryView(count);
  return (
    <li
      class={`book-card${found ? ' is-found' : ' is-missing'}`}
      data-testid={`tactic-${info.id}`}
      data-found={found ? 'true' : 'false'}
      style={{ '--cat': CATEGORY_COLOR[info.category] }}
    >
      <div class="book-card__head">
        <h3 class="book-card__name">{info.name}</h3>
        {found ? (
          <span class="book-card__count tabular" aria-label={`Conseguida ${count} veces`}>
            ×{count}
          </span>
        ) : (
          <span class="book-card__lock">
            <Lock />
            <span class="visually-hidden">Sin descubrir</span>
          </span>
        )}
      </div>
      <p class="book-card__desc">{info.description}</p>
      <div class="book-card__foot">
        <Bolts n={info.intensity} />
        {found ? (
          <span class="book-card__mastery">
            <Medal level={m.level} />
            {m.name}
          </span>
        ) : (
          <span class="book-card__mastery book-card__mastery--off">Por descubrir</span>
        )}
      </div>
      {found ? (
        <div class="book-card__progress">
          <div class="book-bar book-bar--thin" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(m.progress * 100)} aria-label="Progreso al siguiente nivel">
            <div class="book-bar__fill" style={{ transform: `scaleX(${m.progress})` }} />
          </div>
          <span class="book-card__next tabular">{m.label}</span>
        </div>
      ) : null}
    </li>
  );
}

export function BookScreen() {
  const [filter, setFilter] = useState<BookFilter>('all');
  const counts = profile.value.tactics;
  const sum = summarize(counts);
  const groups = groupTactics(counts, filter);
  const pct = sum.total > 0 ? sum.found / sum.total : 0;

  const choose = (f: BookFilter): void => {
    if (f === filter) return;
    setFilter(f);
    audio.play('ui-toggle');
    haptic('tap');
  };

  return (
    <div class="app-shell book">
      <TopBar title="Libro de tácticas" tone="gold" />
      <div class="book__body">
        <section class="book-sum panel" data-testid="book-progress">
          <div class="book-sum__row">
            <span class="book-sum__label">Descubiertas</span>
            <span class="book-sum__num display tabular" data-testid="book-progress-count">
              {sum.found}/{sum.total}
            </span>
          </div>
          <div class="book-bar" role="progressbar" aria-valuemin={0} aria-valuemax={sum.total} aria-valuenow={sum.found} aria-label="Tácticas descubiertas">
            <div class="book-bar__fill" style={{ transform: `scaleX(${pct})` }} />
          </div>
          <div class="book-sum__medals">
            <span class="book-sum__medal">
              <Medal level={3} /> Oro <b class="tabular">{sum.gold}</b>
            </span>
            <span class="book-sum__medal">
              <Medal level={2} /> Plata <b class="tabular">{sum.silver}</b>
            </span>
            <span class="book-sum__medal">
              <Medal level={1} /> Bronce <b class="tabular">{sum.bronze}</b>
            </span>
          </div>
          <p class="book-sum__tip">
            {sum.found === 0 ? 'Aquí aparece cada jugada que logres en partida. Las apagadas te dicen qué buscar.' : 'Repite una táctica para subir su medalla: bronce a la 1.ª, plata a las 10, oro a las 50.'}
          </p>
        </section>

        <div class="book__filters" role="group" aria-label="Filtrar tácticas">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              class={`book-filter${filter === f.id ? ' is-on' : ''}`}
              aria-pressed={filter === f.id}
              data-testid={`book-filter-${f.id}`}
              onClick={() => choose(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {groups.length === 0 ? <p class="book__empty">{EMPTY_TEXT[filter]}</p> : null}
        {groups.map((g) => (
          <section key={g.category} class="book-group" style={{ '--cat': CATEGORY_COLOR[g.category] }} aria-label={CATEGORY_NAMES[g.category]}>
            <h2 class="book-group__title display">
              <span>{g.name}</span>
              <span class="book-group__count tabular">
                {g.found}/{g.total}
              </span>
            </h2>
            <ul class="book-group__list">
              {g.items.map((info) => (
                <TacticCard key={info.id} info={TACTIC_INFO[info.id]} count={isFound(counts, info.id) ? (counts[info.id] ?? 0) : 0} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
