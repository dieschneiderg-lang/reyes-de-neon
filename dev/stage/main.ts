/**
 * Página de pruebas de la arena (390 px de ancho, como un móvil).
 *
 * Parámetros de URL (para dejar lista una escena y capturarla):
 *   scene=board | game | gallery | strip | capture     (por defecto: board, interactivo)
 *   theme=neon|plasma|circuito|solar|glaciar|trono   orient=w|b   quality=high|low   reduced=1
 *   clip=<ClipName>&t=0.45      congela a todos en ese instante del clip (board, gallery)
 *   piece=p&color=w&clip=attack&frames=8&size=120    tira de fotogramas (scene=strip)
 *   move=<n>&ms=<m>             capture: juega la partida hasta la jugada n y congela la n a los m ms
 *   fen=<FEN>                   posición de partida (board)
 *   speed=<ms>                  ms entre jugadas en scene=game
 *   gallery=0                   sin galería bajo el tablero (para medir rendimiento)
 *
 * Expone window.__stage, window.__records (partida de ejemplo), window.__intents (moveIntent
 * recibidos), window.__sounds y window.__ready.
 */
import '@fontsource/russo-one/latin-400.css';
import '@fontsource-variable/exo-2/index.css';
import { Chess } from 'chess.js';
import { CHARACTERS, CLIP_NAMES, type ClipName } from '../../src/shared/characters';
import type { AudioPort, SfxId } from '../../src/shared/sfx';
import { BOARD_THEME_IDS, boardTheme } from '../../src/shared/themes';
import { START_FEN, type Color, type MoveInput, type PieceType, type Square } from '../../src/shared/types';
import { mountPortrait, registerChoreography, Stage, type PortraitHandle } from '../../src/stage';
import { buildRecords, recordFromMove, SAMPLE_SANS } from './sample-game';

const q = new URLSearchParams(location.search);
const scene = q.get('scene') ?? 'board';
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const sounds: SfxId[] = [];
const intents: Array<{ from: Square; to: Square; premove: boolean }> = [];
const audio: AudioPort = { play: (id) => void sounds.push(id), setMood() {} };

let theme = boardTheme(q.get('theme'));
const stage = new Stage({
  container: $('arena'),
  theme,
  orientation: (q.get('orient') as Color) ?? 'w',
  audio,
  quality: q.get('quality') === 'low' ? 'low' : 'high',
  reducedMotion: q.get('reduced') === '1',
});
Object.assign(window, { __stage: stage, __intents: intents, __sounds: sounds });

// ── Partida en vivo con chess.js (solo en dev: la arena no sabe de reglas) ──
let chess = new Chess();
const log = (s: string): void => {
  $('log').textContent = s;
};
const kingInCheck = (): Square | null => {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  for (const row of chess.board()) for (const c of row) if (c && c.type === 'k' && c.color === turn) return c.square as Square;
  return null;
};
const syncInteraction = (): void => {
  stage.setInteraction({
    color: chess.turn(),
    legalMovesFrom: (sq) => chess.moves({ square: sq, verbose: true }).map((m): MoveInput => ({ from: m.from as Square, to: m.to as Square })),
    premoveFor: null,
  });
};
const playLive = (from: Square, to: Square): void => {
  try {
    const m = chess.move({ from, to, promotion: 'q' });
    const rec = recordFromMove(chess, m, chess.history().length);
    void stage.playMove(rec);
    stage.setHighlights({ lastMove: { from, to }, check: kingInCheck() });
    log(`${rec.ply}. ${rec.san}`);
  } catch {
    log(`Ilegal: ${from}-${to}`);
  }
  syncInteraction();
};
stage.events.on('moveIntent', (ev) => {
  intents.push(ev);
  if (!ev.premove) playLive(ev.from, ev.to);
});
stage.events.on('select', (ev) => log(ev.square ? `Seleccionada ${ev.square}` : 'Sin selección'));

const reset = (fen = START_FEN): void => {
  stopAuto();
  chess = new Chess(fen);
  stage.setPositionFromFen(fen);
  stage.setHighlights({ lastMove: null, check: kingInCheck(), premove: null });
  syncInteraction();
};

// ── Partida de ejemplo automática ──────────────────────────────────────────
const RECORDS = buildRecords(SAMPLE_SANS);
Object.assign(window, { __records: RECORDS });
let autoTimer = 0;
let cursor = 0;
function stopAuto(): void {
  clearTimeout(autoTimer);
  autoTimer = 0;
}
const stepSample = (): boolean => {
  if (cursor === 0) {
    chess = new Chess();
    stage.setPositionFromFen(START_FEN);
  }
  const rec = RECORDS[cursor];
  if (!rec) return false;
  chess.move(rec.san);
  void stage.playMove(rec);
  stage.setHighlights({ lastMove: { from: rec.from, to: rec.to }, check: kingInCheck() });
  log(`${rec.ply}. ${rec.san}${rec.captured ? ` (captura ${rec.captured})` : ''}`);
  cursor++;
  syncInteraction();
  return true;
};
const runAuto = (gap: number): void => {
  stopAuto();
  cursor = 0;
  const tick = (): void => {
    if (stepSample()) autoTimer = window.setTimeout(tick, gap);
  };
  tick();
};

// ── Controles ──────────────────────────────────────────────────────────────
const themeSel = $<HTMLSelectElement>('theme');
for (const id of BOARD_THEME_IDS) themeSel.add(new Option(boardTheme(id).name, id, false, id === theme.id));
const portraits: PortraitHandle[] = [];
themeSel.onchange = () => {
  theme = boardTheme(themeSel.value);
  stage.setTheme(theme);
  for (const p of portraits) p.setTheme(theme);
};
let orient: Color = (q.get('orient') as Color) ?? 'w';
$('flip').onclick = () => stage.setOrientation((orient = orient === 'w' ? 'b' : 'w'));
$<HTMLSelectElement>('quality').onchange = (e) => stage.setQuality((e.target as HTMLSelectElement).value as 'high' | 'low');
$<HTMLInputElement>('reduced').onchange = (e) => stage.setReducedMotion((e.target as HTMLInputElement).checked);
$('reset').onclick = () => reset();
$('auto').onclick = () => runAuto(Number(q.get('speed') ?? 900));
$('step').onclick = () => {
  stopAuto();
  stepSample();
};
$('bullet').onclick = () => runAuto(140);
for (const clip of CLIP_NAMES) {
  const b = document.createElement('button');
  b.textContent = clip;
  b.onclick = () => stage.playClip(clip);
  $('clips').appendChild(b);
}
const fx = stage.fx;
const side = (c: Color) => theme.sides[c];
const FX_DEMOS: Record<string, () => void> = {
  rayo: () => fx.beam('d1', 'd7', { color: side('w').accent, duration: 500, width: 0.14, flicker: 0.6 }),
  cadena: () => fx.chain(['a1', 'd4', 'g7'], { color: theme.fx.premove, duration: 1200 }),
  mira: () => fx.reticle('e8', { duration: 1000 }),
  escaneo: () => fx.scan('c1', 'h6', { color: side('w').accent, duration: 900 }),
  onda: () => {
    fx.shockwave('e4', { radius: 1.6, duration: 520 });
    stage.cam.shake(0.6);
    stage.cam.punch(0.07, 4.5, 3.5);
  },
  texto: () => fx.floatText('e2', '+3', { color: theme.fx.lastMove }),
  cartel: () => fx.banner('¡TENEDOR!', { tone: 'gold', sub: 'Dos piezas atacadas' }),
};
for (const [name, fn] of Object.entries(FX_DEMOS)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = fn;
  $('fxbtns').appendChild(b);
}

// Coreografía de demostración para la fase 2 (solo dev): al jugar Nxf7 de la partida de ejemplo.
registerChoreography('tenedor', {
  before: (ctx) => {
    for (const t of ctx.tactic.targets) ctx.fx.reticle(t, { duration: 700 });
    return 0;
  },
  after: (ctx) => {
    ctx.timeline.at(ctx.times.arrive, () => {
      for (const t of ctx.tactic.targets) ctx.fx.beam(() => ctx.pointOf(ctx.mover, 'weapon'), t, { color: ctx.sideColor(ctx.record.color).accent, duration: 420 });
      ctx.fx.banner('¡TENEDOR!', { tone: 'gold' });
      ctx.fx.floatText(ctx.record.to, '+3');
    });
  },
});

// ── Galería ────────────────────────────────────────────────────────────────
const freezeClip = q.get('clip') as ClipName | null;
const freezeT = Number(q.get('t') ?? 'NaN');
const PIECES: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const buildGallery = (size: number): void => {
  for (const piece of PIECES) {
    for (const color of ['w', 'b'] as Color[]) {
      const card = document.createElement('div');
      card.className = 'card';
      const holder = document.createElement('div');
      card.appendChild(holder);
      card.insertAdjacentHTML('beforeend', `<b>${CHARACTERS[piece].name}</b><small>${CHARACTERS[piece].role} · ${color === 'w' ? 'claro' : 'oscuro'}</small>`);
      $('gallery').appendChild(card);
      const p = mountPortrait(holder, { piece, color, theme, size, clip: freezeClip ?? 'idle' });
      if (freezeClip && Number.isFinite(freezeT)) p.freeze(freezeClip, freezeT);
      portraits.push(p);
    }
  }
};

// ── Escenas ────────────────────────────────────────────────────────────────
const fpsTick = (): void => {
  const s = stage.debugState();
  $('stats').textContent = `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(2)} ms/fotograma · ${s.pieces.length} personajes${s.animating ? ' · animando' : ''}`;
};
setInterval(fpsTick, 250);

const ready = (): void => {
  requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(window, { __ready: true })));
};

void document.fonts.ready.then(() => {
  if (scene === 'gallery') {
    document.body.classList.add('capture');
    $('gallery').classList.add('keep');
    $('arena').style.display = 'none';
    $('stats').style.display = 'none';
    buildGallery(Number(q.get('size') ?? 175));
  } else if (scene === 'strip') {
    document.body.classList.add('capture');
    $('arena').style.display = 'none';
    $('stats').style.display = 'none';
    const strip = $('strip');
    strip.hidden = false;
    const frames = Math.max(2, Number(q.get('frames') ?? 8));
    const size = Number(q.get('size') ?? 92);
    const clip = (freezeClip ?? 'attack') as ClipName;
    for (const color of (q.get('color') ? [q.get('color')] : ['w', 'b']) as Color[]) {
      for (let i = 0; i < frames; i++) {
        const fig = document.createElement('figure');
        const holder = document.createElement('div');
        fig.appendChild(holder);
        const t = i / (frames - 1);
        fig.insertAdjacentHTML('beforeend', `<figcaption>${t.toFixed(2)}</figcaption>`);
        strip.appendChild(fig);
        mountPortrait(holder, { piece: (q.get('piece') as PieceType) ?? 'p', color, theme, size }).freeze(clip, t);
      }
    }
  } else if (scene === 'game') {
    reset();
    runAuto(Number(q.get('speed') ?? 900));
  } else if (scene === 'capture') {
    reset();
    const n = Math.max(1, Math.min(RECORDS.length, Number(q.get('move') ?? 4)));
    for (let i = 0; i < n - 1; i++) {
      chess.move(RECORDS[i].san);
      void stage.playMove(RECORDS[i], [], { instant: true });
    }
    stage.debugClock({ paused: true });
    chess.move(RECORDS[n - 1].san);
    void stage.playMove(RECORDS[n - 1]);
    stage.setHighlights({ lastMove: { from: RECORDS[n - 1].from, to: RECORDS[n - 1].to }, check: kingInCheck() });
    stage.debugClock({ step: Number(q.get('ms') ?? 250) });
    log(`${RECORDS[n - 1].san} a los ${q.get('ms') ?? 250} ms`);
  } else {
    reset(q.get('fen') ?? START_FEN);
    if (freezeClip && Number.isFinite(freezeT)) stage.freezeClip(freezeClip, freezeT);
    if (q.get('gallery') !== '0') buildGallery(175);
  }
  ready();
});
