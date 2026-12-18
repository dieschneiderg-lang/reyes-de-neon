// Capas de la partida: intro VS, selector de coronación, reconexión, oferta de tablas, emotes y menú.
import { useEffect, useState } from 'preact/hooks';
import { Button, Sheet, TrophyIcon } from '../../components';
import { EmoteIcon } from '../../components/emotes';
import type { NetView } from '../../game/controller';
import { EMOTE_NAMES } from '../../../meta';
import type { BoardTheme } from '../../../shared/themes';
import { EMOTE_IDS, type Color, type EmoteId, type PlayerInfo, type PromotionPiece } from '../../../shared/types';
import { classicPieceSvg } from '../../../stage';
import { Portrait } from './portrait';
import { PIECE_NAMES_ES } from './pieces';

// ── Intro ────────────────────────────────────────────────────────────────────

export function Intro(props: {
  me: PlayerInfo;
  opp: PlayerInfo;
  myColor: Color;
  countdown: number | null;
  theme: BoardTheme;
  subtitle: string;
}) {
  const oppColor: Color = props.myColor === 'w' ? 'b' : 'w';
  const go = props.countdown === 0;
  return (
    <div class={`match-intro ${go ? 'is-go' : ''}`} data-testid="match-intro" role="status">
      {!go ? (
        <div class="match-intro__card panel">
          <div class="match-intro__player match-intro__player--opp">
            <Portrait piece="k" color={oppColor} size={84} theme={props.theme} clip="ready" />
            <span class="match-intro__name">{props.opp.name}</span>
            <span class="match-intro__trophies tabular">
              <TrophyIcon size={14} /> {props.opp.trophies}
            </span>
          </div>
          <div class="match-intro__vs display neon-text-gold">VS</div>
          <div class="match-intro__player match-intro__player--me">
            <Portrait piece="k" color={props.myColor} size={84} theme={props.theme} clip="ready" />
            <span class="match-intro__name">{props.me.name}</span>
            <span class="match-intro__trophies tabular">
              <TrophyIcon size={14} /> {props.me.trophies}
            </span>
          </div>
          <p class="match-intro__sub">{props.subtitle}</p>
        </div>
      ) : null}
      {props.countdown !== null ? (
        <div key={props.countdown} class={`match-intro__count display ${go ? 'neon-text-gold' : 'neon-text-cyan'}`}>
          {go ? '¡YA!' : props.countdown}
        </div>
      ) : null}
    </div>
  );
}

// ── Coronación ───────────────────────────────────────────────────────────────

const PROMO: PromotionPiece[] = ['q', 'r', 'b', 'n'];

const classicUrls = new Map<string, string>();
/** La pieza Staunton del tablero clásico como imagen (SVG en data URL, cacheado). */
function classicPieceUrl(color: Color, piece: PromotionPiece): string {
  const key = color + piece;
  let url = classicUrls.get(key);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(classicPieceSvg(color, piece))}`;
    classicUrls.set(key, url);
  }
  return url;
}

export function PromotionPicker(props: {
  rect: { x: number; y: number; width: number; height: number };
  arenaHeight: number;
  color: Color;
  theme: BoardTheme;
  /** Tablero clásico: piezas Staunton planas en vez de los guerreros de la arena. */
  classic?: boolean;
  onPick: (p: PromotionPiece | null) => void;
}) {
  const cell = Math.max(48, Math.round(props.rect.width));
  const total = cell * 4 + 44;
  // Normalmente hacia abajo desde la casilla (tu bando juega desde abajo); si no cabe, hacia arriba.
  const down = props.rect.y + total <= props.arenaHeight + 8;
  const top = down ? Math.max(0, props.rect.y) : Math.max(0, props.rect.y + props.rect.height - total);
  const left = Math.round(props.rect.x + props.rect.width / 2 - cell / 2);
  return (
    <div class="match-promo" data-testid="promo-root">
      <div class="match-promo__scrim" onClick={() => props.onPick(null)} />
      <div class={`match-promo__col panel ${down ? '' : 'is-up'}`} style={{ top: `${top}px`, left: `${left}px`, width: `${cell}px` }} role="menu" aria-label="Elige pieza para coronar">
        {PROMO.map((p) => (
          <button
            key={p}
            type="button"
            role="menuitem"
            class="match-promo__btn"
            style={{ height: `${cell}px` }}
            data-testid={`promo-${p}`}
            aria-label={`Coronar ${PIECE_NAMES_ES[p]}`}
            onClick={() => props.onPick(p)}
          >
            {props.classic ? (
              <img
                class="match-promo__classic"
                src={classicPieceUrl(props.color, p)}
                width={cell - 8}
                height={cell - 8}
                alt=""
                draggable={false}
              />
            ) : (
              <Portrait piece={p} color={props.color} size={cell - 4} theme={props.theme} clip="ready" />
            )}
          </button>
        ))}
        <button type="button" class="match-promo__cancel" aria-label="Cancelar coronación" onClick={() => props.onPick(null)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" style={{ stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round' }} />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ── Reconexión ───────────────────────────────────────────────────────────────

export function Reconnecting(props: { net: NetView }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = props.net.reconnectUntil === null ? null : Math.max(0, Math.ceil((props.net.reconnectUntil - now) / 1000));
  return (
    <div class="match-reconnect" role="alert" data-testid="reconnecting">
      <div class="match-reconnect__card panel">
        <span class="match-reconnect__spinner" aria-hidden="true" />
        <h2 class="display neon-text-magenta">Reconectando…</h2>
        <p>Se cortó el enlace con tu rival. Los relojes siguen corriendo.</p>
        {left !== null ? (
          <p class="match-reconnect__left tabular">
            Si la conexión no vuelve en <b>{left} s</b>, la partida se cierra por abandono.
          </p>
        ) : null}
      </div>
    </div>
  );
}

// ── Oferta de tablas ─────────────────────────────────────────────────────────

export function DrawOffer(props: { onAnswer: (accept: boolean) => void }) {
  return (
    <div class="match-offer panel" role="alertdialog" aria-label="Tu rival ofrece tablas" data-testid="draw-offer">
      <p class="match-offer__text">
        <b>Tu rival ofrece tablas.</b> ¿Firmas la paz?
      </p>
      <div class="match-offer__actions">
        <Button size="small" variant="lime" testId="draw-accept" onClick={() => props.onAnswer(true)}>
          Aceptar
        </Button>
        <Button size="small" variant="ghost" testId="draw-decline" onClick={() => props.onAnswer(false)}>
          Rechazar
        </Button>
      </div>
    </div>
  );
}

// ── Emotes ───────────────────────────────────────────────────────────────────

export function EmotePicker(props: {
  unlocked: readonly EmoteId[];
  muted: boolean;
  onSend: (id: EmoteId) => void;
  onToggleMute: () => void;
  onClose: () => void;
}) {
  const ids = EMOTE_IDS.filter((id) => props.unlocked.includes(id));
  return (
    <div class="match-emotes" data-testid="emote-picker">
      <div class="match-emotes__scrim" onClick={props.onClose} />
      <div class="match-emotes__panel panel" role="menu" aria-label="Emotes">
        <div class="match-emotes__grid">
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              class="match-emotes__btn"
              data-testid={`emote-${id}`}
              aria-label={EMOTE_NAMES[id]}
              onClick={() => props.onSend(id)}
            >
              <EmoteIcon id={id} size={40} />
            </button>
          ))}
        </div>
        {ids.length < EMOTE_IDS.length ? <p class="match-emotes__hint">Gana trofeos para desbloquear más caras de Chispa.</p> : null}
        <Toggle label="Silenciar emotes del rival" on={props.muted} onChange={props.onToggleMute} testId="emote-mute" />
      </div>
    </div>
  );
}

// ── Menú ─────────────────────────────────────────────────────────────────────

export function Toggle(props: { label: string; on: boolean; onChange: () => void; testId?: string }) {
  return (
    <button type="button" class="match-toggle" role="switch" aria-checked={props.on} data-testid={props.testId} onClick={props.onChange}>
      <span class="match-toggle__label">{props.label}</span>
      <span class={`match-toggle__track ${props.on ? 'is-on' : ''}`} aria-hidden="true">
        <span class="match-toggle__knob" />
      </span>
    </button>
  );
}

export function MatchMenu(props: {
  open: boolean;
  view: 'menu' | 'resign';
  online: boolean;
  playing: boolean;
  drawSent: boolean;
  sound: boolean;
  music: boolean;
  onClose: () => void;
  onView: (v: 'menu' | 'resign') => void;
  onDraw: () => void;
  onResign: () => void;
  onSound: () => void;
  onMusic: () => void;
}) {
  if (props.view === 'resign') {
    return (
      <Sheet open={props.open} onClose={props.onClose} title="¿Te rindes?">
        <p class="match-sheet__text">La partida contará como derrota. Aún puedes darle la vuelta…</p>
        <Button variant="red" block testId="match-resign-confirm" onClick={props.onResign}>
          Sí, me rindo
        </Button>
        <Button variant="ghost" block onClick={props.onClose}>
          Seguir peleando
        </Button>
      </Sheet>
    );
  }
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Menú de partida">
      {props.online ? (
        <Button variant="violet" block testId="match-draw" disabled={!props.playing || props.drawSent} onClick={props.onDraw}>
          {props.drawSent ? 'Tablas ofrecidas…' : 'Ofrecer tablas'}
        </Button>
      ) : null}
      <Button variant="red" block testId="match-resign" disabled={!props.playing} onClick={() => props.onView('resign')}>
        Rendirse
      </Button>
      <div class="match-sheet__toggles">
        <Toggle label="Sonido" on={props.sound} onChange={props.onSound} testId="toggle-sound" />
        <Toggle label="Música" on={props.music} onChange={props.onMusic} testId="toggle-music" />
      </div>
      <Button variant="ghost" block onClick={props.onClose}>
        Volver a la partida
      </Button>
    </Sheet>
  );
}
