/**
 * Mesa de sonidos: un botón por SfxId (agrupados), selector de música y deslizadores.
 * Pensada para auditar el sonido con el dedo desde el móvil.
 * La intensidad del deslizador sube al efecto (play) y a la tensión de la música (setIntensity).
 */
import { SFX_IDS } from '../../src/shared/sfx';
import type { MusicMood, SfxId } from '../../src/shared/sfx';
import { createAudio } from '../../src/audio';

const audio = createAudio();
(window as unknown as { __audio: unknown }).__audio = audio;

const GROUPS: [string, (id: SfxId) => boolean][] = [
  ['Interfaz', (id) => id.startsWith('ui-') || ['select', 'deselect', 'illegal', 'premove-set', 'premove-fire'].includes(id)],
  ['Flujo de partida', (id) => ['match-found', 'countdown-tick', 'countdown-go'].includes(id)],
  ['Movimientos', (id) => id.startsWith('move-')],
  ['Ataques', (id) => id.startsWith('atk-')],
  ['Muertes', (id) => id.startsWith('die-')],
  ['Arena', (id) => ['whoosh', 'impact-light', 'impact-heavy', 'beam', 'chain', 'shatter', 'sparkle', 'scan'].includes(id)],
  ['Jugadas especiales', (id) => ['castle', 'en-passant', 'promote', 'check', 'double-check', 'checkmate', 'stalemate'].includes(id)],
  ['Tácticas', (id) => id.startsWith('tactic-')],
  ['Reloj', (id) => ['tick-low', 'frenzy-start', 'flag'].includes(id)],
  ['Resultado y progreso', (id) => ['victory', 'defeat', 'draw', 'trophy-gain', 'trophy-loss', 'league-up', 'unlock'].includes(id)],
  ['Emotes', (id) => id.startsWith('emote-')],
  ['Red', (id) => ['opponent-joined', 'opponent-left', 'reconnected', 'draw-offer'].includes(id)],
];

const MOODS: [MusicMood, string][] = [
  ['off', 'Off'],
  ['menu', 'Menú'],
  ['match', 'Partida'],
  ['frenzy', 'Frenesí'],
  ['victory', 'Victoria'],
  ['defeat', 'Derrota'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const unlockBtn = $<HTMLButtonElement>('unlock');
const sliders = {
  sfx: $<HTMLInputElement>('vol-sfx'),
  music: $<HTMLInputElement>('vol-music'),
  intensity: $<HTMLInputElement>('intensity'),
  pan: $<HTMLInputElement>('pan'),
};

function show(input: HTMLInputElement): void {
  const out = input.parentElement!.querySelector('output')!;
  out.textContent = input.id === 'pan' ? (+input.value / 100).toFixed(1) : `${input.value}%`;
}

function applySliders(): void {
  for (const s of Object.values(sliders)) show(s);
  audio.setVolumes({ sfx: +sliders.sfx.value / 100, music: +sliders.music.value / 100 });
  audio.setIntensity(+sliders.intensity.value / 100);
}
for (const s of Object.values(sliders)) s.addEventListener('input', applySliders);
applySliders();

async function ensureUnlocked(): Promise<void> {
  await audio.unlock();
  unlockBtn.textContent = audio.unlocked ? 'Sonido activo' : 'No se pudo activar el sonido: toca otra vez';
}
unlockBtn.addEventListener('click', () => void ensureUnlocked());

function fire(id: SfxId, button?: HTMLElement): void {
  void ensureUnlocked().then(() => {
    audio.play(id, { intensity: +sliders.intensity.value / 100, pan: +sliders.pan.value / 100 });
  });
  if (button) {
    button.classList.add('playing');
    setTimeout(() => button.classList.remove('playing'), 180);
  }
}

const groupsEl = $('groups');
const placed = new Set<SfxId>();
for (const [title, test] of GROUPS) {
  const ids = SFX_IDS.filter((id) => test(id));
  if (!ids.length) continue;
  const h = document.createElement('h2');
  h.textContent = title;
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const id of ids) {
    placed.add(id);
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = id;
    b.dataset.sfx = id;
    b.addEventListener('click', () => fire(id, b));
    grid.append(b);
  }
  groupsEl.append(h, grid);
}
// Cualquier id nuevo que ningún grupo reclame aparece igualmente.
const rest = SFX_IDS.filter((id) => !placed.has(id));
if (rest.length) {
  const h = document.createElement('h2');
  h.textContent = 'Otros';
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const id of rest) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = id;
    b.dataset.sfx = id;
    b.addEventListener('click', () => fire(id, b));
    grid.append(b);
  }
  groupsEl.append(h, grid);
}

const moodsEl = $('moods');
const moodButtons = new Map<MusicMood, HTMLButtonElement>();
for (const [mood, label] of MOODS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.dataset.mood = mood;
  b.setAttribute('aria-pressed', String(mood === 'off'));
  b.addEventListener('click', () => {
    void ensureUnlocked().then(() => audio.setMood(mood));
    for (const [m, el] of moodButtons) el.setAttribute('aria-pressed', String(m === mood));
  });
  moodButtons.set(mood, b);
  moodsEl.append(b);
}

const muteBtn = $<HTMLButtonElement>('mute');
muteBtn.addEventListener('click', () => {
  const on = muteBtn.getAttribute('aria-pressed') !== 'true';
  muteBtn.setAttribute('aria-pressed', String(on));
  audio.setMuted(on);
});
const suspendBtn = $<HTMLButtonElement>('suspend');
suspendBtn.addEventListener('click', () => {
  const on = suspendBtn.getAttribute('aria-pressed') !== 'true';
  suspendBtn.setAttribute('aria-pressed', String(on));
  if (on) audio.suspend();
  else audio.resume();
});
$('burst').addEventListener('click', () => {
  void ensureUnlocked().then(() => {
    for (let i = 0; i < 20; i++) audio.play(SFX_IDS[Math.floor(Math.random() * SFX_IDS.length)]!, { intensity: Math.random(), pan: Math.random() * 2 - 1, delayMs: i * 40 });
  });
});

// Como en el juego: al ocultar la pestaña se suspende y al volver se reanuda.
document.addEventListener('visibilitychange', () => {
  if (suspendBtn.getAttribute('aria-pressed') === 'true') return;
  if (document.hidden) audio.suspend();
  else audio.resume();
});

const status = $('status');
setInterval(() => {
  const d = audio.diagnostics();
  status.textContent = `contexto: ${d.state} · voces: ${d.voices}/14 · barajas: ${d.musicDecks} · temporizador música: ${d.musicTimerRunning ? 'sí' : 'no'}`;
}, 250);
