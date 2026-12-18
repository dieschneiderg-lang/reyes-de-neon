// Panel «Contra el bot»: nivel, color y a jugar.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, EloTag, Sheet, TrophyIcon } from '../../components';
import { BOT_ELO } from '../../../meta';
import { PieceGlyph } from '../../components/league';
import { go } from '../../nav';
import { audio, haptic, profile, store } from '../../services';
import { isStockfishLevel } from '../../../engine';
import { BOT_LEVEL_IDS, BOT_LEVELS, type BotLevel, type Color, type PieceType, type TimeControlId } from '../../../shared/types';

const LEVEL_PIECE: Record<BotLevel, PieceType> = {
  1: 'p',
  2: 'n',
  3: 'r',
  4: 'k',
  5: 'q',
  6: 'p',
  7: 'b',
  8: 'n',
  9: 'r',
  10: 'q',
};
const LEVEL_TONE: Record<BotLevel, string> = {
  1: 'lime',
  2: 'cyan',
  3: 'violet',
  4: 'magenta',
  5: 'gold',
  6: 'lime',
  7: 'cyan',
  8: 'orange',
  9: 'orange',
  10: 'magenta',
};

/** Frases con carácter para cada rival automático. */
const LEVEL_QUIPS: Record<BotLevel, string> = {
  1: '«¿Esto se come? Ah, que era mi dama…»',
  2: '«Salto, salto… ¿y ahora dónde estaba?»',
  3: '«Un despiste tuyo y te lo cobro con intereses.»',
  4: '«Ríndete ya y nos ahorramos el trámite.»',
  5: '«Ya he visto esta partida. Termina en mate.»',
  6: '«Desarrollo, enroco y luego ya veremos.»',
  7: '«Tu peón colgado me lo apunto en la libreta.»',
  8: '«Esa apertura la tengo estudiada. ¿Y tú?»',
  9: '«Primero el plan, luego las piezas.»',
  10: '«En el final te espero.»',
};

/** Orden del selector: de menos a más Elo (los números de nivel son solo identificadores). */
const LEVEL_ORDER: readonly BotLevel[] = [...BOT_LEVEL_IDS].sort((a, b) => BOT_ELO[a] - BOT_ELO[b]);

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
  const levels = LEVEL_ORDER.map((l) => BOT_LEVELS[l]);
  const listRef = useRef<HTMLDivElement>(null);
  // Al abrir, el nivel elegido la última vez queda a la vista (la lista se desplaza).
  useEffect(() => {
    if (!props.open) return;
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('.is-selected');
    if (!list || !el) return;
    // Solo se desplaza la lista (no el panel): el elegido, centrado si hace falta.
    const top = el.offsetTop - list.offsetTop;
    if (top + el.offsetHeight > list.clientHeight) list.scrollTop = top - (list.clientHeight - el.offsetHeight) / 2;
  }, [props.open]);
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
      <div class="home-bot__levels" role="radiogroup" aria-label="Nivel del bot" ref={listRef} data-testid="bot-levels">
        {levels.map((info) => {
          const preview = store.previewTrophies({
            mode: 'bot',
            botLevel: info.level,
            opponent: { name: info.name, trophies: 0 },
          });
          const selected = info.level === level;
          const sf = isStockfishLevel(info.level);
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
                <PieceGlyph piece={LEVEL_PIECE[info.level]} size={26} />
              </span>
              <span class="home-bot__info">
                <span class="home-bot__name display">
                  {info.name}
                  <EloTag rating={BOT_ELO[info.level]} compact testId={`bot-elo-${info.level}`} class="home-bot__elo" />
                  {sf ? (
                    <span class="home-bot__sf" title="Usa Stockfish: descarga ~2 MB la primera vez">
                      Stockfish · 2 MB
                    </span>
                  ) : null}
                </span>
                <span class="home-bot__blurb">{info.blurb}</span>
                {selected ? <span class="home-bot__quip">{LEVEL_QUIPS[info.level]}</span> : null}
                {sf && selected ? (
                  <span class="home-bot__note" data-testid={`bot-level-${info.level}-note`}>
                    La primera vez descarga el motor; luego funciona sin conexión.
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
