// Escuadrón: los seis personajes con su retrato animado. Tocar una tarjeta cambia de pose y suena.
import { useEffect, useRef, useState } from 'preact/hooks';
import { mountPortrait, type PortraitHandle } from '../../../stage';
import { CHARACTERS, type ClipName } from '../../../shared/characters';
import type { BoardTheme } from '../../../shared/themes';
import type { Color, PieceType } from '../../../shared/types';
import { TopBar } from '../../components';
import { PieceGlyph } from '../../components/league';
import { audio, equippedTheme, haptic, reducedMotion } from '../../services';
import { CLIP_LABELS, MOVE_TEXT, PIECE_NAMES, nextClip, sfxForClip } from './data';
import './squad.css';

const ORDER: readonly PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const PORTRAIT_SIZE = 128;

/** Retrato animado. Se monta una vez; color, tema y pose se cambian sin remontar. */
function SquadPortrait(props: { piece: PieceType; color: Color; theme: BoardTheme; clip: ClipName; still: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<PortraitHandle | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const p = latest.current;
    try {
      handle.current = mountPortrait(el, { piece: p.piece, color: p.color, theme: p.theme, clip: p.clip, size: PORTRAIT_SIZE });
      if (p.still) handle.current.freeze(p.clip === 'idle' ? 'idle' : p.clip, 0.35);
    } catch {
      // Sin canvas el hueco queda vacío; la tarjeta sigue siendo legible.
      handle.current = null;
    }
    return () => {
      handle.current?.destroy();
      handle.current = null;
    };
  }, [props.piece, props.still]);

  useEffect(() => {
    handle.current?.setColor(props.color);
  }, [props.color]);
  useEffect(() => {
    handle.current?.setTheme(props.theme);
  }, [props.theme]);
  useEffect(() => {
    const h = handle.current;
    if (!h) return;
    if (props.still) h.freeze(props.clip, 0.35);
    else h.setClip(props.clip);
  }, [props.clip, props.still]);

  return <div ref={host} class="squad-card__portrait" style={{ width: `${PORTRAIT_SIZE}px`, height: `${PORTRAIT_SIZE}px` }} aria-hidden="true" />;
}

function SquadCard(props: { piece: PieceType; color: Color; theme: BoardTheme; still: boolean }) {
  const [clip, setClip] = useState<ClipName>('idle');
  const info = CHARACTERS[props.piece];
  const accent = props.theme.sides[props.color].accent;

  const onTap = (): void => {
    const next = nextClip(clip);
    setClip(next);
    audio.play(sfxForClip(props.piece, next) ?? 'select');
    haptic('select');
  };

  return (
    <button
      type="button"
      class="squad-card panel"
      data-testid={`squad-card-${props.piece}`}
      style={{ '--squad-accent': accent }}
      onClick={onTap}
      aria-label={`${info.name}, ${PIECE_NAMES[props.piece]}. Toca para cambiar de pose.`}
    >
      <span class="squad-card__top">
        <SquadPortrait piece={props.piece} color={props.color} theme={props.theme} clip={clip} still={props.still} />
        <span class="squad-card__id">
          <span class="squad-card__piece">
            <PieceGlyph piece={props.piece} size={18} />
            {PIECE_NAMES[props.piece]}
          </span>
          <span class="squad-card__name display">{info.name}</span>
          <span class="squad-card__role">{info.role}</span>
          <span class="squad-card__weapon">{info.weapon}</span>
        </span>
      </span>
      <span class="squad-card__moves">
        <b>Movimiento:</b> {MOVE_TEXT[props.piece]}
      </span>
      <span class="squad-card__blurb">{info.blurb}</span>
      <span class="squad-card__pose" data-testid={`squad-pose-${props.piece}`} aria-live="polite">
        {clip === 'idle' ? 'Toca para ver sus poses' : CLIP_LABELS[clip]}
      </span>
    </button>
  );
}

export function SquadScreen() {
  const [color, setColor] = useState<Color>('w');
  const theme = equippedTheme.value;
  const still = reducedMotion.value;

  const pick = (c: Color): void => {
    if (c === color) return;
    setColor(c);
    audio.play('ui-toggle');
    haptic('tap');
  };

  return (
    <div class="app-shell squad">
      <TopBar title="Tu escuadrón" tone="cyan" />
      <div class="squad__body">
        <div class="squad__controls">
          <div class="squad__side" role="group" aria-label="Bando">
            <button type="button" class={`squad__side-btn${color === 'w' ? ' is-on' : ''}`} aria-pressed={color === 'w'} data-testid="squad-side-w" onClick={() => pick('w')}>
              Claro
            </button>
            <button type="button" class={`squad__side-btn${color === 'b' ? ' is-on' : ''}`} aria-pressed={color === 'b'} data-testid="squad-side-b" onClick={() => pick('b')}>
              Oscuro
            </button>
          </div>
          <span class="squad__theme">
            Tema <b>{theme.name}</b>
          </span>
        </div>
        <p class="squad__hint">Seis guerreros, seis piezas. Toca a cualquiera y mira de qué es capaz.</p>
        {ORDER.map((p) => (
          <SquadCard key={p} piece={p} color={color} theme={theme} still={still} />
        ))}
      </div>
    </div>
  );
}
