// Centro de entrenamiento: las cuatro patas del jugador de club (táctica, finales, aperturas y análisis
// de tus propias partidas), cada una con lo que tienes pendiente hoy.
import { useEffect } from 'preact/hooks';
import { ENDGAME_CATALOG } from '../../../training/endgames';
import { TopBar } from '../../components';
import { go } from '../../nav';
import { audio, haptic, profile } from '../../services';
import { practice, practiceStore } from '../practice/state';
import { endgameProgress, endgameStore, repertoire, repertoireState } from './state';
import './training.css';

export { EndgameScreen, EndgamesListScreen } from './endgames';
export { OpeningsScreen } from './openings';
export { repertoireNoteForGame } from './state';

function Card(props: { testId: string; tone: string; area: string; title: string; text: string; stat: string; due?: number; onClick: () => void }) {
  return (
    <button
      type="button"
      class="tr-card panel"
      style={{ '--cat': `var(--${props.tone})` }}
      data-testid={props.testId}
      onClick={() => {
        audio.play('ui-open');
        haptic('tap');
        props.onClick();
      }}
    >
      <span class="tr-card__area">{props.area}</span>
      <span class="tr-card__title display">{props.title}</span>
      <span class="tr-card__text">{props.text}</span>
      <span class="tr-card__foot">
        <span class="tr-card__stat tabular">{props.stat}</span>
        {props.due ? <span class="tr-card__due tabular">{props.due} para hoy</span> : null}
      </span>
    </button>
  );
}

export function TrainingScreen() {
  useEffect(() => {
    audio.setMood('menu');
  }, []);
  const p = practice.value;
  void endgameProgress.value;
  void repertoireState.value;
  const mastered = endgameStore.masteredCount(ENDGAME_CATALOG.map((e) => e.id));
  const lines = repertoire.lines().length;
  const last = profile.value.history.find((m) => m.moves && m.color);

  return (
    <div class="app-shell tr-menu" data-testid="training-root">
      <TopBar title="Entrenar" tone="gold" />
      <div class="tr-menu__body">
        <p class="tr-lead">
          Para ganar a un veterano de club hacen falta las cuatro patas: calcular rápido, convertir los finales, salir bien de la apertura y aprender
          de tus propias partidas. Lo pendiente de hoy, primero.
        </p>
        <div class="tr-cards">
          <Card
            testId="training-practice"
            tone="lime"
            area="Táctica y cálculo"
            title="Ejercicios"
            text="Problemas reales a tu nivel, con repaso de los que fallas."
            stat={`Rating ${p.rating}`}
            due={practiceStore.dueReviewCount()}
            onClick={() => go({ name: 'practice' })}
          />
          <Card
            testId="training-endgames"
            tone="magenta"
            area="Finales y técnica"
            title="Finales"
            text="Lucena, Philidor, oposición, mates básicos… contra Stockfish a tope."
            stat={`${mastered}/${ENDGAME_CATALOG.length} dominados`}
            due={endgameStore.dueCount()}
            onClick={() => go({ name: 'endgames' })}
          />
          <Card
            testId="training-openings"
            tone="cyan"
            area="Aperturas"
            title="Aperturas"
            text="Tu repertorio con repaso espaciado, explorador con nombres y aviso de desviaciones."
            stat={lines > 0 ? `${lines} líneas` : 'Repertorio vacío'}
            due={lines > 0 ? repertoire.dueCount() : 0}
            onClick={() => go({ name: 'openings' })}
          />
          {last && last.moves && last.color ? (
            <Card
              testId="training-last-game"
              tone="violet"
              area="Análisis"
              title="Tu última partida"
              text={`Contra ${last.opponentName}: Stockfish marca tus errores y te deja reintentarlos.`}
              stat={`${Math.ceil(last.moves.split(' ').length / 2)} jugadas`}
              onClick={() => {
                const me = profile.value.name;
                const color = last.color as 'w' | 'b';
                const names = color === 'w' ? { w: me, b: last.opponentName } : { w: last.opponentName, b: me };
                go({ name: 'review', game: { moves: (last.moves as string).split(' '), startFen: last.startFen, myColor: color, names } });
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
