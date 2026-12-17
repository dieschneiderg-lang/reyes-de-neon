// Panel «Contra el bot»: nivel, color y a jugar.
import { useState } from 'preact/hooks';
import { Button, EloTag, Sheet, TrophyIcon } from '../../components';
import { BOT_ELO } from '../../../meta';
import { PieceGlyph } from '../../components/league';
import { go } from '../../nav';
import { audio, haptic, profile, store } from '../../services';
import { BOT_LEVELS, type BotLevel, type Color, type PieceType, type TimeControlId } from '../../../shared/types';

const LEVEL_PIECE: Record<BotLevel, PieceType> = {
  1: 'p',
  2: 'n',
  3: 'r',
  4: 'k',
  5: 'q',
};
const LEVEL_TONE: Record<BotLevel, string> = {
  1: 'lime',
  2: 'cyan',
  3: 'violet',
  4: 'magenta',
  5: 'gold',
};

/** Frases con carácter para cada rival automático. */
const LEVEL_QUIPS: Record<BotLevel, string> = {
  1: '«¿Esto se come? Ah, que era mi dama…»',
  2: '«Salto, salto… ¿y ahora dónde estaba?»',
  3: '«Un despiste tuyo y te lo cobro con intereses.»',
  4: '«Ríndete ya y nos ahorramos el trámite.»',
  5: '«Ya he visto esta partida. Termina en mate.»',
};

type ColorChoice = Color | 'random';
const COLOR_CHOICES: ReadonlyArray<{ id: ColorChoice; label: string }> = [
  { id: 'w', label: 'Blancas' },
  { id: 'b', label: 'Negras' },
  { id: 'random', label: 'Al azar' },
];

function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
}

export function BotSheet(props: { open: boolean; onClose: () => void; timeControl: TimeControlId }) {
  const [level, setLevel] = useState<BotLevel>(profile.value.lastBotLevel);
  const [color, setColor] = useState<ColorChoice>('random');
  const levels = Object.values(BOT_LEVELS);
  // Se recalcula con cada render: depende de los trofeos actuales.
  void profile.value.trophies;

  const pickLevel = (l: BotLevel): void => {
    if (l === level) return;
    audio.play('select');
    haptic('select');
    setLevel(l);
  };

  const pickColor = (c: ColorChoice): void => {
    if (c === color) return;
    audio.play('ui-toggle');
    haptic('select');
    setColor(c);
  };

  const start = (): void => {
    store.setLastChoices({ botLevel: level, timeControl: props.timeControl });
    props.onClose();
    go({
      name: 'match',
      game: { mode: 'bot', level, timeControl: props.timeControl, color },
    });
  };

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Contra el bot">
      <div class="home-bot__levels" role="radiogroup" aria-label="Nivel del bot">
        {levels.map((info) => {
          const preview = store.previewTrophies({
            mode: 'bot',
            botLevel: info.level,
            opponent: { name: info.name, trophies: 0 },
          });
          const selected = info.level === level;
          return (
            <button
              key={info.level}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`bot-level-${info.level}`}
              class={`home-bot__level home-tone--${LEVEL_TONE[info.level]}${selected ? ' is-selected' : ''}`}
              onClick={() => pickLevel(info.level)}
            >
              <span class="home-bot__glyph">
                <PieceGlyph piece={LEVEL_PIECE[info.level]} size={30} />
              </span>
              <span class="home-bot__info">
                <span class="home-bot__name display">
                  {info.name}
                  <span class="home-bot__lvl"> · nivel {info.level}</span>
                  <EloTag rating={BOT_ELO[info.level]} compact testId={`bot-elo-${info.level}`} class="home-bot__elo" />
                </span>
                <span class="home-bot__blurb">{info.blurb}</span>
                <span class="home-bot__quip">{LEVEL_QUIPS[info.level]}</span>
                {info.level === 5 ? (
                  <span class="home-bot__note" data-testid="bot-level-5-note">
                    Descarga ~2 MB la primera vez (luego funciona sin conexión).
                  </span>
                ) : null}
              </span>
              <span
                class="home-bot__stakes tabular"
                aria-label={`Ganas ${preview.win} trofeos, pierdes ${Math.abs(preview.loss)}`}
              >
                <span class="home-bot__win">
                  <TrophyIcon size={14} /> {signed(preview.win)}
                </span>
                {preview.loss !== 0 ? <span class="home-bot__loss">{signed(preview.loss)}</span> : null}
              </span>
            </button>
          );
        })}
      </div>

      <div class="home-bot__colors" role="radiogroup" aria-label="Tu color">
        {COLOR_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={color === c.id}
            data-testid={`bot-color-${c.id}`}
            class={`home-bot__color${color === c.id ? ' is-selected' : ''}`}
            onClick={() => pickColor(c.id)}
          >
            <span class={`home-bot__swatch home-bot__swatch--${c.id}`} aria-hidden="true" />
            {c.label}
          </button>
        ))}
      </div>

      <Button variant="lime" size="big" block testId="bot-start" onClick={start}>
        ¡A jugar!
      </Button>
    </Sheet>
  );
}
