// Pantalla de partida: barras de jugador, la arena en el centro, acciones abajo y las capas encima
// (intro, coronación, menú, emotes, reconexión, resultado). La lógica vive en GameController.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createBotEngine } from '../../../engine';
import { BOT_ELO, DEFAULT_SETTINGS } from '../../../meta';
import { Stage } from '../../../stage';
import type { EmoteId, PromotionPiece, Square } from '../../../shared/types';
import { TIME_CONTROLS } from '../../../shared/types';
import { MoveList } from '../../components';
import { EmoteIcon } from '../../components/emotes';
import { GameController } from '../../game/controller';
import { outcomeFor } from '../../game/format';
import { go, resetTo, setBackGuard, type GameSetup } from '../../nav';
import { audio, boardStyle, classicPalette, equippedTheme, haptic, keepAwake, profile, reducedMotion, settings, store, toast } from '../../services';
import { PlayerBar } from './hud';
import { DrawOffer, EmotePicker, Intro, MatchMenu, PromotionPicker, Reconnecting } from './overlays';
import { ResultPanel } from './result';
import { repertoireNoteForGame } from '../training/state';
import './match.css';

/** Tiempo de dibujo por fotograma (ms, mediana) a partir del cual el teléfono se considera lento. */
const SLOW_FRAME_MS = 11;
let autoLowered = false;

/** Lo que se deja ver el final en la arena antes del panel de resultado. */
const RESULT_DELAY_MS = 1_200;
/** En el tablero clásico no hay cinemáticas: el panel llega casi enseguida (se ve la última jugada). */
const RESULT_DELAY_CLASSIC_MS = 650;

/** Volúmenes previos a silenciar desde el menú (para devolverlos tal cual). */
const lastVolumes = { sfx: DEFAULT_SETTINGS.sfxVolume, music: DEFAULT_SETTINGS.musicVolume };

/** Posición de partida solo para desarrollo y pruebas (`?fen=` en la URL). */
function devStartFen(): string | undefined {
  if (!import.meta.env.DEV || typeof window === 'undefined') return undefined;
  try {
    const fen = new URLSearchParams(window.location.search).get('fen');
    return fen && fen.trim() !== '' ? fen.trim() : undefined;
  } catch {
    return undefined;
  }
}

function hookEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    return false;
  }
}

interface RdnHook {
  state(): { phase: string; fen: string; turn: string; me: string; clocks: { w: number; b: number }; result: unknown; ply: number };
  move(uci: string): boolean;
  legal(): string[];
}

export function MatchScreen(props: { game: GameSetup }) {
  const arenaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const [ctl, setCtl] = useState<GameController | null>(null);
  const [menu, setMenu] = useState<{ open: boolean; view: 'menu' | 'resign' }>({ open: false, view: 'menu' });
  const [emotesOpen, setEmotesOpen] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [arenaH, setArenaH] = useState(0);

  // Arena + controlador: nacen y mueren con la pantalla.
  useEffect(() => {
    const el = arenaRef.current;
    if (!el) return;
    const s = settings.value;
    let stage: Stage;
    try {
      stage = new Stage({
        container: el,
        theme: equippedTheme.value,
        orientation: 'w',
        audio,
        quality: s.quality,
        reducedMotion: reducedMotion.value,
        boardStyle: boardStyle.value,
        classicPalette: classicPalette.value,
      });
    } catch (err) {
      console.error('[match] no se pudo crear la arena', err);
      toast('Tu navegador no puede dibujar la arena. Prueba con otro.', 'bad', 5000);
      return;
    }
    stageRef.current = stage;
    const controller = new GameController({
      setup: props.game,
      stage,
      audio,
      store,
      createBot: (level) => createBotEngine(level),
      startFen: devStartFen(),
    });
    const offs = [
      controller.events.on('move', ({ record, mine }) => {
        if (mine) haptic(record.captured ? 'capture' : 'move');
        else if (record.captured) haptic('capture');
        if (record.isCheck && !record.isCheckmate) haptic('check');
      }),
      controller.events.on('end', ({ outcome }) => {
        if (outcome === 'win') haptic('win');
        else if (outcome === 'loss') haptic('lose');
      }),
      controller.events.on('notice', ({ text, tone }) => toast(text, tone)),
      controller.events.on('newGame', () => {
        setShowResult(false);
        setMenu({ open: false, view: 'menu' });
      }),
    ];
    setCtl(controller);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => setArenaH(el.clientHeight)) : null;
    ro?.observe(el);
    setArenaH(el.clientHeight);
    return () => {
      ro?.disconnect();
      for (const off of offs) off();
      controller.destroy();
      stage.destroy();
      stageRef.current = null;
    };
  }, []);

  // Ajustes que cambian en caliente.
  const theme = equippedTheme.value;
  const quality = settings.value.quality;
  const motion = reducedMotion.value;
  useEffect(() => stageRef.current?.setTheme(theme), [theme]);
  useEffect(() => stageRef.current?.setQuality(quality), [quality]);
  useEffect(() => stageRef.current?.setReducedMotion(motion), [motion]);
  const style = boardStyle.value;
  const palette = classicPalette.value;
  useEffect(() => stageRef.current?.setBoardStyle(style), [style]);
  useEffect(() => stageRef.current?.setClassicPalette(palette), [palette]);
  const classic = style === 'classic';

  // Pantalla encendida, vuelta de segundo plano.
  useEffect(() => {
    keepAwake(true);
    const onVis = (): void => {
      if (!document.hidden) ctl?.resume();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      keepAwake(false);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ctl]);

  const phase = ctl?.phase.value ?? 'intro';
  const serial = ctl?.gameSerial.value ?? 0;

  // Red de seguridad de rendimiento: si el teléfono no da abasto en calidad alta,
  // se baja a calidad baja (como mucho una vez por sesión; se puede volver a subir en Ajustes).
  useEffect(() => {
    if (phase !== 'playing' || autoLowered || settings.peek().quality !== 'high') return;
    const samples: number[] = [];
    const id = window.setInterval(() => {
      const frameMs = stageRef.current?.debugState().frameMs ?? 0;
      if (frameMs > 0) samples.push(frameMs);
      if (samples.length < 12) return;
      window.clearInterval(id);
      const median = [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)] ?? 0;
      if (median > SLOW_FRAME_MS) {
        autoLowered = true;
        store.updateSettings({ quality: 'low' });
        toast('He bajado la calidad gráfica para que vaya fluido. Puedes cambiarla en Ajustes.', 'info', 4500);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [phase, serial]);

  // El panel de resultado entra tras ver el final en la arena.
  useEffect(() => {
    if (phase !== 'over') {
      setShowResult(false);
      return;
    }
    setEmotesOpen(false);
    setMenu((m) => ({ ...m, open: false }));
    // Tras un mate, la arena juega su cinemática (hasta ~2,5 s): el panel espera a que termine.
    // En los demás finales basta con ver la escena breve de celebración o derrota.
    const reason = ctl?.result.value?.reason;
    const delay =
      stageRef.current?.boardStyle === 'classic'
        ? RESULT_DELAY_CLASSIC_MS
        : reason === 'checkmate'
          ? motion
            ? 1500
            : 2700
          : reason === 'stalemate'
            ? 1700
            : RESULT_DELAY_MS;
    const t = setTimeout(() => setShowResult(true), delay);
    return () => clearTimeout(t);
  }, [phase, serial]);

  // Botón «atrás»: en partida pregunta si te rindes; al terminar, vuelve al inicio.
  useEffect(() => {
    if (!ctl) return;
    return setBackGuard(() => {
      if (ctl.phase.value === 'over') {
        resetTo({ name: 'home' });
        return true;
      }
      if (ctl.phase.value === 'playing') {
        audio.play('ui-open');
        setEmotesOpen(false);
        setMenu({ open: true, view: 'resign' });
        return true;
      }
      // En la intro todavía no hay nada que perder… salvo online, donde salir es abandonar.
      if (ctl.mode === 'online') {
        setMenu({ open: true, view: 'resign' });
        return true;
      }
      resetTo({ name: 'home' });
      return true;
    });
  }, [ctl]);

  // Gancho de pruebas.
  useEffect(() => {
    if (!ctl || !hookEnabled()) return;
    const w = window as Window & { __rdn?: RdnHook };
    const hook: RdnHook = {
      state: () => {
        const s = ctl.snapshot.value;
        const c = ctl.clocks.value;
        return {
          phase: ctl.phase.value,
          fen: s.fen,
          turn: s.turn,
          me: ctl.myColor.value,
          clocks: { w: c.w, b: c.b },
          result: ctl.result.value,
          ply: s.ply,
        };
      },
      move: (uci) => ctl.tryUci(uci),
      legal: () => ctl.legalUcis(),
    };
    w.__rdn = hook;
    return () => {
      if (w.__rdn === hook) delete w.__rdn;
    };
  }, [ctl]);

  const shell = (children: ComponentChildren) => (
    <div class={`app-shell match match--${style}`} data-testid="match-root" data-phase={phase} data-board-style={style}>
      {children}
    </div>
  );

  if (!ctl) {
    return shell(
      <>
        <div class="match-bar match-bar--placeholder" />
        <div key="arena" class="match-arena" ref={arenaRef} />
        <div class="match-bar match-bar--placeholder" />
        <div class="match-actions" />
      </>,
    );
  }

  const snap = ctl.snapshot.value;
  const clocks = ctl.clocks.value;
  const me = ctl.myColor.value;
  const opp = me === 'w' ? 'b' : 'w';
  const net = ctl.mode === 'online' ? ctl.net.value : null;
  const result = ctl.result.value;
  // Al terminar: hasta dónde seguiste tu repertorio de aperturas (si tienes uno para tu color).
  const repNote = useMemo(() => {
    if (!result) return null;
    const g = ctl.reviewData();
    return repertoireNoteForGame(g.moves, g.myColor, g.startFen);
  }, [result]);
  const promo = ctl.promotion.value;
  const drawState = ctl.drawState.value;
  const prof = profile.value;
  const myTurn = phase === 'playing' && snap.turn === me;
  const running = phase === 'playing' ? snap.running : null;
  const sfxOn = prof.settings.sfxVolume > 0;
  const musicOn = prof.settings.musicVolume > 0;
  const tc = TIME_CONTROLS[props.game.mode === 'bot' ? props.game.timeControl : props.game.start.timeControl.id];

  const promoRect = promo && stageRef.current ? stageRef.current.squareRect(promo.to as Square) : null;

  const statusText =
    phase === 'intro'
      ? 'Preparados…'
      : phase === 'over'
        ? 'Fin de la partida'
        : myTurn
          ? snap.inCheck
            ? '¡Jaque! Salva al rey'
            : 'Tu turno'
          : ctl.mode === 'bot'
            ? `${ctl.opponent.value.name} piensa…`
            : 'Turno del rival';

  const openMenu = (): void => {
    audio.play('ui-open');
    haptic('tap');
    setEmotesOpen(false);
    setMenu({ open: true, view: 'menu' });
  };
  const closeMenu = (): void => {
    audio.play('ui-close');
    setMenu({ open: false, view: 'menu' });
  };
  const toggleSound = (): void => {
    const s = store.get().settings;
    if (s.sfxVolume > 0) {
      lastVolumes.sfx = s.sfxVolume;
      store.updateSettings({ sfxVolume: 0 });
    } else {
      store.updateSettings({ sfxVolume: lastVolumes.sfx || DEFAULT_SETTINGS.sfxVolume });
      audio.play('ui-toggle');
    }
    haptic('select');
  };
  const toggleMusic = (): void => {
    const s = store.get().settings;
    if (s.musicVolume > 0) {
      lastVolumes.music = s.musicVolume;
      store.updateSettings({ musicVolume: 0 });
    } else {
      store.updateSettings({ musicVolume: lastVolumes.music || DEFAULT_SETTINGS.musicVolume });
    }
    audio.play('ui-toggle');
    haptic('select');
  };
  const sendEmote = (id: EmoteId): void => {
    if (ctl.sendEmote(id)) haptic('tap');
    setEmotesOpen(false);
  };
  const pickPromotion = (p: PromotionPiece | null): void => {
    if (p) haptic('select');
    ctl.choosePromotion(p);
  };

  const subtitle =
    props.game.mode === 'bot'
      ? `${ctl.opponent.value.name} (${BOT_ELO[props.game.level]}) · ${tc.name} · juegas con ${me === 'w' ? 'blancas' : 'negras'}`
      : `${tc.name} · juegas con ${me === 'w' ? 'blancas' : 'negras'}`;

  return shell(
    <>
      <PlayerBar
        side="opp"
        color={opp}
        player={ctl.opponent.value}
        clockMs={clocks[opp]}
        running={running === opp}
        captured={snap.captured[opp]}
        material={snap.material}
        net={net}
        emote={ctl.oppEmote.value}
        thinking={ctl.mode === 'bot' && phase === 'playing' && !myTurn}
      />

      <div key="arena" class="match-arena" ref={arenaRef}>
        {promo && promoRect ? (
          <PromotionPicker rect={promoRect} arenaHeight={arenaH} color={me} theme={theme} classic={classic} onPick={pickPromotion} />
        ) : null}
        {drawState === 'received' && phase === 'playing' ? <DrawOffer onAnswer={(a) => ctl.answerDraw(a)} /> : null}
        {net && net.status === 'reconnecting' && phase !== 'over' ? <Reconnecting net={net} /> : null}
      </div>

      {/* Lista de jugadas: panel lateral en escritorio; en móvil, una línea (solo en clásico). Lo decide el CSS. */}
      <MoveList records={snap.history} variant="panel" class="match-moves" testId="move-list" />
      {classic ? <MoveList records={snap.history} variant="strip" class="match-moves-strip" testId="move-strip" /> : null}

      <PlayerBar
        side="me"
        color={me}
        player={ctl.me.value}
        clockMs={clocks[me]}
        running={running === me}
        captured={snap.captured[me]}
        material={snap.material}
        emote={ctl.myEmote.value}
      />

      <div class="match-actions">
        <button
          type="button"
          class="match-actions__btn"
          data-testid="emote-open"
          aria-label="Emotes"
          aria-expanded={emotesOpen}
          disabled={phase === 'intro'}
          onClick={() => {
            audio.play(emotesOpen ? 'ui-close' : 'ui-open');
            haptic('tap');
            setEmotesOpen(!emotesOpen);
          }}
        >
          <EmoteIcon id="pulgar" size={34} />
        </button>
        <div class={`match-actions__status ${myTurn ? 'is-mine' : ''} ${snap.inCheck && myTurn ? 'is-check' : ''}`} aria-live="polite">
          {statusText}
        </div>
        <button type="button" class="match-actions__btn" data-testid="match-menu" aria-label="Menú de partida" onClick={openMenu}>
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" style={{ stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round' }} />
          </svg>
        </button>
      </div>

      {emotesOpen ? (
        <EmotePicker
          unlocked={prof.unlocked.emotes}
          muted={prof.settings.emotesMuted}
          onSend={sendEmote}
          onToggleMute={() => {
            store.updateSettings({ emotesMuted: !store.get().settings.emotesMuted });
            audio.play('ui-toggle');
          }}
          onClose={() => setEmotesOpen(false)}
        />
      ) : null}

      {phase === 'intro' ? (
        <Intro me={ctl.me.value} opp={ctl.opponent.value} myColor={me} countdown={ctl.countdown.value} theme={theme} subtitle={subtitle} />
      ) : ctl.countdown.value === 0 ? (
        <Intro me={ctl.me.value} opp={ctl.opponent.value} myColor={me} countdown={0} theme={theme} subtitle={subtitle} />
      ) : null}

      <MatchMenu
        open={menu.open}
        view={menu.view}
        online={ctl.canOfferDraw}
        playing={phase === 'playing' || (ctl.mode === 'online' && phase === 'intro')}
        drawSent={drawState === 'sent'}
        sound={sfxOn}
        music={musicOn}
        onClose={closeMenu}
        onView={(v) => setMenu({ open: true, view: v })}
        onDraw={() => {
          ctl.offerDraw();
          toast('Tablas ofrecidas. A ver qué dice tu rival…', 'info');
          setMenu({ open: false, view: 'menu' });
        }}
        onResign={() => {
          setMenu({ open: false, view: 'menu' });
          ctl.resign();
        }}
        onSound={toggleSound}
        onMusic={toggleMusic}
      />

      {showResult && result ? (
        <ResultPanel
          result={result}
          outcome={outcomeFor(result, me)}
          rewards={ctl.rewards.value}
          tactics={ctl.myTactics.value}
          bot={ctl.mode === 'bot'}
          rematch={ctl.rematch.value}
          reducedMotion={motion}
          repertoireNote={repNote}
          onRematch={() => ctl.requestRematch()}
          onHome={() => resetTo({ name: 'home' })}
          onAnalyze={
            snap.ply > 0
              ? () => {
                  // La partida se cierra (online: se sale de la sala) y «atrás» desde el análisis vuelve al inicio.
                  const game = ctl.reviewData();
                  resetTo({ name: 'home' });
                  go({ name: 'review', game });
                }
              : undefined
          }
        />
      ) : null}
    </>,
  );
}
