// Página de desarrollo: monta la pantalla de partida contra el bot con parámetros por URL.
import '@fontsource/russo-one/latin-400.css';
import '@fontsource/russo-one/latin-ext-400.css';
import '@fontsource-variable/exo-2/index.css';
import '../../src/ui/styles/base.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { MemoryNetwork, NetSession, type StartInfo } from '../../src/net';
import type { GameSetup } from '../../src/ui/nav';
import { Toasts } from '../../src/ui/components';
import { navSerial, route } from '../../src/ui/nav';
import { MatchScreen } from '../../src/ui/screens/match';
import { installAudioHooks, reducedMotion, store } from '../../src/ui/services';
import { TIME_CONTROLS, uciToMove, type BotLevel, type Color, type EmoteId, type TimeControlId } from '../../src/shared/types';

const q = new URLSearchParams(location.search);
const levelRaw = Number(q.get('level') ?? '1');
const level = ([1, 2, 3, 4].includes(levelRaw) ? levelRaw : 1) as BotLevel;
const tcRaw = q.get('tc') ?? 'turbo';
const timeControl: TimeControlId = tcRaw === 'bala' || tcRaw === 'blitz' ? tcRaw : 'turbo';
const colorRaw = q.get('color') ?? 'w';
const color: Color | 'random' = colorRaw === 'b' ? 'b' : colorRaw === 'random' ? 'random' : 'w';
const name = q.get('name');
if (name) store.setName(name);
if (!store.get().tutorialSeen) store.markTutorialSeen();

/**
 * ?online=1: partida online simulada en memoria (sin PeerJS). El rival se maneja desde la consola o
 * Playwright con window.__rival: move(uci), offerDraw(), answerDraw(ok), emote(id), resign(), rematch(),
 * cut() / heal() (corte de red) y leave().
 */
const online = q.get('online') === '1';

function useOnlineSetup(): GameSetup | null {
  const [setup, setSetup] = useState<GameSetup | null>(null);
  useEffect(() => {
    if (!online) return;
    const net = new MemoryNetwork({ latencyMs: 40 });
    const me = new NetSession({ me: store.playerInfo(), transport: net.factory });
    const rival = new NetSession({ me: { name: q.get('rival') ?? 'Lucía', trophies: 214 }, transport: net.factory });
    let rivalStart: StartInfo | null = null;
    const rivalMoves: string[] = [];
    let gotMine = false;
    rival.events.on('start', (info) => {
      // Al reconectar puede llegar otra vez el `start` de la partida en curso: no se borra nada.
      if (rivalStart?.gameId !== info.gameId) rivalMoves.length = 0;
      rivalStart = info;
    });
    rival.events.on('resync', (e) => {
      rivalMoves.length = 0;
      rivalMoves.push(...e.moves);
    });
    rival.events.on('move', ({ move }) => rivalMoves.push(move.from + move.to + (move.promotion ?? '')));
    rival.setStateProvider(() => ({
      gameId: rivalStart?.gameId ?? null,
      moves: rivalMoves.slice(),
      clocks: { w: 100_000, b: 100_000 },
      running: null,
      result: null,
    }));
    me.events.on('start', (info) => {
      if (gotMine) return;
      gotMine = true;
      setSetup({ mode: 'online', session: me, start: info, receivedAt: Date.now() });
    });
    (window as unknown as { __rival: unknown }).__rival = {
      session: rival,
      move(uci: string, clockMs = 100_000): void {
        const m = uciToMove(uci);
        if (!m) return;
        rivalMoves.push(uci);
        rival.sendMove(m, rivalMoves.length, clockMs);
      },
      color: () => rivalStart?.youAre ?? null,
      offerDraw: () => rival.offerDraw(),
      answerDraw: (ok: boolean) => rival.answerDraw(ok),
      emote: (id: EmoteId) => rival.sendEmote(id),
      resign: () => rival.resign(),
      rematch: () => rival.offerRematch(),
      cut: () => net.cut(),
      heal: () => net.heal(),
      leave: () => rival.leave(),
    };
    void me.createRoom(TIME_CONTROLS[timeControl]).then((code) => rival.joinRoom(code));
  }, []);
  return setup;
}

function DevMatch() {
  const onlineSetup = useOnlineSetup();
  useEffect(() => {
    installAudioHooks();
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion.value);
  }, [reducedMotion.value]);
  // «Inicio» y «revancha» del resultado navegan: aquí no hay inicio, así que se recarga la partida.
  const r = route.value;
  return (
    <>
      {r.name === 'home' && navSerial.value > 0 ? (
        <div style={{ margin: 'auto', color: 'var(--text-dim)', fontFamily: 'var(--font-body)', textAlign: 'center' }} data-testid="dev-home">
          <p>Aquí iría el inicio.</p>
          <p>
            <a href={location.href} style={{ color: 'var(--cyan)' }}>
              Otra partida
            </a>
          </p>
        </div>
      ) : online ? (
        onlineSetup ? <MatchScreen game={onlineSetup} /> : <p style={{ margin: 'auto', color: 'var(--text-dim)' }}>Conectando…</p>
      ) : (
        <MatchScreen game={{ mode: 'bot', level, timeControl, color }} />
      )}
      <Toasts />
    </>
  );
}

const root = document.getElementById('app');
if (root) render(<DevMatch />, root);
