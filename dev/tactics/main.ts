/**
 * Galería de tácticas (solo desarrollo): las 50, cada una con un caso real «posición + jugada»
 * (dev/tactics/cases.ts) que se reproduce en una Stage con sus tácticas detectadas por src/tactics.
 *
 * Parámetros de URL:
 *   id=<TacticId>        deja cargada esa táctica (combo:<nombre> para los casos con varias tácticas)
 *   auto=1               la reproduce al cargar
 *   paused=1             reloj de la arena en pausa (avánzalo con __tactics.step(ms) o el botón +50 ms)
 *   capture=1            solo la arena (para capturas)
 *   layer=default        solo las coreografías genéricas (para comparar con las propias)
 *   theme=…  orient=w|b  reduced=1
 *
 * API para scripts (window.__tactics, lista cuando window.__ready = true):
 *   keys                       todas las claves (50 ids + 'combo:…')
 *   info(key)                  { san, ids, fenBefore }
 *   start(key)                 coloca la posición previa y lanza la jugada (respeta la pausa)
 *   measure(key) → ms          duración total (jugada + coreografías) con el reloj de depuración
 *   step(ms)                   avanza el reloj (en pausa) y pinta
 *   pause(on)                  pausa / reanuda el reloj
 *   sounds                     sonidos pedidos desde el último start()
 *   banners                    carteles mostrados desde el último start()
 *   labels                     etiquetas pequeñas (kit.label) desde el último start()
 *   result(kind, winner?, banner?)   stage.playResult en la posición actual
 */
import '@fontsource/russo-one/latin-400.css';
import '@fontsource-variable/exo-2/index.css';
import type { AudioPort, SfxId } from '../../src/shared/sfx';
import { CATEGORY_NAMES, TACTIC_IDS, TACTIC_INFO, type TacticCategory, type TacticId } from '../../src/shared/tactics';
import { BOARD_THEME_IDS, boardTheme } from '../../src/shared/themes';
import type { Color } from '../../src/shared/types';
import { Stage } from '../../src/stage';
import { limitChoreographyLayer, type ChoreoLayer } from '../../src/stage/play/choreography';
import { CASES, COMBOS, resolveCase, type ResolvedCase, type TacticCase } from './cases';

const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
if (q.get('capture') === '1') document.body.classList.add('capture');

const sounds: SfxId[] = [];
const banners: string[] = [];
const labels: string[] = [];
const audio: AudioPort = { play: (id) => void sounds.push(id), setMood() {} };

let theme = boardTheme(q.get('theme'));
const stage = new Stage({
  container: $('arena'),
  theme,
  orientation: (q.get('orient') as Color) ?? 'w',
  audio,
  reducedMotion: q.get('reduced') === '1',
});
// Registra los carteles sin cambiar cómo se pintan.
const showBanner = stage.fx.onBanner;
stage.fx.onBanner = (text, o) => {
  banners.push(text);
  showBanner?.(text, o);
};

// Y las etiquetas pequeñas (para comprobar la política: como mucho dos por jugada).
const floatText = stage.fx.floatText.bind(stage.fx);
stage.fx.floatText = (at, text, o) => {
  if (o?.label) labels.push(text);
  return floatText(at, text, o);
};

let restoreLayer: (() => void) | null = null;
const setLayer = (layer: ChoreoLayer): void => {
  restoreLayer?.();
  restoreLayer = layer === 'override' ? null : limitChoreographyLayer(layer);
};
setLayer((q.get('layer') as ChoreoLayer) ?? 'override');

// ── Casos ──────────────────────────────────────────────────────────────────────

const ALL: Record<string, TacticCase> = { ...CASES };
for (const [name, c] of Object.entries(COMBOS)) ALL[`combo:${name}`] = c;
const resolved = new Map<string, ResolvedCase>();
const resolve = (key: string): ResolvedCase => {
  let r = resolved.get(key);
  if (!r) {
    r = resolveCase(ALL[key]);
    resolved.set(key, r);
  }
  return r;
};

let paused = q.get('paused') === '1';
let current: string | null = null;

const describe = (key: string): string => {
  const r = resolve(key);
  const ids = r.events.map((e) => `${e.id} (${e.intensity})`).join(' · ') || '—';
  return `${key}: ${r.record.san}  →  ${ids}`;
};

const start = (key: string): void => {
  const r = resolve(key);
  current = key;
  sounds.length = 0;
  banners.length = 0;
  labels.length = 0;
  stage.setPositionFromFen(r.fenBefore);
  // Sin restos de la reproducción anterior (efectos, partículas, cámara).
  stage.fx.clear();
  stage.cam.reset();
  stage.debugClock({ paused });
  void stage.playMove(r.record, r.events);
  $('now').textContent = describe(key);
  for (const b of document.querySelectorAll<HTMLButtonElement>('.list button')) b.classList.toggle('on', b.dataset.key === key);
};

const step = (ms: number): void => stage.debugClock({ step: ms });

/**
 * Duración total de la jugada con sus coreografías, incluida la cola de efectos que siguen vivos
 * (como mucho 1,5 s más). Reloj de depuración; no toca la pausa del usuario.
 */
const measure = (key: string): number => {
  const was = paused;
  paused = true;
  start(key);
  let t = 0;
  let tail = 0;
  while ((stage.debugState().animating || (stage.fx.busy && tail < 1500)) && t < 15_000) {
    if (!stage.debugState().animating) tail += 16;
    step(16);
    t += 16;
  }
  paused = was;
  start(key);
  return t;
};

// ── Interfaz ───────────────────────────────────────────────────────────────────

for (const id of BOARD_THEME_IDS) $('theme').insertAdjacentHTML('beforeend', `<option value="${id}" ${id === theme.id ? 'selected' : ''}>${boardTheme(id).name}</option>`);
$<HTMLSelectElement>('theme').onchange = (e) => {
  theme = boardTheme((e.target as HTMLSelectElement).value);
  stage.setTheme(theme);
};
$<HTMLSelectElement>('layer').value = q.get('layer') ?? 'override';
$<HTMLSelectElement>('layer').onchange = (e) => setLayer((e.target as HTMLSelectElement).value as ChoreoLayer);
$<HTMLInputElement>('reduced').checked = q.get('reduced') === '1';
$<HTMLInputElement>('reduced').onchange = (e) => stage.setReducedMotion((e.target as HTMLInputElement).checked);
$('replay').onclick = () => current && start(current);
$('pause').onclick = () => {
  paused = !paused;
  stage.debugClock({ paused });
  $('pause').classList.toggle('on', paused);
};
$('pause').classList.toggle('on', paused);
$('step').onclick = () => {
  if (!paused) $('pause').click();
  step(50);
};
let slow = 0;
$('slow').onclick = () => {
  if (slow) {
    clearInterval(slow);
    slow = 0;
    stage.debugClock({ paused: false });
  } else {
    stage.debugClock({ paused: true });
    slow = window.setInterval(() => step(4), 16);
  }
  $('slow').classList.toggle('on', !!slow);
};

const button = (key: string, title: string): HTMLButtonElement => {
  const b = document.createElement('button');
  b.dataset.key = key;
  let sub: string;
  try {
    const r = resolve(key);
    const ok = key.startsWith('combo:') || r.events.some((e) => e.id === key);
    if (!ok) b.classList.add('bad');
    sub = `${r.record.san} · ${r.events.map((e) => e.id).join(', ') || 'nada detectado'}`;
  } catch (err) {
    b.classList.add('bad');
    sub = `error: ${String(err)}`;
  }
  b.innerHTML = `${title}<small></small>`;
  b.querySelector('small')!.textContent = sub;
  b.onclick = () => start(key);
  return b;
};

for (const name of Object.keys(COMBOS)) $('combos').appendChild(button(`combo:${name}`, COMBOS[name].note ?? name));
const groups = new Map<TacticCategory, TacticId[]>();
for (const id of TACTIC_IDS) {
  const c = TACTIC_INFO[id].category;
  groups.set(c, [...(groups.get(c) ?? []), id]);
}
for (const [cat, ids] of groups) {
  $('groups').insertAdjacentHTML('beforeend', `<h2>${CATEGORY_NAMES[cat]}</h2>`);
  const list = document.createElement('div');
  list.className = 'list';
  for (const id of ids) list.appendChild(button(id, `${TACTIC_INFO[id].name} <b>${TACTIC_INFO[id].intensity}</b>`));
  $('groups').appendChild(list);
}
for (const [kind, winner, label] of [['win', 'w', 'Ganan blancas'], ['loss', 'w', 'Ganan negras'], ['draw', undefined, 'Tablas']] as const) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => stage.playResult(kind === 'loss' ? 'win' : kind, kind === 'loss' ? 'b' : winner, { banner: true });
  $('results').appendChild(b);
}

Object.assign(window, {
  __stage: stage,
  __tactics: {
    keys: Object.keys(ALL),
    info: (key: string) => {
      const r = resolve(key);
      return { san: r.record.san, ids: r.events.map((e) => e.id), fenBefore: r.fenBefore };
    },
    start,
    measure,
    step,
    pause: (on: boolean) => {
      paused = on;
      stage.debugClock({ paused: on });
    },
    sounds,
    banners,
    labels,
    result: (kind: 'win' | 'loss' | 'draw', winner?: Color, banner?: boolean) => stage.playResult(kind, winner, { banner }),
  },
});

const first = q.get('id');
if (first && ALL[first]) {
  if (q.get('auto') === '1') start(first);
  else {
    stage.setPositionFromFen(resolve(first).fenBefore);
    $('now').textContent = describe(first);
    current = first;
  }
}
stage.debugClock({ paused });
void document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(window, { __ready: true }))));
