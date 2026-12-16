// Página de desarrollo del escenario: una o varias Stage a tamaño fijo (ver dev/arena.html).
import '@fontsource/russo-one/latin-400.css';
import '@fontsource-variable/exo-2/index.css';
import { BOARD_THEME_IDS, boardTheme } from '../../src/shared/themes';
import { START_FEN, type Color } from '../../src/shared/types';
import { Stage } from '../../src/stage';

const q = new URLSearchParams(location.search);
const w = Number(q.get('w') ?? '390');
const h = Number(q.get('h') ?? '419');
const orient: Color = q.get('orient') === 'b' ? 'b' : 'w';
const fen = q.get('fen') ?? START_FEN;
const themeIds = q.get('theme') === 'all' ? [...BOARD_THEME_IDS] : [q.get('theme') ?? 'neon'];
const root = document.getElementById('root') as HTMLElement;

const stages: Stage[] = [];
for (const id of themeIds) {
  const cell = document.createElement('div');
  cell.className = 'cell';
  if (themeIds.length > 1) {
    const label = document.createElement('b');
    label.textContent = boardTheme(id).name;
    cell.appendChild(label);
  }
  const box = document.createElement('div');
  box.className = 'arena';
  box.style.width = `${w}px`;
  box.style.height = `${h}px`;
  cell.appendChild(box);
  root.appendChild(cell);
  const stage = new Stage({
    container: box,
    theme: boardTheme(id),
    orientation: orient,
    quality: q.get('quality') === 'low' ? 'low' : 'high',
    reducedMotion: q.get('reduced') === '1',
  });
  stage.setPositionFromFen(fen);
  if (q.get('hl') === '1') {
    stage.setHighlights({ lastMove: { from: 'f1', to: 'b5' }, check: 'e8' });
    stage.setInteraction({
      color: 'w',
      legalMovesFrom: (sq) =>
        sq === 'd2'
          ? [
              { from: 'd2', to: 'd3' },
              { from: 'd2', to: 'd4' },
            ]
          : sq === 'f3'
            ? [
                { from: 'f3', to: 'e5' },
                { from: 'f3', to: 'g5' },
                { from: 'f3', to: 'h4' },
              ]
            : [],
    });
  }
  stages.push(stage);
}
Object.assign(window, { __stages: stages, __ready: true });
