// HUD de la partida: barras de jugador (nombre, trofeos, capturas, reloj) y burbuja de emote.
import { useEffect, useState } from 'preact/hooks';
import { PlayerElo, TrophyIcon } from '../../components';
import { EmoteIcon } from '../../components/emotes';
import type { EmoteShow, NetView } from '../../game/controller';
import { formatClock, groupCaptured, linkQuality, materialLead } from '../../game/format';
import { FRENZY_MS, type Color, type PieceType, type PlayerInfo } from '../../../shared/types';
import { PieceGlyph } from './pieces';

export const EMOTE_BUBBLE_MS = 2_500;

export function Clock(props: { color: Color; ms: number; running: boolean }) {
  const frenzy = props.ms < FRENZY_MS;
  const text = formatClock(props.ms);
  const cls = ['match-clock', 'tabular'];
  if (props.running) cls.push('is-running');
  if (frenzy) cls.push('is-frenzy');
  // «1:00:35» (ritmo de torneo): una talla menos para que quepa en el mismo hueco.
  if (text.length > 5) cls.push('is-hours');
  return (
    <div class={cls.join(' ')} data-testid={`clock-${props.color}`} role="timer" aria-label={`Reloj ${props.color === 'w' ? 'de blancas' : 'de negras'}`}>
      <span class="match-clock__value">{text}</span>
    </div>
  );
}

/** Burbuja del emote: aparece al cambiar `show.key` y se va sola a los 2,5 s. */
export function EmoteBubble(props: { show: EmoteShow | null; side: 'me' | 'opp' }) {
  const [visible, setVisible] = useState<EmoteShow | null>(null);
  useEffect(() => {
    if (!props.show) return;
    setVisible(props.show);
    const t = setTimeout(() => setVisible(null), EMOTE_BUBBLE_MS);
    return () => clearTimeout(t);
  }, [props.show?.key]);
  if (!visible) return null;
  return (
    <div key={visible.key} class={`match-bubble match-bubble--${props.side}`} data-testid={`bubble-${props.side}`} aria-live="polite">
      <EmoteIcon id={visible.id} size={52} />
    </div>
  );
}

function LinkMeter(props: { net: NetView }) {
  const q = props.net.status === 'reconnecting' ? 'bad' : linkQuality(props.net.latencyMs);
  const label =
    q === 'good' ? 'Conexión buena' : q === 'fair' ? 'Conexión regular' : q === 'bad' ? 'Conexión mala' : 'Midiendo conexión';
  const bars = q === 'good' ? 3 : q === 'fair' ? 2 : q === 'bad' ? 1 : 0;
  return (
    <span class={`match-link match-link--${q}`} role="img" aria-label={label} title={label} data-testid="net-indicator">
      {[1, 2, 3].map((i) => (
        <i key={i} class={i <= bars ? 'is-on' : ''} style={{ height: `${3 + i * 3}px` }} />
      ))}
    </span>
  );
}

export function PlayerBar(props: {
  side: 'me' | 'opp';
  color: Color;
  player: PlayerInfo;
  clockMs: number;
  running: boolean;
  /** Piezas que ESTE jugador ha capturado. */
  captured: PieceType[];
  material: number;
  net?: NetView | null;
  emote: EmoteShow | null;
  thinking?: boolean;
}) {
  const lead = materialLead(props.material, props.color);
  const victims: Color = props.color === 'w' ? 'b' : 'w';
  const groups = groupCaptured(props.captured);
  return (
    <div class={`match-bar match-bar--${props.side} ${props.running ? 'is-turn' : ''}`} data-testid={`bar-${props.side}`}>
      <span class={`match-bar__side match-bar__side--${props.color}`} aria-hidden="true" />
      <div class="match-bar__info">
        <div class="match-bar__top">
          <span class="match-bar__name">{props.player.name}</span>
          <span class="match-bar__trophies tabular">
            <TrophyIcon size={14} />
            {props.player.trophies}
          </span>
          <PlayerElo info={props.player} compact testId={`elo-${props.side}`} class="match-bar__elo" />
          {props.net ? <LinkMeter net={props.net} /> : null}
          {props.thinking ? <span class="match-bar__thinking">pensando…</span> : null}
        </div>
        <div class="match-bar__caps" aria-label={`Capturas: ${props.captured.length}`}>
          {groups.map(([type, n]) => (
            <span key={type} class="match-bar__cap">
              {Array.from({ length: n }, (_, i) => (
                <PieceGlyph key={i} type={type} color={victims} size={15} />
              ))}
            </span>
          ))}
          {lead > 0 ? <span class="match-bar__lead tabular">+{lead}</span> : null}
        </div>
      </div>
      <Clock color={props.color} ms={props.clockMs} running={props.running} />
      <EmoteBubble show={props.emote} side={props.side} />
    </div>
  );
}
