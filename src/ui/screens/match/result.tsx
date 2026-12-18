// Panel de resultado: veredicto, trofeos con contador, progreso de liga, desbloqueos, racha y tácticas.
import { useEffect, useState } from 'preact/hooks';
import { Button, EloTag, TrophyIcon } from '../../components';
import { EmoteIcon } from '../../components/emotes';
import { LeagueBadge } from '../../components/league';
import type { RematchState } from '../../game/controller';
import { OUTCOME_TITLES, reasonText, type Outcome } from '../../game/format';
import { MASTERY_NAMES, leagueFor, nextLeague, type MatchRewards } from '../../../meta';
import { TACTIC_INFO, type TacticId } from '../../../shared/tactics';
import type { GameResult } from '../../../shared/types';

/** Cuenta de `from` a `to` en `ms` (instantánea con movimiento reducido). */
function useCountUp(from: number, to: number, ms: number, instant: boolean): number {
  const [value, setValue] = useState(instant ? to : from);
  useEffect(() => {
    if (instant || from === to) {
      setValue(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number): void => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      setValue(Math.round(from + (to - from) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    // Arranca tras la entrada del panel.
    const delay = setTimeout(() => (raf = requestAnimationFrame(step)), 450);
    return () => {
      clearTimeout(delay);
      cancelAnimationFrame(raf);
    };
  }, [from, to, ms, instant]);
  return value;
}

/** +12 / −8 / ±0 (con signo menos tipográfico). */
function signedDelta(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0';
}

function rematchLabel(state: RematchState, bot: boolean): string {
  if (bot) return 'Revancha';
  switch (state) {
    case 'sent':
      return 'Esperando…';
    case 'received':
      return '¡Revancha!';
    case 'declined':
      return 'Sin revancha';
    case 'gone':
      return 'Rival fuera';
    default:
      return 'Revancha';
  }
}

const REMATCH_STATUS: Partial<Record<RematchState, string>> = {
  sent: 'Le pediste la revancha. Esperando a tu rival…',
  received: '¡Tu rival quiere la revancha!',
  declined: 'Tu rival no quiso revancha.',
  gone: 'Tu rival salió de la sala.',
};

export function ResultPanel(props: {
  result: GameResult;
  outcome: Outcome;
  rewards: MatchRewards | null;
  tactics: TacticId[];
  bot: boolean;
  rematch: RematchState;
  reducedMotion: boolean;
  onRematch: () => void;
  onHome: () => void;
  /** Abre el análisis con Stockfish (sin él, no sale el botón: p. ej. partida sin jugadas). */
  onAnalyze?: () => void;
  /** Hasta dónde seguiste tu repertorio de aperturas (null si no tienes repertorio para tu color). */
  repertoireNote?: string | null;
}) {
  const r = props.rewards;
  const before = r?.trophiesBefore ?? 0;
  const after = r?.trophiesAfter ?? 0;
  const shown = useCountUp(before, after, 900, props.reducedMotion);
  const delta = r?.trophiesDelta ?? 0;
  const league = leagueFor(shown);
  const next = nextLeague(shown);
  const span = next ? next.minTrophies - league.minTrophies : 1;
  const progress = next ? Math.max(0, Math.min(1, (shown - league.minTrophies) / span)) : 1;
  const newSet = new Set(r?.newTactics ?? []);
  const ups = new Map((r?.masteryUps ?? []).filter((u) => u.mastery >= 2).map((u) => [u.id, u.mastery]));
  const tone = props.outcome === 'win' ? 'gold' : props.outcome === 'loss' ? 'red' : 'cyan';
  const rematchDisabled = !props.bot && (props.rematch === 'sent' || props.rematch === 'declined' || props.rematch === 'gone');

  return (
    <div class={`match-result match-result--${props.outcome}`} data-testid="result-root" role="dialog" aria-modal="true" aria-labelledby="match-result-title">
      <div class="match-result__panel panel">
        <div class="match-result__scroll">
          <h2 id="match-result-title" class={`match-result__title display neon-text-${tone}`} data-testid="result-title">
            {OUTCOME_TITLES[props.outcome]}
          </h2>
          <p class="match-result__reason" data-testid="result-reason">
            {reasonText(props.result.reason, props.outcome)}
          </p>

          {props.repertoireNote ? (
            <p class="match-result__repertoire" data-testid="result-repertoire">
              <b>Apertura:</b> {props.repertoireNote}
            </p>
          ) : null}

          {r ? (
            <section class="match-result__trophies" aria-label="Trofeos">
              <div class="match-result__count">
                <TrophyIcon size={26} />
                <span class="match-result__total tabular display" data-testid="result-trophies">
                  {shown}
                </span>
                <span
                  class={`match-result__delta tabular ${delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : ''}`}
                  data-testid="result-delta"
                >
                  {signedDelta(delta)}
                </span>
              </div>
              {r.elo ? (
                <div class="match-result__elo" aria-label="Elo">
                  <EloTag rating={r.elo.after} provisional={r.elo.provisional} testId="result-elo" />
                  <span
                    class={`match-result__elo-delta tabular ${r.elo.delta > 0 ? 'is-up' : r.elo.delta < 0 ? 'is-down' : ''}`}
                    data-testid="result-elo-delta"
                  >
                    {signedDelta(r.elo.delta)}
                  </span>
                </div>
              ) : (
                <p class="match-result__note" data-testid="result-elo-unrated">
                  Sin Elo: la partida acabó antes de que movierais los dos.
                </p>
              )}
              <div class="match-result__league">
                <LeagueBadge league={league} size={34} />
                <div class="match-result__league-info">
                  <div class="match-result__league-name">{league.name}</div>
                  <div class="match-result__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                    <span class="match-result__bar-fill" style={{ transform: `scaleX(${progress})` }} />
                  </div>
                  <div class="match-result__league-next">
                    {next ? `Te faltan ${Math.max(0, next.minTrophies - shown)} para ${next.name}` : '¡Estás en la cima!'}
                  </div>
                </div>
              </div>
              {r.promoted ? (
                <p class="match-result__promo neon-text-gold display" data-testid="result-league-up">
                  ¡Subes a {r.leagueAfter.name}!
                </p>
              ) : null}
              {r.demoted ? <p class="match-result__demote">Bajas a {r.leagueAfter.name}. ¡A recuperarla!</p> : null}
              {delta === 0 && props.bot && props.outcome !== 'loss' ? (
                <p class="match-result__note">Este bot ya no te da trofeos: prueba un nivel más duro.</p>
              ) : null}
            </section>
          ) : (
            <p class="match-result__note">No pudimos guardar el resultado en este teléfono.</p>
          )}

          {r && r.unlocked.length > 0 ? (
            <section class="match-result__unlocks" aria-label="Desbloqueado">
              {r.unlocked.map((u) => (
                <div key={`${u.kind}-${u.id}`} class="match-result__unlock" data-testid="result-unlock">
                  {u.kind === 'emote' ? <EmoteIcon id={u.id} size={32} /> : <span class="match-result__swatch" aria-hidden="true" />}
                  <span>
                    <b>¡Nuevo {u.kind === 'emote' ? 'emote' : 'tablero'}!</b> {u.name}
                  </span>
                </div>
              ))}
            </section>
          ) : null}

          {r && r.streak >= 2 ? (
            <p class="match-result__streak" data-testid="result-streak">
              Racha de <b>{r.streak}</b> victorias seguidas
            </p>
          ) : null}

          <section class="match-result__tactics" aria-label="Tus tácticas de la partida">
            <h3 class="match-result__h3">Tus tácticas de la partida</h3>
            {props.tactics.length > 0 ? (
              <div class="match-result__chips">
                {props.tactics.map((id) => {
                  const isNew = newSet.has(id);
                  const up = ups.get(id);
                  return (
                    <span key={id} class={`match-result__chip ${isNew ? 'is-new' : ''} ${up ? 'is-up' : ''}`} data-testid="result-tactic">
                      {TACTIC_INFO[id]?.name ?? id}
                      {isNew ? <em>¡Nueva!</em> : null}
                      {up ? <em>{MASTERY_NAMES[up]}</em> : null}
                    </span>
                  );
                })}
              </div>
            ) : (
              <p class="match-result__note">Esta vez no hubo jugadas de libro. ¡La próxima!</p>
            )}
          </section>
        </div>

        {!props.bot && REMATCH_STATUS[props.rematch] ? (
          <p class={`match-result__rematch match-result__rematch--${props.rematch}`} data-testid="result-rematch-status" aria-live="polite">
            {REMATCH_STATUS[props.rematch]}
          </p>
        ) : null}
        <div class="match-result__actions">
          <Button
            variant={props.rematch === 'received' ? 'gold' : 'magenta'}
            block
            testId="result-rematch"
            disabled={rematchDisabled}
            class={props.rematch === 'received' ? 'match-result__rematch-hot' : undefined}
            onClick={props.onRematch}
          >
            {rematchLabel(props.rematch, props.bot)}
          </Button>
          <Button variant="ghost" block testId="result-home" onClick={props.onHome}>
            Inicio
          </Button>
          {props.onAnalyze ? (
            <Button variant="violet" block testId="result-analyze" class="match-result__analyze" onClick={props.onAnalyze}>
              Analizar partida
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
