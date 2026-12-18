// Gráfica de evaluación de toda la partida (SVG): ventaja blanca abajo, línea del 50 %, marcas en tus
// fallos y en la jugada actual. Clic (o toque) en cualquier punto: salta a esa jugada.
import type { PlyAnalysis, Score } from '../../../analysis';
import { graphGeometry, plyFromGraphX } from './logic';

const W = 600;
const H = 96;

export function EvalGraph(props: { scores: ReadonlyArray<Score | null>; plies: readonly PlyAnalysis[]; cursor: number; onPick: (ply: number) => void }) {
  const n = Math.max(0, props.scores.length - 1);
  const g = graphGeometry(props.scores, W, H);
  const cur = g.points[Math.min(props.cursor, g.points.length - 1)];
  const pick = (e: MouseEvent): void => {
    const svg = e.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    props.onPick(plyFromGraphX(((e.clientX - rect.left) / rect.width) * W, W, n));
  };
  return (
    <svg
      class="review-graph"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      data-testid="review-graph"
      role="img"
      aria-label="Gráfica de evaluación de la partida. Toca para ir a una jugada."
      onClick={pick}
    >
      <rect class="review-graph__bg" x="0" y="0" width={W} height={H} />
      <path class="review-graph__area" d={g.area} />
      <line class="review-graph__mid" x1="0" y1={H / 2} x2={W} y2={H / 2} />
      <path class="review-graph__line" d={g.line} vector-effect="non-scaling-stroke" />
      {props.plies.map((p) => {
        if (p.classification !== 'mistake' && p.classification !== 'blunder' && p.classification !== 'inaccuracy') return null;
        const pt = g.points[p.ply];
        if (!pt) return null;
        // Una marca vertical corta (no un círculo: la caja se estira y lo deformaría).
        return (
          <line
            key={p.ply}
            class={`review-graph__dot mc-stroke--${p.classification}`}
            x1={pt.x}
            y1={Math.max(0, pt.y - 7)}
            x2={pt.x}
            y2={Math.min(H, pt.y + 7)}
            vector-effect="non-scaling-stroke"
          />
        );
      })}
      {cur ? <line class="review-graph__cursor" x1={cur.x} y1="0" x2={cur.x} y2={H} vector-effect="non-scaling-stroke" /> : null}
    </svg>
  );
}
