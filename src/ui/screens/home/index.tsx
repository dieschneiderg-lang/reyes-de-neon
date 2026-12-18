// Inicio: logotipo con el escuadrón vivo, tarjeta del jugador, ritmo y los botones de juego.
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, EloTag, TrophyIcon } from '../../components';
import { LeagueBadge } from '../../components/league';
import { go, type Route } from '../../nav';
import { audio, canInstall, elo, haptic, needsIosInstallHint, profile, promptInstall, store, toast } from '../../services';
import { leagueFor, nextLeague } from '../../../meta';
import { FLASH_TIME_CONTROLS, LONG_TIME_CONTROLS, TIME_CONTROLS, type TimeControlId } from '../../../shared/types';
import { BotSheet } from './bot-sheet';
import {
  BookIcon,
  BotIcon,
  CloseIcon,
  CrownMark,
  DownloadIcon,
  KeyIcon,
  LinkIcon,
  ProfileIcon,
  SettingsIcon,
  SquadIcon,
} from './icons';
import { Portrait, type PortraitRef } from './portrait';
import { TargetIcon } from '../practice/icons';
import { TrainIcon } from './icons';
import { practice } from '../practice/state';
import './home.css';

const IOS_HINT_KEY = 'rdn.home.iosHintDismissed';

function readIosHintDismissed(): boolean {
  try {
    return window.localStorage.getItem(IOS_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/** Tamaño de los retratos del héroe según el alto disponible (que no se coma la pantalla). */
function heroSize(): number {
  if (typeof window === 'undefined') return 96;
  // Lo que sobra tras logotipo, tarjeta, ritmos (dos filas), botones y menú (~640 px) se lo lleva el héroe, con tope.
  return Math.round(Math.min(140, Math.max(64, (window.innerHeight - 640) * 0.75)));
}

function Hero() {
  const size = heroSize();
  const refs = useRef<Partial<Record<'n' | 'k' | 'q', PortraitRef>>>({});
  const cheer = (piece: 'n' | 'k' | 'q'): void => {
    audio.play(piece === 'k' ? 'emote-corona' : 'sparkle');
    haptic('tap');
    refs.current[piece]?.burst('cheer');
  };
  return (
    <div class="home-hero">
      <button
        type="button"
        class="home-hero__slot home-hero__slot--side"
        aria-label="Saluda a Galope"
        onClick={() => cheer('n')}
      >
        <Portrait
          piece="n"
          color="w"
          clip="ready"
          size={Math.round(size * 0.82)}
          onReady={(r) => (refs.current.n = r)}
        />
      </button>
      <button type="button" class="home-hero__slot" aria-label="Saluda al rey" onClick={() => cheer('k')}>
        <Portrait piece="k" color="w" clip="idle" size={size} onReady={(r) => (refs.current.k = r)} />
      </button>
      <button
        type="button"
        class="home-hero__slot home-hero__slot--side"
        aria-label="Saluda a la dama"
        onClick={() => cheer('q')}
      >
        <Portrait
          piece="q"
          color="b"
          clip="ready"
          size={Math.round(size * 0.82)}
          onReady={(r) => (refs.current.q = r)}
        />
      </button>
    </div>
  );
}

function PlayerCard() {
  const p = profile.value;
  const e = elo.value;
  const league = leagueFor(p.trophies);
  const next = nextLeague(p.trophies);
  const span = next ? next.minTrophies - league.minTrophies : 1;
  const progress = next ? Math.min(1, Math.max(0, (p.trophies - league.minTrophies) / span)) : 1;
  return (
    <button
      type="button"
      class="home-player panel"
      data-testid="home-player"
      onClick={() => {
        audio.play('ui-open');
        haptic('tap');
        go({ name: 'profile' });
      }}
    >
      <LeagueBadge league={league} size={52} />
      <span class="home-player__body">
        <span class="home-player__row">
          <span class="home-player__name">{p.name}</span>
          <span class="home-player__trophies tabular">
            <TrophyIcon size={18} />
            {p.trophies}
          </span>
        </span>
        <span class="home-player__row">
          <span class="home-player__league" style={{ color: `var(--${league.accent})` }}>
            {league.name}
          </span>
          <EloTag rating={e.rating} provisional={e.provisional} testId="home-elo" />
        </span>
        <span class="home-player__bar" aria-hidden="true">
          <span
            class="home-player__fill"
            style={{
              transform: `scaleX(${progress})`,
              background: `var(--${league.accent})`,
            }}
          />
        </span>
        <span class="home-player__next">
          {next ? `${next.minTrophies - p.trophies} para ${next.name}` : '¡Estás en lo más alto!'}
        </span>
      </span>
    </button>
  );
}

/** Etiqueta corta de un ritmo largo para la fila de cuatro: «10 min», «15+10». */
function shortTag(id: TimeControlId): string {
  const tc = TIME_CONTROLS[id];
  const min = Math.round(tc.baseMs / 60_000);
  return tc.incMs > 0 ? `${min}+${Math.round(tc.incMs / 1000)}` : `${min} min`;
}

function TimeControlPicker(props: { value: TimeControlId; onChange: (id: TimeControlId) => void }) {
  const option = (id: TimeControlId) => {
    const tc = TIME_CONTROLS[id];
    const on = id === props.value;
    return (
      <button
        key={id}
        type="button"
        role="radio"
        aria-checked={on}
        aria-label={`${tc.name}: ${tc.tagline}`}
        data-testid={`tc-${id}`}
        class={`home-tc__opt${on ? ' is-selected' : ''}`}
        onClick={() => props.onChange(id)}
      >
        <span class="home-tc__name display">{tc.name}</span>
        <span class="home-tc__tag">{tc.pace === 'long' ? shortTag(id) : id === 'bala' ? '1 min' : tc.tagline}</span>
      </button>
    );
  };
  return (
    <div class="home-tc" role="radiogroup" aria-label="Ritmo de juego">
      <span class="home-tc__group" id="tc-flash">
        Relámpago
      </span>
      <div class="home-tc__row home-tc__row--flash" role="presentation">
        {FLASH_TIME_CONTROLS.map(option)}
      </div>
      <span class="home-tc__group home-tc__group--long" id="tc-long">
        Entrenamiento serio
      </span>
      <div class="home-tc__row home-tc__row--long" role="presentation">
        {LONG_TIME_CONTROLS.map(option)}
      </div>
    </div>
  );
}

const NAV: ReadonlyArray<{
  route: Route;
  testId: string;
  label: string;
  Icon: (p: { size?: number }) => JSX.Element;
}> = [
  {
    route: { name: 'squad' },
    testId: 'nav-squad',
    label: 'Escuadrón',
    Icon: SquadIcon,
  },
  {
    route: { name: 'book' },
    testId: 'nav-book',
    label: 'Tácticas',
    Icon: BookIcon,
  },
  {
    route: { name: 'profile' },
    testId: 'nav-profile',
    label: 'Perfil',
    Icon: ProfileIcon,
  },
  {
    route: { name: 'settings' },
    testId: 'nav-settings',
    label: 'Ajustes',
    Icon: SettingsIcon,
  },
];

function InstallStrip() {
  const [iosDismissed, setIosDismissed] = useState(readIosHintDismissed);
  if (canInstall.value) {
    return (
      <div class="home-install">
        <DownloadIcon size={20} />
        <span class="home-install__text">Instálalo y juega a pantalla completa</span>
        <Button
          size="small"
          variant="gold"
          testId="home-install"
          onClick={() => {
            void promptInstall().then((ok) => {
              if (ok) toast('¡Instalado! Búscalo en tu pantalla de inicio', 'good');
            });
          }}
        >
          Instalar
        </Button>
      </div>
    );
  }
  if (needsIosInstallHint && !iosDismissed) {
    return (
      <div class="home-install" data-testid="home-ios-hint">
        <DownloadIcon size={20} />
        <span class="home-install__text">
          Tenlo como app: en Safari, <b>Compartir → Añadir a pantalla de inicio</b>
        </span>
        <button
          type="button"
          class="home-install__close"
          aria-label="Cerrar pista"
          onClick={() => {
            audio.play('ui-close');
            try {
              window.localStorage.setItem(IOS_HINT_KEY, '1');
            } catch {
              // Sin almacenamiento: se oculta solo en esta visita.
            }
            setIosDismissed(true);
          }}
        >
          <CloseIcon size={18} />
        </button>
      </div>
    );
  }
  return null;
}

export function HomeScreen() {
  const [botOpen, setBotOpen] = useState(false);
  const tc = profile.value.lastTimeControl;

  useEffect(() => {
    audio.setMood('menu');
  }, []);

  const pickTc = (id: TimeControlId): void => {
    if (id === tc) return;
    audio.play('ui-toggle');
    haptic('select');
    store.setLastChoices({ timeControl: id });
  };

  return (
    <div class="app-shell home">
      <div class="home__scroll">
        <header class="home-head">
          <h1 class="home-logo display">
            <CrownMark size={44} />
            <span class="home-logo__text">
              <span class="neon-text-cyan">Reyes</span>
              <span class="home-logo__de">de</span>
              <span class="neon-text-magenta">Neón</span>
            </span>
          </h1>
          <Hero />
        </header>

        <PlayerCard />

        <section class="home-play" aria-label="Jugar">
          <TimeControlPicker value={tc} onChange={pickTc} />
          <Button size="big" block testId="home-challenge" onClick={() => go({ name: 'lobby', mode: 'host' })}>
            <LinkIcon size={26} />
            Retar a un amigo
          </Button>
          <div class="home-play__row">
            <Button variant="ghost" block testId="home-join" onClick={() => go({ name: 'lobby', mode: 'join' })}>
              <KeyIcon size={22} />
              Tengo un código
            </Button>
            <Button
              variant="violet"
              block
              testId="home-play-bot"
              onClick={() => {
                audio.play('ui-open');
                setBotOpen(true);
              }}
            >
              <BotIcon size={22} />
              Contra el bot
            </Button>
          </div>
          <div class="home-play__row">
            <Button variant="gold" block testId="home-practice" class="home-practice" onClick={() => go({ name: 'practice' })}>
              <TargetIcon size={24} />
              Práctica
              <span class="home-practice__rating tabular" aria-label="Tu rating de práctica">
                {practice.value.rating}
              </span>
            </Button>
            <Button variant="lime" block testId="home-training" class="home-training" onClick={() => go({ name: 'training' })}>
              <TrainIcon size={24} />
              Entrenar
            </Button>
          </div>
          <InstallStrip />
        </section>
      </div>

      <nav class="home-nav" aria-label="Menú">
        {NAV.map(({ route, testId, label, Icon }) => (
          <button
            key={testId}
            type="button"
            class="home-nav__item"
            data-testid={testId}
            onClick={() => {
              audio.play('ui-open');
              haptic('tap');
              go(route);
            }}
          >
            <Icon size={24} />
            <span class="home-nav__label">{label}</span>
          </button>
        ))}
      </nav>

      <BotSheet open={botOpen} onClose={() => setBotOpen(false)} timeControl={tc} />
    </div>
  );
}
