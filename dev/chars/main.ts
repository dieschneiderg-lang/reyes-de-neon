/**
 * Hojas de contactos de los personajes (solo desarrollo): una fila por clip y bando, con N
 * fotogramas congelados (freeze del retrato) sobre las casillas del tema.
 *
 *   /dev/chars/index.html?piece=n&clips=idle,attack&frames=8&size=110&theme=neon&colors=w,b
 *
 * size=66 ≈ tamaño real en el tablero de un móvil (casilla de 45 px; el retrato encuadra 146 unidades).
 */
import { CLIP_NAMES, type ClipName } from '../../src/shared/characters';
import { boardTheme } from '../../src/shared/themes';
import type { Color, PieceType } from '../../src/shared/types';
import { mountPortrait } from '../../src/stage';

const q = new URLSearchParams(location.search);
const piece = (q.get('piece') ?? 'n') as PieceType;
const clips = (q.get('clips')?.split(',') ?? [...CLIP_NAMES]) as ClipName[];
const frames = Math.max(1, Number(q.get('frames') ?? 8));
const size = Number(q.get('size') ?? 110);
const theme = boardTheme(q.get('theme'));
const colors = (q.get('colors')?.split(',') ?? ['w', 'b']) as Color[];
const sheet = document.getElementById('sheet') as HTMLElement;

let parity = 0;
for (const clip of clips) {
  for (const color of colors) {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = `${clip} ${color}`;
    row.appendChild(label);
    for (let i = 0; i < frames; i++) {
      const t = frames === 1 ? 0 : i / (frames - 1);
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.style.background = (parity++ % 2 === 0) ? theme.board.light : theme.board.dark;
      row.appendChild(cell);
      mountPortrait(cell, { piece, color, theme, size }).freeze(clip, t);
      if (size >= 90) cell.insertAdjacentHTML('beforeend', `<small>${t.toFixed(2)}</small>`);
    }
    sheet.appendChild(row);
  }
}
requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(window, { __ready: true })));
