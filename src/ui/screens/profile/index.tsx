// Perfil: apodo, trofeos y liga, camino de trofeos, estadísticas, tema de tablero e historial.
import { useEffect, useState } from 'preact/hooks';
import { EMOTE_NAMES, LEAGUES, NAME_MAX_LENGTH, leagueFor, nextLeague, nextUnlock, sanitizeName, type MatchSummary } from '../../../meta';
import { BOARD_THEMES, BOARD_THEME_IDS, type BoardTheme, type BoardThemeId } from '../../../shared/themes';
import { BOT_LEVELS, TIME_CONTROLS } from '../../../shared/types';
import { Button, EloTag, Sheet, TopBar, TrophyIcon } from '../../components';
import { EmoteIcon } from '../../components/emotes';
import { LeagueBadge, leagueColorVar } from '../../components/league';
import { go } from '../../nav';
import { audio, elo, haptic, profile, store, toast } from '../../services';
import {
  OUTCOME_LABELS,
  eloSeries,
  leagueProgress,
  shortReason,
  sparkPoints,
  themeRequirement,
  timeAgo,
  unlocksInLeague,
  winRate,
} from './logic';
import './profile.css';

// ── Cabecera: apodo, trofeos, liga ────────────────────────────────────────────

function NameEditor() {
  const name = profile.value.name;
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);

  const commit = (): void => {
    const clean = sanitizeName(draft);
    if (!clean) {
      setDraft(name);
      if (draft.trim() !== '') toast('Ese apodo no vale. Prueba con otro.', 'bad');
      return;
    }
    setDraft(clean);
    if (clean !== name) {
      store.setName(clean);
      audio.play('ui-confirm');
      haptic('tap');
      toast('Apodo guardado', 'good');
    }
  };

  return (
    <label class="profile-name">
      <span class="profile-name__label">Tu apodo</span>
      <span class="profile-name__box">
        <input
          class="profile-name__input"
          data-testid="profile-name"
          type="text"
          value={draft}
          maxLength={NAME_MAX_LENGTH * 4}
          autocomplete="off"
          autocapitalize="words"
          spellcheck={false}
          enterkeyhint="done"
          aria-label="Tu apodo"
          onInput={(e) => setDraft((e.currentTarget as HTMLInputElement).value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
          }}
        />
        <span class="profile-name__count tabular">
          {Math.min(draft.length, NAME_MAX_LENGTH)}/{NAME_MAX_LENGTH}
        </span>
      </span>
    </label>
  );
}

function Header() {
  const p = profile.value;
  const league = leagueFor(p.trophies);
  const next = nextLeague(p.trophies);
  const idx = LEAGUES.findIndex((l) => l.id === league.id);
  const pct = leagueProgress(p.trophies, idx);
  return (
    <section class="profile-head panel" style={{ '--lg': leagueColorVar(league) }}>
      <div class="profile-head__top">
        <LeagueBadge league={league} size={76} />
        <div class="profile-head__info">
          <span class="profile-head__league display">{league.name}</span>
          <span class="profile-head__trophies" data-testid="profile-trophies">
            <TrophyIcon size={26} />
            <span class="display tabular">{p.trophies}</span>
          </span>
          <span class="profile-head__best tabular" data-testid="profile-best">
            Récord: {p.bestTrophies}
          </span>
        </div>
      </div>
      <div class="profile-head__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)} aria-label="Progreso en la liga">
        <div class="profile-head__fill" style={{ transform: `scaleX(${pct})` }} />
      </div>
      <p class="profile-head__next">
        {next ? (
          <>
            Te faltan <b class="tabular">{next.minTrophies - p.trophies}</b> para <b>{next.name}</b>
          </>
        ) : (
          'Has llegado a lo más alto. Defiende el trono.'
        )}
      </p>
      <NameEditor />
    </section>
  );
}

// ── Elo de partidas ───────────────────────────────────────────────────────────

const SPARK_W = 300;
const SPARK_H = 64;

/** Nota honesta sobre qué mide (y qué no) el Elo del juego. */
export function EloInfoSheet(props: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="¿Qué es mi Elo?">
      <div class="profile-eloinfo" data-testid="elo-info">
        <p>
          Es un número que mide tu nivel en las partidas de este juego. Sube cuando ganas y baja cuando pierdes, más o
          menos según lo fuerte que sea tu rival.
        </p>
        <p>
          Se calcula con <b>Glicko-2</b>, el mismo sistema que usa Lichess: empiezas en <b>1500</b> y, mientras el juego
          todavía no te conoce bien, sale con un <b>«?»</b> (rating provisional) y se mueve mucho. Tras unas cuantas
          partidas se asienta.
        </p>
        <p>
          Se guarda <b>solo en este teléfono</b> y se mide contra tus amigos y contra los bots (cada bot tiene un Elo fijo,
          estimado enfrentándolo a Stockfish). Todos los ritmos, del Bala al Torneo, cuentan para el mismo Elo (en el
          historial verás con qué ritmo jugaste cada partida).
        </p>
        <p>
          <b>No es comparable</b> con tu Elo de Lichess, Chess.com o la FIDE: cada sitio tiene su propia población de
          jugadores, su sistema y su punto de partida, y aquí la población sois tú, tus amigos y los bots.
        </p>
        <p class="profile-eloinfo__dim">
          Los trofeos son otra cosa: miden tu progreso y nunca bajan de golpe. El «Rating de práctica» de los ejercicios
          también va aparte.
        </p>
      </div>
      <Button variant="violet" block testId="elo-info-close" onClick={props.onClose}>
        Entendido
      </Button>
    </Sheet>
  );
}

function EloPanel() {
  const e = elo.value;
  const series = eloSeries(profile.value.history);
  const [info, setInfo] = useState(false);
  return (
    <section class="profile-sec profile-elo panel" data-testid="profile-elo-panel">
      <div class="profile-elo__top">
        <div class="profile-elo__main">
          <span class="profile-elo__label">Tu Elo</span>
          <span class="profile-elo__value display tabular" data-testid="profile-elo">
            {e.rating}
            {e.provisional ? <span class="profile-elo__q">?</span> : null}
          </span>
          <span class="profile-elo__sub">{e.provisional ? 'Provisional: aún te estamos midiendo' : 'Asentado'}</span>
        </div>
        <div class="profile-elo__facts">
          <span class="tabular" data-testid="profile-elo-peak">
            Pico: <b>{e.peak > 0 ? e.peak : '—'}</b>
          </span>
          <span class="tabular" data-testid="profile-elo-games">
            Con Elo: <b>{e.games}</b>
          </span>
          <span class="tabular">
            Margen: <b>±{Math.round(e.rd * 2)}</b>
          </span>
        </div>
      </div>
      {series.length >= 2 ? (
        <svg
          class="profile-elo__spark"
          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Evolución de tu Elo en las últimas ${series.length - 1} partidas: de ${series[0]} a ${series[series.length - 1]}`}
          data-testid="profile-elo-chart"
        >
          <polyline class="profile-elo__line" points={sparkPoints(series, SPARK_W, SPARK_H)} />
        </svg>
      ) : (
        <p class="profile-elo__empty">Juega unas partidas y aquí verás cómo evoluciona.</p>
      )}
      <button
        type="button"
        class="profile-elo__help"
        data-testid="elo-info-open"
        onClick={() => {
          audio.play('ui-open');
          setInfo(true);
        }}
      >
        ¿Qué es mi Elo?
      </button>
      <EloInfoSheet open={info} onClose={() => setInfo(false)} />
    </section>
  );
}

// ── Estadísticas ──────────────────────────────────────────────────────────────

function Stats() {
  const s = profile.value.stats;
  const rate = winRate(s.wins, s.games);
  const cells: Array<{ label: string; value: string; tone?: string; id: string }> = [
    { id: 'games', label: 'Partidas', value: String(s.games) },
    { id: 'wins', label: 'Victorias', value: String(s.wins), tone: 'lime' },
    { id: 'losses', label: 'Derrotas', value: String(s.losses), tone: 'red' },
    { id: 'draws', label: 'Tablas', value: String(s.draws) },
    { id: 'rate', label: '% victorias', value: rate === null ? '—' : `${rate}%`, tone: 'cyan' },
    { id: 'streak', label: 'Racha', value: String(s.streak), tone: 'gold' },
    { id: 'best', label: 'Mejor racha', value: String(s.bestStreak), tone: 'gold' },
    { id: 'mates', label: 'Mates', value: String(s.mates), tone: 'magenta' },
  ];
  return (
    <section class="profile-sec">
      <h2 class="profile-sec__title display">Tus números</h2>
      <div class="profile-stats">
        {cells.map((c) => (
          <div key={c.id} class={`profile-stat${c.tone ? ` profile-stat--${c.tone}` : ''}`} data-testid={`stat-${c.id}`}>
            <span class="profile-stat__value display tabular">{c.value}</span>
            <span class="profile-stat__label">{c.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// ── Miniatura de tablero 4×4 con los colores del tema ────────────────────────

const CELLS = Array.from({ length: 16 }, (_, i) => i);

function BoardThumb(props: { theme: BoardTheme; locked?: boolean }) {
  const { board, sides } = props.theme;
  return (
    <span class="profile-thumb" style={{ borderColor: board.frame, boxShadow: `0 0 10px ${board.frame}55` }} aria-hidden="true">
      {CELLS.map((i) => {
        const dark = (Math.floor(i / 4) + (i % 4)) % 2 === 1;
        // Dos fichas de muestra: una de cada bando, para ver también sus colores.
        const side = i === 9 ? sides.w : i === 6 ? sides.b : null;
        return (
          <span key={i} class="profile-thumb__cell" style={{ background: dark ? board.dark : board.light }}>
            {side ? <span class="profile-thumb__dot" style={{ background: side.body, borderColor: side.accent, boxShadow: `0 0 4px ${side.glow}` }} /> : null}
          </span>
        );
      })}
    </span>
  );
}

// ── Selector de tema ──────────────────────────────────────────────────────────

function ThemePicker() {
  const p = profile.value;
  return (
    <section class="profile-sec">
      <h2 class="profile-sec__title display">Tu tablero</h2>
      <div class="profile-themes">
        {BOARD_THEME_IDS.map((id) => {
          const theme = BOARD_THEMES[id];
          const owned = p.unlocked.themes.includes(id);
          const equipped = p.equipped.theme === id;
          const need = themeRequirement(id);
          const onPick = (): void => {
            if (!owned) {
              audio.play('ui-error');
              haptic('error');
              toast(`${theme.name} se desbloquea con ${need} trofeos`, 'info');
              return;
            }
            if (equipped) return;
            if (store.equipTheme(id as BoardThemeId)) {
              audio.play('ui-confirm');
              haptic('tap');
              toast(`Tablero ${theme.name} equipado`, 'good');
            }
          };
          return (
            <button
              key={id}
              type="button"
              class={`profile-theme${equipped ? ' is-equipped' : ''}${owned ? '' : ' is-locked'}`}
              data-testid={`theme-${id}`}
              data-equipped={equipped ? 'true' : 'false'}
              data-locked={owned ? 'false' : 'true'}
              aria-pressed={equipped}
              aria-label={`${theme.name}${equipped ? ', equipado' : owned ? '' : `, bloqueado: ${need} trofeos`}`}
              onClick={onPick}
            >
              <span class={owned ? 'profile-theme__thumb' : 'profile-theme__thumb is-dim'}>
                <BoardThumb theme={theme} />
                {owned ? null : (
                  <span class="profile-theme__lock">
                    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                      <path d="M7 10V7.500a5 5 0 0 1 10 0V10h1.500a1.500 1.500 0 0 1 1.500 1.500v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19.500v-8A1.500 1.500 0 0 1 5.500 10H7Zm2.500 0h5V7.500a2.500 2.500 0 0 0-5 0V10Z" fill="currentColor" />
                    </svg>
                  </span>
                )}
              </span>
              <span class="profile-theme__name">{theme.name}</span>
              <span class="profile-theme__state">
                {equipped ? (
                  <span class="profile-theme__tag">Equipado</span>
                ) : owned ? (
                  'Toca para equipar'
                ) : (
                  <span class="profile-theme__req">
                    <TrophyIcon size={14} /> {need}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ── Camino de trofeos ─────────────────────────────────────────────────────────

function Road() {
  const p = profile.value;
  const current = LEAGUES.findIndex((l) => l.id === leagueFor(p.trophies).id);
  const upcoming = nextUnlock(p.bestTrophies);
  return (
    <section class="profile-sec">
      <h2 class="profile-sec__title display">Camino de trofeos</h2>
      {upcoming ? (
        <p class="profile-road__next">
          Próximo premio: <b>{upcoming.item.kind === 'theme' ? `tablero ${upcoming.item.name}` : `emote ${upcoming.item.name}`}</b> a los <b class="tabular">{upcoming.minTrophies}</b> trofeos
          {upcoming.minTrophies > p.bestTrophies ? (
            <>
              {' '}
              (te faltan <b class="tabular">{upcoming.minTrophies - p.bestTrophies}</b>)
            </>
          ) : null}
          .
        </p>
      ) : (
        <p class="profile-road__next">Lo tienes todo desbloqueado. Eres leyenda.</p>
      )}
      <ol class="profile-road" data-testid="profile-road">
        {LEAGUES.map((league, i) => {
          const reached = p.trophies >= league.minTrophies;
          const here = i === current;
          const prizes = unlocksInLeague(i);
          return (
            <li
              key={league.id}
              class={`profile-lg${reached ? ' is-reached' : ''}${here ? ' is-here' : ''}`}
              style={{ '--lg': leagueColorVar(league) }}
              data-testid={`league-${league.id}`}
            >
              <div class="profile-lg__badge">
                <LeagueBadge league={league} size={48} />
              </div>
              <div class="profile-lg__body">
                <div class="profile-lg__head">
                  <span class="profile-lg__name">{league.name}</span>
                  {here ? <span class="profile-lg__you">Estás aquí</span> : null}
                </div>
                <span class="profile-lg__min tabular">
                  <TrophyIcon size={13} /> desde {league.minTrophies}
                </span>
                {prizes.length > 0 ? (
                  <ul class="profile-prizes">
                    {prizes.map((r) => {
                      const got = p.bestTrophies >= r.minTrophies;
                      return (
                        <li key={`${r.item.kind}-${r.item.id}`} class={`profile-prize${got ? ' is-got' : ''}`}>
                          <span class="profile-prize__icon">
                            {r.item.kind === 'emote' ? <EmoteIcon id={r.item.id} size={34} /> : <BoardThumb theme={BOARD_THEMES[r.item.id]} />}
                          </span>
                          <span class="profile-prize__text">
                            <span class="profile-prize__name">{r.item.kind === 'emote' ? EMOTE_NAMES[r.item.id] : `Tablero ${r.item.name}`}</span>
                            <span class="profile-prize__at tabular">{got ? 'Conseguido' : `${r.minTrophies} trofeos`}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {here ? (
                  <div class="profile-lg__bar" aria-hidden="true">
                    <div class="profile-lg__fill" style={{ transform: `scaleX(${leagueProgress(p.trophies, i)})` }} />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ── Historial ─────────────────────────────────────────────────────────────────

function signed(n: number): string {
  return n === 0 ? '±0' : n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

function modeLabel(m: MatchSummary): string {
  if (m.mode === 'bot') return m.botLevel ? `Bot ${BOT_LEVELS[m.botLevel].name}` : 'Bot';
  return 'Online';
}

/** Abre el análisis de una partida guardada (solo las que tienen jugadas: las antiguas no). */
function openReview(m: MatchSummary): void {
  if (!m.moves || !m.color) return;
  audio.play('ui-open');
  haptic('tap');
  const me = profile.value.name;
  const names = m.color === 'w' ? { w: me, b: m.opponentName } : { w: m.opponentName, b: me };
  go({ name: 'review', game: { moves: m.moves.split(' '), startFen: m.startFen, myColor: m.color, names } });
}

function History() {
  const list = profile.value.history;
  const now = Date.now();
  return (
    <section class="profile-sec">
      <h2 class="profile-sec__title display">Últimas partidas</h2>
      {list.length === 0 ? (
        <p class="profile-empty">Todavía no has jugado ninguna. La arena te espera.</p>
      ) : (
        <ul class="profile-hist" data-testid="profile-history">
          {list.map((m, i) => (
            <li key={`${m.at}-${i}`} class={`profile-match profile-match--${m.outcome}`}>
              <span class="profile-match__tag">{OUTCOME_LABELS[m.outcome]}</span>
              <span class="profile-match__body">
                <span class="profile-match__vs">vs {m.opponentName}</span>
                <span class="profile-match__sub">
                  {modeLabel(m)} · {TIME_CONTROLS[m.timeControl].name} · {shortReason(m.reason, m.outcome)}
                </span>
                <span class="profile-match__ago">
                  {timeAgo(m.at, now)}
                  {m.moves && m.color ? (
                    <button
                      type="button"
                      class="profile-match__analyze"
                      data-testid={`history-analyze-${i}`}
                      onClick={() => openReview(m)}
                    >
                      Analizar
                    </button>
                  ) : null}
                </span>
              </span>
              <span class="profile-match__deltas">
                <span class="profile-match__delta display tabular">
                  {signed(m.trophiesDelta)}
                  <TrophyIcon size={14} />
                </span>
                {typeof m.ratingDelta === 'number' ? (
                  <span
                    class={`profile-match__elo tabular${m.ratingDelta > 0 ? ' is-up' : m.ratingDelta < 0 ? ' is-down' : ''}`}
                    data-testid="history-elo-delta"
                    aria-label={`Elo ${signed(m.ratingDelta)}`}
                  >
                    {signed(m.ratingDelta)} <EloTag rating={m.ratingAfter} compact />
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ProfileScreen() {
  return (
    <div class="app-shell profile">
      <TopBar title="Tu perfil" tone="magenta" />
      <div class="profile__body">
        <Header />
        <EloPanel />
        <Stats />
        <ThemePicker />
        <Road />
        <History />
      </div>
    </div>
  );
}
